import { describe, expect, it } from 'vitest'
import { parseClocks, pgnHeaders, sanTokens, timeClassFromControl } from './pgn'

const PGN = `[Event "Live Chess"]
[White "alice"]
[Black "bob"]
[Result "1-0"]
[TimeControl "180+2"]

1. e4 {[%clk 0:03:01.5]} 1... e5 {[%clk 0:03:00]} 2. Nf3 (2. Bc4 Nf6) 2... Nc6 $1 {[%clk 0:02:58]} 3. Bb5 1-0`

describe('pgn helpers', () => {
  it('extracts SAN tokens without comments or variations', () => {
    expect(sanTokens(PGN)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])
  })
  it('reads headers', () => {
    expect(pgnHeaders(PGN)).toMatchObject({ White: 'alice', Black: 'bob', Result: '1-0' })
  })
  it('reads clocks', () => {
    expect(parseClocks(PGN)).toEqual([181.5, 180, 178])
  })
  it('derives time class', () => {
    expect(timeClassFromControl('60+0')).toBe('bullet')
    expect(timeClassFromControl('180+2')).toBe('blitz')
    expect(timeClassFromControl('600+0')).toBe('rapid')
    expect(timeClassFromControl('1800+20')).toBe('classical')
    expect(timeClassFromControl('1/86400')).toBe('daily')
  })
})
