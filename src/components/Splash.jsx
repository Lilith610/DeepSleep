import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import BrandMark from './BrandMark.jsx'
import { useI18n } from '../i18n/I18nContext.jsx'
import '../app-settings.css'

const TOTAL_MS = 1760
const OUT_AT_MS = 1430
const REDUCED_TOTAL_MS = 720

/**
 * 启动动画：背景 → Logo 描边绘制 + 光扫 → DeepSleep 小字与进度条 → 缩放淡出。
 * 全部是 CSS / SVG 动画（transform / opacity / clip-path），不跑大 blur。
 * 组件卸载时清理全部 timer，点击屏幕可提前跳过。
 */
export default function Splash({ onDone }) {
  const { t } = useI18n()
  const [leaving, setLeaving] = useState(false)
  const doneRef = useRef(false)
  const onDoneRef = useRef(onDone)
  const finishTimer = useRef(0)
  onDoneRef.current = onDone

  useEffect(() => {
    const root = document.documentElement
    const body = document.body
    const prevHtmlOverflow = root.style.overflow
    const prevBodyOverflow = body.style.overflow
    root.style.overflow = 'hidden'
    body.style.overflow = 'hidden'

    const reduced = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const finish = () => {
      if (doneRef.current) return
      doneRef.current = true
      onDoneRef.current?.()
    }

    const leave = () => {
      if (doneRef.current) return
      setLeaving(true)
      window.clearTimeout(finishTimer.current)
      finishTimer.current = window.setTimeout(finish, reduced ? 40 : 320)
    }

    const outTimer = window.setTimeout(leave, reduced ? 360 : OUT_AT_MS)
    const fallback = window.setTimeout(finish, reduced ? REDUCED_TOTAL_MS : TOTAL_MS + 140)

    return () => {
      window.clearTimeout(outTimer)
      window.clearTimeout(fallback)
      window.clearTimeout(finishTimer.current)
      root.style.overflow = prevHtmlOverflow
      body.style.overflow = prevBodyOverflow
    }
    // 只在挂载时启动一次；onDone 通过 ref 读取最新值。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleSkip = () => {
    if (doneRef.current) return
    setLeaving(true)
    window.clearTimeout(finishTimer.current)
    finishTimer.current = window.setTimeout(() => {
      if (doneRef.current) return
      doneRef.current = true
      onDoneRef.current?.()
    }, 140)
  }

  return createPortal(
    <div
      className={`ds-splash${leaving ? ' is-leaving' : ''}`}
      role="status"
      aria-live="polite"
      aria-label={t('DeepSleep 启动中')}
      onClick={handleSkip}
    >
      <div className="ds-splash-atmosphere" aria-hidden="true">
        <span className="ds-splash-orb is-blue" />
        <span className="ds-splash-orb is-violet" />
      </div>

      <div className="ds-splash-stage">
        <div className="ds-splash-logo-wrap">
          <svg className="ds-splash-orbit" viewBox="0 0 124 124" aria-hidden="true">
            <circle cx="62" cy="62" r="58" />
          </svg>
          <div className="ds-splash-logo">
            <BrandMark size={44} />
            <span className="ds-splash-logo-sheen" aria-hidden="true" />
          </div>
        </div>

        <div className="ds-splash-copy">
          <span className="ds-splash-eyebrow">DeepSeek continuum</span>
          <span className="ds-splash-name">DeepSleep</span>
        </div>

        <div className="ds-splash-progress" aria-hidden="true">
          <span className="ds-splash-progress-fill" />
          <span className="ds-splash-progress-scan" />
        </div>

        <span className="ds-splash-hint">{t('轻触跳过')}</span>
      </div>
    </div>,
    document.body,
  )
}
