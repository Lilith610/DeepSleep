import React from 'react'

/** 轻量 Token 徽标：币形 SVG，不使用 Emoji。 */
export default function TokenIcon({ size = 13, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.1" opacity="0.55" />
      <circle cx="8" cy="8" r="3.5" stroke="currentColor" strokeWidth="1.1" opacity="0.9" />
      <circle cx="8" cy="8" r="1.15" fill="currentColor" />
      <path d="M8 1.75v1.15M8 13.1v1.15M1.75 8h1.15M13.1 8h1.15" stroke="currentColor" strokeWidth="1" strokeLinecap="round" opacity="0.5" />
    </svg>
  )
}
