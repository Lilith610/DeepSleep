/**
 * 音乐页的纯逻辑封装：歌词解析、收藏/历史存储、下载与 MediaSession。
 *
 * 这里不依赖 React，所有浏览器 API 都在 try/catch 里调用，方便在
 * 不支持 localStorage / mediaSession / fetch 的环境里优雅降级。
 */

// --------------------------------- 存储键 ---------------------------------
export const FAVORITES_KEY = 'dsc.music.favorites'
export const RECENT_SEARCHES_KEY = 'dsc.music.recentSearches'
export const RECENT_PLAYED_KEY = 'dsc.music.recentPlayed'

export const FAVORITES_LIMIT = 200
export const RECENT_SEARCHES_LIMIT = 10
export const RECENT_PLAYED_LIMIT = 20

function readJson(key, fallback) {
  try {
    if (typeof localStorage === 'undefined') return fallback
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const value = JSON.parse(raw)
    return value
  } catch {
    return fallback
  }
}

function writeJson(key, value) {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 隐私模式 / 配额不足时保持安静，收藏只在本次会话生效。
  }
}

function uniqueId(track) {
  return track?.id || `${track?.title || ''}::${track?.artist || ''}`
}

/**
 * 只保留可持久化、可跨会话恢复的字段。
 * 收藏里必须带歌名、歌手、音频地址、来源与歌词。
 */
export function normalizeTrack(track) {
  if (!track) return null
  return {
    id: uniqueId(track),
    title: track.title || '',
    artist: track.artist || '',
    album: track.album || '',
    cover: track.cover || '',
    url: track.url || '',
    remote: track.remote !== false,
    preview: Boolean(track.preview),
    source: track.source || '',
    lyrics: typeof track.lyrics === 'string' ? track.lyrics : '',
  }
}

export function loadFavorites() {
  const value = readJson(FAVORITES_KEY, [])
  if (!Array.isArray(value)) return []
  return value.map(normalizeTrack).filter((item) => item && item.id && item.url).slice(0, FAVORITES_LIMIT)
}

export function saveFavorites(list) {
  writeJson(FAVORITES_KEY, (Array.isArray(list) ? list : []).map(normalizeTrack).filter(Boolean))
}

export function isFavorited(list, track) {
  if (!track) return false
  const id = uniqueId(track)
  return (list || []).some((item) => uniqueId(item) === id)
}

/** 纯函数：返回新的收藏数组，组件负责保存。 */
export function toggleFavoriteList(list, track) {
  if (!track) return list || []
  const id = uniqueId(track)
  const exists = (list || []).some((item) => uniqueId(item) === id)
  if (exists) return (list || []).filter((item) => uniqueId(item) !== id)
  return [normalizeTrack(track), ...(list || [])].filter(Boolean).slice(0, FAVORITES_LIMIT)
}

export function loadRecentSearches() {
  const value = readJson(RECENT_SEARCHES_KEY, [])
  if (!Array.isArray(value)) return []
  return value.filter((item) => typeof item === 'string' && item.trim()).slice(0, RECENT_SEARCHES_LIMIT)
}

export function saveRecentSearches(list) {
  writeJson(RECENT_SEARCHES_KEY, (Array.isArray(list) ? list : []).slice(0, RECENT_SEARCHES_LIMIT))
}

/** 关键词去重（忽略大小写与首尾空格），新的排最前，上限 10。 */
export function pushRecentSearch(list, keyword) {
  const value = String(keyword || '').trim()
  if (!value) return list || []
  const lower = value.toLowerCase()
  const rest = (list || []).filter((item) => typeof item === 'string' && item.trim().toLowerCase() !== lower)
  return [value, ...rest].slice(0, RECENT_SEARCHES_LIMIT)
}

export function removeRecentSearch(list, keyword) {
  return (list || []).filter((item) => item !== keyword)
}

