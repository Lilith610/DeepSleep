import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ART_ASPECTS, artFileName, artToBlob, dataURLToBlob, parseArtSpec, withAlpha } from '../lib/artgen.js'
import { describeGenError, downloadVideo, generateImage, generateVideo, hasImageGen, hasVideoGen, toDisplayUrl } from '../lib/imagegen.js'
import {
  createArtVideo,
  getVideoTiming,
  isVideoCaptureSupported,
  paintArtVideoFrame,
  releaseArtVideoScene,
  videoExtension,
} from '../lib/videogen.js'
import { useI18n } from '../i18n/I18nContext.jsx'
import nsArt from '../i18n/ns-art.js'
import '../app-art.css'

const IMAGE_WIDTH = 1080
const PREVIEW_WIDTH = 640

function downloadBlob(blob, filename) {
  if (typeof document === 'undefined' || !blob) return
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  // 下载有时候是异步读的，留一点时间再回收。
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

function formatSeconds(value) {
  const total = Math.max(0, Number(value) || 0)
  return `${total.toFixed(1)}s`
}

/**
 * AI 视觉工坊卡片。
 *
 * props:
 * - spec: 已解析的视觉脚本对象（可选）
 * - raw: 模型原始输出文本 / JSON 字符串（可选，spec 缺失时使用）
 * - onRegenerate: 可选，传入后显示「重新生成」
 */
export default function ArtCard({ spec, raw, onRegenerate }) {
  const { language, t } = useI18n()
  const dictionary = nsArt[language] || nsArt.en || {}

  const translate = useCallback(
    (key, vars) => {
      let value = dictionary[key] ?? t(key)
      if (vars) {
        Object.keys(vars).forEach((name) => {
          value = value.replaceAll(`{${name}}`, String(vars[name]))
        })
      }
      return value
    },
    [dictionary, t],
  )

  const parsed = useMemo(() => {
    const source = spec ?? raw
    if (!source) return null
    return parseArtSpec(source)
  }, [spec, raw])

  const isVideo = parsed?.kind === 'video'
  const aspect = parsed ? ART_ASPECTS[parsed.aspect] || 1 : 1
  const stageStyle = useMemo(
    () => ({ aspectRatio: String(1 / (aspect || 1)) }),
    [aspect],
  )

  /* ------------------------------ 图片渲染 ------------------------------ */
  const [imageUrl, setImageUrl] = useState('')
  const [imageBlob, setImageBlob] = useState(null)
  const [imageLoaded, setImageLoaded] = useState(false)
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')

  /* --------------------------- 远程视频生成 --------------------------- */
  const [remoteVideoUrl, setRemoteVideoUrl] = useState('')
  const [remoteVideoStatus, setRemoteVideoStatus] = useState('idle')
  const [remoteVideoProgress, setRemoteVideoProgress] = useState(0)
  const [remoteVideoError, setRemoteVideoError] = useState('')

  useEffect(() => {
    setRemoteVideoUrl('')
    setRemoteVideoError('')
    setRemoteVideoProgress(0)
    if (!parsed || parsed.kind !== 'video' || !parsed.prompt || !hasVideoGen()) {
      setRemoteVideoStatus('idle')
      return undefined
    }
    let alive = true
    const controller = new AbortController()
    setRemoteVideoStatus('running')
    const timer = setTimeout(async () => {
      try {
        const result = await generateVideo(
          { prompt: parsed.prompt, aspect: parsed.aspect, duration: parsed.duration },
          {
            signal: controller.signal,
            onProgress: (value) => {
              if (alive) setRemoteVideoProgress(Math.max(0, Math.min(1, Number(value) || 0)))
            },
          },
        )
        if (!alive) return
        const url = result?.videoUrl
        if (!url) throw new Error('接口没有返回可用视频')
        setRemoteVideoUrl(url)
        setRemoteVideoStatus('ready')
      } catch (genError) {
        if (!alive || genError?.name === 'AbortError') return
        setRemoteVideoError(describeGenError(genError))
        setRemoteVideoStatus('error')
      }
    }, 24)
    return () => {
      alive = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [parsed])

  useEffect(() => {
    if (!parsed || parsed.kind === 'video') {
      setImageUrl('')
      setImageBlob(null)
      setStatus(parsed ? 'ready' : 'error')
      return undefined
    }
    let alive = true
    let objectUrl = ''
    setStatus('rendering')
    setError('')
    setImageLoaded(false)
    setImageBlob(null)
    setImageUrl('')

    // 先把首帧让给浏览器，别卡住正在输入的输入框。
    const timer = setTimeout(async () => {
      try {
        // 用户要求「真实出图」（人像/照片类）且配置了外接接口时走远程生成。
        if ((parsed.remote || parsed.prompt) && parsed.prompt && hasImageGen()) {
          setStatus('remote')
          const result = await generateImage({ prompt: parsed.prompt, aspect: parsed.aspect })
          if (!alive) return
          const url = toDisplayUrl(result.images[0])
          if (!url) throw new Error('接口没有返回可用图片')
          setImageUrl(url)
          setImageBlob(null)
          setStatus('ready')
          return
        }
        const blob = await artToBlob(parsed, { width: IMAGE_WIDTH })
        if (!alive) return
        objectUrl = URL.createObjectURL(blob)
        setImageBlob(blob)
        setImageUrl(objectUrl)
        setStatus('ready')
      } catch (renderError) {
        if (!alive) return
        setError(describeGenError(renderError))
        setStatus('error')
      }
    }, 24)

    return () => {
      alive = false
      clearTimeout(timer)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [parsed])

  /* ------------------------------ 视频预览 ------------------------------ */
  const canvasRef = useRef(null)
  const progressRef = useRef(0)
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const [exporting, setExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState(0)
  const [exportError, setExportError] = useState('')
  const [notice, setNotice] = useState('')
  const [lastVideoBlob, setLastVideoBlob] = useState(null)
  const mountedRef = useRef(true)

  const timing = useMemo(() => (parsed ? getVideoTiming(parsed, { width: PREVIEW_WIDTH }) : null), [parsed])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 2600)
    return () => clearTimeout(timer)
  }, [notice])

  // 切换 spec 时重置播放状态并画一张封面。
  useEffect(() => {
    setPlaying(false)
    setProgress(0)
    progressRef.current = 0
    setExporting(false)
    setExportProgress(0)
    setExportError('')
    setLastVideoBlob(null)
    if (!parsed || parsed.kind !== 'video') return undefined

    const canvas = canvasRef.current
    if (!canvas) return undefined
    const posterProgress = 1
    progressRef.current = posterProgress
    setProgress(posterProgress)
    const timer = setTimeout(() => {
      if (canvasRef.current) paintArtVideoFrame(canvasRef.current, parsed, posterProgress)
    }, 0)
    return () => {
      clearTimeout(timer)
      if (canvas) releaseArtVideoScene(canvas)
    }
  }, [parsed])

  // 播放循环：只在 playing 时启动，进度更新节流到 ~10fps，避免 React 重渲染拖累 Canvas。
  useEffect(() => {
    if (!parsed || parsed.kind !== 'video' || !playing) return undefined
    let rafId = 0
    let lastTime = performance.now()
    let lastEmit = 0
    const durationMs = Math.max(1, (timing?.duration || 5) * 1000)

    const step = (now) => {
      const delta = Math.max(0, now - lastTime)
      lastTime = now
      let next = progressRef.current + delta / durationMs
      if (next > 1) next = 1
      progressRef.current = next
      if (canvasRef.current) paintArtVideoFrame(canvasRef.current, parsed, next)
      if (now - lastEmit > 90 || next >= 1) {
        lastEmit = now
        setProgress(next)
      }
      if (next >= 1) {
        setPlaying(false)
        return
      }
      rafId = requestAnimationFrame(step)
    }

    rafId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(rafId)
  }, [playing, parsed, timing])

  const handleTogglePlay = useCallback(() => {
    if (!parsed || parsed.kind !== 'video' || exporting) return
    if (playing) {
      setPlaying(false)
      return
    }
    if (progressRef.current >= 0.999) {
      progressRef.current = 0
      setProgress(0)
      if (canvasRef.current) paintArtVideoFrame(canvasRef.current, parsed, 0)
    }
    setPlaying(true)
  }, [parsed, playing, exporting])

  const handleSeek = useCallback(
    (event) => {
      if (!parsed || parsed.kind !== 'video') return
      const value = Number(event.target.value) / 1000
      setPlaying(false)
      progressRef.current = value
      setProgress(value)
      if (canvasRef.current) paintArtVideoFrame(canvasRef.current, parsed, value)
    },
    [parsed],
  )

  /* ------------------------------ 导出 / 分享 ------------------------------ */

  const ensureImageBlob = useCallback(async () => {
    if (imageBlob) return imageBlob
    // 外接生图可能返回 data: / blob:，直接取回原图，别保存成占位渲染稿。
    if (!isVideo && imageUrl) {
      try {
        if (imageUrl.startsWith('data:')) return dataURLToBlob(imageUrl)
        if (imageUrl.startsWith('blob:')) {
          const response = await fetch(imageUrl)
          if (response.ok) return await response.blob()
        }
      } catch {
        /* 取不到时退回 Canvas 渲染 */
      }
    }
    return artToBlob(parsed, { width: IMAGE_WIDTH })
  }, [imageBlob, isVideo, imageUrl, parsed])

  const handleSaveImage = useCallback(async () => {
    if (!parsed) return
    try {
      const blob = await ensureImageBlob()
      downloadBlob(blob, artFileName(parsed, 'png'))
      setNotice(translate('图片已保存'))
    } catch (saveError) {
      setNotice(saveError instanceof Error ? saveError.message : translate('保存失败'))
    }
  }, [parsed, ensureImageBlob, translate])

  const handleShare = useCallback(async () => {
    if (!parsed) return
    try {
      let blob = imageBlob
      let filename = artFileName(parsed, 'png')
      if (parsed.kind === 'video' && lastVideoBlob) {
        blob = lastVideoBlob
        filename = artFileName(parsed, videoExtension(lastVideoBlob.type))
      }
      if (!blob) blob = await ensureImageBlob()

      const file = new File([blob], filename, { type: blob.type || 'image/png' })
      if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: parsed.title || 'AI Visual',
          text: parsed.subtitle || '',
        })
        return
      }
      downloadBlob(blob, filename)
      setNotice(translate('已保存到本地'))
    } catch (shareError) {
      if (shareError?.name === 'AbortError') return
      try {
        const blob = await ensureImageBlob()
        downloadBlob(blob, artFileName(parsed, 'png'))
        setNotice(translate('分享不可用，已改为下载'))
      } catch {
        setNotice(translate('分享失败'))
      }
    }
  }, [parsed, imageBlob, lastVideoBlob, ensureImageBlob, translate])

  const handleExportVideo = useCallback(async () => {
    if (!parsed || parsed.kind !== 'video' || exporting) return
    setPlaying(false)
    // 远程 API 生成的视频：能下载就取 blob，跨域受限就交给系统打开。
    if (remoteVideoUrl) {
      setExporting(true)
      try {
        const result = await downloadVideo(remoteVideoUrl)
        if (result?.blob) {
          downloadBlob(result.blob, artFileName(parsed, videoExtension(result.blob.type)))
          setNotice(translate('视频已导出'))
        } else if (result?.url || result?.sourceUrl) {
          window.open(result.url || result.sourceUrl, '_blank', 'noopener')
          setNotice(translate('已在新页面打开视频，可长按保存'))
        } else {
          setNotice(result?.message || translate('视频导出失败'))
        }
      } catch (videoError) {
        setNotice(describeGenError(videoError))
      } finally {
        if (mountedRef.current) setExporting(false)
      }
      return
    }
    setExporting(true)
    setExportProgress(0)
    setExportError('')
    try {
      const blob = await createArtVideo(parsed, {
        width: 720,
        onProgress: (value) => {
          if (mountedRef.current) setExportProgress(value)
        },
      })
      if (!mountedRef.current) return
      setLastVideoBlob(blob)
      downloadBlob(blob, artFileName(parsed, videoExtension(blob.type)))
      setNotice(translate('视频已导出'))
    } catch (videoError) {
      if (!mountedRef.current) return
      setExportError(videoError instanceof Error ? videoError.message : translate('视频导出失败'))
    } finally {
      if (mountedRef.current) setExporting(false)
    }
  }, [parsed, exporting, translate, remoteVideoUrl])

  const handleRegenerate = useCallback(() => {
    if (typeof onRegenerate !== 'function') return
    try {
      onRegenerate(parsed)
    } catch {
      /* 外部回调的异常不影响卡片 */
    }
  }, [onRegenerate, parsed])

  /* ------------------------------ 渲染 ------------------------------ */

  if (!parsed) {
    return (
      <figure className="art-card is-invalid" role="alert">
        <div className="art-card-invalid">
          <span className="art-card-invalid-icon" aria-hidden="true">
            ⚠
          </span>
          <strong>{translate('无法解析视觉脚本')}</strong>
          <p>{translate('视觉脚本格式不完整，请让模型重新输出。')}</p>
        </div>
      </figure>
    )
  }

  const displayTitle = parsed.title || translate('AI 视觉稿')
  const className = ['art-card', `is-${parsed.kind}`, status === 'rendering' || status === 'remote' ? 'is-rendering' : ''].filter(Boolean).join(' ')
  const posterWidth = PREVIEW_WIDTH
  const posterHeight = Math.round(posterWidth * (aspect || 1))
  const percent = Math.round(clamp01(progress) * 100)
  const exportPercent = Math.round(clamp01(exportProgress) * 100)

  return (
    <figure className={className}>
      <div className="art-card-stage" style={stageStyle}>
        {isVideo && remoteVideoUrl ? (
          <video
            className="art-card-canvas"
            src={remoteVideoUrl}
            controls
            playsInline
            preload="metadata"
            aria-label={displayTitle}
          />
        ) : isVideo ? (
          <>
            <canvas
              ref={canvasRef}
              className="art-card-canvas"
              width={posterWidth}
              height={posterHeight}
              aria-label={displayTitle}
            />
            {remoteVideoStatus === 'running' ? (
              <div className="art-card-exporting">
                <div className="art-card-spinner" aria-hidden="true" />
                <span>{translate('正在生成视频 {p}%', { p: Math.round(clamp01(remoteVideoProgress) * 100) })}</span>
                <div className="art-card-export-track">
                  <i style={{ width: `${Math.round(clamp01(remoteVideoProgress) * 100)}%` }} />
                </div>
              </div>
            ) : null}
            {remoteVideoStatus === 'error' ? (
              <div className="art-card-error">
                <strong>{translate('视频生成失败')}</strong>
                <p>{remoteVideoError}</p>
              </div>
            ) : null}
            <button
              type="button"
              className={`art-card-overlay-play${playing ? ' is-hidden' : ''}`}
              onClick={handleTogglePlay}
              aria-label={translate('播放')}
              disabled={exporting}
            >
              <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
                <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
              </svg>
            </button>
          </>
        ) : (
          <>
            {imageUrl ? (
              <img
                src={imageUrl}
                alt={displayTitle}
                className={`art-card-image${imageLoaded ? ' is-loaded' : ''}`}
                onLoad={() => setImageLoaded(true)}
                draggable={false}
              />
            ) : null}
            {(status === 'rendering' || status === 'idle' || status === 'remote') && (
              <ArtSkeleton title={parsed.title} />
            )}
            {status === 'remote' && (
              <div className="art-card-remote">
                <span className="art-card-spinner" aria-hidden="true" />
                <span>{translate('正在生成图片…')}</span>
              </div>
            )}
            {status === 'error' && (
              <div className="art-card-error">
                <strong>{translate('图片渲染失败')}</strong>
                <p>{error || translate('请重试。')}</p>
              </div>
            )}
          </>
        )}

        <span className="art-card-kind" aria-hidden="true">
          {isVideo ? translate('视频') : translate('图片')}
        </span>

        {exporting && (
          <div className="art-card-exporting">
            <div className="art-card-spinner" aria-hidden="true" />
            <span>{translate('正在录制 {p}%', { p: exportPercent })}</span>
            <div className="art-card-export-track">
              <i style={{ width: `${exportPercent}%` }} />
            </div>
          </div>
        )}
      </div>

      <figcaption className="art-card-caption">
        <div className="art-card-heading">
          <div className="art-card-title">{displayTitle}</div>
          {parsed.subtitle ? <div className="art-card-subtitle">{parsed.subtitle}</div> : null}
        </div>
        <div className="art-card-meta">
          <span className="art-card-meta-pill">{parsed.aspect}</span>
          {isVideo ? (
            <span className="art-card-meta-pill">
              {timing?.duration || 5}s · {timing?.fps || 30}fps
            </span>
          ) : null}
          {parsed.palette.slice(0, 4).map((color) => (
            <span
              key={color}
              className="art-card-swatch"
              style={{ background: color, boxShadow: `0 0 0 1px ${withAlpha(color, 0.35)}` }}
              aria-hidden="true"
            />
          ))}
        </div>
      </figcaption>

      {isVideo ? (
        <div className="art-card-video-controls">
          <button
            type="button"
            className="art-card-icon-btn"
            onClick={handleTogglePlay}
            aria-label={playing ? translate('暂停') : translate('播放')}
            disabled={exporting}
          >
            {playing ? (
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
                <path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
                <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
              </svg>
            )}
          </button>
          <input
            className="art-card-range"
            type="range"
            min="0"
            max="1000"
            step="1"
            value={Math.round(clamp01(progress) * 1000)}
            onChange={handleSeek}
            aria-label={translate('播放进度')}
            style={{ '--art-progress': `${percent}%` }}
          />
          <span className="art-card-time">
            {formatSeconds(progress * (timing?.duration || 5))} / {formatSeconds(timing?.duration || 5)}
          </span>
          <button
            type="button"
            className="art-card-btn is-primary"
            onClick={handleExportVideo}
            disabled={exporting}
          >
            {exporting ? translate('正在合成…') : translate('导出视频')}
          </button>
        </div>
      ) : null}

      <div className="art-card-actions">
        {typeof onRegenerate === 'function' ? (
          <button type="button" className="art-card-btn" onClick={handleRegenerate}>
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
              <path
                d="M12 5a7 7 0 1 1-6.7 9"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <path d="M4 9l1.6 5 4.8-1.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {translate('重新生成')}
          </button>
        ) : null}
        <button
          type="button"
          className="art-card-btn"
          onClick={handleSaveImage}
          disabled={(status === 'rendering' || status === 'remote') && !isVideo}
        >
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
            <path d="M12 4v10m0 0l-3.6-3.6M12 14l3.6-3.6M5 17.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-1.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {translate('保存图片')}
        </button>
        <button type="button" className="art-card-btn" onClick={handleShare}>
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
            <path d="M12 15V4m0 0L8.5 7.5M12 4l3.5 3.5M6 13v5.5A1.5 1.5 0 0 0 7.5 20h9a1.5 1.5 0 0 0 1.5-1.5V13" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {translate('分享')}
        </button>
      </div>

      {exportError ? (
        <div className="art-card-notice is-error" role="status">
          <div>
            <strong>{translate('视频导出失败')}</strong>
            <p>{exportError}</p>
            <p className="art-card-notice-hint">
              {isVideoCaptureSupported()
                ? translate('可以重试，或先保存封面图片。')
                : translate('当前环境无法录制视频，已为你保留逐帧图片导出。')}
            </p>
          </div>
          <button type="button" className="art-card-btn" onClick={handleSaveImage}>
            {translate('保存封面图片')}
          </button>
        </div>
      ) : null}

      {notice ? (
        <div className="art-card-toast" role="status">
          {notice}
        </div>
      ) : null}
    </figure>
  )
}

function clamp01(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return n < 0 ? 0 : n > 1 ? 1 : n
}

function ArtSkeleton({ title }) {
  return (
    <div className="art-skeleton" aria-hidden="true">
      <div className="art-skeleton-glow" />
      <div className="art-skeleton-bar is-short" />
      <div className="art-skeleton-title">{title || 'AI Visual'}</div>
      <div className="art-skeleton-lines">
        <span />
        <span />
        <span className="is-short" />
      </div>
    </div>
  )
}
