/**
 * AI 视觉工坊 · 图片渲染器
 *
 * 模型只输出一段「视觉脚本」JSON，这里用 Canvas 2D 把它排成一张真正好看的图：
 * 多层渐变 / mesh 光斑 / 网格 / 噪点，玻璃卡片，六种内容块，自动换行与自动缩字号。
 *
 * 设计约束：
 * - 零依赖，纯 Canvas 2D，所有绘制都在同一帧内完成。
 * - 所有对外函数都不依赖 React。
 * - 非法 / 缺字段的 spec 一律走默认值，不抛异常。
 * - 噪点 pattern、测量 canvas 全局缓存，避免每帧重新生成。
 *
 * 布局单位：逻辑像素，宽度取 opts.width（默认 1080），高度按 aspect 推导。
 * 实际画布按 opts.dpr 放大（默认 2 倍），保证手机上足够锐利。
 */

/* ================================= 常量 ================================= */

export const ART_ASPECTS = {
  '1:1': 1,
  '4:5': 1.25,
  '16:9': 9 / 16,
  '9:16': 16 / 9,
}

export const ART_BLOCK_TYPES = ['heading', 'text', 'quote', 'stat', 'list', 'shape', 'badge']
export const ART_EFFECTS = ['grain', 'bloom', 'vignette', 'scanline']
export const ART_MOTIONS = ['drift', 'parallax', 'reveal', 'loop']
export const ART_BACKGROUNDS = ['gradient', 'mesh', 'noise', 'grid', 'none']

const DEFAULT_PALETTE = ['#4d6bfe', '#8b5cf6', '#38d9f5']

const FONT_STACK =
  '"PingFang SC", "HarmonyOS Sans SC", "Noto Sans SC", "Microsoft YaHei", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'

const MAX_BLOCKS = 24
const BG_SCALE = 1.26 // 背景层比画布大一圈，给 drift / parallax 留位移余量

/* =============================== 颜色工具 =============================== */

export function clamp(value, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return min
  return n < min ? min : n > max ? max : n
}

/** #rgb / #rrggbb / #rrggbbaa -> { r, g, b, a }，非法返回 null。 */
export function hexToRgb(hex) {
  if (typeof hex !== 'string') return null
  let value = hex.trim().replace(/^#/, '')
  if (value.length === 3 || value.length === 4) {
    value = value
      .split('')
      .map((c) => c + c)
      .join('')
  }
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(value)) return null
  const num = parseInt(value.slice(0, 6), 16)
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
    a: value.length === 8 ? parseInt(value.slice(6, 8), 16) / 255 : 1,
  }
}

export function rgbToHex(r, g, b) {
  const to = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0')
  return `#${to(r)}${to(g)}${to(b)}`
}

/** WCAG 相对亮度（0–1）。 */
export function relativeLuminance(hex) {
  const rgb = hexToRgb(hex)
  if (!rgb) return 0
  const channel = (v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b)
}

/** 浅色底返回 true。 */
export function isLightColor(hex) {
  return relativeLuminance(hex) > 0.52
}

/** 根据底色自动选黑 / 白文字。 */
export function pickTextColor(backgroundHex) {
  return isLightColor(backgroundHex) ? '#111318' : '#ffffff'
}

export function lighten(hex, amount = 0.1) {
  return mixHex(hex, '#ffffff', clamp(amount, 0, 1))
}

export function darken(hex, amount = 0.1) {
  return mixHex(hex, '#000000', clamp(amount, 0, 1))
}

export function mixHex(a, b, t = 0.5) {
  const ca = hexToRgb(a) || { r: 0, g: 0, b: 0 }
  const cb = hexToRgb(b) || { r: 255, g: 255, b: 255 }
  const k = clamp(t, 0, 1)
  return rgbToHex(ca.r + (cb.r - ca.r) * k, ca.g + (cb.g - ca.g) * k, ca.b + (cb.b - ca.b) * k)
}

