import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { db } from '../db/db'
import { provideGlobal, useCoachLink, waitForBoard } from './client'
import { filterGames, gameSummary, type GameFilter } from './games'

const OPEN_TIMEOUT_MS = 10_000

/**
 * Keeps the coach connected on every page once paired, and provides the
 * tools that work without a board: finding games and opening one. This is
 * what lets the user's own agent drive the app.
 */
export function CoachAppLink() {
  useCoachLink()
  const navigate = useNavigate()
  useEffect(() => {
    provideGlobal({
      list_games: async (a) => {
        const [games, reviewedKeys] = await Promise.all([db.games.toArray(), db.analyses.toCollection().primaryKeys()])
        const reviewed = new Set(reviewedKeys.map(String))
        const picked = filterGames(games, reviewed, a as GameFilter)
        const analyses = await db.analyses.bulkGet(picked.map((g) => g.id))
        const out = picked.map((g, i) => {
          const s = analyses[i]?.summary
          // undefined: not reviewed; null: reviewed but we don't know which side the user played.
          const acc = s ? (g.userColor ? s.accuracy[g.userColor] : null) : undefined
          return gameSummary(g, acc)
        })
        if (out.length) return { count: out.length, games: out }
        return games.length
          ? 'No games match those filters.'
          : 'The app has no games yet. Ask the user to import their chess.com or lichess games on the Games page.'
      },
      open_game: async (a) => {
        const id = String(a.id ?? '')
        const game = await db.games.get(id)
        if (!game) throw new Error(`No game with id "${id}". Use list_games to find one.`)
        navigate(`/review/${encodeURIComponent(id)}`)
        const board = await waitForBoard(id, OPEN_TIMEOUT_MS)
        if (!board?.get_state) throw new Error('The game did not open in time. Is the app tab still open?')
        return board.get_state({})
      },
    })
  }, [navigate])
  return null
}
