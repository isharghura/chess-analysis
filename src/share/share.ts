import { Chess } from 'chess.js'
import { terminalEval } from '../analysis/reviewGame'
import type { PositionEval } from '../engine/types'

/**
 * Shareable review links. There is no server, so the game (and optionally its
 * evaluations) is compressed into the URL fragment: `/s#<data>`. Browsers never
 * send the fragment to the host, so a shared game is only seen by people who
 * have the link.
 */

export interface SharePayload {
  pgn: string
  /** Per-position evals (White POV). Omit for a PGN-only link; the recipient then analyses locally. */
  positions?: PositionEval[]
  orientation?: 'white' | 'black'
  ply?: number
  depth?: number
}

const KEEP_HEADERS = [
  'Event',
  'Site',
  'Date',
  'White',
  'Black',
  'Result',
  'WhiteElo',
  'BlackElo',
  'TimeControl',
  'Termination',
  'SetUp',
  'FEN',
]
/** The coach looks 4 plies deep; longer lines only make links longer. */
const PV_PLIES = 4

// Moves are stored as their index among the position's legal moves (sorted UCI),
// one or two JSON-safe characters each instead of 4-5 for UCI.
const ALPHABET = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i))
  .filter((ch) => !'"\\~`'.includes(ch))
  .join('')
const ESC = ['', '~', '`']

function sortedLegal(chess: Chess): string[] {
  return chess
    .moves({ verbose: true })
    .map((m) => m.from + m.to + (m.promotion ?? ''))
    .sort()
}

/** Encode a UCI line from `fen`, stopping at the first move that isn't legal. */
export function packLine(fen: string, line: string[]): string {
  const chess = new Chess(fen)
  let out = ''
  for (const uci of line) {
    const idx = sortedLegal(chess).indexOf(uci)
    if (idx < 0) break
    const n = ALPHABET.length
    out += ESC[Math.floor(idx / n)] + ALPHABET[idx % n]
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
  }
  return out
}

export function unpackLine(fen: string, packed: string): string[] {
  const chess = new Chess(fen)
  const out: string[] = []
  for (let i = 0; i < packed.length; i++) {
    let base = 0
    const esc = ESC.indexOf(packed[i])
    if (esc > 0) {
      base = esc * ALPHABET.length
      i++
    }
    const uci = sortedLegal(chess)[base + ALPHABET.indexOf(packed[i])]
    if (!uci) break
    out.push(uci)
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
  }
  return out
}

/** The game's PGN with only the essential headers and no comments or clocks. */
export function compactPgn(pgn: string): string {
  const src = new Chess()
  src.loadPgn(pgn, { strict: false })
  const headers = src.getHeaders()
  const out = headers.FEN ? new Chess(headers.FEN) : new Chess()
  for (const k of KEEP_HEADERS) if (headers[k] && headers[k] !== '?') out.setHeader(k, headers[k])
  for (const m of src.history()) out.move(m)
  return out.pgn()
}

type Score = number | string // cp, or "#n" for mate
/** [best score, best line, second score?, second move?]; null for terminal positions. */
type Packed = null | [Score, string, Score?, string?]

const packScore = (l: { cp?: number; mate?: number }): Score => (l.mate !== undefined ? `#${l.mate}` : (l.cp ?? 0))
const unpackScore = (s: Score): { cp?: number; mate?: number } =>
  typeof s === 'string' ? { mate: Number(s.slice(1)) } : { cp: s }

function packEval(pe: PositionEval, fen: string): Packed {
  if (pe.source === 'terminal' || pe.lines.length === 0) return null
  const [a, b] = pe.lines
  const packed: Packed = [packScore(a), packLine(fen, a.pv.length ? a.pv.slice(0, PV_PLIES) : [a.move])]
  if (b) packed.push(packScore(b), packLine(fen, [b.move]))
  return packed
}

function unpackEval(p: Packed, fen: string): PositionEval {
  if (!p) return terminalEval(fen) ?? { depth: 0, source: 'engine', lines: [] }
  const [s0, line, s1, m1] = p
  const pv = unpackLine(fen, line)
  const lines: PositionEval['lines'] = [{ move: pv[0] ?? '', pv, ...unpackScore(s0) }]
  const second = m1 ? unpackLine(fen, m1)[0] : undefined
  if (s1 !== undefined && second) lines.push({ move: second, pv: [second], ...unpackScore(s1) })
  return { depth: 0, source: 'engine', lines }
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const res = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream))
  return new Uint8Array(await res.arrayBuffer())
}

function gameFens(pgn: string): string[] {
  const chess = new Chess()
  chess.loadPgn(pgn, { strict: false })
  const moves = chess.history({ verbose: true })
  return [moves[0]?.before ?? chess.fen(), ...moves.map((m) => m.after)]
}

/** Encode a game (and its review evals) into a URL-fragment-safe string. */
export async function encodeShare(p: SharePayload): Promise<string> {
  const pgn = compactPgn(p.pgn)
  const data: Record<string, unknown> = { v: 1, p: pgn }
  if (p.positions?.length) {
    const fens = gameFens(pgn)
    if (fens.length === p.positions.length) data.e = p.positions.map((pe, i) => packEval(pe, fens[i]))
  }
  if (p.depth) data.d = p.depth
  if (p.orientation === 'black') data.o = 'b'
  if (p.ply) data.y = p.ply
  const json = new TextEncoder().encode(JSON.stringify(data))
  return toBase64Url(await pipe(json, new CompressionStream('deflate-raw')))
}

/** Decode a share fragment. Throws on anything malformed. */
export async function decodeShare(fragment: string): Promise<SharePayload & { positions?: PositionEval[] }> {
  const raw = fragment.replace(/^#/, '').trim()
  if (!raw) throw new Error('This link has no game in it')
  let data: { v: number; p: string; e?: Packed[]; d?: number; o?: string; y?: number }
  try {
    data = JSON.parse(new TextDecoder().decode(await pipe(fromBase64Url(raw), new DecompressionStream('deflate-raw'))))
  } catch {
    throw new Error('This share link is damaged or incomplete')
  }
  if (data.v !== 1 || typeof data.p !== 'string') throw new Error('Unsupported share link version')

  let positions: PositionEval[] | undefined
  if (Array.isArray(data.e)) {
    const fens = gameFens(data.p)
    if (data.e.length === fens.length) positions = data.e.map((p, i) => unpackEval(p, fens[i]))
  }
  return {
    pgn: data.p,
    positions,
    depth: data.d,
    orientation: data.o === 'b' ? 'black' : 'white',
    ply: data.y,
  }
}

export const shareUrl = (origin: string, fragment: string) => `${origin}/s#${fragment}`