export function loadRecentPlayed() {
  const value = readJson(RECENT_PLAYED_KEY, [])
  if (!Array.isArray(value)) return []
  return value.map(normalizeTrack).filter((item) => item && item.id && item.url).slice(0, RECENT_PLAYED_LIMIT)
}

export function saveRecentPlayed(list) {
  writeJson(RECENT_PLAYED_KEY, (Array.isArray(list) ? list : []).map(normalizeTrack).filter(Boolean))
}

/** 最近播放按曲目去重，新的排最前，上限 20。 */
export function pushRecentPlayed(list, track) {
  const normalized = normalizeTrack(track)
  if (!normalized || !normalized.id || !normalized.url) return list || []
  const rest = (list || []).filter((item) => uniqueId(item) !== normalized.id)
  return [normalized, ...rest].slice(0, RECENT_PLAYED_LIMIT)
}

// --------------------------------- 歌词 ---------------------------------
const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
const META_TAG = /^\s*\[(ar|ti|al|au|by|offset|length|re|ve|kana|language):/i

function parseFraction(raw) {
  if (!raw) return 0
  if (raw.length === 1) return Number(raw) / 10
  if (raw.length === 2) return Number(raw) / 100
  return Number(raw) / 1000
}

/**
 * 解析 LRC 文本。
 * - 支持一行多个时间戳：[00:12.00][01:20.50]歌词
 * - 支持 [mm:ss]、[mm:ss.xx]、[mm:ss.xxx]
 * - 忽略 [ar:] [ti:] [al:] [by:] [offset:] 等元信息与非歌词行
 * 返回按时间升序的 [{ time: 秒, text }]。
 */
export function parseLrc(text) {
  if (!text || typeof text !== 'string') return []
  const lines = []
  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine || META_TAG.test(rawLine)) continue
    TIME_TAG.lastIndex = 0
    const stamps = []
    let match = TIME_TAG.exec(rawLine)
    while (match) {
      const minute = Number(match[1]) || 0
      const second = Number(match[2]) || 0
      const fraction = parseFraction(match[3])
      stamps.push(minute * 60 + second + fraction)
      match = TIME_TAG.exec(rawLine)
    }
    if (!stamps.length) continue
    const content = rawLine.replace(TIME_TAG, '').trim()
    if (!content) continue
    for (const time of stamps) lines.push({ time, text: content })
  }
  lines.sort((a, b) => a.time - b.time)
  return lines
}

/** 二分查找当前时间对应的歌词行下标；早于第一行返回 -1。 */
export function findLyricIndex(lines, time) {
  if (!Array.isArray(lines) || !lines.length) return -1
  const value = Number(time) || 0
  let low = 0
  let high = lines.length - 1
  let result = -1
  while (low <= high) {
    const mid = (low + high) >> 1
    if (lines[mid].time <= value + 0.05) {
      result = mid
      low = mid + 1
    } else {
      high = mid - 1
    }
  }
  return result
}

