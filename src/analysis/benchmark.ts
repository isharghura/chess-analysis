// Scores our move labels against chess.com's Game Review labels. Pure: the engine
// work and file IO live in classify.benchmark.test.ts.
import type { MoveClass, MoveReview } from './types'

/** One game with some of chess.com's labels, by 1-based ply. */
export interface LabelledGame {
  /** Where the game came from, for the report. */
  name: string
  pgn: string
  labels: Record<number, MoveClass>
  /**
   * True when every move's chess.com label is recorded, so our extra labels in
   * the game count against us. False for sets like Chessigma's, which only name
   * one brilliant move per game.
   */
  complete: boolean
  /**
   * For a game that isn't complete: the labels it does record every instance of.
   * chess.com's events viewer marks only brilliant, great, mistake, miss and
   * blunder, so a ply it leaves unmarked got none of those, and giving it one of
   * them counts against us.
   */
  covers?: MoveClass[]
  /** The data set the game came from, for a report per set. */
  source?: string
}

export interface LabelScore {
  /** Plies chess.com gave this label. */
  theirs: number
  /** Of those, how many we gave the same label. */
  agree: number
  /** Plies we gave this label where chess.com's verdict on it is known. */
  ours: number
  /** Of those, how many chess.com also gave it. */
  oursAgree: number
  /** Plies we gave this label where chess.com's label is unknown. */
  oursUnchecked: number
}

export interface BenchmarkScore {
  perLabel: Partial<Record<MoveClass, LabelScore>>
  /** chess.com label → our label → count, over labelled plies. */
  confusion: Partial<Record<MoveClass, Partial<Record<MoveClass, number>>>>
  labelled: number
  agree: number
}

const empty = (): LabelScore => ({ theirs: 0, agree: 0, ours: 0, oursAgree: 0, oursUnchecked: 0 })

export function scoreGames(games: { game: LabelledGame; moves: MoveReview[] }[]): BenchmarkScore {
  const perLabel: BenchmarkScore['perLabel'] = {}
  const confusion: BenchmarkScore['confusion'] = {}
  let labelled = 0
  let agree = 0
  for (const { game, moves } of games) {
    for (const m of moves) {
      const theirs = game.labels[m.ply]
      const ours = (perLabel[m.cls] ??= empty())
      if (theirs) {
        const t = (perLabel[theirs] ??= empty())
        t.theirs++
        labelled++
        const row = (confusion[theirs] ??= {})
        row[m.cls] = (row[m.cls] ?? 0) + 1
        if (theirs === m.cls) {
          t.agree++
          agree++
        }
      }
      if (game.complete || theirs || game.covers?.includes(m.cls)) {
        ours.ours++
        if (theirs === m.cls) ours.oursAgree++
      } else {
        ours.oursUnchecked++
      }
    }
  }
  return { perLabel, confusion, labelled, agree }
}

/** A share as a whole percent, or a dash when there is nothing to divide. */
export const pct = (n: number, d: number) => (d === 0 ? '-' : `${Math.round((100 * n) / d)}%`)
