import type { PositionEval } from '../engine/types'
import { estimateRating, gameAccuracy } from './accuracy'
import { lossBand } from './classify'
import { coachText } from './coach'
import { moveSacrifice } from './sacrifice'
import { THRESHOLDS as T } from './thresholds'
import type { MoveReview, ReviewSummary } from './types'
import { whiteWin } from './winChance'

/**
 * Reviews saved before promotions stopped counting as sacrifices can hold a
 * "brilliant" h8=Q. Re-check each saved brilliant against the current
 * sacrifice rule and demote the ones that no longer qualify, in place.
 * A demoted move gets the label its loss earns. Returns whether anything changed.
 */
export function demoteStaleBrilliants(review: { moves: MoveReview[]; summary: ReviewSummary }): boolean {
  let changed = false
  review.moves.forEach((m, i) => {
    if (m.cls !== 'brilliant') return
    // The next move's best line is the engine's line after this one.
    const line = review.moves[i + 1]?.bestPv
    if (moveSacrifice(m.fenBefore, m.fenAfter, m.uci.slice(2, 4), line) >= T.brilliantMinSacrifice) return
    const cls = m.bestUci === undefined || m.bestUci === m.uci ? 'best' : lossBand(Math.max(0, m.epBefore - m.epAfter))
    m.cls = cls
    m.coach = coachText({ cls, san: m.san, color: m.color, fenBefore: m.fenBefore, fenAfter: m.fenAfter })
    const counts = m.color === 'w' ? review.summary.counts.white : review.summary.counts.black
    counts.brilliant = (counts.brilliant ?? 1) - 1
    if (!counts.brilliant) delete counts.brilliant
    counts[cls] = (counts[cls] ?? 0) + 1
    review.summary.keyMoments = review.summary.keyMoments.filter((ply) => ply !== m.ply)
    changed = true
  })
  return changed
}

/**
 * Recompute a saved review's game accuracy and rating estimate from its stored
 * evals, in place: reviews saved before game accuracy was fitted to chess.com's
 * hold lichess's harsher numbers, which would mix with the new ones in stats.
 */
export function refreshAccuracy(review: { positions: PositionEval[]; moves: MoveReview[]; summary: ReviewSummary }) {
  if (!review.positions?.length || !review.moves.length) return
  const accuracy = gameAccuracy(review.positions.map(whiteWin), review.moves[0].color === 'w')
  review.summary.accuracy = accuracy
  review.summary.estimatedRating = {
    white: accuracy.white === null ? null : estimateRating(accuracy.white),
    black: accuracy.black === null ? null : estimateRating(accuracy.black),
  }
}
