import { useEffect } from 'react'

/**
 * Keeps the screen on while `active` (a game against the bot, a review running), so a phone doesn't dim
 * and lock mid-game. The browser drops the lock whenever the page is hidden, so it is taken again on return.
 * Does nothing where the Screen Wake Lock API is missing.
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let done = false
    const take = () => {
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock.request('screen').then(
        (l) => {
          if (done) l.release().catch(() => {})
          else lock = l
        },
        () => {}, // Refused (battery saver, no permission): the screen just dims as usual.
      )
    }
    take()
    document.addEventListener('visibilitychange', take)
    return () => {
      done = true
      document.removeEventListener('visibilitychange', take)
      lock?.release().catch(() => {})
    }
  }, [active])
}
