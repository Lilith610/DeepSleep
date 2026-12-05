// 检查更新：GitHub API 直连 + 国内镜像竞速，谁先回来用谁。
// 国内直连 api.github.com 经常 135s 都不回，所以每个源都给硬超时，
// 并且同时并发，第一个返回 JSON 的就赢，其余立即 abort。

export const REPO = 'Lilith610/DeepSleep'
export const APP_VERSION = '1.3.0'

const API_BASE = `https://api.github.com/repos/${REPO}/releases/latest`
const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`

// 只留实测能通的通道：gh-proxy 在移动网络下最稳，GitHub 直连兜底。
const API_SOURCES = [
  { id: 'ghproxy', label: 'gh-proxy', url: `https://gh-proxy.com/${API_BASE}` },
  { id: 'github', label: 'GitHub', url: API_BASE },
  { id: 'ghfast', label: 'ghfast', url: `https://ghfast.top/${API_BASE}` },
]

// 下载通道：给 APK 链接套壳，第一个能用就用。
const DOWNLOAD_SOURCES = [
  { id: 'ghproxy', label: 'gh-proxy 加速', wrap: (url) => `https://gh-proxy.com/${url}` },
  { id: 'ghfast', label: 'ghfast 加速', wrap: (url) => `https://ghfast.top/${url}` },
  { id: 'github', label: 'GitHub 直连', wrap: (url) => url },
]

export const RELEASES_URL = RELEASES_PAGE
export const REPO_URL = `https://github.com/${REPO}`
export const STAR_URL = `${REPO_URL}/stargazers`
export const FORK_URL = `${REPO_URL}/fork`

function normalize(version) {
  return String(version || '')
    .trim()
    .replace(/^v/i, '')
    .split('-')[0]
}

/** 语义化版本比较：a > b 返回 1，相等 0，小于 -1。 */
export function compareVersions(a, b) {
  const pa = normalize(a).split('.').map((n) => parseInt(n, 10) || 0)
  const pb = normalize(b).split('.').map((n) => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i += 1) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x !== y) return x > y ? 1 : -1
  }
  return 0
}

function fetchJson(url, timeout, signal) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  const onAbort = () => controller.abort()
  if (signal) signal.addEventListener('abort', onAbort, { once: true })
  return fetch(url, {
    headers: { Accept: 'application/vnd.github+json' },
    signal: controller.signal,
    cache: 'no-store',
    credentials: 'omit',
  })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json()
    })
    .finally(() => {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
    })
}

function pickApkAssets(release) {
  const list = Array.isArray(release?.assets) ? release.assets : []
  return list
    .filter((asset) => /\.(apk|apks)$/i.test(asset?.name || ''))
    .map((asset) => ({
      name: asset.name,
      size: asset.size || 0,
      downloads: asset.download_count || 0,
      url: asset.browser_download_url,
      mirrors: DOWNLOAD_SOURCES.map((source) => ({
        id: source.id,
        label: source.label,
        url: source.wrap(asset.browser_download_url),
      })),
    }))
}

/**
 * 并发查询所有镜像，第一个成功的返回。
 * 全部失败时抛错，调用方显示“手动前往 Releases”。
 */
export async function checkForUpdate({ timeout = 6000 } = {}) {
  const overall = new AbortController()
  const tasks = API_SOURCES.map((source) =>
    fetchJson(source.url, timeout, overall.signal)
      .then((release) => {
        if (!release || !release.tag_name) throw new Error('bad payload')
        overall.abort()
        return { source, release }
      })
      .catch((error) => {
        throw error
      }),
  )

  try {
    const { source, release } = await Promise.any(tasks)
    const latest = normalize(release.tag_name)
    const current = normalize(APP_VERSION)
    return {
      via: source.id,
      viaLabel: source.label,
      latest,
      current,
      hasUpdate: compareVersions(latest, current) > 0,
      name: release.name || release.tag_name,
      notes: release.body || '',
      publishedAt: release.published_at || '',
      pageUrl: release.html_url || RELEASES_PAGE,
      assets: pickApkAssets(release),
    }
  } catch (error) {
    overall.abort()
    const err = new Error('update-check-failed')
    err.cause = error
    throw err
  }
}

export function formatSize(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
