import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo } from 'react'
import { db } from '../db/db'
import { useSettings } from '../settings'
import { computeAchievements } from './achievements'
import { noticeAchievements, splitGames } from './store'

/** Your badges, kept up to date with the database; also queues toasts for new ones. */
export function useAchievements() {
  const all = useLiveQuery(() => db.games.toArray(), [])
  const analyses = useLiveQuery(() => db.analyses.toArray(), [])
  const attempts = useLiveQuery(() => db.puzzleAttempts.toArray(), [])
  const accounts = useSettings((s) => s.accounts)
  const result = useMemo(() => {
    if (!all || !analyses || !attempts) return null
    const input = { ...splitGames(all), analyses: new Map(analyses.map((a) => [a.gameId, a])), puzzleAttempts: attempts }
    return { input, list: computeAchievements(input) }
    // `accounts` decides which games are yours (read inside splitGames).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, analyses, attempts, accounts])
  useEffect(() => {
    if (result) noticeAchievements(result.list)
  }, [result])
  return result
}
