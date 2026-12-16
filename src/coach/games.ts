import type { GameRecord, TimeClass } from '../db/db'
import { isFriendGame } from '../import/owner'

/** Filters for the agent's `list_games` tool. */
export interface GameFilter {
  limit?: number
  result?: 'win' | 'loss' | 'draw'
  timeClass?: TimeClass
  opponent?: string
  opening?: string
  /** Only games that have (true) or haven't (false) been reviewed. */
  reviewed?: boolean
}

const has = (s: string | undefined, part: string) => !!s && s.toLowerCase().includes(part.toLowerCase())

/** Newest first, filtered and capped (default 20, at most 100). Pure. */
export function filterGames(games: GameRecord[], reviewedIds: Set<string>, f: GameFilter): GameRecord[] {
  const limit = Math.max(1, Math.min(100, Math.floor(Number(f.limit) || 20)))
  const out: GameRecord[] = []
  for (const g of [...games].sort((a, b) => b.date - a.date)) {
    if (f.result && g.userResult !== f.result) continue
    if (f.timeClass && g.timeClass !== f.timeClass) continue
    if (f.opening && !has(g.opening, f.opening)) continue
    if (f.reviewed !== undefined && reviewedIds.has(g.id) !== f.reviewed) continue
    if (f.opponent) {
      // The player who isn't the user, or either one when we don't know who the user is.
      const names = g.userColor ? [g[g.userColor === 'white' ? 'black' : 'white'].name] : [g.white.name, g.black.name]
      if (!names.some((n) => has(n, f.opponent!))) continue
    }
    out.push(g)
    if (out.length >= limit) break
  }
  return out
}

/** One line of `list_games` output. */
export function gameSummary(g: GameRecord, accuracy: number | null | undefined) {
  const p = (pl: { name: string; rating?: number }) => `${pl.name}${pl.rating ? ` (${pl.rating})` : ''}`
  return {
    id: g.id,
    date: new Date(g.date).toISOString().slice(0, 10),
    white: p(g.white),
    black: p(g.black),
    result: g.result,
    you: g.userColor ?? null,
    outcome: g.userResult ?? null,
    timeClass: g.timeClass,
    opening: g.opening ?? null,
    moves: Math.ceil(g.plies / 2),
    yourAccuracy: accuracy === undefined || accuracy === null ? null : +accuracy.toFixed(1),
    reviewed: accuracy !== undefined,
    ...(isFriendGame(g) ? { friendGame: true } : {}),
  }
}
