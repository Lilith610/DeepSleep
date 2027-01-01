import React, { useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  Database,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  File,
  FileArchive,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
  FolderOpen,
  Github,
  GitFork,
  Star,
  Image as ImageIcon,
  Info,
  KeyRound,
  Languages,
  Loader2,
  LockKeyhole,
  Monitor,
  Moon,
  MessageCircle,
  Pencil,
  Music2,
  RefreshCw,
  ShieldCheck,
  Sun,
  Trash2,
  UploadCloud,
  Wallet,
  UserPlus,
  Users,
  Wifi,
  X,
} from 'lucide-react'
import BrandMark from './BrandMark.jsx'
import SegmentedControl from './SegmentedControl.jsx'
import GenSettings from './GenSettings.jsx'
import { clearAvatar, loadAvatar, openExternal, qqFriendUrl, qqGroupUrl, readAvatarFile, saveAvatar, QQ_DEVELOPER, QQ_GROUP } from '../lib/avatar.js'
import { fetchBalance, testConnection } from '../lib/api.js'
import { applyGlassBlur, getGlassBlur, GLASS_MAX, GLASS_MIN } from '../lib/glass.js'
import { useEscape } from '../lib/hooks.js'
import { LANGUAGES, useI18n } from '../i18n/I18nContext.jsx'
import { useAccountName } from '../lib/account.js'
import { getBotFloatEnabled, getIslandEnabled, hasNativeUI, setIslandEnabled as persistIslandEnabled, setBotFloatEnabled as persistBotFloatEnabled } from '../lib/nativeui.js'
import FreeTrialPanel from './FreeTrialPanel.jsx'
import { MASCOT_MODEL_MAX, inspectLive2DZip, readMascotFile, saveMascotModel, useMascotConfig } from '../lib/mascot.js'
import { THEME_OPTIONS, useTheme } from '../theme/ThemeContext.jsx'
import {
  appDirPath,
  checkRoot,
  getDeviceSnapshot,
  getNativeStatus,
  hasNativeBridge,
  onNativeEvent,
  openAccessibilitySettings,
  openAppDir,
  openShizukuApp,
  requestShizuku,
  requestStorageAccess,
} from '../lib/native.js'
import { formatBytes, listWorkspace, readWorkspaceFile, removeWorkspaceFile } from '../lib/workspace.js'
import { APP_VERSION, FORK_URL, RELEASES_URL, REPO_URL, STAR_URL, checkForUpdate, formatSize } from '../lib/update.js'
import { cn, formatShortDate } from '../lib/utils.js'
import '../app-settings.css'

const THEME_ICONS = { dark: Moon, light: Sun, system: Monitor, custom: ImageIcon }
const DSHA_URL = 'https://github.com/DSH-APP/DSHA'
const RECHARGE_URL = 'https://platform.deepseek.com/top_up'

const WORK_IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif', 'heic', 'ico'])
const WORK_VIDEO_EXT = new Set(['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', '3gp'])
const WORK_ARCHIVE_EXT = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'])
const WORK_CODE_EXT = new Set([
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'css', 'scss', 'less', 'html', 'htm', 'vue', 'svelte',
  'py', 'java', 'c', 'cpp', 'cc', 'h', 'hpp', 'go', 'rs', 'php', 'rb', 'sql', 'sh', 'bash',
  'zsh', 'bat', 'ps1', 'kt', 'kts', 'swift', 'dart', 'lua', 'r', 'scala', 'json', 'jsonc',
  'yaml', 'yml', 'toml', 'xml', 'graphql', 'proto',
])
const WORK_TEXT_EXT = new Set([
  'txt', 'md', 'markdown', 'csv', 'log', 'ini', 'cfg', 'conf', 'env', 'tex', 'gitignore',
  'dockerignore', 'lock',
])
const WORK_KIND_ICONS = {
  image: FileImage,
  video: FileVideo,
  archive: FileArchive,
  code: FileCode2,
  text: FileText,
  file: File,
}

function workFileExt(name = '') {
  const parts = String(name).toLowerCase().split('.')
  return parts.length > 1 ? parts.pop() : ''
}

function workFileKind(name) {
  const ext = workFileExt(name)
  if (WORK_IMAGE_EXT.has(ext)) return 'image'
  if (WORK_VIDEO_EXT.has(ext)) return 'video'
  if (WORK_ARCHIVE_EXT.has(ext)) return 'archive'
  if (WORK_CODE_EXT.has(ext)) return 'code'
  if (WORK_TEXT_EXT.has(ext)) return 'text'
  return 'file'
}

function isPreviewableWorkFile(name) {
  const kind = workFileKind(name)
  return kind === 'code' || kind === 'text'
}

function formatWorkTime(value, t) {
  const time = Number(value) || 0
  if (!time) return '—'
  const diff = Date.now() - time
  if (diff < 0) return t('刚刚')
  if (diff < 60 * 1000) return t('刚刚')
  if (diff < 60 * 60 * 1000) return t('{n} 分钟前', { n: Math.max(1, Math.floor(diff / 60000)) })
  if (diff < 24 * 60 * 60 * 1000) return t('{n} 小时前', { n: Math.max(1, Math.floor(diff / 3600000)) })
  if (diff < 48 * 60 * 60 * 1000) return t('昨天')
  return formatShortDate(time)
}

function StatusLine({ status, text }) {
  if (!status) return null
  return (
    <div className={cn(
      'mt-2 flex items-start gap-1.5 text-[10px] leading-relaxed',
      status === 'success' ? 'text-[#4fbd8b]' : status === 'error' ? 'text-[#d98989]' : 'text-[var(--text-muted)]',
    )}>
      {status === 'loading' && <Loader2 size={11} className="mt-[1px] animate-spin" />}
      {status === 'success' && <Check size={11} className="mt-[1px]" />}
      {status === 'error' && <X size={11} className="mt-[1px]" />}
      <span>{text}</span>
    </div>
  )
}

