import { Chess, type Color, type Square } from 'chess.js'
import { PIECE_VALUE } from '../lib/chess'

/** Lowest-valued attacker of `square` by `by`, or null. */
function cheapestAttacker(chess: Chess, square: Square, by: Color): number | null {
  const attackers = chess.attackers(square, by)
  if (attackers.length === 0) return null
  return Math.min(...attackers.map((sq) => PIECE_VALUE[chess.get(sq)!.type] || 100))
}

/**
 * Material `side` stands to lose to an immediate capture: for each attacked
 * piece, its value if undefended, or value minus the cheapest attacker if the
 * attacker is cheaper. Returns the worst single loss (one capture per move).
 */
export function hangingValue(chess: Chess, side: Color): { value: number; square: Square | null } {
  const enemy: Color = side === 'w' ? 'b' : 'w'
  let best = { value: 0, square: null as Square | null }
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color !== side || p.type === 'k') continue
      const attacker = cheapestAttacker(chess, p.square, enemy)
      if (attacker === null) continue
      const value = PIECE_VALUE[p.type]
      const defended = chess.attackers(p.square, side).length > 0
      const loss = defended ? Math.max(0, value - attacker) : value
      if (loss > best.value) best = { value: loss, square: p.square }
    }
  }
  return best
}

/** Total material `side` has on the board (king excluded). */
function material(chess: Chess, side: Color): number {
  let total = 0
  for (const row of chess.board()) for (const p of row) if (p && p.color === side) total += PIECE_VALUE[p.type]
  return total
}

/**
 * How much material does the move offer? We compare what the mover leaves
 * hanging before and after, net of what the move itself won: anything it
 * captured, and the gain from promoting (h8=Q is +8 even if the new queen
 * can be traded for a rook).
 */
export function sacrificeValue(fenBefore: string, fenAfter: string): number {
  const before = new Chess(fenBefore)
  const after = new Chess(fenAfter)
  const side = before.turn()
  const enemy: Color = side === 'w' ? 'b' : 'w'
  const hangingBefore = hangingValue(before, side).value
  const hangingAfter = hangingValue(after, side).value
  const captured = material(before, enemy) - material(after, enemy)
  const promoted = material(after, side) - material(before, side)
  return hangingAfter - hangingBefore - captured - promoted
}