/** #rgb / #rrggbb -> rgba(...)；已经是 rgba()/hsl() 时原样返回。 */
export function withAlpha(color, alpha) {
  if (typeof color !== 'string') return `rgba(255,255,255,${clamp(alpha, 0, 1)})`
  const trimmed = color.trim()
  if (!trimmed.startsWith('#')) return trimmed
  const rgb = hexToRgb(trimmed)
  if (!rgb) return `rgba(255,255,255,${clamp(alpha, 0, 1)})`
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${clamp(alpha * (rgb.a ?? 1), 0, 1)})`
}

/* =============================== spec 处理 =============================== */

function hashString(str) {
  let hash = 2166136261
  const text = String(str ?? '')
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function mulberry32(seed) {
  let a = seed >>> 0
  return function next() {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function toText(value) {
  if (value == null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map(toText).filter(Boolean).join(' · ')
  return ''
}

function toNumber(value, fallback) {
  const n = typeof value === 'number' ? value : parseFloat(value)
  return Number.isFinite(n) ? n : fallback
}

function sanitizePalette(input) {
  const list = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/[\s,]+/) : []
  const colors = []
  for (const item of list) {
    const hex = typeof item === 'string' ? item.trim() : ''
    if (hexToRgb(hex) && !colors.includes(hex.toLowerCase())) colors.push(hex)
    if (colors.length >= 6) break
  }
  if (colors.length >= 3) return colors
  const base = colors[0] || DEFAULT_PALETTE[0]
  const fillers = [base, lighten(base, 0.24), darken(base, 0.28), mixHex(base, '#8b5cf6', 0.55), mixHex(base, '#38d9f5', 0.45)]
  for (const filler of fillers) {
    if (colors.length >= 3) break
    if (!colors.includes(filler)) colors.push(filler)
  }
  return colors.length ? colors : DEFAULT_PALETTE.slice()
}

function normalizeAlign(value) {
  return value === 'center' ? 'center' : value === 'right' ? 'right' : 'left'
}

function normalizeBlock(raw, index) {
  if (typeof raw === 'string') {
    const text = toText(raw).trim()
    return text ? { type: 'text', text, align: 'left' } : null
  }
  if (!raw || typeof raw !== 'object') return null
  const type = ART_BLOCK_TYPES.includes(raw.type) ? raw.type : raw.type === 'divider' ? 'shape' : 'text'
  const text = toText(raw.text ?? raw.content ?? raw.caption ?? raw.value ?? raw.title).slice(0, 1200)
  const items = (() => {
    const source = raw.items ?? raw.list ?? raw.lines
    if (Array.isArray(source)) return source.map(toText).map((s) => s.trim()).filter(Boolean).slice(0, 10)
    if (typeof source === 'string') {
      return source
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10)
    }
    return []
  })()
  if (!text && !items.length && type !== 'shape') return null
  return {
    id: `b${index}`,
    type,
    text,
    items,
    value: toText(raw.value ?? raw.text ?? raw.number).slice(0, 32),
    unit: toText(raw.unit).slice(0, 12),
    label: toText(raw.label ?? raw.caption).slice(0, 120),
    hint: toText(raw.hint ?? raw.note).slice(0, 160),
    shape: typeof raw.shape === 'string' ? raw.shape : 'line',
    align: normalizeAlign(raw.align),
    color: typeof raw.color === 'string' && hexToRgb(raw.color) ? raw.color : '',
    accent: typeof raw.accent === 'string' && hexToRgb(raw.accent) ? raw.accent : '',
    opacity: clamp(toNumber(raw.opacity, 1), 0.08, 1),
    w: raw.w == null ? null : clamp(toNumber(raw.w, 1), 0.02, 1),
    h: raw.h == null ? null : clamp(toNumber(raw.h, 0.12), 0.005, 1),
    ordered: Boolean(raw.ordered),
    level: clamp(toNumber(raw.level, 2), 1, 4),
  }
}

function normalizeBlocks(input) {
  if (!Array.isArray(input)) return []
  const blocks = []
  for (let i = 0; i < input.length && blocks.length < MAX_BLOCKS; i += 1) {
    const block = normalizeBlock(input[i], i)
    if (block) blocks.push(block)
  }
  return blocks
}

/** 任意输入（对象 / JSON 字符串 / 带围栏的文本）→ 规范化 spec。永不抛异常。 */
export function normalizeArtSpec(input) {
  let src = input
  if (typeof src === 'string') src = extractArtJSON(src) || {}
  if (!src || typeof src !== 'object' || Array.isArray(src)) src = {}

  const background = ART_BACKGROUNDS.includes(src.background) ? src.background : 'gradient'
  const aspect = ART_ASPECTS[src.aspect] ? src.aspect : '1:1'
  const effects = Array.isArray(src.effects)
    ? ART_EFFECTS.filter((name) => src.effects.includes(name))
    : ART_EFFECTS.filter((name) => ['grain', 'vignette'].includes(name))
  const motion = ART_MOTIONS.includes(src.motion) ? src.motion : 'reveal'

  return {
    kind: src.kind === 'video' ? 'video' : 'image',
    title: toText(src.title).slice(0, 180),
    subtitle: toText(src.subtitle ?? src.description).slice(0, 320),
    palette: sanitizePalette(src.palette),
    background,
    blocks: normalizeBlocks(src.blocks ?? src.content),
    // 外接生图字段只透传，Canvas 渲染器本身不发请求。
    prompt: toText(src.prompt || src.imagePrompt || '').slice(0, 1200),
    remote:
      src.remote === true ||
      src.mode === 'remote' ||
      src.mode === 'photo' ||
      src.kind === 'photo' ||
      Boolean(src.prompt),
    effects: effects.length ? effects : ['grain', 'vignette'],
    aspect,
    fps: Math.round(clamp(toNumber(src.fps, 30), 12, 60)),
    duration: clamp(toNumber(src.duration, 5), 3, 8),
    motion,
  }
}

/** 从文本中抠出第一段配平的 JSON 对象；失败返回 null。 */
export function extractArtJSON(input) {
  if (input && typeof input === 'object' && !Array.isArray(input)) return input
  if (typeof input !== 'string') return null
  let text = input.trim()
  if (!text) return null

  const fence = text.match(/```(?:json|JSON)?\s*([\s\S]*?)```/)
  if (fence && fence[1]) text = fence[1].trim()
  // 去掉 JSON 之前的说明文字（例如「好的，这是视觉脚本：」）。
  const brace = text.indexOf('{')
  if (brace < 0) return null
  text = text.slice(brace)

  let depth = 0
  let inString = false
  let escaped = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        try {
          const parsed = JSON.parse(text.slice(0, i + 1))
          return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
        } catch {
          return null
        }
      }
    }
  }
  return null
}

/** spec / raw / 文本 → 规范化 spec；完全无法解析时返回 null。 */
export function parseArtSpec(input) {
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const spec = normalizeArtSpec(input)
    return hasArtContent(spec) ? spec : null
  }
  const json = extractArtJSON(input)
  if (!json) return null
  const spec = normalizeArtSpec(json)
  return hasArtContent(spec) ? spec : null
}

export function hasArtContent(spec) {
  if (!spec) return false
  return Boolean(spec.title || spec.subtitle || (spec.blocks && spec.blocks.length) || spec.prompt)
}

export function aspectHeightOf(aspect, width) {
  const ratio = ART_ASPECTS[aspect] || 1
  return Math.round(width * ratio)
}

/* =============================== 绘制基础 =============================== */

let measureCanvas = null

function getMeasureContext() {
  if (typeof document === 'undefined') return null
  if (!measureCanvas) {
    measureCanvas = document.createElement('canvas')
    measureCanvas.width = 16
    measureCanvas.height = 16
  }
  return measureCanvas.getContext('2d')
}

function fontOf(size, weight) {
  return `${weight} ${Math.max(1, size)}px ${FONT_STACK}`
}

function setTracking(ctx, px) {
  try {
    ctx.letterSpacing = `${Number(px) || 0}px`
  } catch {
    /* 老浏览器不支持 letterSpacing，退化为 0。 */
  }
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.arcTo(x + w, y, x + w, y + radius, radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius)
  ctx.lineTo(x + radius, y + h)
  ctx.arcTo(x, y + h, x, y + h - radius, radius)
  ctx.lineTo(x, y + radius)
  ctx.arcTo(x, y, x + radius, y, radius)
  ctx.closePath()
}

function easeOutCubic(t) {
  const k = clamp(t, 0, 1)
  return 1 - Math.pow(1 - k, 3)
}

function smoothStep(t) {
  const k = clamp(t, 0, 1)
  return k * k * (3 - 2 * k)
}

/* ------------------------------- 文本换行 ------------------------------- */

const CJK_RE = /[\u2e80-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/
const TOKEN_RE =
  /[A-Za-z0-9\u00c0-\u024f]+(?:[’'\-._@:/][A-Za-z0-9\u00c0-\u024f]+)*|\s+|[\u2e80-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]|./gu
// 这些字符不能出现在行首，宁可让上一行略微溢出。
const NO_LINE_START = /^[，。、；：？！）】》」』”’%…—·,.;:?!)\]}]/

function splitLongToken(ctx, token, maxWidth) {
  if (ctx.measureText(token).width <= maxWidth) return [token]
  const chunks = []
  let current = ''
  for (const ch of token) {
    if (current && ctx.measureText(current + ch).width > maxWidth) {
      chunks.push(current)
      current = ch
    } else {
      current += ch
    }
  }
  if (current) chunks.push(current)
  return chunks
}

/**
 * 中英文混合换行：CJK 按字、拉丁按词，长英文按字符硬切。
 * 返回数组，不含换行符；空段落保留一个空行。
 */
export function wrapText(ctx, text, maxWidth) {
  const max = Math.max(24, maxWidth)
  const paragraphs = String(text ?? '').split(/\r?\n/)
  const lines = []
  for (const paragraph of paragraphs) {
    const trimmed = paragraph.trim()
    if (!trimmed) {
      lines.push('')
      continue
    }
    const tokens = trimmed.match(TOKEN_RE) || []
    let line = ''
    for (const rawToken of tokens) {
      const pushToken = (token) => {
        if (/^\s+$/.test(token)) {
          if (line) line += token
          return
        }
        const candidate = line + token
        if (!line || ctx.measureText(candidate).width <= max) {
          if (!line && ctx.measureText(token).width > max) {
            const chunks = splitLongToken(ctx, token, max)
            line = chunks.pop() || ''
            for (const chunk of chunks) lines.push(chunk)
          } else {
            line = candidate
          }
          return
        }
        if (NO_LINE_START.test(token)) {
          line = candidate
          return
        }
        lines.push(line.trimEnd())
        if (ctx.measureText(token).width > max) {
          const chunks = splitLongToken(ctx, token, max)
          line = chunks.pop() || ''
          for (const chunk of chunks) lines.push(chunk)
        } else {
          line = token
        }
      }
      pushToken(rawToken)
    }
    if (line.trim()) lines.push(line.trimEnd())
  }
  if (!lines.length) lines.push('')
  return lines
}

/* ------------------------------- 主题推导 ------------------------------- */

function pickAccent(palette, dark) {
  let best = palette[0]
  let bestScore = -Infinity
  for (const color of palette) {
    const rgb = hexToRgb(color)
    if (!rgb) continue
    const max = Math.max(rgb.r, rgb.g, rgb.b) / 255
    const min = Math.min(rgb.r, rgb.g, rgb.b) / 255
    const chroma = max - min
    const lum = relativeLuminance(color)
    const score = chroma * 1.4 + (dark ? lum * 0.55 : (1 - lum) * 0.35)
    if (score > bestScore) {
      bestScore = score
      best = color
    }
  }
  if (dark && relativeLuminance(best) < 0.16) return lighten(best, 0.38)
  if (!dark && relativeLuminance(best) > 0.82) return darken(best, 0.3)
  return best
}

function buildTheme(spec) {
  const palette = spec.palette
  // palette[0] 约定为底色，优先用它判断明暗；只有中间调才参考整体亮度。
  const baseLuminance = relativeLuminance(palette[0])
  const luminanceAvg =
    palette.reduce((sum, color) => sum + relativeLuminance(color), 0) / Math.max(1, palette.length)
  const dark = baseLuminance <= 0.34 ? true : baseLuminance >= 0.72 ? false : luminanceAvg < 0.5
  const base = palette[0]
  const accent = pickAccent(palette, dark)
  const accent2 = palette[2] || palette[1] || accent
  const seed = hashString(
    `${spec.title}|${spec.subtitle}|${palette.join(',')}|${spec.background}|${spec.blocks.map((b) => b.type).join(',')}`,
  )

  return {
    dark,
    seed,
    palette,
    base: dark ? mixHex(base, '#06070b', 0.86) : mixHex(base, '#ffffff', 0.82),
    accent,
    accent2,
    textStrong: dark ? '#f8f9ff' : '#0f1218',
    textBody: dark ? 'rgba(240, 244, 255, 0.78)' : 'rgba(18, 24, 37, 0.8)',
    textMuted: dark ? 'rgba(240, 244, 255, 0.55)' : 'rgba(18, 24, 37, 0.58)',
    textFaint: dark ? 'rgba(240, 244, 255, 0.34)' : 'rgba(18, 24, 37, 0.4)',
    hairline: dark ? 'rgba(255, 255, 255, 0.13)' : 'rgba(15, 22, 38, 0.12)',
    glass: dark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(255, 255, 255, 0.58)',
    glassStrong: dark ? 'rgba(255, 255, 255, 0.085)' : 'rgba(255, 255, 255, 0.78)',
    glassEdge: dark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.85)',
    shadow: dark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(30, 42, 72, 0.16)',
  }
}

/* =============================== 噪点缓存 =============================== */

let noiseTile = null
let scanlineTile = null

function getNoiseTile() {
  if (noiseTile || typeof document === 'undefined') return noiseTile
  const size = 180
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const image = ctx.createImageData(size, size)
  const data = image.data
  for (let i = 0; i < data.length; i += 4) {
    const value = 96 + Math.round(Math.random() * 128)
    data[i] = value
    data[i + 1] = value
    data[i + 2] = value
    data[i + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  noiseTile = canvas
  return noiseTile
}

function getScanlineTile() {
  if (scanlineTile || typeof document === 'undefined') return scanlineTile
  const canvas = document.createElement('canvas')
  canvas.width = 4
  canvas.height = 4
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = 'rgba(255, 255, 255, 1)'
  ctx.fillRect(0, 0, 4, 1)
  scanlineTile = canvas
  return scanlineTile
}

/* =============================== 背景绘制 =============================== */

function paintBackdrop(ctx, W, H, spec, theme) {
  const { dark, palette } = theme

  // 1. 基础色
  ctx.fillStyle = theme.base
  ctx.fillRect(0, 0, W, H)

  // 2. 大范围斜向渐变（给画面定调）
  const linear = ctx.createLinearGradient(W * 0.05, 0, W * 0.95, H)
  linear.addColorStop(0, withAlpha(palette[1] || theme.accent, dark ? 0.2 : 0.24))
  linear.addColorStop(0.52, withAlpha(palette[2] || theme.accent2, dark ? 0.12 : 0.16))
  linear.addColorStop(1, withAlpha(palette[0], dark ? 0.22 : 0.14))
  ctx.fillStyle = linear
  ctx.fillRect(0, 0, W, H)

  // 3. mesh 光斑
  const strength =
    spec.background === 'mesh'
      ? 1.35
      : spec.background === 'gradient'
        ? 0.95
        : spec.background === 'noise'
          ? 0.65
          : spec.background === 'grid'
            ? 0.58
            : 0
  if (strength > 0) {
    const random = mulberry32(theme.seed || 1)
    const count = spec.background === 'mesh' ? 6 : 4
    ctx.save()
    ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over'
    for (let i = 0; i < count; i += 1) {
      const cx = (0.02 + random() * 0.96) * W
      const cy = (0.02 + random() * 0.96) * H
      const radius = (0.26 + random() * 0.44) * Math.max(W, H)
      const color = palette[(i + 1) % palette.length]
      const alpha = (dark ? 0.16 : 0.14) * strength
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
      glow.addColorStop(0, withAlpha(color, alpha))
      glow.addColorStop(0.42, withAlpha(color, alpha * 0.4))
      glow.addColorStop(0.75, withAlpha(color, alpha * 0.1))
      glow.addColorStop(1, withAlpha(color, 0))
      ctx.fillStyle = glow
      ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2)
    }
    ctx.restore()
  }

  // 4. 极光斜带（增加方向感）
  ctx.save()
  ctx.translate(W * 0.5, H * 0.5)
  ctx.rotate(-0.62)
  const band = ctx.createLinearGradient(-W * 0.5, 0, W * 0.5, 0)
  band.addColorStop(0, withAlpha(theme.accent2, 0))
  band.addColorStop(0.45, withAlpha(theme.accent2, dark ? 0.1 : 0.12))
  band.addColorStop(0.62, withAlpha(theme.accent, dark ? 0.12 : 0.14))
  band.addColorStop(1, withAlpha(theme.accent, 0))
  ctx.fillStyle = band
  ctx.fillRect(-W * 0.85, -H * 0.06, W * 1.7, H * 0.12)
  ctx.restore()

  // 5. 网格 / 噪点底
  if (spec.background === 'grid') paintGrid(ctx, W, H, theme)
  if (spec.background === 'noise') paintNoiseWash(ctx, W, H, theme, 0.16)
}

function paintGrid(ctx, W, H, theme) {
  const step = W * 0.055
  ctx.save()
  ctx.lineWidth = 1
  for (let x = step; x < W; x += step) {
    const major = Math.round(x / step) % 5 === 0
    ctx.strokeStyle = major ? withAlpha(theme.accent, 0.14) : withAlpha(theme.textStrong, 0.055)
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, H)
    ctx.stroke()
  }
  for (let y = step; y < H; y += step) {
    const major = Math.round(y / step) % 5 === 0
    ctx.strokeStyle = major ? withAlpha(theme.accent, 0.14) : withAlpha(theme.textStrong, 0.055)
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(W, y)
    ctx.stroke()
  }
  ctx.restore()
}

function paintNoiseWash(ctx, W, H, theme, alpha) {
  const tile = getNoiseTile()
  if (!tile) return
  const pattern = ctx.createPattern(tile, 'repeat')
  if (!pattern) return
  ctx.save()
  ctx.globalCompositeOperation = theme.dark ? 'overlay' : 'soft-light'
  ctx.globalAlpha = alpha
  ctx.fillStyle = pattern
  ctx.fillRect(0, 0, W, H)
  ctx.restore()
}

/* =============================== 卡片装饰 =============================== */

function paintCard(ctx, W, H, card, theme, animate) {
  // 投影（视频逐帧时省掉 blur，避免掉帧）
  if (!animate) {
    ctx.save()
    ctx.shadowColor = theme.shadow
    ctx.shadowBlur = W * 0.06
    ctx.shadowOffsetY = W * 0.014
    roundRect(ctx, card.x, card.y, card.w, card.h, card.r)
    ctx.fillStyle = theme.dark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.55)'
    ctx.fill()
    ctx.restore()
  }

  // 玻璃底
  roundRect(ctx, card.x, card.y, card.w, card.h, card.r)
  const glass = ctx.createLinearGradient(card.x, card.y, card.x + card.w * 0.35, card.y + card.h)
  glass.addColorStop(0, theme.dark ? 'rgba(255,255,255,0.082)' : 'rgba(255,255,255,0.72)')
  glass.addColorStop(0.45, theme.dark ? 'rgba(255,255,255,0.028)' : 'rgba(255,255,255,0.5)')
  glass.addColorStop(1, theme.dark ? 'rgba(255,255,255,0.012)' : 'rgba(255,255,255,0.38)')
  ctx.fillStyle = glass
  ctx.fill()

  // 顶部高光
  ctx.save()
  roundRect(ctx, card.x, card.y, card.w, card.h, card.r)
  ctx.clip()
  const sheen = ctx.createLinearGradient(card.x, card.y, card.x, card.y + card.h * 0.32)
  sheen.addColorStop(0, theme.dark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.92)')
  sheen.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = sheen
  ctx.fillRect(card.x, card.y, card.w, card.h * 0.32)
  ctx.restore()

  // 内描边
  roundRect(ctx, card.x + 0.5, card.y + 0.5, card.w - 1, card.h - 1, card.r)
  ctx.strokeStyle = theme.glassEdge
  ctx.lineWidth = 1.1
  ctx.stroke()

  // 右上角装饰环
  const cx = card.x + card.w - W * 0.075
  const cy = card.y + W * 0.075
  ctx.save()
  ctx.strokeStyle = withAlpha(theme.accent, 0.32)
  ctx.lineWidth = Math.max(1, W * 0.0018)
  ctx.beginPath()
  ctx.arc(cx, cy, W * 0.028, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = withAlpha(theme.accent2, 0.22)
  ctx.beginPath()
  ctx.arc(cx, cy, W * 0.043, -Math.PI * 0.6, Math.PI * 0.5)
  ctx.stroke()
  ctx.fillStyle = withAlpha(theme.accent, 0.85)
  ctx.beginPath()
  ctx.arc(cx, cy, W * 0.0055, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/* =============================== 布局计算 =============================== */

function createTextItem(options) {
  const {
    type,
    x,
    width,
    size,
    lineHeight,
    weight,
    tracking,
    align,
    fill,
    lines,
    height,
    opacity,
    shadow,
    before,
    after,
    markers,
  } = options
  return {
    type,
    x,
    width,
    size,
    lineHeight,
    weight,
    tracking,
    align,
    fill,
    lines: lines.map((text, index) => ({ text, y: (options.textTop || 0) + index * lineHeight, width: 0 })),
    height,
    opacity: opacity ?? 1,
    shadow: shadow || null,
    before: before || null,
    after: after || null,
    markers: markers || null,
    custom: null,
    revealAt: 0,
  }
}

function buildLayout(spec, W, H, theme, scale, measure) {
  const inset = W * 0.052
  const card = { x: inset, y: inset, w: W - inset * 2, h: H - inset * 2, r: W * 0.045 }
  const padX = Math.min(card.w * 0.095, W * 0.086)
  const padTop = Math.min(card.h * 0.092, W * 0.088)
  const padBottom = padTop * 0.88
  const left = card.x + padX
  const width = card.w - padX * 2
  const availH = card.h - padTop - padBottom
  const gap = W * 0.034 * scale
  const items = []
  let cursor = 0

  const push = (item, gapAfter = gap) => {
    item.gapAfter = gapAfter
    item.height = Math.max(1, item.height)
    items.push(item)
    cursor += item.height + gapAfter
  }

  // ------------------------------- 标题 -------------------------------
  if (spec.title) {
    const size = W * 0.087 * scale
    measure.font = fontOf(size, 800)
    setTracking(measure, -size * 0.03)
    const wrapped = wrapText(measure, spec.title, width)
    const lineHeight = size * 1.14
    const barGap = W * 0.026
    const barH = Math.max(2, W * 0.0034)
    const height = barGap + barH + W * 0.018 + wrapped.length * lineHeight
    const item = createTextItem({
      type: 'title',
      x: left,
      width,
      size,
      lineHeight,
      weight: 800,
      tracking: -size * 0.03,
      align: 'left',
      fill: (ctx, originY) => {
        const gradient = ctx.createLinearGradient(left, originY, left + width * 0.9, originY + height)
        gradient.addColorStop(0, theme.textStrong)
        gradient.addColorStop(0.62, theme.textStrong)
        gradient.addColorStop(1, mixHex(theme.textStrong, theme.accent, theme.dark ? 0.3 : 0.44))
        return gradient
      },
      lines: wrapped,
      textTop: barGap + barH + W * 0.018,
      height,
      shadow: theme.dark ? { color: withAlpha(theme.accent, 0.26), blur: size * 0.55, offsetY: 0 } : null,
      before: (ctx, originY) => {
        const bar = ctx.createLinearGradient(left, 0, left + W * 0.12, 0)
        bar.addColorStop(0, theme.accent)
        bar.addColorStop(1, withAlpha(theme.accent, 0))
        ctx.fillStyle = bar
        roundRect(ctx, left, originY + barGap, W * 0.12, barH, barH / 2)
        ctx.fill()
      },
    })
    push(item, gap * 1.02)
  }

  // ------------------------------- 副标题 -------------------------------
  if (spec.subtitle) {
    const size = W * 0.028 * scale
    measure.font = fontOf(size, 500)
    setTracking(measure, size * 0.012)
    const wrapped = wrapText(measure, spec.subtitle, width)
    const lineHeight = size * 1.62
    push(
      createTextItem({
        type: 'subtitle',
        x: left,
        width,
        size,
        lineHeight,
        weight: 500,
        tracking: size * 0.012,
        align: 'left',
        fill: theme.textMuted,
        lines: wrapped,
        height: wrapped.length * lineHeight,
        opacity: 0.95,
      }),
      gap * 1.15,
    )
  }

  // 标题与正文之间的细分割线
  if ((spec.title || spec.subtitle) && spec.blocks.length) {
    const item = {
      type: 'divider',
      x: left,
      width,
      height: Math.max(1, W * 0.0016),
      revealAt: 0,
      custom: (ctx, originY, state, itemRef) => {
        const alpha = revealAlpha(itemRef, state)
        if (alpha <= 0.001) return
        const line = ctx.createLinearGradient(left, 0, left + width, 0)
        line.addColorStop(0, withAlpha(theme.accent, 0.55 * alpha))
        line.addColorStop(0.4, withAlpha(theme.textStrong, 0.14 * alpha))
        line.addColorStop(1, withAlpha(theme.textStrong, 0))
        ctx.fillStyle = line
        ctx.fillRect(left, originY, width, item.height)
      },
    }
    push(item, gap * 1.25)
  }

  // ------------------------------- 内容块 -------------------------------
  for (const block of spec.blocks) {
    if (block.type === 'heading') {
      const size = W * 0.05 * scale
      measure.font = fontOf(size, 700)
      setTracking(measure, -size * 0.02)
      const wrapped = wrapText(measure, block.text, width) || [' ']
      const lineHeight = size * 1.32
      push(
        createTextItem({
          type: 'heading',
          x: left,
          width,
          size,
          lineHeight,
          weight: 700,
          tracking: -size * 0.02,
          align: block.align,
          fill: block.color || theme.textStrong,
          lines: wrapped,
          height: wrapped.length * lineHeight,
          opacity: block.opacity,
        }),
        gap * 0.92,
      )
      continue
    }

    if (block.type === 'text') {
      const size = W * 0.033 * scale
      measure.font = fontOf(size, 400)
      setTracking(measure, 0.002 * size)
      const wrapped = wrapText(measure, block.text, width) || [' ']
      const lineHeight = size * 1.7
      push(
        createTextItem({
          type: 'text',
          x: left,
          width,
          size,
          lineHeight,
          weight: 400,
          tracking: 0.002 * size,
          align: block.align,
          fill: block.color || theme.textBody,
          lines: wrapped,
          height: wrapped.length * lineHeight,
          opacity: block.opacity,
        }),
        gap * 1,
      )
      continue
    }

    if (block.type === 'quote') {
      const padY = W * 0.03 * scale
      const innerPadLeft = W * 0.042
      const innerPadRight = W * 0.026
      const size = W * 0.035 * scale
      measure.font = fontOf(size, 500)
      setTracking(measure, 0)
      const innerWidth = width - innerPadLeft - innerPadRight
      const wrapped = wrapText(measure, block.text, innerWidth) || [' ']
      const lineHeight = size * 1.66
      const height = padY * 2 + wrapped.length * lineHeight
      const accent = block.accent || theme.accent
      push(
        createTextItem({
          type: 'quote',
          x: left + innerPadLeft,
          width: innerWidth,
          size,
          lineHeight,
          weight: 500,
          tracking: 0,
          align: 'left',
          fill: block.color || theme.textStrong,
          lines: wrapped,
          textTop: padY,
          height,
          opacity: block.opacity,
          before: (ctx, originY) => {
            roundRect(ctx, left, originY, width, height, W * 0.02)
            ctx.fillStyle = theme.dark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.62)'
            ctx.fill()
            ctx.strokeStyle = theme.dark ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.9)'
            ctx.lineWidth = 1
            ctx.stroke()
            roundRect(ctx, left + W * 0.016, originY + padY * 0.9, Math.max(2, W * 0.0045), height - padY * 1.8, W * 0.003)
            ctx.fillStyle = accent
            ctx.fill()
          },
        }),
        gap * 1.05,
      )
      continue
    }

    if (block.type === 'list') {
      const size = W * 0.032 * scale
      measure.font = fontOf(size, 400)
      setTracking(measure, 0)
      const markerW = size * 1.5
      const itemGap = size * 1.55
      const entries = []
      let total = 0
      const source = block.items.length ? block.items : block.text ? [block.text] : []
      source.forEach((text, index) => {
        const wrapped = wrapText(measure, text, width - markerW) || [' ']
        const entry = {
          lines: wrapped,
          label: block.ordered ? String(index + 1).padStart(2, '0') : '',
          offset: total,
          height: wrapped.length * itemGap,
        }
        entries.push(entry)
        total += entry.height + (index < source.length - 1 ? size * 0.55 : 0)
      })
      const allLines = []
      for (const entry of entries) {
        entry.lines.forEach((text, i) => allLines.push({ text, y: entry.offset + i * itemGap }))
      }
      const item = createTextItem({
        type: 'list',
        x: left + markerW,
        width: width - markerW,
        size,
        lineHeight: itemGap,
        weight: 400,
        tracking: 0,
        align: 'left',
        fill: block.color || theme.textBody,
        lines: allLines.map((line) => line.text),
        height: Math.max(size, total),
        opacity: block.opacity,
      })
      item.lines = allLines
      item.markers = entries.map((entry) => ({
        y: entry.offset + size * 0.42,
        label: entry.label,
      }))
      item.before = (ctx, originY) => {
        ctx.font = fontOf(size * 0.86, 600)
        setTracking(ctx, size * 0.04)
        for (const marker of item.markers) {
          const my = originY + marker.y
          if (marker.label) {
            ctx.fillStyle = withAlpha(theme.accent, 0.9)
            ctx.textAlign = 'left'
            ctx.textBaseline = 'middle'
            ctx.fillText(marker.label, left, my)
          } else {
            ctx.fillStyle = withAlpha(theme.accent, 0.85)
            ctx.beginPath()
            ctx.arc(left + size * 0.26, my, Math.max(1.6, size * 0.11), 0, Math.PI * 2)
            ctx.fill()
            ctx.strokeStyle = withAlpha(theme.accent, 0.25)
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.arc(left + size * 0.26, my, Math.max(3, size * 0.24), 0, Math.PI * 2)
            ctx.stroke()
          }
        }
      }
      push(item, gap * 1.05)
      continue
    }

    if (block.type === 'stat') {
      let valueSize = W * 0.13 * scale
      measure.font = fontOf(valueSize, 800)
      setTracking(measure, -valueSize * 0.04)
      const rawValue = block.value || block.text || '—'
      let valueWidth = measure.measureText(rawValue).width
      // 数字太长就单独缩，避免撑破卡片
      let guard = 0
      while (valueWidth > width * 0.92 && valueSize > W * 0.045 && guard < 8) {
        valueSize *= 0.9
        measure.font = fontOf(valueSize, 800)
        setTracking(measure, -valueSize * 0.04)
        valueWidth = measure.measureText(rawValue).width
        guard += 1
      }
      const labelSize = W * 0.0245 * scale
      measure.font = fontOf(labelSize, 600)
      setTracking(measure, labelSize * 0.1)
      const labelLines = block.label ? wrapText(measure, block.label, width) : []
      const hintSize = W * 0.023 * scale
      measure.font = fontOf(hintSize, 400)
      setTracking(measure, 0)
      const hintLines = block.hint ? wrapText(measure, block.hint, width) : []
      const valueH = valueSize * 1.06
      const gap1 = labelLines.length ? W * 0.018 : 0
      const gap2 = hintLines.length ? W * 0.012 : 0
      const labelH = labelLines.length * labelSize * 1.5
      const hintH = hintLines.length * hintSize * 1.55
      const height = valueH + gap1 + labelH + gap2 + hintH
      const accent = block.accent || theme.accent
      const item = {
        type: 'stat',
        x: left,
        width,
        height,
        revealAt: 0,
        custom: (ctx, originY, state, itemRef) => {
          const alpha = revealAlpha(itemRef, state)
          if (alpha <= 0.001) return
          ctx.save()
          ctx.globalAlpha = alpha * (block.opacity ?? 1)
          ctx.translate(0, state.animate ? (1 - alpha) * valueSize * 0.22 : 0)
          const alignX =
            block.align === 'center' ? left + width / 2 : block.align === 'right' ? left + width : left
          ctx.textAlign = block.align === 'center' ? 'center' : block.align === 'right' ? 'right' : 'left'
          ctx.textBaseline = 'top'

          // 大数字：白 → 强调色的渐变
          ctx.font = fontOf(valueSize, 800)
          setTracking(ctx, -valueSize * 0.04)
          const gradient = ctx.createLinearGradient(left, originY, left + Math.max(valueWidth, width * 0.3), originY + valueH)
          gradient.addColorStop(0, theme.textStrong)
          gradient.addColorStop(0.7, mixHex(theme.textStrong, accent, 0.55))
          gradient.addColorStop(1, accent)
          ctx.fillStyle = gradient
          ctx.fillText(rawValue, alignX, originY)

          if (block.unit) {
            const unitSize = valueSize * 0.3
            ctx.font = fontOf(unitSize, 700)
            setTracking(ctx, 0)
            ctx.fillStyle = withAlpha(accent, 0.9)
            const unitX = block.align === 'center' ? alignX + valueWidth / 2 + unitSize * 0.2 : block.align === 'right' ? alignX - valueWidth - unitSize * 0.2 : alignX + valueWidth + unitSize * 0.2
            ctx.textAlign = 'left'
            ctx.fillText(block.unit, unitX, originY + valueH - unitSize * 1.35)
          }

          let lineY = originY + valueH + gap1
          if (labelLines.length) {
            ctx.font = fontOf(labelSize, 600)
            setTracking(ctx, labelSize * 0.1)
            ctx.fillStyle = withAlpha(theme.textStrong, 0.62)
            ctx.textAlign = block.align === 'center' ? 'center' : block.align === 'right' ? 'right' : 'left'
            for (const line of labelLines) {
              ctx.fillText(line, alignX, lineY)
              lineY += labelSize * 1.5
            }
          }
          lineY += gap2
          if (hintLines.length) {
            ctx.font = fontOf(hintSize, 400)
            setTracking(ctx, 0)
            ctx.fillStyle = withAlpha(theme.textStrong, 0.42)
            for (const line of hintLines) {
              ctx.fillText(line, alignX, lineY)
              lineY += hintSize * 1.55
            }
          }
          ctx.restore()
        },
      }
      push(item, gap * 1.05)
      continue
    }

    if (block.type === 'badge') {
      const size = W * 0.0235 * scale
      measure.font = fontOf(size, 700)
      setTracking(measure, size * 0.09)
      const labels = (block.items.length ? block.items : block.text ? [block.text] : []).slice(0, 8)
      const pillH = size * 2.5
      const padX = size * 1.3
      const colGap = size * 0.7
      const rowGap = size * 0.75
      const rows = []
      let row = { items: [], width: 0 }
      for (const label of labels) {
        const pillW = Math.min(width, measure.measureText(label).width + padX * 2)
        if (row.items.length && row.width + colGap + pillW > width) {
          rows.push(row)
          row = { items: [], width: 0 }
        }
        row.items.push({ label, width: pillW })
        row.width += (row.items.length > 1 ? colGap : 0) + pillW
      }
      if (row.items.length) rows.push(row)
      const height = rows.length * pillH + Math.max(0, rows.length - 1) * rowGap
      const item = {
        type: 'badge',
        x: left,
        width,
        height,
        revealAt: 0,
        custom: (ctx, originY, state, itemRef) => {
          const alpha = revealAlpha(itemRef, state)
          if (alpha <= 0.001) return
          ctx.save()
          ctx.globalAlpha = alpha * (block.opacity ?? 1)
          ctx.font = fontOf(size, 700)
          setTracking(ctx, size * 0.09)
          rows.forEach((rowData, rowIndex) => {
            let x =
              block.align === 'center'
                ? left + (width - rowData.width) / 2
                : block.align === 'right'
                  ? left + width - rowData.width
                  : left
            const y = originY + rowIndex * (pillH + rowGap)
            for (const pill of rowData.items) {
              roundRect(ctx, x, y, pill.width, pillH, pillH / 2)
              ctx.fillStyle = withAlpha(theme.accent, theme.dark ? 0.14 : 0.12)
              ctx.fill()
              ctx.strokeStyle = withAlpha(theme.accent, 0.42)
              ctx.lineWidth = 1
              ctx.stroke()
              ctx.fillStyle = theme.dark ? lighten(theme.accent, 0.36) : darken(theme.accent, 0.18)
              ctx.textAlign = 'center'
              ctx.textBaseline = 'middle'
              ctx.fillText(pill.label, x + pill.width / 2, y + pillH / 2 + size * 0.04)
              x += pill.width + colGap
            }
          })
          ctx.restore()
        },
      }
      push(item, gap * 1.05)
      continue
    }

    if (block.type === 'shape') {
      const accent = block.accent || block.color || theme.accent
      const ratio = block.w ?? 0.18
      const shape = block.shape
      let shapeW = width * ratio
      let shapeH = W * 0.008 * scale
      if (shape === 'circle' || shape === 'ring') {
        shapeW = width * (block.h ?? 0.16)
        shapeH = shapeW
      } else if (shape === 'triangle') {
        shapeH = width * (block.h ?? 0.1)
        shapeW = shapeH * 1.1
      } else if (shape === 'wave') {
        shapeW = width
        shapeH = W * 0.05
      } else if (shape === 'dots') {
        shapeH = W * 0.009
      } else if (shape === 'bar') {
        shapeH = W * (block.h ?? 0.009) * scale
      } else if (shape === 'line') {
        shapeH = Math.max(1, W * 0.0016)
      }
      const item = {
        type: 'shape',
        x: left,
        width,
        height: Math.max(1, shapeH),
        revealAt: 0,
        custom: (ctx, originY, state, itemRef) => {
          const alpha = revealAlpha(itemRef, state) * (block.opacity ?? 1)
          if (alpha <= 0.001) return
          const x =
            block.align === 'center' ? left + (width - shapeW) / 2 : block.align === 'right' ? left + width - shapeW : left
          const y = originY
          ctx.save()
          ctx.globalAlpha = alpha
          if (shape === 'line') {
            const gradient = ctx.createLinearGradient(left, 0, left + width, 0)
            gradient.addColorStop(0, withAlpha(accent, 0.9))
            gradient.addColorStop(0.45, withAlpha(theme.textStrong, 0.22))
            gradient.addColorStop(1, withAlpha(theme.textStrong, 0))
            ctx.fillStyle = gradient
            ctx.fillRect(x, y, shapeW, shapeH)
          } else if (shape === 'bar') {
            const gradient = ctx.createLinearGradient(x, 0, x + shapeW, 0)
            gradient.addColorStop(0, accent)
            gradient.addColorStop(1, withAlpha(accent, 0.15))
            ctx.fillStyle = gradient
            roundRect(ctx, x, y, shapeW, shapeH, shapeH / 2)
            ctx.fill()
          } else if (shape === 'circle') {
            const gradient = ctx.createRadialGradient(x + shapeW * 0.35, y + shapeH * 0.3, 0, x + shapeW * 0.5, y + shapeH * 0.5, shapeW * 0.6)
            gradient.addColorStop(0, lighten(accent, 0.35))
            gradient.addColorStop(1, accent)
            ctx.fillStyle = gradient
            ctx.beginPath()
            ctx.arc(x + shapeW / 2, y + shapeH / 2, shapeW / 2, 0, Math.PI * 2)
            ctx.fill()
          } else if (shape === 'ring') {
            ctx.strokeStyle = accent
            ctx.lineWidth = Math.max(2, W * 0.005)
            ctx.beginPath()
            ctx.arc(x + shapeW / 2, y + shapeH / 2, shapeW / 2 - ctx.lineWidth, 0, Math.PI * 2)
            ctx.stroke()
            ctx.strokeStyle = withAlpha(theme.textStrong, 0.18)
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.arc(x + shapeW / 2, y + shapeH / 2, shapeW / 2 + W * 0.012, 0, Math.PI * 2)
            ctx.stroke()
          } else if (shape === 'triangle') {
            const gradient = ctx.createLinearGradient(x, y, x + shapeW, y + shapeH)
            gradient.addColorStop(0, lighten(accent, 0.2))
            gradient.addColorStop(1, darken(accent, 0.2))
            ctx.fillStyle = gradient
            ctx.beginPath()
            ctx.moveTo(x + shapeW / 2, y)
            ctx.lineTo(x + shapeW, y + shapeH)
            ctx.lineTo(x, y + shapeH)
            ctx.closePath()
            ctx.fill()
          } else if (shape === 'wave') {
            ctx.strokeStyle = accent
            ctx.lineWidth = Math.max(2, W * 0.0035)
            ctx.beginPath()
            const steps = 48
            for (let i = 0; i <= steps; i += 1) {
              const px = x + (shapeW * i) / steps
              const py = y + shapeH / 2 + Math.sin((i / steps) * Math.PI * 3.2) * shapeH * 0.34
              if (i === 0) ctx.moveTo(px, py)
              else ctx.lineTo(px, py)
            }
            ctx.stroke()
          } else if (shape === 'dots') {
            const count = Math.max(3, Math.round(shapeW / (shapeH * 2.4)))
            for (let i = 0; i < count; i += 1) {
              ctx.fillStyle = withAlpha(accent, 0.9 - (i / count) * 0.6)
              ctx.beginPath()
              ctx.arc(x + shapeH / 2 + i * shapeH * 2.4, y + shapeH / 2, shapeH / 2, 0, Math.PI * 2)
              ctx.fill()
            }
          } else {
            ctx.fillStyle = accent
            ctx.fillRect(x, y, shapeW, shapeH)
          }
          ctx.restore()
        },
      }
      push(item, gap * 0.9)
      continue
    }
  }

  const contentH = items.reduce((sum, item, index) => sum + item.height + (index < items.length - 1 ? item.gapAfter : 0), 0)
  const fits = contentH <= availH
  const originY = card.y + padTop + Math.max(0, (availH - contentH) / 2)

  // 逐行 reveal 的序号：每个文本行占一个 slot，非文本块各占一个 slot。
  const slots = []
  for (const item of items) {
    if (item.lines && item.lines.length) item.lines.forEach((line) => slots.push(line))
    else slots.push(item)
  }
  const denom = Math.max(1, slots.length - 1)
  slots.forEach((slot, index) => {
    slot.revealAt = index / denom
  })

  return { card, left, width, availH, items, contentH, originY, fits, scale }
}

/* =============================== 效果绘制 =============================== */

function revealAlpha(node, state) {
  if (!state.animate) return 1
  const start = 0.02 + (node.revealAt || 0) * 0.66
  return smoothStep(clamp((state.p - start) / 0.18, 0, 1))
}

function drawTextItem(ctx, item, originY, state) {
  const firstAlpha = item.lines && item.lines.length ? revealAlpha(item.lines[0], state) : revealAlpha(item, state)
  if (firstAlpha <= 0.001) return

  ctx.save()
  if (item.before && firstAlpha > 0.001) {
    ctx.globalAlpha = firstAlpha * item.opacity
    item.before(ctx, originY, item, state)
    ctx.globalAlpha = 1
  }

  ctx.font = fontOf(item.size, item.weight)
  setTracking(ctx, item.tracking || 0)
  ctx.textBaseline = 'top'
  ctx.textAlign = item.align === 'center' ? 'center' : item.align === 'right' ? 'right' : 'left'
  const anchorX =
    item.align === 'center' ? item.x + item.width / 2 : item.align === 'right' ? item.x + item.width : item.x

  // shadowBlur 很贵，逐帧录制时跳过标题光晕，靠渐变本身撑质感。
  if (item.shadow && !state.animate) {
    ctx.shadowColor = item.shadow.color
    ctx.shadowBlur = item.shadow.blur
    ctx.shadowOffsetY = item.shadow.offsetY || 0
  }

  for (const line of item.lines) {
    const alpha = revealAlpha(line, state) * item.opacity
    if (alpha <= 0.002) continue
    const offsetY = state.animate ? (1 - alpha) * item.size * 0.55 : 0
    ctx.globalAlpha = alpha
    ctx.fillStyle = typeof item.fill === 'function' ? item.fill(ctx, originY) : item.fill
    ctx.fillText(line.text, anchorX, originY + line.y + offsetY)
  }

  ctx.shadowBlur = 0
  ctx.shadowColor = 'transparent'
  ctx.globalAlpha = 1
  if (item.after) item.after(ctx, originY, item, state)
  ctx.restore()
}

function paintBloom(ctx, W, H, theme) {
  if (typeof document === 'undefined') return
  const glow = document.createElement('canvas')
  glow.width = Math.max(1, Math.round(W / 2))
  glow.height = Math.max(1, Math.round(H / 2))
  const gctx = glow.getContext('2d')
  if (!gctx) return
  const random = mulberry32(theme.seed + 97)
  for (let i = 0; i < 3; i += 1) {
    const cx = (0.15 + random() * 0.7) * glow.width
    const cy = (0.12 + random() * 0.7) * glow.height
    const radius = (0.22 + random() * 0.24) * Math.max(glow.width, glow.height)
    const color = theme.palette[(i + 1) % theme.palette.length]
    const gradient = gctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
    gradient.addColorStop(0, withAlpha(color, 0.34))
    gradient.addColorStop(0.4, withAlpha(color, 0.14))
    gradient.addColorStop(1, withAlpha(color, 0))
    gctx.fillStyle = gradient
    gctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2)
  }
  ctx.save()
  ctx.globalCompositeOperation = theme.dark ? 'lighter' : 'screen'
  ctx.globalAlpha = theme.dark ? 0.42 : 0.32
  try {
    ctx.filter = `blur(${Math.max(1, W * 0.018)}px)`
  } catch {
    /* 不支持 filter 时直接叠一层软光，效果近似。 */
  }
  ctx.drawImage(glow, 0, 0, W, H)
  ctx.filter = 'none'
  ctx.restore()
}

function paintEffects(ctx, W, H, spec, theme, animate) {
  const effects = spec.effects

  if (effects.includes('vignette')) {
    const gradient = ctx.createRadialGradient(W * 0.5, H * 0.46, Math.min(W, H) * 0.22, W * 0.5, H * 0.5, Math.max(W, H) * 0.78)
    gradient.addColorStop(0, 'rgba(0,0,0,0)')
    gradient.addColorStop(0.62, withAlpha('#000000', theme.dark ? 0.1 : 0.035))
    gradient.addColorStop(1, withAlpha('#000000', theme.dark ? 0.46 : 0.1))
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, W, H)
  }

  if (effects.includes('scanline')) {
    const tile = getScanlineTile()
    if (tile) {
      const pattern = ctx.createPattern(tile, 'repeat')
      if (pattern) {
        ctx.save()
        ctx.globalAlpha = theme.dark ? 0.055 : 0.04
        ctx.fillStyle = pattern
        ctx.fillRect(0, 0, W, H)
        ctx.restore()
      }
    }
  }

  if (effects.includes('grain')) {
    paintNoiseWash(ctx, W, H, theme, spec.background === 'noise' ? 0.16 : theme.dark ? 0.085 : 0.06)
  }
}

function backgroundOffset(motion, p, W, H, animate) {
  if (!animate) return { x: 0, y: 0, zoom: 1 }
  const phase = Math.PI * 2 * p
  if (motion === 'drift') {
    return { x: Math.sin(phase) * W * 0.022, y: Math.cos(phase * 0.85) * H * 0.018, zoom: 1.015 + Math.sin(phase) * 0.006 }
  }
  if (motion === 'parallax') {
    return { x: (p - 0.5) * W * 0.06, y: (p - 0.5) * H * 0.04, zoom: 1.03 }
  }
  if (motion === 'loop') {
    return { x: Math.sin(phase) * W * 0.03, y: Math.sin(phase * 2) * H * 0.012, zoom: 1.02 + Math.sin(phase) * 0.01 }
  }
  // reveal 以轻微推进为主
  return { x: Math.sin(phase) * W * 0.012, y: (p - 0.5) * H * 0.016, zoom: 1.02 + p * 0.012 }
}

function paintPulse(ctx, W, H, theme, p, motion) {
  const phase = Math.PI * 2 * p
  const strength = motion === 'loop' ? 0.5 + 0.5 * Math.sin(phase * 2) : 0.35 + 0.25 * Math.sin(phase)
  const cx = W * (0.24 + 0.06 * Math.sin(phase))
  const cy = H * (0.26 + 0.05 * Math.cos(phase))
  const radius = Math.max(W, H) * 0.5
  const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
  gradient.addColorStop(0, withAlpha(theme.accent2, 0.16 * strength))
  gradient.addColorStop(0.5, withAlpha(theme.accent2, 0.05 * strength))
  gradient.addColorStop(1, withAlpha(theme.accent2, 0))
  ctx.save()
  ctx.globalCompositeOperation = theme.dark ? 'lighter' : 'source-over'
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, W, H)
  ctx.restore()
}

/* =============================== 场景 / API =============================== */

/**
 * 创建可复用的渲染场景（布局、主题、背景层只算一次）。
 * @param {object|string} inputSpec
 * @param {{ width?: number, height?: number, dpr?: number, animate?: boolean }} options
 */
export function createArtScene(inputSpec, options = {}) {
  const spec = normalizeArtSpec(inputSpec)
  const W = Math.max(160, Math.round(options.width || 1080))
  const ratio = ART_ASPECTS[spec.aspect] || 1
  const H = Math.max(160, Math.round(options.height || W * ratio))
  const dpr = clamp(options.dpr ?? 2, 0.5, 4)
  const animate = Boolean(options.animate)
  const theme = buildTheme(spec)

  const measure = getMeasureContext()
  let layout = null
  if (measure) {
    // 最多缩 12 次：按「剩余高度 / 内容高度」估算下一档字号，几步内收敛，
    // 比固定倍率更能适配 16:9 这种很矮的画布。
    let scale = 1
    for (let i = 0; i < 12; i += 1) {
      const candidate = buildLayout(spec, W, H, theme, scale, measure)
      layout = candidate
      if (candidate.fits) break
      const ratio = clamp(candidate.availH / Math.max(1, candidate.contentH), 0.15, 1)
      const factor = clamp(Math.pow(ratio, 0.6), 0.56, 0.93)
      const next = Math.max(0.34, scale * factor)
      if (next >= scale - 0.001) break
      scale = next
    }
  } else {
    layout = {
      card: { x: 0, y: 0, w: W, h: H, r: 0 },
      left: 0,
      width: W,
      availH: H,
      items: [],
      contentH: 0,
      originY: 0,
      fits: true,
      scale: 1,
    }
  }

  // 背景层预渲染：视频每帧只需 drawImage，避免重复算渐变。
  let backdrop = null
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(W * BG_SCALE)
    canvas.height = Math.round(H * BG_SCALE)
    const ctx = canvas.getContext('2d')
    if (ctx) {
      paintBackdrop(ctx, canvas.width, canvas.height, spec, theme)
      backdrop = canvas
    }
  }

  const scene = {
    width: W,
    height: H,
    dpr,
    spec,
    theme,
    layout,
    backdrop,
    animate,

    /** 把整帧画到 ctx（ctx 尚未缩放）。p 为 0–1 的进度。 */
    paint(ctx, progress = 1) {
      const p = animate ? clamp(progress, 0, 1) : 1
      const state = { p, animate, W, H, theme, spec }
      ctx.save()
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)

      // 背景
      const offset = backgroundOffset(spec.motion, p, W, H, animate)
      if (backdrop) {
        const marginX = (backdrop.width - W) / 2
        const marginY = (backdrop.height - H) / 2
        const drawW = backdrop.width * offset.zoom
        const drawH = backdrop.height * offset.zoom
        ctx.drawImage(
          backdrop,
          -(drawW - W) / 2 + offset.x,
          -(drawH - H) / 2 + offset.y,
          drawW,
          drawH,
        )
      } else {
        paintBackdrop(ctx, W, H, spec, theme)
      }
      if (animate) paintPulse(ctx, W, H, theme, p, spec.motion)
      // bloom 放在内容之下，避免把文字糊掉；视频逐帧跳过。
      if (!animate && spec.effects.includes('bloom')) paintBloom(ctx, W, H, theme)

      // 卡片 + 内容整体淡入上浮
      const appear = animate ? easeOutCubic(clamp(p / 0.16, 0, 1)) : 1
      ctx.save()
      ctx.globalAlpha = appear
      ctx.translate(0, animate ? (1 - appear) * W * 0.014 : 0)
      paintCard(ctx, W, H, layout.card, theme, animate)

      ctx.save()
      roundRect(ctx, layout.card.x, layout.card.y, layout.card.w, layout.card.h, layout.card.r)
      ctx.clip()
      for (const item of layout.items) {
        if (item.custom) {
          const alpha = revealAlpha(item, state)
          if (alpha <= 0.001) continue
          item.custom(ctx, layout.originY + item.relY, state, item)
        } else if (item.lines) {
          drawTextItem(ctx, item, layout.originY + item.relY, state)
        }
      }
      ctx.restore()
      ctx.restore()

      paintEffects(ctx, W, H, spec, theme, animate)
      ctx.restore()
    },
  }

  // 给每个 item 记下相对位置（布局时只算了累计高度）
  let relY = 0
  for (const item of layout.items) {
    item.relY = relY
    relY += item.height + item.gapAfter
  }

  return scene
}

/**
 * 渲染成 canvas；默认宽 1080、2 倍像素。
 * @param {object|string} spec
 * @param {{ width?: number, height?: number, dpr?: number }} options
 * @returns {HTMLCanvasElement}
 */
export function renderArtToCanvas(spec, options = {}) {
  if (typeof document === 'undefined') throw new Error('当前环境没有 Canvas，无法渲染图片。')
  const width = Math.round(options.width || 1080)
  const dpr = clamp(options.dpr ?? 2, 1, 3)
  const scene = createArtScene(spec, { width, height: options.height, dpr, animate: false })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(scene.width * dpr)
  canvas.height = Math.round(scene.height * dpr)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建 Canvas 2D 上下文。')
  scene.paint(ctx, 1)
  return canvas
}

/** 导出 PNG Blob。 */
export function artToBlob(spec, options = {}) {
  return new Promise((resolve, reject) => {
    try {
      const canvas = renderArtToCanvas(spec, options)
      const type = options.type || 'image/png'
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob)
            else reject(new Error('图片导出失败，请重试。'))
          },
          type,
          options.quality ?? 0.94,
        )
      } else {
        const dataUrl = canvas.toDataURL(type, options.quality ?? 0.94)
        resolve(dataURLToBlob(dataUrl))
      }
    } catch (error) {
      reject(error instanceof Error ? error : new Error('图片导出失败。'))
    }
  })
}

/** 导出 DataURL。 */
export function artToDataURL(spec, options = {}) {
  const canvas = renderArtToCanvas(spec, options)
  return canvas.toDataURL(options.type || 'image/png', options.quality ?? 0.94)
}

export function dataURLToBlob(dataURL) {
  const [head, body] = String(dataURL).split(',')
  const mime = /data:([^;]+)/.exec(head || '')?.[1] || 'image/png'
  if (/;base64/i.test(head || '')) {
    const binary = atob(body || '')
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
    return new Blob([bytes], { type: mime })
  }
  return new Blob([decodeURIComponent(body || '')], { type: mime })
}

/** 生成一个安全的文件名，便于下载 / 分享。 */
export function artFileName(spec, extension = 'png') {
  const title = normalizeArtSpec(spec).title || 'ai-visual'
  const safe = title
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return `${safe || 'ai-visual'}.${extension}`
}
