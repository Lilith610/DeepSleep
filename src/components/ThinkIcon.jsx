import React from 'react'

/**
 * 深度思考图标：一圈向内收拢的螺旋，读起来像「想进去了」，
 * 而不是之前那个带轨道的原子（远看像章鱼）。配合 DeepSeek 客户端的观感。
 */
export default function ThinkIcon({ size = 12, className = '', strokeWidth = 1.6 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12.9 3.2a8.6 8.6 0 1 0 7.9 12" />
      <path d="M16.6 6.1a5.6 5.6 0 1 0 3.2 7.5" />
      <path d="M15.2 10.4a2.6 2.6 0 1 0 1.2 3.6" />
      <circle cx="12.6" cy="12.9" r="0.55" fill="currentColor" stroke="none" />
    </svg>
  )
}
