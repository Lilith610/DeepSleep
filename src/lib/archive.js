import JSZip from 'jszip'
import { uid } from './utils.js'

const MANIFEST = 'manifest.json'
const INDEX = 'chat_session_index.json'

function safeDate(value, fallback = Date.now()) {
  if (!value) return fallback
  const time = new Date(value).getTime()
  return Number.isFinite(time) ? time : fallback
}

function normalizeTitle(value, messages) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (raw) return raw.replace(/\s+/g, ' ').slice(0, 80)
  const firstUser = messages.find((message) => message.role === 'user' && message.content?.trim())
  if (!firstUser) return '未命名对话'
  return firstUser.content.replace(/[#>*`_\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 38) || '未命名对话'
}

function fragmentsToText(fragments, types) {
  if (!Array.isArray(fragments)) return ''
  return fragments
    .filter((fragment) => fragment && types.includes(fragment.type))
    .map((fragment) => (typeof fragment.content === 'string' ? fragment.content : ''))
    .filter(Boolean)
    .join('\n\n')
}

function linearize(messages, currentMessageId) {
  if (!Array.isArray(messages) || !messages.length) return []
  const byId = new Map()
  for (const message of messages) {
    if (message && typeof message === 'object' && message.id !== undefined) {
      byId.set(String(message.id), message)
    }
  }
  let cursor = currentMessageId !== undefined && currentMessageId !== null
    ? byId.get(String(currentMessageId))
    : null
  if (!cursor) {
    const sorted = [...messages].filter((message) => message && message.id !== undefined)
      .sort((a, b) => Number(a.id) - Number(b.id))
    cursor = sorted[sorted.length - 1]
  }
  const path = []
  const visited = new Set()
  while (cursor) {
    if (visited.has(String(cursor.id))) break
    visited.add(String(cursor.id))
    path.push(cursor)
    if (cursor.parent_id === null || cursor.parent_id === undefined) break
    cursor = byId.get(String(cursor.parent_id))
  }
  path.reverse()
  return path
}

function convertV3Message(message, fallbackTime) {
  const role = message.role === 'USER' ? 'user' : message.role === 'ASSISTANT' ? 'assistant' : null
  if (!role) return null
  const fragments = Array.isArray(message.fragments) ? message.fragments : []
  const thinking = fragmentsToText(fragments, ['THINK'])
  let content = fragmentsToText(fragments, role === 'user' ? ['REQUEST'] : ['RESPONSE'])
  if (role === 'assistant' && !content) {
    content = fragmentsToText(fragments, ['TEMPLATE_RESPONSE'])
  }
  if (!content.trim() && !thinking.trim()) return null
  const status = message.status || 'FINISHED'
  return {
    id: uid('msg'),
    role,
    content: content.trim(),
    ...(thinking.trim() ? { thinking: thinking.trim() } : {}),
    createdAt: safeDate(message.inserted_at, fallbackTime),
    importedStatus: status,
  }
}

function convertV3Session(raw, indexEntry) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.messages)) return null
  const chain = linearize(raw.messages, raw.current_message_id)
  const fallbackTime = safeDate(raw.inserted_at, safeDate(raw.updated_at, Date.now()))
  const messages = chain
    .map((message) => convertV3Message(message, fallbackTime))
    .filter(Boolean)
  if (!messages.length) return null
  return {
    id: `imported-${raw.id || uid('session')}`,
    title: normalizeTitle(raw.title || indexEntry?.title, messages),
    pinned: Boolean(indexEntry?.pinned || raw.pinned),
    demo: false,
    imported: true,
    source: 'deepseek-zip',
    createdAt: safeDate(raw.inserted_at, indexEntry ? safeDate(indexEntry.inserted_at) : fallbackTime),
    updatedAt: safeDate(raw.updated_at, indexEntry ? safeDate(indexEntry.updated_at) : Date.now()),
    messages,
  }
}

function normalizeRole(value) {
  const role = String(value || '').toLowerCase()
  if (['user', 'human', 'request', '提问', '用户'].includes(role)) return 'user'
  if (['assistant', 'ai', 'bot', 'response', '回答', '助手', 'model'].includes(role)) return 'assistant'
  return null
}

