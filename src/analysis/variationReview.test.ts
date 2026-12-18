import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'

describe('reviewVariation', () => {
  it('rates a side line as if it had been played in the game', { timeout: 60_000 }, async () => {
    const { loadBook } = await import('../openings/book')
    const { buildReview, parseGame } = await import('./reviewGame')
    const { reviewVariation } = await import('./variationReview')
    await loadBook()

    // A middlegame game of 12 plies, and a 6-move side line that leaves it after ply 4.
    const start = 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 8'
    const play = (picks: number[], from = new Chess(start)) => {
      for (const p of picks) from.move(from.moves()[p % from.moves().length])
      return from
    }
    const pgn = (c: Chess) => {
      c.setHeader('WhiteElo', '1500')
      c.setHeader('BlackElo', '1300')
      return c.pgn()
    }
    const game = parseGame(pgn(play([0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2])))
    const basePly = 4
    const branch = new Chess(game.fens[basePly])
    play([5, 3, 7, 2, 4, 6], branch)
    const ucis = branch.history({ verbose: true }).map((m) => m.lan)
    // The same line as a game of its own: what the side line's verdicts must match.
    const asGame = parseGame(pgn(play([0, 1, 2, 0, 5, 3, 7, 2, 4, 6])))
    expect(asGame.moves.slice(basePly).map((m) => m.lan)).toEqual(ucis)

    let seed = 7
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const randomEval = (fen: string, played?: string): PositionEval => {
      const legal = new Chess(fen).moves({ verbose: true }).map((m) => m.lan)
      const first = played && rnd() < 0.5 ? played : legal[Math.floor(rnd() * legal.length)]
      const second = legal.find((u) => u !== first) ?? first
      const cp = Math.round((rnd() - 0.5) * 1200)
      return {
        depth: 16,
        source: 'engine',
        lines: [
          { move: first, pv: [first], cp },
          { move: second, pv: [second], cp: cp - Math.round(rnd() * 300) },
        ],
      }
    }

    for (let trial = 0; trial < 20; trial++) {
      const evals = asGame.fens.map((fen, i) => randomEval(fen, asGame.moves[i]?.lan))
      // The saved review of the real game shares the positions up to the branch point.
      const gameEvals = game.fens.map((fen, i) => (i <= basePly ? evals[i] : randomEval(fen, game.moves[i]?.lan)))
      const saved = { positions: gameEvals, moves: buildReview(game, gameEvals).moves }
      const after = evals.slice(basePly + 1)
      const expected = buildReview(asGame, evals).moves.slice(basePly)
      expect(reviewVariation(game, saved, basePly, ucis, after), `trial ${trial}`).toEqual(expected)

      // Moves whose position isn't evaluated yet aren't rated, nor any after them.
      const gap = [...after]
      gap[3] = undefined
      expect(reviewVariation(game, saved, basePly, ucis, gap)).toEqual(expected.slice(0, 3))
    }
  })
})
