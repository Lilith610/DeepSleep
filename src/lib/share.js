/**
 * 分享 / 复制 / 长图渲染的轻量工具。
 *
 * 设计原则：
 * - 所有能力都做安全降级，普通浏览器、Android WebView、桌面端都能用。
 * - 不引入任何第三方依赖。
 * - 函数本身不直接依赖 React，方便在任意组件中复用。
 */

const BRAND = 'DeepSleep'
const FAVICON_ENDPOINT = 'https://www.google.com/s2/favicons'

/* ------------------------------- markdown ------------------------------- */

/**
 * 去掉 markdown 语法符号，保留可读纯文本。
 * 代码块（三反引号）按约定保留，方便分享后仍然可读。
 */
export function stripMarkdown(input = '') {
  const text = String(input ?? '').replace(/\r\n?/g, '\n')
  if (!text) return ''

  const lines = text.split('\n')
  const output = []
  let inCode = false
  let inTableRule = false

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inCode = !inCode
      output.push(line.replace(/^\s+/, ''))
      continue
    }
    if (inCode) {
      output.push(line)
      continue
    }

    let value = line

    // 表格分隔线（|---|:---:|）直接丢弃。
    if (/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(value) && value.includes('-')) {
      inTableRule = true
      continue
    }
    if (inTableRule && /^\s*\|/.test(value)) {
      // 表格数据行保留文字，去掉竖线语法。
      value = value
        .replace(/^\s*\|/, '')
        .replace(/\|\s*$/, '')
        .replace(/\s*\|\s*/g, ' · ')
        .trim()
    }
    inTableRule = false

    // 图片 / 链接：保留可读文字。
    value = value.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    value = value.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, '$1')
    value = value.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')

    // 表格行去掉竖线，保留单元格文字。
    if (/^\s*\|.*\|\s*$/.test(value)) {
      value = value.replace(/^\s*\|/, '').replace(/\|\s*$/, '').replace(/\s*\|\s*/g, ' · ')
    }

    // 标题、引用、任务列表、分隔线。
    value = value.replace(/^\s{0,3}#{1,6}\s+/, '')
    value = value.replace(/^\s{0,3}>\s?/, '')
    value = value.replace(/^(\s*)[-*+]\s+\[[ xX]\]\s+/, '$1- ')
    value = value.replace(/^\s{0,3}([-*_])\s*(?:\1\s*){2,}$/, '')

    // 行内代码保留内容。
    value = value.replace(/`([^`]+)`/g, '$1')
    // 粗体 / 斜体 / 删除线。
    value = value.replace(/(\*\*|__)(.*?)\1/g, '$2')
    value = value.replace(/(~~)(.*?)\1/g, '$2')
    value = value.replace(/(^|[^*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?!\*)/g, '$1$2')
    value = value.replace(/(^|[\s(（"'_])_([^\s_](?:[^_\n]*[^\s_])?)_(?=$|[\s)）.,!?，。！？"'_])/g, '$1$2')
    // 转义字符。
    value = value.replace(/\\([\\`*_{}[\]()#+\-.!>])/g, '$1')
    // HTML 标签。
    value = value.replace(/<\/?[a-zA-Z][^>]*>/g, '')
    // 行尾多余空白。
    value = value.replace(/[ \t]+$/, '')

    output.push(value)
  }

  return output.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/* ------------------------------- clipboard ------------------------------ */

function legacyCopy(text) {
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', 'readonly')
    area.style.position = 'fixed'
    area.style.top = '0'
    area.style.left = '-9999px'
    area.style.opacity = '0'
    area.style.fontSize = '12pt'
    document.body.appendChild(area)
    const selection = document.getSelection()
    const savedRanges = []
    if (selection) {
      for (let index = 0; index < selection.rangeCount; index += 1) {
        savedRanges.push(selection.getRangeAt(index))
      }
    }
    area.select()
    area.setSelectionRange(0, area.value.length)
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    if (selection && savedRanges.length) {
      selection.removeAllRanges()
      savedRanges.forEach((range) => selection.addRange(range))
    }
    return ok
  } catch {
    return false
  }
}

/**
 * 统一复制入口：优先 Clipboard API，失败时回退到 textarea + execCommand。
 * @returns {Promise<boolean>}
 */
export async function copyText(text) {
  const value = String(text ?? '')
  if (!value) return false
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // 继续走兜底方案。
  }
  return legacyCopy(value)
}

/* -------------------------------- sources ------------------------------- */

export function domainOf(url = '') {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return String(url).replace(/^https?:\/\//, '').split('/')[0].replace(/^www\./, '')
  }
}

