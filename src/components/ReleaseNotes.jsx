import React, { useEffect, useState } from 'react'
import { ArrowRight, Sparkles, X } from 'lucide-react'
import { RELEASES_URL, markReleaseSeen, pendingRelease } from '../lib/update.js'
import { openExternal } from '../lib/avatar.js'
import { useI18n } from '../i18n/I18nContext.jsx'

/**
 * 更新公告：每次发版往 update.js 的 RELEASES 里加一条，App 打开时
 * 只要本地没看过这个版本，就弹一次。不依赖服务器，跟着 APK 一起发。
 */
export default function ReleaseNotes({ notify }) {
  const { t } = useI18n()
  const [release, setRelease] = useState(null)

  useEffect(() => {
    // 让启动动画先走完，别两层面板糊在一起。
    const timer = window.setTimeout(() => setRelease(pendingRelease()), 1600)
    return () => window.clearTimeout(timer)
  }, [])

  if (!release) return null

  const close = () => {
    markReleaseSeen(release.version)
    setRelease(null)
  }

  const goDownload = () => {
    openExternal(RELEASES_URL)
    close()
    notify?.(t('已打开下载页，装好新版本再回来见我～'), 'info', 3200)
  }

  return (
    <div className="notice-layer" role="dialog" aria-modal="true">
      <div className="notice-card release-card">
        <button type="button" className="notice-close" onClick={close} aria-label={t('关闭')}>
          <X size={14} />
        </button>
        <div className="notice-head">
          <span className="notice-badge"><Sparkles size={12} strokeWidth={1.8} /></span>
          <span>{t('版本更新')}</span>
          <em>v{release.version}</em>
        </div>
        <h3 className="notice-title">{release.title}</h3>
        <ul className="release-list">
          {release.items.map((item) => <li key={item}>{item}</li>)}
        </ul>
        <div className="notice-actions">
          <button type="button" className="notice-link" onClick={goDownload}>
            <ArrowRight size={12} />
            {t('去下载新版')}
          </button>
          <button type="button" className="notice-link notice-link-ghost" onClick={close}>
            {t('知道啦')}
          </button>
        </div>
      </div>
    </div>
  )
}
