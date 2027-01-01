import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Check,
  Command,
  FileArchive,
  FileText,
  Image as ImageIcon,
  Loader2,
  Globe2,
  Mic,
  PlusCircle,
  Square,
  UploadCloud,
  X,
} from 'lucide-react'
import GlowGlass from './GlowGlass.jsx'
import ThinkIcon from './ThinkIcon.jsx'
import TokenIcon from './TokenIcon.jsx'
import { useClickOutside } from '../lib/hooks.js'
import { hasNativeBridge, hasSystemSpeech, onNativeEvent, setVoiceConfig, startVoiceInput, stopVoiceInput } from '../lib/native.js'
import { VOICE_DEFAULT, loadVoiceConfig, saveVoiceConfig, voiceEndpoint } from '../lib/storage.js'
import { cn } from '../lib/utils.js'
import { FREE_MODEL } from '../lib/freeapi.js'
import { fileExtension, isPlainTextUpload, validateFileForDeepSeek } from '../lib/api.js'
import { useI18n } from '../i18n/I18nContext.jsx'
import '../app-composer.css'

const COMMANDS = [
  { id: 'summary', label: '总结对话', hint: '提炼上下文与结论', promptKey: 'prompt.summary', prompt: '请总结我们之前对话的核心内容、已达成的结论，以及仍然待解决的问题。' },
  { id: 'code', label: '代码审查', hint: '检查问题并给出补丁', promptKey: 'prompt.code', prompt: '请审查下面这段代码或当前上下文中的实现，指出性能、可维护性和边界条件问题，并给出可直接使用的修改方案。\n\n' },
  { id: 'polish', label: '润色文字', hint: '更准确、更简洁', promptKey: 'prompt.polish', prompt: '请润色下面的文字，保持原意，让表达更准确、简洁、自然。直接给出修改后的版本。\n\n' },
  { id: 'translate', label: '翻译', hint: '中英互译', promptKey: 'prompt.translate', prompt: '请将下面的内容翻译成地道的英文；如果原文是英文，则翻译成中文。保留格式与代码。\n\n' },
  { id: 'plan', label: '拆解任务', hint: '生成执行计划', promptKey: 'prompt.plan', prompt: '请把下面的目标拆解成可执行的任务清单，标注依赖关系和验收标准，并给出第一步的具体操作。\n\n' },
]

function formatTokens(value) {
  const number = Number(value) || 0
  if (number >= 1000000) return `${(number / 1000000).toFixed(1)}m`
  if (number >= 1000) return `${(number / 1000).toFixed(number >= 10000 ? 0 : 1)}k`
  return String(number)
}