export function faviconFor(url = '', size = 64) {
  const domain = domainOf(url)
  if (!domain) return ''
  return `${FAVICON_ENDPOINT}?domain=${encodeURIComponent(domain)}&sz=${size}`
}

function trimUrl(value = '') {
  return String(value).trim().replace(/[.,;:!?，。；：！？、）)】\]>》"']+$/u, '')
}

function normalizeSource(item) {
  if (!item) return null
  if (typeof item === 'string') {
    const url = trimUrl(item)
    if (!/^https?:\/\//i.test(url)) return null
    return { url, title: domainOf(url), domain: domainOf(url) }
  }
  const url = trimUrl(item.url || item.link || item.href || '')
  if (!/^https?:\/\//i.test(url)) return null
  const domain = domainOf(url)
  return {
    url,
    title: String(item.title || item.name || item.label || domain).trim() || domain,
    domain: String(item.domain || domain).replace(/^www\./, ''),
    icon: typeof item.icon === 'string' && /^https?:\/\//i.test(item.icon) ? item.icon : '',
  }
}

/**
 * 从消息内容里提取参考链接；显式 sources 优先，最多 6 条并去重。
 */
export function extractSources(content = '', explicitSources = null, limit = 6) {
  const result = []
  const seen = new Set()
  const push = (item) => {
    const source = normalizeSource(item)
    if (!source) return
    const key = source.url.replace(/\/+$/, '').toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    // 优先用 DeepSeek 返回的站点图标；没有就别去第三方拉（国内经常连不上，还会拖慢首屏）。
    result.push({ ...source, favicon: source.icon || '' })
  }

  if (Array.isArray(explicitSources)) explicitSources.forEach(push)

  // 消息自带 sources 时直接使用，不再从正文里二次猜测。
  if (result.length) return result.slice(0, limit)

  const text = String(content || '')
  if (text) {
    const markdownLink = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\)/g
    let match = markdownLink.exec(text)
    while (match && result.length < limit) {
      push({ url: match[2], title: match[1] })
      match = markdownLink.exec(text)
    }

    const bareUrl = /https?:\/\/[^\s<>"'`）)】\]}，。；：！？、》「」]+/g
    match = bareUrl.exec(text)
    while (match && result.length < limit) {
      push(match[0])
      match = bareUrl.exec(text)
    }
  }

  return result.slice(0, limit)
}

/* ------------------------------- share text ----------------------------- */

function resolveTranslator(t) {
  return typeof t === 'function' ? t : (source) => source
}

/**
 * 分享文本。降级顺序：
 * 1. navigator.share（Android WebView / Chrome 会弹出微信、QQ 等系统面板）
 * 2. window.DeepSleepAndroid.shareText（原生桥）
 * 3. 复制内容并提示手动粘贴
 * 4. 返回 failed，由调用方提示
 *
 * @returns {Promise<'system'|'bridge'|'clipboard'|'failed'|'cancelled'>}
 */
export async function shareText(text, { title = BRAND, notify, t } = {}) {
  const tr = resolveTranslator(t)
  const body = String(text ?? '').trim()
  if (!body) {
    notify?.(tr('没有可分享的内容'), 'error')
    return 'failed'
  }
  const payload = title ? `${title}\n\n${body}` : body

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: title || BRAND, text: payload })
      return 'system'
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled'
      // 其他错误继续降级。
    }
  }

  const bridge = typeof window !== 'undefined' ? window.DeepSleepAndroid : null
  if (bridge && typeof bridge.shareText === 'function') {
    try {
      const accepted = bridge.shareText(payload)
      if (accepted !== false) return 'bridge'
    } catch {
      // 继续降级。
    }
  }

  if (await copyText(payload)) {
    notify?.(tr('内容已复制，打开微信或 QQ 粘贴发送'), 'success', 4200)
    return 'clipboard'
  }

  notify?.(tr('分享失败，请稍后重试'), 'error', 3600)
  return 'failed'
}

/* ------------------------------- share image ---------------------------- */

const FONT_STACK = '"PingFang SC", "HarmonyOS Sans SC", "Noto Sans SC", "Microsoft YaHei", ui-sans-serif, system-ui, sans-serif'
const MONO_STACK = '"SFMono-Regular", "JetBrains Mono", Consolas, monospace'

