import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  BellOff,
  FileArchive,
  Menu,
  PlusCircle,
  Settings2,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  UploadCloud,
  Volume2,
} from 'lucide-react'
import BrandMark from './BrandMark.jsx'
import GlowGlass from './GlowGlass.jsx'
import Message, {
  MessageActionSheet,
  MessageShareSheet,
  SelectionToolbar,
} from './Message.jsx'
import Composer from './Composer.jsx'
import { cn, timeGreeting } from '../lib/utils.js'
import { parseWorkContent } from '../lib/work.js'
import { copyText } from '../lib/share.js'
import { getSpeechState, getVoice, getVoiceId, stopSpeech, subscribeSpeech } from '../lib/speech.js'
import { useI18n } from '../i18n/I18nContext.jsx'

const LONG_PRESS_MS = 520
const RENDER_STEP = 60
const MOVE_TOLERANCE = 10

function EmptyState({ onImport, onNewChat, onImportFile }) {
  const { t } = useI18n()
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef(null)

  const onDrop = (event) => {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (file) onImportFile?.(file)
  }

  return (
    <div className="empty-state">
      <div className="hero-orbit">
        <div className="hero-orb">
          <BrandMark size={43} className="relative z-10 text-[#4E70F3]" />
        </div>
      </div>
      <span className="hero-wordmark">DeepSleep</span>
      <h1 className="hero-title">
        {t('从旧对话，')}<span className="gradient-text">{t('继续出发。')}</span>
      </h1>
      <p className="hero-desc">
        {t(timeGreeting())}。{t('先导入 DeepSeek 官方导出的历史记录，再填入自己的 API Key，就能带着完整的上下文继续聊。')}
      </p>
      <div className="hero-actions">
        <button type="button" className="primary-button" onClick={onImport}>
          <FileArchive size={14} strokeWidth={1.6} />
          {t('导入 DeepSeek ZIP')}
        </button>
        <button type="button" className="secondary-button" onClick={onNewChat}>
          <PlusCircle size={14} strokeWidth={1.6} />
          {t('空白对话')}
        </button>
      </div>
      <div className="feature-chips">
        <span className="feature-chip"><ShieldCheck size={11} strokeWidth={1.5} />{t('本地优先')}</span>
        <span className="feature-chip"><Sparkles size={11} strokeWidth={1.5} />{t('思考可见')}</span>
        <span className="feature-chip"><SquareTerminal size={11} strokeWidth={1.5} />{t('工作模式')}</span>
        <span className="feature-chip"><Settings2 size={11} strokeWidth={1.5} />{t('文件识别')}</span>
      </div>

      <div className="hero-drop">
        <GlowGlass subtle style={{ '--glow-radius': '17px' }}>
          <div
            className={cn('drop-inner', dragging && 'bg-[rgba(77,107,254,0.08)]')}
            onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            onClick={() => fileRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => { if (event.key === 'Enter') fileRef.current?.click() }}
          >
            <div className="drop-icon"><UploadCloud size={17} strokeWidth={1.6} /></div>
            <div className="min-w-0">
              <div className="drop-title">{t('拖入 deepseek_data-*.zip')}</div>
              <div className="drop-desc">{t('支持官方格式 v3 · 文件只在本机浏览器中解析')}</div>
            </div>
            <span className="drop-action">{t('选择文件')} <span aria-hidden="true">→</span></span>
            <input
              ref={fileRef}
              type="file"
              accept=".zip,.json,application/zip,application/json"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) onImportFile?.(file)
                event.target.value = ''
              }}
            />
          </div>
        </GlowGlass>
      </div>
    </div>
  )
}

/** 从消息里取用于复制 / 分享的纯文本（工作模式下丢掉工作标记）。 */
function messageText(message) {
  if (!message) return ''
  if (message.role === 'assistant') return parseWorkContent(message.content || '').cleanContent
  return message.content || ''
}

function hasWebSearchEvidence(message, next) {
  if (!message) return false
  if (message.smartSearch || message.webSearch || message.searchEnabled) return true
  if (message.sources?.length) return true
  if (next?.role === 'assistant') {
    return Boolean(next.sources?.length || next.smartSearch || next.webSearch)
  }
  return false
}

