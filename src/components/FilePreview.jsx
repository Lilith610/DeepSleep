import React, { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { Code2, Download, ExternalLink, Eye, X } from 'lucide-react'
import { cn } from '../lib/utils.js'
import { downloadWorkFile } from '../lib/work.js'
import { openExternalNative } from '../lib/native.js'
import { useI18n } from '../i18n/I18nContext.jsx'

// 能「渲染出来给人看」的类型：网页、矢量图、Markdown、图片。
const HTML_LIKE = new Set(['html', 'htm', 'svg'])
const MARKDOWN_LIKE = new Set(['md', 'markdown', 'mdx'])
const IMAGE_LIKE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'])

function extOf(path = '') {
  return path.split('.').pop()?.toLowerCase() || ''
}

export default function FilePreview({ file, onClose }) {
  const { t } = useI18n()
  const ext = extOf(file.path)
  const isHtml = HTML_LIKE.has(ext)
  const isMarkdown = MARKDOWN_LIKE.has(ext)
  const isImage = IMAGE_LIKE.has(ext) || /^data:image\//i.test(file.content || '')
  const renderable = isHtml || isMarkdown || isImage
  const [view, setView] = useState(renderable ? 'preview' : 'source')

  useEffect(() => {
    const handler = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  // 网页丢进沙箱 iframe：样式能生效，但拿不到 App 的任何权限。
  const srcDoc = useMemo(() => {
    if (ext === 'svg') {
      return `<!doctype html><html><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#fff">${file.content}</body></html>`
    }
    return isHtml ? file.content : ''
  }, [ext, isHtml, file.content])

  const openOutside = () => {
    const blob = new Blob(
      [file.content],
      { type: isHtml ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8' },
    )
    const url = URL.createObjectURL(blob)
    const ok = openExternalNative(url)
    if (!ok) window.open(url, '_blank')
    window.setTimeout(() => URL.revokeObjectURL(url), 60000)
  }

  return createPortal(
    <div className="file-preview-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="file-preview-sheet" aria-label="文件预览">
        <header className="file-preview-head">
          <div className="min-w-0 flex-1">
            <div className="file-preview-kicker"><Eye size={11} />{t('文件预览')}</div>
            <div className="file-preview-path">{file.path}</div>
          </div>
          {renderable && (
            <div className="file-preview-tabs">
              <button type="button" className={cn(view === 'preview' && 'is-active')} onClick={() => setView('preview')}>{t('预览')}</button>
              <button type="button" className={cn(view === 'source' && 'is-active')} onClick={() => setView('source')}>{t('源码')}</button>
            </div>
          )}
          {renderable && (
            <button type="button" className="file-preview-icon" title={t('用浏览器打开')} onClick={openOutside}>
              <ExternalLink size={15} />
            </button>
          )}
          <button type="button" className="file-preview-icon" title={t('下载')} onClick={() => downloadWorkFile(file)}>
            <Download size={15} />
          </button>
          <button type="button" className="file-preview-icon" title={t('关闭')} onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        <div className="file-preview-body">
          {view === 'preview' && isHtml && (
            <iframe
              title={file.path}
              srcDoc={srcDoc}
              sandbox="allow-scripts allow-forms allow-popups allow-modals"
              className="file-preview-frame"
            />
          )}
          {view === 'preview' && isMarkdown && (
            <div className="file-preview-markdown">
              <div className="file-preview-code-bar"><Eye size={12} />{t('Markdown 渲染')}</div>
              <div className="markdown-body">
                <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
                  {file.content}
                </ReactMarkdown>
              </div>
            </div>
          )}
          {view === 'preview' && isImage && (
            <div className="file-preview-image">
              <img src={file.content} alt={file.path} />
            </div>
          )}
          {view === 'source' && (
            <div className="file-preview-code">
              <div className="file-preview-code-bar"><Code2 size={12} />{t('源码')} · {file.lines} {t('行')}</div>
              <pre>{file.content}</pre>
            </div>
          )}
        </div>
      </section>
    </div>,
    document.body,
  )
}
