import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js'

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

/** Position identity without the halfmove/fullmove counters. */
export const fenKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

export const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
export const PIECE_NAME: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}

export function parseUci(uci: string) {
  return {
    from: uci.slice(0, 2) as Square,
    to: uci.slice(2, 4) as Square,
    promotion: (uci[4] as PieceSymbol | undefined) ?? undefined,
  }
}

export const moveToUci = (m: Pick<Move, 'from' | 'to' | 'promotion'>) => m.from + m.to + (m.promotion ?? '')

/** Play a UCI move on a copy of `fen`. Returns null if illegal. */
export function playUci(fen: string, uci: string): { move: Move; chess: Chess } | null {
  const chess = new Chess(fen)
  try {
    const move = chess.move(parseUci(uci))
    return { move, chess }
  } catch {
    return null
  }
}

/** Convert a UCI line to SAN, stopping at the first illegal move. */
export function uciLineToSan(fen: string, line: string[], max = line.length): string[] {
  const chess = new Chess(fen)
  const out: string[] = []
  for (const uci of line.slice(0, max)) {
    try {
      out.push(chess.move(parseUci(uci)).san)
    } catch {
      break
    }
  }
  return out
}

export function materialBalance(chess: Chess): number {
  let total = 0
  for (const row of chess.board())
    for (const sq of row) if (sq) total += (sq.color === 'w' ? 1 : -1) * PIECE_VALUE[sq.type]
  return total
}

export function pieceCount(fen: string): number {
  return fen.split(' ')[0].replace(/[^a-zA-Z]/g, '').length
}

/** Legal destinations in chessground's format. */
export function legalDests(chess: Chess): Map<string, string[]> {
  const dests = new Map<string, string[]>()
  for (const m of chess.moves({ verbose: true })) {
    const list = dests.get(m.from) ?? []
    list.push(m.to)
    dests.set(m.from, list)
  }
  return dests
}

export const colorName = (c: 'w' | 'b') => (c === 'w' ? 'white' : 'black')

export type Phase = 'opening' | 'middlegame' | 'endgame'
export const PHASES: Phase[] = ['opening', 'middlegame', 'endgame']

/** Knights, bishops, rooks and queens on the board (both sides). */
export const officerCount = (fen: string) => fen.split(' ')[0].replace(/[^nbrqNBRQ]/g, '').length

/** Game phase of the move played at `ply` (1-based) from `fen`. */
export function phaseOf(ply: number, fen: string): Phase {
  if (ply <= 24) return 'opening'
  return officerCount(fen) <= 6 ? 'endgame' : 'middlegame'
}
