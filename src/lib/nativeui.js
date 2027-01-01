/** 原生 UI 壳（DeepSleepUI）桥：主题/账号共享，浏览器里全部安全降级。 */
export function hasNativeUI() {
  return typeof window !== 'undefined' && Boolean(window.DeepSleepUI?.isAvailable?.())
}

/** 把网页当前主题推给原生（网页是业务层，启动时以网页为准）。 */
export function pushTheme(mode) {
  if (!hasNativeUI()) return
  try { window.DeepSleepUI.setTheme(mode) } catch { /* ignore */ }
}

export function pushAccent(color) {
  if (!hasNativeUI()) return
  try { window.DeepSleepUI.setAccent(color) } catch { /* ignore */ }
}

export function getNativeTheme() {
  if (!hasNativeUI()) return null
  try { return JSON.parse(window.DeepSleepUI.getTheme()) } catch { return null }
}

export function openNativeMusic() {
  if (!hasNativeUI()) return false
  try { window.DeepSleepUI.openMusic(); return true } catch { return false }
}

/** 监听原生改主题的事件：{mode, accent, hasBg} → 回调。返回取消函数。 */
export function onNativeTheme(handler) {
  if (typeof window === 'undefined') return () => {}
  const listener = (event) => handler(event?.detail || {})
  window.addEventListener('ds:theme', listener)
  return () => window.removeEventListener('ds:theme', listener)
}

/** 灵动岛开关（音乐/工作共用一个）。关闭后只用通知栏。 */
export function getIslandEnabled() {
  try {
    if (hasNativeUI() && typeof window.DeepSleepUI?.getIslandEnabled === 'function') {
      return Boolean(window.DeepSleepUI.getIslandEnabled())
    }
  } catch { /* ignore */ }
  try { return localStorage.getItem('dsc.island') !== '0' } catch { return true }
}

export function setIslandEnabled(enabled) {
  const value = Boolean(enabled)
  try {
    if (hasNativeUI() && typeof window.DeepSleepUI?.setIslandEnabled === 'function') {
      window.DeepSleepUI.setIslandEnabled(value)
    }
  } catch { /* ignore */ }
  try { localStorage.setItem('dsc.island', value ? '1' : '0') } catch { /* ignore */ }
}

/** 机器人悬浮球开关：有原生桥就走 Store + 前台服务，浏览器里降级到 localStorage。 */
export function getBotFloatEnabled() {
  try {
    if (hasNativeUI() && typeof window.DeepSleepUI?.getBotFloatEnabled === 'function') {
      return Boolean(window.DeepSleepUI.getBotFloatEnabled())
    }
  } catch { /* ignore */ }
  try { return localStorage.getItem('dsc.botfloat') === '1' } catch { return false }
}

export function setBotFloatEnabled(enabled) {
  const value = Boolean(enabled)
  try {
    if (hasNativeUI() && typeof window.DeepSleepUI?.setBotFloatEnabled === 'function') {
      window.DeepSleepUI.setBotFloatEnabled(value)
    }
  } catch { /* ignore */ }
  try { localStorage.setItem('dsc.botfloat', value ? '1' : '0') } catch { /* ignore */ }
}
