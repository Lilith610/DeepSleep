import { parseWorkContent } from './work.js'

export const MODELS = [
  {
    id: 'deepseek-flash',
    name: 'DeepSeek Flash',
    short: 'Flash',
    description: '响应更快，支持文件解析',
    supportsFiles: true,
  },
  {
    id: 'deepseek-v4-pro',
    name: 'DeepSeek V4 Pro',
    short: 'V4 Pro',
    description: '更强的复杂推理与写作',
    supportsFiles: false,
  },
]

export const DEFAULT_MODEL = 'deepseek-flash'
export const CUSTOM_MODEL = 'custom'

/** 网络中途断掉的统一文案：Android 切后台时系统常把 WebView 的连接掐掉，不用吓得用户以为断网。 */
export const NETWORK_ERROR_TEXT = '连接被系统掐断了（多半是切到后台导致的）。已保留已收到的内容，切回前台点「重试」或直接再发一条就行。'

/** 判断是不是「网络层面」的失败，区别于 API Key / 余额这类业务错误。 */
export function isNetworkFailure(error) {
  if (!error || error.name === 'AbortError') return false
  if (error.network === true) return true
  if (error.name === 'TypeError') return true
  return /network error|failed to fetch|load failed|net::ERR_|ERR_NETWORK|ERR_CONNECTION|ERR_INTERNET|network changed|connection (reset|closed|aborted)|socket hang up/i
    .test(String(error.message || ''))
}

function tagNetworkError(error, partial = {}) {
  const wrapped = new Error(NETWORK_ERROR_TEXT)
  wrapped.network = true
  wrapped.friendly = true
  wrapped.cause = error
  wrapped.partial = partial
  return wrapped
}

export function getModel(id) {
  return MODELS.find((model) => model.id === id) || MODELS[0]
}

function normalizeBaseUrl(baseUrl) {
  return (baseUrl || 'https://api.deepseek.com').trim().replace(/\/+$/, '')
}

function endpoint(baseUrl, path) {
  const base = normalizeBaseUrl(baseUrl)
  if (/\/chat\/completions$/i.test(base)) return base
  return `${base}${path}`
}

function friendlyError(status, body) {
  if (status === 401) return 'API Key 无效或已过期，请在设置中重新填写。'
  if (status === 402) return '账户余额不足，请前往 DeepSeek 开放平台充值。'
  if (status === 403) return '当前 API Key 没有访问权限。'
  if (status === 404) return '接口地址不存在，请检查 Base URL。'
  if (status === 408) return '文件上传超时，请重试或换一个更小的文件。'
  if (status === 413) return '文件超过 DeepSeek 的大小限制。'
  if (status === 429) return '请求太频繁、额度已用尽，或并发解析文件过多，请稍后再试。'
  if (status >= 500) return `DeepSeek 服务暂时不可用（${status}），请稍后重试。`
  const message = body?.error?.message || body?.message
  return message ? `请求失败：${message}` : `请求失败（HTTP ${status}）。`
}

