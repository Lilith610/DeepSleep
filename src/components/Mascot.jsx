import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import JSZip from 'jszip'
import { loadMascotModel, useMascotConfig } from '../lib/mascot.js'
import WhaleGirl from './MascotSvg.jsx'
import '../app-mascot.css'

const LINES = [
  '今天也要好好吃饭呀～',
  '摸鱼一时爽，一直摸鱼一直爽。',
  '这个 Bug 不是你的错，是它先动手的。',
  '记得多喝水，别一直盯着屏幕。',
  '要一起去看海吗？我会游泳哦。',
  '写累了就休息一下，我替你看着进度。',
  '嗯？又在偷偷摸鱼？',
]

const OFFICIAL_MODEL = 'live2d/model/c_0120.model3.json'
const EXPRESSIONS = ['开心兴奋', '脸红', '星星眼', '开心兴奋', '爱心眼']

/**
 * 看板娘：官方形象是「大肥鱼」鲸鱼娘 Live2D（Cubism 4）。
 * 渲染交给 PIXI + Live2D，限制 30fps、页面隐藏即停，兼顾性能。
 * 运行时缺失或模型加载失败时退回内建矢量形象。
 */
export default function Mascot({ hidden = false }) {
  const [config] = useMascotConfig()
  const [bubble, setBubble] = useState('')
  const [bouncing, setBouncing] = useState(false)
  const [failed, setFailed] = useState(false)
  const hideTimer = useRef(0)
  const bounceTimer = useRef(0)
  const canvasRef = useRef(null)
  const modelRef = useRef(null)
  const customImage = config.mode === 'image' && Boolean(config.customSrc)
  const customModel = config.mode === 'custom'
  const useLive2D = !customImage && !failed
  

  useEffect(() => () => {
    window.clearTimeout(hideTimer.current)
    window.clearTimeout(bounceTimer.current)
  }, [])

  useEffect(() => {
    if (hidden || !config.enabled || !useLive2D || !canvasRef.current) return undefined
    let disposed = false
    let app = null
    let model = null
    let onVisibility = null
    let blobUrls = []

    const boot = async () => {
      try {
        const { Live2DModel, Ticker } = window.PIXI.live2d ? { Live2DModel: window.PIXI.live2d.Live2DModel, Ticker: window.PIXI.Ticker } : {}
        if (!Live2DModel) throw new Error('Live2D runtime missing')
        Live2DModel.registerTicker(Ticker)
        app = new window.PIXI.Application({
          view: canvasRef.current,
          backgroundAlpha: 0,
          antialias: true,
          preserveDrawingBuffer: true,
          powerPreference: 'low-power',
          autoDensity: true,
          resolution: Math.min(2, window.devicePixelRatio || 1),
          width: 220,
          height: 300,
        })
        // 闲置形象没必要跑满帧：30fps 足够，省电也省温。
        app.ticker.maxFPS = 30
        const { url: modelUrl, revoke } = await resolveModelUrl(customModel)
        blobUrls = revoke
        model = await Live2DModel.from(modelUrl, { autoInteract: false, autoUpdate: true, idleMotionGroup: 'idle' })
        if (disposed) {
          try { model.destroy() } catch { /* ignore */ }
          try { app.destroy(true, { children: true }) } catch { /* ignore */ }
          return
        }
        model.anchor.set(0.5, 1)
        model.x = 110
        model.y = 300
        const scale = Math.min(1, 292 / (model.height || 292))
        model.scale.set(scale)
        model.eventMode = 'none'
        app.stage.addChild(model)
        modelRef.current = model
        onVisibility = () => {
          if (!app) return
          if (document.hidden) app.ticker.stop()
          else app.ticker.start()
        }
        document.addEventListener('visibilitychange', onVisibility)
      } catch (error) {
        console.warn('[mascot] Live2D 不可用，使用内建形象', error)
        try { app?.destroy(true, { children: true }) } catch { /* ignore */ }
        modelRef.current = null
        if (!disposed) setFailed(true)
      }
    }

    boot()

    return () => {
      disposed = true
      if (onVisibility) document.removeEventListener('visibilitychange', onVisibility)
      try { model?.destroy() } catch { /* ignore */ }
      try { app?.destroy(true, { children: true }) } catch { /* ignore */ }
      blobUrls.forEach((url) => { try { URL.revokeObjectURL(url) } catch { /* ignore */ } })
      modelRef.current = null
    }
  }, [hidden, config.enabled, useLive2D, customModel])

  const poke = useCallback(() => {
    const line = LINES[Math.floor(Math.random() * LINES.length)]
    setBubble(line)
    setBouncing(true)
    const model = modelRef.current
    if (model?.expression) {
      const name = EXPRESSIONS[Math.floor(Math.random() * EXPRESSIONS.length)]
      try { model.expression(name, 0.25) } catch { /* ignore */ }
    }
    if (model?.motion) {
      try { model.motion('idle') } catch { /* ignore */ }
    }
    window.clearTimeout(hideTimer.current)
    window.clearTimeout(bounceTimer.current)
    bounceTimer.current = window.setTimeout(() => setBouncing(false), 560)
    hideTimer.current = window.setTimeout(() => setBubble(''), 3600)
  }, [])

  const style = useMemo(() => ({ '--mascot-scale': String(config.size || 1) }), [config.size])

  if (hidden || !config.enabled) return null

  return (
    <div className={`mascot-dock${customImage ? ' is-custom' : ''}`} style={style} aria-live="polite">
      {bubble && <div className="mascot-bubble">{bubble}</div>}
      <button
        type="button"
        className={`mascot-figure${bouncing ? ' is-bounce' : ''}`}
        onClick={poke}
        aria-label={customImage ? (config.customName || '自定义看板娘') : '大肥鱼看板娘'}
      >
        {customImage ? (
          <img className="mascot-custom-img" src={config.customSrc} alt={config.customName || '自定义看板娘'} />
        ) : useLive2D ? (
          <canvas ref={canvasRef} className="mascot-canvas" width="220" height="300" />
        ) : (
          <WhaleGirl />
        )}
      </button>
    </div>
  )
}

