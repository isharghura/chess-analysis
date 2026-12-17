// How often do our move labels and accuracy match chess.com's Game Review? Opt-in
// and slow the first time (it runs Stockfish on every position):
// `npm run bench:classify` (labels) and `npm run bench:accuracy` (accuracy).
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
// - For accuracy: recent reviewed games of the players in Chessigma's set, from
//   chess.com's public API, which reports chess.com's accuracy for each side.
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

interface ApiGame {
  uuid: string
  pgn: string
  rated: boolean
  rules: string
  time_class: string
  initial_setup?: string
  accuracies?: { white: number; black: number }
  white: { rating: number; username: string }
  black: { rating: number; username: string }
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const BANDS = [0, 800, 1200, 1600, 2000, 4000]
const PER_BAND = 60
const band = (r: number) => BANDS.findIndex((b, i) => r >= b && r < BANDS[i + 1])

/**
 * Reviewed games with chess.com's accuracies: the latest month of every player in
 * Chessigma's set, PER_BAND games per rating band. Fetched once into .bench-cache/.
 */
async function accuracyGames(): Promise<ApiGame[]> {
  const file = join(CACHE, 'chesscom-accuracy-games.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  const get = async (url: string) => {
    const res = await fetch(url, { headers: { 'User-Agent': 'eloholic-benchmark' } })
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
    return res.json()
  }
  const players = new Set<string>()
  for (const g of await chessigmaGames())
    for (const side of ['White', 'Black']) {
      const name = new RegExp(`\\[${side} "([^"]+)"\\]`).exec(g.pgn)?.[1]
      if (name) players.add(name.toLowerCase())
    }
  const found = new Map<string, ApiGame>()
  for (const player of players) {
    try {
      const { archives } = (await get(`https://api.chess.com/pub/player/${encodeURIComponent(player)}/games/archives`)) as {
        archives: string[]
      }
      if (!archives.length) continue
      const { games } = (await get(archives[archives.length - 1])) as { games: ApiGame[] }
      for (const g of games)
        if (g.accuracies && g.rated && g.rules === 'chess' && (g.initial_setup ?? START) === START && g.time_class !== 'daily')
          found.set(g.uuid, g)
    } catch (e) {
      console.log(`skipped ${player}: ${(e as Error).message}`)
    }
  }
  const picked: ApiGame[] = []
  const byBand = new Map<number, ApiGame[]>()
  for (const g of [...found.values()].sort((a, b) => a.uuid.localeCompare(b.uuid))) {
    const b = band((g.white.rating + g.black.rating) / 2)
    const list = byBand.get(b) ?? []
    if (list.length < PER_BAND && parseGame(g.pgn).moves.length >= 20) list.push(g)
    byBand.set(b, list)
  }
  for (const list of byBand.values()) picked.push(...list)
  writeFileSync(file, JSON.stringify(picked))
  return picked
}

describe.skipIf(!process.env.BENCH)('accuracy vs chess.com', () => {
  // Tried 2026-12-16: a win% curve whose slope depends on the player's rating
  // (k = 0.00368 * scale * exp(tilt * (rating - 1500) / 1000)) gave no gain over
  // lichess's fixed curve (mean error 7.76 at best vs 7.81), and the error showed
  // no trend by rating. The gap was the accuracy formula: lichess's was far
  // harsher than chess.com's on bad games. Fitting gameAccuracy here took the
  // mean error from 7.81 to 4.26.
  it("compares our game accuracy with chess.com's", { timeout: 3 * 60 * 60_000 }, async () => {
    mkdirSync(CACHE, { recursive: true })
    await loadBook()
    const games = (await accuracyGames()).map((g) => ({ api: g, parsed: parseGame(g.pgn) }))
    expect(games.length).toBeGreaterThan(0)
    const pool = lazyPool()
    const evals = await evaluate([...new Set(games.flatMap((g) => g.parsed.fens))], DEPTH, pool)
    await pool.close()

    const sides = games.flatMap(({ api, parsed }) => {
      const { accuracy } = buildReview(parsed, parsed.fens.map((fen) => terminalEval(fen) ?? evals[fenKey(fen)])).summary
      return (['white', 'black'] as const).map((side) => ({
        rating: api[side].rating,
        ours: accuracy[side] ?? 0,
        theirs: api.accuracies![side],
      }))
    })
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
    const bias = (rows: typeof sides) => {
      const b = mean(rows.map((r) => r.ours - r.theirs))
      return `${b >= 0 ? '+' : ''}${b.toFixed(1)} (${rows.length})`
    }
    const byRating = BANDS.slice(0, -1).map((lo, i) => `${lo}+ ${bias(sides.filter((r) => band(r.rating) === i))}`)
    const byLevel = [0, 40, 60, 80].map((lo, i, all) => {
      const hi = all[i + 1] ?? 101
      return `${lo}-${Math.min(hi, 100)} ${bias(sides.filter((r) => r.ours >= lo && r.ours < hi))}`
    })
    writeFileSync(join(CACHE, 'accuracy-report.json'), JSON.stringify(sides, null, 2))
    console.log(
      [
        `${games.length} games (${sides.length} sides), depth ${DEPTH}.`,
        `Mean absolute error vs chess.com accuracy: ${mean(sides.map((r) => Math.abs(r.ours - r.theirs))).toFixed(2)}`,
        `Ours minus chess.com, by player rating: ${byRating.join(', ')}`,
        `Ours minus chess.com, by our accuracy: ${byLevel.join(', ')}`,
      ].join('\n'),
    )
  })
})
