import { coachText } from './coach'
import { sacrificeValue } from './sacrifice'
import { THRESHOLDS as T } from './thresholds'
import type { MoveReview, ReviewSummary } from './types'

/**
 * Reviews saved before promotions stopped counting as sacrifices can hold a
 * "brilliant" h8=Q. Re-check each saved brilliant against the current
 * sacrifice rule and demote the ones that no longer qualify, in place.
 * Brilliant moves were within 2% of best, so they become best or excellent.
 * Returns whether anything changed.
 */
export function demoteStaleBrilliants(review: { moves: MoveReview[]; summary: ReviewSummary }): boolean {
  let changed = false
  for (const m of review.moves) {
    if (m.cls !== 'brilliant' || sacrificeValue(m.fenBefore, m.fenAfter) >= T.brilliantMinSacrifice) continue
    const cls = m.bestUci === undefined || m.bestUci === m.uci ? 'best' : 'excellent'
    m.cls = cls
    m.coach = coachText({ cls, san: m.san, color: m.color, fenBefore: m.fenBefore, fenAfter: m.fenAfter })
    const counts = m.color === 'w' ? review.summary.counts.white : review.summary.counts.black
    counts.brilliant = (counts.brilliant ?? 1) - 1
    if (!counts.brilliant) delete counts.brilliant
    counts[cls] = (counts[cls] ?? 0) + 1
    review.summary.keyMoments = review.summary.keyMoments.filter((ply) => ply !== m.ply)
    changed = true
  }
  return changed
}
