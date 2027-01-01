const DB_NAME = 'deepseek-continuum'
const DB_VERSION = 1
const STORE = 'state'
const SESSIONS_KEY = 'sessions'
const API_KEY = 'dsc.api.config'

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function readKey(key) {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const request = tx.objectStore(STORE).get(key)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    tx.oncomplete = () => db.close()
  })
}

async function writeKey(key, value) {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(value, key)
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error)
    }
  })
}

async function deleteKey(key) {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(key)
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error)
    }
  })
}

export async function loadSessions() {
  try {
    const value = await readKey(SESSIONS_KEY)
    return Array.isArray(value) ? value : null
  } catch {
    try {
      const raw = localStorage.getItem('dsc.sessions')
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  }
}

export async function saveSessions(sessions) {
  try {
    await writeKey(SESSIONS_KEY, sessions)
    return true
  } catch {
    try {
      localStorage.setItem('dsc.sessions', JSON.stringify(sessions))
      return true
    } catch {
      return false
    }
  }
}

export async function clearStoredSessions() {
  try {
    await deleteKey(SESSIONS_KEY)
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem('dsc.sessions')
  } catch {
    // ignore
  }
}

export function loadApiConfig() {
  const fallback = { apiKey: '', baseUrl: 'https://api.deepseek.com', remember: true, customModel: '' }
  try {
    const raw = localStorage.getItem(API_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw)
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl ? parsed.baseUrl : fallback.baseUrl,
      remember: parsed.remember !== false,
      customModel: typeof parsed.customModel === 'string' ? parsed.customModel : '',
    }
  } catch {
    return fallback
  }
}

export function saveApiConfig(config) {
  try {
    if (!config.remember) {
      localStorage.removeItem(API_KEY)
      return
    }
    localStorage.setItem(API_KEY, JSON.stringify({
      apiKey: config.apiKey || '',
      baseUrl: config.baseUrl || 'https://api.deepseek.com',
      remember: true,
      customModel: config.customModel || '',
    }))
  } catch {
    // ignore
  }
}

export function maskKey(key) {
  if (!key) return ''
  if (key.length <= 10) return `${key.slice(0, 3)}••••`
  return `${key.slice(0, 6)}••••••${key.slice(-4)}`
}

/* ------------------------- 语音输入（在线转写） ------------------------- */

const VOICE_KEY = 'dsc.voice.asr'
/** 默认走硅基流动 SenseVoice：便宜、中文准，Key 填上就能用。 */
export const VOICE_DEFAULT = {
  baseUrl: 'https://api.siliconflow.cn',
  model: 'FunAudioLLM/SenseVoiceSmall',
}

export function loadVoiceConfig() {
  try {
    const raw = localStorage.getItem(VOICE_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    return {
      baseUrl: (parsed && typeof parsed.baseUrl === 'string' && parsed.baseUrl) || VOICE_DEFAULT.baseUrl,
      model: (parsed && typeof parsed.model === 'string' && parsed.model) || VOICE_DEFAULT.model,
      apiKey: (parsed && typeof parsed.apiKey === 'string' && parsed.apiKey) || '',
    }
  } catch {
    return { ...VOICE_DEFAULT, apiKey: '' }
  }
}

export function saveVoiceConfig(config) {
  try {
    localStorage.setItem(VOICE_KEY, JSON.stringify({
      baseUrl: (config.baseUrl || VOICE_DEFAULT.baseUrl).trim(),
      model: (config.model || VOICE_DEFAULT.model).trim(),
      apiKey: (config.apiKey || '').trim(),
    }))
    return true
  } catch {
    return false
  }
}

/** 接口地址 → 真正的转写端点（允许直接粘 /v1 或完整 URL）。 */
export function voiceEndpoint(baseUrl) {
  const base = String(baseUrl || VOICE_DEFAULT.baseUrl).trim().replace(/\/+$/, '')
  if (/\/audio\/transcriptions$/.test(base)) return base
  if (/\/v1$/.test(base)) return `${base}/audio/transcriptions`
  return `${base}/v1/audio/transcriptions`
}

/* ------------------------- 通用附加数据（看板娘模型等） ------------------------- */

export async function loadAux(key) {
  try { return await readKey(key) } catch { return null }
}

export async function saveAux(key, value) {
  try { await writeKey(key, value); return true } catch { return false }
}

export async function removeAux(key) {
  try { await deleteKey(key); return true } catch { return false }
}
