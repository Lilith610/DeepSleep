import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Info } from 'lucide-react'
import { ThemeProvider } from './theme/ThemeContext.jsx'
import { I18nProvider, useI18n } from './i18n/I18nContext.jsx'
import Sidebar from './components/Sidebar.jsx'
import ChatArea from './components/ChatArea.jsx'
import SettingsPage from './components/SettingsPage.jsx'
import MusicPage from './components/MusicPage.jsx'
import ImportOverlay from './components/ImportOverlay.jsx'
import Splash from './components/Splash.jsx'
import Mascot from './components/Mascot.jsx'
import NoticeDialog from './components/NoticeDialog.jsx'
import ReleaseNotes from './components/ReleaseNotes.jsx'
import FreeQuotaDialog from './components/FreeQuotaDialog.jsx'
import { CUSTOM_MODEL, NETWORK_ERROR_TEXT, buildApiMessages, DEFAULT_MODEL, getModel, isNetworkFailure, MODELS, streamChat, streamChatWithTools, uploadDeepSeekFile } from './lib/api.js'
import { FREE_MODEL, consumeFreeQuota, freeChat, freeSupported, getFreePool, getFreeQuota } from './lib/freeapi.js'
import { importArchiveFile, summarizeImport } from './lib/archive.js'
import { clearStoredSessions, loadApiConfig, loadSessions, saveApiConfig, saveSessions } from './lib/storage.js'
import { canRunTools, getDeviceSnapshot, openExternalNative } from './lib/native.js'
import { runAgentLoop } from './lib/agent.js'
import { parseWorkContent } from './lib/work.js'
import { listWorkspaceFolders, saveWorkFiles } from './lib/workspace.js'
import { initGlass } from './lib/glass.js'

/** 等页面回到前台再继续：切后台时 WebView 的连接会被系统掐掉，硬重试没用。 */
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return }
  const timer = window.setTimeout(() => {
    signal?.removeEventListener?.('abort', onAbort)
    resolve()
  }, ms)
  const onAbort = () => {
    window.clearTimeout(timer)
    reject(new DOMException('Aborted', 'AbortError'))
  }
  signal?.addEventListener?.('abort', onAbort, { once: true })
})

const waitUntilVisible = async (signal) => {
  while (document.hidden) await sleep(600, signal)
}

const NETWORK_RETRY_HINT = '网络抖了一下，正在自动重连…'

/** 重新生成前把当前内容归档成版本；已经有多版就原样接上。 */
function archiveVersions(message) {
  if (!message) return []
  if (Array.isArray(message.versions) && message.versions.length) return message.versions
  if (!message.content && !message.thinking) return []
  return [{
    content: message.content || '',
    thinking: message.thinking || '',
    createdAt: message.createdAt,
    sources: message.sources || [],
    deepThink: message.deepThink,
    model: message.model,
  }]
}

import { uid } from './lib/utils.js'

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function ToastStack({ toasts }) {
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div className={`toast ${toast.type === 'error' ? 'is-error' : ''}`} key={toast.id}>
          {toast.type === 'success' && <CheckCircle2 size={13} className="toast-success" />}
          {toast.type === 'error' && <AlertCircle size={13} className="toast-error" />}
          {toast.type === 'info' && <Info size={13} className="text-[var(--selected-text)]" />}
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  )
}

function freshSession() {
  const now = Date.now()
  return {
    id: uid('session'),
    title: '新对话',
    pinned: false,
    demo: false,
    imported: false,
    mode: 'chat',
    createdAt: now,
    updatedAt: now,
    messages: [],
  }
}