function palette() {
  const dark = typeof document === 'undefined' || document.documentElement.dataset.theme !== 'light'
  if (dark) {
    return {
      dark,
      bg: '#141519',
      bg2: '#1b1d24',
      card: '#1f2128',
      text: '#f0f1f5',
      sub: '#a3a6b2',
      faint: '#6f7280',
      accent: '#6b89ff',
      accent2: '#38d9f5',
      line: 'rgba(255,255,255,0.09)',
      code: 'rgba(0,0,0,0.28)',
    }
  }
  return {
    dark,
    bg: '#eef1f7',
    bg2: '#f8f9fc',
    card: '#ffffff',
    text: '#1c1e23',
    sub: '#5d6370',
    faint: '#8b909c',
    accent: '#3f5ce0',
    accent2: '#0ea5c6',
    line: 'rgba(20,26,40,0.09)',
    code: 'rgba(31,40,61,0.06)',
  }
}

function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

/** 按字符测量换行，兼顾英文单词与长 URL。 */
function wrapText(ctx, text, maxWidth) {
  const lines = []
  const paragraphs = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  for (const paragraph of paragraphs) {
    if (!paragraph) {
      lines.push('')
      continue
    }
    let line = ''
    for (const char of Array.from(paragraph)) {
      const next = line + char
      if (line && ctx.measureText(next).width > maxWidth) {
        // 行尾空格不保留。
        lines.push(line.replace(/\s+$/, ''))
        line = char === ' ' ? '' : char
      } else {
        line = next
      }
    }
    if (line) lines.push(line)
  }
  return lines
}

function formatShareDate(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(date)
  } catch {
    return date.toLocaleString()
  }
}

/**
 * 现场绘制分享长图并返回 Blob（失败返回 null）。
 * 画布宽度固定 720 CSS 像素，高度上限 4000 CSS 像素，超出时截断。
 */
