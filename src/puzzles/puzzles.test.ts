import { describe, expect, it } from 'vitest'
import { isCorrect } from './generate'
import { openingKey } from './lichessPuzzles'

describe('puzzles', () => {
  it('builds lichess opening keys', () => {
    expect(openingKey("Queen's Pawn Game")).toBe('Queens_Pawn_Game')
    expect(openingKey('Sicilian Defense')).toBe('Sicilian_Defense')
    expect(openingKey('Réti Opening')).toBe('Reti_Opening')
  })

  it('accepts the solution, listed alternatives and any mate', () => {
    // Back-rank mate: Rd8# (and Re8 is not the solution)
    const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1'
    expect(isCorrect(fen, 'd1d8', 'd1d8')).toBe(true)
    expect(isCorrect(fen, 'd1e1', 'd1d8')).toBe(false)
    expect(isCorrect(fen, 'd1e1', 'd1d8', ['d1e1'])).toBe(true)
    // A different mating move is accepted even if it isn't the stored answer.
    expect(isCorrect(fen, 'd1d8', 'g1f1')).toBe(true)
  })
})
