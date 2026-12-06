import React from 'react'

function WhaleGirl() {
  return (
    <svg className="mascot-svg" viewBox="0 0 200 270" role="img" aria-hidden="true">
      <defs>
        <linearGradient id="mg-hair" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#cdeeff" />
          <stop offset="45%" stopColor="#74b8f7" />
          <stop offset="100%" stopColor="#3a7bd5" />
        </linearGradient>
        <linearGradient id="mg-hair-back" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8fc9f9" />
          <stop offset="100%" stopColor="#2c63b8" />
        </linearGradient>
        <linearGradient id="mg-dress" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="70%" stopColor="#eaf5ff" />
          <stop offset="100%" stopColor="#cfe6fb" />
        </linearGradient>
        <linearGradient id="mg-skin" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff3ea" />
          <stop offset="100%" stopColor="#ffdcc9" />
        </linearGradient>
        <linearGradient id="mg-tail" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#8fd0ff" />
          <stop offset="100%" stopColor="#3f83dd" />
        </linearGradient>
        <radialGradient id="mg-blush" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffb4b4" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#ffb4b4" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* 鲸尾 */}
      <g className="mg-tail">
        <path
          d="M132 214c16 6 26 20 24 34-10-4-18-11-23-20-2 12-9 22-20 27 1-17 8-33 19-41z"
          fill="url(#mg-tail)"
          opacity="0.95"
        />
        <path d="M136 219c9 6 16 15 18 25" stroke="#d7efff" strokeWidth="2.5" fill="none" strokeLinecap="round" opacity="0.7" />
      </g>

      {/* 后发 */}
      <g className="mg-hair-back">
        <path
          d="M100 34c-33 0-55 22-57 55-2 30 3 58 12 82 6 16 4 30-4 44 16-2 28-10 34-22 5 10 12 16 22 18 9-2 16-8 21-18 6 12 18 20 34 22-8-14-10-28-4-44 9-24 14-52 12-82-2-33-24-55-57-55z"
          fill="url(#mg-hair-back)"
        />
      </g>

      {/* 身体 */}
      <g className="mg-body">
        <path d="M84 168h32l26 44c-11 12-27 18-42 18s-31-6-42-18z" fill="url(#mg-dress)" />
        <path d="M91 168l9 26 9-26z" fill="#bfe0fb" />
        {/* 领口 & 蝴蝶结 */}
        <path d="M84 168c5 8 10 12 16 12s11-4 16-12l-6-4H90z" fill="#ffffff" />
        <path d="M100 179l-9 5 2-8z" fill="#3f83dd" />
        <path d="M100 179l9 5-2-8z" fill="#3f83dd" />
        <circle cx="100" cy="179" r="2.6" fill="#2b6ac4" />
        {/* 手臂 */}
        <path d="M79 176c-8 6-13 16-13 26 0 5 4 8 9 7 4-1 6-4 6-8 0-7 3-13 8-18z" fill="url(#mg-dress)" />
        <path d="M121 176c8 6 13 16 13 26 0 5-4 8-9 7-4-1-6-4-6-8 0-7-3-13-8-18z" fill="url(#mg-dress)" />
        <circle cx="73" cy="206" r="6" fill="url(#mg-skin)" />
        <circle cx="127" cy="206" r="6" fill="url(#mg-skin)" />
        {/* 裙摆蓝边 */}
        <path d="M58 214c12 10 27 14 42 14s30-4 42-14" stroke="#9fd2fa" strokeWidth="4" fill="none" strokeLinecap="round" />
      </g>

      {/* 头 */}
      <g className="mg-head">
        <ellipse cx="100" cy="102" rx="48" ry="46" fill="url(#mg-skin)" />

        {/* 鲸鱼头鳍（侧鳍） */}
        <g className="mg-fin">
          <path d="M124 60c5-15 16-23 29-21-8 7-12 16-11 26-6-3-12-4-18-5z" fill="url(#mg-hair)" />
          <path d="M129 57c4-9 11-15 19-16" stroke="#d8f0ff" strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.75" />
        </g>

        {/* 呆毛 */}
        <g className="mg-ahoge">
          <path d="M96 51c-4-10 0-18 8-22-2 8 0 13 4 17" stroke="#9ad3fb" strokeWidth="4" fill="none" strokeLinecap="round" />
        </g>

        {/* 眼睛 */}
        <g className="mg-eyes">
          <g className="mg-eye">
            <ellipse cx="83" cy="106" rx="11" ry="13" fill="#1d3f72" />
            <ellipse cx="83" cy="109" rx="8.5" ry="9.5" fill="#5cb4f8" />
            <ellipse cx="83" cy="113" rx="5.5" ry="6" fill="#cdeaff" />
            <circle cx="86" cy="102" r="4" fill="#ffffff" />
            <circle cx="80" cy="112" r="1.8" fill="#ffffff" opacity="0.85" />
          </g>
          <g className="mg-eye">
            <ellipse cx="117" cy="106" rx="11" ry="13" fill="#1d3f72" />
            <ellipse cx="117" cy="109" rx="8.5" ry="9.5" fill="#5cb4f8" />
            <ellipse cx="117" cy="113" rx="5.5" ry="6" fill="#cdeaff" />
            <circle cx="120" cy="102" r="4" fill="#ffffff" />
            <circle cx="114" cy="112" r="1.8" fill="#ffffff" opacity="0.85" />
          </g>
        </g>

        {/* 眉毛 */}
        <path d="M74 88c4-3 9-3 13-1" stroke="#5f9ede" strokeWidth="2.6" fill="none" strokeLinecap="round" />
        <path d="M113 87c4-2 9-2 13 1" stroke="#5f9ede" strokeWidth="2.6" fill="none" strokeLinecap="round" />

        {/* 腮红 */}
        <ellipse cx="70" cy="118" rx="8" ry="5" fill="url(#mg-blush)" />
        <ellipse cx="130" cy="118" rx="8" ry="5" fill="url(#mg-blush)" />

        {/* 嘴 */}
        <path d="M96 124c2 3 6 3 8 0" stroke="#e08383" strokeWidth="2.2" fill="none" strokeLinecap="round" />

        {/* 刘海 */}
        <g className="mg-bangs">
          <path
            d="M100 56c-25 0-44 15-47 37 12-8 22-9 31-4 4-7 10-10 16-10s12 3 16 10c9-5 19-4 31 4-3-22-22-37-47-37z"
            fill="url(#mg-hair)"
          />
          <path d="M100 56c-9 0-17 2-24 6 6 8 14 12 24 12s18-4 24-12c-7-4-15-6-24-6z" fill="url(#mg-hair)" opacity="0.85" />
        </g>

        {/* 侧发 */}
        <path d="M70 70c-6 10-9 22-9 34" stroke="#e6f6ff" strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.5" />
        <path className="mg-side-left" d="M55 92c-9 18-11 40-8 60 7-6 12-14 14-24 2-14 1-26-1-36z" fill="url(#mg-hair)" />
        <path className="mg-side-right" d="M145 92c9 18 11 40 8 60-7-6-12-14-14-24-2-14-1-26 1-36z" fill="url(#mg-hair)" />
      </g>
    </svg>
  )
}

export default WhaleGirl
