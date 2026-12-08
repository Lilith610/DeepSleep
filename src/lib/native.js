/** Android WebView bridge 的轻量封装；普通浏览器中全部安全降级。 */
export function hasNativeBridge() {
  return typeof window !== 'undefined' && Boolean(window.DeepSleepAndroid?.isAvailable?.())
}

export function getNativeStatus() {
  if (!hasNativeBridge()) return { available: false, root: false, shizuku: false, storage: false }
  try {
    return { available: true, ...JSON.parse(window.DeepSleepAndroid.getStatus()) }
  } catch {
    return { available: true, root: false, shizuku: false, storage: false }
  }
}

export function requestStorageAccess() {
  if (!hasNativeBridge()) return false
  window.DeepSleepAndroid.requestStorageAccess()
  return true
}

export function requestShizuku() {
  if (!hasNativeBridge()) return false
  window.DeepSleepAndroid.requestShizuku()
  return true
}

/** 当前通道总表：root / shizuku / 实际 uid / 无障碍 / 存储权限。 */
export function getCapabilityReport() {
  if (!hasNativeBridge() || typeof window.DeepSleepAndroid?.capabilityReport !== 'function') {
    return { ok: false, root: false, shizuku_granted: false, shizuku_running: false, accessibility: false, channel: '', uid: -1, shell_ready: false }
  }
  try { return JSON.parse(window.DeepSleepAndroid.capabilityReport()) }
  catch { return { ok: false, root: false, shizuku_granted: false, shizuku_running: false, accessibility: false, channel: '', uid: -1, shell_ready: false } }
}

export function reprobeChannel() {
  if (!hasNativeBridge() || typeof window.DeepSleepAndroid?.reprobeChannel !== 'function') return false
  try { window.DeepSleepAndroid.reprobeChannel(); return true } catch { return false }
}

export function checkRoot() {
  if (!hasNativeBridge()) return false
  window.DeepSleepAndroid.checkRoot()
  return true
}

export function runNativeCommand(command, useRoot = false) {
  if (!hasNativeBridge()) return false
  window.DeepSleepAndroid.runCommand(command, useRoot)
  return true
}


/**
 * 通过 Android 的 ADB shell（Shizuku 服务）读取实时设备快照。
 * 浏览器环境返回 null，由调用方降级。
 */
export function getDeviceSnapshot() {
  if (!hasNativeBridge() || typeof window.DeepSleepAndroid?.getDeviceSnapshot !== 'function') return null
  try {
    const snapshot = JSON.parse(window.DeepSleepAndroid.getDeviceSnapshot())
    return snapshot?.ok ? snapshot : null
  } catch {
    return null
  }
}

/* ------------------------- 应用私目录（工作区） ------------------------- */

function safeParse(raw) {
  try { return JSON.parse(raw) } catch { return { ok: false, error: '原生返回数据无法解析' } }
}

/** 私目录下的文件列表：{ ok, root, files: [{name, path, size, modified, isDir}] } */
export function listAppFiles() {
  if (typeof window.DeepSleepAndroid?.listAppFiles !== 'function') {
    return { ok: false, error: 'NO_BRIDGE', files: [], root: '' }
  }
  try { return safeParse(window.DeepSleepAndroid.listAppFiles()) }
  catch (error) { return { ok: false, error: error.message, files: [], root: '' } }
}

export function readAppFile(path) {
  if (typeof window.DeepSleepAndroid?.readAppFile !== 'function') return { ok: false, error: 'NO_BRIDGE' }
  try { return safeParse(window.DeepSleepAndroid.readAppFile(path)) }
  catch (error) { return { ok: false, error: error.message } }
}

export function writeAppFile(path, content) {
  if (typeof window.DeepSleepAndroid?.writeAppFile !== 'function') return { ok: false, error: 'NO_BRIDGE' }
  try { return safeParse(window.DeepSleepAndroid.writeAppFile(path, content)) }
  catch (error) { return { ok: false, error: error.message } }
}

export function deleteAppFile(path) {
  if (typeof window.DeepSleepAndroid?.deleteAppFile !== 'function') return { ok: false, error: 'NO_BRIDGE' }
  try { return safeParse(window.DeepSleepAndroid.deleteAppFile(path)) }
  catch (error) { return { ok: false, error: error.message } }
}