function contentFromUnknown(value) {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    return value.map((part) => {
      if (typeof part === 'string') return part
      if (!part || typeof part !== 'object') return ''
      return part.text || part.content || ''
    }).filter(Boolean).join('\n\n')
  }
  if (value && typeof value === 'object') {
    return value.text || value.content || value.value || ''
  }
  return ''
}

function genericMessages(rawMessages) {
  if (!Array.isArray(rawMessages)) return []
  const output = []
  rawMessages.forEach((message) => {
    if (!message || typeof message !== 'object') return
    const role = normalizeRole(message.role || message.sender || message.author || message.type)
    if (!role) return
    let content = contentFromUnknown(message.content ?? message.text ?? message.message)
    let thinking = contentFromUnknown(message.thinking ?? message.reasoning_content ?? message.reasoning)
    if (!content && Array.isArray(message.fragments)) {
      content = fragmentsToText(message.fragments, role === 'user' ? ['REQUEST'] : ['RESPONSE', 'TEMPLATE_RESPONSE'])
      thinking = thinking || fragmentsToText(message.fragments, ['THINK'])
    }
    if (!content.trim() && !thinking.trim()) return
    output.push({
      id: uid('msg'),
      role,
      content: content.trim(),
      ...(thinking.trim() ? { thinking: thinking.trim() } : {}),
      createdAt: safeDate(message.created_at || message.inserted_at || message.timestamp),
    })
  })
  return output
}

function genericSessionFromObject(raw, hintId = '') {
  if (!raw || typeof raw !== 'object') return null
  const rawMessages = raw.messages || raw.chat_messages || raw.conversation || raw.turns
  const messages = genericMessages(rawMessages)
  if (!messages.length) return null
  const title = normalizeTitle(raw.title || raw.name || raw.conversation_title || raw.topic, messages)
  const created = raw.inserted_at || raw.created_at || raw.createdAt || messages[0]?.createdAt
  const updated = raw.updated_at || raw.updatedAt || messages[messages.length - 1]?.createdAt || created
  return {
    id: `imported-${raw.id || raw.session_id || hintId || uid('session')}`,
    title,
    pinned: Boolean(raw.pinned || raw.is_pinned),
    demo: false,
    imported: true,
    source: 'deepseek-json',
    createdAt: safeDate(created),
    updatedAt: safeDate(updated),
    messages,
  }
}

function findConversationArray(value, depth = 0) {
  if (depth > 4 || value === null || typeof value !== 'object') return null
  if (Array.isArray(value)) {
    if (value.some((item) => item && typeof item === 'object' && (item.messages || item.chat_messages))) return value
    for (const item of value) {
      const found = findConversationArray(item, depth + 1)
      if (found) return found
    }
    return null
  }
  for (const key of ['conversations', 'sessions', 'chats', 'data', 'items', 'history']) {
    if (Array.isArray(value[key]) && value[key].length) {
      const found = findConversationArray(value[key], depth + 1)
      if (found) return found
    }
  }
  for (const child of Object.values(value)) {
    if (child && typeof child === 'object') {
      const found = findConversationArray(child, depth + 1)
      if (found) return found
    }
  }
  return null
}

function sessionsFromGenericJson(data, fileHint = '') {
  if (Array.isArray(data)) {
    const direct = data.map((item, index) => genericSessionFromObject(item, `${fileHint}-${index}`)).filter(Boolean)
    if (direct.length) return direct
  }
  if (data && typeof data === 'object' && Array.isArray(data.messages)) {
    const single = genericSessionFromObject(data, fileHint)
    if (single) return [single]
  }
  const array = findConversationArray(data)
  if (array) {
    return array.map((item, index) => genericSessionFromObject(item, `${fileHint}-${index}`)).filter(Boolean)
  }
  return []
}

