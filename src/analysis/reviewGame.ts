import { Chess, type Move } from 'chess.js'
import { db } from '../db/db'
import type { Searcher } from '../engine/pool'
import { cloudEval, tablebaseEval } from '../engine/remote'
import type { PositionEval } from '../engine/types'
import { fenKey, moveToUci, pieceCount, uciLineToSan } from '../lib/chess'
import { identifyOpening, isBookPosition, loadBook } from '../openings/book'
import { estimateRating, gameAccuracy, moveAccuracy } from './accuracy'
import { classifyMove } from './classify'
import { coachText } from './coach'
import { sacrificeValue } from './sacrifice'
import type { MoveClass, MoveReview, ReviewSummary } from './types'
import { winPercent } from './winChance'

export interface ParsedGame {
  startFen: string
  moves: Move[]
  /** fens[i] is the position before move i; fens[moves.length] is the final position. */
  fens: string[]
  headers: Record<string, string>
}

export function parseGame(pgn: string): ParsedGame {
  const chess = new Chess()
  chess.loadPgn(pgn, { strict: false })
  const headers = chess.getHeaders()
  const moves = chess.history({ verbose: true })
  const startFen = moves[0]?.before ?? chess.fen()
  return { startFen, moves, fens: [startFen, ...moves.map((m) => m.after)], headers }
}

/** Evaluation of a position that needs no engine (mate, stalemate, draw), or null. */
export function terminalEval(fen: string): PositionEval | null {
  const chess = new Chess(fen)
  if (chess.isCheckmate()) {
    // The side to move is mated.
    return { depth: 0, source: 'terminal', lines: [{ move: '', pv: [], mate: chess.turn() === 'w' ? -0.5 : 0.5 }] }
  }
  if (chess.isStalemate() || chess.isInsufficientMaterial() || chess.isThreefoldRepetition())
    return { depth: 0, source: 'terminal', lines: [{ move: '', pv: [], cp: 0 }] }
  return null
}

export interface EvalSettings {
  engine: Searcher
  depth: number
  multiPv?: number
  useCloud: boolean
  useTablebase: boolean
  /** Consecutive cloud misses; after a few, the game has left known theory. */
  cloudMisses?: number
  /** Positions to evaluate at once (with an engine pool). Default 1. */
  concurrency?: number
}

/** Evaluate one position: cache → terminal → tablebase → cloud → local engine. */
export async function evaluatePosition(fen: string, s: EvalSettings, ply = 0): Promise<PositionEval> {
  const multiPv = s.multiPv ?? 2
  const term = terminalEval(fen)
  if (term) return term
  const key = `${s.engine.flavor}:${s.depth}:${multiPv}:${fenKey(fen)}`
  const cached = await db.evalCache.get(key)
  if (cached) return cached.eval

  let result: PositionEval | null = null
  if (s.useTablebase && pieceCount(fen) <= 7) result = await tablebaseEval(fen)
  if (!result && s.useCloud && ply < 40 && (s.cloudMisses ?? 0) < 3) {
    result = await cloudEval(fen, s.depth, multiPv)
    s.cloudMisses = result ? 0 : (s.cloudMisses ?? 0) + 1
  }
  if (!result) {
    const lines = await s.engine.search({ fen, depth: s.depth, multiPv })
    const whiteToMove = fen.split(' ')[1] === 'w'
    const sign = whiteToMove ? 1 : -1
    result = {
      depth: Math.max(0, ...lines.map((l) => l.depth)),
      source: 'engine',
      lines: lines.map((l) => ({
        move: l.pv[0],
        pv: l.pv,
        cp: l.score.cp === undefined ? undefined : sign * l.score.cp,
        mate: l.score.mate === undefined ? undefined : sign * l.score.mate,
      })),
    }
    if (result.lines.length === 0) throw new Error('Engine returned no lines (search cancelled?)')
  }
  await db.evalCache.put({ key, eval: result })
  return result
}

/** White's win% for a position eval. */
export function whiteWin(pe: PositionEval): number {
  const top = pe.lines[0]
  if (!top) return 50
  return winPercent({ cp: top.cp, mate: top.mate })
}

const moverWin = (pe: PositionEval, color: 'w' | 'b', line = 0): number | undefined => {
  const l = pe.lines[line]
  if (!l) return undefined
  const w = winPercent({ cp: l.cp, mate: l.mate })
  return color === 'w' ? w : 100 - w
}

const moverMate = (pe: PositionEval, color: 'w' | 'b'): number | undefined => {
  const m = pe.lines[0]?.mate
  if (m === undefined || pe.source === 'terminal') return undefined
  return color === 'w' ? m : -m
}

