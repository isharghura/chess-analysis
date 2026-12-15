import { THRESHOLDS as T } from './thresholds'
import type { MoveClass } from './types'

export interface ClassifyInput {
  /** Mover's expected points with best play before the move (0–1). */
  epBefore: number
  /** Mover's expected points after the played move. */
  epAfter: number
  /** Mover's expected points for the second-best move, if known. */
  epSecond?: number
  playedIsBest: boolean
  legalMoves: number
  isBook: boolean
  /** Net material offered by the move (from sacrificeValue). */
  sacrifice: number
  /** The engine sees forced mate for the mover after this move. */
  matingAfter: boolean
  /** The move recaptures on the square the opponent just captured on. */
  isRecapture: boolean
  /** Expected-points loss of the opponent's previous move, if any. */
  prevOpponentLoss?: number
}

export function lossBand(loss: number): MoveClass {
  if (loss <= T.excellent) return 'excellent'
  if (loss <= T.good) return 'good'
  if (loss <= T.inaccuracy) return 'inaccuracy'
  if (loss <= T.mistake) return 'mistake'
  return 'blunder'
}

/** 0 = losing, 1 = roughly equal, 2 = winning. */
export const outcomeBand = (ep: number) => (ep < T.losing ? 0 : ep > T.winning ? 2 : 1)

export function classifyMove(m: ClassifyInput): MoveClass {
  const loss = Math.max(0, m.epBefore - m.epAfter)
  if (m.isBook) return 'book'
  if (m.legalMoves === 1) return 'forced'

  const nearBest = m.playedIsBest || loss <= T.brilliantMaxLoss
  if (
    nearBest &&
    m.sacrifice >= T.brilliantMinSacrifice &&
    m.epAfter >= T.brilliantMinWinAfter &&
    (m.epBefore < T.brilliantMaxWinBefore || m.matingAfter)
  )
    return 'brilliant'

  if (
    m.playedIsBest &&
    m.epSecond !== undefined &&
    !m.isRecapture &&
    m.epBefore - m.epSecond >= T.greatGap &&
    outcomeBand(m.epAfter) > outcomeBand(m.epSecond)
  )
    return 'great'

  if (m.playedIsBest || loss < 0.001) return 'best'

  if (
    m.prevOpponentLoss !== undefined &&
    m.prevOpponentLoss >= T.missOpponentLoss &&
    loss >= T.missLoss &&
    m.epAfter >= T.missMinWinAfter
  )
    return 'miss'

  return lossBand(loss)
}
