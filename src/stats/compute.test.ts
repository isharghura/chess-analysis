import { describe, expect, it } from 'vitest'
import type { GameRecord } from '../db/db'
import { openingFamily, openingStats, overview, repertoireTree, score, timeUsage } from './compute'

let n = 0
function game(p: Partial<GameRecord>): GameRecord {
  n++
  return {
    id: `t:${n}`,
    platform: 'lichess',
    owner: 'lichess:me',
    white: { name: 'me', rating: 1500 },
    black: { name: 'them', rating: 1500 },
    result: '1-0',
    userColor: 'white',
    userResult: 'win',
    timeClass: 'blitz',
    date: Date.UTC(2026, 0, n),
    pgn: '1. e4 e5 2. Nf3 Nc6 1-0',
    plies: 4,
    ...p,
  }
}

describe('stats', () => {
  const games = [
    game({ opening: 'Italian Game: Giuoco Piano', termination: 'checkmate' }),
    game({ opening: 'Italian Game: Two Knights', userResult: 'loss', result: '0-1', termination: 'time' }),
    game({ opening: 'Italian Game', userResult: 'draw', result: '1/2-1/2' }),
    game({
      opening: 'Sicilian Defense: Najdorf',
      userColor: 'black',
      pgn: '1. e4 c5 0-1',
      black: { name: 'me', rating: 1500 },
      white: { name: 'them', rating: 1800 },
      result: '0-1',
    }),
  ]

  it('scores wins, draws and losses', () => {
    expect(score({ win: 1, draw: 1, loss: 2 })).toBe(37.5)
  })

  it('summarises results, terminations, opponent strength and streaks', () => {
    const o = overview(games)
    expect(o.all).toEqual({ win: 2, draw: 1, loss: 1 })
    expect(o.byColor.black).toEqual({ win: 1, draw: 0, loss: 0 })
    expect(o.terminations.losses.get('time')).toBe(1)
    expect(o.byOppDiff.find((b) => b.label === '+50 to +200')!.wdl.win).toBe(0)
    expect(o.byOppDiff.find((b) => b.label === '> +200')!.wdl.win).toBe(1)
    expect(o.streak.current).toBe(1)
  })

  it('groups openings by family and colour', () => {
    expect(openingFamily('Italian Game: Giuoco Piano')).toBe('Italian Game')
    const rows = openingStats(games, new Map())
    const italian = rows.find((r) => r.name === 'Italian Game')!
    expect(italian.color).toBe('white')
    expect(italian.games).toBe(3)
    expect(italian.variations.size).toBe(3)
  })

  it('builds the repertoire tree from the moves played', () => {
    const tree = repertoireTree(games, 'white', 4)
    expect(tree.games).toBe(3)
    expect(tree.children.get('e4')!.children.get('e5')!.games).toBe(3)
  })

  it('measures time spent per move from clocks', () => {
    const g = game({
      timeControl: '180+2',
      pgn: '1. e4 {[%clk 0:03:00]} e5 {[%clk 0:03:00]} 2. Nf3 {[%clk 0:02:55]} Nc6 {[%clk 0:02:58]} 3. Bc4 {[%clk 0:02:45]} 1-0',
    })
    const t = timeUsage([g])
    // White: 180 → 175 (+2 inc) = 7s, 175 → 165 (+2) = 12s
    expect(t.perMove[0].seconds).toBeCloseTo(9.5)
  })
})
