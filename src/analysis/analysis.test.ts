import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { OPERA, QF5_GAME } from './fixtures'
import { gameAccuracy, moveAccuracy, phaseAccuracy, phaseGrade } from './accuracy'
import { phaseOf, START_FEN } from '../lib/chess'
import { classifyMove, lossBand } from './classify'
import { sacrificeValue } from './sacrifice'
import { winPercent } from './winChance'

describe('winPercent', () => {
  it('is 50 at equality and symmetric', () => {
    expect(winPercent({ cp: 0 })).toBeCloseTo(50)
    expect(winPercent({ cp: 300 }) + winPercent({ cp: -300 })).toBeCloseTo(100)
  })
  it('matches the lichess curve', () => {
    // +1.00 ≈ 59.1% in lichess's model
    expect(winPercent({ cp: 100 })).toBeCloseTo(59.1, 0)
  })
  it('maps mates to the extremes', () => {
    expect(winPercent({ mate: 3 })).toBe(100)
    expect(winPercent({ mate: -1 })).toBe(0)
  })
})

describe('accuracy', () => {
  it('gives 100 for a move that keeps the evaluation', () => {
    expect(moveAccuracy(60, 60)).toBe(100)
    expect(moveAccuracy(60, 65)).toBe(100)
  })
  it('drops sharply for big losses', () => {
    expect(moveAccuracy(80, 75)).toBeGreaterThan(80)
    expect(moveAccuracy(80, 30)).toBeLessThan(15)
  })
  it('computes a per-side game accuracy', () => {
    const steady = Array.from({ length: 41 }, () => 50)
    const acc = gameAccuracy(steady)
    expect(acc.white).toBeCloseTo(100, 0)
    expect(acc.black).toBeCloseTo(100, 0)
    // White blunders on move 11 (index 20 → 21).
    const swing = steady.map((w, i) => (i > 20 ? 10 : w))
    const acc2 = gameAccuracy(swing)
    expect(acc2.white!).toBeLessThan(acc2.black!)
  })
})

describe('classification', () => {
  const base = {
    epBefore: 0.5,
    epAfter: 0.5,
    playedIsBest: false,
    legalMoves: 30,
    isBook: false,
    sacrifice: 0,
    matingAfter: false,
    isRecapture: false,
  }
  it('uses loss bands', () => {
    expect(lossBand(0.01)).toBe('excellent')
    expect(lossBand(0.04)).toBe('good')
    expect(lossBand(0.08)).toBe('inaccuracy')
    expect(lossBand(0.15)).toBe('mistake')
    expect(lossBand(0.4)).toBe('blunder')
  })
  it('labels book, forced and best', () => {
    expect(classifyMove({ ...base, isBook: true })).toBe('book')
    expect(classifyMove({ ...base, legalMoves: 1 })).toBe('forced')
    expect(classifyMove({ ...base, playedIsBest: true })).toBe('best')
  })
  it('labels an only move as great', () => {
    expect(classifyMove({ ...base, playedIsBest: true, epBefore: 0.55, epAfter: 0.55, epSecond: 0.25 })).toBe('great')
    // ...but not a routine recapture
    expect(classifyMove({ ...base, playedIsBest: true, epBefore: 0.55, epAfter: 0.55, epSecond: 0.25, isRecapture: true })).toBe('best')
  })
  it('labels a sound sacrifice as brilliant', () => {
    expect(classifyMove({ ...base, playedIsBest: true, epBefore: 0.6, epAfter: 0.62, sacrifice: 3 })).toBe('brilliant')
    // A sacrifice that leaves you worse is not brilliant.
    expect(classifyMove({ ...base, epBefore: 0.6, epAfter: 0.3, sacrifice: 3 })).toBe('blunder')
  })
  it('labels a failure to punish as a miss', () => {
    expect(classifyMove({ ...base, epBefore: 0.85, epAfter: 0.6, prevOpponentLoss: 0.3 })).toBe('miss')
    expect(classifyMove({ ...base, epBefore: 0.85, epAfter: 0.6 })).toBe('blunder')
  })
})

