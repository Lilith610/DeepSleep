import { DEFAULT_PROVIDER, GEN_PRESETS, getPreset } from './genPresets.js'

export { GEN_PRESETS, getPreset }

/* ------------------------------- 常量与协议 ------------------------------- */

const CONFIG_KEY = 'dsc.gen.config'

const IMAGE_TIMEOUT_MS = 90 * 1000
const VIDEO_SUBMIT_TIMEOUT_MS = 30 * 1000
const VIDEO_POLL_TIMEOUT_MS = 30 * 1000
const VIDEO_DOWNLOAD_TIMEOUT_MS = 120 * 1000
const VIDEO_MAX_WAIT_MS = 10 * 60 * 1000
const VIDEO_POLL_DELAYS = [2000, 5000, 8000]

const MODELSCOPE_IMAGE_MAX_WAIT_MS = 3 * 60 * 1000
const MODELSCOPE_IMAGE_POLL_DELAYS = [2000, 3000, 5000]

const SIZE_FIELDS = ['size', 'image_size', 'aspect_ratio']
const ASPECT_ALIASES = {
  square: '1:1',
  portrait: '9:16',
  vertical: '9:16',
  landscape: '16:9',
  horizontal: '16:9',
}

/**
 * 图片协议差异（不放进 preset，避免 UI 下拉里出现无关字段）。
 * style: openai = POST {base}/images/generations；modelscope = 需要异步头并内部轮询。
 */
const IMAGE_PROTOCOLS = {
  openai: {
    style: 'openai',
    maxSide: 1536,
    maxN: 4,
    nField: 'n',
    supportsSeed: false,
    supportsNegativePrompt: false,
    includeResponseFormat: true,
    sizes: {
      '1:1': '1024x1024',
      '4:5': '1024x1536',
      '3:4': '1024x1536',
      '16:9': '1536x1024',
      '9:16': '1024x1536',
    },
  },
  siliconflow: {
    style: 'openai',
    maxSide: 2048,
    maxN: 4,
    nField: 'batch_size',
    supportsSeed: true,
    supportsNegativePrompt: true,
    includeResponseFormat: false,
    sizes: {
      '1:1': '1024x1024',
      '4:5': '960x1280',
      '3:4': '960x1280',
      '16:9': '1280x720',
      '9:16': '720x1280',
    },
  },
  zhipu: {
    style: 'openai',
    maxSide: 1440,
    maxN: 1,
    nField: null,
    supportsSeed: false,
    supportsNegativePrompt: false,
    includeResponseFormat: false,
    sizes: {
      '1:1': '1024x1024',
      '4:5': '864x1152',
      '3:4': '864x1152',
      '16:9': '1440x720',
      '9:16': '720x1440',
    },
  },
  modelscope: {
    style: 'modelscope',
    maxSide: 2048,
    maxN: 1,
    nField: null,
    supportsSeed: false,
    supportsNegativePrompt: false,
    includeResponseFormat: false,
    sizes: {
      '1:1': '1024x1024',
      '4:5': '1024x1280',
      '3:4': '1024x1368',
      '16:9': '1536x864',
      '9:16': '864x1536',
    },
  },
  custom: {
    style: 'openai',
    maxSide: 2048,
    maxN: 4,
    nField: 'n',
    supportsSeed: true,
    supportsNegativePrompt: true,
    includeResponseFormat: true,
    sizes: {
      '1:1': '1024x1024',
      '4:5': '1024x1280',
      '3:4': '1024x1368',
      '16:9': '1536x864',
      '9:16': '864x1536',
    },
  },
}

/**
 * 视频协议差异。
 * auto 只给 custom 用：提交时先试硅基流动格式，再退回智谱格式，任务 ID 会带 sf:/zp: 前缀。
 */
const VIDEO_PROTOCOLS = {
  siliconflow: {
    style: 'siliconflow',
    maxSide: 1280,
    sizes: {
      '1:1': '960x960',
      '4:5': '720x1280',
      '3:4': '720x1280',
      '16:9': '1280x720',
      '9:16': '720x1280',
    },
  },
  zhipu: {
    style: 'zhipu',
    maxSide: 1920,
    sizes: {
      '1:1': '1080x1080',
      '4:5': '1080x1350',
      '3:4': '1080x1440',
      '16:9': '1920x1080',
      '9:16': '1080x1920',
    },
  },
  modelscope: {
    style: 'modelscope',
    maxSide: 1280,
    sizes: {
      '1:1': '960x960',
      '4:5': '720x1280',
      '3:4': '720x1280',
      '16:9': '1280x720',
      '9:16': '720x1280',
    },
  },
  custom: {
    style: 'auto',
    maxSide: 1920,
    sizes: {
      '1:1': '1080x1080',
      '4:5': '1080x1350',
      '3:4': '1080x1440',
      '16:9': '1920x1080',
      '9:16': '1080x1920',
    },
  },
}

/* --------------------------------- 错误 --------------------------------- */

const ERROR_MESSAGES = {
  DISABLED: '外接生成功能已关闭，请先在设置中开启。',
  UNSUPPORTED: '当前服务商不支持这项生成能力，请切换服务商。',
  NO_KEY: '尚未配置 API Key，请先在设置中填写。',
  NO_CONFIG: '生成接口配置不完整，请检查 Base URL 和模型名称。',
  NO_PROMPT: '请先输入提示词。',
  BAD_ARGUMENT: '调用参数不完整。',
  STORAGE: '配置保存失败：浏览器禁用了 localStorage，或存储空间已满。',
  AUTH: 'API Key 无效或已过期，请重新填写。',
  QUOTA: '账户余额不足或额度已用尽，请充值后再试。',
  FORBIDDEN: '当前 API Key 没有该模型或接口的权限。',
  RATE_LIMIT: '请求太频繁或触发限流，请稍后再试。',
  BAD_REQUEST: '请求参数被服务端拒绝，请检查模型名、尺寸和提示词。',
  NOT_FOUND: '接口地址不存在，请检查 Base URL 是否包含正确的版本路径（如 /v1）。',
  TOO_LARGE: '请求内容过大，请降低图片数量或尺寸。',
  TIMEOUT: '请求超时，请检查网络后重试。',
  CORS: '该接口不允许浏览器跨域，请换用支持 CORS 的网关。',
  SERVER: '服务端暂时异常，请稍后重试。',
  NO_RESULT: '接口调用成功，但没有解析到图片或视频。',
  BAD_RESPONSE: '接口返回的不是合法 JSON，请确认 Base URL 指向的是 API 而不是网页。',
  TASK_FAILED: '生成任务失败。',
  NETWORK: '网络连接失败，请检查网络或代理设置。',
  UNKNOWN: '生成失败，请稍后重试。',
}

