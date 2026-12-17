// End-to-end: real Stockfish (lite, single-threaded, in Node) on Morphy's Opera Game.
import { createRequire } from 'node:module'
import { afterAll, describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'
import { parseInfo } from '../engine/uci'
import { loadBook } from '../openings/book'
import { OPERA, QF5_GAME } from './fixtures'
import { applyDeeperEval, buildReview, movesToRecheck, parseGame, RECHECK_EXTRA_DEPTH, terminalEval } from './reviewGame'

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
    /** Forget earlier games (clears the hash), so each test searches the same way. */
    newGame: () => sf.processCommand('ucinewgame'),
    quit: () => sf.terminate?.(),
  }
}

// The stockfish package loads its wasm once per file: share one engine.
const engine = nodeEngine()
afterAll(() => engine.quit())

describe('review of the Opera Game', () => {
  it('finds the brilliant queen sacrifice and the mate', { timeout: 120_000 }, async () => {
    await loadBook()
    const game = parseGame(OPERA)
    engine.newGame()
    const evals: PositionEval[] = []
    for (const fen of game.fens) evals.push(terminalEval(fen) ?? (await engine.search(fen, 14, 2)))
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

describe('a sacrifice a shallow search misses', () => {
  it('becomes brilliant once its moves are searched deeper', { timeout: 120_000 }, async () => {
    await loadBook()
    const game = parseGame(QF5_GAME)
    engine.newGame()
    const evals: PositionEval[] = []
    for (const fen of game.fens) evals.push(terminalEval(fen) ?? (await engine.search(fen, 12, 2)))
    const qf5 = game.moves.findIndex((m) => m.san === 'Qf5')
    // Depth 12 is a coin flip here (it depends on what's in the hash): pin the
    // verdicts of the run that preferred 12...f6, as a background review saw them.
    evals[qf5] = {
      depth: 12,
      source: 'engine',
      lines: [
        { move: 'f7f6', pv: ['f7f6', 'e4c5', 'd6c5'], cp: -233 },
        { move: 'd7f5', pv: ['d7f5', 'e2e3', 'f7f6'], cp: -120 },
      ],
    }
    evals[qf5 + 1] = { depth: 12, source: 'engine', lines: [{ move: 'e2e3', pv: ['e2e3', 'f7f6'], cp: -120 }] }

    // So at depth 12 Qf5 looks like an inaccuracy (it loses more than a brilliant may).
    const shallow = buildReview(game, evals)
    expect(shallow.moves[qf5].cls).toBe('inaccuracy')
    expect(shallow.moves[qf5].bestSan).toBe('f6')

    // The review's second look searches it deeper.
    expect(movesToRecheck(evals, shallow.moves)).toContain(qf5)
    const deeper = [...evals]
    for (const p of [qf5, qf5 + 1]) deeper[p] = await engine.search(game.fens[p], 12 + RECHECK_EXTRA_DEPTH, 2)
    expect(buildReview(game, deeper).moves[qf5].cls).toBe('brilliant')

    // A deeper live search of the position before it overrules the saved verdict too.
    const live = await engine.search(game.fens[qf5], 12 + RECHECK_EXTRA_DEPTH, 2)
    const lines = live.lines.map((l) => ({ cp: l.cp, mate: l.mate, pv: l.pv, depth: live.depth }))
    const updated = applyDeeperEval(game, evals, qf5, lines)!
    expect(updated.moves[qf5].cls).toBe('brilliant')
    // ...but not when it is no deeper than the review, or agrees with it.
    expect(applyDeeperEval(game, evals, qf5, lines.map((l) => ({ ...l, depth: 13 })))).toBeNull()
    expect(applyDeeperEval(game, updated.positions, qf5, lines)).toBeNull()
  })
})
