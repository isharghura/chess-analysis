// How often do our move labels match chess.com's Game Review? Opt-in and slow
// the first time (it runs Stockfish on every position): `npm run bench:classify`.
// Evals are cached in .bench-cache/, so later runs only rerun the classifier,
// which makes trying a threshold change take seconds. Like the app's review, it
// searches depth 16 and then gives doubtful moves a deeper second look.
//
// Data:
// - Chessigma's brilliant benchmark: 100 chess.com games, each with the ply that
//   chess.com marked Brilliant (https://www.chessigma.com/benchmarks/brilliant).
//   It carries no license, so it is downloaded into .bench-cache/, not committed.
// - Our own hand-copied reviews in src/analysis/benchmark-labels/*.json:
//   { "pgn": "...", "labels": { "14": "great", ... }, "complete": true }
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'
import { parseInfo } from '../engine/uci'
import { fenKey } from '../lib/chess'
import { loadBook } from '../openings/book'
import { type LabelledGame, pct, scoreGames } from './benchmark'
import { buildReview, movesToRecheck, parseGame, RECHECK_EXTRA_DEPTH, terminalEval } from './reviewGame'
import { sacrificeValue } from './sacrifice'
import { CLASS_ORDER, type MoveClass } from './types'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const CACHE = join(ROOT, '.bench-cache')
const LABELS = join(ROOT, 'src/analysis/benchmark-labels')
const CHESSIGMA_URL = 'https://www.chessigma.com/benchmarks/brilliant/data'
// The app's review defaults: the lite engine, depth 16, two lines.
const DEPTH = Number(process.env.BENCH_DEPTH ?? 16)
const MULTI_PV = 2
/** BENCH_RECHECK=0 scores the first, shallow pass alone. */
const RECHECK = process.env.BENCH_RECHECK !== '0'

async function chessigmaGames(): Promise<LabelledGame[]> {
  const file = join(CACHE, 'chessigma-brilliant.json')
  if (!existsSync(file)) {
    const res = await fetch(CHESSIGMA_URL)
    if (!res.ok) throw new Error(`Chessigma dataset: HTTP ${res.status}`)
    writeFileSync(file, await res.text())
  }
  const data = JSON.parse(readFileSync(file, 'utf8')) as { pgn: string; ply: number }[]
  return data.map((d, i) => ({
    name: /\[Link "([^"]+)"\]/.exec(d.pgn)?.[1] ?? `chessigma #${i + 1}`,
    pgn: d.pgn,
    labels: { [d.ply]: 'brilliant' },
    complete: false,
  }))
}

function ownGames(): LabelledGame[] {
  if (!existsSync(LABELS)) return []
  return readdirSync(LABELS)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const d = JSON.parse(readFileSync(join(LABELS, f), 'utf8')) as Omit<LabelledGame, 'name'>
      return { ...d, name: f }
    })
}

/** Single-threaded Stockfish engines, one per worker thread, fed from one queue. */
function enginePool(size: number) {
  type Job = { fen: string; depth: number; resolve: (e: PositionEval) => void }
  const queue: Job[] = []
  const idle: Worker[] = []
  const busy = new Map<Worker, Job>()
  const workerFile = join(ROOT, 'scripts/bench/engine-worker.cjs')

  const dispatch = () => {
    while (idle.length && queue.length) {
      const w = idle.pop()!
      const job = queue.shift()!
      busy.set(w, job)
      w.postMessage({ id: 0, fen: job.fen, depth: job.depth, multiPv: MULTI_PV })
    }
  }
  const workers = Array.from({ length: size }, () => {
    const w = new Worker(workerFile)
    w.on('message', ({ lines }: { lines: string[] }) => {
      const job = busy.get(w)!
      busy.delete(w)
      idle.push(w)
      job.resolve(toEval(job.fen, lines))
      dispatch()
    })
    idle.push(w)
    return w
  })
  return {
    search: (fen: string, depth: number) =>
      new Promise<PositionEval>((resolve) => {
        queue.push({ fen, depth, resolve })
        dispatch()
      }),
    close: () => Promise.all(workers.map((w) => w.terminate())),
  }
}

/** The last full set of lines of a search, scored from White's point of view. */
function toEval(fen: string, raw: string[]): PositionEval {
  const byPv = new Map<number, NonNullable<ReturnType<typeof parseInfo>>>()
  for (const line of raw) {
    const info = parseInfo(line)
    if (info) byPv.set(info.multipv, info)
  }
  const sign = fen.split(' ')[1] === 'w' ? 1 : -1
  const lines = [...byPv.values()].sort((a, b) => a.multipv - b.multipv)
  return {
    depth: Math.min(...lines.map((l) => l.depth)),
    source: 'engine',
    lines: lines.map((l) => ({
      move: l.pv[0],
      pv: l.pv,
      cp: l.score.cp === undefined ? undefined : sign * l.score.cp,
      mate: l.score.mate === undefined ? undefined : sign * l.score.mate,
    })),
  }
}

/** Starts the engines only if some position isn't cached. */
function lazyPool() {
  let pool: ReturnType<typeof enginePool> | null = null
  return {
    search: (fen: string, depth: number) => (pool ??= enginePool(Math.max(1, availableParallelism() - 1))).search(fen, depth),
    close: async () => {
      await pool?.close()
    },
  }
}

