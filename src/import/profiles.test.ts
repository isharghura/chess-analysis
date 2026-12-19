import { describe, expect, it } from 'vitest'
import { flagFile } from './profiles'

describe('flagFile', () => {
  it('maps ISO codes and the home nations', () => {
    expect(flagFile('chesscom', 'US')).toBe('US')
    expect(flagFile('chesscom', 'XE')).toBe('GB-ENG')
    expect(flagFile('lichess', 'GB-SCT')).toBe('GB-SCT')
    expect(flagFile('lichess', 'de')).toBe('DE')
  })
  it('gives no flag for codes without one', () => {
    expect(flagFile('chesscom', 'XX')).toBeUndefined()
    expect(flagFile('lichess', '_rainbow')).toBeUndefined()
    expect(flagFile('lichess', 'ES-EU')).toBeUndefined()
    expect(flagFile('chesscom', undefined)).toBeUndefined()
  })
})
