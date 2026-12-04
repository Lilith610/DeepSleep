/**
 * 联网能力：搜索 + 读网页。
 *
 * 为什么需要这一层：App 跑在 file:// 的 WebView 里，直接 fetch 跨域会被 CORS
 * 全部挡掉——表现就是「AI 在客户端里失去了联网能力」。所以请求统一走原生
 * httpFetch（Android 侧 HttpURLConnection），浏览器里再降级成普通 fetch。
 */
import { hasNativeBridge } from './native.js'

const SEARCH_TIMEOUT = 18000
const FETCH_TIMEOUT = 22000
const MAX_TEXT = 12000

/* ------------------------------ 原生 HTTP ------------------------------ */

const pending = new Map()
let dispatcherInstalled = false

function installDispatcher() {
  if (dispatcherInstalled || typeof window === 'undefined') return
  dispatcherInstalled = true
  const previous = window.DeepSleepNativeEvent
  window.DeepSleepNativeEvent = (payload) => {
    try {
      const data = typeof payload === 'string' ? JSON.parse(payload) : payload
      if (data?.type === 'http-result') {
        const entry = pending.get(data.id)
        if (entry) {
          pending.delete(data.id)
          window.clearTimeout(entry.timer)
          entry.resolve({
            ok: Number(data.code) >= 200 && Number(data.code) < 400,
            status: Number(data.code) || 0,
            body: data.body || '',
            error: data.error || '',
          })
        }
      }
    } catch { /* 其它事件交给 native.js 的总线 */ }
    try { previous?.(payload) } catch { /* ignore */ }
  }
}

function newId() {
  return `http-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function hasNativeHttp() {
  return hasNativeBridge() && typeof window.DeepSleepAndroid?.httpFetch === 'function'
}

export function httpGet(url, timeout = FETCH_TIMEOUT) {
  const target = String(url || '').trim()
  if (!/^https?:\/\//i.test(target)) {
    return Promise.resolve({ ok: false, status: 0, body: '', error: '只支持 http/https 链接' })
  }
  if (hasNativeHttp()) {
    installDispatcher()
    return new Promise((resolve) => {
      const id = newId()
      const timer = window.setTimeout(() => {
        pending.delete(id)
        resolve({ ok: false, status: 0, body: '', error: `请求超时（${Math.round(timeout / 1000)} 秒）` })
      }, timeout)
      pending.set(id, { resolve, timer })
      try {
        window.DeepSleepAndroid.httpFetch(id, target)
      } catch (error) {
        window.clearTimeout(timer)
        pending.delete(id)
        resolve({ ok: false, status: 0, body: '', error: error.message || '原生请求失败' })
      }
    })
  }
  // 浏览器：直连（不少站点没有 CORS 头，会失败——这是浏览器版的固有限制）
  return fetch(target, { headers: { Accept: 'text/html,application/json,text/plain,*/*' } })
    .then(async (response) => ({
      ok: response.ok,
      status: response.status,
      body: await response.text(),
      error: response.ok ? '' : `HTTP ${response.status}`,
    }))
    .catch((error) => ({ ok: false, status: 0, body: '', error: error.message || '网络请求失败' }))
}

/* ------------------------------ HTML 处理 ------------------------------ */

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', middot: '·', ldquo: '“', rdquo: '”',
}

export function decodeEntities(text = '') {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? match)
}

export function stripTags(html = '') {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/(p|div|section|article|li|h[1-6]|tr|br)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function absoluteUrl(href = '', base) {
  let url = decodeEntities(href).trim()
  if (!url) return ''
  // DuckDuckGo 的跳转链接：//duckduckgo.com/l/?uddg=<编码后的真实地址>
  const wrapped = url.match(/[?&]uddg=([^&]+)/)
  if (wrapped) {
    try { url = decodeURIComponent(wrapped[1]) } catch { /* 保留原值 */ }
  }
  if (url.startsWith('//')) url = `https:${url}`
  if (url.startsWith('/')) {
    try { url = new URL(url, base).toString() } catch { return '' }
  }
  return /^https?:\/\//i.test(url) ? url : ''
}

/* ------------------------------- 搜索 -------------------------------- */

const SEARCH_ENDPOINTS = [
  { name: 'duckduckgo-html', url: (q) => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, parse: parseDuckHtml },
  { name: 'duckduckgo-lite', url: (q) => `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}`, parse: parseDuckLite },
  { name: 'bing', url: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=zh-hans`, parse: parseBing },
]

