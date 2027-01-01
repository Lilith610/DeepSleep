import React from 'react'
import { KeyRound, Cpu, X } from 'lucide-react'
import { useI18n } from '../i18n/I18nContext.jsx'

/** 免费额度用完时的拦截弹窗（液态玻璃卡片）。 */
export default function FreeQuotaDialog({ open, onClose, onOpenSettings, onLocalModel }) {
  const { t } = useI18n()
  if (!open) return null
  return (
    <div className="free-quota-layer" role="dialog" aria-modal="true" aria-label={t('今日免费额度已用完')}>
      <div className="free-quota-card">
        <button type="button" className="free-quota-close" onClick={onClose} aria-label={t('关闭')}>
          <X size={14} />
        </button>
        <div className="free-quota-badge">{t('免费体验')}</div>
        <h3 className="free-quota-title">{t('今日免费额度已用完')}</h3>
        <p className="free-quota-body">{t('您可以：')}</p>
        <ol className="free-quota-options">
          <li>{t('填入自己的 API Key（无限聊）')}</li>
          <li>{t('切换到本地离线模型（完全免费）')}</li>
          <li>{t('明天再来')}</li>
        </ol>
        <div className="free-quota-actions">
          <button type="button" className="free-quota-btn is-primary" onClick={onOpenSettings}>
            <KeyRound size={13} />
            {t('填入 API Key')}
          </button>
          <button type="button" className="free-quota-btn" onClick={onLocalModel}>
            <Cpu size={13} />
            {t('本地离线模型')}
          </button>
        </div>
      </div>
    </div>
  )
}