/** Turn per-position evals into per-move classifications and a summary. Pure. */
export function buildReview(game: ParsedGame, evals: PositionEval[]): { moves: MoveReview[]; summary: ReviewSummary } {
  const reviews: MoveReview[] = []
  let inBook = true
  let prevLoss: number | undefined

  game.moves.forEach((move, i) => {
    const color = move.color
    const before = evals[i]
    const after = evals[i + 1]
    const epBefore = (moverWin(before, color) ?? 50) / 100
    const epAfter = (moverWin(after, color) ?? 50) / 100
    const second = moverWin(before, color, 1)
    const uci = moveToUci(move)
    const best = before.lines[0]
    const playedIsBest = !!best && best.move === uci
    const legalMoves = new Chess(move.before).moves().length
    inBook = inBook && isBookPosition(move.after)
    const prev = game.moves[i - 1]
    const isRecapture = !!prev?.captured && !!move.captured && prev.to === move.to
    const mateAfter = after.source === 'terminal' && after.lines[0]?.mate !== undefined ? 1 : moverMate(after, color)

    const cls: MoveClass = classifyMove({
      epBefore,
      epAfter,
      epSecond: second === undefined ? undefined : second / 100,
      playedIsBest,
      legalMoves,
      isBook: inBook,
      sacrifice: sacrificeValue(move.before, move.after, move.captured),
      matingAfter: (mateAfter ?? 0) > 0,
      isRecapture,
      prevOpponentLoss: prevLoss,
    })

    const bestSan = best?.move ? uciLineToSan(move.before, [best.move])[0] : undefined
    const review: MoveReview = {
      ply: i + 1,
      san: move.san,
      uci,
      color,
      fenBefore: move.before,
      fenAfter: move.after,
      cls,
      epBefore,
      epAfter,
      accuracy: moveAccuracy(epBefore * 100, epAfter * 100),
      bestUci: best?.move || undefined,
      bestSan,
      bestPv: best?.pv,
      coach: '',
    }
    review.coach = coachText({
      cls,
      san: move.san,
      color,
      fenBefore: move.before,
      fenAfter: move.after,
      bestSan: playedIsBest ? undefined : bestSan,
      bestUci: playedIsBest ? undefined : best?.move,
      bestPv: playedIsBest ? undefined : best?.pv,
      replyPv: after.lines[0]?.pv,
      mateBefore: moverMate(before, color),
      mateAfter,
    })
    reviews.push(review)
    prevLoss = Math.max(0, epBefore - epAfter)
  })

  const whiteWins = evals.map(whiteWin)
  const whiteFirst = game.startFen.split(' ')[1] === 'w'
  const accuracy = gameAccuracy(whiteWins, whiteFirst)
  const counts: ReviewSummary['counts'] = { white: {}, black: {} }
  for (const r of reviews) {
    const side = r.color === 'w' ? counts.white : counts.black
    side[r.cls] = (side[r.cls] ?? 0) + 1
  }
  const notable = new Set<MoveClass>(['brilliant', 'great', 'mistake', 'miss', 'blunder'])
  const keyMoments = reviews
    .filter((r) => notable.has(r.cls))
    .sort((a, b) => Math.abs(b.epBefore - b.epAfter) - Math.abs(a.epBefore - a.epAfter))
    .slice(0, 6)
    .map((r) => r.ply)
    .sort((a, b) => a - b)

  return {
    moves: reviews,
    summary: {
      accuracy,
      estimatedRating: {
        white: accuracy.white === null ? null : estimateRating(accuracy.white),
        black: accuracy.black === null ? null : estimateRating(accuracy.black),
      },
      counts,
      opening: identifyOpening(game.fens) ?? undefined,
      keyMoments,
    },
  }
}

export interface ReviewProgress {
  done: number
  total: number
}

/** Evaluate every position of a game and build its review. */
export async function reviewGame(
  game: ParsedGame,
  s: EvalSettings,
  onProgress?: (p: ReviewProgress, partial: PositionEval[]) => void,
  signal?: AbortSignal,
): Promise<{ positions: PositionEval[]; moves: MoveReview[]; summary: ReviewSummary }> {
  await loadBook()
  const total = game.fens.length
  const positions: PositionEval[] = new Array(total)
  let done = 0
  const check = () => {
    if (signal?.aborted) throw new DOMException('Review cancelled', 'AbortError')
  }
  const finish = (i: number, pe: PositionEval) => {
    positions[i] = pe
    done++
    // Report the evaluated prefix so live views never see a gap.
    let prefix = 0
    while (prefix < total && positions[prefix]) prefix++
    onProgress?.({ done, total }, positions.slice(0, prefix))
  }

  // Opening positions go one at a time while the cloud still knows them: cloud
  // lookups decide, in order, when the game has left theory.
  let i = 0
  const cloudPhase = () => s.useCloud && i < 40 && (s.cloudMisses ?? 0) < 3
  while (i < total && ((s.concurrency ?? 1) <= 1 || cloudPhase())) {
    check()
    finish(i, await evaluatePosition(game.fens[i], s, i))
    i++
  }

  // The rest are independent: evaluate them all at once and let the pool schedule them.
  if (i < total) {
    const rest = { ...s, useCloud: false }
    await Promise.all(
      game.fens.slice(i).map(async (fen, k) => {
        check()
        finish(i + k, await evaluatePosition(fen, rest, i + k))
      }),
    )
    check()
  }
  return { positions, ...buildReview(game, positions) }
}