function formatSize(bytes) {
  if (!bytes) return ''
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`
  return `${Math.max(1, Math.round(bytes / 1024))}KB`
}

export default function Composer({
  sessionKey,
  onSend,
  onStop,
  streaming,
  onImport,
  notify,
  mode = 'chat',
  model = 'deepseek-flash',
  onModelChange,
  tokenTotals,
  freeQuota = null,
  apiModel = 'deepseek-flash',
  customModel = '',
}) {
  const { t } = useI18n()
  const [draft, setDraft] = useState('')
  const [lastApiModel, setLastApiModel] = useState(apiModel)
  const [deepThink, setDeepThink] = useState(false)
  const [webSearch, setWebSearch] = useState(false)
  const [attachOpen, setAttachOpen] = useState(false)
  const [listening, setListening] = useState(false)
  const [voiceSetupOpen, setVoiceSetupOpen] = useState(false)
  const [voiceKeyDraft, setVoiceKeyDraft] = useState('')
  const [voiceBaseDraft, setVoiceBaseDraft] = useState(VOICE_DEFAULT.baseUrl)
  const [attachments, setAttachments] = useState([])
  const [submitting, setSubmitting] = useState(false)
  const [focused, setFocused] = useState(false)
  const textareaRef = useRef(null)
  const fileRef = useRef(null)
  const recognitionRef = useRef(null)
  const nativeDraftRef = useRef('')
  const rootRef = useClickOutside(() => setAttachOpen(false))
  const previousSession = useRef(sessionKey)

  const slashOpen = draft.startsWith('/') && !draft.includes('\n')
  const slashQuery = slashOpen ? draft.slice(1).trim().toLowerCase() : ''
  const commands = slashOpen
    ? COMMANDS.filter((command) => !slashQuery || command.label.toLowerCase().includes(slashQuery) || command.id.includes(slashQuery))
    : []

  useEffect(() => {
    if (previousSession.current !== sessionKey) {
      previousSession.current = sessionKey
      setDraft('')
      setAttachOpen(false)
      setAttachments([])
    }
  }, [sessionKey])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 124)}px`
  }, [draft])

  useEffect(() => {
    return () => {
      try { recognitionRef.current?.stop() } catch { /* ignore */ }
    }
  }, [])

  const addFiles = (fileList) => {
    const incoming = Array.from(fileList || [])
    if (!incoming.length) return
    const errors = []
    const accepted = []
    for (const file of incoming) {
      const problem = validateFileForDeepSeek(file)
      if (problem) {
        errors.push(problem)
        continue
      }
      // 文本类文件直接本地读，16MB 以内都读（超出的会按 16 万字符截断并标注），
      // 避免「大文件被当成空消息」；真的超大文件再退回 Files API 上传解析。
      const localText = isPlainTextUpload(file) && file.size <= 16 * 1024 * 1024
      accepted.push({
        id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        name: file.name,
        size: file.size,
        type: file.type,
        ext: fileExtension(file.name),
        isText: localText,
        textPromise: localText ? file.text().catch(() => '') : null,
        textContent: undefined,
      })
    }
    if (accepted.length) {
      setAttachments((current) => [...current, ...accepted].slice(0, 5))
      if (model !== 'deepseek-flash') {
        onModelChange?.('deepseek-flash')
        notify?.('文件解析需要使用 DeepSeek Flash，已自动切换', 'info')
      }
    }
    if (errors.length) notify?.(errors[0], 'error', 4200)
    if (incoming.length + attachments.length > 5) notify?.('每次最多附加 5 个文件', 'info')
  }

  const removeAttachment = (id) => {
    setAttachments((current) => current.filter((item) => item.id !== id))
  }

  const submit = async () => {
    const text = draft.trim()
    if ((!text && !attachments.length) || streaming || submitting) return
    setSubmitting(true)
    try {
      const prepared = await Promise.all(attachments.map(async (item) => {
        let content = item.textContent
        if (item.isText && content === undefined) {
          try {
            content = item.textPromise ? await item.textPromise : await item.file.text()
          } catch {
            content = ''
          }
          if (content.length > 160000) {
            const head = 120000
            const tail = 30000
            content = `${content.slice(0, head)}\n\n[已省略中间 ${content.length - head - tail} 个字符，全文共 ${content.length} 字符]\n\n${content.slice(-tail)}`
          }
        }
        return { ...item, textContent: content }
      }))
      const accepted = await onSend(text, {
        deepThink,
        webSearch,
        attachments: prepared,
      })
      if (accepted) {
        setDraft('')
        setAttachments([])
        requestAnimationFrame(() => textareaRef.current?.focus())
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      if (event.nativeEvent?.isComposing) return
      if (slashOpen && commands.length) {
        event.preventDefault()
        setDraft(commands[0].prompt)
        return
      }
      event.preventDefault()
      submit()
    }
  }

  const startNativeVoice = () => {
    nativeDraftRef.current = ''
    if (startVoiceInput()) {
      setListening(true)
      return
    }
    notify?.('语音输入启动失败，可以改用键盘输入', 'info', 4200)
  }

  const saveVoiceKeyAndTalk = () => {
    const apiKey = voiceKeyDraft.trim()
    if (!apiKey) {
      notify?.('先粘贴一个语音转写 Key 吧', 'info')
      return
    }
    const baseUrl = (voiceBaseDraft || VOICE_DEFAULT.baseUrl).trim() || VOICE_DEFAULT.baseUrl
    saveVoiceConfig({ baseUrl, model: VOICE_DEFAULT.model, apiKey })
    try { window.dispatchEvent(new CustomEvent('dsc-voice-config')) } catch { /* ignore */ }
    setVoiceSetupOpen(false)
    // 让配置先推到原生桥，再开录。
    setTimeout(startNativeVoice, 40)
  }

  const toggleMic = () => {
    if (listening) {
      try { recognitionRef.current?.stop() } catch { /* ignore */ }
      stopVoiceInput()
      setListening(false)
      return
    }
    // Android 安装版：WebView 没有 Web Speech API，走原生通道。
    if (hasNativeBridge()) {
      const config = loadVoiceConfig()
      // 既没有系统识别服务、也没配在线转写，就在输入框上方让用户填一次 Key。
      if (!config.apiKey && !hasSystemSpeech()) {
        setVoiceKeyDraft('')
        setVoiceBaseDraft(config.baseUrl || VOICE_DEFAULT.baseUrl)
        setVoiceSetupOpen(true)
        return
      }
      startNativeVoice()
      return
    }
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) {
      notify?.('当前浏览器不支持语音输入，可以改用键盘输入', 'info')
      return
    }
    try {
      const recognition = new Recognition()
      recognition.lang = 'zh-CN'
      recognition.continuous = false
      recognition.interimResults = true
      recognition.onresult = (event) => {
        let text = ''
        for (let i = 0; i < event.results.length; i += 1) text += event.results[i][0].transcript
        setDraft((current) => (current ? `${current}${text}` : text))
      }
      recognition.onerror = () => {
        setListening(false)
        notify?.('语音识别没有获得授权，或当前环境不可用', 'error')
      }
      recognition.onend = () => setListening(false)
      recognition.start()
      recognitionRef.current = recognition
      setListening(true)
    } catch {
      notify?.('无法启动语音识别', 'error')
    }
  }

  // 语音转写配置同步给原生层（改了设置页里的 Key 不用重启 App）。
  useEffect(() => {
    const push = () => {
      if (!hasNativeBridge()) return
      const config = loadVoiceConfig()
      if (!config.apiKey) { setVoiceConfig({ endpoint: '', apiKey: '', model: '' }); return }
      setVoiceConfig({ endpoint: voiceEndpoint(config.baseUrl), apiKey: config.apiKey, model: config.model })
    }
    push()
    const handler = () => push()
    window.addEventListener('dsc-voice-config', handler)
    window.addEventListener('storage', handler)
    return () => {
      window.removeEventListener('dsc-voice-config', handler)
      window.removeEventListener('storage', handler)
    }
  }, [])

  useEffect(() => onNativeEvent((payload) => {
    if (!payload?.type?.startsWith('voice-')) return
    if (payload.type === 'voice-info') {
      if (payload.text === 'permission-request') notify?.('正在请求录音权限，点「允许」就能说话啦', 'info', 3600)
      else if (payload.text === 'recording') notify?.('正在录音，再点一次麦克风结束', 'info', 3000)
      else if (payload.text === 'transcribing') notify?.('正在转成文字…', 'info', 2600)
      else if (payload.text === 'system-panel') notify?.('打开系统语音面板，说完就回来自动填', 'info', 3000)
      return
    }
    if (payload.type === 'voice-partial' || payload.type === 'voice-result') {
      const text = payload.text || ''
      if (text) {
        const merged = nativeDraftRef.current ? `${nativeDraftRef.current}${text}` : text
        nativeDraftRef.current = merged
        setDraft(merged)
      }
      if (payload.type === 'voice-result') setListening(false)
      return
    }
    if (payload.type === 'voice-error') {
      setListening(false)
      const reason = payload.text || ''
      if (reason === 'permission') notify?.('麦克风权限被拒绝了，请到系统设置里允许 DeepSleep 录音', 'error', 4200)
      else if (reason === 'unavailable') notify?.('这台设备没有可用的语音识别服务，可以先安装「Google 语音服务」或系统语音助手', 'error', 4200)
      else if (reason === 'cancel') notify?.('已取消语音输入', 'info')
      else if (reason === 'empty' || reason === 'code:7') notify?.('没听清，再说一次试试', 'info')
      else if (reason === 'code:6') notify?.('没听到声音，靠近麦克风再说一次', 'info')
      else if (reason === 'code:5') notify?.('系统语音服务在忙，等一会儿再试', 'info')
      else if (reason === 'code:2' || reason === 'code:1' || reason === 'code:3') notify?.('网络不给力，语音识别需要联网', 'error', 3600)
      else if (reason === 'key-invalid') notify?.('语音转写的 Key 不对，去「设置 → 语音输入」里检查一下', 'error', 4600)
      else if (reason === 'key-forbidden') notify?.('语音转写 Key 没权限或余额不足', 'error', 4600)
      else if (reason === 'endpoint-404') notify?.('语音转写地址不对，应该填到 /v1 那一级', 'error', 4600)
      else if (reason === 'rate-limit') notify?.('语音转写太频繁了，缓一下再试', 'info')
      else if (reason.startsWith('asr:') || reason.startsWith('record:')) notify?.(`语音转写失败：${reason.slice(reason.indexOf(':') + 1)}`, 'error', 4200)
      else notify?.(`语音识别失败（${reason}），请重试`, 'error')
    }
  }), [notify])

  const openFilePicker = () => {
    setAttachOpen(false)
    fileRef.current?.click()
  }

  const toggleWebSearch = () => {
    const next = !webSearch
    setWebSearch(next)
    if (next && model === 'deepseek-v4-pro') {
      onModelChange?.('deepseek-flash')
      notify?.(t('联网搜索由 DeepSeek Flash 执行，已切换模型'), 'info', 2600)
    }
  }

  const chooseModel = (next) => {
    if (next === 'deepseek-v4-pro' && attachments.length) {
      notify?.('已附加文件，文件解析需要使用 Flash', 'info')
      return
    }
    if (next !== FREE_MODEL) setLastApiModel(next)
    onModelChange?.(next)
  }

  const freeMode = model === FREE_MODEL
  const apiActive = !freeMode
  const quotaLeft = Number(freeQuota?.remaining)
  const showQuota = freeMode && Number.isFinite(quotaLeft) && quotaLeft <= 5

  return (
    <div className={cn('composer-dock', focused && 'is-focused')} ref={rootRef}>
      <div className="composer-max">
        {voiceSetupOpen && (
          <div className="popover voice-setup">
            <div className="voice-setup-head">
              <Mic size={14} strokeWidth={1.6} />
              <span>{t('语音输入')}</span>
              <button type="button" className="voice-setup-close" onClick={() => setVoiceSetupOpen(false)} aria-label={t('关闭')}>
                <X size={13} />
              </button>
            </div>
            <p className="voice-setup-hint">
              {t('这台手机没有系统语音识别。填一次语音转写 Key（OpenAI 兼容接口，只存本机），以后点麦克风就能直接说话。')}
            </p>
            <input
              className="voice-setup-input"
              type="password"
              value={voiceKeyDraft}
              onChange={(event) => setVoiceKeyDraft(event.target.value)}
              placeholder={t('语音转写 API Key')}
              autoComplete="off"
              spellCheck={false}
            />
            <input
              className="voice-setup-input"
              value={voiceBaseDraft}
              onChange={(event) => setVoiceBaseDraft(event.target.value)}
              placeholder={VOICE_DEFAULT.baseUrl}
              spellCheck={false}
            />
            <div className="voice-setup-actions">
              <button type="button" className="voice-setup-skip" onClick={() => { setVoiceSetupOpen(false); notify?.('那先用键盘聊，想开语音再点麦克风', 'info') }}>
                {t('先不用')}
              </button>
              <button type="button" className="voice-setup-go" onClick={saveVoiceKeyAndTalk}>
                {t('保存并说话')}
              </button>
            </div>
          </div>
        )}
        {attachOpen && (
          <div className="popover attach-popover">
            <button type="button" className="menu-item" onClick={openFilePicker}>
              <UploadCloud size={14} strokeWidth={1.5} />{t('上传文件')}
            </button>
            <button type="button" className="menu-item" onClick={() => { setAttachOpen(false); onImport?.() }}>
              <FileArchive size={14} strokeWidth={1.5} />{t('导入对话 ZIP')}
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setAttachOpen(false)
                setDraft((current) => (current ? current : '/'))
                requestAnimationFrame(() => textareaRef.current?.focus())
              }}
            >
              <Command size={14} strokeWidth={1.5} />{t('指令')}
            </button>
            <div className="menu-separator" />
            <button
              type="button"
              className={cn('menu-item', webSearch && 'is-active')}
              onClick={() => { toggleWebSearch(); setAttachOpen(false) }}
            >
              <Globe2 size={14} strokeWidth={1.5} />
              {t('联网搜索')}
              {webSearch && <span className="ml-auto text-[9px] text-[var(--selected-text)]">{t('已开启')}</span>}
            </button>
          </div>
        )}

        {slashOpen && (
          <div className="popover slash-menu">
            <div className="menu-label">{t('指令')}</div>
            {commands.length ? commands.map((command) => (
              <button
                type="button"
                key={command.id}
                className="slash-item"
                onClick={() => {
                  setDraft(t(command.promptKey || command.prompt))
                  requestAnimationFrame(() => textareaRef.current?.focus())
                }}
              >
                <span className="slash-command">/{command.id}</span>
                <span className="slash-label">{t(command.label)}</span>
                <span className="slash-hint">{t(command.hint)}</span>
              </button>
            )) : (
              <div className="px-3 py-2 text-[10.5px] text-[var(--text-muted)]">{t('没有匹配的指令')}</div>
            )}
          </div>
        )}

        <GlowGlass className={cn('composer-glow', focused && 'is-focused')} strong>
          <div className="composer-liquid" aria-hidden="true">
            <span className="composer-liquid-refract" />
            <span className="composer-liquid-sheen" />
          </div>
          <div className="composer-inner">
            {attachments.length > 0 && (
              <div className="composer-attachments">
                {attachments.map((item) => (
                  <div className="attachment-chip" key={item.id}>
                    <span className="attachment-icon">
                      {item.type.startsWith('image/') ? <ImageIcon size={13} /> : <FileText size={13} />}
                    </span>
                    <span className="min-w-0">
                      <span className="attachment-name">{item.name}</span>
                      <span className="attachment-size">{formatSize(item.size)}</span>
                    </span>
                    <button type="button" onClick={() => removeAttachment(item.id)} aria-label={`移除 ${item.name}`}>
                      <X size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {showQuota && (
              <div className="free-quota-hint" role="status">
                <span className="free-quota-dot" />
                {quotaLeft > 0
                  ? t('今日免费额度剩 {n} 次', { n: quotaLeft })
                  : t('今日免费额度已用完')}
              </div>
            )}

            <textarea
              ref={textareaRef}
              className="composer-textarea"
              value={draft}
              rows={1}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={mode === 'work' ? t('描述任务，生成计划与文件') : t('发消息或按住说话')}
              aria-label="输入消息"
            />

            <div className="composer-footer">
              <div className="composer-tools">
                <div className="model-seg is-mode" role="group" aria-label={t('免费 / API')}>
                  <span className={cn('model-seg-thumb', apiActive && 'is-pro')} aria-hidden="true" />
                  <button
                    type="button"
                    className={cn(freeMode && 'is-active')}
                    onClick={() => chooseModel(FREE_MODEL)}
                    title={t('免费体验：每天 20 次，走公共接口池')}
                  >
                    Free
                  </button>
                  <button
                    type="button"
                    className={cn(apiActive && 'is-active')}
                    onClick={() => chooseModel(lastApiModel)}
                    title={t('使用自己的 API Key，不限次数')}
                  >
                    API
                  </button>
                </div>
                {apiActive && (
                  <div className={cn('model-seg is-sub', attachments.length > 0 && 'is-file-mode')} role="group" aria-label="切换模型">
                    <span className={cn('model-seg-thumb', model === 'deepseek-v4-pro' && 'is-pro')} aria-hidden="true" />
                    <button
                      type="button"
                      className={cn(model === 'deepseek-flash' && 'is-active')}
                      onClick={() => chooseModel('deepseek-flash')}
                      title={`${t('DeepSeek Flash')} · ${t('支持文件解析')}`}
                    >
                      Flash
                    </button>
                    <button
                      type="button"
                      className={cn(model === 'deepseek-v4-pro' && 'is-active')}
                      onClick={() => chooseModel('deepseek-v4-pro')}
                      title={`${t('DeepSeek V4 Pro')} · ${t('复杂推理与写作')}`}
                    >
                      V4
                    </button>
                    {customModel && (
                      <button
                        type="button"
                        className={cn(model === 'custom' && 'is-active')}
                        onClick={() => chooseModel('custom')}
                        title={`${customModel} · ${t('自定义 / 本地模型')}`}
                      >
                        {t('自定义')}
                      </button>
                    )}
                  </div>
                )}
                {!freeMode && <button
                  type="button"
                  className={cn('tool-pill', deepThink && 'is-active')}
                  aria-pressed={deepThink}
                  onClick={() => setDeepThink((value) => !value)}
                  title={t('深度思考')}
                >
                  <ThinkIcon size={12} />
                  <span className="tool-pill-label">{t('深度思考')}</span>
                </button>}
                {!freeMode && <button
                  type="button"
                  className={cn('tool-pill', webSearch && 'is-active')}
                  aria-pressed={webSearch}
                  onClick={toggleWebSearch}
                  title={t('联网搜索：会让模型自己决定搜不搜，回答里带来源')}
                >
                  <Globe2 size={12} strokeWidth={1.7} />
                  <span className="tool-pill-label">{t('联网搜索')}</span>
                </button>}
              </div>

              <div className="composer-right">
                <button
                  type="button"
                  className={cn('composer-icon', attachOpen && 'bg-[var(--glass-hover)] text-[var(--text-primary)]')}
                  title={t('更多功能')}
                  aria-label={t('更多功能')}
                  onClick={() => setAttachOpen((value) => !value)}
                >
                  <PlusCircle size={17} strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  className={cn('composer-icon', listening && 'text-[#7e9aff]')}
                  title={listening ? t('停止语音输入') : t('语音输入')}
                  aria-label={listening ? t('停止语音输入') : t('语音输入')}
                  onClick={toggleMic}
                >
                  <Mic size={16} strokeWidth={1.5} className={listening ? 'animate-pulse' : ''} />
                </button>
                {streaming ? (
                  <button type="button" className="send-button is-stop" title="停止生成" aria-label="停止生成" onClick={onStop}>
                    <Square size={10} fill="currentColor" />
                  </button>
                ) : (draft.trim() || attachments.length || submitting) ? (
                  <button
                    type="button"
                    className="send-button is-liquid"
                    title={t('发送')}
                    aria-label={t('发送')}
                    onClick={submit}
                    disabled={submitting}
                  >
                    {submitting ? <Loader2 size={14} className="animate-spin" /> : <ArrowUp size={16} strokeWidth={2.2} />}
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </GlowGlass>

        <div className="composer-token-line">
          <span className="composer-token-primary"><TokenIcon size={12} />{t('总计')} {formatTokens(tokenTotals?.total)}</span>
          <span>{t('输入')} {formatTokens(tokenTotals?.input)}</span>
          <span>{t('输出')} {formatTokens(tokenTotals?.output)}</span>
          <span>{t('缓存命中')} {formatTokens(tokenTotals?.cacheHit)}</span>
          <span>{t('上下文')} {formatTokens(tokenTotals?.context)} / 128k</span>
        </div>
        <div className="composer-context-track" aria-hidden="true">
          <span style={{ width: `${Math.min(100, ((tokenTotals?.context || 0) / 131072) * 100)}%` }} />
        </div>
        <div className="composer-note">
          {freeMode
            ? <span>{t('公益节点存在延迟和隐私风险，重要对话请使用自有 API Key')}</span>
            : <span>{t('回答由 AI 生成，仅供参考')}</span>}
        </div>

        <input
          ref={fileRef}
          type="file"
          multiple
          className="hidden"
          onChange={(event) => {
            addFiles(event.target.files)
            event.target.value = ''
          }}
        />
      </div>
    </div>
  )
}
