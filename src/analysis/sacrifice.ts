import { Chess, type Color, type Square } from 'chess.js'
import { fenKey, PIECE_VALUE } from '../lib/chess'

/** The position with `by` to move, so its legal captures can be listed. */
function withTurn(chess: Chess, by: Color): Chess {
  if (chess.turn() === by) return chess
  const parts = chess.fen().split(' ')
  parts[1] = by
  parts[3] = '-'
  return new Chess(parts.join(' '), { skipValidation: true })
}

/**
 * Value of the cheapest piece `by` can legally capture with, per square. Legal
 * moves leave out a pinned attacker and a king taking a defended piece, which a
 * plain attack map would count and then call the piece hanging.
 */
function cheapestCaptures(chess: Chess, by: Color): Map<Square, number> {
  const out = new Map<Square, number>()
  for (const m of withTurn(chess, by).moves({ verbose: true })) {
    if (!m.captured || m.isEnPassant()) continue
    const value = PIECE_VALUE[m.piece] || 100
    if (value < (out.get(m.to) ?? Infinity)) out.set(m.to, value)
  }
  return out
}

/**
 * Material `side` stands to lose to an immediate capture: for each piece the
 * enemy can legally take, its value if undefended, or value minus the cheapest
 * capturer if the capturer is cheaper. Returns the worst single loss (one
 * capture per move).
 */
export function hangingValue(chess: Chess, side: Color): { value: number; square: Square | null } {
  const enemy: Color = side === 'w' ? 'b' : 'w'
  const captures = cheapestCaptures(chess, enemy)
  let best = { value: 0, square: null as Square | null }
  for (const [square, attacker] of captures) {
    const p = chess.get(square)
    if (!p || p.color !== side || p.type === 'k') continue
    const value = PIECE_VALUE[p.type]
    const defended = chess.attackers(square, side).length > 0
    const loss = defended ? Math.max(0, value - attacker) : value
    if (loss > best.value) best = { value: loss, square }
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
 * Material a move leaves for the taking, net of what it won itself: anything it
 * captured, and the gain from promoting (h8=Q is +8 even if the new queen can be
 * traded for a rook).
 */
function netOffered(before: Chess, after: Chess, side: Color): number {
  const enemy: Color = side === 'w' ? 'b' : 'w'
  const captured = material(before, enemy) - material(after, enemy)
  const promoted = material(after, side) - material(before, side)
  return hangingValue(after, side).value - captured - promoted
}

/**
 * How much material does the move offer? Mostly what it newly leaves for the
 * taking, net of what it won. A piece that was already en prise counts too when
 * the move takes away one of its guards and another move would have saved it
 * (12...Qd7-f5 leaving the d8 rook to Bxd8, where 12...f6 blocked the bishop),
 * but not a threat that was simply standing before and after a move elsewhere,
 * nor material lost whatever the mover did (a fork).
 */
export function sacrificeValue(fenBefore: string, fenAfter: string): number {
  const before = new Chess(fenBefore)
  const after = new Chess(fenAfter)
  const side = before.turn()
  const offered = netOffered(before, after, side)
  // Nothing offered: no need to look further.
  if (offered <= 0) return offered
  const fresh = offered - hangingValue(before, side).value

  const hanging = hangingValue(after, side).square
  const key = fenKey(fenAfter)
  const legal = before.moves({ verbose: true })
  const move = legal.find((m) => fenKey(m.after) === key)
  const leftItsPost = !!move && !!hanging && hanging !== move.to && before.attackers(hanging, side).includes(move.from)
  if (!leftItsPost) return fresh
  let least = offered
  for (const m of legal) {
    least = Math.min(least, netOffered(before, new Chess(m.after), side))
    if (least <= 0) break
  }
  return Math.max(fresh, offered - Math.max(0, least))
}

/** The mover's material minus the opponent's. */
function balance(chess: Chess, side: Color): number {
  return material(chess, side) - material(chess, side === 'w' ? 'b' : 'w')
}

/**
 * What a move gives up, judged with the engine's line after it (UCI, the
 * opponent's best reply first) as well as the static check above. Measured
 * against chess.com's brilliant labels (npm run bench:classify):
 * - When the reply takes the piece that just moved and the mover is still behind
 *   after its own next move, the sacrifice is what the mover is down after the
 *   reply. 11.Qxb8+ Bxb8 12.Bxb8 gives a queen for a rook and then wins a bishop
 *   back: 4, where the static check calls it 1. An exchange won straight back
 *   (the mover is level or ahead again) is no sacrifice.
 * - A static offer doesn't count when the mover is still ahead after the reply,
 *   since nothing was given up: the opponent declined and the capture stands.
 */
export function moveSacrifice(fenBefore: string, fenAfter: string, to: string, line: string[] = []): number {
  const offered = sacrificeValue(fenBefore, fenAfter)
  const side = new Chess(fenBefore).turn()
  const base = balance(new Chess(fenBefore), side)
  const board = new Chess(fenAfter)
  // What the mover is down right after the move (negative when it captured), after the reply, and after its next move.
  const down = [base - balance(board, side)]
  let taken = false
  for (const uci of line.slice(0, 2)) {
    try {
      const m = board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      if (down.length === 1) taken = !!m.captured && m.to === to
    } catch {
      break // a line that doesn't fit the position
    }
    down.push(base - balance(board, side))
  }
  if (down.length === 1) return offered
  const afterReply = Math.max(down[0], down[1])
  const afterRegain = down[2] ?? down[1]
  return Math.max(afterReply >= 0 ? offered : 0, taken && afterRegain >= 1 ? afterReply : 0)
}