export function renderShareImage(text, { title = BRAND, maxHeight = 4000 } = {}) {
  return new Promise((resolve) => {
    try {
      if (typeof document === 'undefined') {
        resolve(null)
        return
      }
      const colors = palette()
      const cssWidth = 720
      const padding = 44
      const contentWidth = cssWidth - padding * 2
      const dpr = Math.min(2, Math.max(1, (typeof window !== 'undefined' && window.devicePixelRatio) || 1))

      const measureCanvas = document.createElement('canvas')
      const measure = measureCanvas.getContext('2d')
      if (!measure) {
        resolve(null)
        return
      }

      const bodyFont = `25px ${FONT_STACK}`
      const lineHeight = 43
      measure.font = bodyFont
      const bodyLines = wrapText(measure, stripMarkdown(text), contentWidth)

      const headerHeight = 148
      const footerHeight = 104
      const bodyPaddingTop = 26
      const bodyPaddingBottom = 34
      const available = Math.max(120, maxHeight - headerHeight - footerHeight - bodyPaddingTop - bodyPaddingBottom)
      const maxLines = Math.max(1, Math.floor(available / lineHeight))
      const truncated = bodyLines.length > maxLines
      const visibleLines = truncated ? bodyLines.slice(0, maxLines) : bodyLines
      if (truncated && visibleLines.length) {
        visibleLines[visibleLines.length - 1] = `${visibleLines[visibleLines.length - 1].replace(/\s+$/, '')}…`
      }

      const bodyHeight = Math.max(lineHeight, visibleLines.length * lineHeight)
      const cssHeight = Math.min(
        maxHeight,
        headerHeight + bodyPaddingTop + bodyHeight + bodyPaddingBottom + footerHeight,
      )

      const canvas = document.createElement('canvas')
      canvas.width = Math.round(cssWidth * dpr)
      canvas.height = Math.round(cssHeight * dpr)
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        resolve(null)
        return
      }
      ctx.scale(dpr, dpr)

      // 背景与顶部光晕。
      const background = ctx.createLinearGradient(0, 0, cssWidth, cssHeight)
      background.addColorStop(0, colors.bg)
      background.addColorStop(0.55, colors.bg)
      background.addColorStop(1, colors.bg2)
      ctx.fillStyle = background
      ctx.fillRect(0, 0, cssWidth, cssHeight)

      const glow = ctx.createRadialGradient(cssWidth - 40, 10, 10, cssWidth - 40, 10, 360)
      glow.addColorStop(0, colors.dark ? 'rgba(107,137,255,0.26)' : 'rgba(77,107,254,0.16)')
      glow.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, cssWidth, 360)

      const glow2 = ctx.createRadialGradient(10, cssHeight - 20, 10, 10, cssHeight - 20, 280)
      glow2.addColorStop(0, colors.dark ? 'rgba(56,217,245,0.12)' : 'rgba(14,165,198,0.1)')
      glow2.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = glow2
      ctx.fillRect(0, Math.max(0, cssHeight - 320), cssWidth, 320)

      // 顶部品牌行。
      const logoX = padding
      const logoY = 48
      const logoSize = 36
      const logoGradient = ctx.createLinearGradient(logoX, logoY, logoX + logoSize, logoY + logoSize)
      logoGradient.addColorStop(0, '#7f97ff')
      logoGradient.addColorStop(1, '#3c56e5')
      ctx.fillStyle = logoGradient
      roundRect(ctx, logoX, logoY, logoSize, logoSize, 11)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.font = `600 17px ${FONT_STACK}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('D', logoX + logoSize / 2, logoY + logoSize / 2 + 1)

      ctx.textAlign = 'left'
      ctx.fillStyle = colors.text
      ctx.font = `600 22px ${FONT_STACK}`
      ctx.fillText(BRAND, logoX + logoSize + 13, logoY + logoSize / 2 + 1)
      ctx.fillStyle = colors.faint
      ctx.font = `13px ${FONT_STACK}`
      ctx.textAlign = 'right'
      ctx.fillText('本地优先的 DeepSeek 客户端', cssWidth - padding, logoY + logoSize / 2 + 1)

      // 标题。
      ctx.textAlign = 'left'
      ctx.fillStyle = colors.text
      ctx.font = `600 31px ${FONT_STACK}`
      const titleLines = wrapText(ctx, title || BRAND, contentWidth)
      const safeTitle = titleLines.length > 1
        ? `${titleLines[0].replace(/\s+$/, '')}…`
        : (titleLines[0] || BRAND)
      ctx.fillText(safeTitle, padding, 126)
      ctx.strokeStyle = colors.line
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(padding, headerHeight)
      ctx.lineTo(cssWidth - padding, headerHeight)
      ctx.stroke()

      // 正文。
      ctx.fillStyle = colors.text
      ctx.font = bodyFont
      ctx.textBaseline = 'top'
      let y = headerHeight + bodyPaddingTop
      for (const line of visibleLines) {
        if (!line) {
          y += lineHeight * 0.55
          continue
        }
        const isCodeFence = /^```/.test(line)
        if (isCodeFence) {
          ctx.fillStyle = colors.accent
          ctx.font = `600 21px ${MONO_STACK}`
        } else {
          ctx.fillStyle = colors.text
          ctx.font = bodyFont
        }
        ctx.fillText(line, padding, y)
        y += lineHeight
      }

      // 底部水印。
      const footerY = cssHeight - footerHeight
      ctx.strokeStyle = colors.line
      ctx.beginPath()
      ctx.moveTo(padding, footerY + 16)
      ctx.lineTo(cssWidth - padding, footerY + 16)
      ctx.stroke()

      ctx.textBaseline = 'middle'
      ctx.textAlign = 'left'
      ctx.fillStyle = colors.sub
      ctx.font = `600 16px ${FONT_STACK}`
      ctx.fillText(`${BRAND} · deepseek-continuum`, padding, footerY + 56)
      ctx.textAlign = 'right'
      ctx.fillStyle = colors.faint
      ctx.font = `14px ${FONT_STACK}`
      ctx.fillText(formatShareDate(), cssWidth - padding, footerY + 56)

      canvas.toBlob((blob) => resolve(blob || null), 'image/png', 0.95)
    } catch {
      resolve(null)
    }
  })
}

function downloadBlob(blob, filename) {
  try {
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.rel = 'noopener'
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    window.setTimeout(() => URL.revokeObjectURL(url), 12000)
    return true
  } catch {
    return false
  }
}

/**
 * 分享图片。降级顺序：
 * 1. navigator.canShare({files}) + navigator.share({files})
 * 2. 下载图片并提示到相册发送
 */
export async function shareImage(text, { title = BRAND, notify, t } = {}) {
  const tr = resolveTranslator(t)
  notify?.(tr('正在生成分享图片…'), 'info', 2200)

  const blob = await renderShareImage(text, { title })
  if (!blob) {
    notify?.(tr('图片生成失败，请稍后重试'), 'error', 3600)
    return 'failed'
  }

  const filename = `deepsleep-${Date.now()}.png`

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: 'image/png' })
      const canShareFiles = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
      if (canShareFiles) {
        await navigator.share({ files: [file], title: title || BRAND })
        return 'system'
      }
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled'
      // 继续降级到下载。
    }
  }

  if (downloadBlob(blob, filename)) {
    notify?.(tr('图片已保存，可到相册发送到微信/QQ'), 'success', 4600)
    return 'downloaded'
  }

  notify?.(tr('图片生成失败，请稍后重试'), 'error', 3600)
  return 'failed'
}

export const shareBrand = BRAND
