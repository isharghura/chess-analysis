import { create } from 'zustand'
import { useBatch } from '../analysis/batch'
import { db, type GameRecord } from '../db/db'
import { useImport } from '../import/importStore'
import { isFriendGame } from '../import/owner'
import { usePuzzleFinder } from '../puzzles/find'
import { accountKey, useSettings } from '../settings'
import { playSound } from '../theme/sound'
import { computeAchievements, type Achievement, type AchievementInput } from './achievements'
import { decideNotice, shouldPlaySound } from './notify'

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
  /** The badges in the pop-up showing now (one pop-up, however many unlocked). */
  badges: Achievement[]
  /** Changes whenever badges are added, so the pop-up's timer restarts. */
  key: number
}
export const useAchievementToasts = create<ToastState>(() => ({ badges: [], key: 0 }))

export function dismissToast() {
  useAchievementToasts.setState({ badges: [] })
}

/** An import, batch review or puzzle search is running, and badges may still be trickling in. */
function busy(): boolean {
  const b = useBatch.getState()
  return !!useImport.getState().running || b.queue.length + b.active.length > 0 || usePuzzleFinder.getState().running
}

let lastSound = 0

/**
 * Compare the badges you have now with the ones you've been shown, and
 * announce the new ones in a single pop-up. The first run only records
 * them, and while games are being imported or reviewed it waits, so a
 * batch of 20 reviews gives one pop-up at the end instead of twenty.
 */
export function noticeAchievements(list: Achievement[]) {
  const mode = useSettings.getState().achievementPopups
  const unlocked = list.filter((a) => a.unlocked)
  const raw = localStorage.getItem(SEEN_KEY)
  const d = decideNotice(
    unlocked.map((a) => a.id),
    raw ? JSON.parse(raw) : null,
    busy(),
    mode,
  )
  if (d.seen) localStorage.setItem(SEEN_KEY, JSON.stringify(d.seen))
  if (d.defer) return checkAchievementsSoon(10_000)
  if (d.fresh.length === 0) return
  const fresh = unlocked.filter((a) => d.fresh.includes(a.id))
  useAchievementToasts.setState((s) => ({
    badges: [...s.badges.filter((a) => !d.fresh.includes(a.id)), ...fresh],
    key: s.key + 1,
  }))
  const now = Date.now()
  if (shouldPlaySound(mode, now, lastSound)) {
    lastSound = now
    playSound('notify')
  }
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
