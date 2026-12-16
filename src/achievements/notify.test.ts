import { describe, expect, it } from 'vitest'
import { decideNotice, shouldPlaySound, SOUND_GAP_MS } from './notify'

describe('decideNotice', () => {
  it('records but does not announce on the first run', () => {
    expect(decideNotice(['a', 'b'], null, false, 'on')).toEqual({ fresh: [], seen: ['a', 'b'], defer: false })
  })
  it('announces every new badge together', () => {
    expect(decideNotice(['a', 'b', 'c'], ['a'], false, 'on')).toEqual({ fresh: ['b', 'c'], seen: ['a', 'b', 'c'], defer: false })
  })
  it('waits while busy, without marking anything seen', () => {
    expect(decideNotice(['a', 'b'], ['a'], true, 'on')).toEqual({ fresh: [], seen: null, defer: true })
  })
  it('does nothing when there is nothing new', () => {
    expect(decideNotice(['a'], ['a'], true, 'on')).toEqual({ fresh: [], seen: null, defer: false })
  })
  it('marks badges seen silently when pop-ups are off', () => {
    expect(decideNotice(['a', 'b'], ['a'], true, 'off')).toEqual({ fresh: [], seen: ['a', 'b'], defer: false })
  })
})

describe('shouldPlaySound', () => {
  it('plays at most once per gap, and never when silent', () => {
    expect(shouldPlaySound('on', SOUND_GAP_MS, 0)).toBe(true)
    expect(shouldPlaySound('on', SOUND_GAP_MS - 1, 0)).toBe(false)
    expect(shouldPlaySound('silent', SOUND_GAP_MS * 2, 0)).toBe(false)
  })
})