function AppShell() {
  const { t } = useI18n()
  const [sessions, setSessions] = useState([])
  const [activeId, setActiveId] = useState('')
  const [hydrated, setHydrated] = useState(false)
  const [switching, setSwitching] = useState(false)
  const switchingTimer = useRef(0)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [musicOpen, setMusicOpen] = useState(false)
  const [apiConfig, setApiConfig] = useState(loadApiConfig)
  const [selectedModel, setSelectedModel] = useState(() => {
    try {
      const saved = localStorage.getItem('dsc.model')
      if (saved === FREE_MODEL && freeSupported()) return FREE_MODEL
      if (saved === CUSTOM_MODEL && apiConfig.customModel) return CUSTOM_MODEL
      return MODELS.some((model) => model.id === saved) ? saved : DEFAULT_MODEL
    } catch { return DEFAULT_MODEL }
  })
  const [freeQuota, setFreeQuota] = useState(() => getFreeQuota())
  const [freePool, setFreePool] = useState(() => getFreePool())
  const [quotaBlocked, setQuotaBlocked] = useState(false)
  const [importState, setImportState] = useState(null)
  const [toasts, setToasts] = useState([])
  const [booting, setBooting] = useState(true)
  const [focusTarget, setFocusTarget] = useState(null)
  const [isStreaming, setIsStreaming] = useState(false)
  const [streamingSessionId, setStreamingSessionId] = useState(null)
  const [agentMode, setAgentMode] = useState(() => {
    try { return localStorage.getItem('dsc.agentMode') === 'work' ? 'work' : 'chat' } catch { return 'chat' }
  })
  // QQ 机器人的群聊/单聊会同步成 DeepSleep 对话，但默认不出现在主列表。
  const [showHiddenSessions, setShowHiddenSessions] = useState(() => {
    try { return localStorage.getItem('dsc.showHiddenSessions') === '1' } catch { return false }
  })
  const [workspacePicker, setWorkspacePicker] = useState(null)

  const importInputRef = useRef(null)
  const streamRef = useRef(null)
  const toastTimers = useRef(new Map())
  const importingRef = useRef(false)
  const storageWarned = useRef(false)

  const notify = useCallback((message, type = 'info', duration = 3200) => {
    const id = uid('toast')
    setToasts([{ id, message, type }])
    const timer = window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id))
      toastTimers.current.delete(id)
    }, duration)
    toastTimers.current.set(id, timer)
  }, [])

  useEffect(() => {
    initGlass()
  }, [])

  // 聊天里的 http 链接一律用系统浏览器打开，别把 WebView 导航走（那样 App 就"跳走了"）。
  useEffect(() => {
    const onClick = (event) => {
      const anchor = event.target?.closest?.('a[href]')
      if (!anchor) return
      const href = anchor.getAttribute('href') || ''
      if (!/^(https?:|mailto:|tel:)/i.test(href)) return
      event.preventDefault()
      const opened = openExternalNative(href)
      if (!opened && /^https?:/i.test(href)) window.open(href, '_blank')
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])

  useEffect(() => {
    return () => {
      toastTimers.current.forEach((timer) => window.clearTimeout(timer))
      streamRef.current?.controller?.abort()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    loadSessions().then((stored) => {
      if (cancelled) return
      if (Array.isArray(stored)) {
        const cleaned = stored.filter((session) => !session.demo)
        setSessions(cleaned)
        let savedActive = ''
        try { savedActive = localStorage.getItem('dsc.activeId') || '' } catch { /* ignore */ }
        setActiveId(cleaned.some((session) => session.id === savedActive) ? savedActive : (cleaned[0]?.id || ''))
      } else {
        setSessions([])
        setActiveId('')
      }
      setHydrated(true)
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!hydrated) return
    try {
      if (activeId) localStorage.setItem('dsc.activeId', activeId)
      else localStorage.removeItem('dsc.activeId')
    } catch { /* ignore */ }
  }, [activeId, hydrated])

  useEffect(() => {
    if (!hydrated) return
    const timer = window.setTimeout(async () => {
      const ok = await saveSessions(sessions)
      if (!ok && !storageWarned.current) {
        storageWarned.current = true
        notify('本地存储空间不足，最新的对话可能无法持久化。', 'error', 5000)
      }
    }, 500)
    return () => window.clearTimeout(timer)
  }, [sessions, hydrated, notify])

  useEffect(() => {
    if (!hydrated) return
    if (sessions.length && !sessions.some((session) => session.id === activeId)) {
      setActiveId(sessions[0].id)
    }
    if (!sessions.length && activeId) {
      setActiveId('')
    }
  }, [sessions, activeId, hydrated])

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeId) || null,
    [sessions, activeId],
  )

  const visibleSessions = useMemo(
    () => (showHiddenSessions ? sessions : sessions.filter((session) => !session.hidden)),
    [sessions, showHiddenSessions],
  )

  // 机器人对话永远是聊天；工作模式会话一旦绑定工作区就锁定。
  const modeOf = useCallback((session) => {
    if (!session) return 'chat'
    if (session.qqConversation || session.hidden) return 'chat'
    if (session.mode === 'work' || session.workspace) return 'work'
    return 'chat'
  }, [])
  const activeMode = activeSession ? modeOf(activeSession) : agentMode

  // 把原生 QQ 服务里的会话同步成“隐藏对话”；设置里开启后才出现在侧边栏。
  // 同步只合并原生历史，不能用它覆盖面板里仍在发送/发送失败的本地消息。
  const syncQqSessions = useCallback(() => {
    const parse = (value) => { try { return JSON.parse(value) } catch { return null } }
    const bridge = () => (typeof window !== 'undefined' ? window.DeepSleepQqOfficial : null)
    const api = bridge()
    if (!api?.listConversations || !api?.getHistory) return
    let chats = []
    try { chats = parse(api.listConversations()) || [] } catch { return }
    if (!Array.isArray(chats) || !chats.length) return

    const nativeSessions = []
    chats.slice(0, 12).forEach((chat) => {
      const key = chat.conversation || ''
      if (!key) return
      let rows = []
      try { rows = parse(api.getHistory(key, 80)) || [] } catch { rows = [] }
      if (!Array.isArray(rows)) rows = []
      const messages = rows.map((row, index) => {
        const meta = String(row.meta || '')
        const msgid = /(?:^|;)msgid:([^;]+)/.exec(meta)?.[1]?.trim() || ''
        return {
          id: `qq-${key}-${row.id ?? index}`,
          role: row.role === 'assistant' ? 'assistant' : 'user',
          content: row.content || '',
          createdAt: row.ts || chat.lastAt || Date.now(),
          mode: 'chat',
          qqNative: true,
          ...(msgid ? { qqMessageId: msgid } : {}),
        }
      })
      nativeSessions.push({
        id: `qq-hidden-${key}`,
        title: `QQ · ${chat.title || chat.target || key}`,
        hidden: true,
        mode: 'chat',
        qqConversation: key,
        qqKind: chat.kind || '',
        qqTarget: chat.target || '',
        createdAt: rows[0]?.ts || chat.lastAt || Date.now(),
        updatedAt: chat.lastAt || rows[rows.length - 1]?.ts || Date.now(),
        messages,
      })
    })
    if (!nativeSessions.length) return

    setSessions((current) => {
      const existing = new Map(
        current
          .filter((session) => session.qqConversation)
          .map((session) => [session.qqConversation, session]),
      )
      const merged = nativeSessions.map((native) => {
        const old = existing.get(native.qqConversation)
        if (!old) return native
        const nativeIds = new Set(native.messages.map((message) => message.qqMessageId).filter(Boolean))
        const nativePrefix = `qq-${native.qqConversation}-`
        const localMessages = (old.messages || []).filter((message) => {
          // 原生镜像消息由本次拉取负责；其余才是主聊天里本地新增的对话，必须保留。
          if (message.qqNative || String(message.id || '').startsWith(nativePrefix)) return false
          if (message.qqMessageId && nativeIds.has(message.qqMessageId)) return false
          // 自己发的消息已经出现在原生历史里时，保守按“同内容且 2 分钟内”去重。
          return !native.messages.some((row) => (
            row.role === message.role &&
            row.content === message.content &&
            Math.abs((row.createdAt || 0) - (message.createdAt || 0)) < 120000
          ))
        })
        return {
          ...native,
          messages: [...native.messages, ...localMessages]
            .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
        }
      })
      const next = current.filter((session) => !session.qqConversation)
      return [...merged, ...next]
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    })
  }, [])

  useEffect(() => {
    syncQqSessions()
    const timer = window.setInterval(syncQqSessions, 8000)
    return () => {
      window.clearInterval(timer)
    }
  }, [syncQqSessions])

  // 一次性清理此前由镜像误回答写进 QQ 记忆的“重写机器人”污染项。
  // 只处理包含这个明确短语的记录，并且只跑一次，避免误删以后正常新增的内容。
  useEffect(() => {
    const api = typeof window !== 'undefined' ? window.DeepSleepQqOfficial : null
    if (!api?.listMemories || !api?.deleteMemory) return
    const markerKey = 'dsc.qqMemoryCleanup.rewriteBot.v1'
    try { if (localStorage.getItem(markerKey) === '1') return } catch { return }
    let rows = []
    try { rows = JSON.parse(api.listMemories('', '重写机器人')) || [] } catch { return }
    if (!Array.isArray(rows)) return
    let removed = 0
    rows.forEach((row) => {
      if (!String(row?.content || '').includes('重写机器人')) return
      try {
        const deleted = JSON.parse(api.deleteMemory(row.id) || '{}')
        if (deleted?.ok) removed += 1
      } catch { /* 单条失败不影响其它 */ }
    })
    try { localStorage.setItem(markerKey, '1') } catch { /* ignore */ }
    if (removed) notify(t('已清理不再采信的“重写机器人”记忆'), 'info', 3600)
  }, [notify, t])

  // 隐藏对话关闭后，别让当前会话停在一个看不见的会话上。
  useEffect(() => {
    if (showHiddenSessions || !activeSession?.hidden) return
    const next = sessions.find((session) => !session.hidden)
    setActiveId(next?.id || '')
  }, [showHiddenSessions, activeSession, sessions])

  useEffect(() => {
    document.title = activeSession?.title && activeSession.title !== '新对话'
      ? `${activeSession.title} · DeepSleep`
      : 'DeepSleep'
  }, [activeSession?.title])

  const updateAssistant = useCallback((sessionId, messageId, patch) => {
    setSessions((current) => current.map((session) => {
      if (session.id !== sessionId) return session
      return {
        ...session,
        updatedAt: Date.now(),
        messages: session.messages.map((message) => (
          message.id === messageId ? { ...message, ...patch } : message
        )),
      }
    }))
  }, [])

  const startStream = useCallback(async (baseSession, {
    userText = '',
    deepThink = false,
    smartSearch = false,
    webSearch = false,
    regenerate = false,
    regen = null,
    mode = agentMode,
    files = [],
    model = selectedModel,
  }) => {
    if (!apiConfig.apiKey && model !== FREE_MODEL && !(model === CUSTOM_MODEL && apiConfig.customModel)) {
      setSettingsOpen(true)
      notify(t('请先在设置中填写 API Key，或配置自定义 / 本地模型'), 'error', 4200)
      return false
    }
    if (streamRef.current) {
      // 同一个对话里还在生成：提示先停止；换到别的对话则直接中断上一个，允许继续提问。
      if (streamRef.current.sessionId === baseSession.id) {
        notify(t('当前已有回答正在生成，请先停止它'), 'info')
        return false
      }
      streamRef.current.controller?.abort()
      try { window.DeepSleepAndroid?.cancelToolCall?.() } catch { /* 浏览器环境忽略 */ }
      streamRef.current = null
      setIsStreaming(false)
      setStreamingSessionId(null)
      await delay(60)
    }

    let uploadedAttachments = []
    const queues = files || []
    if (queues.length) {
      const remoteFiles = queues.filter((item) => !item.textContent)
      if (remoteFiles.length) notify(t('正在上传并解析 {n} 个文件…', { n: remoteFiles.length }), 'info', 8000)
      try {
        for (const item of queues) {
          if (item.textContent) {
            uploadedAttachments.push({
              name: item.name,
              size: item.size,
              mime: item.type,
              kind: 'text',
              textContent: item.textContent,
            })
            continue
          }
          const uploaded = await uploadDeepSeekFile({
            file: item.file || item,
            apiKey: apiConfig.apiKey,
            baseUrl: apiConfig.baseUrl,
          })
          uploadedAttachments.push(uploaded)
        }
        if (remoteFiles.length) notify(t('文件已解析，开始生成回答'), 'success', 2200)
      } catch (error) {
        notify(error.message || '文件上传失败', 'error', 5000)
        return false
      }
    }

    const effectiveModel = queues.some((item) => !item.textContent)
      ? 'deepseek-flash'
      : (model === CUSTOM_MODEL ? (apiConfig.customModel || model) : model)
    if (queues.some((item) => !item.textContent) && model !== 'deepseek-flash') {
      setSelectedModel('deepseek-flash')
      try { localStorage.setItem('dsc.model', 'deepseek-flash') } catch { /* ignore */ }
      notify(t('文件解析使用 DeepSeek Flash'), 'info')
    }

    const now = Date.now()
    let working = { ...baseSession, mode, messages: [...(baseSession.messages || [])] }
    if (userText || uploadedAttachments.length) {
      working.messages.push({
        id: uid('msg'),
        role: 'user',
        content: userText || '',
        attachments: uploadedAttachments,
        createdAt: now,
        status: 'done',
        smartSearch: Boolean(smartSearch),
        webSearch: Boolean(webSearch),
        deepThink: Boolean(deepThink),
        mode,
      })
    }
    const assistantMessage = {
      id: regen?.targetId || uid('msg'),
      role: 'assistant',
      content: '',
      thinking: '',
      createdAt: now,
      status: 'streaming',
      generated: true,
      mode,
      model: effectiveModel,
      deepThink,
      webSearch: Boolean(webSearch),
    }
    const fallbackTitle = uploadedAttachments[0]?.name || '文件分析'
    const title = (!working.title || working.title === '新对话')
      ? (userText || fallbackTitle).replace(/\s+/g, ' ').slice(0, 28)
      : working.title
    working = {
      ...working,
      title,
      updatedAt: now,
      messages: [...working.messages, assistantMessage],
    }

    setSessions((current) => {
      const exists = current.some((session) => session.id === working.id)
      if (exists) return current.map((session) => (session.id === working.id ? working : session))
      return [working, ...current]
    })
    setActiveId(working.id)

    const deviceSnapshot = mode === 'work' ? getDeviceSnapshot() : null
    const messages = buildApiMessages(working, { smartSearch, webSearch, mode, deviceSnapshot })

    const islandWork = (active, text) => {
      try { window.DeepSleepAndroid?.setIslandWork?.(Boolean(active), text || '') } catch { /* ignore */ }
    }

    const controller = new AbortController()
    streamRef.current = { controller, sessionId: working.id, messageId: assistantMessage.id }
    setIsStreaming(true)
    setStreamingSessionId(working.id)
    if (mode === 'work') islandWork(true, '正在规划任务…')

    let content = ''
    let thinking = ''
    let searchSources = []
    let timer = 0
    let finalized = false

    // 重新生成 / 修改：旧内容归档成版本，新回答永远是最后一版。
    const withVersions = (patch) => {
      if (!regen) return patch
      const versions = [...(regen.versions || []), {
        content: patch.content ?? content,
        thinking: patch.thinking ?? thinking,
        createdAt: Date.now(),
        sources: patch.sources || [],
        deepThink,
        model: effectiveModel,
      }]
      return { ...patch, versions, versionIndex: versions.length - 1 }
    }

    // 重新生成失败/中断时，把原来的那一版放回去，别让旧回答凭空消失。
    const withRestore = (patch) => {
      if (!regen) return patch
      const archived = regen.versions || []
      const last = archived[archived.length - 1]
      return {
        ...patch,
        content: last ? last.content : content,
        thinking: last ? last.thinking : thinking,
        versions: archived,
        versionIndex: Math.max(0, archived.length - 1),
        sources: last?.sources || [],
      }
    }

    const pushSearchState = (query) => {
      updateAssistant(working.id, assistantMessage.id, {
        content,
        thinking,
        webSearch: true,
        searchQuery: query || '',
      })
    }

    const flush = () => {
      timer = 0
      updateAssistant(working.id, assistantMessage.id, { content, thinking })
    }
    const schedule = () => {
      if (!timer) timer = window.setTimeout(flush, 70)
    }
    const finalize = (patch) => {
      if (finalized) return
      finalized = true
      if (timer) window.clearTimeout(timer)
      updateAssistant(working.id, assistantMessage.id, { content, thinking, ...patch })
      // 工作模式的产物自动落到应用私目录，设置页里可查看/删除。
      if (mode === 'work' && content) {
        try {
          const parsed = parseWorkContent(content)
          if (parsed.files.length) saveWorkFiles(parsed.files, baseSession.workspace || '')
        } catch { /* 私目录不可用时静默降级 */ }
      }
      setIsStreaming(false)
      setStreamingSessionId(null)
      streamRef.current = null
      if (mode === 'work') islandWork(false, '')
    }

    const run = async () => {
      // ---- 免费体验：请求走原生接口池，一轮提问只扣一次额度 ----
      if (model === FREE_MODEL) {
        if (!freeSupported()) {
          finalize({ status: 'error', streamError: t('免费体验只在 App 里可用'), model: FREE_MODEL })
          return false
        }
        const quota = consumeFreeQuota()
        setFreeQuota(quota)
        if (!quota?.ok) {
          setQuotaBlocked(true)
          finalize({ status: 'error', streamError: t('今日免费额度已用完'), model: FREE_MODEL })
          notify(t('今日免费额度已用完'), 'info', 3600)
          return true
        }
        updateAssistant(working.id, assistantMessage.id, { content: '', thinking: '', status: 'streaming', model: FREE_MODEL })
        // 公共节点上下文都小，别把 24 万字符全甩过去。
        const system = (messages.find((item) => item.role === 'system')?.content) || ''
        const history = messages
          .filter((item) => item.role !== 'system')
          .slice(-12)
          .map((item) => {
            const text = typeof item.content === 'string'
              ? item.content
              : item.content.map((part) => part.text || '').join('\n')
            return { role: item.role, content: text.length > 6000 ? `${text.slice(0, 6000)}…` : text }
          })
        const result = await freeChat({ messages: history, system })
        if (result?.quota) setFreeQuota(result.quota)
        setFreePool(getFreePool())
        if (!result?.ok) {
          const quotaOut = result?.code === 'QUOTA_EXHAUSTED'
          if (quotaOut) setQuotaBlocked(true)
          const messageText = quotaOut
            ? t('今日免费额度已用完')
            : (result?.error || t('免费节点暂时都不可用，稍后再试'))
          finalize(withRestore({ status: 'error', streamError: messageText, model: FREE_MODEL }))
          notify(messageText, 'error', 4200)
          return true
        }
        content = result.content || ''
        thinking = result.reasoning || ''
        finalize(withVersions({
          status: 'done',
          content,
          thinking,
          model: FREE_MODEL,
          streamError: '',
          sources: [],
          freeHost: result.host || '',
        }))
        return true
      }

      // 工作模式（原生可用时带 shell），或用户开了「智能搜索」时走 Agent 闭环，
      // 这样联网检索才能真正发生，而不是让模型干说"我无法联网"。
      if ((mode === 'work' && canRunTools()) || smartSearch) {
        const toolSteps = []
        // 同一轮可能并行跑好几条命令，这里统计在飞的那些，活动条才不会只闪最后一条。
        const inFlight = new Map()
        let round = 0
        const pushAgentState = (patch) => {
          updateAssistant(working.id, assistantMessage.id, {
            content,
            thinking,
            toolSteps: [...toolSteps],
            ...patch,
          })
          if (mode === 'work') {
            const action = patch.agentAction || ''
            const phase = patch.agentPhase || ''
            const label = phase === 'run'
              ? `正在执行：${action || '任务'}`
              : (round ? `第 ${round} 轮 · 正在思考下一步…` : '正在思考…')
            islandWork(true, label)
          }
        }
        try {
          const agentResult = await runAgentLoop({
            messages,
            signal: controller.signal,
            maxSteps: 10,
            onRound: ({ round: n }) => {
              if (round && thinking) thinking += '\n\n'
              round = n
              pushAgentState({ agentRound: n, agentPhase: 'thinking', agentAction: '' })
            },
            onReasoning: (delta) => {
              thinking += delta
              schedule()
            },
            onContent: (delta) => {
              content += delta
              schedule()
            },
            onToolStart: (tool) => {
              inFlight.set(tool.id, tool.command || tool.name)
              const running = [...inFlight.values()]
              pushAgentState({
                agentPhase: 'run',
                agentAction: running.length > 1
                  ? `${running.length} 条并行：${running[0]}`
                  : running[0] || '',
              })
            },
            onStep: (step) => {
              inFlight.delete(step.id)
              toolSteps.push(step)
              const running = [...inFlight.values()]
              pushAgentState({
                agentPhase: running.length ? 'run' : 'thinking',
                agentAction: running.length
                  ? `${running.length} 条并行：${running[0]}`
                  : '',
              })
            },
            requestChat: async (chatMessages, options) => {
              const contentBefore = content
              for (let attempt = 0; ; attempt += 1) {
                try {
                  return await streamChatWithTools({
                    apiKey: apiConfig.apiKey,
                    baseUrl: apiConfig.baseUrl,
                    model: effectiveModel,
                    deepThink,
                    messages: chatMessages,
                    tools: options?.tools,
                    signal: controller.signal,
                    onReasoning: options.onReasoning,
                    onDelta: options.onDelta,
                  })
                } catch (error) {
                  if (error?.name === 'AbortError' || !isNetworkFailure(error)) throw error
                  // 已经吐出内容再重试会重复，宁可停在半路。
                  if (content !== contentBefore || attempt >= 2) throw error
                  pushAgentState({ agentPhase: 'thinking', agentAction: '网络抖了一下，正在重连…' })
                  notify(t(NETWORK_RETRY_HINT), 'info', 2200)
                  await waitUntilVisible(controller.signal)
                  await sleep(600 * (attempt + 1), controller.signal)
                }
              }
            },
          })
          content = agentResult.content
          if (agentResult.reasoning) thinking = agentResult.reasoning
          finalize(withVersions({
            status: 'done',
            content,
            toolSteps: agentResult.steps,
            usage: agentResult.usage,
            agentRounds: agentResult.rounds,
            agentPhase: '',
            agentAction: '',
            streamError: '',
          }))
          if (agentResult.limitReached) {
            notify(t('已达到 10 轮工具调用上限，先停下来避免继续消耗；需要接着查可以再发一条消息。'), 'info', 4000)
          }
        } catch (error) {
          if (error?.name === 'AbortError') {
            finalize(withRestore({ status: 'stopped', toolSteps, agentPhase: '', agentAction: '' }))
            notify(t('已停止生成'), 'info')
            return
          }
          const message = isNetworkFailure(error) ? NETWORK_ERROR_TEXT : (error?.message || 'Agent 执行失败')
          finalize(withRestore({ status: 'error', streamError: message, toolSteps, agentPhase: '', agentAction: '' }))
          notify(message, 'error', 4800)
          if (/API Key|401/.test(message)) setSettingsOpen(true)
        }
        return
      }

      try {
        let result = null
        for (let attempt = 0; !result; attempt += 1) {
          try {
            result = await streamChat({
              apiKey: apiConfig.apiKey,
              baseUrl: apiConfig.baseUrl,
              model: effectiveModel,
              deepThink,
              webSearch,
              messages,
              signal: controller.signal,
              onDelta: (delta, full) => { content = full; schedule() },
              onReasoning: (delta, full) => { thinking = full; schedule() },
              onSearch: (info) => {
                if (info?.phase === 'start') {
                  pushSearchState(info.queries?.[0] || info.url || '')
                }
              },
            })
          } catch (error) {
            if (error?.name === 'AbortError' || !isNetworkFailure(error)) throw error
            // 已经收到内容就保留下来，别把半截回复也清掉。
            if (content.trim() || thinking.trim() || attempt >= 2) throw error
            notify(t(NETWORK_RETRY_HINT), 'info', 2200)
            await waitUntilVisible(controller.signal)
            await sleep(600 * (attempt + 1), controller.signal)
          }
        }
        if (result.content) content = result.content
        if (result.reasoning) thinking = result.reasoning
        // 长网页/长文：输出达到 max_tokens 时自动续写，避免“只给半截网页”。
        let finishReason = result.finishReason
        let continued = 0
        while (finishReason === 'length' && continued < 3) {
          const base = content
          const baseThinking = thinking
          const continueMessages = [
            ...messages,
            { role: 'assistant', content: base },
            {
              role: 'user',
              content: '继续。请从最后一个字符接着输出，不要重复已经写过的内容，不要重新开始，不要解释；如果正在代码块内，保持当前代码块状态并继续补完。',
            },
          ]
          let more = null
          let extra = ''
          for (let attempt = 0; !more; attempt += 1) {
            try {
              more = await streamChat({
                apiKey: apiConfig.apiKey,
                baseUrl: apiConfig.baseUrl,
                model: effectiveModel,
                deepThink,
                webSearch,
                messages: continueMessages,
                signal: controller.signal,
                onDelta: (delta, full) => { extra = full; content = base + full; schedule() },
                onReasoning: (delta, full) => { thinking = baseThinking + (baseThinking ? '\n\n' : '') + full; schedule() },
              })
            } catch (error) {
              if (error?.name === 'AbortError' || !isNetworkFailure(error)) throw error
              if (extra.trim() || attempt >= 2) throw error
              notify(t(NETWORK_RETRY_HINT), 'info', 2200)
              await waitUntilVisible(controller.signal)
              await sleep(600 * (attempt + 1), controller.signal)
            }
          }
          const next = more.content || extra
          if (!next) break
          content = base + next
          if (more.reasoning) thinking = baseThinking + (baseThinking ? '\n\n' : '') + more.reasoning
          finishReason = more.finishReason
          continued += 1
          schedule()
        }
        if (continued) notify(t('内容较长，已自动续写 {n} 段', { n: continued }), 'info', 2600)
        if (Array.isArray(result.sources) && result.sources.length) searchSources = result.sources
        if (!content.trim() && !thinking.trim()) {
          finalize({ status: 'error', streamError: '模型没有返回内容，请重试。' })
          notify(t('模型没有返回内容，请重试'), 'error')
          return
        }
        finalize(withVersions({
          status: 'done',
          streamError: '',
          usage: result.usage || null,
          sources: searchSources,
          webSearch: Boolean(webSearch),
          agentPhase: '',
          agentAction: '',
        }))
        // 工作模式的产物自动落进应用私目录，设置页里可以查看 / 删除。
        if (mode === 'work' && content) {
          try {
            const parsed = parseWorkContent(content)
            if (parsed.files?.length) {
              const saved = saveWorkFiles(parsed.files, baseSession.workspace || '')
              const okCount = saved.filter((item) => item.ok).length
              if (okCount) notify(t('已保存 {n} 个工作文件到应用私目录', { n: okCount }), 'success', 2600)
            }
          } catch { /* 私目录不可用时静默降级 */ }
        }
        if (!regenerate) {
          setSessions((current) => [...current].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)))
        }
      } catch (error) {
        if (error?.name === 'AbortError') {
          finalize(withRestore({ status: 'stopped' }))
          notify(t('已停止生成'), 'info')
          return
        }
        const message = isNetworkFailure(error) ? NETWORK_ERROR_TEXT : (error?.message || '生成失败，请稍后重试。')
        finalize(withRestore({ status: 'error', streamError: message }))
        notify(message, 'error', 4800)
        if (/API Key|401/.test(message)) setSettingsOpen(true)
      }
    }

    run()
    return true
  }, [apiConfig, notify, updateAssistant, agentMode, selectedModel])

  const handleModeChange = useCallback((next) => {
    const value = next === 'work' ? 'work' : 'chat'
    const current = sessions.find((session) => session.id === activeId)
    if (!current) return
    if (current.qqConversation || current.hidden) {
      notify(t('机器人对话固定为聊天模式，不能切换到工作模式'), 'info')
      return
    }
    if (value === 'work') {
      if (current.workspace) {
        notify(t('这个对话已经绑定工作区，不能再切换工作区'), 'info')
        return
      }
      // 切工作模式前必须先选/新建一个小工作区，和 DSH 一样。
      setWorkspacePicker({ folders: listWorkspaceFolders(), value: '' })
      return
    }
    if (modeOf(current) === 'work' || current.workspace) {
      notify(t('工作模式对话不能切回聊天模式，请新建一个对话'), 'info')
      return
    }
    setSessions((list) => list.map((session) => session.id === current.id ? { ...session, mode: 'chat' } : session))
    setAgentMode('chat')
    try { localStorage.setItem('dsc.agentMode', 'chat') } catch { /* ignore */ }
    notify(t('已切换到聊天模式'), 'info')
  }, [notify, sessions, activeId, modeOf, t])

  const chooseWorkspace = useCallback((folder) => {
    const name = String(folder || '').trim().replace(/[\\/:*?"<>|]/g, '_')
    if (!name) return
    const current = sessions.find((session) => session.id === activeId)
    if (!current) return
    if (current.qqConversation || current.hidden) {
      setWorkspacePicker(null)
      notify(t('机器人对话固定为聊天模式，不能切换到工作模式'), 'info')
      return
    }
    if (current.workspace) {
      setWorkspacePicker(null)
      notify(t('这个对话已经绑定工作区，不能再切换工作区'), 'info')
      return
    }
    // 空目录不会自动出现，先写一个占位文件把工作区建出来。
    try { window.DeepSleepAndroid?.writeAppFile?.(`${name}/.keep`, '') } catch { /* ignore */ }
    setSessions((list) => list.map((session) => session.id === activeId ? { ...session, mode: 'work', workspace: name } : session))
    setAgentMode('work')
    try { localStorage.setItem('dsc.agentMode', 'work') } catch { /* ignore */ }
    setWorkspacePicker(null)
    notify(t('已切换到工作模式'), 'info')
  }, [sessions, activeId, notify, t])

  const toggleHiddenSessions = useCallback((value) => {
    setShowHiddenSessions(Boolean(value))
    try { localStorage.setItem('dsc.showHiddenSessions', value ? '1' : '0') } catch { /* ignore */ }
  }, [])

  const openQqBot = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && typeof window.DeepSleepAndroid?.openQqBot === 'function') {
        window.DeepSleepAndroid.openQqBot()
        return
      }
    } catch { /* ignore */ }
    notify(t('QQ 机器人在 Android 安装版里运行'), 'info', 3600)
  }, [notify, t])

  const openMusicPlayer = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && typeof window.DeepSleepAndroid?.openMusicPlayer === 'function') {
        window.DeepSleepAndroid.openMusicPlayer()
        return
      }
    } catch { /* 回落网页播放器 */ }
    setMusicOpen(true)
  }, [])

  const handleModelChange = useCallback((next) => {
    if (next === FREE_MODEL) {
      if (!freeSupported()) {
        notify(t('免费体验只在 App 里可用'), 'info')
        return
      }
      setSelectedModel(FREE_MODEL)
      try { localStorage.setItem('dsc.model', FREE_MODEL) } catch { /* ignore */ }
      setFreeQuota(getFreeQuota())
      setFreePool(getFreePool())
      notify(t('已切换到免费体验'), 'info')
      return
    }
    if (next === CUSTOM_MODEL) {
      if (!apiConfig.customModel) {
        notify(t('先在设置里填写自定义模型 ID'), 'info')
        setSettingsOpen(true)
        return
      }
      setSelectedModel(CUSTOM_MODEL)
      try { localStorage.setItem('dsc.model', CUSTOM_MODEL) } catch { /* ignore */ }
      notify(`已切换到 ${apiConfig.customModel}`, 'info')
      return
    }
    if (!MODELS.some((model) => model.id === next)) return
    setSelectedModel(next)
    try { localStorage.setItem('dsc.model', next) } catch { /* ignore */ }
    notify(`已切换到 ${getModel(next).name}`, 'info')
  }, [apiConfig.customModel, notify, t])

  const handleSend = useCallback(async (text, options) => {
    const base = sessions.find((session) => session.id === activeId) || freshSession()
    return startStream(base, {
      userText: text,
      deepThink: options?.deepThink,
      smartSearch: options?.smartSearch,
      webSearch: options?.webSearch,
      mode: activeMode,
      files: options?.attachments || [],
      model: selectedModel,
    })
  }, [sessions, activeId, startStream, activeMode, selectedModel])

  // 原生液态玻璃输入栏发来的文字
  useEffect(() => {
    const handler = (event) => {
      const text = typeof event.detail === 'string' ? event.detail : ''
      if (text.trim()) handleSend(text, {})
    }
    window.addEventListener('ds-native-message', handler)
    return () => window.removeEventListener('ds-native-message', handler)
  }, [handleSend])

  const handleStop = useCallback(() => {
    const active = streamRef.current
    if (!active) return
    active.controller?.abort()
    // 杀掉原生还在跑的 shell，避免"点了停止命令还在跑"
    try { window.DeepSleepAndroid?.cancelToolCall?.() } catch { /* 浏览器环境忽略 */ }
    // 立刻复位按钮状态，别让人以为没点上
    setIsStreaming(false)
    setStreamingSessionId(null)
  }, [])

  const handleRegenerate = useCallback(async (sessionId) => {
    if (streamRef.current) {
      notify(t('请先停止当前生成'), 'info')
      return
    }
    const base = sessions.find((session) => session.id === sessionId)
    if (!base?.messages?.length) return
    const last = base.messages[base.messages.length - 1]
    if (last.role !== 'assistant') return
    const withoutLast = { ...base, messages: base.messages.slice(0, -1) }
    setSessions((current) => current.map((session) => (
      session.id === sessionId ? withoutLast : session
    )))
    await startStream(withoutLast, {
      deepThink: Boolean(last.deepThink),
      webSearch: Boolean(last.webSearch),
      regenerate: true,
      regen: { targetId: last.id, versions: archiveVersions(last) },
      mode: last.mode || agentMode,
      model: last.model || selectedModel,
    })
  }, [sessions, startStream, notify, agentMode, selectedModel])

  // ---- 消息编辑 / 多版本 / 分支 ----
  const handleEditMessage = useCallback(async (messageId, nextContent) => {
    const session = sessions.find((item) => item.id === activeId)
    if (!session) return
    const text = (nextContent || '').trim()
    if (!text) return
    const index = session.messages.findIndex((message) => message.id === messageId)
    if (index < 0) return
    const target = session.messages[index]

    if (target.role === 'user') {
      if (streamRef.current) {
        notify(t('请先停止当前生成'), 'info')
        return
      }
      const versions = [...(target.versions || []), { content: text, createdAt: Date.now() }]
      const base = {
        ...session,
        messages: [...session.messages.slice(0, index), {
          ...target,
          content: text,
          versions,
          versionIndex: versions.length - 1,
          editedAt: Date.now(),
          editedCount: (target.editedCount || 0) + 1,
        }],
      }
      setSessions((current) => current.map((item) => (item.id === base.id ? base : item)))
      // 改过的提问重新回答：不要再塞一条重复的用户消息。
      await startStream(base, {
        userText: '',
        deepThink: Boolean(session.messages[index + 1]?.deepThink),
        webSearch: Boolean(session.messages[index + 1]?.webSearch || target.webSearch),
        mode: target.mode || agentMode,
        model: session.messages[index + 1]?.model || selectedModel,
      })
      return
    }

    setSessions((current) => current.map((item) => {
      if (item.id !== session.id) return item
      return {
        ...item,
        updatedAt: Date.now(),
        messages: item.messages.map((message) => {
          if (message.id !== messageId) return message
          const versions = [...(message.versions || []), { content: text, createdAt: Date.now() }]
          return {
            ...message,
            content: text,
            versions,
            versionIndex: versions.length - 1,
            editedAt: Date.now(),
            editedCount: (message.editedCount || 0) + 1,
          }
        }),
      }
    }))
    notify(t('已保存修改'), 'success')
  }, [sessions, activeId, startStream, notify, agentMode, selectedModel])

  const handleSwitchVersion = useCallback((messageId, versionIndex) => {
    setSessions((current) => current.map((session) => {
      if (session.id !== activeId) return session
      return {
        ...session,
        messages: session.messages.map((message) => {
          if (message.id !== messageId || !message.versions?.length) return message
          const index = Math.max(0, Math.min(message.versions.length - 1, versionIndex))
          return { ...message, content: message.versions[index].content, versionIndex: index }
        }),
      }
    }))
  }, [activeId])

  const handleRegenerateAt = useCallback(async (messageId) => {
    if (streamRef.current) {
      notify(t('请先停止当前生成'), 'info')
      return
    }
    const base = sessions.find((session) => session.id === activeId)
    if (!base) return
    const index = base.messages.findIndex((message) => message.id === messageId)
    const target = base.messages[index]
    if (!target || target.role !== 'assistant') return
    const truncated = { ...base, messages: base.messages.slice(0, index) }
    setSessions((current) => current.map((session) => (session.id === truncated.id ? truncated : session)))
    await startStream(truncated, {
      deepThink: Boolean(target.deepThink),
      webSearch: Boolean(target.webSearch),
      regenerate: true,
      regen: { targetId: target.id, versions: archiveVersions(target) },
      mode: target.mode || agentMode,
      model: target.model || selectedModel,
    })
  }, [sessions, activeId, startStream, notify, agentMode, selectedModel])

  const handleDeleteAfter = useCallback((messageId) => {
    const session = sessions.find((item) => item.id === activeId)
    if (!session) return
    const index = session.messages.findIndex((message) => message.id === messageId)
    if (index < 0) return
    if (streamRef.current?.sessionId === session.id) streamRef.current.controller.abort()
    const next = { ...session, messages: session.messages.slice(0, index + 1), updatedAt: Date.now() }
    setSessions((current) => current.map((item) => (item.id === next.id ? next : item)))
    notify(t('已移除后续对话'), 'info')
  }, [sessions, activeId, notify])

  const handleNewChat = useCallback(() => {
    setSidebarOpen(false)
    const current = sessions.find((session) => session.id === activeId)
    if (current && !current.messages.length) return
    const session = freshSession()
    setSessions((existing) => [session, ...existing])
    setActiveId(session.id)
  }, [sessions, activeId])

  const handleDelete = useCallback((sessionId) => {
    const target = sessions.find((session) => session.id === sessionId)
    if (!target) return
    if (!window.confirm(`删除「${target.title || '未命名对话'}」？此操作不可撤销。`)) return
    if (streamRef.current?.sessionId === sessionId) streamRef.current.controller.abort()
    setSessions((current) => current.filter((session) => session.id !== sessionId))
    notify(t('对话已删除'), 'info')
  }, [sessions, notify])

  const handleTogglePin = useCallback((sessionId) => {
    const target = sessions.find((session) => session.id === sessionId)
    const nextPinned = !target?.pinned
    setSessions((current) => current.map((session) => (
      session.id === sessionId ? { ...session, pinned: !session.pinned } : session
    )))
    notify(nextPinned ? t('已置顶对话') : t('已取消置顶'), 'info')
  }, [sessions, notify])

  const handleClearAll = useCallback(() => {
    streamRef.current?.controller?.abort()
    setSessions([])
    setActiveId('')
    clearStoredSessions()
    notify(t('本地对话已清空'), 'info')
  }, [notify])

  const handleBulkDelete = useCallback((ids) => {
    const count = ids.length
    if (!count) return
    if (!window.confirm(`删除选中的 ${count} 个对话？此操作不可撤销。`)) return
    if (ids.includes(streamRef.current?.sessionId)) streamRef.current.controller.abort()
    setSessions((current) => current.filter((session) => !ids.includes(session.id)))
    notify(t('已删除 {n} 个对话', { n: count }), 'info')
  }, [notify])

  const handleBulkPin = useCallback((ids, pinned) => {
    setSessions((current) => current.map((session) => (
      ids.includes(session.id) ? { ...session, pinned } : session
    )))
    notify(pinned ? t('已置顶 {n} 个对话', { n: ids.length }) : t('已取消置顶 {n} 个对话', { n: ids.length }), 'info')
  }, [notify])

  const saveConfig = useCallback((config) => {
    setApiConfig(config)
    saveApiConfig(config)
    if (config.customModel) {
      setSelectedModel(CUSTOM_MODEL)
      try { localStorage.setItem('dsc.model', CUSTOM_MODEL) } catch { /* ignore */ }
    }
  }, [])

  const openFilePicker = useCallback(() => {
    importInputRef.current?.click()
  }, [])

  /* 切对话：大对话首次渲染会卡一下（几百条消息 + Markdown），
     先把加载圈放出来，让浏览器先画一帧，再真正切过去。 */
  const handleSelectSession = useCallback((sessionId) => {
    if (!sessionId || sessionId === activeId) {
      setSidebarOpen(false)
      return
    }
    window.clearTimeout(switchingTimer.current)
    setSwitching(true)
    setSidebarOpen(false)
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setActiveId(sessionId)
        switchingTimer.current = window.setTimeout(() => setSwitching(false), 220)
      })
    })
  }, [activeId])

  useEffect(() => () => window.clearTimeout(switchingTimer.current), [])

  const handleImportFile = useCallback(async (file) => {
    if (!file || importingRef.current) return
    importingRef.current = true
    streamRef.current?.controller?.abort()
    setSettingsOpen(false)
    setImportState({ fileName: file.name, phase: 'preparing', processed: 0, total: 0 })
    try {
      const result = await importArchiveFile(file, (progress) => {
        setImportState((current) => current ? ({ ...current, ...progress }) : current)
      })
      if (!result.sessions.length) throw new Error('没有识别到可导入的对话。')
      const stats = summarizeImport(result)
      setSessions((current) => {
        const merged = new Map()
        current.forEach((session) => merged.set(session.id, session))
        result.sessions.forEach((session) => merged.set(session.id, session))
        return [...merged.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      })
      setActiveId(result.sessions[0].id)
      setImportState((current) => current && ({ ...current, phase: 'done', processed: stats.sessions, total: stats.sessions }))
      await delay(550)
      setImportState(null)
      notify(t('已导入 {s} 个对话、{m} 条消息', { s: stats.sessions, m: stats.messages }), 'success', 5000)
      if (stats.warnings?.length) notify(stats.warnings[0], 'info', 5000)
    } catch (error) {
      setImportState(null)
      notify(error.message || '导入失败，请检查文件后重试', 'error', 5200)
    } finally {
      importingRef.current = false
    }
  }, [notify])

  const handleInputChange = (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) handleImportFile(file)
  }

  return (
    <div className="app-shell">
      {booting && <Splash onDone={() => setBooting(false)} />}
      <div className="custom-background" aria-hidden="true" />
      <div className="aurora-field" aria-hidden="true" />
      <Sidebar
        sessions={visibleSessions}
        activeId={activeId}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onSelect={handleSelectSession}
        onImport={openFilePicker}
        onOpenSettings={() => setSettingsOpen(true)}
        onTogglePin={handleTogglePin}
        onDelete={handleDelete}
        onBulkDelete={handleBulkDelete}
        onBulkPin={handleBulkPin}
        onOpenHit={(sessionId, messageId) => {
          handleSelectSession(sessionId)
          setFocusTarget({ sessionId, messageId, at: Date.now() })
        }}
        apiReady={Boolean(apiConfig.apiKey || apiConfig.customModel)}
      />
      <ChatArea
        session={activeSession}
        sessionsCount={visibleSessions.length}
        onOpenSidebar={() => setSidebarOpen(true)}
        onNewChat={handleNewChat}
        onOpenSettings={() => setSettingsOpen(true)}
        onImport={openFilePicker}
        onImportFile={handleImportFile}
        onSend={handleSend}
        onStop={handleStop}
        streaming={isStreaming && streamingSessionId === activeId}
        switching={switching}
        onRegenerate={handleRegenerate}
        onRegenerateAt={handleRegenerateAt}
        onEditMessage={handleEditMessage}
        onSwitchVersion={handleSwitchVersion}
        onDeleteAfter={handleDeleteAfter}
        focusTarget={focusTarget}
        notify={notify}
        apiReady={Boolean(apiConfig.apiKey || apiConfig.customModel)}
        mode={activeMode}
        onModeChange={handleModeChange}
        model={selectedModel}
        onModelChange={handleModelChange}
        customModel={apiConfig.customModel || ''}
        freeQuota={freeQuota}
        apiModel={selectedModel === FREE_MODEL ? undefined : selectedModel}
      />

      {workspacePicker && (
        <div className="settings-sheet" role="presentation" style={{ zIndex: 60 }}>
          <div className="settings-file-backdrop" onClick={() => setWorkspacePicker(null)}>
            <section className="settings-file-drawer" role="dialog" aria-modal="true" aria-label="选择工作区" onClick={(event) => event.stopPropagation()}>
              <header className="settings-file-drawer-head">
                <span className="settings-file-drawer-title">选择或新建工作区</span>
                <div className="settings-file-drawer-actions">
                  <button type="button" className="is-icon" aria-label="取消" onClick={() => setWorkspacePicker(null)}>取消</button>
                </div>
              </header>
              <div style={{ padding: 16, display: 'grid', gap: 12 }}>
                <p style={{ opacity: 0.72, fontSize: 12 }}>工作文件会放在 Download/DeepSleep-Workspace/&lt;工作区名&gt;</p>
                {workspacePicker.folders.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {workspacePicker.folders.map((folder) => (
                      <button key={folder} type="button" className="settings-button" onClick={() => chooseWorkspace(folder)}>{folder}</button>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    value={workspacePicker.value}
                    onChange={(event) => setWorkspacePicker((current) => current ? { ...current, value: event.target.value } : current)}
                    placeholder="新建工作区名称"
                    style={{ flex: 1, minWidth: 0, padding: '8px 10px', borderRadius: 10 }}
                    onKeyDown={(event) => { if (event.key === 'Enter') chooseWorkspace(workspacePicker.value) }}
                  />
                  <button type="button" className="settings-button" onClick={() => chooseWorkspace(workspacePicker.value)}>新建并使用</button>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      <Mascot hidden={settingsOpen || musicOpen} />

      {settingsOpen && (
        <div className="settings-sheet" role="presentation">
          <SettingsPage
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            apiConfig={apiConfig}
            onSaveApiConfig={saveConfig}
            sessions={sessions}
            showHiddenSessions={showHiddenSessions}
            onToggleHiddenSessions={toggleHiddenSessions}
            onImportFile={handleImportFile}
            onClearAll={handleClearAll}
            notify={notify}
            onOpenMusic={openMusicPlayer}
            onOpenBot={openQqBot}
          />
        </div>
      )}
      <MusicPage open={musicOpen} onClose={() => setMusicOpen(false)} notify={notify} />
      <ImportOverlay state={importState} />
      <ToastStack toasts={toasts} />
      <NoticeDialog />
      <ReleaseNotes notify={notify} />
      <FreeQuotaDialog
        open={quotaBlocked}
        onClose={() => setQuotaBlocked(false)}
        onOpenSettings={() => { setQuotaBlocked(false); setSettingsOpen(true) }}
        onLocalModel={() => {
          setQuotaBlocked(false)
          setSettingsOpen(true)
          notify(t('本地离线模型还没内置，先在设置里填自己的 Key，或用免费额度之外的通道'), 'info', 4200)
        }}
      />

      <input
        ref={importInputRef}
        type="file"
        accept=".zip,.json,application/zip,application/json"
        className="hidden"
        onChange={handleInputChange}
      />
    </div>
  )
}

export default function App() {
  return (
    <I18nProvider>
      <ThemeProvider>
        <AppShell />
      </ThemeProvider>
    </I18nProvider>
  )
}
