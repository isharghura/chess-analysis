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

/**
 * Does the move at `uci` (played from `fenBefore`) offer material? We compare
 * what the mover leaves hanging before and after, net of anything it captured.
 */
export function sacrificeValue(fenBefore: string, fenAfter: string, captured?: string): number {
  const before = new Chess(fenBefore)
  const after = new Chess(fenAfter)
  const side = before.turn()
  const hangingBefore = hangingValue(before, side).value
  const hangingAfter = hangingValue(after, side).value
  const gained = captured ? PIECE_VALUE[captured as keyof typeof PIECE_VALUE] : 0
  return hangingAfter - hangingBefore - gained
}