export class GenError extends Error {
  constructor(code, message, options = {}) {
    super(message || ERROR_MESSAGES[code] || ERROR_MESSAGES.UNKNOWN)
    this.name = 'GenError'
    this.code = code
    this.status = options.status
    this.detail = options.detail || ''
    if (options.cause) this.cause = options.cause
  }
}

/**
 * 把任意错误转成可直接展示的中文说明。
 */
export function describeGenError(error) {
  if (!error) return ERROR_MESSAGES.UNKNOWN
  if (error.name === 'AbortError') return '操作已取消。'

  const detail = typeof error.detail === 'string' && error.detail.trim()
    ? error.detail.trim().slice(0, 300)
    : ''
  const base = ERROR_MESSAGES[error.code]

  if (base) {
    if (error.code === 'TASK_FAILED' && detail) return `生成任务失败：${detail}`
    if (detail && !base.includes(detail)) return `${base}（服务端信息：${detail}）`
    return base
  }
  if (error.status) {
    return `请求失败（HTTP ${error.status}）${detail ? `：${detail}` : '，请稍后重试。'}`
  }
  if (typeof error.message === 'string' && error.message.trim()) {
    if (/[\u4e00-\u9fa5]/.test(error.message)) return error.message
    return `生成失败：${error.message.trim()}`
  }
  return ERROR_MESSAGES.UNKNOWN
}

/* -------------------------------- 配置读写 -------------------------------- */

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readString(value, fallback = '') {
  return typeof value === 'string' ? value.trim() : fallback
}

function readBaseUrl(value, fallback) {
  const raw = readString(value) || fallback
  return raw.replace(/\/+$/, '')
}

function normalizeConfig(raw) {
  const source = isPlainObject(raw) ? raw : {}
  const provider = GEN_PRESETS.some((preset) => preset.id === source.provider)
    ? source.provider
    : DEFAULT_PROVIDER
  const preset = getPreset(provider)
  const imageSource = isPlainObject(source.image) ? source.image : {}
  const videoSource = isPlainObject(source.video) ? source.video : {}
  const videoPreset = preset.video || { baseUrl: '', model: '' }
  const sizeField = SIZE_FIELDS.includes(imageSource.sizeField)
    ? imageSource.sizeField
    : preset.image.sizeField

  return {
    provider,
    image: {
      baseUrl: readBaseUrl(imageSource.baseUrl, preset.image.baseUrl),
      apiKey: readString(imageSource.apiKey),
      model: readString(imageSource.model) || preset.image.model,
      sizeField,
    },
    video: {
      baseUrl: readBaseUrl(videoSource.baseUrl, videoPreset.baseUrl),
      apiKey: readString(videoSource.apiKey),
      model: readString(videoSource.model) || videoPreset.model,
    },
    enabled: source.enabled !== false,
  }
}

export function loadGenConfig() {
  let parsed = {}
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CONFIG_KEY)
      if (raw) parsed = JSON.parse(raw)
    }
  } catch {
    parsed = {}
  }
  return normalizeConfig(parsed)
}

export function saveGenConfig(config) {
  const normalized = normalizeConfig(config)
  try {
    if (typeof localStorage === 'undefined') throw new Error('localStorage unavailable')
    localStorage.setItem(CONFIG_KEY, JSON.stringify(normalized))
  } catch {
    throw new GenError('STORAGE', ERROR_MESSAGES.STORAGE)
  }
}

function imageApiKey(config) {
  return (config.image.apiKey || '').trim()
}

function videoApiKey(config) {
  return (config.video.apiKey || config.image.apiKey || '').trim()
}

export function hasImageGen() {
  try {
    const config = loadGenConfig()
    const preset = getPreset(config.provider)
    return Boolean(
      config.enabled
      && preset.image
      && imageApiKey(config)
      && config.image.baseUrl
      && config.image.model,
    )
  } catch {
    return false
  }
}

export function hasVideoGen() {
  try {
    const config = loadGenConfig()
    const preset = getPreset(config.provider)
    return Boolean(
      config.enabled
      && preset.video
      && videoApiKey(config)
      && (config.video.baseUrl || preset.video.baseUrl)
      && (config.video.model || preset.video.model),
    )
  } catch {
    return false
  }
}

function requireImageConfig() {
  const config = loadGenConfig()
  if (!config.enabled) throw new GenError('DISABLED', ERROR_MESSAGES.DISABLED)
  const preset = getPreset(config.provider)
  if (!preset.image) {
    throw new GenError('UNSUPPORTED', `${preset.name} 没有内置图片生成能力，请切换服务商。`)
  }
  if (!imageApiKey(config)) throw new GenError('NO_KEY', '尚未配置图片生成 API Key，请先在设置中填写。')
  if (!config.image.baseUrl) throw new GenError('NO_CONFIG', '图片接口的 Base URL 为空。')
  if (!config.image.model) throw new GenError('NO_CONFIG', '图片模型名称为空。')
  return config
}

function requireVideoConfig() {
  const config = loadGenConfig()
  if (!config.enabled) throw new GenError('DISABLED', ERROR_MESSAGES.DISABLED)
  const preset = getPreset(config.provider)
  if (!preset.video) {
    throw new GenError('UNSUPPORTED', `${preset.name} 没有内置视频生成能力，请切换服务商或使用自定义网关。`)
  }
  if (!videoApiKey(config)) throw new GenError('NO_KEY', '尚未配置视频生成 API Key，请先在设置中填写。')
  const baseUrl = config.video.baseUrl || preset.video.baseUrl
  const model = config.video.model || preset.video.model
  if (!baseUrl) throw new GenError('NO_CONFIG', '视频接口的 Base URL 为空。')
  if (!model) throw new GenError('NO_CONFIG', '视频模型名称为空。')
  return { config, preset, baseUrl, model, apiKey: videoApiKey(config) }
}

