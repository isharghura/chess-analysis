import type { DrawShape } from '@lichess-org/chessground/draw'
import { Chess } from 'chess.js'
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { ParsedGame } from '../analysis/reviewGame'
import type { MoveClass, MoveReview } from '../analysis/types'
import { CLASS_META } from '../components/classMeta'
import type { GameRecord } from '../db/db'
import { getEngine, type LiveLine } from '../engine/manager'
import type { PositionEval } from '../engine/types'
import { parseUci } from '../lib/chess'
import { formatEval } from '../lib/format'
import { loadMaia, predictMaia } from '../maia/client'
import { useSettings } from '../settings'
import { ask, coachSays, provideBoard, provideGlobal, useCoach } from './client'
import { coachProfile } from './profile'
import { parseLine, toShapes } from './board'
import type { DrawArgs } from './protocol'

/** What the review page tells the coach about its board, refreshed every render. */
export interface CoachBoard {
  game: GameRecord
  parsed: ParsedGame
  reviews: MoveReview[] | undefined
  positions: PositionEval[]
  ply: number
  fen: string
  variation: { basePly: number; sans: string[]; idx: number } | null
  liveLines: LiveLine[]
  goto: (ply: number) => void
  /** Show UCI moves as a variation starting at `basePly`. */
  showLine: (basePly: number, uci: string[]) => void
}

const SYMBOL: Partial<Record<MoveClass, string>> = { brilliant: '!!', great: '!', inaccuracy: '?!', mistake: '?', miss: '?', blunder: '??' }
const LIVE_CLASSES = new Set<MoveClass>(['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder'])

provideGlobal({ get_profile: () => coachProfile() })

const moveLabel = (ply: number, san: string) => `${Math.ceil(ply / 2)}${ply % 2 === 1 ? '.' : '...'} ${san}`
const sideName = (c: 'w' | 'b') => (c === 'w' ? 'White' : 'Black')

/** The [Board] block sent with every question, so most answers need no tool call. */
export function boardContext(b: CoachBoard): string {
  const g = b.game
  const p = (pl: { name: string; rating?: number }) => `${pl.name}${pl.rating ? ` (${pl.rating})` : ''}`
  const lines = [
    `[Board] ${p(g.white)} vs ${p(g.black)}, ${g.result}, ${g.timeClass}${g.opening ? `, ${g.opening}` : ''}. ${g.userColor ? `The student played ${g.userColor === 'white' ? 'White' : 'Black'}.` : ''}`,
  ]
  const review = b.ply > 0 ? b.reviews?.[b.ply - 1] : undefined
  if (b.ply === 0) lines.push('Position: the start of the game (ply 0).')
  else {
    const mv = b.parsed.moves[b.ply - 1]
    lines.push(`Position: ply ${b.ply} of ${b.parsed.moves.length}, after ${moveLabel(b.ply, mv.san)} by ${sideName(mv.color)}.`)
    if (review) {
      const before = b.positions[b.ply - 1]?.lines[0]
      const after = b.positions[b.ply]?.lines[0]
      lines.push(
        `Review of that move: ${CLASS_META[review.cls].label}` +
          (review.bestSan && review.bestUci !== review.uci ? `; best was ${review.bestSan}${review.bestPv ? ` (line: ${pvToSan(review.fenBefore, review.bestPv, 6).join(' ')})` : ''}` : '') +
          (before && after ? `. Eval (White's view) ${formatEval(before)} → ${formatEval(after)}` : '') +
          `. App's note: "${review.coach}"`,
      )
    }
  }
  if (b.variation) lines.push(`The student is exploring a side line from ply ${b.variation.basePly}: ${b.variation.sans.slice(0, b.variation.idx).join(' ')}`)
  lines.push(`FEN on the board: ${b.fen} (${b.fen.split(' ')[1] === 'w' ? 'White' : 'Black'} to move)`)
  return lines.join('\n')
}