/** 在系统文件管理器里打开工作目录（会先导出到 下载/DeepSleep-Workspace）。 */
export function openAppDir() {
  if (typeof window.DeepSleepAndroid?.openAppDir !== 'function') return false
  window.DeepSleepAndroid.openAppDir()
  return true
}

export function exportAppDir() {
  if (typeof window.DeepSleepAndroid?.exportAppDir !== 'function') return false
  window.DeepSleepAndroid.exportAppDir()
  return true
}

export function appDirPath() {
  try { return window.DeepSleepAndroid?.appDirPath?.() || '' } catch { return '' }
}

/* ---------------------------- 系统分享 / 保存 ---------------------------- */

export function shareTextNative(text) {
  if (typeof window.DeepSleepAndroid?.shareText !== 'function') return false
  try { window.DeepSleepAndroid.shareText(text); return true } catch { return false }
}

/** base64 不带 data: 前缀 */
export function shareImageNative(base64, fileName) {
  if (typeof window.DeepSleepAndroid?.shareImage !== 'function') return false
  try { window.DeepSleepAndroid.shareImage(base64, fileName); return true } catch { return false }
}

/** 存到 下载/DeepSleep，返回 { ok, path } */
export function saveToDownloads(base64, fileName, mime) {
  if (typeof window.DeepSleepAndroid?.saveToDownloads !== 'function') return { ok: false, error: 'NO_BRIDGE' }
  try { return safeParse(window.DeepSleepAndroid.saveToDownloads(base64, fileName, mime)) }
  catch (error) { return { ok: false, error: error.message } }
}

/* ---------------------- 原生事件总线（语音/命令结果） ---------------------- */

const nativeListeners = new Set()

function installDispatcher() {
  if (typeof window === 'undefined') return
  if (window.__dsNativeBusInstalled) return
  const previous = window.DeepSleepNativeEvent
  window.DeepSleepNativeEvent = (payload) => {
    nativeListeners.forEach((listener) => {
      try { listener(payload) } catch { /* 单个监听器出错不影响其它 */ }
    })
    try { previous?.(payload) } catch { /* ignore */ }
  }
  window.__dsNativeBusInstalled = true
}

installDispatcher()

export function onNativeEvent(listener) {
  nativeListeners.add(listener)
  return () => nativeListeners.delete(listener)
}

/* ---------------------------- 公告 / 通知 ---------------------------- */

/** 找原生要「还没在 App 里弹过」的公告，结果通过 notice-items 事件回来。 */
export function requestNotices() {
  if (!hasNativeBridge() || typeof window.DeepSleepAndroid?.requestNotices !== 'function') return false
  try {
    window.DeepSleepAndroid.requestNotices()
    return true
  } catch {
    return false
  }
}

/* ---------------------------- 语音输入 / 朗读 ---------------------------- */

/**
 * 把在线转写配置推给原生层（只在 Android 安装版里有效）。
 * 没配 Key 时原生会退回系统 SpeechRecognizer。
 */
export function setVoiceConfig(config = {}) {
  const bridge = typeof window !== 'undefined' ? window.DeepSleepAndroid : null
  if (typeof bridge?.setVoiceConfig !== 'function') return false
  try {
    bridge.setVoiceConfig(config.endpoint || '', config.apiKey || '', config.model || '')
    return true
  } catch {
    return false
  }
}

export function hasSystemSpeech() {
  try { return Boolean(window.DeepSleepAndroid?.hasSystemSpeech?.()) } catch { return false }
}

export function startVoiceInput() {
  if (typeof window.DeepSleepAndroid?.startVoiceInput !== 'function') return false
  try { return window.DeepSleepAndroid.startVoiceInput() } catch { return false }
}

export function stopVoiceInput() {
  try { window.DeepSleepAndroid?.stopVoiceInput?.() } catch { /* ignore */ }
}