const MODEL_FILE_RE = /\.(png|jpe?g|webp|bmp|moc3|json|motion3\.json|exp3\.json|physics3\.json|cdi3\.json)$/i

/** 自定义 Live2D：解压 zip，把纹理/动作/表情全部换成 blob URL，再交给播放器。 */
async function resolveModelUrl(useCustom) {
  if (!useCustom) return { url: new URL(OFFICIAL_MODEL, document.baseURI).href, revoke: [] }
  const stored = await loadMascotModel()
  if (!stored?.buffer) throw new Error('还没有导入自定义 Live2D 模型')
  const zip = await JSZip.loadAsync(stored.buffer)
  const modelPath = Object.keys(zip.files).find((name) => /\.model3\.json$/i.test(name) && !zip.files[name].dir)
  if (!modelPath) throw new Error('压缩包里找不到 .model3.json')
  const base = modelPath.includes('/') ? modelPath.slice(0, modelPath.lastIndexOf('/') + 1) : ''
  const revoke = []
  const cache = new Map()

  const makeUrl = async (rel) => {
    if (!rel || /^(data:|blob:|https?:)/i.test(rel)) return rel
    const clean = rel.replace(/^\.\//, '')
    const candidates = [base + clean, clean]
    const hit = candidates.find((path) => zip.file(path))
    if (!hit) return rel
    if (cache.has(hit)) return cache.get(hit)
    const blob = await zip.file(hit).async('blob')
    const url = URL.createObjectURL(blob)
    revoke.push(url)
    cache.set(hit, url)
    return url
  }

  const rewrite = async (value) => {
    if (typeof value === 'string') return MODEL_FILE_RE.test(value) ? makeUrl(value) : value
    if (Array.isArray(value)) {
      const out = []
      for (const item of value) out.push(await rewrite(item))
      return out
    }
    if (value && typeof value === 'object') {
      const out = {}
      for (const [key, item] of Object.entries(value)) out[key] = await rewrite(item)
      return out
    }
    return value
  }

  const json = JSON.parse(await zip.file(modelPath).async('string'))
  const resolved = await rewrite(json)
  const jsonUrl = URL.createObjectURL(new Blob([JSON.stringify(resolved)], { type: 'application/json' }))
  revoke.push(jsonUrl)
  return { url: jsonUrl, revoke }
}
