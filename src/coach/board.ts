import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { Chess, type Move } from 'chess.js'
import { parseUci } from '../lib/chess'
import { SHAPE_COLORS, type DrawArgs, type ShapeColor } from './protocol'

// Pure helpers behind the coach's board tools.

const isSquare = (s: unknown): s is Key => typeof s === 'string' && /^[a-h][1-8]$/.test(s)
const brush = (c: unknown) => `coach-${SHAPE_COLORS.includes(c as ShapeColor) ? c : 'purple'}`

export function toShapes(a: DrawArgs): DrawShape[] {
  const shapes: DrawShape[] = []
  for (const ar of a.arrows ?? [])
    if (isSquare(ar.from) && isSquare(ar.to) && ar.from !== ar.to)
      shapes.push({ orig: ar.from, dest: ar.to, brush: brush(ar.color), label: ar.label ? { text: ar.label.slice(0, 3) } : undefined })
  for (const c of a.circles ?? [])
    if (isSquare(c.square)) shapes.push({ orig: c.square, brush: brush(c.color), label: c.label ? { text: c.label.slice(0, 3) } : undefined })
  return shapes
}

/** Parse SAN or UCI moves from `fen`; stops at the first illegal one. */
export function parseLine(fen: string, moves: string[]): { uci: string[]; san: string[]; error?: string } {
  const c = new Chess(fen)
  const uci: string[] = []
  const san: string[] = []
  for (const raw of moves) {
    const m = raw.trim().replace(/^\d+\.+\s*/, '')
    let mv: Move | null = null
    try {
      mv = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m) ? c.move(parseUci(m)) : c.move(m)
    } catch {
      mv = null
    }
    if (!mv) return { uci, san, error: `"${raw}" is not legal after ${san.length ? san.join(' ') : 'the starting position of the line'}` }
    uci.push(mv.from + mv.to + (mv.promotion ?? ''))
    san.push(mv.san)
  }
  return { uci, san }
}