/* -------------------------------- HTTP 层 -------------------------------- */

function normalizeBaseUrl(baseUrl) {
  return String(baseUrl || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(?:images\/generations|videos\/generations|video\/submit|video\/status)$/i, '')
}

function endpoint(baseUrl, path) {
  const base = normalizeBaseUrl(baseUrl)
  if (!base) throw new GenError('NO_CONFIG', ERROR_MESSAGES.NO_CONFIG)
  return `${base}${path}`
}

function authHeaders(apiKey, extra = {}) {
  return {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    ...extra,
  }
}

function createAbortError() {
  if (typeof DOMException === 'function') {
    return new DOMException('操作已取消', 'AbortError')
  }
  const error = new Error('操作已取消')
  error.name = 'AbortError'
  return error
}

function createRequestSignal(externalSignal, timeoutMs) {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const onAbort = () => controller.abort()

  if (externalSignal) {
    if (externalSignal.aborted) controller.abort()
    else externalSignal.addEventListener('abort', onAbort, { once: true })
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    externalAborted: () => Boolean(externalSignal && externalSignal.aborted),
    cleanup: () => {
      clearTimeout(timer)
      if (externalSignal) externalSignal.removeEventListener('abort', onAbort)
    },
  }
}

function extractApiMessage(body) {
  if (!body) return ''
  if (typeof body === 'string') return body.trim().slice(0, 500)
  const candidates = [
    body.error && body.error.message,
    body.error && body.error.msg,
    typeof body.error === 'string' ? body.error : '',
    body.message,
    body.msg,
    body.detail,
    body.errors && body.errors.message,
    body.data && body.data.message,
    body.data && body.data.error && body.data.error.message,
  ]
  const found = candidates.find((item) => typeof item === 'string' && item.trim())
  return found ? found.trim().slice(0, 500) : ''
}

function httpError(status, body) {
  const detail = extractApiMessage(body)
  const codeMap = {
    400: 'BAD_REQUEST',
    401: 'AUTH',
    402: 'QUOTA',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    405: 'BAD_REQUEST',
    408: 'TIMEOUT',
    409: 'BAD_REQUEST',
    413: 'TOO_LARGE',
    422: 'BAD_REQUEST',
    429: 'RATE_LIMIT',
  }
  const code = status >= 500 ? 'SERVER' : (codeMap[status] || 'HTTP')
  const base = code === 'HTTP'
    ? `请求失败（HTTP ${status}）。`
    : (ERROR_MESSAGES[code] || ERROR_MESSAGES.UNKNOWN)
  return new GenError(code, base, { status, detail })
}

/**
 * 统一 fetch：超时、HTTP 状态映射、错误信息提取、AbortSignal 透传。
 */
async function requestJson(url, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body,
    timeoutMs = IMAGE_TIMEOUT_MS,
    signal: externalSignal,
  } = options
  const requestSignal = createRequestSignal(externalSignal, timeoutMs)

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: requestSignal.signal,
    })

    const text = await response.text()
    let data = null
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = text
      }
    }

    if (!response.ok) throw httpError(response.status, data)
    if (typeof data === 'string' && data.trim()) {
      throw new GenError('BAD_RESPONSE', ERROR_MESSAGES.BAD_RESPONSE, {
        detail: data.trim().slice(0, 200),
      })
    }
    return { data: isPlainObject(data) ? data : {}, response }
  } catch (error) {
    if (error instanceof GenError) throw error
    if (requestSignal.didTimeout()) {
      throw new GenError('TIMEOUT', `请求超时（${Math.round(timeoutMs / 1000)} 秒），请检查网络后重试。`)
    }
    if (requestSignal.externalAborted() || (error && error.name === 'AbortError')) {
      throw createAbortError()
    }
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    if (offline) {
      throw new GenError('NETWORK', ERROR_MESSAGES.NETWORK, { cause: error })
    }
    throw new GenError('CORS', ERROR_MESSAGES.CORS, {
      detail: '也可能是网络不可达或接口地址写错。',
      cause: error,
    })
  } finally {
    requestSignal.cleanup()
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(createAbortError())
      return
    }
    const timer = setTimeout(() => {
      cleanup()
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      cleanup()
      reject(createAbortError())
    }
    function cleanup() {
      if (signal) signal.removeEventListener('abort', onAbort)
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
  })
}

/* ------------------------------ 尺寸与参数工具 ------------------------------ */

function gcd(a, b) {
  let x = Math.abs(a)
  let y = Math.abs(b)
  while (y) {
    const temp = y
    y = x % y
    x = temp
  }
  return x || 1
}

function roundTo8(value) {
  return Math.max(8, Math.round(value / 8) * 8)
}

function clampDimensions(width, height, maxSide) {
  let w = roundTo8(width)
  let h = roundTo8(height)
  const longest = Math.max(w, h)
  const limit = maxSide || 2048
  if (longest > limit) {
    const scale = limit / longest
    w = roundTo8(w * scale)
    h = roundTo8(h * scale)
  }
  return {
    width: Math.max(256, w),
    height: Math.max(256, h),
  }
}

function normalizeAspect(aspect, fallback = '1:1') {
  if (typeof aspect !== 'string') return fallback
  const raw = aspect.trim().toLowerCase().replace(/\s+/g, '')
  if (!raw) return fallback
  if (/^\d{2,4}x\d{2,4}$/.test(raw)) return raw
  if (/^\d{1,2}:\d{1,2}$/.test(raw)) {
    const [w, h] = raw.split(':').map(Number)
    return w > 0 && h > 0 ? raw : fallback
  }
  return ASPECT_ALIASES[raw] || fallback
}

/**
 * 把 aspect 换算成 provider 支持的尺寸；显式传 "1024x1536" 时按 maxSide 夹取并取 8 的倍数。
 */
