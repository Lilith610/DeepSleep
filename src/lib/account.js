/** 本地账号昵称：存 localStorage，设置页可改，侧边栏同步显示。 */
import { useEffect, useState } from 'react'

const KEY = 'dsc.accountName'
const EVENT = 'dsc:account-name'
export const DEFAULT_ACCOUNT_NAME = '本地账号'

export function loadAccountName() {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved && saved.trim()) return saved.trim()
  } catch { /* ignore */ }
  return DEFAULT_ACCOUNT_NAME
}

export function saveAccountName(name) {
  const next = String(name || '').trim().slice(0, 24)
  try {
    if (!next || next === DEFAULT_ACCOUNT_NAME) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, next)
  } catch { /* ignore */ }
  try { window.dispatchEvent(new CustomEvent(EVENT)) } catch { /* ignore */ }
  return next || DEFAULT_ACCOUNT_NAME
}

/** 订阅昵称变化，返回 [name, setName]。 */
export function useAccountName() {
  const [name, setName] = useState(loadAccountName)
  useEffect(() => {
    const sync = () => setName(loadAccountName())
    window.addEventListener(EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])
  return [name, (next) => setName(saveAccountName(next))]
}