/** 朗读：优先原生 TTS（可传音高/语速），其次浏览器 speechSynthesis。返回是否成功。 */
export function speakText(text, options = {}) {
  if (!text) return false
  const pitch = Number(options.pitch) > 0 ? Number(options.pitch) : 1
  const rate = Number(options.rate) > 0 ? Number(options.rate) : 1
  if (typeof window.DeepSleepAndroid?.speakWith === 'function') {
    try {
      const ok = window.DeepSleepAndroid.speakWith(text, pitch, rate)
      if (ok) return true
    } catch { /* 落到浏览器方案 */ }
  } else if (typeof window.DeepSleepAndroid?.speak === 'function') {
    try {
      const ok = window.DeepSleepAndroid.speak(text)
      if (ok) return true
    } catch { /* 落到浏览器方案 */ }
  }
  try {
    if (!window.speechSynthesis) return false
    const synth = window.speechSynthesis
    synth.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'zh-CN'
    utterance.pitch = pitch
    utterance.rate = rate
    const voices = synth.getVoices?.() || []
    const zh = voices.filter((voice) => /^zh/i.test(voice.lang || ''))
    if (zh.length) {
      const name = options.prefer === 'male' ? /male|yunxi|kangkang|liang/i : /female|xiaoxiao|huihui|ting|yaoyao|mei/i
      utterance.voice = zh.find((voice) => name.test(voice.name || '')) || zh[0]
    }
    synth.speak(utterance)
    return true
  } catch {
    return false
  }
}

export function stopSpeaking() {
  try { window.DeepSleepAndroid?.stopSpeaking?.() } catch { /* ignore */ }
  try { window.speechSynthesis?.cancel() } catch { /* ignore */ }
}

/* ------------------------------ Shizuku 状态 ------------------------------ */

export function openShizukuApp() {
  if (typeof window.DeepSleepAndroid?.openShizukuApp !== 'function') return false
  try { return Boolean(window.DeepSleepAndroid.openShizukuApp()) } catch { return false }
}

export function shizukuState() {
  if (typeof window.DeepSleepAndroid?.shizukuState !== 'function') {
    return { installed: false, running: false, granted: false, uid: -1 }
  }
  try { return JSON.parse(window.DeepSleepAndroid.shizukuState()) } catch {
    return { installed: false, running: false, granted: false, uid: -1 }
  }
}


/* ------------------------ 无障碍：读屏 + 操作手机 ------------------------ */

function a11yBridge(name) {
  return typeof window !== 'undefined' && typeof window.DeepSleepAndroid?.[name] === 'function'
}

export function hasAccessibilityBridge() {
  return a11yBridge('accessibilityDump')
}

export function getAccessibilityStatus() {
  if (!a11yBridge('getAccessibilityStatus')) return { ok: false, ready: false }
  try { return safeParse(window.DeepSleepAndroid.getAccessibilityStatus()) }
  catch { return { ok: false, ready: false } }
}

export function openAccessibilitySettings() {
  if (!a11yBridge('openAccessibilitySettings')) return false
  try { window.DeepSleepAndroid.openAccessibilitySettings(); return true } catch { return false }
}

export function accessibilityDump() {
  if (!a11yBridge('accessibilityDump')) return { ok: false, error: '当前环境（浏览器）不支持读屏' }
  try { return safeParse(window.DeepSleepAndroid.accessibilityDump()) }
  catch (error) { return { ok: false, error: error.message } }
}

export function accessibilityTapText(text, occurrence = 1) {
  if (!a11yBridge('accessibilityTapText')) return { ok: false, error: '当前环境不支持点击' }
  try { return safeParse(window.DeepSleepAndroid.accessibilityTapText(String(text), Number(occurrence) || 1)) }
  catch (error) { return { ok: false, error: error.message } }
}

export function accessibilityTap(x, y) {
  if (!a11yBridge('accessibilityTap')) return { ok: false, error: '当前环境不支持点击' }
  try { return safeParse(window.DeepSleepAndroid.accessibilityTap(Math.round(Number(x) || 0), Math.round(Number(y) || 0))) }
  catch (error) { return { ok: false, error: error.message } }
}

export function accessibilityLongPress(x, y, ms = 600) {
  if (!a11yBridge('accessibilityLongPress')) return { ok: false, error: '当前环境不支持长按' }
  try {
    return safeParse(window.DeepSleepAndroid.accessibilityLongPress(
      Math.round(Number(x) || 0), Math.round(Number(y) || 0), Math.round(Number(ms) || 600),
    ))
  } catch (error) { return { ok: false, error: error.message } }
}

export function accessibilitySwipe(x1, y1, x2, y2, ms = 400) {
  if (!a11yBridge('accessibilitySwipe')) return { ok: false, error: '当前环境不支持滑动' }
  try {
    return safeParse(window.DeepSleepAndroid.accessibilitySwipe(
      Math.round(Number(x1) || 0), Math.round(Number(y1) || 0),
      Math.round(Number(x2) || 0), Math.round(Number(y2) || 0), Math.round(Number(ms) || 400),
    ))
  } catch (error) { return { ok: false, error: error.message } }
}

