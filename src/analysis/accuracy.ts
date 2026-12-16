import { phaseOf, type Phase } from '../lib/chess'
import type { MoveClass, MoveReview } from './types'

// Accuracy formulas from lichess.
// https://github.com/lichess-org/lila/blob/master/modules/analyse/src/main/AccuracyPercent.scala

/** Accuracy of a single move given the mover's win% before and after it. */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100
  const diff = winBefore - winAfter
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * diff) - 3.166924740191411
  return Math.max(0, Math.min(100, raw + 1)) // +1 uncertainty bonus, as lichess does
}

function stdDev(xs: number[]): number {
  if (xs.length === 0) return 0
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length)
}

/**
 * Game accuracy per colour: the mean of a volatility-weighted mean and a harmonic
 * mean of the per-move accuracies.
 * @param whiteWin White's win% for every position, starting with the initial one.
 * @param whiteToMoveFirst Whether the first move in the list was played by White.
 */
export function gameAccuracy(whiteWin: number[], whiteToMoveFirst = true): { white: number | null; black: number | null } {
  const moves = whiteWin.length - 1
  if (moves < 1) return { white: null, black: null }
  const windowSize = Math.max(2, Math.min(8, Math.floor(moves / 10)))
  const windows: number[][] = []
  const firstWindow = whiteWin.slice(0, windowSize)
  for (let i = 0; i < Math.min(windowSize, whiteWin.length) - 2; i++) windows.push(firstWindow)
  for (let i = 0; i + windowSize <= whiteWin.length; i++) windows.push(whiteWin.slice(i, i + windowSize))
  const weights = windows.map((w) => Math.max(0.5, Math.min(12, stdDev(w))))

  const acc: Record<'white' | 'black', { a: number; w: number }[]> = { white: [], black: [] }
  for (let i = 0; i < moves; i++) {
    const white = (i % 2 === 0) === whiteToMoveFirst
    const prev = whiteWin[i]
    const next = whiteWin[i + 1]
    const a = white ? moveAccuracy(prev, next) : moveAccuracy(100 - prev, 100 - next)
    acc[white ? 'white' : 'black'].push({ a, w: weights[i] ?? 1 })
  }

  const combine = (xs: { a: number; w: number }[]) => {
    if (xs.length === 0) return null
    const wSum = xs.reduce((s, x) => s + x.w, 0)
    const weighted = xs.reduce((s, x) => s + x.a * x.w, 0) / wSum
    const harmonic = xs.length / xs.reduce((s, x) => s + 1 / Math.max(x.a, 1e-3), 0)
    return (weighted + harmonic) / 2
  }
  return { white: combine(acc.white), black: combine(acc.black) }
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
