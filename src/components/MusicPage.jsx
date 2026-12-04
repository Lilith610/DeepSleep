import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Download,
  FileText,
  Heart,
  Loader2,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  Search,
  SkipBack,
  SkipForward,
  UploadCloud,
  Volume2,
  X,
} from 'lucide-react'
import '../app-music.css'
import { cn } from '../lib/utils.js'
import { useI18n } from '../i18n/I18nContext.jsx'
import {
  createMediaSessionController,
  downloadTrack,
  findLyricIndex,
  isFavorited,
  loadFavorites,
  loadRecentPlayed,
  loadRecentSearches,
  parseLrc,
  pushRecentPlayed,
  pushRecentSearch,
  removeRecentSearch,
  saveFavorites,
  saveRecentPlayed,
  saveRecentSearches,
  toggleFavoriteList,
} from '../lib/music.js'

function formatTime(value) {
  const seconds = Number(value) || 0
  const min = Math.floor(seconds / 60)
  const sec = Math.floor(seconds % 60)
  return `${min}:${String(sec).padStart(2, '0')}`
}

function toTrack(song, detail) {
  const cover =
    detail?.album?.picUrl ||
    detail?.al?.picUrl ||
    song?.album?.artist?.img1v1Url ||
    ''
  return {
    id: `ne-${song.id}`,
    title: song.name || '未知歌曲',
    artist: (song.artists || []).map((item) => item.name).filter(Boolean).join(' / ') || '未知歌手',
    album: song.album?.name || '',
    cover,
    url: `https://music.163.com/song/media/outer/url?id=${song.id}.mp3`,
    remote: true,
    preview: false,
    source: 'netease',
    // 搜索结果 / 详情里如果带歌词就直接用，没有则由用户手动粘贴 LRC。
    lyrics: song.lyric || song.lyrics || detail?.lyric || detail?.lyrics || '',
  }
}

function toItunesTrack(result) {
  return {
    id: `itunes-${result.trackId}`,
    title: result.trackName || 'Unknown',
    artist: result.artistName || '',
    album: result.collectionName || '',
    cover: result.artworkUrl100?.replace('100x100bb', '400x400bb') || '',
    url: result.previewUrl || '',
    remote: true,
    preview: true,
    source: 'itunes',
    lyrics: '',
  }
}

function parseJson(raw) {
  if (!raw) throw new Error('空响应')
  const data = JSON.parse(raw)
  if (data?.error) throw new Error(data.error)
  return data
}

