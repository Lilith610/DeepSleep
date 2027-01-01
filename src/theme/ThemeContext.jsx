import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { pushTheme, onNativeTheme } from '../lib/nativeui.js'

const ThemeContext = createContext(null)

const STORAGE_KEY = 'dsc.theme.mode'
const IMAGE_KEY = 'dsc.theme.image'

export const THEME_OPTIONS = [
  { id: 'dark', label: '深色', desc: '沉浸式暗色界面' },
  { id: 'light', label: '浅色', desc: '通透的浅灰玻璃' },
  { id: 'system', label: '跟随系统', desc: '随设备外观自动切换' },
  { id: 'custom', label: '自定义背景', desc: '用自己的图片作底' },
]

function readStoredMode() {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return THEME_OPTIONS.some((item) => item.id === value) ? value : 'dark'
  } catch {
    return 'dark'
  }
}

function readStoredImage() {
  try {
    return localStorage.getItem(IMAGE_KEY) || ''
  } catch {
    return ''
  }
}

/** 将图片压到适合做背景的尺寸，避免把几 MB 的原图塞进 localStorage。 */
export function prepareBackgroundImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('请选择图片文件'))
      return
    }
    if (file.size > 15 * 1024 * 1024) {
      reject(new Error('图片请小于 15MB'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.onload = () => {
      const image = new Image()
      image.onerror = () => reject(new Error('图片解析失败'))
      image.onload = () => {
        const maxEdge = 1800
        const ratio = Math.min(1, maxEdge / Math.max(image.width, image.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(image.width * ratio)
        canvas.height = Math.round(image.height * ratio)
        const context = canvas.getContext('2d')
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.82))
      }
      image.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

export function ThemeProvider({ children }) {
  const [mode, setModeState] = useState(readStoredMode)
  const [customImage, setCustomImageState] = useState(readStoredImage)
  const [systemDark, setSystemDark] = useState(() => {
    if (typeof window === 'undefined') return true
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  })

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = (event) => setSystemDark(event.matches)
    setSystemDark(media.matches)
    media.addEventListener?.('change', handleChange)
    return () => media.removeEventListener?.('change', handleChange)
  }, [])

  const resolvedTheme = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode

  // 启动时把网页主题同步给原生壳；原生改主题时反向更新网页。
  useEffect(() => { pushTheme(mode) }, [mode])
  useEffect(() => onNativeTheme((detail) => {
    const next = detail?.mode
    if (!next || next === mode) return
    if (!THEME_OPTIONS.some((item) => item.id === next)) return
    setModeState(next)
    try { localStorage.setItem(STORAGE_KEY, next) } catch { /* ignore */ }
  }), [mode])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = resolvedTheme
    root.classList.toggle('dark', resolvedTheme === 'dark' || resolvedTheme === 'custom')
    root.style.setProperty('--custom-image', customImage ? `url("${customImage}")` : 'none')
    root.style.setProperty('color-scheme', resolvedTheme === 'light' ? 'light' : 'dark')
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', resolvedTheme === 'light' ? '#F3F4F7' : '#171717')
  }, [resolvedTheme, customImage])

  const setMode = useCallback((next) => {
    const root = document.documentElement
    // 主题切换只改变量，不做整页快照动画；这是性能优先的关键。
    root.classList.add('theme-instant')
    setModeState(next)
    pushTheme(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // 忽略隐私模式下不可写的存储。
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => root.classList.remove('theme-instant'))
    })
  }, [])

  const setCustomImage = useCallback(async (file) => {
    const dataUrl = await prepareBackgroundImage(file)
    setCustomImageState(dataUrl)
    setMode('custom')
    try {
      localStorage.setItem(IMAGE_KEY, dataUrl)
    } catch {
      // 背景过大时仍可在当前会话使用，只是不持久化。
    }
    return dataUrl
  }, [setMode])

  const clearCustomImage = useCallback(() => {
    setCustomImageState('')
    try {
      localStorage.removeItem(IMAGE_KEY)
    } catch {
      // ignore
    }
    setMode('dark')
  }, [setMode])

  const value = useMemo(() => ({
    mode,
    resolvedTheme,
    isDark: resolvedTheme !== 'light',
    customImage,
    setMode,
    setCustomImage,
    clearCustomImage,
    systemDark,
  }), [mode, resolvedTheme, customImage, setMode, setCustomImage, clearCustomImage, systemDark])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme must be used inside ThemeProvider')
  return value
}