export async function testConnection({ apiKey, baseUrl }) {
  let response
  try {
    const headers = {}
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`
    response = await fetch(endpoint(baseUrl, '/models'), { headers })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new Error('无法连接 API：请检查网络，或确认 Base URL 允许浏览器跨域访问。')
  }
  if (!response.ok) {
    let body = null
    try { body = await response.json() } catch { /* ignore */ }
    throw new Error(friendlyError(response.status, body))
  }
  const data = await response.json().catch(() => null)
  return Array.isArray(data?.data) ? data.data : []
}

/* -------------------------------- balance --------------------------------- */

/** 读取账户余额（DeepSeek /user/balance）。 */
export async function fetchBalance({ apiKey, baseUrl }) {
  if (!apiKey) throw new Error('请先填写 API Key')
  let response
  try {
    response = await fetch(endpoint(baseUrl, '/user/balance'), {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new Error('无法读取余额：请检查网络，或确认 Base URL 允许浏览器跨域访问。')
  }
  if (!response.ok) {
    let body = null
    try { body = await response.json() } catch { /* ignore */ }
    throw new Error(friendlyError(response.status, body))
  }
  const data = await response.json().catch(() => null)
  const info = Array.isArray(data?.balance_infos) ? (data.balance_infos[0] || null) : null
  return {
    available: Boolean(data?.is_available),
    currency: info?.currency || 'CNY',
    total: Number(info?.total_balance) || 0,
    granted: Number(info?.granted_balance) || 0,
    toppedUp: Number(info?.topped_up_balance) || 0,
  }
}

/* ---------------------------------- files --------------------------------- */

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tif', 'tiff'])
const TEXT_EXTENSIONS = [
  'txt', 'md', 'markdown', 'csv', 'json', 'jsonc', 'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs',
  'css', 'scss', 'less', 'html', 'htm', 'xml', 'svg', 'yaml', 'yml', 'toml', 'ini', 'cfg',
  'conf', 'py', 'java', 'c', 'cpp', 'cc', 'h', 'hpp', 'go', 'rs', 'php', 'rb', 'sql', 'log',
  'sh', 'bash', 'zsh', 'bat', 'ps1', 'vue', 'svelte', 'dart', 'kt', 'kts', 'swift', 'scala',
  'lua', 'r', 'm', 'mm', 'tex', 'graphql', 'proto', 'env', 'gitignore', 'dockerignore',
]
const TEXT_FILENAMES = ['Dockerfile', 'Makefile', 'README', 'LICENSE']
const PARSE_DOCUMENT_EXTENSIONS = new Set(['pdf', 'doc', 'docx', 'ppt', 'pptx'])
const OFFICE_DATA_EXTENSIONS = new Set(['xls', 'xlsx'])
const EBOOK_EXTENSIONS = new Set(['epub', 'mobi'])

export function fileExtension(name = '') {
  return name.split('.').pop()?.toLowerCase() || ''
}

export function filePurpose(file) {
  const ext = fileExtension(file.name)
  if (PARSE_DOCUMENT_EXTENSIONS.has(ext)) return 'rich_layout_recognition'
  if (['bmp', 'tif', 'tiff'].includes(ext)) return 'rich_layout_recognition'
  return 'user_data'
}

export function isPlainTextUpload(file) {
  if (!file) return false
  const ext = fileExtension(file.name)
  return file.type.startsWith('text/') || TEXT_EXTENSIONS.includes(ext) || (!ext && TEXT_FILENAMES.includes(file.name))
}

export function validateFileForDeepSeek(file) {
  if (!file) return '没有选择文件'
  const ext = fileExtension(file.name)
  const isImage = IMAGE_EXTENSIONS.has(ext) || file.type.startsWith('image/')
  const isParsedDocument = PARSE_DOCUMENT_EXTENSIONS.has(ext)
  const isOfficeData = OFFICE_DATA_EXTENSIONS.has(ext)
  const isEbook = EBOOK_EXTENSIONS.has(ext)
  const isText = isPlainTextUpload(file)
  if (!isImage && !isParsedDocument && !isOfficeData && !isEbook && !isText) {
    return `暂不支持识别 .${ext || '未知'} 文件；支持图片、PDF、Word、PPT、Excel、文本、代码与 EPUB/MOBI。`
  }
  const limitMB = isParsedDocument ? 100 : isImage ? 64 : 32
  if (file.size > limitMB * 1024 * 1024) return `${file.name} 超过 ${limitMB}MB 上限`
  return ''
}

export async function uploadDeepSeekFile({ file, apiKey, baseUrl, signal }) {
  const problem = validateFileForDeepSeek(file)
  if (problem) throw new Error(problem)
  const form = new FormData()
  // DeepSeek Files API 要求 purpose 字段出现在 file 字段之前。
  form.append('purpose', filePurpose(file))
  form.append('file', file, file.name)
  let response
  try {
    response = await fetch(endpoint(baseUrl, '/files'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new Error(`无法上传 ${file.name}：请检查网络或跨域访问。`)
  }
  if (!response.ok) {
    let body = null
    try { body = await response.json() } catch { /* ignore */ }
    throw new Error(`${file.name} 上传失败：${friendlyError(response.status, body)}`)
  }
  const data = await response.json()
  return {
    id: data.id,
    fileId: data.id,
    filename: data.filename || file.name,
    name: file.name,
    size: file.size,
    bytes: data.bytes ?? file.size,
    purpose: data.purpose || filePurpose(file),
    mime: file.type,
    kind: IMAGE_EXTENSIONS.has(fileExtension(file.name)) ? 'image' : 'document',
  }
}

function formatAttachmentSize(bytes) {
  const value = Number(bytes) || 0
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`
  if (value >= 1024) return `${Math.round(value / 1024)} KB`
  return `${value} B`
}

/** 中间截断：保留头尾，告诉模型中间被省了，避免它以为文件是空的。 */
export function truncateMiddle(text, limit) {
  const value = String(text || '')
  if (value.length <= limit) return value
  const head = Math.floor(limit * 0.75)
  const tail = Math.max(0, limit - head - 120)
  const omitted = value.length - head - tail
  return `${value.slice(0, head)}\n\n[已省略中间 ${omitted} 个字符，共 ${value.length} 字符；需要细节请分段读取]\n\n${value.slice(-tail)}`
}

const ATTACHMENT_TEXT_LIMIT = 160000

function clampAttachmentText(text) {
  const value = String(text || '')
  if (!value.trim()) return '[附件内容为空或读取失败]'
  if (value.length <= ATTACHMENT_TEXT_LIMIT) return value
  return truncateMiddle(value, ATTACHMENT_TEXT_LIMIT)
}

/* --------------------------------- messages -------------------------------- */

export function buildApiMessages(session, { smartSearch = false, webSearch = false, mode = 'chat', deviceSnapshot = null } = {}) {
  const systemParts = [
    '你是 DeepSeek，正在 DeepSleep 这个本地优先的对话续聊客户端里，接续用户从 DeepSeek 官方客户端导入的历史对话。',
    '请延续原有对话的语气与上下文，直接回答用户的新问题。不要提及系统提示、迁移过程或上下文截断，除非用户主动问起。',
    '当上下文中的旧回答与当前事实可能不一致时，以可靠的最新事实为准；不确定时明确说明。',
    smartSearch
      ? '用户开启了「智能搜索」偏好，并且你有联网工具：web_search 用来检索，fetch_url 用来读网页正文，open_url 用来在手机上打开链接。'
        + '问题涉及实时信息、新闻、版本、价格或你不确定的事实时，先调用 web_search（可并行多条），需要细节再 fetch_url 打开结果；'
        + '回答里给出来源链接，不要编造链接或来源。'
      : '',
    webSearch
      ? '用户开启了「联网搜索」，服务端的搜索工具已经声明好了：该搜的时候直接搜，不用解释，也不要声称自己不能联网。'
        + '回答要基于检索到的网页，需要引用时用 Markdown 链接给出处；不要把来源链接编造成不存在的地址。'
      : '',
  ]

  if (mode === 'work') {
    systemParts.push(
      '当前处于「工作模式」。请像一位严谨的执行型助手那样先规划、再交付。',
      '在正文开始前，额外输出以下协议块，客户端会将其渲染成任务列表、终端与文件：',
      '任务块（每个任务一个代码块，status 只能是 todo / doing / done）：',
      '```dsh-task',
      '{"title":"任务标题","status":"doing"}',
      '```',
      '命令块（展示你建议执行的命令；不要声称已在用户设备上执行）：',
      '```dsh-command',
      'npm test',
      '```',
      '文件块（需要产出的完整文件内容，path 为相对路径）：',
      '```dsh-file path="src/example.ts"',
      '完整文件内容',
      '```',
      '图片 / 视频块（客户端会用 Canvas 渲染成真实可下载的成品，必须严格合法 JSON）：',
      '```dsh-art',
      '{"kind":"image","title":"标题","subtitle":"副标题","palette":["#0b1020","#4f7cff","#7cf7d8"],"background":"mesh","aspect":"4:5","blocks":[{"type":"heading","text":"标题"},{"type":"text","text":"正文"}],"effects":["grain","bloom","vignette"]}',
      '```',
      'kind 为 "video" 时再加 "fps":30,"duration":5,"motion":"reveal"。块类型可用 heading / text / quote / stat / list / badge / shape；需要海报、封面、插图、概念图、动态片头时优先输出这个块，一次最多 2 个。',
      '如果用户要的是写实照片、人像、真实场景这类「照片级」图片，就输出 {"kind":"image","prompt":"详细英文画面描述（主体、构图、光线、镜头、风格、画质）","aspect":"4:5"}，客户端会调用用户配置的外接生图接口（如 siliconflow/zhipu/openai）；不要编造图片链接，也不要声称自己直接画了图。',
      '然后输出简明的 Markdown 正文说明。任务最多 5 个，文件内容必须完整可下载。',
      '你没有真实终端权限，不能声称已经执行了未执行的命令，也不能声称修改了用户本机文件；所有命令和文件都是在本客户端中生成的预览。',
    )
    if (deviceSnapshot) {
      const battery = deviceSnapshot.battery || {}
      const storage = deviceSnapshot.storage || {}
      const gb = (bytes) => (Number(bytes) > 0 ? (Number(bytes) / 1024 / 1024 / 1024).toFixed(1) + ' GB' : '未知')
      systemParts.push(
        '客户端刚刚通过 ADB shell 读取到这台手机的实时状态，可直接用于回答，不要再说你看不到：',
        `- 机型：${deviceSnapshot.brand || ''} ${deviceSnapshot.model || ''}，Android ${deviceSnapshot.release || ''}（SDK ${deviceSnapshot.sdk || ''}）`,
        `- 电量：${battery.percent >= 0 ? battery.percent + '%' : '未知'}，${battery.statusText || '状态未知'}，温度 ${battery.temperatureC ?? '未知'}°C，电压 ${battery.voltageMv || '未知'}mV`,
        `- 存储（/data）：已用 ${gb(storage.usedBytes)} / 共 ${gb(storage.totalBytes)}，剩余 ${gb(storage.freeBytes)}`,
        '这些数据由客户端注入，不是你执行的命令；需要更多信息时再给出 `dsh-command` 让用户一键运行。',
      )
    }
  }

  const system = systemParts.filter(Boolean).join('\n')

  const history = (session?.messages || [])
    .filter((message) => {
      if (message.role !== 'user' && message.role !== 'assistant') return false
      return message.content?.trim() || message.attachments?.length
    })
    .slice(-30)
    .map((message) => {
      const { cleanContent } = parseWorkContent(message.content || '')
      const text = cleanContent || message.content || ''
      if (message.role === 'user' && message.attachments?.length) {
        const parts = []
        if (text.trim()) parts.push({ type: 'text', text })
        for (const attachment of message.attachments) {
          const body = attachment.textContent || attachment.text
          if (body) {
            parts.push({
              type: 'text',
              text: `\n\n--- 附件：${attachment.name} ---\n${clampAttachmentText(body)}`,
            })
          } else if (attachment.fileId) {
            parts.push({ type: 'file', file_id: attachment.fileId })
          } else if (attachment.name) {
            parts.push({
              type: 'text',
              text: `\n\n[附件 ${attachment.name}（${formatAttachmentSize(attachment.size)}）内容未能读取，请在回复里说明并请用户重新附加]`,
            })
          }
        }
        if (parts.length) return { role: 'user', content: parts }
      }
      return { role: message.role, content: text }
    })

  // 上下文预算按「字符」算，但**永远先保住最新一条用户消息**。
  // 旧实现从后往前累加，一旦最后一条自己就超预算，会先 break 再 unshift，
  // 结果把用户刚发的那条整条丢掉 —— 模型就会说「你什么都没发」。
  const CONTEXT_CHAR_BUDGET = 240000
  const NEWEST_MESSAGE_LIMIT = 140000
  const measure = (message) => (typeof message.content === 'string'
    ? message.content.length
    : 400 + message.content.reduce((sum, part) => sum + (part.text?.length || 0), 0))
  const clampMessage = (message, limit) => {
    if (typeof message.content === 'string') {
      if (message.content.length <= limit) return message
      return { ...message, content: truncateMiddle(message.content, limit) }
    }
    if (!Array.isArray(message.content)) return message
    let left = limit
    const parts = []
    for (const part of message.content) {
      if (part.type === 'file') {
        parts.push(part)
        continue
      }
      const text = String(part.text || '')
      const slice = text.length <= left ? text : truncateMiddle(text, Math.max(2000, left))
      left -= slice.length
      parts.push({ ...part, text: slice })
      if (left <= 0) break
    }
    return { ...message, content: parts }
  }

  const trimmed = []
  let total = 0
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const message = history[index]
    const isNewest = index === history.length - 1
    const limit = isNewest ? NEWEST_MESSAGE_LIMIT : CONTEXT_CHAR_BUDGET
    const cost = measure(message)
    if (!isNewest && total + cost > CONTEXT_CHAR_BUDGET) continue
    const fitted = clampMessage(message, isNewest ? limit : Math.max(4000, CONTEXT_CHAR_BUDGET - total))
    total += measure(fitted)
    trimmed.unshift(fitted)
  }
  // 极端情况：历史为空也必须把最新一条带上。
  if (!trimmed.length && history.length) trimmed.push(clampMessage(history[history.length - 1], NEWEST_MESSAGE_LIMIT))
  if (trimmed.length && trimmed[0].role === 'assistant') trimmed.unshift({ role: 'user', content: '继续。' })

  return [{ role: 'system', content: system }, ...trimmed]
}