export default function ChatArea({
  focusTarget,
  session,
  sessionsCount,
  onOpenSidebar,
  onNewChat,
  onOpenSettings,
  onImport,
  onImportFile,
  onSend,
  onStop,
  streaming,
  switching = false,
  onRegenerate,
  onRegenerateAt,
  onEditMessage,
  onSwitchVersion,
  onDeleteAfter,
  notify,
  apiReady,
  mode = 'chat',
  onModeChange,
  model = 'deepseek-flash',
  onModelChange,
  freeQuota = null,
  apiModel = 'deepseek-flash',
  customModel = '',
}) {
  const { t } = useI18n()
  const viewportRef = useRef(null)
  const pinnedToBottom = useRef(true)
  const [muted, setMuted] = useState(false)
  const [sheet, setSheet] = useState(null)
  const speechState = useSyncExternalStore(subscribeSpeech, getSpeechState, getSpeechState)
  const [editingId, setEditingId] = useState(null)
  const [selectionId, setSelectionId] = useState(null)
  const [selectionText, setSelectionText] = useState('')
  const regenerateRef = useRef(onRegenerate)
  regenerateRef.current = onRegenerate
  const regenerateStable = useCallback((sessionId) => regenerateRef.current?.(sessionId), [])
  const messages = useMemo(() => session?.messages || [], [session?.messages])

  /**
   * 几百条消息一次性渲染，Markdown 解析 + 代码高亮会把主线程堵死，
   * 表现就是「点开对话要好一会儿」。只渲染最近 RENDER_STEP 条，往上翻再加载。
   */
  const [renderLimit, setRenderLimit] = useState(RENDER_STEP)
  useEffect(() => { setRenderLimit(RENDER_STEP) }, [session?.id])
  const hiddenCount = Math.max(0, messages.length - renderLimit)
  const visibleMessages = useMemo(
    () => (hiddenCount ? messages.slice(hiddenCount) : messages),
    [messages, hiddenCount],
  )

  // 搜索命中后跳到对应消息：滚动到位 + 短暂高亮。
  useEffect(() => {
    if (!focusTarget?.messageId || !viewportRef.current) return undefined
    if (focusTarget.sessionId !== session?.id) return undefined
    const timer = window.setTimeout(() => {
      const element = viewportRef.current?.querySelector(`[data-message-id="${focusTarget.messageId}"]`)
      if (!element) return
      element.scrollIntoView({ behavior: 'smooth', block: 'center' })
      element.classList.add('is-search-target')
      window.setTimeout(() => element.classList.remove('is-search-target'), 2200)
    }, 120)
    return () => window.clearTimeout(timer)
  }, [focusTarget, session?.id, viewportRef])
  const lastMessage = messages[messages.length - 1]
  const lastLength = (lastMessage?.content?.length || 0) + (lastMessage?.thinking?.length || 0)
  const empty = !messages.length
  const tokenTotals = useMemo(() => messages.reduce((totals, message) => {
    const usage = message.usage
    if (!usage) return totals
    totals.input += usage.prompt_tokens || 0
    totals.output += usage.completion_tokens || 0
    totals.total += usage.total_tokens || 0
    totals.cacheHit += usage.prompt_cache_hit_tokens || 0
    totals.context = Math.max(totals.context, (usage.prompt_tokens || 0) + (usage.completion_tokens || 0))
    return totals
  }, { input: 0, output: 0, total: 0, cacheHit: 0, context: 0 }), [messages])
  const lastAssistantIndex = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === 'assistant') return index
    }
    return -1
  }, [messages])

  const interactionRef = useRef({ editingId: null, selectionId: null })
  interactionRef.current.editingId = editingId
  interactionRef.current.selectionId = selectionId

  // 切换对话时收起所有临时交互状态。
  useEffect(() => {
    setSheet(null)
    setEditingId(null)
    setSelectionId(null)
    setSelectionText('')
  }, [session?.id])

  const openActions = useCallback((messageId, point) => {
    if (!messageId) return
    setEditingId(null)
    setSheet({ type: 'actions', messageId, anchor: point || null })
  }, [])

  const closeSheet = useCallback(() => setSheet(null), [])

  /**
   * 长按注册在消息列表容器上（事件委托），整个列表只挂一组原生监听，
   * 不会因为消息条数增长而增加 listener。
   */
  useEffect(() => {
    const root = viewportRef.current
    if (!root) return undefined

    let timer = 0
    let armed = false
    let startX = 0
    let startY = 0
    let activeId = ''

    const clear = () => {
      if (timer) {
        window.clearTimeout(timer)
        timer = 0
      }
      armed = false
      activeId = ''
    }

    const isInteractive = (target) => Boolean(
      target?.closest?.('button, a, textarea, input, select, [contenteditable="true"], .ds-msg-editor'),
    )

    const onPointerDown = (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      if (interactionRef.current.editingId || interactionRef.current.selectionId) return
      const article = event.target?.closest?.('[data-message-id]')
      if (!article) return
      if (isInteractive(event.target)) return

      armed = true
      activeId = article.getAttribute('data-message-id') || ''
      startX = event.clientX
      startY = event.clientY
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = 0
        if (!armed || !activeId) return
        armed = false
        try { navigator.vibrate?.(10) } catch { /* ignore */ }
        openActions(activeId, { x: startX, y: startY })
      }, LONG_PRESS_MS)
    }

    const onPointerMove = (event) => {
      if (!armed) return
      if (Math.abs(event.clientX - startX) > MOVE_TOLERANCE || Math.abs(event.clientY - startY) > MOVE_TOLERANCE) {
        clear()
      }
    }

    const onPointerUp = () => clear()
    const onPointerCancel = () => clear()

    const onContextMenu = (event) => {
      if (interactionRef.current.editingId || interactionRef.current.selectionId) return
      const article = event.target?.closest?.('[data-message-id]')
      if (!article) return
      if (isInteractive(event.target)) return
      event.preventDefault()
      // 触摸长按可能先触发 contextmenu，取消仍在计时的长按，避免重复弹出。
      clear()
      const id = article.getAttribute('data-message-id') || ''
      if (!id) return
      try { navigator.vibrate?.(10) } catch { /* ignore */ }
      openActions(id, { x: event.clientX, y: event.clientY })
    }

    root.addEventListener('pointerdown', onPointerDown, { passive: true })
    root.addEventListener('pointermove', onPointerMove, { passive: true })
    root.addEventListener('pointerup', onPointerUp, { passive: true })
    root.addEventListener('pointercancel', onPointerCancel, { passive: true })
    root.addEventListener('pointerleave', onPointerCancel, { passive: true })
    root.addEventListener('contextmenu', onContextMenu)

    return () => {
      clear()
      root.removeEventListener('pointerdown', onPointerDown)
      root.removeEventListener('pointermove', onPointerMove)
      root.removeEventListener('pointerup', onPointerUp)
      root.removeEventListener('pointercancel', onPointerCancel)
      root.removeEventListener('pointerleave', onPointerCancel)
      root.removeEventListener('contextmenu', onContextMenu)
    }
  }, [openActions])

  // Android 返回键 / 浏览器后退：面板打开时先关面板。
  const sheetOpen = Boolean(sheet)
  useEffect(() => {
    if (!sheetOpen) return undefined
    let pushed = false
    let popped = false
    try {
      window.history.pushState({ ...(window.history.state || {}), __dscSheet: true }, '')
      pushed = true
    } catch { /* ignore */ }
    const onPopState = () => {
      popped = true
      setSheet(null)
    }
    window.addEventListener('popstate', onPopState)
    return () => {
      window.removeEventListener('popstate', onPopState)
      if (pushed && !popped) {
        try { window.history.back() } catch { /* ignore */ }
      }
    }
  }, [sheetOpen])

  // 选中模式下把该条消息的内容自动选中，并跟随系统 selectionchange。
  useEffect(() => {
    if (!selectionId) return undefined
    const root = viewportRef.current
    let frame = 0
    if (root) {
      frame = window.requestAnimationFrame(() => {
        const article = Array.from(root.querySelectorAll('[data-message-id]'))
          .find((node) => node.getAttribute('data-message-id') === selectionId)
        const target = article?.querySelector('.ds-msg-selectable') || article
        if (!target) return
        try {
          const range = document.createRange()
          range.selectNodeContents(target)
          const selection = window.getSelection()
          selection.removeAllRanges()
          selection.addRange(range)
          setSelectionText(selection.toString())
        } catch { /* ignore */ }
      })
    }
    const onSelectionChange = () => {
      try { setSelectionText(window.getSelection()?.toString() || '') } catch { /* ignore */ }
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', onSelectionChange)
    }
  }, [selectionId])

  const exitSelection = useCallback(() => {
    try { window.getSelection()?.removeAllRanges() } catch { /* ignore */ }
    setSelectionText('')
    setSelectionId(null)
  }, [])

  const enterSelection = useCallback((message) => {
    setSheet(null)
    setEditingId(null)
    setSelectionText('')
    setSelectionId(message.id)
  }, [])

  const copySelection = useCallback(async () => {
    let text = ''
    try { text = window.getSelection()?.toString() || '' } catch { /* ignore */ }
    text = text.trim() || selectionText.trim()
    if (!text) {
      notify?.(t('选择文本后点击复制'), 'info')
      return
    }
    const ok = await copyText(text)
    if (ok) {
      notify?.(t('已复制'), 'success', 1600)
      exitSelection()
    } else {
      notify?.(t('复制失败，请手动选择文字复制'), 'error')
    }
  }, [exitSelection, notify, selectionText, t])

  const copyMessage = useCallback(async (message) => {
    const text = messageText(message)
    if (!text.trim()) {
      notify?.(t('该消息暂无可分享的文字内容'), 'error')
      return
    }
    const ok = await copyText(text)
    notify?.(ok ? t('已复制消息') : t('复制失败，请手动选择文字复制'), ok ? 'success' : 'error')
  }, [notify, t])

  const quoteMessage = useCallback(async (message) => {
    const text = messageText(message)
    if (!text.trim()) {
      notify?.(t('该消息暂无可分享的文字内容'), 'error')
      return
    }
    const quoted = text.split('\n').map((line) => `> ${line}`).join('\n')
    const ok = await copyText(quoted)
    notify?.(ok ? t('引用已复制，可粘贴到输入框') : t('复制失败，请手动选择文字复制'), ok ? 'success' : 'error')
  }, [notify, t])

  const startEdit = useCallback((message) => {
    setSheet(null)
    setSelectionId(null)
    setEditingId(message.id)
  }, [])

  const cancelEdit = useCallback(() => setEditingId(null), [])

  const saveEdit = useCallback((messageId, nextContent) => {
    if (!String(nextContent || '').trim()) {
      notify?.(t('内容不能为空'), 'error')
      return
    }
    setEditingId(null)
    onEditMessage?.(messageId, nextContent)
  }, [notify, onEditMessage, t])

  const shareMessage = useCallback((message) => {
    setEditingId(null)
    setSelectionId(null)
    setSheet({ type: 'share', messageId: message.id })
  }, [])

  const regenerateAt = useCallback((message) => {
    onRegenerateAt?.(message.id)
  }, [onRegenerateAt])

  const deleteAfter = useCallback((message) => {
    onDeleteAfter?.(message.id)
  }, [onDeleteAfter])

  const activeMessage = useMemo(() => {
    if (!sheet) return null
    return messages.find((message) => message.id === sheet.messageId) || null
  }, [sheet, messages])

  const shareTarget = useMemo(() => {
    if (!sheet || sheet.type !== 'share' || !activeMessage) return null
    return {
      text: messageText(activeMessage),
      title: session?.title || 'DeepSleep',
    }
  }, [activeMessage, session?.title, sheet])

  useLayoutEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    viewport.scrollTop = viewport.scrollHeight
    pinnedToBottom.current = true
  }, [session?.id])

  useEffect(() => {
    if (!pinnedToBottom.current) return
    const viewport = viewportRef.current
    if (!viewport) return
    viewport.scrollTop = viewport.scrollHeight
  }, [messages.length, lastLength, streaming])

  const handleScroll = () => {
    const viewport = viewportRef.current
    if (!viewport) return
    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
    pinnedToBottom.current = distance < 140
  }

  const toggleMuted = () => {
    setMuted((value) => {
      notify?.(value ? '已恢复新消息提醒' : '已静音新消息提醒', 'info')
      return !value
    })
  }

  return (
    <main className="chat-area">
      <header className="chat-header">
        <div className="chat-header-left">
          <button type="button" className="icon-button" title={t('打开侧边栏')} onClick={onOpenSidebar}>
            <Menu size={21} strokeWidth={1.7} />
          </button>
          <div className="chat-header-title">{session?.title || 'DeepSleep'}</div>
        </div>
        <div className="mode-seg" role="tablist" aria-label="对话模式">
          <span className={cn('mode-seg-thumb', mode === 'work' && 'is-work')} aria-hidden="true" />
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'chat'}
            className={cn(mode === 'chat' && 'is-active')}
            onClick={() => onModeChange?.('chat')}
          >
            {t('聊天')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'work'}
            className={cn(mode === 'work' && 'is-active')}
            onClick={() => onModeChange?.('work')}
          >
            {t('工作')}
          </button>
        </div>
        <div className="chat-header-right">
          <button
            type="button"
            className={cn('icon-button', muted && 'is-active')}
            title={muted ? t('恢复提醒') : t('静音提醒')}
            onClick={toggleMuted}
          >
            <BellOff size={21} strokeWidth={1.6} />
          </button>
          <button type="button" className="icon-button" title={t('新建对话')} onClick={onNewChat}>
            <PlusCircle size={22} strokeWidth={1.5} />
          </button>
        </div>
      </header>

      <div className="messages-viewport" ref={viewportRef} onScroll={handleScroll}>
        {empty ? (
          <EmptyState onImport={onImport} onNewChat={onNewChat} onImportFile={onImportFile} />
        ) : (
          <div className={cn('messages-inner', selectionId && 'is-selecting')}>
            {hiddenCount > 0 && (
              <button
                type="button"
                className="chat-load-earlier"
                onClick={() => setRenderLimit((current) => current + RENDER_STEP)}
              >
                {t('显示更早的 {n} 条消息', { n: Math.min(RENDER_STEP, hiddenCount) })}
              </button>
            )}
            {visibleMessages.map((message, offset) => {
              const index = hiddenCount + offset
              return (
                <Message
                  key={message.id}
                  message={message}
                  isLast={index === messages.length - 1}
                  canRegenerate={
                    message.role === 'assistant'
                    && index === lastAssistantIndex
                    && index === messages.length - 1
                    && !streaming
                    && index > 0
                  }
                  onRegenerate={regenerateStable}
                  sessionId={session.id}
                  notify={notify}
                  conversationTitle={session?.title || 'DeepSleep 对话'}
                  webSearched={message.role === 'user' && hasWebSearchEvidence(message, messages[index + 1])}
                  editing={editingId === message.id}
                  selecting={selectionId === message.id}
                  onCancelEdit={cancelEdit}
                  onSaveEdit={saveEdit}
                  onStartSelection={enterSelection}
                  onShare={shareMessage}
                  onSwitchVersion={onSwitchVersion}
                />
              )
            })}
            <div className="messages-end-space" />
          </div>
        )}
      </div>

      {switching && (
        <div className="chat-switching" role="status" aria-live="polite">
          <div className="chat-switching-inner">
            <div className="chat-spinner" aria-hidden="true" />
            <span>{t('正在加载对话…')}</span>
          </div>
        </div>
      )}

      <Composer
        sessionKey={session?.id}
        onSend={onSend}
        onStop={onStop}
        streaming={streaming}
        onImport={onImport}
        notify={notify}
        apiReady={apiReady}
        mode={mode}
        model={model}
        onModelChange={onModelChange}
        tokenTotals={tokenTotals}
        freeQuota={freeQuota}
        apiModel={apiModel}
        customModel={customModel}
      />

      {speechState.speaking ? (
        <div className="ds-speech-bar" role="status">
          <Volume2 size={14} />
          <span>{t('正在朗读')} · {t(getVoice(getVoiceId()).label)}</span>
          <button type="button" onClick={stopSpeech}>{t('停止')}</button>
        </div>
      ) : null}

      <MessageActionSheet
        open={sheet?.type === 'actions'}
        onClose={closeSheet}
        message={activeMessage}
        anchor={sheet?.anchor || null}
        canRegenerate={Boolean(activeMessage && activeMessage.role === 'assistant' && !streaming)}
        onCopy={copyMessage}
        onSelectText={enterSelection}
        onEdit={startEdit}
        onQuote={quoteMessage}
        onShare={shareMessage}
        onDeleteAfter={onDeleteAfter ? deleteAfter : null}
        onRegenerate={regenerateAt}
      />

      <MessageShareSheet
        open={sheet?.type === 'share'}
        onClose={closeSheet}
        text={shareTarget?.text || ''}
        title={shareTarget?.title || session?.title || 'DeepSleep'}
        notify={notify}
      />

      <SelectionToolbar
        open={Boolean(selectionId)}
        canCopy={Boolean(selectionText.trim())}
        onCopy={copySelection}
        onClose={exitSelection}
      />
    </main>
  )
}
