import { Chess, type Move } from 'chess.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getPool } from '../engine/pool'
import type { PositionEval } from '../engine/types'
import { fenKey, parseUci } from '../lib/chess'
import { loadBook } from '../openings/book'
import { useSettings } from '../settings'
import { buildReview, evaluatePosition, type ParsedGame } from './reviewGame'
import type { MoveReview } from './types'

/**
 * Rate a line of moves played from `startFen` the way a game's moves are rated.
 * `evals[0]` is the eval of the start position and `evals[k + 1]` that of the
 * position after move k. Moves are rated in order up to the first position still
 * missing an eval. Needs the opening book loaded.
 */
export function reviewLine(startFen: string, ucis: string[], evals: (PositionEval | undefined)[]): MoveReview[] {
  let known = 0
  while (known < ucis.length && evals[known] && evals[known + 1]) known++
  if (known === 0) return []
  const c = new Chess(startFen)
  const moves: Move[] = ucis.slice(0, known).map((u) => c.move(parseUci(u)))
  const game: ParsedGame = { startFen, moves, fens: [startFen, ...moves.map((m) => m.after)], headers: {} }
  return buildReview(game, evals.slice(0, known + 1) as PositionEval[]).moves
}

/**
 * Reviews of the moves on the analysis board, filled in as the engine pool
 * evaluates each position at the review's depth, and the evals themselves
 * (`positions[k]` is the position after k moves, undefined while being looked at).
 */
export function useLineReview(
  startFen: string,
  ucis: string[],
): { reviews: (MoveReview | undefined)[]; positions: (PositionEval | undefined)[] } {
  // Evals by position, kept while the page is open, so stepping back and forth or
  // trying another move doesn't search a position twice.
  const [evals, setEvals] = useState(() => new Map<string, PositionEval>())
  const searching = useRef(new Set<string>())
  const [bookReady, setBookReady] = useState(false)
  const key = ucis.join(' ')

  const ctrl = useRef<AbortController | null>(null)
  useEffect(() => {
    const c = new AbortController()
    ctrl.current = c
    loadBook().then(() => setBookReady(true))
    return () => c.abort()
  }, [])

  const fens = useMemo(() => {
    const c = new Chess(startFen)
    return [startFen, ...(key ? key.split(' ').map((u) => (c.move(parseUci(u)), c.fen())) : [])]
  }, [startFen, key])

  useEffect(() => {
    if (!ctrl.current) return
    const s = useSettings.getState()
    const settings = {
      engine: getPool().urgentView(),
      depth: s.reviewDepth,
      useCloud: s.useCloud,
      useTablebase: s.useTablebase,
      signal: ctrl.current.signal,
    }
    fens.forEach((fen, k) => {
      const id = fenKey(fen)
      if (evals.has(id) || searching.current.has(id)) return
      searching.current.add(id)
      evaluatePosition(fen, settings, k)
        .then((pe) => setEvals((m) => new Map(m).set(id, pe)))
        .catch(() => {}) // The page was left.
        .finally(() => searching.current.delete(id))
    })
  }, [fens, evals])

  return useMemo(() => {
    const positions = fens.map((f) => evals.get(fenKey(f)))
    const moves = fens.length - 1
    const reviews: (MoveReview | undefined)[] = bookReady ? reviewLine(startFen, key ? key.split(' ') : [], positions) : []
    while (reviews.length < moves) reviews.push(undefined)
    return { reviews, positions }
  }, [startFen, key, fens, evals, bookReady])
}