/**
 * 直接调用 DeepSeek Chat Completions，逐块解析 SSE。
 * 返回完整正文、思考内容和 usage。
 */
export async function streamChat({
  apiKey,
  baseUrl = 'https://api.deepseek.com',
  model = DEFAULT_MODEL,
  deepThink = false,
  webSearch = false,
  messages,
  signal,
  onDelta,
  onReasoning,
  onSearch,
}) {
  // DeepSeek 官方的服务端联网工具：搜索与抓取都在服务端完成，客户端不执行工具。
  // 官方要求联网时使用 deepseek-flash，所以这里强制切换，避免 400。
  // 第三方（OpenAI 兼容）接口不认识的 stream_options / thinking / 专用工具一律不发。
  const deepSeekForSearch = webSearch && (/deepseek\.com/i.test(String(baseUrl)) || /^deepseek/i.test(String(model)))
  const deepSeek = /deepseek\.com/i.test(String(baseUrl)) || /^deepseek/i.test(String(model))
  const effectiveModel = deepSeekForSearch ? 'deepseek-flash' : model
  const tools = deepSeekForSearch
    ? [{ type: 'deepseek_web_search' }, { type: 'deepseek_read_url' }]
    : null
  let response
  try {
    const headers = { 'Content-Type': 'application/json' }
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`
    response = await fetch(endpoint(baseUrl, '/chat/completions'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: effectiveModel,
        messages,
        stream: true,
        ...(deepSeek ? { stream_options: { include_usage: true }, thinking: { type: deepThink ? 'enabled' : 'disabled' } } : {}),
        max_tokens: 8192,
        ...(tools ? { tools } : {}),
      }),
      signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new Error('无法连接 API：请检查网络，或确认 Base URL 允许浏览器跨域访问。')
  }

  if (!response.ok) {
    let body = null
    try { body = await response.json() } catch { /* ignore */ }
    throw new Error(friendlyError(response.status, body))
  }
  if (!response.body) throw new Error('当前浏览器不支持流式响应，请升级浏览器后重试。')

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let content = ''
  let reasoning = ''
  let usage = null
  let finished = false
  let finishReason = ''
  const sources = []
  const seenSources = new Set()
  const annotations = []

  const pushSource = (item) => {
    if (!item) return
    const url = String(item.url || item.link || '').trim()
    if (!/^https?:\/\//i.test(url)) return
    const key = url.replace(/\/+$/, '').toLowerCase()
    if (seenSources.has(key)) return
    seenSources.add(key)
    sources.push({
      url,
      title: String(item.title || item.site_name || item.siteName || url).trim(),
      icon: item.site_icon || item.icon || '',
    })
  }

  const handleEvent = (chunk) => {
    const lines = chunk.split('\n')
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const data = trimmed.slice(5).trim()
      if (!data || data === '[DONE]') {
        if (data === '[DONE]') finished = true
        continue
      }
      let payload
      try { payload = JSON.parse(data) } catch { continue }
      if (payload.error) throw new Error(payload.error.message || '生成失败')
      if (payload.usage) usage = payload.usage
      const choice = payload.choices?.[0]
      if (!choice) continue
      const delta = choice.delta

      // 联网工具的过程事件（chat/completions 扩展字段，和 delta 平级）
      const event = choice.server_tool_event
      if (event && typeof event === 'object') {
        if (event.type === 'call_started') {
          const queries = Array.isArray(event.call?.action?.queries) ? event.call.action.queries : []
          const url = event.call?.action?.url || ''
          onSearch?.({
            phase: 'start',
            kind: event.call?.kind || 'search',
            queries,
            url,
          })
        } else if (event.type === 'call_completed') {
          const call = event.call || {}
          if (Array.isArray(call.sources)) call.sources.forEach(pushSource)
          if (call.page?.url) pushSource(call.page)
          onSearch?.({ phase: 'done', kind: call.kind || 'search', count: sources.length })
        }
      }

      if (delta) {
        if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
          reasoning += delta.reasoning_content
          onReasoning?.(delta.reasoning_content, reasoning)
        }
        if (typeof delta.content === 'string' && delta.content) {
          content += delta.content
          onDelta?.(delta.content, content)
        }
        // 完整调用记录与引用只在最后一个 chunk 下发一次
        if (Array.isArray(delta.server_tool_calls)) {
          for (const step of delta.server_tool_calls) {
            for (const call of step?.calls || []) {
              if (Array.isArray(call.sources)) call.sources.forEach(pushSource)
              if (call.page?.url) pushSource(call.page)
            }
          }
        }
        if (Array.isArray(delta.annotations)) {
          for (const note of delta.annotations) {
            const cite = note?.url_citation
            if (cite?.url) {
              annotations.push(cite)
              pushSource({ url: cite.url, title: cite.title })
            }
          }
          onSearch?.({ phase: 'citations', count: sources.length })
        }
      }
      if (choice.finish_reason) {
        finishReason = choice.finish_reason
        finished = true
      }
    }
  }

  try {
    while (!finished) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split('\n\n')
      buffer = parts.pop() || ''
      for (const part of parts) handleEvent(part)
    }
    if (buffer.trim()) handleEvent(buffer)
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    if (isNetworkFailure(error)) throw tagNetworkError(error, { content, reasoning })
    throw error
  } finally {
    try { reader.releaseLock() } catch { /* ignore */ }
  }
  return { content, reasoning, usage, sources, annotations, model: effectiveModel, finishReason }
}

export function conversationApiMessagesForRetry(session) {
  return buildApiMessages(session)
}

/**
 * 非流式请求，支持 Function Calling。
 * 返回 { content, toolCalls, usage, finishReason }。
 */
export async function requestChatWithTools({
  apiKey,
  baseUrl = 'https://api.deepseek.com',
  model = DEFAULT_MODEL,
  deepThink = false,
  messages,
  tools,
  signal,
}) {
  let response
  const deepSeek = /deepseek/i.test(String(baseUrl)) || /^deepseek/i.test(String(model))
  try {
    const headers = { 'Content-Type': 'application/json' }
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`
    response = await fetch(endpoint(baseUrl, '/chat/completions'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        ...(deepSeek ? { thinking: { type: deepThink ? 'enabled' : 'disabled' } } : {}),
        ...(tools?.length ? { tools, tool_choice: 'auto' } : {}),
        max_tokens: 8192,
      }),
      signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new Error('无法连接 API：请检查网络，或确认 Base URL 允许浏览器跨域访问。')
  }

  if (!response.ok) {
    let body = null
    try { body = await response.json() } catch { /* ignore */ }
    throw new Error(friendlyError(response.status, body))
  }

  const data = await response.json()
  const choice = data?.choices?.[0] || {}
  const message = choice.message || {}
  const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : []
  return {
    content: typeof message.content === 'string' ? message.content : '',
    reasoning: message.reasoning_content || '',
    toolCalls,
    usage: data?.usage || null,
    finishReason: choice.finish_reason || '',
  }
}

