import { useEffect, useRef } from 'react'

export function useClickOutside(onOutside) {
  const ref = useRef(null)
  useEffect(() => {
    if (!onOutside) return undefined
    const handler = (event) => {
      if (ref.current && !ref.current.contains(event.target)) onOutside(event)
    }
    document.addEventListener('pointerdown', handler, true)
    return () => document.removeEventListener('pointerdown', handler, true)
  }, [onOutside])
  return ref
}

export function useEscape(onEscape, active = true) {
  useEffect(() => {
    if (!active) return undefined
    const handler = (event) => {
      if (event.key === 'Escape') onEscape(event)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onEscape, active])
}
