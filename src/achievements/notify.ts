// When to show achievement pop-ups. Pure, so it can be tested without a browser.

export type PopupMode = 'on' | 'silent' | 'off'

export interface NoticeDecision {
  /** Badges to announce now, all in one pop-up. */
  fresh: string[]
  /** What to store as already seen, or null to leave it alone. */
  seen: string[] | null
  /** Busy importing or reviewing: check again once that finishes. */
  defer: boolean
}

/**
 * @param unlocked ids of the badges you have now
 * @param seenRaw  the stored list of badges already shown (null on the very first run)
 * @param busy     an import, batch review or puzzle search is running
 */
export function decideNotice(unlocked: string[], seenRaw: string[] | null, busy: boolean, mode: PopupMode): NoticeDecision {
  // First run: just record what you already have, so years of old games don't announce themselves.
  if (seenRaw === null) return { fresh: [], seen: [...unlocked], defer: false }
  const seen = new Set(seenRaw)
  const fresh = unlocked.filter((id) => !seen.has(id))
  if (fresh.length === 0) return { fresh: [], seen: null, defer: false }
  // Badges trickle in while 20 games are reviewed one by one: wait and announce them together.
  if (busy && mode !== 'off') return { fresh: [], seen: null, defer: true }
  return { fresh: mode === 'off' ? [] : fresh, seen: [...seen, ...fresh], defer: false }
}

/** At most one achievement sound in this many milliseconds. */
export const SOUND_GAP_MS = 30_000

export function shouldPlaySound(mode: PopupMode, now: number, lastSound: number): boolean {
  return mode === 'on' && now - lastSound >= SOUND_GAP_MS
}