function formatGb(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value <= 0) return '—'
  return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`
}

export default function SettingsPage({
  open,
  onClose,
  apiConfig,
  onSaveApiConfig,
  sessions,
  onImportFile,
  onClearAll,
  notify,
  onOpenMusic,
  onOpenBot,
  showHiddenSessions = false,
  onToggleHiddenSessions,
}) {
  const { mode, setMode, customImage, setCustomImage, clearCustomImage } = useTheme()
  const { language, setLanguage, t } = useI18n()
  const [key, setKey] = useState(apiConfig.apiKey || '')
  const [baseUrl, setBaseUrl] = useState(apiConfig.baseUrl || 'https://api.deepseek.com')
  const [customModel, setCustomModel] = useState(apiConfig.customModel || '')
  const [remember, setRemember] = useState(apiConfig.remember !== false)
  const [showKey, setShowKey] = useState(false)
  const [islandEnabled, setIslandEnabledState] = useState(() => getIslandEnabled())
  const [botFloatEnabled, setBotFloatEnabledState] = useState(() => getBotFloatEnabled())
  const [glassBlur, setGlassBlur] = useState(getGlassBlur)
  const [avatar, setAvatar] = useState(loadAvatar)
  const avatarInputRef = useRef(null)
  const [accountName, setAccountName] = useAccountName()
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const [balance, setBalance] = useState({ status: 'idle', data: null, error: '' })
  const [mascot, updateMascot] = useMascotConfig()
  const [mascotBusy, setMascotBusy] = useState(false)
  const mascotInputRef = useRef(null)
  const mascotModelRef = useRef(null)

  const handleAvatarPick = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const dataUrl = await readAvatarFile(file)
      saveAvatar(dataUrl)
      setAvatar(dataUrl)
      window.dispatchEvent(new Event('dsc-avatar-changed'))
      notify?.(t('头像已更新'), 'success')
    } catch (error) {
      notify?.(error.message || t('头像处理失败'), 'error')
    }
  }

  const handleMascotPick = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setMascotBusy(true)
    try {
      const dataUrl = await readMascotFile(file)
      updateMascot({ mode: 'image', customSrc: dataUrl, customName: file.name || '' })
      notify?.(t('看板娘已更换'), 'success')
    } catch (error) {
      notify?.(error.message || t('看板娘导入失败'), 'error', 4200)
    } finally {
      setMascotBusy(false)
    }
  }

  const handleMascotModelPick = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!/\.zip$/i.test(file.name)) {
      notify?.(t('请选择 .zip 格式的 Live2D 模型包'), 'error', 4200)
      return
    }
    if (file.size > MASCOT_MODEL_MAX) {
      notify?.(t('模型包太大了，请控制在 24MB 以内'), 'error', 4200)
      return
    }
    setMascotBusy(true)
    try {
      const buffer = await file.arrayBuffer()
      const check = await inspectLive2DZip(buffer)
      if (!check.ok) {
        notify?.(t('这不是可用的 Live2D 模型包：{reason}。请换一个 Cubism 3/4 模型 zip 重新上传', { reason: check.reason }), 'error', 6000)
        return
      }
      const ok = await saveMascotModel(buffer, file.name)
      if (!ok) throw new Error(t('模型保存失败，可能是本机空间不足'))
      updateMascot({ mode: 'custom', customModel: file.name })
      notify?.(t('自定义 Live2D 模型已启用'), 'success')
    } catch (error) {
      notify?.(error.message || t('模型导入失败'), 'error', 4200)
    } finally {
      setMascotBusy(false)
    }
  }

  const useOfficialMascot = () => {
    updateMascot({ mode: 'official' })
    notify?.(t('已切回官方形象'), 'info')
  }

  const openQq = (url, id) => {
    const result = openExternal(url)
    if (result === 'fail') {
      try { navigator.clipboard?.writeText(id) } catch { /* ignore */ }
      notify?.(t('没有找到 QQ，已复制号码：{id}', { id }), 'info', 4000)
    }
  }

  const handleCheckUpdate = async () => {
    if (updateState.status === 'checking') return
    setUpdateState({ status: 'checking', info: null, error: '' })
    try {
      const info = await checkForUpdate()
      setUpdateState({ status: 'done', info, error: '' })
    } catch (error) {
      setUpdateState({ status: 'error', info: null, error: error.message || 'failed' })
    }
  }

  const handleOpenDownload = (url) => {
    const result = openExternal(url)
    if (result === 'fail') {
      try { navigator.clipboard?.writeText(url) } catch { /* ignore */ }
      notify?.(t('链接已复制，可以粘贴到浏览器下载'), 'info', 3000)
    }
  }

  const handleJoinGroup = () => openQq(qqGroupUrl(), QQ_GROUP)
  const handleAddFriend = () => openQq(qqFriendUrl(), QQ_DEVELOPER)

  const removeAvatar = () => {
    clearAvatar()
    setAvatar('')
    window.dispatchEvent(new Event('dsc-avatar-changed'))
    notify?.(t('已恢复默认头像'), 'info')
  }
  const [testState, setTestState] = useState(null)
  const [testMessage, setTestMessage] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [native, setNative] = useState(() => getNativeStatus())
  const [nativeBusy, setNativeBusy] = useState('')
  const [snapshot, setSnapshot] = useState(null)
  const [snapshotState, setSnapshotState] = useState('idle')
  const [snapshotError, setSnapshotError] = useState('')
  const [workspace, setWorkspace] = useState({ loading: false, loaded: false, root: '', files: [], error: '' })
  const [preview, setPreview] = useState(null)
  const [updateState, setUpdateState] = useState({ status: 'idle', info: null, error: '' })
  const nativeReady = hasNativeBridge()
  const importRef = useRef(null)
  const backgroundRef = useRef(null)
  const timersRef = useRef([])

  const later = (callback, delay) => {
    const id = window.setTimeout(callback, delay)
    timersRef.current.push(id)
    return id
  }

  const loadWorkspace = () => {
    setWorkspace((current) => ({ ...current, loading: true, error: '' }))
    later(() => {
      try {
        const result = listWorkspace()
        setWorkspace({
          loading: false,
          loaded: true,
          root: result?.root || '',
          files: Array.isArray(result?.files) ? result.files.filter((file) => file && !file.isDir) : [],
          error: result?.ok === false
            ? (result.error === 'NO_BRIDGE' ? t('仅在 Android 安装版可用') : (result.error || t('读取工作目录失败')))
            : '',
        })
      } catch {
        setWorkspace({ loading: false, loaded: true, root: '', files: [], error: t('读取工作目录失败') })
      }
    }, 20)
  }

  useEffect(() => {
    if (open) loadWorkspace()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => () => {
    timersRef.current.forEach((id) => window.clearTimeout(id))
    timersRef.current = []
  }, [])

  useEffect(() => {
    if (!open || !nativeReady) return undefined
    try { setNative(getNativeStatus()) } catch { /* 桥接状态读取失败时保留旧值 */ }
    const handler = (payload) => {
      try {
        const event = typeof payload === 'string' ? JSON.parse(payload) : payload
        if (event.type === 'status' || event.type === 'root-check' || event.type === 'shizuku-permission') {
          setNative((current) => ({ ...current, ...event, available: true }))
        }
      } catch { /* ignore */ }
    }
    return onNativeEvent(handler)
  }, [open, nativeReady])

  useEffect(() => {
    if (!open || !nativeReady) return undefined
    const refresh = () => {
      try { setNative(getNativeStatus()) } catch { /* ignore */ }
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [open, nativeReady])

  useEscape(onClose, open)

  useEffect(() => {
    if (!open) {
      setPreview(null)
      return
    }
    setKey(apiConfig.apiKey || '')
    setBaseUrl(apiConfig.baseUrl || 'https://api.deepseek.com')
    setCustomModel(apiConfig.customModel || '')
    setRemember(apiConfig.remember !== false)
    setShowKey(false)
    setIslandEnabledState(getIslandEnabled())
    setBotFloatEnabledState(getBotFloatEnabled())
    setTestState(null)
    setTestMessage('')
    setConfirmClear(false)
  }, [open, apiConfig])

  useEffect(() => {
    if (!open) return
    if (apiConfig.apiKey && /deepseek/i.test(String(apiConfig.baseUrl))) loadBalance(apiConfig.apiKey, apiConfig.baseUrl)
    else setBalance({ status: 'idle', data: null, error: '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, apiConfig.apiKey, apiConfig.baseUrl])

  if (!open) return null

  const messageCount = sessions.reduce((count, session) => count + (session.messages?.length || 0), 0)
  const importCount = sessions.filter((session) => session.imported).length

  const balanceData = balance.data
  const spent = balanceData
    ? Math.max(0, (Number(balanceData.toppedUp) || 0) + (Number(balanceData.granted) || 0) - (Number(balanceData.total) || 0))
    : 0
  const money = (value) => {
    const amount = Number(value) || 0
    const currency = balanceData?.currency || 'CNY'
    const symbol = currency === 'CNY' ? '¥' : (currency === 'USD' ? '$' : '')
    return `${symbol}${amount.toFixed(2)}${symbol ? '' : ` ${currency}`}`
  }

  const loadBalance = async (apiKey = apiConfig.apiKey, url = apiConfig.baseUrl) => {
    const token = String(apiKey || '').trim()
    if (!token) {
      setBalance({ status: 'idle', data: null, error: '' })
      return
    }
    setBalance((current) => ({ ...current, status: 'loading', error: '' }))
    try {
      const data = await fetchBalance({ apiKey: token, baseUrl: url })
      setBalance({ status: 'ready', data, error: '' })
    } catch (error) {
      setBalance({ status: 'error', data: null, error: error.message || t('余额读取失败') })
    }
  }

  const commitName = () => {
    const next = setAccountName(nameDraft)
    setEditingName(false)
    if (next !== accountName) notify?.(t('昵称已更新'), 'success')
  }

  const save = () => {
    const normalized = baseUrl.trim().replace(/\/+$/, '')
    if (!/^https?:\/\/.+/i.test(normalized)) {
      setTestState('error')
      setTestMessage(t('Base URL 需要以 http:// 或 https:// 开头'))
      return
    }
    onSaveApiConfig({ apiKey: key.trim(), baseUrl: normalized, customModel: customModel.trim(), remember })
    notify?.(t('API 设置已保存'), 'success')
    if (key.trim() && /deepseek/i.test(normalized)) loadBalance(key.trim(), normalized)
  }

  const test = async () => {
    setTestState('loading')
    setTestMessage(t('正在连接 DeepSeek API…'))
    try {
      const models = await testConnection({ apiKey: key.trim(), baseUrl })
      const names = models.map((model) => model.id).filter(Boolean)
      setTestState('success')
      setTestMessage(names.length ? `连接成功，可用模型：${names.slice(0, 6).join('、')}` : '连接成功')
    } catch (error) {
      setTestState('error')
      setTestMessage(error.message || '连接失败，请检查网络与配置')
    }
  }

  const chooseTheme = (id) => {
    setMode(id)
    if (id === 'custom' && !customImage) backgroundRef.current?.click()
  }

  const uploadBackground = async (file) => {
    if (!file) return
    setUploadingImage(true)
    try {
      await setCustomImage(file)
      notify?.(t('背景图已应用'), 'success')
    } catch (error) {
      notify?.(error.message || t('背景图处理失败'), 'error')
    } finally {
      setUploadingImage(false)
    }
  }

  const refreshNative = (delay = 800) => {
    later(() => {
      try { setNative(getNativeStatus()) } catch { /* ignore */ }
      setNativeBusy('')
    }, delay)
  }

  const runNativeAction = (kind) => {
    if (!nativeReady) {
      notify?.(t('仅在 Android 安装版可用'), 'info')
      return
    }
    if (nativeBusy) return
    setNativeBusy(kind)
    try {
      if (kind === 'storage') requestStorageAccess()
      else if (kind === 'shizuku') requestShizuku()
      else if (kind === 'a11y') {
        if (!openAccessibilitySettings()) throw new Error('NO_BRIDGE')
        notify?.(t('在列表里找到「DeepSleep AI 操控」把开关打开，回来这里状态会自动刷新'), 'info', 5200)
      } else checkRoot()
      notify?.(t('已发起授权请求，请在系统弹窗中确认'), 'info')
      refreshNative(900)
    } catch {
      setNativeBusy('')
      notify?.(t('操作失败，当前环境不可用'), 'error')
    }
  }

  const loadSnapshot = () => {
    if (!nativeReady) {
      notify?.(t('仅在 Android 安装版可用'), 'info')
      return
    }
    if (snapshotState === 'loading') return
    setSnapshotState('loading')
    setSnapshotError('')
    later(() => {
      try {
        const data = getDeviceSnapshot()
        if (data && data.ok) {
          setSnapshot(data)
          setSnapshotState('ready')
        } else {
          setSnapshot(null)
          setSnapshotState('error')
          setSnapshotError(t('未能读取设备信息，请确认已授权 Shizuku / Root，且当前为 Android 安装版。'))
        }
      } catch {
        setSnapshot(null)
        setSnapshotState('error')
        setSnapshotError(t('未能读取设备信息，请确认已授权 Shizuku / Root，且当前为 Android 安装版。'))
      }
    }, 40)
  }

  const closePreview = () => setPreview(null)

  const openWorkspaceItem = (file) => {
    if (!file || file.isDir) return
    const kind = workFileKind(file.name)
    if (kind === 'image') {
      notify?.(t('图片请用系统文件管理器打开'), 'info')
      return
    }
    if (kind === 'video') {
      notify?.(t('视频请用系统文件管理器打开'), 'info')
      return
    }
    if (!isPreviewableWorkFile(file.name)) {
      notify?.(t('该文件暂不支持预览，请用系统文件管理器打开'), 'info')
      return
    }
    setPreview({ open: true, name: file.name, path: file.path, loading: true, content: '', error: '' })
    later(() => {
      try {
        const result = readWorkspaceFile(file.path)
        setPreview((current) => {
          if (!current || current.path !== file.path) return current
          if (result?.ok) return { ...current, loading: false, content: result.content || '' }
          return { ...current, loading: false, error: result?.error || t('读取失败') }
        })
      } catch {
        setPreview((current) => (current && current.path === file.path ? { ...current, loading: false, error: t('读取失败') } : current))
      }
    }, 30)
  }

  const copyWorkspaceContent = async () => {
    if (!preview?.content) return
    try {
      await navigator.clipboard.writeText(preview.content)
      notify?.(t('内容已复制'), 'success')
    } catch {
      notify?.(t('复制失败，请手动选择文字复制'), 'error')
    }
  }

  const deleteWorkspaceItem = (file) => {
    if (!file) return
    if (!window.confirm(t('删除「{name}」？此操作不可撤销。', { name: file.name }))) return
    try {
      const result = removeWorkspaceFile(file.path)
      if (result?.ok) {
        if (preview?.path === file.path) setPreview(null)
        notify?.(t('文件已删除'), 'success')
        loadWorkspace()
      } else {
        notify?.(result?.error === 'NO_BRIDGE' ? t('仅在 Android 安装版可用') : (result?.error || t('删除失败')), 'error')
      }
    } catch {
      notify?.(t('删除失败'), 'error')
    }
  }

  const openWorkspaceDir = () => {
    if (!nativeReady) {
      notify?.(t('仅在 Android 安装版可用'), 'info')
      return
    }
    try {
      if (!openAppDir()) notify?.(t('当前环境无法打开目录'), 'error')
    } catch {
      notify?.(t('当前环境无法打开目录'), 'error')
    }
  }

  const workspacePath = nativeReady
    ? (workspace.root || appDirPath() || '—')
    : t('浏览器沙盒')

  const themeOptions = THEME_OPTIONS.map((option) => {
    const Icon = THEME_ICONS[option.id] || Sun
    return {
      id: option.id,
      label: t(option.label),
      icon: <Icon size={13} strokeWidth={1.6} />,
    }
  })

  const languageOptions = LANGUAGES.map((item) => ({ id: item.id, label: item.label }))

  const nativeItems = [
    { key: 'storage', label: t('文件访问'), value: Boolean(native.storage), on: t('已授权'), off: t('受限') },
    { key: 'shizuku', label: 'Shizuku', value: Boolean(native.shizuku), on: t('已授权'), off: t('未授权') },
    { key: 'root', label: 'Root', value: Boolean(native.root), on: t('已授权'), off: t('未授权') },
    { key: 'a11y', label: t('无障碍操控'), value: Boolean(native.a11y), on: t('已开启'), off: t('未开启') },
  ]

  const battery = snapshot?.battery || {}
  const storage = snapshot?.storage || {}
  const snapshotRows = snapshot ? [
    [t('机型'), [snapshot.brand, snapshot.model].filter(Boolean).join(' ') || t('未知')],
    [
      t('Android 版本'),
      `${snapshot.release || '—'}${snapshot.sdk ? ` · SDK ${snapshot.sdk}` : ''}`,
    ],
    [t('系统通道'), snapshot.shell || t('未知')],
    [
      t('电量'),
      battery.percent >= 0
        ? `${battery.percent}%${battery.statusText ? ` · ${battery.statusText}` : ''}${Number.isFinite(battery.temperatureC) ? ` · ${battery.temperatureC}°C` : ''}`
        : t('未知'),
    ],
    [
      t('存储'),
      storage.totalBytes > 0
        ? `${formatGb(storage.usedBytes)} / ${formatGb(storage.totalBytes)}`
        : t('未知'),
    ],
  ] : []

  return (
    <section className="settings-page" aria-label="设置">
      <header className="settings-header">
        <button type="button" className="icon-button" onClick={onClose} aria-label={t('返回')}>
          <ArrowLeft size={21} strokeWidth={1.6} />
        </button>
        <h1>{t('设置')}</h1>
        <span className="settings-brand">DeepSleep</span>
      </header>

      <div className="settings-scroll">
        <input
          ref={avatarInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleAvatarPick}
        />
        <div
          className="settings-account"
          role="button"
          tabIndex={0}
          onClick={() => document.getElementById('settings-api')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') document.getElementById('settings-api')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }}
        >
          <span
            className="avatar settings-avatar"
            role="button"
            tabIndex={0}
            title={t('更换头像')}
            onClick={(event) => { event.stopPropagation(); avatarInputRef.current?.click() }}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.stopPropagation(); avatarInputRef.current?.click() } }}
          >
            {avatar ? <img src={avatar} alt="" /> : 'D'}
            <span className="settings-avatar-edit">{t('换')}</span>
          </span>
          <div className="min-w-0 flex-1 text-left">
            {editingName ? (
              <input
                className="settings-name-input"
                value={nameDraft}
                autoFocus
                maxLength={24}
                placeholder={t('输入昵称')}
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => setNameDraft(event.target.value)}
                onBlur={commitName}
                onKeyDown={(event) => {
                  event.stopPropagation()
                  if (event.key === 'Enter') commitName()
                  if (event.key === 'Escape') setEditingName(false)
                }}
              />
            ) : (
              <button
                type="button"
                className="settings-account-name"
                title={t('点击修改昵称')}
                onClick={(event) => {
                  event.stopPropagation()
                  setNameDraft(accountName)
                  setEditingName(true)
                }}
              >
                <span>{accountName}</span>
                <Pencil size={10} strokeWidth={1.8} />
              </button>
            )}
            <div className="mt-[2px] text-[10px] text-[var(--text-muted)]">
              {apiConfig.apiKey ? t('DeepSeek API 已连接 · 数据仅保存在本机') : t('尚未配置 API Key')}
            </div>
          </div>
          <ChevronRight size={16} className="text-[var(--text-muted)]" />
        </div>

        <section className="settings-section" id="settings-api">
          <div className="settings-label"><KeyRound size={13} />{t('DeepSeek API')}</div>
          <div className="setting-field">
            <label>{t('API Key')}</label>
            <div className="text-field">
              <LockKeyhole size={13} className="text-[var(--text-muted)]" />
              <input
                type={showKey ? 'text' : 'password'}
                value={key}
                onChange={(event) => setKey(event.target.value)}
                placeholder="sk-..."
                autoComplete="off"
                spellCheck={false}
                aria-label="DeepSeek API Key"
              />
              <button type="button" className="field-action" onClick={() => setShowKey((value) => !value)} aria-label={showKey ? '隐藏 Key' : '显示 Key'}>
                {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>
          <div className="setting-field mt-3">
            <label>{t('Base URL')}</label>
            <div className="text-field">
              <Wifi size={13} className="text-[var(--text-muted)]" />
              <input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} spellCheck={false} aria-label="API Base URL" />
            </div>
          </div>
          <div className="setting-field mt-3">
            <label>{t('自定义模型 ID（GPT / 第三方 / 本地）')}</label>
            <div className="text-field">
              <KeyRound size={13} className="text-[var(--text-muted)]" />
              <input
                value={customModel}
                onChange={(event) => setCustomModel(event.target.value)}
                spellCheck={false}
                placeholder="例如 gpt-4o-mini / qwen2.5:3b"
                aria-label="自定义模型 ID"
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className="settings-button" onClick={() => { setBaseUrl('https://api.openai.com/v1'); setCustomModel('gpt-4o-mini') }}>GPT 预设</button>
              <button type="button" className="settings-button" onClick={() => { setBaseUrl('https://api.openai.com/v1'); setCustomModel('gpt-4o') }}>GPT-4o</button>
              <button type="button" className="settings-button" onClick={() => { setBaseUrl('http://127.0.0.1:11434/v1'); setCustomModel(customModel || 'qwen2.5:3b') }}>本地 Ollama</button>
              <button type="button" className="settings-button" onClick={() => { setBaseUrl('http://127.0.0.1:1234/v1'); setCustomModel(customModel || 'local-model') }}>LM Studio</button>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-[var(--text-muted)]">
              {t('OpenAI 兼容接口：GPT 填 API Key + 模型 ID；本地 Ollama / LM Studio 可不填 Key。保存后在输入框的模型栏切到「自定义」。')}
            </p>
          </div>
          <label className="settings-check mt-3">
            <span className={cn('settings-checkbox', remember && 'is-checked')}>{remember && <Check size={9} />}</span>
            <input type="checkbox" className="hidden" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
            {t('在此浏览器中记住 API Key')}
          </label>
          <div className="mt-3 flex items-center gap-2">
            <button type="button" className="settings-button" onClick={test} disabled={testState === 'loading'}>
              {testState === 'loading' ? <Loader2 size={12} className="animate-spin" /> : <Wifi size={12} />}
              {t('验证连接')}
            </button>
            <button type="button" className="settings-button is-primary" onClick={save}>{t('保存')}</button>
          </div>
          <StatusLine status={testState} text={testMessage} />

          <div className="settings-balance">
            <div className="settings-balance-head">
              <span><Wallet size={12} />{t('账户余额')}</span>
              <button
                type="button"
                disabled={balance.status === 'loading'}
                onClick={() => loadBalance(key.trim() || apiConfig.apiKey, baseUrl)}
              >
                {balance.status === 'loading'
                  ? <Loader2 size={11} className="animate-spin" />
                  : <RefreshCw size={11} />}
                {t('刷新')}
              </button>
            </div>
            {balance.status === 'idle' && (
              <p className="settings-balance-empty">{t('填写 API Key 后可查看充值与消耗。')}</p>
            )}
            {balance.status === 'error' && (
              <p className="settings-balance-empty is-error">{balance.error}</p>
            )}
            {balance.status === 'ready' && balanceData && (
              <>
                <div className="settings-balance-grid">
                  <div>
                    <span>{t('充值金额')}</span>
                    <strong>{money(balanceData.toppedUp)}</strong>
                  </div>
                  <div>
                    <span>{t('消耗金额')}</span>
                    <strong>{money(spent)}</strong>
                  </div>
                  <div>
                    <span>{t('剩余余额')}</span>
                    <strong>{money(balanceData.total)}</strong>
                  </div>
                </div>
                <button type="button" className="settings-balance-topup" onClick={() => handleOpenDownload(RECHARGE_URL)}>
                  <Wallet size={12} />
                  {t('去开放平台充值')}
                  <ExternalLink size={10} />
                </button>
              </>
            )}
          </div>

          <div className="settings-note"><ShieldCheck size={11} />{t('Key 仅保存在浏览器 localStorage，不经过中间服务器。')}</div>
        </section>

        <div className="settings-grid">

        <section className="settings-section" id="settings-appearance">
          <div className="settings-label"><Sun size={13} />{t('外观')}</div>
          <SegmentedControl
            options={themeOptions}
            value={mode}
            onChange={chooseTheme}
            size="sm"
            ariaLabel={t('外观')}
          />
          <div className="settings-glass-row">
            <div className="settings-glass-head">
              <span>{t('液态玻璃模糊')}</span>
              <em>{glassBlur <= 0 ? t('已关闭') : `${glassBlur}px`}</em>
            </div>
            <input
              type="range"
              min={GLASS_MIN}
              max={GLASS_MAX}
              step="1"
              value={glassBlur}
              aria-label={t('液态玻璃模糊')}
              onChange={(event) => {
                const next = applyGlassBlur(event.target.value)
                setGlassBlur(next)
              }}
            />
            <p className="settings-glass-hint">
              {t('数值越大越通透，降噪越好；手机发烫或掉帧时调到 8 以下，或直接关掉最省电。')}
            </p>
          </div>
          {mode === 'custom' && (
            <div className="settings-background-row">
              <div className="settings-background-thumb" />
              <div className="min-w-0 flex-1">
                <div>{customImage ? t('自定义背景已启用') : t('尚未选择背景图')}</div>
                <span>{t('会自动压缩后保存在本机')}</span>
              </div>
              <button type="button" onClick={() => backgroundRef.current?.click()}>
                {uploadingImage ? <Loader2 size={12} className="animate-spin" /> : <UploadCloud size={12} />}
                {customImage ? t('更换') : t('上传')}
              </button>
              {customImage && (
                <button type="button" className="settings-icon-action" title={t('移除背景')} onClick={clearCustomImage}>
                  <X size={13} />
                </button>
              )}
            </div>
          )}
        </section>
          <section className="settings-section" id="settings-language">
            <div className="settings-label"><Languages size={13} />{t('界面语言')}</div>
          <SegmentedControl
            options={languageOptions}
            value={language}
            onChange={setLanguage}
            size="md"
            ariaLabel={t('界面语言')}
            />
          </section>
        </div>

        <section className="settings-section" id="settings-mascot">
          <div className="settings-label"><ImageIcon size={13} />{t('看板娘')}</div>
          <div className="mascot-setting-row">
            <span>{t('显示看板娘')}</span>
            <button
              type="button"
              role="switch"
              aria-checked={mascot.enabled}
              className={cn('mascot-switch', mascot.enabled && 'is-on')}
              onClick={() => updateMascot({ enabled: !mascot.enabled })}
            >
              <i aria-hidden="true" />
            </button>
          </div>
          <div className="settings-glass-row">
            <div className="settings-glass-head">
              <span>{t('大小')}</span>
              <em>{Math.round((mascot.size || 1) * 100)}%</em>
            </div>
            <input
              type="range"
              min="60"
              max="140"
              step="5"
              value={Math.round((mascot.size || 1) * 100)}
              aria-label={t('看板娘大小')}
              onChange={(event) => updateMascot({ size: Number(event.target.value) / 100 })}
            />
          </div>
          <input
            ref={mascotInputRef}
            type="file"
            accept="image/png,image/gif,image/webp,image/jpeg,image/avif"
            className="hidden"
            onChange={handleMascotPick}
          />
          <input
            ref={mascotModelRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={handleMascotModelPick}
          />
          <div className="mascot-mode-row">
            <span className={`mascot-mode ${mascot.mode === 'official' ? 'is-active' : ''}`}>
              {t('官方 Live2D · 大肥鱼')}
            </span>
            <span className={`mascot-mode ${mascot.mode === 'custom' ? 'is-active' : ''}`}>
              {t('自定义 Live2D')}
            </span>
            <span className={`mascot-mode ${mascot.mode === 'image' ? 'is-active' : ''}`}>
              {t('自定义图片')}
            </span>
          </div>
          <div className="mascot-custom-row">
            <div className="mascot-custom-thumb">
              {mascot.mode === 'image' && mascot.customSrc ? <img src={mascot.customSrc} alt="" /> : <span>鱼</span>}
            </div>
            <div className="min-w-0 flex-1">
              <div className="mascot-custom-name">
                {mascot.mode === 'custom'
                  ? (mascot.customModel || t('自定义 Live2D 模型'))
                  : mascot.mode === 'image'
                    ? (mascot.customName || t('自定义形象'))
                    : t('官方形象 · 大肥鱼')}
              </div>
              <small className="mascot-custom-hint">
                {mascot.mode === 'custom' ? t('Cubism 3/4 模型包（.zip）') : t('支持 PNG / GIF / WebP，Live2D 支持 .zip 模型包')}
              </small>
            </div>
            {mascot.mode !== 'official' && (
              <button type="button" className="settings-icon-action" title={t('恢复官方形象')} onClick={useOfficialMascot}>
                <X size={13} />
              </button>
            )}
          </div>
          <div className="mascot-import-actions">
            <button type="button" className="settings-button" disabled={mascotBusy} onClick={() => mascotModelRef.current?.click()}>
              {mascotBusy ? <Loader2 size={12} className="animate-spin" /> : <UploadCloud size={12} />}
              {t('导入 Live2D 模型')}
            </button>
            <button type="button" className="settings-button" disabled={mascotBusy} onClick={() => mascotInputRef.current?.click()}>
              <ImageIcon size={12} />
              {t('导入图片动图')}
            </button>
          </div>
          <div className="settings-note"><ShieldCheck size={11} />{t('看板娘在本机渲染，不上传、不联网；限制 30 帧，页面切到后台会自动暂停。')}</div>
        </section>

        <section className="settings-section" id="settings-device">
          <div className="settings-label"><ShieldCheck size={13} />{t('设备能力')}</div>
          <div className="settings-native-grid">
            {nativeItems.map((item) => (
              <div key={item.key} className={cn('settings-native-item', item.value ? 'is-on' : 'is-off')}>
                <span>{item.label}</span>
                <strong>
                  <i className="settings-native-dot" aria-hidden="true" />
                  {item.value ? item.on : item.off}
                </strong>
              </div>
            ))}
          </div>
          <div className="settings-native-actions">
            <button
              type="button"
              disabled={!nativeReady || Boolean(nativeBusy)}
              onClick={() => runNativeAction('storage')}
              aria-busy={nativeBusy === 'storage'}
            >
              {nativeBusy === 'storage' ? <Loader2 size={11} className="animate-spin" /> : <ShieldCheck size={11} />}
              {t('请求文件访问')}
            </button>
            <button
              type="button"
              disabled={!nativeReady || Boolean(nativeBusy)}
              onClick={() => runNativeAction('shizuku')}
              aria-busy={nativeBusy === 'shizuku'}
            >
              {nativeBusy === 'shizuku' ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
              {t('请求 Shizuku')}
            </button>
            <button
              type="button"
              disabled={!nativeReady}
              onClick={() => {
                if (!openShizukuApp()) {
                  notify(t('没有检测到 Shizuku，请先安装 Shizuku 并启动它'), 'error', 4200)
                  return
                }
                notify(t('已打开 Shizuku，把「授权给 DeepSleep」打开后回来点请求授权'), 'info', 5000)
              }}
            >
              <ExternalLink size={11} />
              {t('打开 Shizuku')}
            </button>
            <button
              type="button"
              disabled={!nativeReady || Boolean(nativeBusy)}
              onClick={() => runNativeAction('root')}
              aria-busy={nativeBusy === 'root'}
            >
              {nativeBusy === 'root' ? <Loader2 size={11} className="animate-spin" /> : <KeyRound size={11} />}
              {t('检查 Root')}
            </button>
            <button
              type="button"
              disabled={!nativeReady || Boolean(nativeBusy)}
              onClick={() => runNativeAction('a11y')}
              aria-busy={nativeBusy === 'a11y'}
            >
              {nativeBusy === 'a11y' ? <Loader2 size={11} className="animate-spin" /> : <Eye size={11} />}
              {native.a11y ? t('已开启 · 去管理') : t('开启无障碍（读屏+操控）')}
            </button>
          </div>
          <div className="settings-note">
            <ShieldCheck size={11} />
            {t('无障碍开启后，AI 才能读屏并模拟点按/输入；不开启时相关工具会直接报未授权，不会假装成功。')}
          </div>

          <div className="settings-snapshot">
            <div className="settings-snapshot-head">
              <span><Activity size={12} />{t('实时设备快照')}</span>
              <button type="button" disabled={!nativeReady || snapshotState === 'loading'} onClick={loadSnapshot}>
                {snapshotState === 'loading' ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
                {snapshotState === 'loading' ? t('读取中…') : t('读取')}
              </button>
            </div>
            {!nativeReady && (
              <p className="settings-snapshot-empty">{t('仅在 Android 安装版可用')}</p>
            )}
            {nativeReady && snapshotState === 'idle' && (
              <p className="settings-snapshot-empty">{t('点击「读取」获取机型、电量与存储信息。')}</p>
            )}
            {nativeReady && snapshotState === 'loading' && (
              <p className="settings-snapshot-empty">{t('正在通过 ADB shell 读取…')}</p>
            )}
            {snapshotState === 'error' && (
              <p className="settings-snapshot-empty is-error">{snapshotError}</p>
            )}
            {snapshotState === 'ready' && snapshot && (
              <div className="settings-snapshot-grid">
                {snapshotRows.map(([label, value]) => (
                  <div className="settings-snapshot-row" key={label}>
                    <span>{label}</span>
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="settings-native-unavailable">
            {nativeReady
              ? t('原生桥接已连接；执行命令前会再次确认。')
              : t('Web 端只能在本机解析文件；安装 Android 版后即可申请系统能力。')}
          </div>
        </section>

        <section className="settings-section" id="settings-free">
          <div className="settings-label"><CreditCard size={13} />{t('免费试用')}</div>
          <FreeTrialPanel notify={notify} />
        </section>

        <section className="settings-section" id="settings-data">
          <div className="settings-label"><Database size={13} />{t('数据')}</div>
          <div className="settings-data-count">
            <span>{sessions.length} {t('个对话')}</span>
            <span>{messageCount} {t('条消息')}</span>
            <span>{importCount} {t('个导入')}</span>
            {sessions[0]?.updatedAt && <span className="ml-auto">{formatShortDate(sessions[0].updatedAt)}</span>}
          </div>
          <label className="settings-check" style={{ padding: '10px 0' }}>
            <span className={cn('settings-checkbox', islandEnabled && 'is-checked')}>{islandEnabled && <Check size={9} />}</span>
            <input
              type="checkbox"
              className="hidden"
              checked={islandEnabled}
              onChange={(event) => {
                const next = event.target.checked
                setIslandEnabledState(next)
                persistIslandEnabled(next)
                notify?.(next ? t('灵动岛已开启') : t('灵动岛已关闭，只保留通知栏'), 'info')
              }}
            />
            <span>
              <strong style={{ display: 'block' }}>{t('灵动岛悬浮窗')}</strong>
              <small style={{ opacity: .68 }}>{t('开启后：放歌显示封面/波浪/歌词，工作时显示任务进度；关闭后只在通知栏显示')}</small>
            </span>
          </label>
          <button type="button" className="settings-import-row" onClick={onOpenMusic}>
            <span className="settings-import-icon"><Music2 size={16} strokeWidth={1.5} /></span>
            <span className="min-w-0 flex-1 text-left">
              <strong>{t('音乐播放器')}</strong>
              <small>{t('搜索歌曲、上传本地音乐并播放')}</small>
            </span>
            <ChevronRight size={15} className="text-[var(--text-muted)]" />
          </button>
          <label className="settings-check" style={{ padding: '10px 0' }}>
            <span className={cn('settings-checkbox', showHiddenSessions && 'is-checked')}>{showHiddenSessions && <Check size={9} />}</span>
            <input
              type="checkbox"
              className="hidden"
              checked={showHiddenSessions}
              onChange={(event) => onToggleHiddenSessions?.(event.target.checked)}
            />
            <span>
              <strong style={{ display: 'block' }}>{t('显示机器人对话')}</strong>
              <small style={{ opacity: .68 }}>{t('默认隐藏；开启后侧边栏会显示 QQ 群聊/单聊同步出来的会话')}</small>
            </span>
          </label>
          <button type="button" className="settings-import-row" onClick={onOpenBot}>
            <span className="settings-import-icon"><MessageCircle size={16} strokeWidth={1.5} /></span>
            <span className="min-w-0 flex-1 text-left">
              <strong>{t('QQ 官方机器人')}</strong>
              <small>{t('官方 API / 事件网关 · 本地规则、人格与群管')}</small>
            </span>
            <ChevronRight size={15} className="text-[var(--text-muted)]" />
          </button>
          <label className="settings-check" style={{ padding: '10px 0', opacity: hasNativeUI() ? 1 : .5 }}>
            <span className={cn('settings-checkbox', botFloatEnabled && 'is-checked')}>{botFloatEnabled && <Check size={9} />}</span>
            <input
              type="checkbox"
              className="hidden"
              disabled={!hasNativeUI()}
              checked={botFloatEnabled}
              onChange={(event) => {
                if (!hasNativeUI()) {
                  notify?.(t('悬浮窗仅 Android 安装版可用'), 'info')
                  return
                }
                const next = event.target.checked
                setBotFloatEnabledState(next)
                persistBotFloatEnabled(next)
                notify?.(next ? t('机器人悬浮窗已开启；首次使用请允许“显示在其他应用上层”') : t('机器人悬浮窗已关闭'), 'info')
              }}
            />
            <span>
              <strong style={{ display: 'block' }}>{t('机器人悬浮窗')}</strong>
              <small style={{ opacity: .68 }}>{t('开启后机器人头像会显示在任意应用上方；长按拖动，点按展开管理面板')}</small>
            </span>
          </label>
          <button type="button" className="settings-import-row" onClick={() => importRef.current?.click()}>
            <span className="settings-import-icon"><UploadCloud size={16} strokeWidth={1.5} /></span>
            <span className="min-w-0 flex-1 text-left">
              <strong>{t('导入 DeepSeek 历史 ZIP')}</strong>
              <small>{t('官方 export_format_version 3 · 纯本地解析')}</small>
            </span>
            <ChevronRight size={15} className="text-[var(--text-muted)]" />
          </button>
          <div className="settings-danger-row">
            <Trash2 size={13} />
            <span>{t('清空全部本地对话')}</span>
            {!confirmClear ? (
              <button type="button" onClick={() => setConfirmClear(true)}>{t('清空')}</button>
            ) : (
              <div className="flex gap-3">
                <button type="button" onClick={() => setConfirmClear(false)}>{t('取消')}</button>
                <button type="button" className="text-[#d98989]" onClick={() => onClearAll()}>{t('确认')}</button>
              </div>
            )}
          </div>
        </section>

        <section className="settings-section settings-workspace" id="settings-workspace">
          <div className="settings-label"><FolderOpen size={13} />{t('应用私目录 · 工作文件')}</div>
          <div className="settings-workspace-head">
            <div className="settings-workspace-path-wrap">
              <span className="settings-workspace-path" title={workspacePath}>{workspacePath}</span>
              <span className="settings-workspace-count">
                {t('{n} 个文件', { n: workspace.files.length })}
              </span>
            </div>
            <div className="settings-workspace-tools">
              <button
                type="button"
                disabled={!nativeReady}
                title={nativeReady ? t('打开目录') : t('仅在 Android 安装版可用')}
                onClick={openWorkspaceDir}
              >
                <FolderOpen size={11} strokeWidth={1.7} />
                {t('打开目录')}
              </button>
              <button type="button" disabled={workspace.loading} onClick={loadWorkspace}>
                {workspace.loading
                  ? <Loader2 size={11} className="animate-spin" />
                  : <RefreshCw size={11} strokeWidth={1.7} />}
                {t('刷新')}
              </button>
            </div>
          </div>

          {workspace.error ? (
            <div className="settings-workspace-error">{workspace.error}</div>
          ) : workspace.loading && !workspace.loaded ? (
            <div className="settings-workspace-loading">
              <Loader2 size={12} className="animate-spin" />
              {t('正在读取工作目录…')}
            </div>
          ) : workspace.files.length ? (
            <ul className="settings-workspace-list">
              {workspace.files.map((file) => {
                const kind = workFileKind(file.name)
                const Icon = WORK_KIND_ICONS[kind] || File
                return (
                  <li className="settings-workspace-item" key={file.path}>
                    <button type="button" className="settings-workspace-main" onClick={() => openWorkspaceItem(file)}>
                      <span className={cn('settings-workspace-icon', `is-${kind}`)}>
                        <Icon size={14} strokeWidth={1.6} />
                      </span>
                      <span className="settings-workspace-meta">
                        <strong>{file.name}</strong>
                        <small>{formatBytes(file.size)} · {formatWorkTime(file.modified, t)}</small>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="settings-workspace-delete"
                      aria-label={t('删除')}
                      onClick={() => deleteWorkspaceItem(file)}
                    >
                      <Trash2 size={12} strokeWidth={1.7} />
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="settings-workspace-empty">
              <FolderOpen size={18} strokeWidth={1.4} />
              <span>{t('工作模式产出的文件会出现在这里')}</span>
            </div>
          )}

          <p className="settings-workspace-note">
            {t('工作区直接建在 Download/DeepSleep-Workspace，卸载应用不会删除。工作模式下每个对话会使用自己选中的小工作区。')}
          </p>
        </section>

        <GenSettings notify={notify} />

        <section className="settings-section" id="settings-links">
          <div className="settings-label"><Github size={13} />{t('开源与链接')}</div>
          <div className="settings-link-grid">
            <div className="settings-link-card">
              <div className="settings-link-title"><Github size={13} /><span>DeepSleep</span></div>
              <p>{t('觉得好用就来点个 Star 吧，想自己改也行，Fork 一份随便折腾。')}</p>
              <div className="settings-link-actions">
                <button type="button" onClick={() => handleOpenDownload(STAR_URL)}>
                  <Star size={12} />
                  <span>{t('Star')}</span>
                </button>
                <button type="button" onClick={() => handleOpenDownload(FORK_URL)}>
                  <GitFork size={12} />
                  <span>{t('Fork')}</span>
                </button>
              </div>
              <a className="settings-link-url" href={REPO_URL} target="_blank" rel="noopener noreferrer">
                github.com/Lilith610/DeepSleep
                <ExternalLink size={10} />
              </a>
            </div>
            <div className="settings-link-card is-dsha">
              <div className="settings-link-title"><ShieldCheck size={13} /><span>DSHA</span></div>
              <p>{t('想在手机上跑完整 Agent 环境，可以试试 DSHA：免 ROOT、免 Termux，内置 Ubuntu 与 proroot。')}</p>
              <a className="settings-link-url" href={DSHA_URL} target="_blank" rel="noopener noreferrer">
                github.com/DSH-APP/DSHA
                <ExternalLink size={10} />
              </a>
            </div>
          </div>
        </section>

        <section className="settings-section settings-about-card" id="settings-about">
          <div className="settings-label"><Info size={13} />{t('关于 DeepSleep')}</div>
          <div className="settings-about-hero">
            <span className="settings-about-mark"><BrandMark size={28} /></span>
            <div className="min-w-0">
              <div className="settings-about-name">
                DeepSleep <em>v{APP_VERSION}</em>
              </div>
              <div className="settings-about-tagline">{t('本地优先 · 纯前端 · 数据只在本机')}</div>
            </div>
          </div>

          <p className="settings-about-desc">
            {t('本地优先的 DeepSeek 对话迁移与续聊客户端：纯前端实现，数据只保存在本机，支持导入官方 ZIP 导出，内置聊天 / 工作两种模式与音乐播放器。')}
          </p>

          <div className="settings-about-block is-update">
            <div className="settings-about-block-title">
              <RefreshCw size={12} />
              {t('版本更新')}
            </div>
            <p>{t('检查 GitHub Releases 的最新版本；国内直连不稳时会自动并发走镜像，谁先回用谁。')}</p>
            <button
              type="button"
              className="settings-about-action"
              disabled={updateState.status === 'checking'}
              onClick={handleCheckUpdate}
            >
              {updateState.status === 'checking'
                ? <Loader2 size={13} className="animate-spin" />
                : <RefreshCw size={13} />}
              <span>
                {updateState.status === 'checking'
                  ? t('正在检查…')
                  : updateState.status === 'done'
                    ? t('重新检查')
                    : t('检查更新')}
              </span>
              {updateState.status === 'done' && updateState.info && (
                <em>{updateState.info.hasUpdate ? `v${updateState.info.latest}` : t('已是最新')}</em>
              )}
            </button>

            {updateState.status === 'done' && updateState.info && (
              <div className="settings-update-result">
                <p>
                  {updateState.info.hasUpdate
                    ? t('发现新版本 v{latest}（当前 v{current}）', { latest: updateState.info.latest, current: updateState.info.current })
                    : t('已经是最新版本 v{current}', { current: updateState.info.current })}
                  <span className="settings-update-via">{t('经 {via} 查询', { via: updateState.info.viaLabel })}</span>
                </p>
                {updateState.info.hasUpdate && updateState.info.assets.slice(0, 1).map((asset) => (
                  <div key={asset.name} className="settings-update-asset">
                    <div className="settings-update-asset-head">
                      <span>{asset.name}</span>
                      <em>{formatSize(asset.size)}</em>
                    </div>
                    <div className="settings-update-mirrors">
                      {asset.mirrors.map((mirror) => (
                        <button
                          key={mirror.id}
                          type="button"
                          className="settings-update-mirror"
                          onClick={() => handleOpenDownload(mirror.url)}
                        >
                          <span>{t('下载')}</span>
                          <em>{mirror.label}</em>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  className="settings-about-link is-inline"
                  onClick={() => handleOpenDownload(updateState.info.pageUrl || RELEASES_URL)}
                >
                  {t('打不开？直接去 Releases 页面')}
                  <ExternalLink size={10} />
                </button>
              </div>
            )}

            {updateState.status === 'error' && (
              <p className="settings-update-error">
                {t('所有镜像都没连上，稍后再试，或手动打开 Releases 看看。')}
              </p>
            )}
          </div>

          <div className="settings-about-block is-warning">
            <div className="settings-about-block-title">
              <AlertTriangle size={12} />
              {t('工作模式的局限')}
            </div>
            <p>
              {t('客户端是纯前端 WebView 应用，无法真正执行本地命令、读写任意文件或运行多步 Agent 任务；工作模式只能靠提示词模拟执行过程，因此复杂自动化的效果往往「差强人意」。')}
            </p>
          </div>

          <div className="settings-about-block is-contact">
            <div className="settings-about-block-title">
              <MessageCircle size={12} />
              {t('反馈与共建')}
            </div>
            <p>{t('用着有问题、想要新功能，或者想一起写代码，都可以直接来找我们。')}</p>
            <div className="settings-about-actions">
              <button type="button" className="settings-about-action" onClick={() => handleJoinGroup()}>
                <Users size={13} />
                <span>{t('加入 QQ 群')}</span>
                <em>{QQ_GROUP}</em>
              </button>
              <button type="button" className="settings-about-action" onClick={() => handleAddFriend()}>
                <UserPlus size={13} />
                <span>{t('加开发者好友')}</span>
                <em>{QQ_DEVELOPER}</em>
              </button>
            </div>
          </div>

          <div className="settings-about-license">
            <span className="settings-about-license-tag">MIT</span>
            <span>
              {t('本项目遵循 MIT 开源协议：可以自由使用、修改和分发，保留版权声明即可。')}
            </span>
            <a className="settings-about-link is-inline" href="https://opensource.org/license/mit" target="_blank" rel="noopener noreferrer">
              {t('协议原文')}
              <ExternalLink size={10} />
            </a>
          </div>

          <p className="settings-about-credit">
            {t('看板娘「大肥鱼」形象：上善无形 / ZipZipPipe / 氵六青（CC BY-NC-SA 4.0，非商业）。Live2D Cubism Core © Live2D Inc.，PIXI.js 与 pixi-live2d-display 以 MIT 许可使用。')}
          </p>

          <div className="settings-about-foot">
            <span>{t('版本')} {APP_VERSION}</span>
            <span>{t('本项目与 DeepSeek 官方无关。')}</span>
          </div>
        </section>
        <div className="settings-bottom-space" />
      </div>

      {preview?.open && (
        <div
          className="settings-file-backdrop"
          onClick={(event) => { if (event.target === event.currentTarget) closePreview() }}
        >
          <section className="settings-file-drawer" role="dialog" aria-modal="true" aria-label={preview.name}>
            <header className="settings-file-drawer-head">
              <span className="settings-file-drawer-title" title={preview.name}>{preview.name}</span>
              <div className="settings-file-drawer-actions">
                <button
                  type="button"
                  disabled={preview.loading || Boolean(preview.error) || !preview.content}
                  onClick={copyWorkspaceContent}
                >
                  <Copy size={12} strokeWidth={1.7} />
                  {t('复制内容')}
                </button>
                <button type="button" className="is-icon" aria-label={t('关闭')} onClick={closePreview}>
                  <X size={15} />
                </button>
              </div>
            </header>
            <div className="settings-file-drawer-body">
              {preview.loading ? (
                <div className="settings-file-drawer-state">
                  <Loader2 size={14} className="animate-spin" />
                  {t('正在读取…')}
                </div>
              ) : preview.error ? (
                <div className="settings-file-drawer-state is-error">{preview.error}</div>
              ) : (
                <pre>{preview.content || t('（空文件）')}</pre>
              )}
            </div>
          </section>
        </div>
      )}

      <input
        ref={importRef}
        type="file"
        accept=".zip,.json,application/zip,application/json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onImportFile(file)
        }}
      />
      <input
        ref={backgroundRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="hidden"
        onChange={(event) => {
          uploadBackground(event.target.files?.[0])
          event.target.value = ''
        }}
      />
    </section>
  )
}