/**
 * 流式 + Function Calling：边生成边回调思考/正文/工具调用片段。
 * 比非流式更早看到「我在想什么」，工具调用也能在生成结束的瞬间拿到。
 * 返回 { content, reasoning, toolCalls, usage, finishReason }。
 */
export async function streamChatWithTools({
  apiKey,
  baseUrl = 'https://api.deepseek.com',
  model = DEFAULT_MODEL,
  deepThink = false,
  messages,
  tools,
  signal,
  onDelta,
  onReasoning,
  onToolCall,
}) {
  let response
  const deepSeek = /deepseek/i.test(String(baseUrl)) || /^deepseek/i.test(String(model))
  try {
    const headers = { 'Content-Type': 'application/json' }
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`
    response = await fetch(endpoint(baseUrl, '/chat/completions'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        ...(deepSeek ? { stream_options: { include_usage: true }, thinking: { type: deepThink ? 'enabled' : 'disabled' } } : {}),
        ...(tools?.length ? { tools, tool_choice: 'auto' } : {}),
        max_tokens: 8192,
      }),
      signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new Error('无法连接 API：请检查网络，或确认 Base URL 允许浏览器跨域访问。')
  }

  if (!response.ok) {
    let body = null
    try { body = await response.json() } catch { /* ignore */ }
    throw new Error(friendlyError(response.status, body))
  }
  if (!response.body) throw new Error('当前浏览器不支持流式响应，请升级浏览器后重试。')

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let content = ''
  let reasoning = ''
  let usage = null
  let finishReason = ''
  let finished = false
  const calls = new Map()

  const takeCall = (index) => {
    if (!calls.has(index)) {
      calls.set(index, { id: '', type: 'function', function: { name: '', arguments: '' }, index })
    }
    return calls.get(index)
  }

  const handleEvent = (chunk) => {
    for (const line of chunk.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const data = trimmed.slice(5).trim()
      if (!data) continue
      if (data === '[DONE]') { finished = true; continue }
      let payload
      try { payload = JSON.parse(data) } catch { continue }
      if (payload.error) throw new Error(payload.error.message || '生成失败')
      if (payload.usage) usage = payload.usage
      const choice = payload.choices?.[0]
      if (!choice) continue
      const delta = choice.delta || {}
      if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
        reasoning += delta.reasoning_content
        onReasoning?.(delta.reasoning_content, reasoning)
      }
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content
        onDelta?.(delta.content, content)
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const piece of delta.tool_calls) {
          const index = typeof piece.index === 'number' ? piece.index : 0
          const call = takeCall(index)
          if (piece.id) call.id = piece.id
          if (piece.type) call.type = piece.type
          const fn = piece.function || {}
          if (fn.name) call.function.name += fn.name
          if (typeof fn.arguments === 'string') call.function.arguments += fn.arguments
          onToolCall?.(call.function.name, call.function.arguments, index)
        }
      }
      if (choice.finish_reason) {
        finishReason = choice.finish_reason
        finished = true
      }
    }
  }

  try {
    while (!finished) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split('\n\n')
      buffer = parts.pop() || ''
      for (const part of parts) handleEvent(part)
    }
    if (buffer.trim()) handleEvent(buffer)
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    if (isNetworkFailure(error)) throw tagNetworkError(error, { content, reasoning })
    throw error
  } finally {
    try { reader.releaseLock() } catch { /* ignore */ }
  }

  const toolCalls = [...calls.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, call], i) => ({
      id: call.id || `call_${Date.now()}_${i}`,
      type: 'function',
      function: { name: call.function.name, arguments: call.function.arguments || '{}' },
    }))
    .filter((call) => call.function.name)

  return { content, reasoning, toolCalls, usage, finishReason }
}