/** Evals of `fens` at `depth`, from .bench-cache/ where possible; new ones are saved there. */
async function evaluate(fens: string[], depth: number, pool: ReturnType<typeof lazyPool>) {
  const file = join(CACHE, `evals-lite-d${depth}-pv${MULTI_PV}.json`)
  const cache: Record<string, PositionEval> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  const todo = fens.filter((fen) => !terminalEval(fen) && !cache[fenKey(fen)])
  const started = Date.now()
  let done = 0
  await Promise.all(
    todo.map(async (fen) => {
      cache[fenKey(fen)] = await pool.search(fen, depth)
      if (++done % 500 === 0) {
        writeFileSync(file, JSON.stringify(cache))
        console.log(`depth ${depth}: ${done}/${todo.length} in ${Math.round((Date.now() - started) / 1000)}s`)
      }
    }),
  )
  if (todo.length) writeFileSync(file, JSON.stringify(cache))
  return cache
}

describe.skipIf(!process.env.BENCH)('classification vs chess.com', () => {
  it('scores our labels against chess.com Game Review', { timeout: 3 * 60 * 60_000 }, async () => {
    mkdirSync(CACHE, { recursive: true })
    await loadBook()
    const games = [...(await chessigmaGames()), ...ownGames()]
    expect(games.length).toBeGreaterThan(0)

    // Evaluate every position, reusing earlier runs, then give the moves a deeper
    // second look the way the app's review does.
    const pool = lazyPool()
    const parsed = games.map((g) => ({ game: g, parsed: parseGame(g.pgn) }))
    const shallow = await evaluate([...new Set(parsed.flatMap((p) => p.parsed.fens))], DEPTH, pool)
    const recheck = parsed.map(({ parsed: p }) => {
      const evals = p.fens.map((fen) => terminalEval(fen) ?? shallow[fenKey(fen)])
      const moves = buildReview(p, evals).moves
      return RECHECK ? [...new Set(movesToRecheck(evals, moves).flatMap((m) => [m, m + 1]))] : []
    })
    const deep = await evaluate(
      [...new Set(parsed.flatMap(({ parsed: p }, i) => recheck[i].map((ply) => p.fens[ply])))],
      DEPTH + RECHECK_EXTRA_DEPTH,
      pool,
    )
    await pool.close()

    const reviewed = parsed.map(({ game, parsed: p }, i) => {
      const evals = p.fens.map((fen, ply) =>
        terminalEval(fen) ?? (recheck[i].includes(ply) ? deep[fenKey(fen)] : shallow[fenKey(fen)]),
      )
      return { game, parsed: p, moves: buildReview(p, evals).moves }
    })
    const score = scoreGames(reviewed)

    // Every labelled ply we got wrong, with what the classifier saw.
    const disagreements = reviewed.flatMap(({ game, parsed: p, moves }) =>
      moves
        .filter((m) => game.labels[m.ply] && game.labels[m.ply] !== m.cls)
        .map((m) => ({
          game: game.name,
          ply: m.ply,
          san: m.san,
          theirs: game.labels[m.ply],
          ours: m.cls,
          moverElo: Number(p.headers[m.color === 'w' ? 'WhiteElo' : 'BlackElo']) || null,
          epBefore: +m.epBefore.toFixed(3),
          epAfter: +m.epAfter.toFixed(3),
          engineBest: m.bestUci === m.uci ? null : m.bestSan,
          sacrifice: sacrificeValue(m.fenBefore, m.fenAfter),
        })),
    )
    const ourBrilliants = reviewed.flatMap(({ game, moves }) =>
      moves.filter((m) => m.cls === 'brilliant' && !game.labels[m.ply]).map((m) => `${game.name} ply ${m.ply} ${m.san}`),
    )
    writeFileSync(
      join(CACHE, 'report.json'),
      JSON.stringify({ depth: DEPTH, games: games.length, score, disagreements, ourBrilliants }, null, 2),
    )

    const rows = CLASS_ORDER.filter((c) => score.perLabel[c]).map((c) => {
      const s = score.perLabel[c]!
      return [
        c.padEnd(11),
        String(s.theirs).padStart(5),
        pct(s.agree, s.theirs).padStart(6),
        String(s.ours).padStart(5),
        pct(s.oursAgree, s.ours).padStart(6),
        String(s.oursUnchecked).padStart(9),
      ].join(' ')
    })
    const confusion = (label: MoveClass) =>
      Object.entries(score.confusion[label] ?? {})
        .sort((a, b) => b[1] - a[1])
        .map(([k, n]) => `${k} ${n}`)
        .join(', ')
    console.log(
      [
        `${games.length} games, depth ${DEPTH}. Agreement on labelled moves: ${pct(score.agree, score.labelled)} (${score.agree}/${score.labelled})`,
        '',
        'label       chess  match  ours  right  unchecked',
        ...rows,
        '',
        'chess  = moves chess.com gave this label; match = share we labelled the same',
        'ours   = moves we gave it where chess.com\'s label is known; right = share chess.com agreed',
        'unchecked = ours in games where chess.com only labelled one move (Chessigma)',
        '',
        `chess.com brilliant, ours: ${confusion('brilliant')}`,
        `Report with every disagreement: ${join(CACHE, 'report.json')}`,
      ].join('\n'),
    )
  })
})
