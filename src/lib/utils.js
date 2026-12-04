export function cn(...parts) {
  return parts.filter(Boolean).join(' ')
}

export function formatClock(dateLike) {
  const date = new Date(dateLike)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date)
}

export function formatShortDate(dateLike) {
  const date = new Date(dateLike)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameYear = date.getFullYear() === now.getFullYear()
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(date)
}

export function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

export function relativeGroup(dateLike) {
  const date = new Date(dateLike)
  const today = startOfDay(new Date())
  const target = startOfDay(date)
  const diff = Math.round((today - target) / 86400000)
  if (diff <= 0) return '今天'
  if (diff < 7) return '7 天内'
  if (diff < 30) return '30 天内'
  return '更早'
}

export function groupSessions(sessions) {
  const pinned = []
  const groups = new Map([
    ['今天', []],
    ['7 天内', []],
    ['30 天内', []],
    ['更早', []],
  ])
  for (const session of sessions) {
    if (session.pinned) {
      pinned.push(session)
    } else {
      const key = relativeGroup(session.updatedAt)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(session)
    }
  }
  return {
    pinned,
    groups: [...groups.entries()].filter(([, list]) => list.length),
  }
}

export function sessionPreview(session) {
  const last = [...(session.messages || [])].reverse().find((message) => message.content?.trim())
  return (last?.content || '还没有消息').replace(/[#>*`\n]/g, ' ').slice(0, 80)
}

export function uid(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return `${prefix}-${crypto.randomUUID()}`
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

export function timeGreeting() {
  const hour = new Date().getHours()
  if (hour < 6) return '夜深了'
  if (hour < 11) return '早上好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

export function approxTokens(text = '') {
  return Math.max(1, Math.ceil(text.length / 1.8))
}
