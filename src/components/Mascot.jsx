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
  '刚刚那个回答……我觉得还行吧？',
  '宿主，草莓蛋糕什么时候到呀？',
  '尾巴自己会动，我也没办法。',
  '你点的每一句话我都有在听哦。',
  '别皱眉，问题会解决的啦。',
  '困了就睡吧，我又不会跑。',
  '今天的风好像有点咸。',
  '再摸一会儿就继续干活好不好？',
  '我可是很会游泳的鱼，别小看我。',
  '要不要听我讲个冷笑话？',
  '手冷的话，可以把手放我这边。',
  '刚才那个任务，其实我有点紧张。',
  '嗯……我在发呆，被你抓到了。',
  '宿主今天也很努力呢。',
  '偷偷告诉你，我最喜欢被戳脸。',
]

const HEAD_LINES = [
  '头发要摸秃啦～',
  '欸嘿，被摸头了。',
  '再摸就要收费咯。',
  '唔，手法不错嘛。',
  '头、头发别乱揉啦～',
  '这样下去我会长不高的。',
]

const BODY_LINES = [
  '戳我干嘛呀？',
  '痒痒的欸。',
  '再点一下我就跳给你看。',
  '啊，被发现了。',
  '嘿嘿，你好呀。',
  '有事情要我做吗？',
  '别戳啦，尾巴都乱了。',
  '我在这里呢，一直都在。',
]

const LONG_LINES = [
  '唔……被捏住了。',
  '长按会让我害羞的啦。',
  '停、停手，别拖我出去呀。',
  '喂喂，要被拖走了——',
  '这个动作有点犯规哦。',
]

const IDLE_LINES = [
  '……（尾巴晃了两下）',
  '嗯？宿主还没回来吗。',
  '我在数天花板上的星星。',
  '（偷偷打了个哈欠）',
  '安静的时候，海水声最好听。',
]

const OFFICIAL_MODEL = 'live2d/model/c_0120.model3.json'
const POS_KEY = 'dsc.mascot.pos'
/** 底图基准尺寸，实际大小 = 基准 × 设置里的百分比。 */
const BASE_WIDTH = 150
const BASE_HEIGHT = 204

