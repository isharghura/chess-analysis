// End-to-end: real Stockfish (lite, single-threaded, in Node) on Morphy's Opera Game.
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'
import { parseInfo } from '../engine/uci'
import { loadBook } from '../openings/book'
import { OPERA } from './fixtures'
import { buildReview, parseGame, terminalEval } from './reviewGame'

const require = createRequire(import.meta.url)

function nodeEngine() {
  let onLine: (l: string) => void = () => {}
  const sf = require('stockfish')('lite-single', (line: string) => onLine(line))
  return {
    search(fen: string, depth: number, multiPv: number): Promise<PositionEval> {
      return new Promise((resolve) => {
        const lines = new Map<number, ReturnType<typeof parseInfo>>()
        onLine = (line) => {
          const info = parseInfo(line)
          if (info) lines.set(info.multipv, info)
          if (line.startsWith('bestmove')) {
            const sign = fen.split(' ')[1] === 'w' ? 1 : -1
            const ls = [...lines.values()].filter(Boolean).sort((a, b) => a!.multipv - b!.multipv)
            resolve({
              depth,
              source: 'engine',
              lines: ls.map((l) => ({
                move: l!.pv[0],
                pv: l!.pv,
                cp: l!.score.cp === undefined ? undefined : sign * l!.score.cp,
                mate: l!.score.mate === undefined ? undefined : sign * l!.score.mate,
              })),
            })
          }
        }
        sf.processCommand(`setoption name MultiPV value ${multiPv}`)
        sf.processCommand(`position fen ${fen}`)
        sf.processCommand(`go depth ${depth}`)
      })
    },
    quit: () => sf.terminate?.(),
  }
}

describe('review of the Opera Game', () => {
  it('finds the brilliant queen sacrifice and the mate', { timeout: 120_000 }, async () => {
    await loadBook()
    const game = parseGame(OPERA)
    const engine = nodeEngine()
    const evals: PositionEval[] = []
    for (const fen of game.fens) evals.push(terminalEval(fen) ?? (await engine.search(fen, 14, 2)))
    engine.quit()
    const { moves, summary } = buildReview(game, evals)
    const bySan = (ply: number) => moves[ply - 1]
    expect(bySan(1).cls).toBe('book')
    expect(bySan(31).san).toBe('Qb8+')
    expect(bySan(31).cls).toBe('brilliant')
    expect(bySan(33).san).toBe('Rd8#')
    expect(['best', 'great']).toContain(bySan(33).cls)
    expect(summary.accuracy.white!).toBeGreaterThan(summary.accuracy.black!)
    expect(summary.opening?.name).toMatch(/Philidor/)
    console.log(
      moves.map((m) => `${m.ply}. ${m.san} ${m.cls}`).join('\n'),
      '\naccuracy',
      summary.accuracy,
      summary.estimatedRating,
    )
  })
})