function pvToSan(fen: string, pv: string[], max = 10): string[] {
  const c = new Chess(fen)
  const out: string[] = []
  for (const u of pv.slice(0, max)) {
    try {
      out.push(c.move(parseUci(u)).san)
    } catch {
      break
    }
  }
  return out
}

function getState(b: CoachBoard) {
  const g = b.game
  const moves = b.parsed.moves.map((m, i) => {
    const r = b.reviews?.[i]
    const mark = r ? (SYMBOL[r.cls] ?? '') : ''
    return `${i % 2 === 0 ? `${i / 2 + 1}. ` : ''}${m.san}${mark}`
  })
  const review = b.ply > 0 ? b.reviews?.[b.ply - 1] : undefined
  return {
    white: g.white,
    black: g.black,
    result: g.result,
    timeClass: g.timeClass,
    opening: g.opening,
    studentColor: g.userColor ?? 'unknown',
    ply: b.ply,
    totalPlies: b.parsed.moves.length,
    fen: b.fen,
    sideToMove: b.fen.split(' ')[1] === 'w' ? 'white' : 'black',
    lastMove: review
      ? { move: moveLabel(b.ply, review.san), class: review.cls, best: review.bestSan, bestLine: review.bestPv ? pvToSan(review.fenBefore, review.bestPv, 8) : undefined, note: review.coach }
      : undefined,
    variation: b.variation ? { fromPly: b.variation.basePly, moves: b.variation.sans, shown: b.variation.idx } : null,
    engineLines: b.liveLines.slice(0, 3).map((l) => ({ eval: formatEval(l), depth: l.depth, line: pvToSan(b.fen, l.pv, 8).join(' ') })),
    moves: moves.join(' '),
    reviewed: !!b.reviews,
    classCounts: b.reviews ? countClasses(b.reviews) : undefined,
  }
}

function countClasses(reviews: MoveReview[]) {
  const out: Record<string, { white: number; black: number }> = {}
  for (const r of reviews) {
    if (!LIVE_CLASSES.has(r.cls)) continue
    out[r.cls] ??= { white: 0, black: 0 }
    out[r.cls][r.color === 'w' ? 'white' : 'black']++
  }
  return out
}

const nextFrame = () => new Promise((r) => setTimeout(r, 60))

/**
 * Connects the review board to the coach: provides the board tools, keeps the
 * coach's drawings for the position they were made on, and sends live
 * comments when live coaching is on.
 */
