import { useEffect, useRef, type RefObject } from 'react'

/** A quick, mostly-horizontal flick; anything else is a scroll, a tap or a drag. */
export function swipeDirection(dx: number, dy: number, ms: number): 'left' | 'right' | null {
  if (ms > 800 || Math.abs(dx) < 40 || Math.abs(dx) < 1.5 * Math.abs(dy)) return null
  return dx < 0 ? 'left' : 'right'
}

/**
 * Calls `onSwipe` for one-finger horizontal swipes inside `ref`.
 * Touches the board claims (chessground calls preventDefault when a touch lands on or next to a piece,
 * or while a piece is selected) are left alone, so dragging pieces still works, and so are touches inside
 * anything marked `data-no-swipe` (a strip that scrolls sideways itself).
 */
export function useSwipe(ref: RefObject<HTMLElement | null>, onSwipe: (dir: 'left' | 'right') => void) {
  const cb = useRef(onSwipe)
  useEffect(() => {
    cb.current = onSwipe
  })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let start: { x: number; y: number; t: number } | null = null
    const onStart = (e: TouchEvent) => {
      const own = e.target instanceof Element && e.target.closest('[data-no-swipe]')
      start = e.touches.length === 1 && !e.defaultPrevented && !own ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp } : null
    }
    const onEnd = (e: TouchEvent) => {
      if (!start || e.changedTouches.length !== 1) return
      const t = e.changedTouches[0]
      const dir = swipeDirection(t.clientX - start.x, t.clientY - start.y, e.timeStamp - start.t)
      start = null
      if (dir) cb.current(dir)
    }
    const onCancel = () => (start = null)
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchend', onEnd, { passive: true })
    el.addEventListener('touchcancel', onCancel, { passive: true })
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onCancel)
    }
  }, [ref])
}
