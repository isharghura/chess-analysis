import { phaseOf, type Phase } from '../lib/chess'
import type { MoveClass, MoveReview } from './types'

// Per-move accuracy is lichess's formula; game accuracy is fitted to chess.com's.
// https://github.com/lichess-org/lila/blob/master/modules/analyse/src/main/AccuracyPercent.scala

/** Accuracy of a single move given the mover's win% before and after it. */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100
  const diff = winBefore - winAfter
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * diff) - 3.166924740191411
  return Math.max(0, Math.min(100, raw + 1)) // +1 uncertainty bonus, as lichess does
}

/** How much faster a move's score falls with lost win% in game accuracy than in moveAccuracy. */
const GAME_DECAY = 1.4
/** The lowest score one move can get in game accuracy. */
const GAME_FLOOR = 20

/** One move's score for game accuracy: moveAccuracy's curve, steeper and floored. */
function gameMoveScore(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * GAME_DECAY * (winBefore - winAfter)) - 3.166924740191411
  return Math.max(GAME_FLOOR, Math.min(100, raw + 1))
}

/**
 * Game accuracy per colour, fitted to chess.com's: the harmonic mean of every
 * move's score, where a score falls 1.4 times as fast with lost win% as
 * moveAccuracy and never drops below 20. On 300 chess.com games across ratings
 * (npm run bench:accuracy) it lands 4.3 points from chess.com's accuracy on
 * average. Lichess's formula, used before (a volatility-weighted mean averaged
 * with an unfloored harmonic mean), was 7.8 points off and far harsher on bad
 * games: 25 points below chess.com's for a side we put under 40.
 * @param whiteWin White's win% for every position, starting with the initial one.
 * @param whiteToMoveFirst Whether the first move in the list was played by White.
 */
export function gameAccuracy(whiteWin: number[], whiteToMoveFirst = true): { white: number | null; black: number | null } {
  const scores: Record<'white' | 'black', number[]> = { white: [], black: [] }
  for (let i = 0; i + 1 < whiteWin.length; i++) {
    const white = (i % 2 === 0) === whiteToMoveFirst
    const [before, after] = white ? [whiteWin[i], whiteWin[i + 1]] : [100 - whiteWin[i], 100 - whiteWin[i + 1]]
    scores[white ? 'white' : 'black'].push(gameMoveScore(before, after))
  }
  const harmonic = (xs: number[]) => (xs.length ? xs.length / xs.reduce((s, x) => s + 1 / x, 0) : null)
  return { white: harmonic(scores.white), black: harmonic(scores.black) }
}

/**
 * Rough performance-rating estimate from game accuracy. This is a hand-fitted
 * curve, not a statistical model: treat it as a ballpark.
 */
export function estimateRating(accuracy: number): number {
  const points: [number, number][] = [
    [0, 100],
    [40, 300],
    [50, 600],
    [60, 1000],
    [70, 1400],
    [75, 1650],
    [80, 1900],
    [85, 2200],
    [90, 2500],
    [94, 2750],
    [97, 2950],
    [100, 3200],
  ]
  for (let i = 1; i < points.length; i++) {
    const [a0, r0] = points[i - 1]
    const [a1, r1] = points[i]
    if (accuracy <= a1) return Math.round((r0 + ((accuracy - a0) / (a1 - a0)) * (r1 - r0)) / 50) * 50
  }
  return 3200
}

/** Average move accuracy per game phase for one side, or null for a phase it never played. */
export function phaseAccuracy(
  moves: Pick<MoveReview, 'ply' | 'fenBefore' | 'color' | 'accuracy'>[],
  color: 'w' | 'b',
): Record<Phase, number | null> {
  const sum: Record<Phase, number> = { opening: 0, middlegame: 0, endgame: 0 }
  const n: Record<Phase, number> = { opening: 0, middlegame: 0, endgame: 0 }
  for (const m of moves) {
    if (m.color !== color) continue
    const p = phaseOf(m.ply, m.fenBefore)
    sum[p] += m.accuracy
    n[p]++
  }
  const avg = (p: Phase) => (n[p] ? sum[p] / n[p] : null)
  return { opening: avg('opening'), middlegame: avg('middlegame'), endgame: avg('endgame') }
}

/** A phase's accuracy shown as a move-class grade. */
export function phaseGrade(accuracy: number): MoveClass {
  if (accuracy >= 90) return 'best'
  if (accuracy >= 80) return 'excellent'
  if (accuracy >= 70) return 'good'
  if (accuracy >= 55) return 'inaccuracy'
  return 'mistake'
}
