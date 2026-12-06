import React, { useEffect, useState } from 'react'
import { Bell, ExternalLink, X } from 'lucide-react'
import { hasNativeBridge, onNativeEvent, requestNotices } from '../lib/native.js'
import { openExternal } from '../lib/avatar.js'
import { useI18n } from '../i18n/I18nContext.jsx'

/**
 * 公告弹窗：App 打开时找原生要「还没弹过」的公告（新版本 / 宿主发的通知），
 * 有就盖一层卡片。系统通知那条路走 JobService，App 没打开也能收到。
 */
export default function NoticeDialog() {
  const { t } = useI18n()
  const [items, setItems] = useState([])
  const [index, setIndex] = useState(0)

  useEffect(() => {
    if (!hasNativeBridge()) return undefined
    const off = onNativeEvent((payload) => {
      if (payload?.type !== 'notice-items') return
      const list = Array.isArray(payload?.items) ? payload.items : []
      if (!list.length) return
      setItems(list)
      setIndex(0)
    })
    // 稍等一下再要，别和启动动画抢资源
    const timer = setTimeout(() => requestNotices(), 1200)
    return () => {
      clearTimeout(timer)
      off()
    }
  }, [])

  if (!items.length) return null
  const item = items[index] || items[0]
  const last = index >= items.length - 1
  const close = () => {
    setItems([])
    setIndex(0)
  }

  return (
    <div className="notice-layer" role="dialog" aria-modal="true">
      <div className="notice-card">
        <button type="button" className="notice-close" onClick={close} aria-label={t('关闭')}>
          <X size={14} />
        </button>
        <div className="notice-head">
          <span className="notice-badge"><Bell size={12} strokeWidth={1.8} /></span>
          <span>{item.kind === 'update' ? t('版本更新') : t('公告')}</span>
          {items.length > 1 && <em>{index + 1}/{items.length}</em>}
        </div>
        <h3 className="notice-title">{item.title}</h3>
        {item.body ? <p className="notice-body">{item.body}</p> : null}
        <div className="notice-actions">
          {item.url ? (
            <button type="button" className="notice-link" onClick={() => openExternal(item.url)}>
              <ExternalLink size={12} />
              {item.kind === 'update' ? t('去下载') : t('查看详情')}
            </button>
          ) : <span />}
          {last
            ? <button type="button" className="notice-ok" onClick={close}>{t('知道啦')}</button>
            : <button type="button" className="notice-ok" onClick={() => setIndex((value) => value + 1)}>{t('下一条')}</button>}
        </div>
      </div>
    </div>
  )
}