describe('sacrifice detection', () => {
  it('sees a queen left en prise', () => {
    // Opera game, 16.Qb8+: the queen can be taken by the knight on d7.
    const chess = new Chess()
    chess.loadPgn(OPERA)
    const qb8 = chess.history({ verbose: true })[30]
    expect(qb8.san).toBe('Qb8+')
    expect(sacrificeValue(qb8.before, qb8.after)).toBeGreaterThanOrEqual(2)
  })
  it('does not count a defended trade', () => {
    // 1.e4 d5 2.exd5: pawn takes pawn, recapturable by queen, not a sacrifice
    const before = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
    const after = 'rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2'
    expect(sacrificeValue(before, after)).toBeLessThan(2)
  })
  it('does not count a promotion the opponent can only trade off', () => {
    // 32.h8=Q Rxh8 33.Rxh8+: the new queen is "lost" for a rook, but it was a pawn a move ago.
    const before = '1kr5/1p4QP/p7/3p4/6P1/Pq6/1P6/K1b4R w - - 0 32'
    const chess = new Chess(before)
    chess.move('h8=Q')
    expect(sacrificeValue(before, chess.fen())).toBeLessThan(2)
  })
  it('counts a capture-promotion as material won', () => {
    const before = '6rk/5P2/8/8/8/8/8/K7 w - - 0 1'
    const chess = new Chess(before)
    chess.move('fxg8=Q+')
    expect(sacrificeValue(before, chess.fen())).toBeLessThan(0)
  })
  it('counts a piece left en prise when another move would have saved it', () => {
    // 12...Qf5 leaves the d8 rook to Bxd8 (the exchange); 12...f6 blocked the bishop.
    const chess = new Chess()
    chess.loadPgn(QF5_GAME)
    const qf5 = chess.history({ verbose: true }).find((m) => m.san === 'Qf5')!
    expect(sacrificeValue(qf5.before, qf5.after)).toBe(2)
  })
  it('does not count material no move could have saved', () => {
    // Nc2+ forks king and rook: whichever way the king goes, the rook is lost.
    const before = '4k3/8/8/8/8/8/2n5/R3K3 w - - 0 1'
    const chess = new Chess(before)
    chess.move('Kf2')
    expect(sacrificeValue(before, chess.fen())).toBe(0)
  })
  it('scores a promotion taken for free as giving up only the pawn', () => {
    const before = '3r3k/2P5/8/8/8/8/8/7K w - - 0 1'
    const chess = new Chess(before)
    chess.move('c8=Q')
    expect(sacrificeValue(before, chess.fen())).toBe(1)
  })
})


describe('phases', () => {
  const endgameFen = '8/5k2/8/3R4/8/2B5/5K2/8 w - - 0 50'
  it('splits a game into opening, middlegame and endgame', () => {
    expect(phaseOf(10, START_FEN)).toBe('opening')
    expect(phaseOf(40, START_FEN)).toBe('middlegame')
    expect(phaseOf(80, endgameFen)).toBe('endgame')
  })
  it('averages move accuracy per phase for one side', () => {
    const moves = [
      { ply: 1, color: 'w' as const, fenBefore: START_FEN, accuracy: 100 },
      { ply: 2, color: 'b' as const, fenBefore: START_FEN, accuracy: 10 },
      { ply: 3, color: 'w' as const, fenBefore: START_FEN, accuracy: 80 },
      { ply: 81, color: 'w' as const, fenBefore: endgameFen, accuracy: 50 },
    ]
    expect(phaseAccuracy(moves, 'w')).toEqual({ opening: 90, middlegame: null, endgame: 50 })
    expect(phaseAccuracy(moves, 'b')).toEqual({ opening: 10, middlegame: null, endgame: null })
  })
  it('grades phases with move classes', () => {
    expect(phaseGrade(95)).toBe('best')
    expect(phaseGrade(72)).toBe('good')
    expect(phaseGrade(30)).toBe('mistake')
  })
})
