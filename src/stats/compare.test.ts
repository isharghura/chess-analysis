import { describe, expect, it } from 'vitest'
import type { GameRecord } from '../db/db'
import { convertChesscomGame } from '../import/chesscom'
import { gameKey, isFriendGame, ownerKey } from '../import/owner'
import { compareOpenings, headToHead, mergeRatings, styleProfile } from './compare'
import { openingStats } from './compute'

let n = 0
function game(p: Partial<GameRecord>): GameRecord {
  n++
  return {
    id: `chesscom:${n}`,
    platform: 'chesscom',
    owner: 'chesscom:me',
    white: { name: 'Me', rating: 1500 },
    black: { name: 'opp', rating: 1500 },
    result: '1-0',
    userColor: 'white',
    userResult: 'win',
    timeClass: 'blitz',
    date: Date.UTC(2026, 0, n),
    pgn: '1. e4 e5 1-0',
    plies: 40,
    ...p,
  }
}

describe('compare', () => {
  it('splits openings into shared and only-one-side', () => {
    const mine = openingStats(
      [
        game({ opening: 'Italian Game: Two Knights' }),
        game({ opening: 'Italian Game' }),
        game({ opening: 'London System' }),
        game({ opening: 'Sicilian Defense', userColor: 'black', userResult: 'loss' }),
      ],
      new Map(),
    )
    const theirs = openingStats(
      [
        game({ opening: 'Italian Game', userResult: 'loss' }),
        // Same family but with the other colour: not shared.
        game({ opening: 'London System', userColor: 'black' }),
        game({ opening: 'French Defense', userColor: 'black' }),
      ],
      new Map(),
    )
    const c = compareOpenings(mine, theirs)
    expect(c.shared.map((s) => `${s.color} ${s.name}`)).toEqual(['white Italian Game'])
    expect(c.shared[0].me).toEqual({ games: 2, score: 100 })
    expect(c.shared[0].them).toEqual({ games: 1, score: 0 })
    expect(c.onlyMe.map((r) => r.name)).toEqual(['London System', 'Sicilian Defense'])
    expect(c.onlyThem.map((r) => `${r.color} ${r.name}`)).toEqual(['black London System', 'black French Defense'])
  })

  it('finds head-to-head games case-insensitively on the same platform only', () => {
    const mine = [
      game({ black: { name: 'Hikaru' }, userResult: 'loss', result: '0-1' }),
      game({ white: { name: 'hikaru' }, black: { name: 'Me' }, userColor: 'black', userResult: 'draw', result: '1/2-1/2' }),
      game({ platform: 'lichess', black: { name: 'hikaru' } }),
      game({ black: { name: 'someone' } }),
    ]
    const h = headToHead(mine, { platform: 'chesscom', username: 'hikaru' })
    expect(h.games).toHaveLength(2)
    expect(h.wdl).toEqual({ win: 0, draw: 1, loss: 1 })
  })

  it('summarises style', () => {
    const s = styleProfile(
      [
        game({ termination: 'checkmate', plies: 41 }),
        game({ termination: 'time', userResult: 'loss', result: '0-1', plies: 80 }),
        game({ termination: 'resignation', platformAccuracy: { white: 80 } }),
      ],
      new Map(),
    )
    expect(s.games).toBe(3)
    expect(s.avgMoves).toBeCloseTo((21 + 40 + 20) / 3)
    expect(s.winsBy.checkmate).toBeCloseTo(0.5)
    expect(s.lossesBy.time).toBe(1)
    expect(s.accuracy).toBe(80)
    expect(s.reviewed).toBe(0)
    expect(s.errorsPerGame).toBeUndefined()
  })

  it('merges rating histories in date order', () => {
    const rows = mergeRatings(
      [
        { date: 3, rating: 1510 },
        { date: 1, rating: 1500 },
      ],
      [{ date: 2, rating: 1700 }],
    )
    expect(rows).toEqual([
      { date: 1, me: 1500 },
      { date: 2, them: 1700 },
      { date: 3, me: 1510 },
    ])
  })
})

describe('friend games stay separate', () => {
  it('uses distinct owners and ids for friends', () => {
    expect(ownerKey('chesscom', ' Hikaru ')).toBe('chesscom:hikaru')
    const friend = ownerKey('chesscom', 'Hikaru', true)
    expect(friend).toBe('friend:chesscom:hikaru')
    expect(gameKey('chesscom', '123', 'chesscom:me')).toBe('chesscom:123')
    expect(gameKey('chesscom', '123', friend)).toBe('friend:chesscom:hikaru:123')
    expect(isFriendGame({ owner: friend })).toBe(true)
    expect(isFriendGame({ owner: 'chesscom:me' })).toBe(false)
  })

  it('converts the same chess.com game into two records that do not collide', () => {
    const raw = {
      url: 'https://www.chess.com/game/live/999',
      pgn: '[Event "Live"]\n[White "Me"]\n[Black "Pal"]\n[Result "1-0"]\n\n1. e4 e5 1-0',
      time_control: '180',
      end_time: 1_700_000_000,
      rated: true,
      time_class: 'blitz',
      rules: 'chess',
      white: { username: 'Me', rating: 1500, result: 'win' },
      black: { username: 'Pal', rating: 1600, result: 'resigned' },
    }
    const mine = convertChesscomGame(raw as never, 'me')!
    const theirs = convertChesscomGame(raw as never, 'pal', true)!
    expect(mine.id).not.toBe(theirs.id)
    expect([mine.userColor, mine.userResult]).toEqual(['white', 'win'])
    expect([theirs.userColor, theirs.userResult]).toEqual(['black', 'loss'])
    expect(theirs.owner).toBe('friend:chesscom:pal')
  })
})
