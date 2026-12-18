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

describe('reviewTree', () => {
  it('rates every branch like a game of the moves leading to it', { timeout: 60_000 }, async () => {
    const { loadBook } = await import('../openings/book')
    const { buildReview, parseGame } = await import('./reviewGame')
    const { reviewTree } = await import('./lineReview')
    const { addLine, newTree, pathTo, ROOT } = await import('./moveTree')
    await loadBook()

    const start = 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 8'
    const lines: number[][] = [
      [0, 1, 2, 3, 4, 5],
      [0, 1, 7, 2, 2],
      [0, 4, 1],
      [6, 6, 6, 6],
    ]
    let tree = newTree(start)
    for (const picks of lines) {
      const c = new Chess(start)
      for (const p of picks) c.move(c.moves()[p % c.moves().length])
      tree = addLine(tree, ROOT, c.history({ verbose: true }).map((m) => m.lan)).tree
    }
    let seed = 5
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const evals = new Map<string, PositionEval>()
    for (const n of tree.nodes.values()) {
      const legal = new Chess(n.fen).moves({ verbose: true }).map((m) => m.lan)
      const first = legal[Math.floor(rnd() * legal.length)]
      evals.set(n.fen, { depth: 16, source: 'engine', lines: [{ move: first ?? '', pv: first ? [first] : [], cp: Math.round((rnd() - 0.5) * 900) }] })
    }
    const reviews = reviewTree(tree, (f) => evals.get(f))
    expect(reviews.size).toBe(tree.nodes.size - 1)
    for (const n of tree.nodes.values()) {
      if (n.id === ROOT) continue
      const c = new Chess(start)
      for (const id of pathTo(n.id)) c.move(tree.nodes.get(id)!.uci)
      const game = parseGame(c.pgn())
      expect(reviews.get(n.id), n.id).toEqual(buildReview(game, game.fens.map((f) => evals.get(f)!)).moves.at(-1))
    }
  })
})
