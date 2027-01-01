import React, { useEffect, useState } from 'react'
import { ArrowRight, Sparkles, X } from 'lucide-react'
import { checkForUpdate } from '../lib/update.js'
import { openExternal } from '../lib/avatar.js'
import { useI18n } from '../i18n/I18nContext.jsx'

/**
 * 新版本提醒：旧版 App 打开时去 GitHub 查一下最新 release，
 * 比自己新就弹一条「有新版本」；自己已经是最新就安静待着。
 * 不在新版里告诉用户「你已是最新」——那没意义。
 */
export default function ReleaseNotes({ notify }) {
  const { t } = useI18n()
  const [info, setInfo] = useState(null)

  useEffect(() => {
    let alive = true
    const seenKey = 'dsc.notifiedVersion'
    const timer = window.setTimeout(async () => {
      try {
        const result = await checkForUpdate({ timeout: 7000 })
        if (!alive || !result?.hasUpdate) return
        try {
          if (localStorage.getItem(seenKey) === result.latest) return
        } catch { /* ignore */ }
        setInfo(result)
      } catch { /* 没网就不烦人 */ }
    }, 2200)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [])

  if (!info) return null

  const dismiss = () => {
    try { localStorage.setItem('dsc.notifiedVersion', info.latest) } catch { /* ignore */ }
    setInfo(null)
  }

  const goDownload = () => {
    openExternal(info.pageUrl)
    notify?.(t('已打开下载页，装好新版本再回来～'), 'info', 3000)
    dismiss()
  }

  return (
    <div className="notice-layer" role="dialog" aria-modal="true">
      <div className="notice-card release-card">
        <button type="button" className="notice-close" onClick={dismiss} aria-label={t('关闭')}>
          <X size={14} />
        </button>
        <div className="notice-head">
          <span className="notice-badge"><Sparkles size={12} strokeWidth={1.8} /></span>
          <span>{t('有新版本')}</span>
          <em>v{info.latest}</em>
        </div>
        <h3 className="notice-title">{t('发现新版本 {v}', { v: info.latest })}</h3>
        <p className="notice-body">
          {t('当前版本 {c}，新版已经发在 GitHub 上了，更新后就能用上新功能。', { c: info.current })}
        </p>
        <div className="notice-actions">
          <button type="button" className="notice-link" onClick={goDownload}>
            <ArrowRight size={12} />
            {t('去下载新版')}
          </button>
          <button type="button" className="notice-link notice-link-ghost" onClick={dismiss}>
            {t('晚点再说')}
          </button>
        </div>
      </div>
    </div>
  )
}
