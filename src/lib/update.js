// 检查更新：GitHub API 直连 + 国内镜像竞速，谁先回来用谁。
// 国内直连 api.github.com 经常 135s 都不回，所以每个源都给硬超时，
// 并且同时并发，第一个返回 JSON 的就赢，其余立即 abort。

export const REPO = 'Lilith610/DeepSleep'
export const APP_VERSION = '1.5.1'

/**
 * 每次发版往这里加一条，App 启动时若本地没看过这个版本就弹一次公告。
 * 这样"更新通知"不依赖服务器，跟着 APK 一起走；QQ 群那边的通知由发布流程手动发。
 */
export const RELEASES = [
  {
    version: '1.5.1',
    title: '1.5.1 · QQ 官方机器人上线，音乐与免费体验升级',
    date: '2027-01-01',
    items: [
      'QQ 官方机器人：接入官方 API / WebSocket 网关，支持单聊、群 @、频道、本地规则与 AI 回复。',
      '群管能力：成员/权限查询、禁言、移除、入群审批、黑名单与审计日志。',
      '机器人独立液态玻璃面板与悬浮球，后台保活；群聊可选 @ 触发、智能插话或消息汇总。',
      '原生音乐播放器支持网易云扫码登录、每日推荐、歌单、歌词与下载，接入通知栏/灵动岛控制。',
      '免费体验升级为原生接口池：每日 20 次，支持节点测速、刷新与自动切换。',
      '支持自定义模型（GPT / 第三方 / 本地 Ollama / LM Studio）和按会话选择工作区。',
    ],
  },
  {
    version: '1.5.0',
    title: '1.5.0 · 原生音乐播放器，液态玻璃全新体验',
    date: '2026-12-22',
    items: [
      '原生音乐播放器（液态玻璃）：每日推荐、搜索、播放、歌词自动匹配、下载。',
      '支持在应用内登录网易云 / QQ音乐 / 酷狗，扫码或账号登录都行。',
      '网页版播放器保留，搜索、本地音乐、收藏、播放模式都还在。',
      '免费体验模式：每天 20 次，不填 Key 也能聊（Free 走内置公益节点）。',
      '看板娘表情动作全面翻新。',
    ],
  },
  {
    version: '1.4.0',
    title: '1.4.0 · 免费体验模式（每天 20 次）',
    date: '2025-12-10',
    items: [
      '输入框模型切换变成 Free / API：Free 走内置公益节点，不填 Key 也能聊。',
      '每天 20 次免费额度，Agent 一轮里多次请求只算 1 次；剩余 ≤5 次会在输入框上方提醒。',
      '设置里新增「免费试用」：额度、设备指纹、节点池、刷新地址都能看。',
      '额度用完弹液态玻璃提示，引导填自己的 Key 或等明天。',
    ],
  },
  {
    version: '1.3.4',
    title: '1.3.4 · 联网搜索开关、多版本回复、来源不再闪退',
    date: '2025-12-09',
    items: [
      '输入框旁边多了「联网搜索」：开了就用 DeepSeek 官方服务端搜索，模型自己决定搜不搜。',
      '回答底部显示参考来源，点来源可以直接打开网页，不会再让 App 崩掉。',
      '重新生成 / 修改回答会记成版本，左右箭头能在任意版本之间来回切。',
      '深度思考图标换成了收拢的螺旋，不再是那个像章鱼的原子。',
    ],
  },
  {
    version: '1.3.3',
    title: '1.3.3 · 切后台不再断线，能力提示词重写',
    date: '2025-12-09',
    items: [
      '切到别的应用时不再弹 Network error：断流会自动重连，已收到的内容也保留。',
      'AI 在提示词里就能读到「无障碍已开启」，不会再张口就说自己没权限。',
      'AI 回复里不再列一长串小标题，聊天模式回答更像人话。',
      '看板娘点一下就反应，台词和动作更丰富。',
      '自定义 Live2D 模型上传前会校验，坏包不会再把页面搞崩。',
    ],
  },
  {
    version: '1.3.2',
    title: '1.3.2 · 工具执行更快、记录可折叠',
    date: '2025-12-08',
    items: [
      'Shizuku / root 通道探测后复用，命令执行更快。',
      '执行记录支持一键折叠。',
      'Live2D 加载失败自动回退内建形象。',
    ],
  },
]

const SEEN_RELEASE_KEY = 'dsc.seenRelease'

/** 有没有没看过的新版本公告；有就返回那条 release。 */
export function pendingRelease() {
  try {
    const seen = localStorage.getItem(SEEN_RELEASE_KEY)
    if (!seen) return RELEASES[0] || null
    const latest = RELEASES[0]
    if (!latest) return null
    return compareVersions(latest.version, seen) > 0 ? latest : null
  } catch {
    return RELEASES[0] || null
  }
}

export function markReleaseSeen(version) {
  try { localStorage.setItem(SEEN_RELEASE_KEY, version || APP_VERSION) } catch { /* ignore */ }
}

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
