import '../app-chat.css'
import React, {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { createPortal } from 'react-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import {
  BrainCircuit,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Globe2,
  Image as ImageIcon,
  Link2,
  PencilLine,
  Quote,
  RotateCcw,
  Share2,
  Gauge,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  TerminalSquare,
  Trash2,
  Type,
  X,
} from 'lucide-react'
import WorkTrace from './WorkTrace.jsx'
import ArtCard from './ArtCard.jsx'
import TokenIcon from './TokenIcon.jsx'
import { parseWorkContent } from '../lib/work.js'
import { getSpeechState, getVoiceId, reSpeakWithVoice, subscribeSpeech, toggleSpeech, VOICES } from '../lib/speech.js'
import { cn, formatClock } from '../lib/utils.js'
import { useI18n } from '../i18n/I18nContext.jsx'
import { openExternal } from '../lib/avatar.js'
import ThinkIcon from './ThinkIcon.jsx'
import {
  copyText,
  extractSources,
  shareImage,
  shareText,
  stripMarkdown,
} from '../lib/share.js'

function textFromNode(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textFromNode).join('')
  if (React.isValidElement(node)) return textFromNode(node.props.children)
  return ''
}

function formatTokenCount(value) {
  const number = Number(value) || 0
  if (number >= 1000000) return `${(number / 1000000).toFixed(1)}m`
  if (number >= 1000) return `${(number / 1000).toFixed(number >= 10000 ? 0 : 1)}k`
  return String(number)
}

function formatEditedAt(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date)
  } catch {
    return date.toLocaleString()
  }
}

/** 底部 sheet 的进出场：卸载前先播完退场动画。 */
function useSheetPresence(open) {
  const [mounted, setMounted] = useState(Boolean(open))
  const [closing, setClosing] = useState(false)

  useEffect(() => {
    if (open) {
      setMounted(true)
      setClosing(false)
    } else if (mounted) {
      setClosing(true)
    }
  }, [open, mounted])

  const finish = useCallback(() => {
    setMounted(false)
    setClosing(false)
  }, [])

  return { mounted, closing, finish }
}

const SheetClose = ({ onClose, label }) => (
  <button type="button" className="ds-sheet-close" onClick={onClose} aria-label={label}>
    <X size={16} />
  </button>
)

/**
 * 通用底部 sheet：遮罩 + 圆角面板 + spring 过渡，支持 Esc 关闭。
 * 只改 transform / opacity；打开时锁定背景滚动。
 */
/**
 * 锚定在长按位置旁边的浮动菜单（不是底部弹层）。
 * 自动翻转：下方放不下就往上弹，左右贴边会夹取。
 */
export function AnchorMenu({ open, anchor, onClose, children, label }) {
  const { mounted, closing, finish } = useSheetPresence(open)
  const ref = useRef(null)
  const [pos, setPos] = useState(null)

  useLayoutEffect(() => {
    if (!mounted) {
      setPos(null)
      return
    }
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const vw = window.innerWidth || 390
    const vh = window.innerHeight || 800
    const gap = 8
    const ax = Number.isFinite(anchor?.x) ? anchor.x : vw / 2
    const ay = Number.isFinite(anchor?.y) ? anchor.y : vh / 2
    let left = Math.min(Math.max(10, ax - 18), Math.max(10, vw - rect.width - 10))
    let top = ay + gap
    if (top + rect.height > vh - 12) top = Math.max(12, ay - rect.height - gap)
    setPos({ left, top })
  }, [mounted, anchor?.x, anchor?.y])

  useEffect(() => {
    if (!mounted) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose?.()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [mounted, onClose])

  if (!mounted) return null

  return createPortal(
    <div
      className={cn('ds-anchor-layer', closing && 'is-closing')}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose?.()
      }}
    >
      <div
        ref={ref}
        className={cn('ds-anchor-menu', closing && 'is-closing')}
        style={{
          left: pos?.left ?? -9999,
          top: pos?.top ?? -9999,
          visibility: pos ? 'visible' : 'hidden',
        }}
        role="menu"
        aria-label={label}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget && closing) finish()
        }}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}