// --------------------------------- 下载 ---------------------------------
const ILLEGAL_FILE_CHARS = /[\\/:*?"<>|\u0000-\u001f]/g

export function sanitizeFileName(value, fallback = 'music') {
  const cleaned = String(value || '').replace(ILLEGAL_FILE_CHARS, '_').replace(/\s+/g, ' ').trim()
  return (cleaned || fallback).slice(0, 120)
}

export function trackFileName(track) {
  const artist = sanitizeFileName(track?.artist || '未知歌手', '未知歌手')
  const title = sanitizeFileName(track?.title || '未知歌曲', '未知歌曲')
  return `${artist} - ${title}.mp3`
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  // 给浏览器留出读取 blob 的时间再释放。
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

/**
 * 跨域 / 大文件失败时的降级顺序：
 * 1) Android 原生桥 saveFile(filename, url)
 * 2) Android 原生桥 shareUrl(url, filename)
 * 3) 新页面打开音频地址（用户可长按保存）
 * 返回 { method: 'saveFile' | 'shareUrl' | 'open', filename }
 */
export function fallbackDownload(track, filename = trackFileName(track)) {
  const bridge = typeof window !== 'undefined' ? window.DeepSleepAndroid : null
  if (bridge) {
    if (typeof bridge.saveFile === 'function') {
      try {
        const result = bridge.saveFile(filename, track.url)
        if (result !== false) return { method: 'saveFile', filename }
      } catch {
        // 原生方法签名不匹配时继续尝试下一种方式。
      }
    }
    if (typeof bridge.shareUrl === 'function') {
      try {
        const result = bridge.shareUrl(track.url, filename)
        if (result !== false) return { method: 'shareUrl', filename }
      } catch {
        // ignore
      }
    }
  }
  try {
    window.open(track.url, '_blank', 'noopener,noreferrer')
  } catch {
    // 弹窗被拦截时仍然返回 open，由 UI 提示用户。
  }
  return { method: 'open', filename }
}

/**
 * 下载歌曲为「歌手 - 歌名.mp3」。
 * - 优先 fetch 成 blob 再保存，Content-Length 可读时通过 onProgress(百分比) 回报进度。
 * - 跨域 / 非 2xx 时走 fallbackDownload 降级。
 * 返回 { method: 'blob' | 'saveFile' | 'shareUrl' | 'open', filename }。
 */
export async function downloadTrack(track, { onProgress } = {}) {
  if (!track?.url) {
    const error = new Error('E_NO_URL')
    error.code = 'E_NO_URL'
    throw error
  }
  const filename = trackFileName(track)
  const isLocal = track.remote === false || /^blob:|^data:/i.test(track.url)

  if (isLocal) {
    try {
      triggerBlobDownload(await (await fetch(track.url)).blob(), filename)
      onProgress?.(100)
      return { method: 'blob', filename }
    } catch {
      return fallbackDownload(track, filename)
    }
  }

  let response
  try {
    response = await fetch(track.url, { credentials: 'omit', mode: 'cors' })
  } catch {
    return fallbackDownload(track, filename)
  }
  if (!response.ok) return fallbackDownload(track, filename)

  try {
    const total = Number(response.headers.get('content-length')) || 0
    let blob
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader()
      const chunks = []
      let received = 0
      let lastPercent = -1
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        received += value.byteLength
        if (total > 0) {
          const percent = Math.min(99, Math.floor((received / total) * 100))
          if (percent !== lastPercent) {
            lastPercent = percent
            onProgress?.(percent)
          }
        }
      }
      blob = new Blob(chunks, { type: response.headers.get('content-type') || 'audio/mpeg' })
    } else {
      blob = await response.blob()
    }
    triggerBlobDownload(blob, filename)
    onProgress?.(100)
    return { method: 'blob', filename }
  } catch {
    return fallbackDownload(track, filename)
  }
}

// ------------------------------ MediaSession ------------------------------
const MEDIA_ACTIONS = [
  'play',
  'pause',
  'stop',
  'previoustrack',
  'nexttrack',
  'seekbackward',
  'seekforward',
  'seekto',
]

function getSession() {
  try {
    if (typeof navigator === 'undefined') return null
    return navigator.mediaSession || null
  } catch {
    return null
  }
}

function normalizeArtwork(cover) {
  if (!cover) return []
  return [
    { src: cover, sizes: '96x96', type: 'image/jpeg' },
    { src: cover, sizes: '192x192', type: 'image/jpeg' },
    { src: cover, sizes: '512x512', type: 'image/jpeg' },
  ]
}

/** duration/position 必须合法，否则 setPositionState 会抛错。 */
export function safePositionState(duration, position, playbackRate = 1) {
  const total = Number(duration)
  const current = Number(position)
  if (!Number.isFinite(total) || total <= 0) return null
  if (!Number.isFinite(current)) return null
  const rate = Number(playbackRate)
  return {
    duration: total,
    position: Math.min(Math.max(current, 0), total),
    playbackRate: Number.isFinite(rate) && rate > 0 ? rate : 1,
  }
}