export default function MusicPage({ open, onClose, notify }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [localTracks, setLocalTracks] = useState([])
  const [tab, setTab] = useState('search')
  const [searching, setSearching] = useState(false)
  const [current, setCurrent] = useState(null)
  const [playing, setPlaying] = useState(false)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(0.8)
  const [activeQueue, setActiveQueue] = useState([])
  const [favorites, setFavorites] = useState(loadFavorites)
  const [recentSearches, setRecentSearches] = useState(loadRecentSearches)
  const [recentPlayed, setRecentPlayed] = useState(loadRecentPlayed)
  const [searchFocused, setSearchFocused] = useState(false)
  const [downloading, setDownloading] = useState({})
  const [lyricIndex, setLyricIndex] = useState(-1)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editorText, setEditorText] = useState('')

  const localTracksRef = useRef([])
  const currentRef = useRef(null)
  const audioRef = useRef(null)
  const uploadRef = useRef(null)
  const lastErrorRef = useRef('')
  const mediaRef = useRef(null)
  const handlersRef = useRef({})
  const paintRef = useRef(() => {})

  // 进度相关全部走 DOM ref，避免 timeupdate 触发整页重渲染。
  const progressRangeRef = useRef(null)
  const progressTimeRef = useRef(null)
  const durationRef = useRef(0)
  const lastPositionPaintRef = useRef(0)

  // 歌词滚动同样只改 transform，rAF 节流。
  const lyricViewportRef = useRef(null)
  const lyricInnerRef = useRef(null)
  const lyricRafRef = useRef(0)
  const lyricIndexRef = useRef(-1)

  const bridge = typeof window !== 'undefined' ? window.DeepSleepAndroid : null
  const nativePlayer = Boolean(bridge?.isMusicAvailable?.())

  const lyrics = useMemo(() => parseLrc(current?.lyrics || ''), [current?.id, current?.lyrics])
  const favorited = useMemo(() => isFavorited(favorites, current), [favorites, current])
  const lyricsRef = useRef([])
  lyricsRef.current = lyrics
  currentRef.current = current

  const list =
    tab === 'local'
      ? localTracks
      : tab === 'favorites'
        ? favorites
        : tab === 'recent'
          ? recentPlayed
          : results

  const showRecentSearches =
    searchFocused && !query.trim() && recentSearches.length > 0

  // --------------------------- 持久化 / 资源清理 ---------------------------
  useEffect(() => {
    localTracksRef.current = localTracks
  }, [localTracks])

  useEffect(() => {
    return () => {
      localTracksRef.current.forEach((track) => {
        if (track.url) URL.revokeObjectURL(track.url)
      })
      if (lyricRafRef.current) cancelAnimationFrame(lyricRafRef.current)
      lyricRafRef.current = 0
    }
  }, [])

  useEffect(() => {
    saveFavorites(favorites)
  }, [favorites])

  useEffect(() => {
    saveRecentSearches(recentSearches)
  }, [recentSearches])

  useEffect(() => {
    saveRecentPlayed(recentPlayed)
  }, [recentPlayed])

  useEffect(() => {
    if (!nativePlayer && audioRef.current) audioRef.current.volume = volume
  }, [volume, nativePlayer])

  // ------------------------------ 歌词滚动 ------------------------------
  const scheduleLyricScroll = () => {
    if (lyricRafRef.current) return
    lyricRafRef.current = requestAnimationFrame(() => {
      lyricRafRef.current = 0
      const viewport = lyricViewportRef.current
      const inner = lyricInnerRef.current
      if (!viewport || !inner) return
      const index = lyricIndexRef.current
      const line = index >= 0 ? inner.children[index] : null
      const offset = line
        ? viewport.clientHeight / 2 - line.offsetTop - line.offsetHeight / 2
        : 0
      inner.style.transform = `translate3d(0, ${offset}px, 0)`
    })
  }

  const updateLyricAt = (time) => {
    const lines = lyricsRef.current
    if (!lines.length) return
    const next = findLyricIndex(lines, time)
    if (next !== lyricIndexRef.current) {
      lyricIndexRef.current = next
      setLyricIndex(next)
    }
    scheduleLyricScroll()
  }

  // ------------------------------ 进度绘制 ------------------------------
  const publishPosition = (value, force = false) => {
    // 原生播放服务自己维护通知栏进度，Web 端才需要 MediaSession.setPositionState。
    if (nativePlayer) return
    const now = Date.now()
    if (!force && now - lastPositionPaintRef.current < 500) return
    lastPositionPaintRef.current = now
    const controller = mediaRef.current
    if (!controller) return
    controller.setPosition(
      durationRef.current,
      Math.max(0, Number(value) || 0),
      audioRef.current?.playbackRate || 1,
    )
  }

  /** 直接改 DOM：进度条、当前时间、歌词高亮、通知栏进度。 */
  const paintProgress = (value, total) => {
    const seconds = Math.max(0, Number(value) || 0)
    if (typeof total === 'number' && Number.isFinite(total) && total >= 0) {
      durationRef.current = total
    }
    const max = durationRef.current || 0
    const range = progressRangeRef.current
    if (range) {
      if (max > 0) range.max = String(max)
      range.value = String(max > 0 ? Math.min(seconds, max) : seconds)
    }
    if (progressTimeRef.current) progressTimeRef.current.textContent = formatTime(seconds)
    updateLyricAt(seconds)
    publishPosition(seconds)
  }
  paintRef.current = paintProgress

  const seekTo = (value) => {
    const total = durationRef.current || 0
    const next = Math.max(0, total > 0 ? Math.min(Number(value) || 0, total) : Number(value) || 0)
    if (nativePlayer && current?.remote) {
      try {
        bridge.musicSeek(Math.round(next * 1000))
      } catch {
        // ignore
      }
    } else if (audioRef.current) {
      try {
        audioRef.current.currentTime = next
      } catch {
        // 元数据尚未加载时浏览器可能拒绝 seek，下一次 timeupdate 会校正。
      }
    }
    paintProgress(next, total)
    publishPosition(next, true)
  }

  const seekBy = (delta) => {
    // 用进度条当前值作为基准：原生播放时 audio 元素没有真实 currentTime。
    const fallback = Number(progressRangeRef.current?.value) || 0
    const audioPosition = audioRef.current?.currentTime
    const position =
      nativePlayer && current?.remote
        ? fallback
        : Number.isFinite(audioPosition)
          ? audioPosition
          : fallback
    seekTo(position + delta)
  }

  // --------------------------- MediaSession ---------------------------
  useEffect(() => {
    const controller = createMediaSessionController()
    mediaRef.current = controller
    controller.register({
      play: () => handlersRef.current.play?.(),
      pause: () => handlersRef.current.pause?.(),
      stop: () => handlersRef.current.stop?.(),
      previoustrack: () => handlersRef.current.previoustrack?.(),
      nexttrack: () => handlersRef.current.nexttrack?.(),
      seekbackward: (details) => handlersRef.current.seekbackward?.(details),
      seekforward: (details) => handlersRef.current.seekforward?.(details),
      seekto: (details) => handlersRef.current.seekto?.(details),
    })
    // 通知栏收藏兜底：原生支持时注册回调，不支持时由 album 的「♥ 」前缀表示。
    controller.setFavoriteHandler(() => handlersRef.current.toggleFavorite?.())
    return () => {
      controller.destroy()
      mediaRef.current = null
    }
  }, [])

  useEffect(() => {
    if (nativePlayer) return
    const controller = mediaRef.current
    if (!controller) return
    if (!current) {
      controller.clear()
      return
    }
    const albumText = lyrics[lyricIndex]?.text || 'DeepSleep 音乐'
    controller.setMetadata({
      title: current.title,
      artist: current.artist,
      album: albumText,
      cover: current.cover,
      favorite: favorited,
    })
    controller.setPlaybackState(playing ? 'playing' : 'paused')
  }, [current, favorited, lyricIndex, lyrics, playing, nativePlayer])

  useEffect(() => {
    if (nativePlayer || !playing || !current) return undefined
    const timer = setInterval(() => {
      const audio = audioRef.current
      if (!audio) return
      publishPosition(audio.currentTime, true)
    }, 1000)
    return () => clearInterval(timer)
  }, [playing, current, nativePlayer])

  useEffect(() => {
    lyricIndexRef.current = -1
    setLyricIndex(-1)
    if (lyricInnerRef.current) lyricInnerRef.current.style.transform = 'translate3d(0, 0, 0)'
    scheduleLyricScroll()
  }, [current?.id, current?.lyrics])

  // --------------------------- 原生播放服务 ---------------------------
  useEffect(() => {
    if (!nativePlayer) return undefined
    const handleState = (payload) => {
      try {
        const state = typeof payload === 'string' ? JSON.parse(payload) : payload
        if (!state || !Array.isArray(state.queue) || !state.queue.length) return
        const track = state.queue[state.index] || null
        setActiveQueue((prev) =>
          prev.length === state.queue.length && prev[0]?.id === state.queue[0]?.id ? prev : state.queue,
        )
        setCurrent((prev) =>
          prev && track && prev.id === track.id && prev.url === track.url ? prev : track,
        )
        setPlaying((prev) => (prev === Boolean(state.playing) ? prev : Boolean(state.playing)))
        if (Number.isFinite(Number(state.mode))) {
          const nativeMode = ['sequence', 'single', 'shuffle'][Number(state.mode)] || 'sequence'
          setPlayMode((prev) => (prev === nativeMode ? prev : nativeMode))
          try { localStorage.setItem('dsc.music.playMode', nativeMode) } catch { /* ignore */ }
        }
        const total = (Number(state.duration) || 0) / 1000
        const position = (Number(state.position) || 0) / 1000
        durationRef.current = total
        setDuration((prev) => (Math.abs(prev - total) > 0.2 ? total : prev))
        paintRef.current(position, total)
        if (state.error && state.error !== lastErrorRef.current) {
          lastErrorRef.current = state.error
          notify?.(t('播放失败，换一首试试'), 'error')
        }
      } catch {
        // 状态格式异常时保持安静，避免打断播放。
      }
    }
    window.__dsMusicState = handleState
    try {
      const initial = bridge.musicState?.()
      if (initial && initial !== '{}') handleState(initial)
    } catch {
      // ignore
    }
    return () => {
      if (window.__dsMusicState === handleState) window.__dsMusicState = null
    }
  }, [nativePlayer, notify, t, bridge])

  // ------------------------------ 播放控制 ------------------------------
  const playTrack = async (track, queue = null) => {
    if (!track?.url) {
      notify?.(t('这首歌没有可播放的音频源'), 'error')
      return
    }
    // 本地歌曲的 blob URL 只在本次会话内有效。
    if (track.remote === false) {
      const available = localTracksRef.current.some(
        (item) => item.id === track.id && item.url === track.url,
      )
      if (!available) {
        notify?.(t('本地歌曲已失效，请重新上传'), 'error')
        return
      }
    }
    const nextQueue = queue || [track]
    setCurrent(track)
    setActiveQueue(nextQueue)
    durationRef.current = 0
    setDuration(0)
    paintProgress(0, 0)
    setRecentPlayed((prev) => pushRecentPlayed(prev, track))
    lastErrorRef.current = ''

    if (nativePlayer && track.remote) {
      const serializable = nextQueue.filter((item) => item.remote && item.url)
      const index = Math.max(0, serializable.findIndex((item) => item.id === track.id))
      try {
        bridge.musicSetQueue(JSON.stringify(serializable), index)
      } catch {
        notify?.(t('播放失败，请检查音频格式或网络'), 'error')
      }
      return
    }

    const audio = audioRef.current
    if (!audio) return
    audio.src = track.url
    audio.currentTime = 0
    try {
      await audio.play()
      setPlaying(true)
    } catch {
      setPlaying(false)
      notify?.(t('播放失败，请检查音频格式或网络'), 'error')
    }
  }

  const togglePlay = async () => {
    if (!current) {
      const first = list[0]
      if (first) playTrack(first, list)
      return
    }
    if (nativePlayer && current.remote) {
      try {
        bridge.musicToggle()
      } catch {
        notify?.(t('播放失败'), 'error')
      }
      return
    }
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) {
      try {
        await audio.play()
        setPlaying(true)
      } catch {
        notify?.(t('播放失败'), 'error')
      }
    } else {
      audio.pause()
      setPlaying(false)
    }
  }

  // 播放模式：顺序 / 单曲循环 / 随机
  const [playMode, setPlayMode] = useState(() => {
    try {
      const saved = localStorage.getItem('dsc.music.playMode')
      return ['sequence', 'single', 'shuffle'].includes(saved) ? saved : 'sequence'
    } catch { return 'sequence' }
  })

  const changePlayMode = (next) => {
    const value = ['sequence', 'single', 'shuffle'].includes(next) ? next : 'sequence'
    setPlayMode(value)
    try { localStorage.setItem('dsc.music.playMode', value) } catch { /* ignore */ }
    // 只有原生播放服务在播时才同步；服务没运行时推过去会把前台服务拉起来（会崩）。
    try {
      if (nativePlayer && current?.remote) {
        const index = value === 'single' ? 1 : value === 'shuffle' ? 2 : 0
        window.DeepSleepAndroid?.musicSetMode?.(index)
      }
    } catch { /* 浏览器里没有桥，忽略 */ }
  }

  const playRelative = (direction) => {
    if (nativePlayer && current?.remote) {
      try {
        if (direction > 0) bridge.musicNext()
        else bridge.musicPrev()
      } catch {
        // ignore
      }
      return
    }
    const queue = activeQueue.length ? activeQueue : list
    if (!queue.length) return
    const index = queue.findIndex((track) => track.id === current?.id)

    // 单曲循环：下一首/自动结束都重播当前
    if (playMode === 'single' && current) {
      if (direction > 0) {
        seekTo(0)
        if (!playing) togglePlay()
        return
      }
    }

    // 随机：随机挑一首别的
    if (playMode === 'shuffle' && queue.length > 1) {
      let pick = index
      for (let attempt = 0; attempt < 12 && pick === index; attempt += 1) {
        pick = Math.floor(Math.random() * queue.length)
      }
      const random = queue[pick] || queue[0]
      if (random) playTrack(random, queue)
      return
    }

    const next = queue[(index + direction + queue.length) % queue.length]
    if (next) playTrack(next, queue)
  }

  const stopPlayback = () => {
    if (nativePlayer && current?.remote) {
      try {
        if (typeof bridge.musicStop === 'function') bridge.musicStop()
      } catch {
        // ignore
      }
      return
    }
    const audio = audioRef.current
    if (audio) {
      audio.pause()
      try {
        audio.currentTime = 0
      } catch {
        // ignore
      }
    }
    setPlaying(false)
    paintProgress(0, durationRef.current)
    publishPosition(0, true)
  }

  // ------------------------------ 收藏 / 歌词 ------------------------------
  const toggleFavorite = (track = current) => {
    if (!track) return
    const willAdd = !isFavorited(favorites, track)
    setFavorites((prev) => toggleFavoriteList(prev, track))
    notify?.(willAdd ? t('已添加到收藏') : t('已取消收藏'), 'success')
  }

  const openLyricsEditor = (track = current) => {
    if (!track) return
    setEditorText(track.lyrics || '')
    setEditorOpen(true)
  }

  const applyLyrics = (trackId, text) => {
    const patch = (items) =>
      (items || []).map((item) => (item.id === trackId ? { ...item, lyrics: text } : item))
    setResults(patch)
    setLocalTracks(patch)
    setRecentPlayed(patch)
    setFavorites(patch)
    setActiveQueue(patch)
    setCurrent((prev) => (prev && prev.id === trackId ? { ...prev, lyrics: text } : prev))
  }

  const saveLyrics = () => {
    const track = currentRef.current
    if (!track) return
    applyLyrics(track.id, editorText)
    lyricIndexRef.current = -1
    setLyricIndex(-1)
    setEditorOpen(false)
    notify?.(t('歌词已保存'), 'success')
  }

  // ------------------------------ 下载 ------------------------------
  const handleDownload = async (track) => {
    if (!track?.url) {
      notify?.(t('这首歌没有可播放的音频源'), 'error')
      return
    }
    if (downloading[track.id] != null) return
    setDownloading((prev) => ({ ...prev, [track.id]: 0 }))
    try {
      const result = await downloadTrack(track, {
        onProgress: (percent) => {
          setDownloading((prev) => {
            const previous = prev[track.id]
            if (previous == null || previous === 100) return prev
            if (percent < 100 && percent - previous < 5) return prev
            return { ...prev, [track.id]: percent }
          })
        },
      })
      if (result.method === 'open') {
        notify?.(t('已在新页面打开，可长按保存'), 'info')
      } else {
        notify?.(t('已保存：{name}', { name: result.filename }), 'success')
      }
    } catch {
      notify?.(t('下载失败，请检查网络后重试'), 'error')
    } finally {
      setDownloading((prev) => {
        if (!(track.id in prev)) return prev
        const next = { ...prev }
        delete next[track.id]
        return next
      })
    }
  }

  // ------------------------------ 搜索 ------------------------------
  const searchMusic = async (override) => {
    const keyword = String(override ?? query).trim()
    if (!keyword) {
      notify?.(t('请输入歌曲或歌手名称'), 'info')
      return
    }
    if (override != null) setQuery(keyword)
    setSearchFocused(false)
    setRecentSearches((prev) => pushRecentSearch(prev, keyword))
    setSearching(true)
    try {
      const searchUrl = `https://music.163.com/api/search/get?s=${encodeURIComponent(keyword)}&type=1&limit=30`
      let data
      if (bridge?.httpGet) {
        data = parseJson(bridge.httpGet(searchUrl))
      } else {
        const response = await fetch(searchUrl)
        if (!response.ok) throw new Error('search failed')
        data = await response.json()
      }
      const songs = (data?.result?.songs || []).filter((song) => song?.id && song?.name)
      if (!songs.length) {
        setResults([])
        setTab('search')
        notify?.(t('没有找到歌曲，换个关键词试试'), 'info')
        return
      }
      let detailMap = new Map()
      try {
        const ids = songs.map((song) => song.id)
        const detailUrl = `https://music.163.com/api/song/detail?ids=${encodeURIComponent(JSON.stringify(ids))}`
        const detailData = bridge?.httpGet
          ? parseJson(bridge.httpGet(detailUrl))
          : await (await fetch(detailUrl)).json()
        detailMap = new Map((detailData?.songs || []).map((item) => [item.id, item]))
      } catch {
        // 封面加载失败时仍然返回搜索结果。
      }
      const tracks = songs.map((song) => toTrack(song, detailMap.get(song.id)))
      setResults(tracks)
      setTab('search')
    } catch {
      // 网易云失败时退回 iTunes，保证搜索框始终有结果。
      try {
        const response = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(keyword)}&media=music&limit=24&country=US`)
        const data = await response.json()
        const tracks = (data.results || []).filter((item) => item.previewUrl).map(toItunesTrack)
        setResults(tracks)
        setTab('search')
        if (!tracks.length) notify?.(t('搜索失败，请检查网络后重试'), 'error')
      } catch {
        notify?.(t('搜索失败，请检查网络后重试'), 'error')
      }
    } finally {
      setSearching(false)
    }
  }

  const uploadSongs = (fileList) => {
    const files = Array.from(fileList || [])
    if (!files.length) return
    const additions = files.map((file) => ({
      id: `local-${file.name}-${file.size}-${Math.random().toString(36).slice(2, 7)}`,
      title: file.name.replace(/\.[^.]+$/, ''),
      artist: t('本地音乐'),
      album: t('本机上传'),
      cover: '',
      url: URL.createObjectURL(file),
      remote: false,
      preview: false,
      source: 'local',
      lyrics: '',
      file,
    }))
    setLocalTracks((current) => [...current, ...additions])
    setTab('local')
    notify?.(t('已添加 {n} 首本地歌曲', { n: additions.length }), 'success')
  }

  const removeLocal = (id) => {
    const target = localTracksRef.current.find((track) => track.id === id)
    if (target?.url) {
      if (current?.id === id) {
        const audio = audioRef.current
        if (audio) {
          audio.pause()
          audio.removeAttribute('src')
          try {
            audio.load()
          } catch {
            // ignore
          }
        }
        setPlaying(false)
        setCurrent(null)
        setActiveQueue([])
        durationRef.current = 0
        setDuration(0)
        paintProgress(0, 0)
      }
      URL.revokeObjectURL(target.url)
    }
    setLocalTracks((items) => items.filter((track) => track.id !== id))
    setActiveQueue((items) => items.filter((track) => track.id !== id))
  }

  const clearRecentSearches = () => setRecentSearches([])

  const activeDownloadPercent = current ? downloading[current.id] : undefined
  const hidden = !open

  // MediaSession 的 action 每次渲染都指向最新的闭包。
  handlersRef.current = {
    play: () => {
      if (!playing) togglePlay()
    },
    pause: () => {
      if (playing) togglePlay()
    },
    stop: () => stopPlayback(),
    previoustrack: () => playRelative(-1),
    nexttrack: () => playRelative(1),
    seekbackward: (details) => seekBy(-(Number(details?.seekOffset) || 10)),
    seekforward: (details) => seekBy(Number(details?.seekOffset) || 10),
    seekto: (details) => {
      if (Number.isFinite(details?.seekTime)) seekTo(details.seekTime)
    },
    toggleFavorite: () => toggleFavorite(currentRef.current),
  }

  const tabs = [
    { id: 'search', label: t('搜索结果'), count: results.length },
    { id: 'favorites', label: t('收藏'), count: favorites.length },
    { id: 'recent', label: t('最近播放'), count: recentPlayed.length },
    { id: 'local', label: t('我的音乐'), count: localTracks.length },
  ]

  const emptyText =
    tab === 'favorites'
      ? t('还没有收藏歌曲，点击歌曲右侧的心形收藏')
      : tab === 'recent'
        ? t('还没有播放记录')
        : tab === 'local'
          ? t('还没有本地歌曲，点击右上角上传')
          : t('搜索歌曲，或上传你设备里的音乐')

  return (
    <section className={cn('music-page', hidden && 'is-hidden')} aria-label="音乐播放器" aria-hidden={hidden}>
      <header className="music-header">
        <button type="button" className="icon-button" onClick={onClose} aria-label={t('返回')}>
          <ArrowLeft size={20} strokeWidth={1.6} />
        </button>
        <h1>{t('音乐')}</h1>
        <button type="button" className="music-upload-button" onClick={() => uploadRef.current?.click()}>
          <UploadCloud size={15} />
          {t('本地上传')}
        </button>
      </header>

      <div className="music-scroll">
        <section className={cn('music-now', lyrics.length > 0 && 'has-lyrics')}>
          <div className="music-cover-wrap">
            <div
              className={cn('music-cover', !currentCover(current) && 'is-empty')}
              style={currentCover(current) ? { backgroundImage: `url(${currentCover(current)})` } : undefined}
            >
              {!currentCover(current) && <Music2 size={52} strokeWidth={1.2} />}
            </div>
            <div className="music-cover-glow" />
          </div>
          <div className="music-now-meta">
            <h2>{current?.title || t('选择一首歌')}</h2>
            <p>{current?.artist || t('搜索或上传本地音乐')}</p>
            <div className="music-now-badges">
              {current?.preview && <span className="music-preview-badge">{t('30 秒试听')}</span>}
              {current?.remote && nativePlayer && <span className="music-live-badge">通知栏播放</span>}
              {favorited && <span className="music-preview-badge">{t('已收藏')}</span>}
            </div>
            {current && (
              <div className="music-now-actions">
                <button
                  type="button"
                  className={cn('music-action-pill', favorited && 'is-active')}
                  onClick={() => toggleFavorite(current)}
                  aria-pressed={favorited}
                >
                  <Heart size={13} fill={favorited ? 'currentColor' : 'none'} />
                  {favorited ? t('已收藏') : t('收藏')}
                </button>
                <button
                  type="button"
                  className="music-action-pill"
                  onClick={() => handleDownload(current)}
                  disabled={activeDownloadPercent != null}
                >
                  <Download size={13} />
                  {activeDownloadPercent != null
                    ? t('下载中 {p}%', { p: activeDownloadPercent })
                    : t('下载')}
                </button>
                <button type="button" className="music-action-pill" onClick={() => openLyricsEditor(current)}>
                  <FileText size={13} />
                  {current.lyrics ? t('编辑歌词') : t('添加歌词')}
                </button>
              </div>
            )}
          </div>

          {current && lyrics.length > 0 ? (
            <div className="music-lyrics" ref={lyricViewportRef}>
              <div className="music-lyrics-inner" ref={lyricInnerRef}>
                {lyrics.map((line, index) => (
                  <button
                    type="button"
                    key={`${line.time.toFixed(2)}-${index}`}
                    className={cn('music-lyric-line', index === lyricIndex && 'is-active')}
                    onClick={() => seekTo(line.time)}
                  >
                    {line.text}
                  </button>
                ))}
              </div>
              <div className="music-lyrics-fade is-top" aria-hidden="true" />
              <div className="music-lyrics-fade is-bottom" aria-hidden="true" />
            </div>
          ) : (
            <div className={cn('music-lyrics-empty', !current && 'is-idle')}>
              <p>{current ? t('暂无歌词') : t('选择一首歌后显示歌词')}</p>
              {current && (
                <button type="button" onClick={() => openLyricsEditor(current)}>
                  <FileText size={12} />
                  {current.lyrics ? t('编辑歌词') : t('添加歌词')}
                </button>
              )}
            </div>
          )}

          <div className="music-progress">
            <input
              ref={progressRangeRef}
              type="range"
              min="0"
              max={duration || 0}
              step="0.1"
              defaultValue="0"
              onChange={(event) => seekTo(Number(event.target.value))}
              aria-label={t('播放进度')}
            />
            <div className="music-times">
              <span ref={progressTimeRef}>0:00</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          <div className="music-controls">
            <button type="button" onClick={() => playRelative(-1)} aria-label={t('上一首')}>
              <SkipBack size={20} fill="currentColor" />
            </button>
            <button type="button" className="music-play" onClick={togglePlay} aria-label={playing ? t('暂停') : t('播放')}>
              {playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
            </button>
            <button type="button" onClick={() => playRelative(1)} aria-label={t('下一首')}>
              <SkipForward size={20} fill="currentColor" />
            </button>
            <button
              type="button"
              className={cn('music-mode', playMode !== 'sequence' && 'is-active')}
              onClick={() => changePlayMode(playMode === 'sequence' ? 'single' : playMode === 'single' ? 'shuffle' : 'sequence')}
              aria-label={t(playMode === 'sequence' ? '顺序播放' : playMode === 'single' ? '单曲循环' : '随机播放')}
              title={t(playMode === 'sequence' ? '顺序播放' : playMode === 'single' ? '单曲循环' : '随机播放')}
            >
              {playMode === 'sequence' ? <Repeat size={16} /> : playMode === 'single' ? <Repeat1 size={16} /> : <Shuffle size={16} />}
            </button>
            <div className="music-volume">
              <Volume2 size={14} />
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={volume}
                onChange={(event) => {
                  const value = Number(event.target.value)
                  setVolume(value)
                  if (nativePlayer && current?.remote) bridge.musicVolume(value)
                  else if (audioRef.current) audioRef.current.volume = value
                }}
                aria-label={t('音量')}
              />
            </div>
          </div>
        </section>

        <section className="music-search-block">
          <div className="music-search-row">
            <div className="music-search">
              <Search size={15} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') searchMusic()
                }}
                placeholder={t('搜索歌曲、歌手')}
                aria-label={t('搜索歌曲、歌手')}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  onMouseDown={(event) => event.preventDefault()}
                  aria-label={t('清除搜索')}
                >
                  <X size={12} />
                </button>
              )}
            </div>
            <button type="button" className="music-search-button" onClick={() => searchMusic()} disabled={searching}>
              {searching ? <Loader2 size={15} className="animate-spin" /> : t('搜索')}
            </button>
          </div>

          {showRecentSearches && (
            <div className="music-recent-searches">
              <div className="music-recent-head">
                <span>{t('最近搜索')}</span>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={clearRecentSearches}
                >
                  {t('全部清除')}
                </button>
              </div>
              <div className="music-recent-list">
                {recentSearches.map((keyword) => (
                  <span className="music-recent-chip" key={keyword}>
                    <button
                      type="button"
                      className="music-recent-keyword"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => searchMusic(keyword)}
                    >
                      {keyword}
                    </button>
                    <button
                      type="button"
                      className="music-recent-remove"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => setRecentSearches((prev) => removeRecentSearch(prev, keyword))}
                      aria-label={t('删除')}
                    >
                      <X size={10} />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        <div className="music-tabs" role="tablist">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={cn(tab === item.id && 'is-active')}
              onClick={() => setTab(item.id)}
            >
              {item.label} <span>{item.count}</span>
            </button>
          ))}
        </div>

        <section className="music-list">
          {list.length ? (
            list.map((track) => {
              const percent = downloading[track.id]
              return (
                <div
                  className={cn('music-row', current?.id === track.id && 'is-current')}
                  key={track.id}
                  onClick={() => playTrack(track, list)}
                >
                  <div className="music-row-cover" style={track.cover ? { backgroundImage: `url(${track.cover})` } : undefined}>
                    {!track.cover && <Music2 size={16} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="music-row-title">{track.title}</div>
                    <div className="music-row-artist">{track.artist}{track.album ? ` · ${track.album}` : ''}</div>
                  </div>
                  {track.preview && <span className="music-row-tag">{t('试听')}</span>}
                  <div className="music-row-actions">
                    <button
                      type="button"
                      className={cn('music-row-fav', isFavorited(favorites, track) && 'is-active')}
                      onClick={(event) => {
                        event.stopPropagation()
                        toggleFavorite(track)
                      }}
                      aria-label={isFavorited(favorites, track) ? t('取消收藏') : t('收藏')}
                      aria-pressed={isFavorited(favorites, track)}
                    >
                      <Heart size={13} fill={isFavorited(favorites, track) ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      className="music-row-download"
                      onClick={(event) => {
                        event.stopPropagation()
                        handleDownload(track)
                      }}
                      disabled={percent != null}
                      aria-label={t('下载')}
                    >
                      {percent != null ? (
                        <span className="music-row-progress">{percent}%</span>
                      ) : (
                        <Download size={13} />
                      )}
                    </button>
                    {!track.remote && (
                      <button
                        type="button"
                        className="music-row-remove"
                        onClick={(event) => {
                          event.stopPropagation()
                          removeLocal(track.id)
                        }}
                        aria-label={t('移除歌曲')}
                      >
                        <X size={13} />
                      </button>
                    )}
                    <span className="music-row-play">
                      {current?.id === track.id && playing ? <Pause size={13} /> : <Play size={13} />}
                    </span>
                  </div>
                </div>
              )
            })
          ) : (
            <div className="music-empty">
              <Music2 size={28} strokeWidth={1.2} />
              <p>{emptyText}</p>
            </div>
          )}
        </section>
        <p className="music-note">{t('在线歌曲来自网易云音乐搜索；播放后可退出播放器或应用，在通知栏继续控制。本地歌曲仅在本次会话中有效。')}</p>
      </div>

      <audio
        ref={audioRef}
        onTimeUpdate={(event) => paintProgress(event.currentTarget.currentTime, event.currentTarget.duration)}
        onLoadedMetadata={(event) => {
          const total = event.currentTarget.duration || 0
          durationRef.current = total
          setDuration((prev) => (Math.abs(prev - total) > 0.2 ? total : prev))
          if (progressRangeRef.current) progressRangeRef.current.max = String(total || 0)
          paintProgress(event.currentTarget.currentTime || 0, total)
          publishPosition(event.currentTarget.currentTime || 0, true)
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          if (playMode === 'single') {
            if (audioRef.current) {
              audioRef.current.currentTime = 0
              audioRef.current.play().catch(() => {})
            }
            return
          }
          playRelative(1)
        }}
      />

      <input
        ref={uploadRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus"
        multiple
        className="hidden"
        onChange={(event) => {
          uploadSongs(event.target.files)
          event.target.value = ''
        }}
      />

      {editorOpen && (
        <div className="music-lyrics-editor" role="dialog" aria-modal="true" aria-label={t('编辑歌词')}>
          <div className="music-lyrics-editor-card">
            <header>
              <h3>{t('编辑歌词')}</h3>
              <button type="button" onClick={() => setEditorOpen(false)} aria-label={t('关闭')}>
                <X size={15} />
              </button>
            </header>
            <p>{t('粘贴 LRC 歌词，例如 [00:12.00] 第一句歌词')}</p>
            <textarea
              value={editorText}
              onChange={(event) => setEditorText(event.target.value)}
              placeholder={t('在这里粘贴 LRC 歌词')}
              spellCheck={false}
            />
            <div className="music-lyrics-editor-actions">
              <button type="button" className="is-ghost" onClick={() => setEditorOpen(false)}>
                {t('取消')}
              </button>
              <button type="button" className="is-primary" onClick={saveLyrics}>
                {t('保存歌词')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

function currentCover(track) {
  return track?.cover || ''
}