export function BottomSheet({ open, onClose, title, children, className }) {
  const { t } = useI18n()
  const { mounted, closing, finish } = useSheetPresence(open)
  const panelRef = useRef(null)

  useEffect(() => {
    if (!mounted) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose?.()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [mounted, onClose])

  if (!mounted) return null

  return createPortal(
    <div
      className={cn('ds-sheet-backdrop', closing && 'is-closing')}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose?.()
      }}
    >
      <div
        ref={panelRef}
        className={cn('ds-sheet', className, closing && 'is-closing')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget && closing) finish()
        }}
      >
        <span className="ds-sheet-grab" aria-hidden="true" />
        <div className="ds-sheet-head">
          <span className="ds-sheet-title">{title}</span>
          <SheetClose onClose={onClose} label={t('关闭')} />
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

/**
 * 消息长按 / 右键动作面板。
 * 由 ChatArea 统一持有打开状态，动作通过回调上抛。
 */
export function MessageActionSheet({
  open,
  onClose,
  message,
  anchor,
  canRegenerate,
  onCopy,
  onSelectText,
  onEdit,
  onQuote,
  onShare,
  onDeleteAfter,
  onRegenerate,
}) {
  const { t } = useI18n()
  const [reaction, setReaction] = useState('')
  const [voiceId, setVoiceId] = useState(getVoiceId)
  // 朗读状态放在全局，面板关掉也不会停。
  const speech = useSyncExternalStore(subscribeSpeech, getSpeechState, getSpeechState)
  const speaking = speech.speaking && speech.messageId === message?.id

  useEffect(() => {
    if (!open || !message) return
    try {
      const store = JSON.parse(localStorage.getItem('dsc.reactions') || '{}')
      setReaction(store[message.id] || '')
    } catch {
      setReaction('')
    }
  }, [open, message])

  if (!message) return null
  const isUser = message.role === 'user'
  const usage = message.usage || null
  const usageText = usage
    ? `${t('输入')} ${usage.prompt_tokens ?? usage.promptTokens ?? '—'} · ${t('输出')} ${usage.completion_tokens ?? usage.completionTokens ?? '—'} tokens`
    : t('本轮没有返回用量信息')

  const toggleReaction = (value) => (event) => {
    event.stopPropagation()
    const next = reaction === value ? '' : value
    setReaction(next)
    try {
      const store = JSON.parse(localStorage.getItem('dsc.reactions') || '{}')
      if (next) store[message.id] = next
      else delete store[message.id]
      localStorage.setItem('dsc.reactions', JSON.stringify(store))
    } catch { /* ignore */ }
  }

  const toggleSpeak = (event) => {
    event.stopPropagation()
    const plain = stripMarkdown(message.content || '')
    if (!plain.trim()) return
    toggleSpeech(plain, message.id, voiceId)
  }

  const pickVoice = (id) => (event) => {
    event.stopPropagation()
    setVoiceId(reSpeakWithVoice(id))
  }

  const run = (handler) => () => {
    onClose?.()
    handler?.(message)
  }

  return (
    <AnchorMenu open={open} anchor={anchor} onClose={onClose} label={t('消息操作')}>
      <div className="ds-menu-list">
        <button type="button" className="ds-sheet-item" onClick={run(onCopy)}>
          <span className="ds-action-icon"><Copy size={18} /></span>
          <span>{t('复制')}</span>
        </button>
        <button type="button" className="ds-sheet-item" onClick={run(onSelectText)}>
          <span className="ds-action-icon"><Type size={18} /></span>
          <span>{t('选择文本')}</span>
        </button>
        {isUser && (
          <button type="button" className="ds-sheet-item" onClick={run(onEdit)}>
            <span className="ds-action-icon"><PencilLine size={18} /></span>
            <span>{t('修改')}</span>
          </button>
        )}
        {!isUser && canRegenerate && (
          <button type="button" className="ds-sheet-item" onClick={run(onRegenerate)}>
            <span className="ds-action-icon"><RotateCcw size={18} /></span>
            <span>{t('重新生成')}</span>
          </button>
        )}
        {!isUser && (
          <button
            type="button"
            className={`ds-sheet-item ${reaction === 'like' ? 'is-active' : ''}`}
            onClick={toggleReaction('like')}
          >
            <span className="ds-action-icon"><ThumbsUp size={18} /></span>
            <span>{t('喜欢')}</span>
          </button>
        )}
        {!isUser && (
          <button
            type="button"
            className={`ds-sheet-item ${reaction === 'dislike' ? 'is-active' : ''}`}
            onClick={toggleReaction('dislike')}
          >
            <span className="ds-action-icon"><ThumbsDown size={18} /></span>
            <span>{t('不喜欢')}</span>
          </button>
        )}
        {!isUser && (
          <button type="button" className="ds-sheet-item" onClick={toggleSpeak}>
            <span className="ds-action-icon"><Volume2 size={18} /></span>
            <span>{speaking ? t('停止朗读') : t('朗读')}</span>
          </button>
        )}
        <button type="button" className="ds-sheet-item" onClick={run(onShare)}>
          <span className="ds-action-icon"><Share2 size={18} /></span>
          <span>{t('分享')}</span>
        </button>
        {isUser && (
          <button type="button" className="ds-sheet-item" onClick={run(onQuote)}>
            <span className="ds-action-icon"><Quote size={18} /></span>
            <span>{t('引用')}</span>
          </button>
        )}
        {isUser && typeof onDeleteAfter === 'function' && (
          <button type="button" className="ds-sheet-item" onClick={run(onDeleteAfter)}>
            <span className="ds-action-icon is-danger"><Trash2 size={18} /></span>
            <span>{t('删除该条之后的对话')}</span>
          </button>
        )}
        {!isUser && (
          <div className="ds-menu-voices">
            <span className="ds-menu-voices-label">{t('音色')}</span>
            <div className="ds-menu-voices-list">
              {VOICES.map((voice) => (
                <button
                  key={voice.id}
                  type="button"
                  className={`ds-voice-chip${voiceId === voice.id ? ' is-active' : ''}`}
                  onClick={pickVoice(voice.id)}
                >
                  {t(voice.label)}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="ds-menu-usage">
          <span className="ds-action-icon"><Gauge size={16} /></span>
          <span>
            <strong>{t('本轮用量')}</strong>
            <em>{usageText}</em>
          </span>
        </div>
      </div>
    </AnchorMenu>
  )
}

/**
 * 分享内容面板：分享文字 / 分享为图片。
 * 文字会先去掉 markdown 符号；图片在 Canvas 中现场绘制。
 */
export function MessageShareSheet({ open, onClose, text, title, notify }) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const plain = useMemo(() => stripMarkdown(text || ''), [text])

  useEffect(() => {
    if (!open) setBusy(false)
  }, [open])

  const handleText = async () => {
    if (!plain) {
      notify?.(t('该消息暂无可分享的文字内容'), 'error')
      return
    }
    onClose?.()
    await shareText(plain, { title, notify, t })
  }

  const handleImage = async () => {
    if (!plain || busy) {
      if (!plain) notify?.(t('该消息暂无可分享的文字内容'), 'error')
      return
    }
    setBusy(true)
    onClose?.()
    try {
      await shareImage(plain, { title, notify, t })
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={t('分享内容')}>
      <div className="ds-share-options">
        <button type="button" className="ds-share-option" onClick={handleText} disabled={!plain}>
          <span className="ds-share-icon is-text"><Share2 size={21} /></span>
          <span className="ds-share-label">{t('分享文字')}</span>
          <span className="ds-share-desc">{t('调用系统分享面板')}</span>
        </button>
        <button type="button" className="ds-share-option" onClick={handleImage} disabled={!plain || busy}>
          <span className="ds-share-icon is-image"><ImageIcon size={21} /></span>
          <span className="ds-share-label">{t('分享为图片')}</span>
          <span className="ds-share-desc">{t('生成美观的长图')}</span>
        </button>
      </div>
      <p className="ds-share-note">
        {t('会优先调用系统分享；若系统不支持，文字会自动复制，图片会保存到本地。')}
      </p>
    </BottomSheet>
  )
}

/** 文本选择模式下的底部小工具条。 */
export function SelectionToolbar({ open, canCopy, onCopy, onClose }) {
  const { t } = useI18n()
  if (!open) return null
  return createPortal(
    <div className="ds-select-bar" role="toolbar" aria-label={t('选择文本')}>
      <button type="button" className="ds-select-copy" disabled={!canCopy} onClick={onCopy}>
        <Copy size={15} />
        {t('复制所选')}
      </button>
      <button type="button" className="ds-select-done" onClick={onClose}>
        {t('完成')}
      </button>
    </div>,
    document.body,
  )
}

function CodeBlock({ children, raw, notify }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const language = useMemo(() => {
    const className = React.isValidElement(children) ? children.props.className || '' : ''
    const match = /language-([\w-]+)/.exec(className)
    return match ? match[1] : 'text'
  }, [children])

  const copy = async () => {
    const ok = await copyText(raw)
    if (!ok) {
      notify?.(t('复制失败，请手动选择文字复制'), 'error')
      return
    }
    setCopied(true)
    notify?.(t('已复制'), 'success', 1400)
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div className="code-block">
      <div className="code-block-head">
        <span className="code-dots"><i /><i /><i /></span>
        <span>{language}</span>
        <button type="button" className="code-copy" onClick={copy}>
          {copied ? <Check size={11} /> : <Copy size={11} />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  )
}

function Markdown({ content, highlight = true, notify }) {
  return (
    <div className="prose-chat ds-msg-selectable">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={highlight ? [rehypeHighlight] : []}
        components={{
          pre({ children }) {
            return <CodeBlock raw={textFromNode(children).replace(/\n$/, '')} notify={notify}>{children}</CodeBlock>
          },
          a({ children, ...props }) {
            return <a {...props} target="_blank" rel="noreferrer noopener">{children}</a>
          },
        }}
      >
        {content || ''}
      </ReactMarkdown>
    </div>
  )
}

function ThinkingBox({ content, live, label, defaultOpen = false }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(defaultOpen)
  const wasLive = useRef(false)
  const bodyRef = useRef(null)
  // 只有用户自己贴在底部时，才跟着新内容自动滚；一旦往上翻，就别再抢他的滚动条。
  const stickRef = useRef(true)

  useEffect(() => {
    if (live) {
      wasLive.current = true
      setOpen(true)
      stickRef.current = true
    }
  }, [live])

  // 边想边往下滚，像在盯它脑子里打字
  useEffect(() => {
    if (!live || !open) return
    const node = bodyRef.current
    if (node && stickRef.current) node.scrollTop = node.scrollHeight
  }, [content, live, open])

  const handleScroll = (event) => {
    const node = event.currentTarget
    stickRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 24
  }

  if (!content) return null

  return (
    <div className="thinking-box">
      <button type="button" className="thinking-trigger" data-open={open} onClick={() => setOpen((value) => !value)}>
        <ThinkIcon size={13} />
        <span>{live ? (label || t('正在深度思考')) : t('已深度思考')}</span>
        {live && (
          <span className="inline-flex items-center gap-[3px]">
            <i className="thinking-dot" /><i className="thinking-dot" /><i className="thinking-dot" />
          </span>
        )}
        <ChevronDown size={13} className="chevron" />
      </button>
      {open && (
        <div ref={bodyRef} className={cn('thinking-content', live && 'is-live')} onScroll={handleScroll}>
          {content}
          {live && <span className="thinking-caret" aria-hidden="true" />}
        </div>
      )}
    </div>
  )
}

/**
 * 就地编辑：直接在原消息气泡上改，字号、宽度、圆角都不变，
 * 只多出一行「字数 / 取消 / 保存」，不像以前弹一个大 textarea 把原气泡顶掉。
 */
function BubbleEditor({ initial, variant = 'user', onCancel, onSave }) {
  const { t } = useI18n()
  const boxRef = useRef(null)
  const valueRef = useRef(initial || '')
  const [length, setLength] = useState((initial || '').length)

  const sync = useCallback(() => {
    const box = boxRef.current
    if (!box) return
    const text = box.innerText.replace(/\u00a0/g, ' ')
    valueRef.current = text
    setLength(text.trim().length)
  }, [])

  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return
    box.innerText = initial || ''
    box.focus({ preventScroll: true })
    const range = document.createRange()
    range.selectNodeContents(box)
    range.collapse(false)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    // 只在首次挂载时填内容并聚焦。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const submit = () => {
    const next = valueRef.current.trim()
    if (!next) return
    onSave?.(next)
  }

  return (
    <div className={cn('ds-inline-edit', variant === 'user' ? 'is-user' : 'is-ai')}>
      <div
        ref={boxRef}
        className={cn('ds-inline-editor', variant === 'user' ? 'user-bubble' : 'ds-inline-editor-ai')}
        contentEditable
        role="textbox"
        aria-multiline="true"
        aria-label={t('编辑消息')}
        suppressContentEditableWarning
        spellCheck={false}
        onInput={sync}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel?.()
          } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault()
            submit()
          }
        }}
      />
      <div className="ds-inline-edit-actions">
        <span className="ds-inline-edit-count">{t('{n} 字', { n: length })}</span>
        <span className="ds-inline-edit-hint">{t('Esc 取消 · Ctrl+Enter 保存')}</span>
        <button type="button" className="ds-inline-edit-cancel" onClick={onCancel}>{t('取消')}</button>
        <button type="button" className="ds-inline-edit-save" disabled={!length} onClick={submit}>{t('保存')}</button>
      </div>
    </div>
  )
}

function EditedBadge({ message }) {
  const { t } = useI18n()
  const [showTime, setShowTime] = useState(false)
  const count = Number(message.editedCount) || 0
  if (count <= 0) return null
  const time = formatEditedAt(message.editedAt)
  return (
    <button
      type="button"
      className={cn('ds-edited-badge', showTime && 'is-open')}
      title={time ? t('修改于 {time}', { time }) : t('点击查看修改时间')}
      onClick={() => setShowTime((value) => !value)}
    >
      <PencilLine size={9} />
      <span>{t('已修改 {n} 次', { n: count })}</span>
      {showTime && time ? <em>{time}</em> : null}
    </button>
  )
}

function VersionSwitcher({ message, onSwitchVersion }) {
  const { t } = useI18n()
  const versions = message.versions
  if (!Array.isArray(versions) || versions.length < 2) return null
  const index = Math.max(0, Math.min(versions.length - 1, Number(message.versionIndex) || 0))
  const atStart = index <= 0
  const atEnd = index >= versions.length - 1
  return (
    <div className="ds-version-switch" role="group" aria-label={t('消息版本')}>
      <button
        type="button"
        className="ds-version-btn"
        disabled={atStart}
        title={t('上一版本')}
        aria-label={t('上一版本')}
        onClick={() => onSwitchVersion?.(message.id, index - 1)}
      >
        <ChevronLeft size={12} />
      </button>
      <span className="ds-version-label">{index + 1}/{versions.length}</span>
      <button
        type="button"
        className="ds-version-btn"
        disabled={atEnd}
        title={t('下一版本')}
        aria-label={t('下一版本')}
        onClick={() => onSwitchVersion?.(message.id, index + 1)}
      >
        <ChevronRight size={12} />
      </button>
    </div>
  )
}

/** Agent 执行记录：整块像「深度思考」一样可折叠，执行中自动展开，跑完自动收起。 */
function ToolSteps({ steps, live = false }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(live)
  const [openId, setOpenId] = useState('')
  const count = steps?.length || 0
  const lastCount = useRef(count)

  useEffect(() => {
    if (live) setOpen(true)
  }, [live, count])

  useEffect(() => {
    // 命令跑完、数量不再涨了 → 自动收起，只留一行摘要。
    if (!live && count > 0 && lastCount.current === count) setOpen(false)
    lastCount.current = count
  }, [live, count])

  if (!count) return null
  const failed = steps.filter((step) => step.code !== 0).length
  const totalSeconds = Math.round(steps.reduce((sum, step) => sum + (Number(step.elapsed) || 0), 0) / 100) / 10
  const names = Array.from(new Set(steps.map((step) => step.name))).slice(0, 3).join(' · ')

  return (
    <div className={cn('ds-tool-steps', open && 'is-open')}>
      <button
        type="button"
        className="ds-tool-steps-head"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <TerminalSquare size={12} />
        <span className="ds-tool-steps-title">{t('执行记录')}</span>
        <span className="ds-tool-steps-names">{names}</span>
        <span className="ds-tool-steps-sum">
          {count > 0 ? `×${count}` : ''}
          {failed > 0 ? ` · ${failed} 失败` : ''}
          {totalSeconds > 0 ? ` · ${totalSeconds}s` : ''}
        </span>
        <ChevronDown size={12} className="ds-tool-steps-chev" />
      </button>
      {open && steps.map((step) => (
        <div key={step.id} className={cn('ds-tool-step', step.code === 0 ? 'is-ok' : 'is-fail')}>
          <button
            type="button"
            className="ds-tool-step-head"
            onClick={() => setOpenId(openId === step.id ? '' : step.id)}
          >
            <span className="ds-tool-step-dot" aria-hidden="true" />
            <code>{step.name}</code>
            <span className="ds-tool-step-code">{step.code === 0 ? 'exit 0' : `exit ${step.code}`}</span>
            <span className="ds-tool-step-time">{Math.max(0, Math.round((step.elapsed || 0) / 100) / 10)}s</span>
          </button>
          <div className="ds-tool-step-cmd"><code>{step.args}</code></div>
          {openId === step.id && (step.stdout || step.stderr) ? (
            <pre className="ds-tool-step-out">{step.stdout || step.stderr}</pre>
          ) : null}
        </div>
      ))}
    </div>
  )
}

function SourceCard({ sources }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  if (!sources?.length) return null
  return (
    <div className={cn('ds-sources', open && 'is-open')}>
      <button
        type="button"
        className="ds-sources-head"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="ds-sources-title">
          <Link2 size={12} />
          {t('参考来源')}
          <span className="ds-sources-count">{sources.length}</span>
        </span>
        <span className="ds-sources-toggle">
          {open ? t('收起参考来源') : t('展开参考来源')}
          <ChevronDown size={12} className="ds-sources-chevron" />
        </span>
      </button>
      {open && (
        <ul className="ds-sources-list">
          {sources.map((source) => (
            <li key={source.url}>
              <button
                type="button"
                className="ds-source-item"
                title={source.title}
                onClick={() => {
                  // 之前用 <a target="_blank">，WebView 里点一下会把整个 Activity 带走甚至闪退。
                  try { openExternal(source.url) } catch { /* 打不开就算了，别把 App 拖下水 */ }
                }}
              >
                {source.favicon ? (
                  <img
                    className="ds-source-favicon"
                    src={source.favicon}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={(event) => { event.currentTarget.style.visibility = 'hidden' }}
                  />
                ) : null}
                <span className="ds-source-domain">{source.domain}</span>
                <span className="ds-source-title">{source.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Message({
  message,
  canRegenerate,
  onRegenerate,
  sessionId,
  isLast,
  notify,
  conversationTitle,
  webSearched = false,
  editing = false,
  selecting = false,
  onCancelEdit,
  onSaveEdit,
  onShare,
  onSwitchVersion,
}) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const [liked, setLiked] = useState(null)
  const [workView, setWorkView] = useState('result')
  const versionIndex = Number(message.versionIndex) || 0
  const versionEntry = Array.isArray(message.versions) && message.versions[versionIndex]
    ? message.versions[versionIndex]
    : null
  const versionContent = versionEntry ? versionEntry.content : message.content
  const content = versionContent ?? message.content ?? ''
  // 切到旧版本时，思考过程与来源也一起回到那一版，别新旧混着看。
  const thinkingForDisplay = versionEntry ? (versionEntry.thinking || '') : (message.thinking || '')
  const work = useMemo(() => parseWorkContent(content), [content])
  const displayContent = work.cleanContent
  const arts = useMemo(
    () => (Array.isArray(work.arts) ? work.arts.filter((art) => art && !art.invalid && art.spec) : []),
    [work.arts],
  )
  const editableText = message.role === 'assistant' ? displayContent : content
  const sources = useMemo(() => {
    if (message.role !== 'assistant') return []
    // 流式输出阶段先不扫描链接，避免每个增量都跑一遍正则。
    const versionSources = versionEntry?.sources?.length ? versionEntry.sources : message.sources
    if (message.status === 'streaming' && !versionSources?.length) return []
    return extractSources(displayContent, versionSources)
  }, [message.role, message.status, displayContent, message.sources, versionEntry])

  // 版本切换时给正文一次柔和的淡入，不改 key 于流式增量，避免闪烁 / 重复挂载。
  const previousVersion = useRef(versionIndex)
  const [swapKey, setSwapKey] = useState(0)
  useEffect(() => {
    if (previousVersion.current !== versionIndex) {
      previousVersion.current = versionIndex
      setSwapKey((value) => value + 1)
    }
  }, [versionIndex])

  const copy = useCallback(async () => {
    const ok = await copyText(message.role === 'assistant' ? displayContent : content)
    if (!ok) {
      notify?.(t('复制失败，请手动选择文字复制'), 'error')
      return false
    }
    setCopied(true)
    notify?.(t('已复制消息'), 'success', 1600)
    window.setTimeout(() => setCopied(false), 1600)
    return true
  }, [displayContent, content, message.role, notify, t])

  const saveEdit = useCallback((next) => {
    onSaveEdit?.(message.id, next)
  }, [onSaveEdit, message.id])

  const closeEdit = useCallback(() => onCancelEdit?.(message.id), [onCancelEdit, message.id])

  if (message.role === 'user') {
    return (
      <article
        className={cn('message', 'message-user', selecting && 'is-text-selectable', editing && 'is-editing', message.status === 'streaming' && 'is-streaming')}
        data-message-id={message.id}
      >
        <div className="message-body">
          {message.attachments?.length > 0 && (
            <div className="user-attachments">
              {message.attachments.map((attachment) => (
                <div className="user-attachment" key={attachment.fileId || attachment.name}>
                  <FileText size={12} strokeWidth={1.5} />
                  <span>{attachment.name || attachment.filename}</span>
                </div>
              ))}
            </div>
          )}
          {editing ? (
            <BubbleEditor initial={editableText} variant="user" onCancel={closeEdit} onSave={saveEdit} />
          ) : (
            content ? <div className="user-bubble ds-msg-selectable">{content}</div> : null
          )}
          {webSearched && !editing && (
            <div className="ds-web-badge">
              <Globe2 size={10} />
              {t('已联网检索')}
            </div>
          )}
          {!editing && (
            <div className="ds-msg-meta is-user">
              <EditedBadge message={message} />
              <VersionSwitcher message={message} onSwitchVersion={onSwitchVersion} />
              <span className="message-time ds-msg-time">{formatClock(message.createdAt)}</span>
            </div>
          )}
        </div>
      </article>
    )
  }

  const usage = message.usage
  const traceCount = work.tasks.length + work.commands.length + work.files.length
  const workTabs = message.mode === 'work' && traceCount > 0

  return (
    <article
      className={cn('message', 'message-ai', selecting && 'is-text-selectable', editing && 'is-editing', message.status === 'streaming' && 'is-streaming')}
      data-message-id={message.id}
    >
      <div className="message-body">
        {message.status === 'streaming' && message.webSearch && message.searchQuery ? (
          <div className="ds-web-searching">
            <Globe2 size={11} />
            <span>{t('正在联网搜索')}</span>
            <code>{message.searchQuery}</code>
          </div>
        ) : null}

        <ThinkingBox
          content={thinkingForDisplay}
          live={message.status === 'streaming' && !message.content}
          label={message.agentPhase === 'run' ? t('思考完了，正在动手') : (message.agentRound ? t('第 {n} 轮思考中', { n: message.agentRound }) : t('正在深度思考'))}
          defaultOpen={Boolean(message.generated)}
        />

        {message.status === 'streaming' && (message.agentRound || message.agentAction) && (
          <div className="agent-activity" data-phase={message.agentPhase || 'thinking'}>
            <span className="agent-activity-orb" />
            <span className="agent-activity-text">
              {message.agentPhase === 'run'
                ? t('正在执行')
                : t('第 {n} 轮 · 思考中', { n: message.agentRound || 1 })}
            </span>
            {message.agentPhase === 'run' && message.agentAction && (
              <code className="agent-activity-cmd">{message.agentAction}</code>
            )}
            {message.agentPhase === 'thinking' && (
              <span className="agent-activity-dots">
                <i /><i /><i />
              </span>
            )}
          </div>
        )}

        {workTabs && !editing && (
          <div className="message-view-tabs">
            <button type="button" className={cn(workView === 'result' && 'is-active')} onClick={() => setWorkView('result')}>{t('结果')}</button>
            <button type="button" className={cn(workView === 'trace' && 'is-active')} onClick={() => setWorkView('trace')}>
              {t('轨迹')}
              <span>{traceCount}</span>
            </button>
          </div>
        )}

        {!editing && traceCount > 0 && (!workTabs || workView === 'trace') && (
          <WorkTrace
            tasks={work.tasks}
            commands={work.commands}
            files={work.files}
            streaming={message.status === 'streaming'}
          />
        )}

        {editing ? (
          <BubbleEditor initial={editableText} variant="ai" onCancel={closeEdit} onSave={saveEdit} />
        ) : (
          <div className="ds-version-swap" key={`${message.id}-${swapKey}`}>
            {(!workTabs || workView === 'result') && (
              <>
                {displayContent ? <Markdown content={displayContent} highlight={message.status !== 'streaming'} notify={notify} /> : null}
                {arts.length > 0 && (
                  <div className="ds-art-list">
                    {arts.map((art) => <ArtCard key={art.id} spec={art.spec} raw={art.raw} />)}
                  </div>
                )}
              </>
            )}

            {message.status === 'stopped' && !displayContent && !message.thinking && (
              <div className="py-1 text-[11px] text-[var(--text-muted)]">{t('已停止生成')}</div>
            )}
            {message.status === 'streaming' && !displayContent && !message.thinking && !work.hasWork && (
              <div className="flex items-center gap-2 py-1 text-[11px] text-[var(--text-muted)]">
                <span className="thinking-dot" /><span className="thinking-dot" /><span className="thinking-dot" />
                <span className="ml-1">{t('正在组织回答')}</span>
              </div>
            )}
            {message.streamError && (
              <div className="stream-error">
                <span className="mt-[2px] block h-[5px] w-[5px] flex-none rounded-full bg-[#e28a8a]" />
                <span>{message.streamError}</span>
              </div>
            )}
            <ToolSteps steps={message.toolSteps} live={message.status === 'streaming'} />
            <SourceCard sources={sources} />
          </div>
        )}

        <div className="ds-msg-meta">
          <EditedBadge message={message} />
          <VersionSwitcher message={message} onSwitchVersion={onSwitchVersion} />
        </div>

        {(displayContent || work.hasWork) && !editing && (
          <div className="message-actions">
            <button type="button" className="message-action" title={t('复制回答')} onClick={copy}>
              {copied ? <CheckCheck size={13} /> : <Copy size={13} />}
            </button>
            {canRegenerate && (
              <button type="button" className="message-action" title={t('重新生成')} onClick={() => onRegenerate?.(sessionId)}>
                <RotateCcw size={13} />
              </button>
            )}
            <button
              type="button"
              className={cn('message-action', liked === 'up' && 'is-liked')}
              title={t('反馈：有帮助')}
              onClick={() => setLiked((value) => (value === 'up' ? null : 'up'))}
            >
              <ThumbsUp size={13} />
            </button>
            <button
              type="button"
              className={cn('message-action', liked === 'down' && 'is-liked')}
              title={t('反馈：需要改进')}
              onClick={() => setLiked((value) => (value === 'down' ? null : 'down'))}
            >
              <ThumbsDown size={13} />
            </button>
            <button type="button" className="message-action" title={t('分享')} onClick={() => onShare?.(message)}>
              <Share2 size={13} />
            </button>
            {usage && (
              <span
                className="message-token"
                title={`输入 ${usage.prompt_tokens || 0} · 输出 ${usage.completion_tokens || 0} · 缓存命中 ${usage.prompt_cache_hit_tokens || 0}`}
              >
                <TokenIcon size={11} />
                {t('本轮')} {formatTokenCount(usage.total_tokens)}
              </span>
            )}
            {isLast && !usage && <span className="message-token">{formatClock(message.createdAt)}</span>}
          </div>
        )}
      </div>
    </article>
  )
}


export { BubbleEditor, SourceCard, VersionSwitcher }
export default memo(Message)
