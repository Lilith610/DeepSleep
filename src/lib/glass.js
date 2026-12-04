/**
 * 液态玻璃模糊强度：全局一个 CSS 变量，所有 backdrop-filter 都读它。
 * 调到 0 时同时关闭 backdrop-filter 图层（不是 blur(0)，那样照样要合成），性能最好。
 */
const KEY = 'dsc.glassBlur'
export const GLASS_MIN = 0
export const GLASS_MAX = 24
export const GLASS_DEFAULT = 18

export function getGlassBlur() {
  try {
    const raw = Number(localStorage.getItem(KEY))
    if (Number.isFinite(raw) && raw >= GLASS_MIN && raw <= GLASS_MAX) return raw
  } catch { /* ignore */ }
  return GLASS_DEFAULT
}

export function applyGlassBlur(value) {
  const blur = Math.max(GLASS_MIN, Math.min(GLASS_MAX, Number(value) || 0))
  const level = blur / GLASS_MAX
  try {
    const root = document.documentElement
    root.style.setProperty('--ds-glass-blur', `${blur}px`)
    // 由模糊强度派生的玻璃层次：低模糊时更通透、边缘更亮；高模糊时更厚、高光更柔。
    // 所有这些都在 CSS 里用 calc() 一次算完，切换时只改一个变量，不重排。
    root.style.setProperty('--ds-glass-level', level.toFixed(3))
    root.style.setProperty('--ds-glass-tint', (0.34 + level * 0.3).toFixed(3))
    root.style.setProperty('--ds-glass-sat', `calc(100% + ${Math.round(level * 90)}%)`)
    root.style.setProperty('--ds-glass-shine', (0.06 + level * 0.22).toFixed(3))
    root.style.setProperty('--ds-glass-edge', (0.05 + level * 0.14).toFixed(3))
    root.classList.toggle('glass-off', blur <= 0)
    root.classList.toggle('glass-low', blur > 0 && blur <= 7)
    root.classList.toggle('glass-mid', blur > 7 && blur < 16)
    root.classList.toggle('glass-high', blur >= 16)
    localStorage.setItem(KEY, String(blur))
  } catch { /* ignore */ }
  return blur
}

export function initGlass() {
  applyGlassBlur(getGlassBlur())
}
