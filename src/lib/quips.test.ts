import { describe, expect, it } from 'vitest'
import { LOADING_QUIPS, MOVE_QUIPS, moveQuip, pickQuip } from './quips'

describe('quips', () => {
  it('picks the same quip for the same seed', () => {
    expect(pickQuip(LOADING_QUIPS, 'abc')).toBe(pickQuip(LOADING_QUIPS, 'abc'))
  })
  it('spreads seeds across the list', () => {
    const seen = new Set(Array.from({ length: 60 }, (_, i) => pickQuip(MOVE_QUIPS.blunder!, `${i}Qxf7`)))
    expect(seen.size).toBe(MOVE_QUIPS.blunder!.length)
  })
  it('has no quip for ordinary moves', () => {
    expect(moveQuip('good', 1)).toBeNull()
    expect(moveQuip('blunder', 1)).toBeTypeOf('string')
  })
})
