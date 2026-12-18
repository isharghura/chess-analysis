import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'

describe('reviewLine', () => {
  it('rates moves played on the analysis board like a game of the same moves', { timeout: 60_000 }, async () => {
    const { loadBook } = await import('../openings/book')
    const { buildReview, parseGame } = await import('./reviewGame')
    const { reviewLine } = await import('./lineReview')
    await loadBook()

    for (const start of [undefined, 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 b - - 0 8']) {
      const c = new Chess(start)
      for (const p of [3, 1, 4, 1, 5, 9, 2, 6]) c.move(c.moves()[p % c.moves().length])
      const game = parseGame(c.pgn())
      const ucis = game.moves.map((m) => m.lan)
      let seed = 11
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
      const evals: PositionEval[] = game.fens.map((fen) => {
        const legal = new Chess(fen).moves({ verbose: true }).map((m) => m.lan)
        const first = legal[Math.floor(rnd() * legal.length)]
        const cp = Math.round((rnd() - 0.5) * 900)
        return { depth: 16, source: 'engine', lines: [{ move: first ?? '', pv: first ? [first] : [], cp }] }
      })

      expect(reviewLine(game.startFen, ucis, evals)).toEqual(buildReview(game, evals).moves)
      // Rated in order, up to the first position not evaluated yet.
      const gap: (PositionEval | undefined)[] = [...evals]
      gap[5] = undefined
      expect(reviewLine(game.startFen, ucis, gap)).toEqual(buildReview(game, evals).moves.slice(0, 4))
      expect(reviewLine(game.startFen, ucis, [undefined, ...evals.slice(1)])).toEqual([])
    }
  })
})
