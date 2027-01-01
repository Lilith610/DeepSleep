/**
 * 免费体验模式：真正的请求在原生层发（没有 CORS），这里只负责：
 * 读额度、扣额度、拉接口池、发起一次对话并等回推事件。
 */
import { hasNativeBridge, onNativeEvent } from './native.js'

export const FREE_MODEL = 'free'

function bridge() {
  return typeof window !== 'undefined' ? window.DeepSleepAndroid : null
}

export function freeSupported() {
  const api = bridge()
  return Boolean(hasNativeBridge() && api && typeof api.freeChat === 'function')
}

function parse(json, fallback) {
  try {
    const value = JSON.parse(json)
    return value && typeof value === 'object' ? value : fallback
  } catch {
    return fallback
  }
}

export function getFreeQuota() {
  const api = bridge()
  if (!api || typeof api.freeQuotaState !== 'function') return null
  try {
    return parse(api.freeQuotaState(), null)
  } catch {
    return null
  }
}

export function getFreePool() {
  const api = bridge()
  if (!api || typeof api.freePoolState !== 'function') return null
  try {
    return parse(api.freePoolState(), null)
  } catch {
    return null
  }
}

/** 每轮提问扣一次；返回扣完后的额度状态，ok=false 表示已经用完。 */
export function consumeFreeQuota() {
  const api = bridge()
  if (!api || typeof api.consumeFreeQuota !== 'function') {
    return { available: false, ok: false, remaining: 0, limit: 0, used: 0 }
  }
  try {
    return parse(api.consumeFreeQuota(), { available: false, ok: false })
  } catch {
    return { available: false, ok: false }
  }
}

/** 拉取接口池，等 free-pool 事件回来。 */
export function refreshFreePool(url) {
  const api = bridge()
  if (!api || typeof api.refreshFreePool !== 'function') {
    return Promise.reject(new Error('当前版本不支持免费节点'))
  }
  return new Promise((resolve) => {
    let done = false
    const off = onNativeEvent((payload) => {
      if (payload?.type !== 'free-pool' || done) return
      done = true
      off?.()
      resolve(payload)
    })
    // 兜底：别让前端永远转圈
    window.setTimeout(() => {
      if (done) return
      done = true
      off?.()
      resolve({ ok: false, error: '拉取超时，检查一下网络或地址' })
    }, 20000)
    try {
      api.refreshFreePool(url || '')
    } catch (error) {
      done = true
      off?.()
      resolve({ ok: false, error: error?.message || '拉取失败' })
    }
  })
}

let seq = 0

/** 发起一次免费对话；返回 { ok, content, reasoning, code, error, quota }。 */
export function freeChat({ messages, system = '', timeoutMs = 60000 }) {
  const api = bridge()
  if (!api || typeof api.freeChat !== 'function') {
    return Promise.resolve({ ok: false, code: 'NO_BRIDGE', error: '免费模式需要 App 环境' })
  }
  seq += 1
  const requestId = `free_${Date.now()}_${seq}`
  return new Promise((resolve) => {
    let done = false
    const finish = (payload) => {
      if (done) return
      done = true
      off?.()
      window.clearTimeout(timer)
      resolve(payload)
    }
    const off = onNativeEvent((payload) => {
      if (payload?.type !== 'free-chat' || payload.id !== requestId) return
      finish(payload)
    })
    const timer = window.setTimeout(() => {
      finish({ ok: false, code: 'TIMEOUT', error: '免费节点响应太慢，先停一下' })
    }, timeoutMs)
    try {
      api.freeChat(requestId, JSON.stringify({ messages, system }))
    } catch (error) {
      finish({ ok: false, code: 'BAD_REQUEST', error: error?.message || '请求失败' })
    }
  })
}

/** 逐节点测速，等 free-probe 事件回来。 */
export function probeFreePool(timeoutMs = 40000) {
  const api = bridge()
  if (!api || typeof api.probeFreePool !== 'function') {
    return Promise.resolve([])
  }
  return new Promise((resolve) => {
    let done = false
    const off = onNativeEvent((payload) => {
      if (payload?.type !== 'free-probe' || done) return
      done = true
      off?.()
      window.clearTimeout(timer)
      resolve(Array.isArray(payload.results) ? payload.results : [])
    })
    const timer = window.setTimeout(() => {
      if (done) return
      done = true
      off?.()
      resolve([])
    }, timeoutMs)
    try {
      api.probeFreePool()
    } catch {
      done = true
      off?.()
      resolve([])
    }
  })
}