function resolveDimensions(aspect, options = {}) {
  const {
    sizes = {},
    base = 1024,
    maxSide = 2048,
    fallback = '1:1',
  } = options
  const normalized = normalizeAspect(aspect, fallback)
  let width
  let height
  let label = normalized

  const explicit = normalized.match(/^(\d{2,4})x(\d{2,4})$/)
  if (explicit) {
    width = Number(explicit[1])
    height = Number(explicit[2])
    const divisor = gcd(width, height)
    label = `${width / divisor}:${height / divisor}`
  } else {
    const presetSize = sizes[normalized]
    if (presetSize) {
      const parsed = presetSize.split('x').map(Number)
      width = parsed[0]
      height = parsed[1]
    } else {
      const [ratioWidth, ratioHeight] = normalized.split(':').map(Number)
      const ratio = ratioWidth > 0 && ratioHeight > 0 ? ratioWidth / ratioHeight : 1
      if (ratio >= 1) {
        height = base
        width = base * ratio
      } else {
        width = base
        height = base / ratio
      }
    }
  }

  const clamped = clampDimensions(width, height, maxSide)
  return {
    width: clamped.width,
    height: clamped.height,
    size: `${clamped.width}x${clamped.height}`,
    aspect: label,
  }
}

function resolveImageDimensions(providerId, model, aspect, protocol) {
  if (providerId === 'openai' && /dall-e-3/i.test(model)) {
    return resolveDimensions(aspect, {
      sizes: {
        '1:1': '1024x1024',
        '4:5': '1024x1792',
        '3:4': '1024x1792',
        '16:9': '1792x1024',
        '9:16': '1024x1792',
      },
      base: 1024,
      maxSide: 1792,
    })
  }
  return resolveDimensions(aspect, {
    sizes: protocol.sizes,
    base: 1024,
    maxSide: protocol.maxSide,
  })
}

function normalizeDuration(duration, providerId) {
  const value = Number(duration)
  if (!Number.isFinite(value) || value <= 0) return 5
  if (providerId === 'zhipu') return value >= 8 ? 10 : 5
  return Math.min(10, Math.max(1, Math.round(value)))
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

/* ------------------------------- 结果解析 ------------------------------- */

const BASE64_IMAGE_SIGNATURES = [
  ['iVBORw0KGgo', 'image/png'],
  ['/9j/', 'image/jpeg'],
  ['R0lGOD', 'image/gif'],
  ['UklGR', 'image/webp'],
  ['Qk0', 'image/bmp'],
]

const MIME_BY_EXTENSION = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
}

const VIDEO_MIME_BY_EXTENSION = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
}

function extensionOf(url) {
  const clean = String(url || '').split('?')[0].split('#')[0]
  const match = clean.match(/\.([a-z0-9]+)$/i)
  return match ? match[1].toLowerCase() : ''
}

function guessImageMime(url) {
  return MIME_BY_EXTENSION[extensionOf(url)] || 'image/png'
}

function guessVideoMime(url) {
  return VIDEO_MIME_BY_EXTENSION[extensionOf(url)] || 'video/mp4'
}

function mimeFromBase64(base64) {
  const head = String(base64 || '').replace(/\s+/g, '').slice(0, 24)
  const found = BASE64_IMAGE_SIGNATURES.find(([signature]) => head.startsWith(signature))
  return found ? found[1] : 'image/png'
}