function dedupeAndSort(sessions) {
  const map = new Map()
  for (const session of sessions) {
    if (!session || !session.messages?.length) continue
    const existing = map.get(session.id)
    if (!existing || session.messages.length > existing.messages.length) map.set(session.id, session)
  }
  return [...map.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}

async function parseZip(file, onProgress) {
  const zip = await JSZip.loadAsync(file)
  const entries = Object.values(zip.files).filter((entry) => !entry.dir)
  const manifestEntry = entries.find((entry) => entry.name === MANIFEST)
  let warnings = []
  let formatVersion = null
  if (manifestEntry) {
    try {
      const manifest = JSON.parse(await manifestEntry.async('string'))
      formatVersion = Number(manifest.export_format_version)
      if (formatVersion > 3) {
        warnings.push(`归档版本 v${formatVersion} 高于当前解析器支持的 v3，已尽力兼容。`)
      }
    } catch {
      warnings.push('manifest.json 无法解析，已切换为通用 JSON 解析。')
    }
  }

  const indexEntry = entries.find((entry) => entry.name === INDEX)
  let index = []
  if (indexEntry) {
    try {
      const parsed = JSON.parse(await indexEntry.async('string'))
      if (Array.isArray(parsed)) index = parsed
    } catch {
      warnings.push('会话索引无法解析，标题将从消息中推断。')
    }
  }
  const indexMap = new Map(index.map((item) => [String(item.id), item]))

  const sessionEntries = entries.filter((entry) => {
    return /^chat_sessions\/[^/]+\.json$/i.test(entry.name) && !entry.name.includes('_files/')
  })

  if (sessionEntries.length) {
    const sessions = []
    let processed = 0
    for (const entry of sessionEntries) {
      processed += 1
      onProgress?.({ phase: 'read', processed, total: sessionEntries.length })
      try {
        const raw = JSON.parse(await entry.async('string'))
        const fileId = entry.name.split('/').pop().replace(/\.json$/i, '')
        const session = convertV3Session(raw, indexMap.get(raw.id || fileId))
        if (session) sessions.push(session)
      } catch {
        warnings.push(`${entry.name} 解析失败，已跳过。`)
      }
    }
    onProgress?.({ phase: 'done', processed: sessionEntries.length, total: sessionEntries.length })
    return {
      sessions: dedupeAndSort(sessions),
      formatVersion,
      warnings,
      entryCount: entries.length,
    }
  }

  // 非官方 v3 归档：扫描 ZIP 内 JSON，用通用解析器识别对话。
  const jsonEntries = entries.filter((entry) => entry.name.toLowerCase().endsWith('.json'))
  const sessions = []
  let processed = 0
  for (const entry of jsonEntries) {
    processed += 1
    onProgress?.({ phase: 'scan', processed, total: jsonEntries.length })
    try {
      const data = JSON.parse(await entry.async('string'))
      sessions.push(...sessionsFromGenericJson(data, entry.name))
    } catch {
      // 图片清单、账号信息之类的非会话 JSON 忽略即可。
    }
  }
  if (!sessions.length) {
    throw new Error('ZIP 中没有识别到对话。请确认导入的是 DeepSeek「导出所有历史对话」生成的压缩包。')
  }
  return {
    sessions: dedupeAndSort(sessions),
    formatVersion,
    warnings,
    entryCount: entries.length,
  }
}

export async function importArchiveFile(file, onProgress) {
  if (!file) throw new Error('没有选择文件')
  const lower = file.name.toLowerCase()
  const isZip = lower.endsWith('.zip') || file.type === 'application/zip' || file.type === 'application/x-zip-compressed'
  if (!isZip) {
    if (!lower.endsWith('.json')) throw new Error('请选择 DeepSeek 导出的 .zip 或 .json 文件')
    let data
    try {
      data = JSON.parse(await file.text())
    } catch {
      throw new Error('JSON 文件无法解析，可能已损坏。')
    }
    onProgress?.({ phase: 'scan', processed: 1, total: 1 })
    const sessions = sessionsFromGenericJson(data, file.name.replace(/\W+/g, '-'))
    if (!sessions.length) throw new Error('JSON 中没有识别到可导入的对话。')
    return { sessions: dedupeAndSort(sessions), formatVersion: null, warnings: [], entryCount: 1 }
  }

  let result
  try {
    result = await parseZip(file, onProgress)
  } catch (error) {
    if (error?.message?.includes('没有识别到对话')) throw error
    throw new Error('压缩包解析失败，可能已损坏或不是有效的 ZIP 文件。')
  }
  return result
}

export function summarizeImport(result) {
  const sessions = result.sessions || []
  let messages = 0
  let thinking = 0
  let lastActivity = 0
  sessions.forEach((session) => {
    messages += session.messages.length
    thinking += session.messages.filter((message) => message.thinking).length
    lastActivity = Math.max(lastActivity, session.updatedAt || 0)
  })
  return {
    sessions: sessions.length,
    messages,
    thinking,
    lastActivity,
    version: result.formatVersion,
    warnings: result.warnings || [],
  }
}
