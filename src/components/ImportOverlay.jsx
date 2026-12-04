import React from 'react'
import { ShieldCheck } from 'lucide-react'
import GlowGlass from './GlowGlass.jsx'

const PHASE_LABEL = {
  preparing: '正在检查压缩包',
  read: '正在还原对话树',
  scan: '正在扫描 JSON 数据',
  done: '正在写入本地数据库',
}

export default function ImportOverlay({ state }) {
  if (!state) return null
  const total = state.total || 0
  const processed = state.processed || 0
  const percent = state.phase === 'done' ? 100 : total ? Math.max(6, Math.round((processed / total) * 92)) : 12

  return (
    <div className="import-overlay">
      <GlowGlass className="import-card" strong>
        <div className="import-spinner" />
        <div className="import-title">正在迁移你的对话</div>
        <div className="import-progress">
          {PHASE_LABEL[state.phase] || '解析中'}
          {total ? ` · ${processed}/${total}` : ''}
        </div>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${percent}%` }} />
        </div>
        <div className="mt-4 flex items-center justify-center gap-1.5 text-[9px] text-[var(--text-faint)]">
          <ShieldCheck size={10} />
          全部处理都在本机浏览器完成
        </div>
      </GlowGlass>
    </div>
  )
}
