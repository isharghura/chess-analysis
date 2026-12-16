import { describe, expect, it } from 'vitest'
import type { MoveReview } from '../analysis/types'
import type { AnalysisRecord, GameRecord } from '../db/db'
import { computeAchievements } from './achievements'
import { weekStart, weeklyReport } from './report'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
let n = 0
function game(p: Partial<GameRecord> = {}): GameRecord {
  n++
  return {
    id: `g${n}`,
    platform: 'chesscom',
    owner: 'chesscom:me',
    white: { name: 'me', rating: 1500 },
    black: { name: 'them', rating: 1500 },
    result: '1-0',
    userColor: 'white',
    userResult: 'win',
    timeClass: 'blitz',
    date: new Date(2026, 11, 1, 12).getTime() + n * 60_000,
    pgn: '1. e4 e5 *',
    plies: 60,
    ...p,
  }
}
function move(p: Partial<MoveReview>): MoveReview {
  return { ply: 1, san: 'e4', uci: 'e2e4', color: 'w', fenBefore: START, fenAfter: START, cls: 'best', epBefore: 0.5, epAfter: 0.5, accuracy: 100, coach: '', ...p }
}
function analysis(g: GameRecord, moves: MoveReview[], acc = 80): AnalysisRecord {
  return {
    gameId: g.id,
    engine: 'test',
    depth: 12,
    createdAt: 0,
    positions: [],
    moves,
    summary: { accuracy: { white: acc, black: acc }, estimatedRating: { white: null, black: null }, counts: { white: {}, black: {} }, keyMoments: [] },
  }
}
const get = (list: ReturnType<typeof computeAchievements>, id: string) => list.find((a) => a.id === id)!

describe('computeAchievements', () => {
  it('unlocks game-count and streak badges with progress', () => {
    const games = Array.from({ length: 6 }, () => game())
    games.push(game({ userResult: 'loss', result: '0-1' }))
    const list = computeAchievements({ games, analyses: new Map() })
    expect(get(list, 'streak-5')).toMatchObject({ unlocked: true, gameId: games[4].id })
    expect(get(list, 'streak-10')).toMatchObject({ unlocked: false, progress: { value: 6, goal: 10 } })
    expect(get(list, 'games-100').progress).toEqual({ value: 7, goal: 100 })
  })

  it('finds giant slayers, quick mates, knights and night owls', () => {
    const late = new Date(2026, 11, 3, 2, 30).getTime()
    const games = [
      game({ black: { name: 'gm', rating: 1800 } }),
      game({ termination: 'checkmate', plies: 7 }),
      game({ pgn: '1. e4 d5 2. exd5 c6 3. dxc6 Qd6 4. cxb7 Qd5 5. bxa8=N *', userResult: 'draw', result: '1/2-1/2' }),
      game({ date: late }),
    ]
    const list = computeAchievements({ games, analyses: new Map() })
    expect(get(list, 'giant-slayer').gameId).toBe(games[0].id)
    expect(get(list, 'quick-mate').gameId).toBe(games[1].id)
    expect(get(list, 'knight-rider').gameId).toBe(games[2].id)
    expect(get(list, 'night-owl').gameId).toBe(games[3].id)
  })

  it('reads reviews: brilliants, clean sheets, comebacks, en passant', () => {
    const g1 = game()
    const g2 = game()
    const clean = Array.from({ length: 20 }, (_, i) => move({ ply: i * 2 + 1 }))
    const ep = move({ san: 'exd6', uci: 'e5d6', fenBefore: 'rnbqkbnr/ppp2ppp/4p3/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3' })
    const analyses = new Map([
      [g1.id, analysis(g1, [...clean, move({ cls: 'brilliant' })], 92)],
      [g2.id, analysis(g2, [move({ epBefore: 0.1 }), move({ cls: 'blunder', color: 'b' }), ep])],
    ])
    const list = computeAchievements({ games: [g1, g2], analyses })
    expect(get(list, 'first-brilliant').unlocked).toBe(true)
    expect(get(list, 'clean-sheet').gameId).toBe(g1.id)
    expect(get(list, 'surgeon').gameId).toBe(g1.id)
    expect(get(list, 'comeback').gameId).toBe(g2.id)
    expect(get(list, 'holy-hell').gameId).toBe(g2.id)
  })

  it('counts puzzles and bot wins', () => {
    const attempts = Array.from({ length: 12 }, (_, i) => ({ puzzleId: `p${i}`, at: i, success: i !== 1 }))
    const bot = game({ id: 'pgn:bot-1', owner: '', black: { name: 'Maia bot 1900', rating: 1900 } })
    const list = computeAchievements({ games: [], analyses: new Map(), puzzleAttempts: attempts, botGames: [bot] })
    expect(get(list, 'puzzle-streak-10')).toMatchObject({ unlocked: true, progress: { value: 10, goal: 10 } })
    expect(get(list, 'puzzles-25').progress).toEqual({ value: 11, goal: 25 })
    expect(get(list, 'bot-slayer').unlocked).toBe(true)
  })
})

describe('weeklyReport', () => {
  it('starts weeks on Monday', () => {
    const wed = new Date(2026, 11, 16, 15).getTime()
    expect(new Date(weekStart(wed)).getDay()).toBe(1)
    expect(new Date(weekStart(wed)).getDate()).toBe(14)
  })

  it('summarises the week against the one before', () => {
    const now = new Date(2026, 11, 16, 12).getTime()
    const thisWeek = (h: number) => new Date(2026, 11, 14, h).getTime()
    const g1 = game({ date: thisWeek(10), white: { name: 'me', rating: 1520 } })
    const g2 = game({ date: thisWeek(11), white: { name: 'me', rating: 1528 }, userResult: 'loss', result: '0-1' })
    const old = game({ date: new Date(2026, 11, 9).getTime(), white: { name: 'me', rating: 1500 } })
    const analyses = new Map([
      [g1.id, analysis(g1, [move({ ply: 31, cls: 'great', san: 'Nxe5' }), move({ ply: 41, cls: 'blunder', fenBefore: '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1' })], 84)],
      [g2.id, analysis(g2, [move({ ply: 21, cls: 'brilliant', san: 'Qxh7+' })], 76)],
    ])
    const r = weeklyReport({ now, games: [g1, g2, old], analyses })
    expect(r.games).toBe(2)
    expect(r.wdl).toEqual({ win: 1, draw: 0, loss: 1 })
    expect(r.accuracy).toBe(80)
    expect(r.prev.games).toBe(1)
    expect(r.rating).toEqual({ timeClass: 'blitz', from: 1500, to: 1528 })
    expect(r.bestMove).toMatchObject({ san: 'Qxh7+', cls: 'brilliant', gameId: g2.id })
    expect(r.mistakesByPhase).toEqual({ phase: 'endgame', count: 1 })
  })
})