export function accessibilityInput(text, target = '') {
  if (!a11yBridge('accessibilityInput')) return { ok: false, error: '当前环境不支持输入' }
  try { return safeParse(window.DeepSleepAndroid.accessibilityInput(String(text), String(target || ''))) }
  catch (error) { return { ok: false, error: error.message } }
}

export function hasLaunchAppBridge() {
  return a11yBridge('launchApp')
}

/** 直接按名字/包名启动 App（AI 的 open_app 工具用）。 */
export function launchApp(query) {
  if (!a11yBridge('launchApp')) return { ok: false, error: '当前版本不支持直接启动应用，请更新 App' }
  try { return safeParse(window.DeepSleepAndroid.launchApp(String(query || ''))) }
  catch (error) { return { ok: false, error: error.message } }
}

export function accessibilityKey(name) {
  if (!a11yBridge('accessibilityKey')) return { ok: false, error: '当前环境不支持按键' }
  try { return safeParse(window.DeepSleepAndroid.accessibilityKey(String(name))) }
  catch (error) { return { ok: false, error: error.message } }
}

/* --------------------------- Agent 工具调用 --------------------------- */

const pendingToolCalls = new Map()

// tool-result 事件统一在这里分发（事件总线只装一次）。
onNativeEvent((payload) => {
  if (payload?.type !== 'tool-result') return
  const pending = pendingToolCalls.get(payload.id)
  if (!pending) return
  pendingToolCalls.delete(payload.id)
  pending.resolve({
    code: Number(payload.code ?? -1),
    stdout: payload.stdout || '',
    stderr: payload.stderr || '',
    elapsed: Number(payload.elapsed) || 0,
  })
})

function newCallId() {
  return `tool-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function waitToolCall(invoke, timeout = 20000) {
  return new Promise((resolve) => {
    const id = newCallId()
    const timer = setTimeout(() => {
      pendingToolCalls.delete(id)
      resolve({ code: -1, stdout: '', stderr: '工具执行超时（20 秒），命令可能卡住或需要交互输入', elapsed: timeout })
    }, timeout)
    pendingToolCalls.set(id, {
      resolve: (value) => {
        clearTimeout(timer)
        resolve(value)
      },
    })
    try {
      invoke(id)
    } catch (error) {
      clearTimeout(timer)
      pendingToolCalls.delete(id)
      resolve({ code: -1, stdout: '', stderr: error.message || '工具调用失败', elapsed: 0 })
    }
  })
}

export function canRunTools() {
  return typeof window !== 'undefined'
    && Boolean(window.DeepSleepAndroid?.executeToolCall)
}

/** 执行一条 shell 命令，返回 { code, stdout, stderr, elapsed }。 */
export function runShellTool(command, useRoot = false, timeoutMs = 45000) {
  if (!canRunTools()) {
    return Promise.resolve({ code: -1, stdout: '', stderr: '当前环境（浏览器）不支持执行命令，请使用 Android 安装版', elapsed: 0 })
  }
  // 前端等待时间必须比原生超时更长，否则原生命令还在跑、这边已经判定超时，
  // 就会出现「其实已经写好了，但回答里说没做到」。
  return waitToolCall(
    (id) => window.DeepSleepAndroid.executeToolCall(id, command, Boolean(useRoot), Number(timeoutMs) || 45000),
    Math.max(25000, (Number(timeoutMs) || 45000) + 20000),
  )
}

/** 读取设备上的文本文件。 */
export function readFileToolAndroid(path) {
  if (typeof window === 'undefined' || typeof window.DeepSleepAndroid?.readFileTool !== 'function') {
    return Promise.resolve({ code: -1, stdout: '', stderr: '当前环境不支持读取设备文件', elapsed: 0 })
  }
  return waitToolCall((id) => window.DeepSleepAndroid.readFileTool(id, path), 45000)
}

/** 打开外部 App / 链接（QQ 加群、加好友等）。 */
export function openExternalNative(url) {
  if (typeof window.DeepSleepAndroid?.openExternal !== 'function') return false
  try { return Boolean(window.DeepSleepAndroid.openExternal(url)) } catch { return false }
}
