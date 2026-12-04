/**
 * AI 视觉工坊 · 视频渲染 / 录制
 *
 * 做法很直接：Canvas 按 fps 逐帧重绘视觉脚本，用 captureStream(fps) 把画面喂给
 * MediaRecorder，录成 Blob。整个过程实时进行，所以总时长就是 spec.duration（3–8 秒）。
 *
 * 容错：
 * - 没有 MediaRecorder / captureStream 时抛中文错误，由 ArtCard 降级成「导出图片」。
 * - 编码格式按 vp9 → webm → mp4 依次尝试，最后允许浏览器默认编码。
 * - 无论成功失败都会停止流轨道，避免相机指示灯 / 内存泄漏。
 */

import { ART_ASPECTS, clamp, createArtScene, normalizeArtSpec } from './artgen.js'

const MIME_CANDIDATES = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4']

export const DEFAULT_VIDEO_WIDTH = 720

const sceneCache = new WeakMap()

/* =============================== 能力检测 =============================== */

export function isVideoCaptureSupported() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  if (typeof MediaRecorder === 'undefined') return false
  if (typeof HTMLCanvasElement === 'undefined') return false
  return typeof HTMLCanvasElement.prototype.captureStream === 'function'
}

/**
 * 依次尝试 vp9 → webm → mp4，最后交给浏览器默认编码。
 * 任何一步构造失败都继续下一个候选，全部失败才抛中文错误。
 */
function createVideoRecorder(stream, videoBitsPerSecond) {
  let lastError = null
  const canCheck = typeof MediaRecorder.isTypeSupported === 'function'
  for (const mimeType of MIME_CANDIDATES) {
    if (canCheck && !MediaRecorder.isTypeSupported(mimeType)) continue
    try {
      return new MediaRecorder(stream, { mimeType, videoBitsPerSecond })
    } catch (error) {
      lastError = error
    }
  }
  try {
    return new MediaRecorder(stream, { videoBitsPerSecond })
  } catch (error) {
    lastError = error
  }
  const reason = lastError && lastError.message ? `（${lastError.message}）` : ''
  throw new Error(`当前浏览器不支持视频编码（WebM / MP4），无法导出视频${reason}`)
}

/** 根据 blob 的 mime 给下载扩展名。 */
export function videoExtension(type) {
  return /mp4/i.test(type || '') ? 'mp4' : 'webm'
}

/** 读取 spec 里的时长 / 帧率 / 尺寸，给播放器做时间轴用。 */
export function getVideoTiming(inputSpec, options = {}) {
  const spec = normalizeArtSpec(inputSpec)
  const width = Math.round(options.width || DEFAULT_VIDEO_WIDTH)
  const height = Math.round(width * (ART_ASPECTS[spec.aspect] || 1))
  return {
    fps: clamp(spec.fps, 12, 60),
    duration: clamp(spec.duration, 3, 8),
    aspect: spec.aspect,
    width,
    height,
  }
}

/* =============================== 预览绘制 =============================== */

function getCanvasScene(canvas, inputSpec) {
  if (!canvas || typeof document === 'undefined') return null
  let width = canvas.width
  let height = canvas.height
  if (!width || !height) {
    const spec = normalizeArtSpec(inputSpec)
    width = DEFAULT_VIDEO_WIDTH
    height = Math.round(width * (ART_ASPECTS[spec.aspect] || 1))
    canvas.width = width
    canvas.height = height
  }
  const cached = sceneCache.get(canvas)
  const sameSource =
    cached &&
    cached.width === width &&
    cached.height === height &&
    cached.source === inputSpec
  if (sameSource) return cached.scene

  const scene = createArtScene(inputSpec, { width, height, dpr: 1, animate: true })
  sceneCache.set(canvas, { source: inputSpec, width, height, scene })
  return scene
}

/**
 * 把某一进度（0–1）的画面画到 canvas 上，用于预览 / 拖动进度条。
 * @param {HTMLCanvasElement} canvas
 * @param {object|string} spec
 * @param {number} progress 0–1
 */
export function paintArtVideoFrame(canvas, spec, progress = 0) {
  if (!canvas || typeof document === 'undefined') return
  const scene = getCanvasScene(canvas, spec)
  if (!scene) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  scene.paint(ctx, clamp(progress, 0, 1))
}

/** 释放某块 canvas 的预览场景缓存（组件卸载时可选调用）。 */
export function releaseArtVideoScene(canvas) {
  if (canvas && sceneCache.has(canvas)) sceneCache.delete(canvas)
}

/* =============================== 视频录制 =============================== */

/**
 * 把视觉脚本录成视频。
 *
 * @param {object|string} inputSpec
 * @param {{
 *   canvas?: HTMLCanvasElement,
 *   onProgress?: (progress: number) => void,
 *   width?: number,
 *   bitrate?: number,
 * }} options
 * @returns {Promise<Blob>} 通常为 webm（Safari 可能给出 mp4）
 */
