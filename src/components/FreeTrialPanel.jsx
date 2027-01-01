import React, { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Wifi, KeyRound, Smartphone } from 'lucide-react'
import { getFreePool, getFreeQuota, probeFreePool, refreshFreePool } from '../lib/freeapi.js'
import { useI18n } from '../i18n/I18nContext.jsx'
import { hasNativeBridge } from '../lib/native.js'

function formatTime(ms) {
  if (!ms) return '—'
  try {
    return new Date(ms).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
  } catch {
    return '—'
  }
}

/** 设置页里的「免费试用」详情：额度、设备、节点池。 */
export default function FreeTrialPanel({ notify }) {
  const { t } = useI18n()
  const [quota, setQuota] = useState(() => getFreeQuota())
  const [pool, setPool] = useState(() => getFreePool())
  const [source, setSource] = useState(() => getFreePool()?.source || '')
  const [busy, setBusy] = useState(false)
  const [probing, setProbing] = useState(false)
  const [probes, setProbes] = useState([])

  const refresh = useCallback(() => {
    setQuota(getFreeQuota())
    setPool(getFreePool())
  }, [])

  useEffect(() => {
    refresh()
    const timer = window.setInterval(refresh, 15000)
    return () => window.clearInterval(timer)
  }, [refresh])

  const doProbe = async () => {
    setProbing(true)
    try {
      const results = await probeFreePool()
      setProbes(results)
      if (!results.length) notify?.(t('测速超时，检查一下手机网络'), 'error', 3000)
    } finally {
      setProbing(false)
    }
  }

  const doRefreshPool = async () => {
    setBusy(true)
    try {
      const result = await refreshFreePool(source)
      setPool(getFreePool())
      if (result?.ok) notify?.(t('接口池已更新，共 {n} 个节点', { n: result.count }), 'success', 2600)
      else notify?.(result?.error || t('接口池拉取失败'), 'error', 3600)
    } finally {
      setBusy(false)
    }
  }

  const remaining = Number(quota?.remaining)
  const limit = Number(quota?.limit) || 20
  const used = Number(quota?.used) || 0
  const count = Number(pool?.count) || 0
  const endpoints = Array.isArray(pool?.endpoints) ? pool.endpoints : []

  return (
    <div>
      {!hasNativeBridge() ? (
        <p className="free-trial-note">{t('免费体验只在 App 里可用，浏览器里没有原生接口池。')}</p>
      ) : null}

      <div className="free-trial-grid">
        <div className="free-trial-stat">
          <span>{t('今日剩余')}</span>
          <strong>{Number.isFinite(remaining) ? `${remaining} / ${limit}` : '—'}</strong>
        </div>
        <div className="free-trial-stat">
          <span>{t('今日已用')}</span>
          <strong>{Number.isFinite(used) ? used : '—'}</strong>
        </div>
        <div className="free-trial-stat">
          <span>{t('额度重置')}</span>
          <strong style={{ fontSize: 12 }}>{formatTime(quota?.resetAt)}</strong>
        </div>
        <div className="free-trial-stat">
          <span>{t('可用节点')}</span>
          <strong>{count}</strong>
        </div>
      </div>

      <div className="free-trial-stat" style={{ marginTop: 8 }}>
        <span><Smartphone size={10} style={{ marginRight: 4 }} />{t('设备指纹（ANDROID_ID）')}</span>
        <strong style={{ fontSize: 12, letterSpacing: '0.03em' }}>{quota?.deviceId || '—'}</strong>
      </div>

      <p className="free-trial-note">
        {t('每轮提问扣 1 次；Agent 自动化连续发起的请求共享同一份额度。系统时间被往回拨时不会重置额度。')}
      </p>

      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button type="button" className="free-quota-btn" style={{ height: 32, padding: '0 12px', fontSize: 11 }} onClick={doProbe} disabled={probing}>
          {probing ? t('测速中…') : t('测速全部节点')}
        </button>
      </div>
      {probes.length > 0 && (
        <ul className="free-trial-endpoints">
          {probes.map((item, index) => (
            <li key={`probe-${index}`}>
              <span>{item.host} · {item.model}</span>
              <span style={{ color: item.ok ? '#8fd6a5' : '#e79a9a' }}>
                {item.ok ? `${item.ms}ms` : (item.error || `HTTP ${item.status || '失败'}`)}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="settings-inline-field" style={{ marginTop: 12 }}>
        <input
          value={source}
          onChange={(event) => setSource(event.target.value)}
          placeholder="https://…/api_pool.json"
          spellCheck={false}
          autoComplete="off"
        />
        <button type="button" onClick={doRefreshPool} disabled={busy}>
          <RefreshCw size={12} className={busy ? 'animate-spin' : ''} />
          {t('刷新节点')}
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10, fontSize: 10.5, color: 'var(--text-muted)' }}>
        <Wifi size={11} />
        {t('池子来源')}：{pool?.source || '—'}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, fontSize: 10.5, color: 'var(--text-muted)' }}>
        <KeyRound size={11} />
        {t('密钥只在原生层使用，不会回传到网页')} · {t('更新于')} {formatTime(pool?.updatedAt)}
      </div>
      {pool?.error ? <p className="free-trial-note" style={{ color: '#e79a9a' }}>{t('上次拉取失败')}：{pool.error}</p> : null}

      {endpoints.length > 0 && (
        <ul className="free-trial-endpoints">
          {endpoints.map((item, index) => (
            <li key={`${item.host}-${index}`}>
              <span>{index + 1}. {item.host || '—'}</span>
              <span style={{ color: 'var(--text-faint)' }}>{item.model || ''}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
