import type { PositionEval } from '../engine/types'

// Win-probability model used by lichess (fit on rated games).
// https://github.com/lichess-org/lila/blob/master/modules/analyse/src/main/WinPercent.scala

const MATE_CP = 1000

/** Centipawns from a score, with mates mapped to the cap. */
export function scoreToCp(score: { cp?: number; mate?: number }): number {
  if (score.mate !== undefined) {
    if (score.mate === 0) return -MATE_CP
    return score.mate > 0 ? MATE_CP : -MATE_CP
  }
  return Math.max(-MATE_CP, Math.min(MATE_CP, score.cp ?? 0))
}

/** Win chance in percent (0–100) for the side the score belongs to. */
export function winPercent(score: { cp?: number; mate?: number }): number {
  if (score.mate !== undefined) return score.mate > 0 ? 100 : 0
  const cp = scoreToCp(score)
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1)
}

/** Same as winPercent but from a clamped centipawn value (for the accuracy formula). */
export function winPercentFromCp(cp: number): number {
  const c = Math.max(-MATE_CP, Math.min(MATE_CP, cp))
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1)
}

/** White's win% for a position eval. */
export function whiteWin(pe: PositionEval): number {
  const top = pe.lines[0]
  if (!top) return 50
  return winPercent({ cp: top.cp, mate: top.mate })
}
