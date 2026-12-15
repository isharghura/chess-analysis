import { describe, expect, it } from 'vitest'
import { decodePrediction, fenToTokens, mirrorUci, moveIndex, MOVE_VOCAB } from './encode'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const at = (t: Float32Array, sq: string) => {
  const idx = (Number(sq[1]) - 1) * 8 + 'abcdefgh'.indexOf(sq[0])
  return 'PNBRQKpnbrqk'[[...t.subarray(idx * 12, idx * 12 + 12)].indexOf(1)] ?? '.'
}

describe('maia encoding', () => {
  it('one-hot encodes the start position from White’s side', () => {
    const t = fenToTokens(START)
    expect(t.reduce((s, x) => s + x, 0)).toBe(32)
    expect([at(t, 'a1'), at(t, 'e1'), at(t, 'd1'), at(t, 'e2'), at(t, 'e4'), at(t, 'e8'), at(t, 'h7')]).toEqual(['R', 'K', 'Q', 'P', '.', 'k', 'p'])
  })

  it('mirrors the board when Black is to move', () => {
    // After 1.e4: from Black's side, Black's pieces become "own" (uppercase) on ranks 1–2,
    // and White's e4 pawn appears as an enemy pawn on e5.
    const t = fenToTokens('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')
    expect([at(t, 'e1'), at(t, 'd1'), at(t, 'e2'), at(t, 'e5'), at(t, 'e7'), at(t, 'e8')]).toEqual(['K', 'Q', 'P', 'p', '.', 'k'])
  })

  it('indexes moves like the upstream vocabulary', () => {
    expect(moveIndex('a1b1')).toBe(1)
    expect(moveIndex('a1a2')).toBe(8)
    expect(moveIndex('b1a1')).toBe(64)
    expect(moveIndex('h7g8n')).toBe(4347)
    expect(moveIndex('h7h8q')).toBe(4348)
    expect(moveIndex('h7h8n')).toBe(4351)
    expect(moveIndex('a7a8q')).toBe(4096)
  })

  it('mirrors Black moves, including promotions', () => {
    expect(mirrorUci('e7e5')).toBe('e2e4')
    expect(mirrorUci('b2a1q')).toBe('b7a8q')
    expect(moveIndex(mirrorUci('b2a1q'))).toBe(4096 + 4 * (1 * 8 + 0))
  })

  it('turns logits into legal-move probabilities and WDL', () => {
    const logits = new Float32Array(MOVE_VOCAB).fill(-10)
    logits[moveIndex('e2e4')] = 5
    logits[moveIndex('d2d4')] = 5
    logits[moveIndex('e1e2')] = 50 // illegal from the start position: must be ignored
    const p = decodePrediction(START, logits, [0, 0, Math.log(2)])
    expect(p.moves).toHaveLength(20)
    expect(p.moves[0].p + p.moves[1].p).toBeGreaterThan(0.99)
    expect(['e4', 'd4']).toContain(p.moves[0].san)
    expect(p.moves.reduce((s, m) => s + m.p, 0)).toBeCloseTo(1)
    expect(p.wdl.win).toBeCloseTo(0.5)
    expect(p.wdl.loss).toBeCloseTo(0.25)
  })

  it('maps Black’s moves back from the mirrored frame', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'
    const logits = new Float32Array(MOVE_VOCAB).fill(-10)
    logits[moveIndex('c2c4')] = 8 // mirrored c7c5
    const p = decodePrediction(fen, logits, [0, 0, 0])
    expect(p.moves[0].san).toBe('c5')
    expect(p.moves[0].uci).toBe('c7c5')
  })
})