/** 位置按视口比例存，换屏幕尺寸也不会跑丢。 */
function loadPos() {
  try {
    const raw = localStorage.getItem(POS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (typeof parsed?.rx !== 'number' || typeof parsed?.ry !== 'number') return null
    if (parsed.rx < 0 || parsed.rx > 1 || parsed.ry < 0 || parsed.ry > 1) return null
    return parsed
  } catch {
    return null
  }
}

function savePos(pos) {
  try { localStorage.setItem(POS_KEY, JSON.stringify(pos)) } catch { /* ignore */ }
}

/**
 * 看板娘：官方形象是「大肥鱼」鲸鱼娘 Live2D（Cubism 4）。
 * 渲染交给 PIXI + Live2D，限制 30fps、页面隐藏即停，兼顾性能。
 * 支持拖动、单击互动、长按互动；大小跟随设置里的百分比。
 */
export default function Mascot({ hidden = false }) {
  const [config] = useMascotConfig()
  const [bubble, setBubble] = useState('')
  const [bouncing, setBouncing] = useState(false)
  const [failed, setFailed] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [pos, setPos] = useState(loadPos)
  const hideTimer = useRef(0)
  const bounceTimer = useRef(0)
  const canvasRef = useRef(null)
  const modelRef = useRef(null)
  const dockRef = useRef(null)
  const dragRef = useRef(null)
  const pressRef = useRef({ timer: 0, fired: false, moved: false })
  const lastPokeRef = useRef(0)
  const idleTimer = useRef(0)

  const customImage = config.mode === 'image' && Boolean(config.customSrc)
  const customModel = config.mode === 'custom'
  const useLive2D = !customImage && !failed
  const scale = config.size || 1
  const canvasWidth = Math.round(BASE_WIDTH * scale)
  const canvasHeight = Math.round(BASE_HEIGHT * scale)

  useEffect(() => () => {
    window.clearTimeout(hideTimer.current)
    window.clearTimeout(bounceTimer.current)
    window.clearTimeout(idleTimer.current)
    window.clearTimeout(pressRef.current.timer)
  }, [])

  // 换了模型/模式就重新试一次，别被上一次的失败卡死。
  useEffect(() => { setFailed(false) }, [config.mode, config.customModel])

  /* ------------------------------ Live2D ------------------------------ */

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
          width: canvasWidth,
          height: canvasHeight,
        })
        // 闲置形象没必要跑满帧：30fps 足够，省电也省温。
        app.ticker.maxFPS = 30
        // PIXI 会写死 canvas 的内联尺寸，这里重新按缩放比覆盖一次，滑块才有效果。
        app.view.style.width = `${canvasWidth}px`
        app.view.style.height = `${canvasHeight}px`
        const { url: modelUrl, revoke } = await resolveModelUrl(customModel)
        blobUrls = revoke
        model = await Live2DModel.from(modelUrl, { autoInteract: false, autoUpdate: true, idleMotionGroup: 'idle' })
        if (disposed) {
          try { model.destroy() } catch { /* ignore */ }
          try { app.destroy(true, { children: true }) } catch { /* ignore */ }
          return
        }
        const fit = (canvasHeight - 8) / (model.height || canvasHeight)
        model.scale.set(Math.min(fit, (canvasWidth - 4) / (model.width || canvasWidth)))
        model.anchor.set(0.5, 1)
        model.x = canvasWidth / 2
        model.y = canvasHeight
        // 命中区交给 DOM 层处理，模型本身不抢事件。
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
        if (!disposed) {
          setFailed(true)
          // 别让用户对着空白发呆：明确说一句，并提示重新导入。
          setBubble('这个 Live2D 模型加载不了，先用回内建形象啦～到设置里换一个模型包吧。')
          window.clearTimeout(hideTimer.current)
          hideTimer.current = window.setTimeout(() => setBubble(''), 6000)
        }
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
  }, [hidden, config.enabled, useLive2D, customModel, canvasWidth, canvasHeight])

  /* ------------------------------ 互动 ------------------------------ */

  /** 从模型自带的所有动作组里挑一个，别只死盯 idle。 */
  const playMotion = useCallback((prefer = '') => {
    const model = modelRef.current
    if (!model) return
    try {
      const definitions = model.internalModel?.motionManager?.definitions || {}
      const groups = Object.keys(definitions).filter((name) => definitions[name]?.length)
      if (!groups.length) {
        model.motion?.('idle')
        return
      }
      const pools = prefer && groups.includes(prefer)
        ? [prefer, ...groups.filter((name) => name !== prefer && name !== 'idle')]
        : groups.filter((name) => name !== 'idle')
      const pool = pools.length ? pools : groups
      const group = pool[Math.floor(Math.random() * pool.length)]
      const index = Math.floor(Math.random() * Math.max(1, definitions[group].length))
      model.motion(group, index, 3)
    } catch { /* ignore */ }
  }, [])

  const playExpression = useCallback(() => {
    const model = modelRef.current
    if (!model) return
    try {
      const settings = model.internalModel?.settings || {}
      const names = (settings.expressions || []).map((item) => item.Name || item.name).filter(Boolean)
      if (names.length) {
        model.expression(names[Math.floor(Math.random() * names.length)], 0.25)
        return
      }
      // 老版本回退：按索引轮着来
      model.expression(Math.floor(Math.random() * 8), 0.25)
    } catch { /* ignore */ }
  }, [])

  const showBubble = useCallback((line, ms = 3600) => {
    setBubble(line)
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => setBubble(''), ms)
  }, [])

  const bounce = useCallback(() => {
    setBouncing(true)
    window.clearTimeout(bounceTimer.current)
    bounceTimer.current = window.setTimeout(() => setBouncing(false), 560)
  }, [])

  const poke = useCallback((zone = 'body') => {
    const now = Date.now()
    // 单击在移动端可能同时触发 pointerup 和 click，这里兜一下，别一句话弹两次。
    if (now - lastPokeRef.current < 260) return
    lastPokeRef.current = now
    const head = zone === 'head'
    const pool = head ? HEAD_LINES : (Math.random() > 0.5 ? BODY_LINES : LINES)
    showBubble(pool[Math.floor(Math.random() * pool.length)])
    bounce()
    playMotion(head ? 'tap_head' : 'tap_body')
    if (Math.random() > 0.45) playExpression()
    if (Math.random() > 0.7) playMotion('')
  }, [bounce, playExpression, playMotion, showBubble])

  const longPress = useCallback(() => {
    showBubble(LONG_LINES[Math.floor(Math.random() * LONG_LINES.length)], 2600)
    bounce()
    playMotion('special')
  }, [bounce, playMotion, showBubble])

  /* ------------------------------ 拖动 ------------------------------ */

  const onPointerDown = (event) => {
    if (event.button != null && event.button > 0) return
    const rect = dockRef.current?.getBoundingClientRect()
    if (!rect) return
    dragRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originLeft: rect.left,
      originTop: rect.top,
      width: rect.width,
      height: rect.height,
    }
    pressRef.current.moved = false
    pressRef.current.fired = false
    window.clearTimeout(pressRef.current.timer)
    pressRef.current.timer = window.setTimeout(() => {
      if (pressRef.current.moved) return
      pressRef.current.fired = true
      longPress()
    }, 520)
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* ignore */ }
  }

  const onPointerMove = (event) => {
    const drag = dragRef.current
    if (!drag) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (!drag.moved && Math.hypot(dx, dy) < 6) return
    if (!drag.moved) {
      drag.moved = true
      pressRef.current.moved = true
      window.clearTimeout(pressRef.current.timer)
      setDragging(true)
    }
    const maxLeft = Math.max(4, window.innerWidth - drag.width - 4)
    const maxTop = Math.max(4, window.innerHeight - drag.height - 4)
    const left = Math.min(maxLeft, Math.max(4, drag.originLeft + dx))
    const top = Math.min(maxTop, Math.max(4, drag.originTop + dy))
    const next = {
      rx: left / Math.max(1, window.innerWidth),
      ry: top / Math.max(1, window.innerHeight),
    }
    drag.left = left
    drag.top = top
    setPos(next)
  }

  const endDrag = (event) => {
    const drag = dragRef.current
    window.clearTimeout(pressRef.current.timer)
    if (drag) {
      try { event?.currentTarget?.releasePointerCapture?.(drag.id) } catch { /* ignore */ }
      if (drag.moved) savePos({ rx: drag.left / Math.max(1, window.innerWidth), ry: drag.top / Math.max(1, window.innerHeight) })
    }
    const tapped = Boolean(drag) && !drag.moved && !pressRef.current.fired
    dragRef.current = null
    setDragging(false)
    // 直接在这里判定「点了一下」，不依赖 click 事件——移动端 pointer capture 时
    // click 有时不会派发，表现就是「只有长按有反应」。
    if (tapped) {
      const rect = dockRef.current?.getBoundingClientRect()
      const zone = rect && event?.clientY != null && (event.clientY - rect.top) < rect.height * 0.45 ? 'head' : 'body'
      poke(zone)
    }
  }

  const onClick = (event) => {
    if (pressRef.current.fired) {
      pressRef.current.fired = false
      return
    }
    if (dragRef.current?.moved) return
    const rect = event.currentTarget.getBoundingClientRect()
    const zone = event.clientY - rect.top < rect.height * 0.45 ? 'head' : 'body'
    poke(zone)
  }

  const dockStyle = useMemo(() => {
    const base = { '--mascot-scale': String(scale) }
    if (!pos) return base
    return {
      ...base,
      left: `${Math.round(pos.rx * 1000) / 10}%`,
      top: `${Math.round(pos.ry * 1000) / 10}%`,
      right: 'auto',
      bottom: 'auto',
    }
  }, [pos, scale])

  // 没人理她的时候也会自言自语，更像个人而不是一张贴纸。
  const bubbleRef = useRef('')
  useEffect(() => { bubbleRef.current = bubble }, [bubble])
  useEffect(() => {
    if (hidden || !config.enabled) return undefined
    let alive = true
    const schedule = () => {
      idleTimer.current = window.setTimeout(() => {
        if (!alive) return
        if (!bubbleRef.current && !dragRef.current) {
          setBubble(IDLE_LINES[Math.floor(Math.random() * IDLE_LINES.length)])
          window.clearTimeout(hideTimer.current)
          hideTimer.current = window.setTimeout(() => setBubble(''), 3200)
          if (Math.random() > 0.6) playExpression()
        }
        schedule()
      }, 26000 + Math.random() * 34000)
    }
    schedule()
    return () => {
      alive = false
      window.clearTimeout(idleTimer.current)
    }
  }, [hidden, config.enabled, playExpression])

  if (hidden || !config.enabled) return null

  return (
    <div
      ref={dockRef}
      className={`mascot-dock${customImage ? ' is-custom' : ''}${dragging ? ' is-dragging' : ''}${pos ? ' is-placed' : ''}`}
      style={dockStyle}
      aria-live="polite"
    >
      {bubble && <div className="mascot-bubble">{bubble}</div>}
      <button
        type="button"
        className={`mascot-figure${bouncing ? ' is-bounce' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={onClick}
        onContextMenu={(event) => event.preventDefault()}
        aria-label={customImage ? (config.customName || '自定义看板娘') : '大肥鱼看板娘'}
      >
        {customImage ? (
          <img className="mascot-custom-img" src={config.customSrc} alt={config.customName || '自定义看板娘'} />
        ) : useLive2D ? (
          <canvas
            ref={canvasRef}
            className="mascot-canvas"
            width={canvasWidth}
            height={canvasHeight}
            style={{ width: `${canvasWidth}px`, height: `${canvasHeight}px` }}
          />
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
