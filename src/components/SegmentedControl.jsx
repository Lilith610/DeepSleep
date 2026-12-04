import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '../lib/utils.js'
import '../app-settings.css'

const PAD = 3

/**
 * 液态玻璃分段控件。
 * 指示块只做 transform 位移（px），不做 layout 动画；
 * 按压时轻微拉伸，切换时文字 0.9 → 1 回弹。
 */
export default function SegmentedControl({
  options = [],
  value,
  onChange,
  size = 'md',
  ariaLabel = '分段选择',
  className = '',
}) {
  const trackRef = useRef(null)
  const [width, setWidth] = useState(0)
  const [ready, setReady] = useState(false)
  const [pressed, setPressed] = useState(false)
  const pointer = useRef({ active: false, startX: 0, rect: null, dragging: false, id: null })
  const suppressUntil = useRef(0)

  const count = Math.max(1, options.length)
  const index = Math.max(0, options.findIndex((option) => option.id === value))
  const segWidth = width > 0 ? (width - PAD * 2) / count : 0
  const offset = PAD + segWidth * index

  useLayoutEffect(() => {
    const el = trackRef.current
    if (!el) return undefined
    let frame = 0
    const measure = () => {
      const next = el.clientWidth
      setWidth((current) => (Math.abs(current - next) > 0.5 ? next : current))
    }
    measure()
    frame = requestAnimationFrame(() => setReady(true))
    let observer = null
    const onResize = () => measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', onResize)
    } else {
      observer = new ResizeObserver(measure)
      observer.observe(el)
    }
    return () => {
      cancelAnimationFrame(frame)
      if (observer) observer.disconnect()
      else window.removeEventListener('resize', onResize)
    }
  }, [])

  useEffect(() => () => {
    const el = trackRef.current
    if (el && pointer.current.id !== null) {
      try { el.releasePointerCapture(pointer.current.id) } catch { /* ignore */ }
    }
  }, [])

  const select = useCallback((id) => {
    if (!id || id === value) return
    onChange?.(id)
  }, [onChange, value])

  const indexAt = (clientX) => {
    const rect = pointer.current.rect
    if (!rect) return -1
    const slot = segWidth > 0 ? segWidth : (rect.width - PAD * 2) / count
    const relative = clientX - rect.left - PAD
    return Math.min(count - 1, Math.max(0, Math.floor(relative / slot)))
  }

  const handlePointerDown = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    pointer.current = {
      active: true,
      startX: event.clientX,
      rect: trackRef.current?.getBoundingClientRect() || null,
      dragging: false,
      id: event.pointerId,
    }
    setPressed(true)
  }

  const handlePointerMove = (event) => {
    const state = pointer.current
    if (!state.active) return
    const el = trackRef.current
    if (el && state.rect) {
      el.style.setProperty('--ds-seg-gx', `${event.clientX - state.rect.left}px`)
      el.style.setProperty('--ds-seg-gy', `${event.clientY - state.rect.top}px`)
    }
    if (!state.dragging && Math.abs(event.clientX - state.startX) > 6) {
      state.dragging = true
      try { el?.setPointerCapture(event.pointerId) } catch { /* ignore */ }
    }
    if (!state.dragging) return
    const next = indexAt(event.clientX)
    if (next >= 0 && options[next]) select(options[next].id)
  }

  const handlePointerEnd = (event) => {
    const state = pointer.current
    if (!state.active) return
    const el = trackRef.current
    if (state.dragging) {
      const next = indexAt(event.clientX)
      if (next >= 0 && options[next]) select(options[next].id)
    }
    if (state.dragging) suppressUntil.current = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 320
    state.active = false
    state.dragging = false
    state.rect = null
    state.id = null
    setPressed(false)
    try {
      if (el?.hasPointerCapture?.(event.pointerId)) el.releasePointerCapture(event.pointerId)
    } catch { /* ignore */ }
  }

  const handleClick = (id, position) => {
    // 拖动结束时浏览器可能补发一次 click，避免把刚拖到的选项又切回去。
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (now < suppressUntil.current) {
      suppressUntil.current = 0
      return
    }
    if (typeof position === 'number' && position !== index) {
      trackRef.current?.querySelectorAll('[role="tab"]')[position]?.focus?.()
    }
    select(id)
  }

  const handleKeyDown = (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const direction = event.key === 'ArrowRight' ? 1 : -1
    const next = (index + direction + count) % count
    const option = options[next]
    if (!option) return
    select(option.id)
    trackRef.current?.querySelectorAll('[role="tab"]')[next]?.focus?.()
  }

  return (
    <div
      ref={trackRef}
      className={cn('ds-seg', pressed && 'is-pressed', className)}
      data-size={size}
      data-ready={ready ? 'true' : 'false'}
      role="tablist"
      aria-label={ariaLabel}
      style={{
        '--ds-seg-x': `${offset}px`,
        '--ds-seg-w': segWidth > 0 ? `${segWidth}px` : `calc((100% - ${PAD * 2}px) / ${count})`,
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onKeyDown={handleKeyDown}
    >
      <span className="ds-seg-thumb" aria-hidden="true" />
      {options.map((option, position) => {
        const Icon = option.icon
        const active = position === index
        return (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className={cn('ds-seg-item', active && 'is-active')}
            onClick={() => handleClick(option.id, position)}
          >
            <span className="ds-seg-content">
              {Icon ? (
                <span className="ds-seg-icon" aria-hidden="true">
                  {typeof Icon === 'function' ? <Icon size={13} strokeWidth={1.6} /> : Icon}
                </span>
              ) : null}
              <span className="ds-seg-label">{option.label}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