export function createArtVideo(inputSpec, options = {}) {
  const { canvas: providedCanvas, onProgress, width, bitrate } = options

  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      reject(new Error('当前环境不支持视频导出。'))
      return
    }
    if (typeof MediaRecorder === 'undefined') {
      reject(new Error('当前浏览器不支持 MediaRecorder，无法录制视频。可以改为导出图片。'))
      return
    }

    const spec = normalizeArtSpec(inputSpec)
    const canvas = providedCanvas || document.createElement('canvas')
    if (providedCanvas) {
      // 外部传进来的 canvas 可能还没定尺寸，补一个合理的。
      if (!canvas.width || !canvas.height) {
        const w = Math.round(width || DEFAULT_VIDEO_WIDTH)
        canvas.width = w
        canvas.height = Math.round(w * (ART_ASPECTS[spec.aspect] || 1))
      }
    } else {
      const w = Math.round(width || DEFAULT_VIDEO_WIDTH)
      canvas.width = w
      canvas.height = Math.round(w * (ART_ASPECTS[spec.aspect] || 1))
    }

    if (typeof canvas.captureStream !== 'function') {
      reject(new Error('当前浏览器不支持 canvas.captureStream，无法录制视频。可以改为导出图片。'))
      return
    }

    const ctx = canvas.getContext('2d')
    if (!ctx) {
      reject(new Error('无法创建 Canvas 2D 上下文，视频导出失败。'))
      return
    }

    const duration = clamp(spec.duration, 3, 8) * 1000
    const fps = clamp(spec.fps, 12, 60)
    const scene = createArtScene(spec, { width: canvas.width, height: canvas.height, dpr: 1, animate: true })

    let stream = null
    let recorder = null
    let rafId = 0
    let watchdog = 0
    let stopTimer = 0
    let settled = false

    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId)
      if (watchdog) clearTimeout(watchdog)
      if (stopTimer) clearTimeout(stopTimer)
      try {
        if (stream) stream.getTracks().forEach((track) => track.stop())
      } catch {
        /* 轨道已停止 */
      }
    }

    const fail = (error) => {
      if (settled) return
      settled = true
      cleanup()
      try {
        if (recorder && recorder.state !== 'inactive') recorder.stop()
      } catch {
        /* 已经停了 */
      }
      reject(error instanceof Error ? error : new Error('视频录制失败，请重试。'))
    }

    const succeed = (blob) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(blob)
    }

    try {
      scene.paint(ctx, 0)
      stream = canvas.captureStream(fps)
      const bitsPerSecond = Math.round(bitrate || (canvas.width >= 900 ? 5200000 : 3600000))
      recorder = createVideoRecorder(stream, bitsPerSecond)

      const chunks = []
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunks.push(event.data)
      }
      recorder.onerror = (event) => {
        fail((event && event.error) || new Error('视频录制失败，请重试。'))
      }
      recorder.onstop = () => {
        if (settled) return
        const type = (recorder && recorder.mimeType) || 'video/webm'
        const blob = new Blob(chunks, { type })
        if (!blob.size) {
          fail(new Error('视频录制失败：没有生成有效数据，请重试。'))
          return
        }
        if (onProgress) onProgress(1)
        succeed(blob)
      }

      const startedAt = performance.now()
      const tick = (now) => {
        if (settled) return
        const elapsed = Math.max(0, now - startedAt)
        const progress = Math.min(1, elapsed / duration)
        try {
          scene.paint(ctx, progress)
        } catch (error) {
          fail(error)
          return
        }
        if (onProgress) onProgress(Math.min(0.98, progress))
        if (progress < 1) {
          rafId = requestAnimationFrame(tick)
          return
        }
        // 补画最终帧，等编码器吃进去再停，避免结尾黑屏 / 截断。
        try {
          scene.paint(ctx, 1)
        } catch {
          /* 最后一帧失败不影响已录内容 */
        }
        if (onProgress) onProgress(0.99)
        stopTimer = setTimeout(() => {
          try {
            if (recorder && recorder.state !== 'inactive') recorder.stop()
          } catch (error) {
            fail(error)
          }
        }, 120)
      }

      recorder.start(120)
      if (onProgress) onProgress(0)
      rafId = requestAnimationFrame(tick)
      // 页面被切到后台时 rAF 会暂停，用看门狗兜底结束录制。
      watchdog = setTimeout(() => {
        if (settled) return
        if (rafId) cancelAnimationFrame(rafId)
        try {
          if (recorder && recorder.state !== 'inactive') recorder.stop()
        } catch {
          fail(new Error('视频录制超时，请重试。'))
        }
      }, duration + 6000)
    } catch (error) {
      fail(error)
    }
  })
}
