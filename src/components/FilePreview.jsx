import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Code2, Download, Eye, X } from 'lucide-react'
import { cn } from '../lib/utils.js'
import { downloadWorkFile } from '../lib/work.js'
import { useI18n } from '../i18n/I18nContext.jsx'

const BROWSERABLE = new Set(['html', 'htm', 'svg'])

function extOf(path = '') {
  return path.split('.').pop()?.toLowerCase() || ''
}

export default function FilePreview({ file, onClose }) {
  const { t } = useI18n()
  const ext = extOf(file.path)
  const browserable = BROWSERABLE.has(ext)
  const [view, setView] = useState(browserable ? 'preview' : 'source')

  useEffect(() => {
    const handler = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const srcDoc = ext === 'svg'
    ? `<!doctype html><html><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#fff">${file.content}</body></html>`
    : file.content

  return createPortal(
    <div className="file-preview-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="file-preview-sheet" aria-label="文件预览">
        <header className="file-preview-head">
          <div className="min-w-0 flex-1">
            <div className="file-preview-kicker"><Eye size={11} />{t('文件预览')}</div>
            <div className="file-preview-path">{file.path}</div>
          </div>
          {browserable && (
            <div className="file-preview-tabs">
              <button type="button" className={cn(view === 'preview' && 'is-active')} onClick={() => setView('preview')}>{t('预览')}</button>
              <button type="button" className={cn(view === 'source' && 'is-active')} onClick={() => setView('source')}>{t('源码')}</button>
            </div>
          )}
          <button type="button" className="file-preview-icon" title={t('下载')} onClick={() => downloadWorkFile(file)}>
            <Download size={15} />
          </button>
          <button type="button" className="file-preview-icon" title={t('关闭')} onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        <div className="file-preview-body">
          {view === 'preview' && browserable ? (
            <iframe
              title={file.path}
              srcDoc={srcDoc}
              sandbox=""
              className="file-preview-frame"
            />
          ) : (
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