function parseDataUri(value) {
  const match = /^data:([^;,]*)(;base64)?,(.*)$/is.exec(String(value || ''))
  if (!match) return { mime: '', data: String(value || '') }
  return {
    mime: match[1] || 'image/png',
    data: match[3],
  }
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

function firstUrl(value) {
  if (!value) return ''
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return firstUrl(value[0])
  if (typeof value === 'object') {
    return firstString(value.url, value.video_url, value.videoUrl, value.image_url, value.src)
  }
  return ''
}

function normalizeImageItem(item) {
  if (!item) return null

  if (typeof item === 'string') {
    if (/^https?:\/\//i.test(item)) return { url: item, mime: guessImageMime(item) }
    if (item.startsWith('data:')) {
      const parsed = parseDataUri(item)
      return { url: item, mime: parsed.mime || mimeFromBase64(parsed.data) }
    }
    return { base64: item, mime: mimeFromBase64(item) }
  }

  if (typeof item !== 'object') return null

  const url = firstString(item.url, item.image_url, item.imageUrl, item.src)
  let base64 = firstString(item.b64_json, item.base64, item.b64)
  let mime = firstString(item.mime, item.mime_type, item.content_type)

  if (url) {
    if (url.startsWith('data:')) {
      const parsed = parseDataUri(url)
      return { url, mime: mime || parsed.mime || mimeFromBase64(parsed.data) }
    }
    return { url, mime: mime || guessImageMime(url) }
  }

  if (base64) {
    if (base64.startsWith('data:')) {
      const parsed = parseDataUri(base64)
      base64 = parsed.data
      mime = mime || parsed.mime
    }
    return {
      base64: base64.replace(/\s+/g, ''),
      mime: mime || mimeFromBase64(base64),
    }
  }

  return null
}

function extractImages(data) {
  if (!data || typeof data !== 'object') return []
  const candidates = []

  if (Array.isArray(data.data)) candidates.push(...data.data)
  else if (data.data && typeof data.data === 'object') {
    if (Array.isArray(data.data.images)) candidates.push(...data.data.images)
    if (Array.isArray(data.data.output_images)) candidates.push(...data.data.output_images)
    if (data.data.url || data.data.b64_json) candidates.push(data.data)
  }
  if (Array.isArray(data.images)) candidates.push(...data.images)
  if (Array.isArray(data.output_images)) candidates.push(...data.output_images)
  if (data.result && Array.isArray(data.result.images)) candidates.push(...data.result.images)
  if (data.result && Array.isArray(data.result.data)) candidates.push(...data.result.data)

  return candidates.map(normalizeImageItem).filter(Boolean)
}

function normalizeProgress(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return undefined
  if (number > 1) return Math.min(1, Math.max(0, number / 100))
  return Math.min(1, Math.max(0, number))
}

function extractTaskId(data) {
  const candidates = [
    data && data.requestId,
    data && data.request_id,
    data && data.task_id,
    data && data.taskId,
    data && data.id,
    data && data.data && data.data.requestId,
    data && data.data && data.data.request_id,
    data && data.data && data.data.task_id,
    data && data.data && data.data.id,
    data && data.task && data.task.id,
  ]
  for (const candidate of candidates) {
    if (candidate !== undefined && candidate !== null && String(candidate).trim()) {
      return String(candidate).trim()
    }
  }
  return ''
}

/* ------------------------------ 图片生成实现 ------------------------------ */

function buildImageBody({ config, preset, protocol, prompt, dimensions, n, seed, negativePrompt }) {
  const sizeField = config.image.sizeField || preset.image.sizeField
  const body = {
    model: config.image.model,
    prompt,
  }

  if (protocol.nField) body[protocol.nField] = n
  if (sizeField === 'aspect_ratio') body.aspect_ratio = dimensions.aspect
  else body[sizeField] = dimensions.size

  if (protocol.includeResponseFormat && preset.image.responseFormat) {
    // gpt-image-1 固定返回 base64，传 response_format 会被官方接口拒绝。
    if (!(config.provider === 'openai' && /^gpt-image/i.test(config.image.model))) {
      body.response_format = preset.image.responseFormat
    }
  }
  if (protocol.supportsNegativePrompt && negativePrompt) {
    body.negative_prompt = negativePrompt
  }
  if (protocol.supportsSeed && seed !== undefined && seed !== null && seed !== '') {
    const seedNumber = Number(seed)
    if (Number.isFinite(seedNumber)) body.seed = Math.trunc(seedNumber)
  }

  return body
}

async function requestOpenAIImage({ config, body, signal }) {
  const url = endpoint(config.image.baseUrl, '/images/generations')
  const { data } = await requestJson(url, {
    method: 'POST',
    headers: authHeaders(imageApiKey(config)),
    body,
    timeoutMs: IMAGE_TIMEOUT_MS,
    signal,
  })
  const images = extractImages(data)
  if (!images.length) {
    throw new GenError('NO_RESULT', '接口调用成功，但没有返回图片数据。', {
      detail: extractApiMessage(data),
    })
  }
  return { images, raw: data }
}

async function waitForModelscopeImage({ config, taskId, signal }) {
  const url = endpoint(config.image.baseUrl, `/tasks/${encodeURIComponent(taskId)}`)
  const headers = authHeaders(imageApiKey(config), { 'X-ModelScope-Async-Mode': 'true' })
  const started = Date.now()
  let attempt = 0
  let lastMessage = ''

  while (Date.now() - started < MODELSCOPE_IMAGE_MAX_WAIT_MS) {
    const delay = MODELSCOPE_IMAGE_POLL_DELAYS[
      Math.min(attempt, MODELSCOPE_IMAGE_POLL_DELAYS.length - 1)
    ]
    await sleep(delay, signal)
    attempt += 1

    const { data } = await requestJson(url, {
      headers,
      timeoutMs: IMAGE_TIMEOUT_MS,
      signal,
    })
    const images = extractImages(data)
    if (images.length) return { images, raw: data }

    const status = String((data && (data.task_status || data.status)) || '').toUpperCase()
    lastMessage = extractApiMessage(data)
    if (['FAILED', 'FAIL', 'ERROR', 'CANCELED', 'CANCELLED'].includes(status)) {
      throw new GenError('TASK_FAILED', 'ModelScope 图片生成任务失败。', { detail: lastMessage })
    }
    if (['SUCCEED', 'SUCCESS', 'DONE', 'COMPLETED'].includes(status)) {
      throw new GenError('NO_RESULT', 'ModelScope 图片任务完成，但没有返回图片。', {
        detail: lastMessage,
      })
    }
  }

  throw new GenError('TIMEOUT', 'ModelScope 图片生成超时（超过 3 分钟）。')
}

async function requestModelscopeImage({ config, body, signal }) {
  const url = endpoint(config.image.baseUrl, '/images/generations')
  const headers = authHeaders(imageApiKey(config), { 'X-ModelScope-Async-Mode': 'true' })
  const { data, response } = await requestJson(url, {
    method: 'POST',
    headers,
    body,
    timeoutMs: IMAGE_TIMEOUT_MS,
    signal,
  })

  // 有的模型会同步返回图片，有的只返回 task_id。
  const images = extractImages(data)
  if (images.length) return { images, raw: data }

  const taskId = extractTaskId(data)
    || (response.headers.get('X-ModelScope-Task-Id') || '').trim()
  if (!taskId) {
    throw new GenError('NO_RESULT', 'ModelScope 没有返回图片或任务 ID。', {
      detail: extractApiMessage(data),
    })
  }
  return waitForModelscopeImage({ config, taskId, signal })
}

/**
 * 图片生成：一次性 await 到最终结果。
 * @returns {Promise<{images: Array<{url?: string, base64?: string, mime: string}>, raw: object}>}
 */
export async function generateImage(input, options = {}) {
  const args = input || {}
  const { signal } = options || {}
  const prompt = readString(args.prompt)
  if (!prompt) throw new GenError('NO_PROMPT', '请先输入图片提示词。')

  const config = requireImageConfig()
  const preset = getPreset(config.provider)
  const protocol = IMAGE_PROTOCOLS[config.provider] || IMAGE_PROTOCOLS.custom
  const dimensions = resolveImageDimensions(
    config.provider,
    config.image.model,
    args.aspect,
    protocol,
  )
  const maxN = config.provider === 'openai' && /dall-e-3/i.test(config.image.model)
    ? 1
    : protocol.maxN
  const n = clampNumber(args.n, 1, maxN, 1)
  const body = buildImageBody({
    config,
    preset,
    protocol,
    prompt,
    dimensions,
    n,
    seed: args.seed,
    negativePrompt: readString(args.negativePrompt),
  })

  if (protocol.style === 'modelscope') {
    return requestModelscopeImage({ config, body, signal })
  }
  return requestOpenAIImage({ config, body, signal })
}

/* ------------------------------ 视频生成实现 ------------------------------ */

async function submitSiliconflowVideo({ baseUrl, apiKey, model, prompt, dimensions, imageUrl, signal }) {
  const body = {
    model,
    prompt,
    image_size: dimensions.size,
  }
  if (imageUrl) body.image = imageUrl

  const { data } = await requestJson(endpoint(baseUrl, '/video/submit'), {
    method: 'POST',
    headers: authHeaders(apiKey),
    body,
    timeoutMs: VIDEO_SUBMIT_TIMEOUT_MS,
    signal,
  })
  return { data, taskId: extractTaskId(data), style: 'siliconflow' }
}

async function submitZhipuVideo({ baseUrl, apiKey, model, prompt, dimensions, imageUrl, duration, signal }) {
  const body = {
    model,
    prompt,
    size: dimensions.size,
    duration,
  }
  if (imageUrl) body.image_url = imageUrl

  const { data } = await requestJson(endpoint(baseUrl, '/videos/generations'), {
    method: 'POST',
    headers: authHeaders(apiKey),
    body,
    timeoutMs: VIDEO_SUBMIT_TIMEOUT_MS,
    signal,
  })
  return { data, taskId: extractTaskId(data), style: 'zhipu' }
}

async function submitModelscopeVideo({ baseUrl, apiKey, model, prompt, dimensions, imageUrl, signal }) {
  const body = {
    model,
    prompt,
    size: dimensions.size,
  }
  if (imageUrl) body.image_url = imageUrl

  const { data, response } = await requestJson(endpoint(baseUrl, '/videos/generations'), {
    method: 'POST',
    headers: authHeaders(apiKey, { 'X-ModelScope-Async-Mode': 'true' }),
    body,
    timeoutMs: VIDEO_SUBMIT_TIMEOUT_MS,
    signal,
  })
  const taskId = extractTaskId(data)
    || (response.headers.get('X-ModelScope-Task-Id') || '').trim()
  return { data, taskId, style: 'modelscope' }
}

async function submitVideoTask(options) {
  const { config, baseUrl, apiKey, model } = options
  const providerId = config.provider

  if (providerId === 'siliconflow') {
    const result = await submitSiliconflowVideo({ ...options, baseUrl, apiKey, model })
    if (!result.taskId) {
      throw new GenError('NO_RESULT', '硅基流动没有返回视频任务 ID。', {
        detail: extractApiMessage(result.data),
      })
    }
    return result
  }

  if (providerId === 'zhipu') {
    const result = await submitZhipuVideo({ ...options, baseUrl, apiKey, model })
    if (!result.taskId) {
      throw new GenError('NO_RESULT', '智谱没有返回视频任务 ID。', {
        detail: extractApiMessage(result.data),
      })
    }
    return result
  }

  if (providerId === 'modelscope') {
    const result = await submitModelscopeVideo({ ...options, baseUrl, apiKey, model })
    if (!result.taskId) {
      throw new GenError('NO_RESULT', 'ModelScope 没有返回视频任务 ID。', {
        detail: extractApiMessage(result.data),
      })
    }
    return result
  }

  // 自定义网关：先按硅基流动的 /video/submit 试，404/405 再按智谱的 /videos/generations 试。
  try {
    const result = await submitSiliconflowVideo({ ...options, baseUrl, apiKey, model })
    if (!result.taskId) {
      throw new GenError('NO_RESULT', '自定义网关没有返回视频任务 ID。', {
        detail: extractApiMessage(result.data),
      })
    }
    return { ...result, taskId: `sf:${result.taskId}` }
  } catch (error) {
    const fallback = error instanceof GenError && (error.status === 404 || error.status === 405)
    if (!fallback) throw error
  }

  const result = await submitZhipuVideo({ ...options, baseUrl, apiKey, model })
  if (!result.taskId) {
    throw new GenError('NO_RESULT', '自定义网关没有返回视频任务 ID。', {
      detail: extractApiMessage(result.data),
    })
  }
  return { ...result, taskId: `zp:${result.taskId}` }
}

function parseSiliconflowStatus(data) {
  const rawStatus = String((data && data.status) || '').toLowerCase()
  const videoUrl = firstUrl(data && data.results && data.results.videos)
    || firstUrl(data && data.results && data.results.video)
    || firstUrl(data && data.videos)
    || firstUrl(data && data.data && data.data.videos)
  const progress = normalizeProgress(
    (data && (data.progress ?? data.progress_percent)) ?? (data && data.data && data.data.progress),
  )
  const reason = (data && (data.reason || data.message)) || ''

  if (['succeed', 'success', 'succeeded', 'completed', 'done'].includes(rawStatus)) {
    return { status: 'done', videoUrl, message: reason, raw: data, progress }
  }
  if (['failed', 'fail', 'error'].includes(rawStatus)) {
    return { status: 'failed', videoUrl, message: reason, raw: data, progress }
  }
  if (videoUrl) {
    return { status: 'done', videoUrl, message: reason, raw: data, progress }
  }
  if (['inqueue', 'queued', 'queue', 'pending'].includes(rawStatus)) {
    return { status: 'pending', videoUrl: '', message: reason, raw: data, progress }
  }
  return { status: 'running', videoUrl: '', message: reason, raw: data, progress }
}

function parseZhipuStatus(data) {
  const rawStatus = String((data && (data.task_status || data.status)) || '').toUpperCase()
  const videoUrl = firstUrl(data && data.video_result)
    || firstUrl(data && data.video_url)
    || firstUrl(data && data.data)
  const progress = normalizeProgress(data && data.progress)
  const reason = extractApiMessage(data) || (data && data.task_status === 'FAIL' ? '任务被服务端终止。' : '')

  if (['SUCCESS', 'SUCCEED', 'SUCCEEDED', 'DONE', 'COMPLETED'].includes(rawStatus)) {
    return { status: 'done', videoUrl, message: reason, raw: data, progress }
  }
  if (['FAIL', 'FAILED', 'ERROR', 'CANCELED', 'CANCELLED'].includes(rawStatus)) {
    return { status: 'failed', videoUrl, message: reason, raw: data, progress }
  }
  if (['PENDING', 'QUEUED', 'WAITING'].includes(rawStatus)) {
    return { status: 'pending', videoUrl: '', message: reason, raw: data, progress }
  }
  return { status: 'running', videoUrl: '', message: reason, raw: data, progress }
}

function parseModelscopeStatus(data) {
  const rawStatus = String((data && (data.task_status || data.status)) || '').toUpperCase()
  const videoUrl = firstUrl(data && data.output_videos)
    || firstUrl(data && data.videos)
    || firstUrl(data && data.output && data.output.videos)
  const progress = normalizeProgress(data && data.progress)
  const reason = extractApiMessage(data)

  if (['SUCCEED', 'SUCCESS', 'SUCCEEDED', 'DONE', 'COMPLETED'].includes(rawStatus)) {
    return { status: 'done', videoUrl, message: reason, raw: data, progress }
  }
  if (['FAILED', 'FAIL', 'ERROR', 'CANCELED', 'CANCELLED'].includes(rawStatus)) {
    return { status: 'failed', videoUrl, message: reason, raw: data, progress }
  }
  if (['PENDING', 'QUEUED', 'WAITING', 'INQUEUE'].includes(rawStatus)) {
    return { status: 'pending', videoUrl: '', message: reason, raw: data, progress }
  }
  return { status: 'running', videoUrl: '', message: reason, raw: data, progress }
}

function resolveTaskStyle(provider, taskId) {
  const id = String(taskId || '')
  if (id.startsWith('sf:')) return { style: 'siliconflow', id: id.slice(3) }
  if (id.startsWith('zp:')) return { style: 'zhipu', id: id.slice(3) }
  if (id.startsWith('ms:')) return { style: 'modelscope', id: id.slice(3) }
  if (provider === 'siliconflow' || provider === 'zhipu' || provider === 'modelscope') {
    return { style: provider, id }
  }
  return { style: 'auto', id }
}

async function querySiliconflowStatus(baseUrl, apiKey, taskId, signal) {
  const url = endpoint(baseUrl, '/video/status')
  const headers = authHeaders(apiKey)
  try {
    const { data } = await requestJson(url, {
      method: 'POST',
      headers,
      body: { requestId: taskId },
      timeoutMs: VIDEO_POLL_TIMEOUT_MS,
      signal,
    })
    return data
  } catch (error) {
    // 旧版部署的 /video/status 只支持 GET ?requestId=，404/405 时回退一次。
    if (error instanceof GenError && (error.status === 404 || error.status === 405)) {
      const { data } = await requestJson(
        `${url}?requestId=${encodeURIComponent(taskId)}`,
        { headers, timeoutMs: VIDEO_POLL_TIMEOUT_MS, signal },
      )
      return data
    }
    throw error
  }
}

async function queryZhipuStatus(baseUrl, apiKey, taskId, signal) {
  const url = endpoint(baseUrl, `/async-result/${encodeURIComponent(taskId)}`)
  const { data } = await requestJson(url, {
    headers: authHeaders(apiKey),
    timeoutMs: VIDEO_POLL_TIMEOUT_MS,
    signal,
  })
  return data
}

async function queryModelscopeStatus(baseUrl, apiKey, taskId, signal) {
  const url = endpoint(baseUrl, `/tasks/${encodeURIComponent(taskId)}`)
  const { data } = await requestJson(url, {
    headers: authHeaders(apiKey, { 'X-ModelScope-Async-Mode': 'true' }),
    timeoutMs: VIDEO_POLL_TIMEOUT_MS,
    signal,
  })
  return data
}

async function queryVideoStatus({ taskId, provider, signal }) {
  const config = loadGenConfig()
  if (!config.enabled) throw new GenError('DISABLED', ERROR_MESSAGES.DISABLED)

  const providerId = provider || config.provider
  const preset = getPreset(providerId)
  if (!preset.video) {
    throw new GenError('UNSUPPORTED', `${preset.name} 没有视频生成能力。`)
  }
  const apiKey = videoApiKey(config)
  if (!apiKey) throw new GenError('NO_KEY', '尚未配置视频生成 API Key，请先在设置中填写。')

  const baseUrl = providerId === config.provider
    ? (config.video.baseUrl || preset.video.baseUrl)
    : preset.video.baseUrl
  if (!baseUrl) throw new GenError('NO_CONFIG', '视频接口的 Base URL 为空。')

  const resolved = resolveTaskStyle(providerId, taskId)
  if (!resolved.id) throw new GenError('BAD_ARGUMENT', '缺少视频任务 ID。')

  if (resolved.style === 'siliconflow') {
    const data = await querySiliconflowStatus(baseUrl, apiKey, resolved.id, signal)
    return parseSiliconflowStatus(data)
  }
  if (resolved.style === 'zhipu') {
    const data = await queryZhipuStatus(baseUrl, apiKey, resolved.id, signal)
    return parseZhipuStatus(data)
  }
  if (resolved.style === 'modelscope') {
    const data = await queryModelscopeStatus(baseUrl, apiKey, resolved.id, signal)
    return parseModelscopeStatus(data)
  }

  try {
    const data = await querySiliconflowStatus(baseUrl, apiKey, resolved.id, signal)
    return parseSiliconflowStatus(data)
  } catch (error) {
    const fallback = error instanceof GenError && (error.status === 404 || error.status === 405)
    if (!fallback) throw error
  }
  const data = await queryZhipuStatus(baseUrl, apiKey, resolved.id, signal)
  return parseZhipuStatus(data)
}

/**
 * 查询一次视频任务状态（不循环）。轮询节奏由 generateVideo 负责。
 * @returns {Promise<{status: 'pending'|'running'|'done'|'failed', videoUrl?: string, message?: string}>}
 */
export async function pollVideo(input) {
  const { taskId, provider, onProgress, signal } = input || {}
  const result = await queryVideoStatus({ taskId, provider, signal })

  if (typeof onProgress === 'function') {
    if (result.status === 'done') onProgress(1)
    else if (typeof result.progress === 'number') onProgress(normalizeProgress(result.progress) ?? 0)
  }

  return {
    status: result.status,
    videoUrl: result.videoUrl || undefined,
    message: result.message || undefined,
  }
}

async function waitForVideo({ taskId, provider, emit, signal }) {
  const started = Date.now()
  let attempt = 0

  for (;;) {
    if (signal && signal.aborted) throw createAbortError()

    const result = await queryVideoStatus({ taskId, provider, signal })

    if (result.status === 'done') {
      if (!result.videoUrl) {
        throw new GenError('NO_RESULT', '视频任务已完成，但没有返回视频地址。')
      }
      emit(1)
      return result
    }
    if (result.status === 'failed') {
      throw new GenError('TASK_FAILED', '视频生成任务失败。', { detail: result.message })
    }

    const elapsed = Date.now() - started
    if (elapsed > VIDEO_MAX_WAIT_MS) {
      throw new GenError('TIMEOUT', '视频生成超时：超过 10 分钟仍未完成。')
    }

    const providerProgress = typeof result.progress === 'number'
      ? 0.05 + 0.9 * normalizeProgress(result.progress)
      : 0.05 + 0.9 * Math.min(1, elapsed / VIDEO_MAX_WAIT_MS)
    emit(Math.min(providerProgress, 0.95))

    const delay = VIDEO_POLL_DELAYS[Math.min(attempt, VIDEO_POLL_DELAYS.length - 1)]
    await sleep(delay, signal)
    attempt += 1
  }
}

/**
 * 视频生成：提交任务后按 2s → 5s → 8s 指数退避轮询，最多等 10 分钟。
 * @returns {Promise<{videoUrl: string, raw: object}>}
 */
export async function generateVideo(input, options = {}) {
  const args = input || {}
  const { onProgress, signal } = options || {}
  const prompt = readString(args.prompt)
  if (!prompt) throw new GenError('NO_PROMPT', '请先输入视频提示词。')

  const { config, preset, baseUrl, model, apiKey } = requireVideoConfig()
  const protocol = VIDEO_PROTOCOLS[config.provider] || VIDEO_PROTOCOLS.custom
  const dimensions = resolveDimensions(args.aspect, {
    sizes: protocol.sizes,
    base: 1280,
    maxSide: protocol.maxSide,
    fallback: '9:16',
  })
  const duration = normalizeDuration(args.duration, config.provider)
  const imageUrl = readString(args.imageUrl)

  let lastProgress = 0
  const emit = (value) => {
    if (typeof onProgress !== 'function') return
    const next = Math.max(lastProgress, Math.min(1, Math.max(0, value)))
    if (next > lastProgress || next === 1) {
      lastProgress = next
      onProgress(next)
    }
  }
  emit(0.02)

  const submitted = await submitVideoTask({
    config,
    preset,
    baseUrl,
    apiKey,
    model,
    prompt,
    dimensions,
    duration,
    imageUrl,
    signal,
  })
  emit(0.05)

  const last = await waitForVideo({
    taskId: submitted.taskId,
    provider: config.provider,
    emit,
    signal,
  })

  return { videoUrl: last.videoUrl, raw: last.raw }
}

/* ----------------------------- 展示与视频下载 ----------------------------- */

const displayUrlCache = new Map()
const DISPLAY_URL_CACHE_LIMIT = 64

/**
 * 把生成结果转成可直接放进 <img src> 的地址：url 原样返回，base64 拼成 data: URL 并缓存。
 */
export function toDisplayUrl(item) {
  if (!item) return ''

  if (typeof item === 'string') {
    if (/^(https?:\/\/|data:|blob:)/i.test(item)) return item
    return toDisplayUrl({ base64: item })
  }
  if (typeof item !== 'object') return ''
  if (item.url) return item.url

  const base64 = firstString(item.base64, item.b64_json, item.b64)
  if (!base64) return ''
  if (base64.startsWith('data:')) return base64

  const mime = firstString(item.mime, item.mime_type) || mimeFromBase64(base64)
  const cacheKey = `${mime}|${base64}`
  const cached = displayUrlCache.get(cacheKey)
  if (cached) return cached

  const dataUrl = `data:${mime};base64,${base64.replace(/\s+/g, '')}`
  displayUrlCache.set(cacheKey, dataUrl)
  if (displayUrlCache.size > DISPLAY_URL_CACHE_LIMIT) {
    const oldestKey = displayUrlCache.keys().next().value
    displayUrlCache.delete(oldestKey)
  }
  return dataUrl
}

/**
 * 尝试把视频下载成 Blob；浏览器读不到（CORS）时回退到原始 URL，供 <video src> 直接播放。
 * @returns {Promise<{downloadable: boolean, blob: Blob|null, url: string, sourceUrl: string, mime: string, message?: string}>}
 */
export async function downloadVideo(videoUrl, options = {}) {
  const { signal } = options || {}
  if (!videoUrl) throw new GenError('BAD_ARGUMENT', '没有可下载的视频地址。')

  const requestSignal = createRequestSignal(signal, VIDEO_DOWNLOAD_TIMEOUT_MS)
  try {
    const response = await fetch(videoUrl, { signal: requestSignal.signal })
    if (!response.ok) {
      throw new GenError('HTTP', `视频下载失败（HTTP ${response.status}）。`, {
        status: response.status,
      })
    }
    const blob = await response.blob()
    const mime = blob.type || guessVideoMime(videoUrl)
    const objectUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(blob)
      : videoUrl
    return {
      downloadable: true,
      blob,
      url: objectUrl,
      sourceUrl: videoUrl,
      mime,
    }
  } catch {
    if (requestSignal.externalAborted()) throw createAbortError()
    const message = requestSignal.didTimeout()
      ? '视频下载超时，已回退为原始链接。'
      : '该视频地址不允许浏览器跨域读取，已回退为原始链接，可直接用于 <video src>。'
    return {
      downloadable: false,
      blob: null,
      url: videoUrl,
      sourceUrl: videoUrl,
      mime: guessVideoMime(videoUrl),
      message,
    }
  } finally {
    requestSignal.cleanup()
  }
}

/**
 * 释放 downloadVideo 创建的 blob: URL（组件卸载时调用）。
 */
export function releaseObjectUrl(url) {
  if (typeof url !== 'string' || !url.startsWith('blob:')) return
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url)
  }
}