export function useBoardCoach(board: RefObject<CoachBoard | null>, thread: string, at: { ply: number; fen: string; onVariation: boolean; reviewed: boolean }) {
  const [drawn, setDrawn] = useState<{ fen: string; shapes: DrawShape[] } | null>(null)
  const live = useCoach((s) => s.live)
  const status = useCoach((s) => s.status)
  const sent = useRef(new Set<number>())

  useEffect(
    () =>
      provideBoard({
        get_state: () => getState(board.current!),
        goto_ply: async (a) => {
          const b = board.current!
          const ply = Math.max(0, Math.min(b.parsed.moves.length, Number(a.ply) || 0))
          b.goto(ply)
          await nextFrame()
          return { ply, fen: b.parsed.fens[ply], lastMove: ply > 0 ? moveLabel(ply, b.parsed.moves[ply - 1].san) : null }
        },
        draw: async (a) => {
          await nextFrame()
          const b = board.current!
          const args = a as DrawArgs
          const shapes = toShapes(args)
          setDrawn((d) => ({ fen: b.fen, shapes: args.clear === false && d?.fen === b.fen ? [...d.shapes, ...shapes] : shapes }))
          return `Drew ${shapes.length} shape${shapes.length === 1 ? '' : 's'}.`
        },
        play_line: async (a) => {
          const b = board.current!
          const base = a.from_ply === undefined ? (b.variation ? null : b.ply) : Math.max(0, Math.min(b.parsed.moves.length, Number(a.from_ply)))
          const basePly = base ?? b.variation!.basePly
          const fen = base === null ? b.fen : b.parsed.fens[basePly]
          const line = parseLine(fen, (a.moves as string[]) ?? [])
          if (line.uci.length === 0) throw new Error(line.error ?? 'No moves given')
          if (base === null) {
            // Continue the side line the student is looking at.
            const c = new Chess(b.parsed.fens[basePly])
            const prefix = b.variation!.sans.slice(0, b.variation!.idx).map((s) => {
              const mv = c.move(s)
              return mv.from + mv.to + (mv.promotion ?? '')
            })
            b.showLine(basePly, [...prefix, ...line.uci])
          } else b.showLine(basePly, line.uci)
          await nextFrame()
          return line.error ? `Showed ${line.san.join(' ')}. Stopped: ${line.error}.` : `Showing ${line.san.join(' ')} on the board.`
        },
        analyse: async (a) => {
          const b = board.current!
          const fen = typeof a.fen === 'string' && a.fen ? a.fen : b.fen
          new Chess(fen) // throws on a bad FEN
          const depth = Math.min(22, Number(a.depth) || 16)
          const multiPv = Math.min(4, Number(a.lines) || 3)
          const lines = await getEngine('review').search({ fen, depth, multiPv })
          const sign = fen.split(' ')[1] === 'w' ? 1 : -1
          return {
            fen,
            depth,
            lines: lines.map((l) => ({
              eval: formatEval({ cp: l.score.cp === undefined ? undefined : sign * l.score.cp, mate: l.score.mate === undefined ? undefined : sign * l.score.mate }),
              line: pvToSan(fen, l.pv, 10).join(' '),
            })),
          }
        },
        human_moves: async (a) => {
          const b = board.current!
          const fen = typeof a.fen === 'string' && a.fen ? a.fen : b.fen
          const turn = fen.split(' ')[1] === 'w' ? 'white' : 'black'
          const s = useSettings.getState()
          const rating = Number(a.rating) || b.game[turn].rating || s.maiaRating
          await loadMaia(s.maiaModel)
          const [pred] = await predictMaia(s.maiaModel, [{ fen, eloSelf: rating, eloOppo: rating }])
          return {
            rating,
            moves: pred.moves.slice(0, 6).map((m) => `${m.san} ${Math.round(m.p * 100)}%`),
            expectedScoreForSideToMove: `${Math.round((pred.wdl.win + pred.wdl.draw / 2) * 100)}%`,
          }
        },
        say: (a) => {
          coachSays(thread, String(a.text ?? ''))
          return 'Shown.'
        },
      }),
    [board, thread],
  )

  // Live coaching: comment on important moves the student stops on.
  const { ply, onVariation, reviewed } = at
  useEffect(() => {
    if (!live || status !== 'ready' || onVariation || ply === 0 || !reviewed || sent.current.has(ply)) return
    const t = setTimeout(() => {
      const cur = board.current
      const r = cur?.reviews?.[ply - 1]
      if (!cur || cur.ply !== ply || cur.variation || !r || !LIVE_CLASSES.has(r.cls)) return
      sent.current.add(ply)
      const who = cur.game.userColor ? (r.color === cur.game.userColor[0] ? 'Your move' : 'Opponent’s move') : sideName(r.color)
      ask(thread, `[Live] Comment on ${moveLabel(ply, r.san)} (${CLASS_META[r.cls].label}).`, {
        context: boardContext(cur),
        live: true,
        effort: 'low',
        display: `${who} ${moveLabel(ply, r.san)} · ${CLASS_META[r.cls].label}`,
      })
    }, 700)
    return () => clearTimeout(t)
  }, [ply, live, status, onVariation, reviewed, board, thread])

  return drawn && drawn.fen === at.fen ? drawn.shapes : []
}