function parseDuckHtml(html, base) {
  const results = []
  const blocks = html.split(/class="[^"]*result__body[^"]*"/i).slice(1)
  for (const block of blocks) {
    const link = block.match(/<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
    if (!link) continue
    const snippet = block.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|td|div)>/i)
    results.push({
      title: stripTags(link[2]).slice(0, 200),
      url: absoluteUrl(link[1], base),
      snippet: snippet ? stripTags(snippet[1]).slice(0, 500) : '',
    })
    if (results.length >= 8) break
  }
  return results
}

function parseDuckLite(html, base) {
  const results = []
  const linkRe = /<a[^>]*class="[^"]*result-link[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
  let match
  while ((match = linkRe.exec(html)) && results.length < 8) {
    results.push({
      title: stripTags(match[2]).slice(0, 200),
      url: absoluteUrl(match[1], base),
      snippet: '',
    })
  }
  if (!results.length) return parseDuckHtml(html, base)
  return results
}

function parseBing(html, base) {
  const results = []
  const itemRe = /<li class="b_algo"[\s\S]*?<h2[^>]*>([\s\S]*?)<\/h2>([\s\S]*?)<\/li>/gi
  let match
  while ((match = itemRe.exec(html)) && results.length < 8) {
    const titleBlock = match[1]
    const link = titleBlock.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
    if (!link) continue
    const snippet = match[2].match(/<p[^>]*>([\s\S]*?)<\/p>/i)
    results.push({
      title: stripTags(link[2]).slice(0, 200),
      url: absoluteUrl(link[1], base),
      snippet: snippet ? stripTags(snippet[1]).slice(0, 500) : '',
    })
  }
  return results
}

/**
 * 联网检索。返回 { ok, provider, results: [{title,url,snippet}], error }
 */
export async function searchWeb(query, { limit = 6 } = {}) {
  const text = String(query || '').trim()
  if (!text) return { ok: false, provider: '', results: [], error: '搜索词为空' }
  const errors = []
  for (const endpoint of SEARCH_ENDPOINTS) {
    const url = endpoint.url(text)
    const response = await httpGet(url, SEARCH_TIMEOUT)
    if (!response.ok) {
      errors.push(`${endpoint.name}: ${response.error || `HTTP ${response.status}`}`)
      continue
    }
    let results = []
    try { results = endpoint.parse(response.body, url) } catch (error) { errors.push(`${endpoint.name}: ${error.message}`) }
    results = results.filter((item) => item.url).slice(0, limit)
    if (results.length) return { ok: true, provider: endpoint.name, results, error: '' }
    errors.push(`${endpoint.name}: 没有解析到结果`)
  }
  return {
    ok: false,
    provider: '',
    results: [],
    error: `检索失败：${errors.join('；') || '未知原因'}`,
  }
}

/**
 * 打开一个网页并抽出正文（去掉脚本、样式、标签），供模型阅读。
 * 返回 { ok, url, title, text, error }
 */
export async function readWebPage(url) {
  const response = await httpGet(url, FETCH_TIMEOUT)
  if (!response.ok) {
    return { ok: false, url, title: '', text: '', error: response.error || `HTTP ${response.status}` }
  }
  const html = response.body || ''
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  const text = stripTags(html).slice(0, MAX_TEXT)
  return {
    ok: Boolean(text),
    url,
    title: titleMatch ? decodeEntities(titleMatch[1]).trim() : '',
    text,
    error: text ? '' : '页面里没有可读文本（可能是纯前端渲染或需要登录）',
  }
}