/**
 * MediaSession 控制器。所有调用都包在 try/catch 里：不安全环境或
 * 不支持 mediaSession 的浏览器中，方法变成安全的空操作。
 *
 * 通知栏收藏没有标准 action，兼容策略见 setFavoriteHandler。
 */
export function createMediaSessionController() {
  const session = getSession()
  const registeredActions = []

  const controller = {
    supported: Boolean(session),

    setMetadata({ title, artist, album, cover, favorite }) {
      if (!session || typeof MediaMetadata === 'undefined') return
      try {
        // 通知栏没有标准收藏按钮：把「♥ 」前缀写进 album，
        // 系统 UI（含部分车机/锁屏）会展示出来作为收藏状态提示。
        const albumText = album || 'DeepSleep 音乐'
        const displayAlbum = favorite ? `♥ ${albumText}` : albumText
        session.metadata = new MediaMetadata({
          title: title || 'DeepSleep 音乐',
          artist: artist || '',
          album: displayAlbum,
          artwork: normalizeArtwork(cover),
        })
      } catch {
        // ignore
      }
    },

    setPosition(duration, position, playbackRate = 1) {
      if (!session) return
      const state = safePositionState(duration, position, playbackRate)
      if (!state) return
      try {
        session.setPositionState(state)
      } catch {
        // 部分 WebView 在 duration 未知时会报错，忽略即可。
      }
    },

    setPlaybackState(state) {
      if (!session) return
      try {
        session.playbackState = state
      } catch {
        // ignore
      }
    },

    /**
     * 支持 play / pause / stop / previoustrack / nexttrack /
     * seekbackward / seekforward / seekto。
     * handlers 里每个动作都可以省略，省略时不注册。
     */
    register(handlers = {}) {
      if (!session || typeof session.setActionHandler !== 'function') return
      for (const action of MEDIA_ACTIONS) {
        const handler = handlers[action]
        if (typeof handler !== 'function') continue
        try {
          session.setActionHandler(action, handler)
          registeredActions.push(action)
        } catch {
          // 某些动作在旧浏览器里不支持，跳过。
        }
      }
    },

    /**
     * 通知栏收藏兜底：
     * - MediaSession 没有标准收藏 action，先检测 Android 原生桥
     *   window.DeepSleepAndroid.setFavoriteAction 是否存在；存在就把
     *   回调注册给原生（同时挂到 window.__dsMusicFavoriteAction，
     *   方便原生 WebView 直接 evaluateJavascript 调用）。
     * - 不存在时返回 false，由 UI 继续用 metadata.album 的「♥ 」前缀
     *   表示收藏状态，不硬塞进 nexttrack 等标准 action 里。
     */
    setFavoriteHandler(callback) {
      if (typeof callback !== 'function') return false
      try {
        if (typeof window !== 'undefined') window.__dsMusicFavoriteAction = callback
      } catch {
        // ignore
      }
      const bridge = typeof window !== 'undefined' ? window.DeepSleepAndroid : null
      if (!bridge || typeof bridge.setFavoriteAction !== 'function') return false
      try {
        bridge.setFavoriteAction(callback)
        return true
      } catch {
        return false
      }
    },

    clear() {
      if (!session) return
      try {
        session.metadata = null
        session.playbackState = 'none'
      } catch {
        // ignore
      }
    },

    destroy() {
      if (!session) return
      for (const action of registeredActions) {
        try {
          session.setActionHandler(action, null)
        } catch {
          // ignore
        }
      }
      registeredActions.length = 0
      try {
        if (typeof window !== 'undefined' && window.__dsMusicFavoriteAction) {
          window.__dsMusicFavoriteAction = null
        }
      } catch {
        // ignore
      }
      controller.clear()
    },
  }

  return controller
}
