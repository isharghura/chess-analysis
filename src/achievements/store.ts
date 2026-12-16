import { create } from 'zustand'
import { db, type GameRecord } from '../db/db'
import { isFriendGame } from '../import/owner'
import { accountKey, useSettings } from '../settings'
import { computeAchievements, type Achievement, type AchievementInput } from './achievements'

const SEEN_KEY = 'achievements-seen'

/** Your own games (no friends', no bot games) and the bot games, split. */
export function splitGames(all: GameRecord[]): { games: GameRecord[]; botGames: GameRecord[] } {
  const owners = new Set(useSettings.getState().accounts.map(accountKey))
  const games: GameRecord[] = []
  const botGames: GameRecord[] = []
  for (const g of all) {
    if (!g.userColor || isFriendGame(g)) continue
    if (g.id.startsWith('pgn:bot-')) botGames.push(g)
    else if (owners.size === 0 ? g.owner !== '' : owners.has(g.owner)) games.push(g)
  }
  return { games, botGames }
}

export async function loadAchievementInput(): Promise<AchievementInput> {
  const [all, analyses, puzzleAttempts] = await Promise.all([db.games.toArray(), db.analyses.toArray(), db.puzzleAttempts.toArray()])
  return { ...splitGames(all), analyses: new Map(analyses.map((a) => [a.gameId, a])), puzzleAttempts }
}

interface ToastState {
  queue: Achievement[]
}
export const useAchievementToasts = create<ToastState>(() => ({ queue: [] }))

export function dismissToast(id: string) {
  useAchievementToasts.setState((s) => ({ queue: s.queue.filter((a) => a.id !== id) }))
}

/**
 * Compare the badges you have now with the ones you have been shown, and
 * queue a toast for each new one. The first run only records them, so
 * importing years of games does not set off twenty toasts.
 */
export function noticeAchievements(list: Achievement[]) {
  const unlocked = list.filter((a) => a.unlocked)
  const raw = localStorage.getItem(SEEN_KEY)
  const seen = new Set<string>(raw ? JSON.parse(raw) : [])
  const fresh = raw ? unlocked.filter((a) => !seen.has(a.id)) : []
  for (const a of unlocked) seen.add(a.id)
  localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]))
  if (fresh.length) useAchievementToasts.setState((s) => ({ queue: [...s.queue, ...fresh].slice(-4) }))
}

let pending: ReturnType<typeof setTimeout> | null = null
/** Check for new badges soon (after a review, a puzzle, an import). Cheap to call often. */
export function checkAchievementsSoon(delay = 1500) {
  if (pending) clearTimeout(pending)
  pending = setTimeout(async () => {
    pending = null
    noticeAchievements(computeAchievements(await loadAchievementInput()))
  }, delay)
}
