import { Chess } from 'chess.js'

/**
 * Input/output encoding for Maia-3 (CSSLab's human-move model), matching the
 * ONNX exports at huggingface.co/bqrio/maia3-onnx:
 *
 *   tokens   f32 [b, 64, 12]  one-hot pieces; square = rank*8 + file (a1 = 0);
 *                             channels P N B R Q K p n b r q k
 *   elo_self f32 [b]          rating of the side to move (raw Elo)
 *   elo_oppo f32 [b]          rating of the opponent
 *   → logits_move  [b, 4352]  move vocabulary (below)
 *   → logits_value [b, 3]     loss / draw / win for the side to move
 *
 * The board is always seen from the side to move: when Black is to move it is
 * mirrored (ranks flipped, colours swapped), and moves are mirrored back.
 */

export const MOVE_VOCAB = 4352
const PIECES = 'PNBRQKpnbrqk'
const FILES = 'abcdefgh'
const PROMOS = 'qrbn'

const square = (s: string) => (Number(s[1]) - 1) * 8 + FILES.indexOf(s[0])

/** Flip a UCI move vertically (rank r → 9 − r); promotion letter unchanged. */
export function mirrorUci(uci: string): string {
  const flip = (s: string) => s[0] + String(9 - Number(s[1]))
  return flip(uci.slice(0, 2)) + flip(uci.slice(2, 4)) + uci.slice(4)
}

/**
 * Index of a (white-to-move frame) UCI move in Maia-3's vocabulary:
 * from*64 + to for normal moves; promotions are 4096 + 4*(fromFile*8 + toFile) + {q,r,b,n}.
 * Checked against all 4352 entries of the upstream all_moves_maia3.json.
 */
export function moveIndex(uci: string): number {
  if (uci.length === 5) return 4096 + 4 * (FILES.indexOf(uci[0]) * 8 + FILES.indexOf(uci[2])) + PROMOS.indexOf(uci[4])
  return square(uci.slice(0, 2)) * 64 + square(uci.slice(2, 4))
}

/** One-hot board tokens (768 floats) from the side to move's point of view. */
export function fenToTokens(fen: string, out = new Float32Array(64 * 12), offset = 0): Float32Array {
  const [board, turn] = fen.split(' ')
  const black = turn === 'b'
  const ranks = board.split('/') // rank 8 first
  for (let r = 0; r < 8; r++) {
    let file = 0
    for (const ch of ranks[r]) {
      if (ch >= '1' && ch <= '8') {
        file += Number(ch)
        continue
      }
      const rank = 7 - r // 0 = rank 1
      const row = black ? 7 - rank : rank
      const piece = black ? (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase()) : ch
      out[offset + (row * 8 + file) * 12 + PIECES.indexOf(piece)] = 1
      file++
    }
  }
  return out
}

export interface HumanMove {
  uci: string
  san: string
  /** Probability that a player of this rating plays the move (0–1). */
  p: number
}

export interface MaiaPrediction {
  moves: HumanMove[]
  /** Win / draw / loss for the side to move, as Maia expects at this rating (sums to 1). */
  wdl: { win: number; draw: number; loss: number }
}

function softmax(xs: number[]): number[] {
  const max = Math.max(...xs)
  const exps = xs.map((x) => Math.exp(x - max))
  const sum = exps.reduce((s, x) => s + x, 0)
  return exps.map((x) => x / sum)
}

/** Turn one row of model outputs into legal-move probabilities and WDL. */
export function decodePrediction(fen: string, logitsMove: Float32Array | number[], logitsValue: Float32Array | number[]): MaiaPrediction {
  const chess = new Chess(fen)
  const black = chess.turn() === 'b'
  const legal = chess.moves({ verbose: true })
  const logits = legal.map((m) => {
    const uci = m.from + m.to + (m.promotion ?? '')
    return logitsMove[moveIndex(black ? mirrorUci(uci) : uci)]
  })
  const probs = softmax(logits)
  const moves = legal
    .map((m, i) => ({ uci: m.from + m.to + (m.promotion ?? ''), san: m.san, p: probs[i] }))
    .sort((a, b) => b.p - a.p)
  const [loss, draw, win] = softmax([logitsValue[0], logitsValue[1], logitsValue[2]])
  return { moves, wdl: { win, draw, loss } }
}
