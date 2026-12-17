import { describe, expect, it } from 'vitest'
import { type LabelledGame, pct, scoreGames } from './benchmark'
import type { MoveClass, MoveReview } from './types'

const moves = (...cls: MoveClass[]) => cls.map((c, i) => ({ ply: i + 1, cls: c }) as MoveReview)
const game = (labels: LabelledGame['labels'], complete: boolean): LabelledGame => ({
  name: 'g',
  pgn: '',
  labels,
  complete,
})

describe('scoreGames', () => {
  it('counts agreement and confusion on labelled plies', () => {
    const s = scoreGames([
      { game: game({ 2: 'brilliant' }, false), moves: moves('book', 'brilliant', 'best') },
      { game: game({ 1: 'brilliant' }, false), moves: moves('great', 'brilliant') },
    ])
    expect(s.labelled).toBe(2)
    expect(s.agree).toBe(1)
    expect(s.perLabel.brilliant).toEqual({ theirs: 2, agree: 1, ours: 1, oursAgree: 1, oursUnchecked: 1 })
    expect(s.confusion.brilliant).toEqual({ brilliant: 1, great: 1 })
  })

  it('counts our labels against us only in complete games', () => {
    const s = scoreGames([{ game: game({ 1: 'best', 2: 'best' }, true), moves: moves('best', 'great') }])
    expect(s.perLabel.great).toEqual({ theirs: 0, agree: 0, ours: 1, oursAgree: 0, oursUnchecked: 0 })
    expect(s.perLabel.best).toEqual({ theirs: 2, agree: 1, ours: 1, oursAgree: 1, oursUnchecked: 0 })
  })

  it('counts our labels against us on unmarked plies when the game covers that label', () => {
    const g: LabelledGame = { ...game({ 2: 'great' }, false), covers: ['great', 'blunder'] }
    const s = scoreGames([{ game: g, moves: moves('great', 'great', 'best', 'blunder') }])
    expect(s.perLabel.great).toEqual({ theirs: 1, agree: 1, ours: 2, oursAgree: 1, oursUnchecked: 0 })
    expect(s.perLabel.blunder).toEqual({ theirs: 0, agree: 0, ours: 1, oursAgree: 0, oursUnchecked: 0 })
    // Best isn't covered, so an unmarked ply we call best stays unchecked.
    expect(s.perLabel.best).toEqual({ theirs: 0, agree: 0, ours: 0, oursAgree: 0, oursUnchecked: 1 })
  })

  it('formats shares', () => {
    expect(pct(1, 3)).toBe('33%')
    expect(pct(0, 0)).toBe('-')
  })
})
