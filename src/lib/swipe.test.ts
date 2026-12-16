import { describe, expect, it } from 'vitest'
import { swipeDirection } from './swipe'

describe('swipeDirection', () => {
  it('reads a quick horizontal flick', () => {
    expect(swipeDirection(-80, 10, 200)).toBe('left')
    expect(swipeDirection(90, -20, 300)).toBe('right')
  })
  it('ignores taps, scrolls and slow drags', () => {
    expect(swipeDirection(20, 0, 100)).toBeNull()
    expect(swipeDirection(-60, 70, 200)).toBeNull()
    expect(swipeDirection(-120, 0, 1200)).toBeNull()
  })
})
