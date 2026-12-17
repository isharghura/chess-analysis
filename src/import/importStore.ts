import { create } from 'zustand'
import { useSettings, type Account } from '../settings'
import { importChesscom } from './chesscom'
import { importLichess } from './lichess'
import type { ImportProgress } from './types'
import { track } from '../lib/analytics'

interface ImportState {
  running: (Account & { friend?: boolean }) | null
  progress: ImportProgress | null
  error: string | null
  lastResult: { account: Account; count: number } | null
  controller: AbortController | null
  /** Import or sync an account. `friend` keeps the games apart from yours, for Compare. */
  start: (a: Account, opts?: { friend?: boolean }) => Promise<number | null>
  cancel: () => void
}

export const useImport = create<ImportState>((set, get) => ({
  running: null,
  progress: null,
  error: null,
  lastResult: null,
  controller: null,
  async start(account, { friend = false } = {}) {
    get().controller?.abort()
    const controller = new AbortController()
    set({ running: { ...account, friend }, progress: { phase: 'Starting…', games: 0 }, error: null, controller })
    const opts = {
      maxGames: useSettings.getState().importLimit || undefined,
      token: useSettings.getState().lichessToken || undefined,
      friend,
      signal: controller.signal,
      onProgress: (p: ImportProgress) => set({ progress: p }),
    }
    try {
      const count =
        account.platform === 'chesscom' ? await importChesscom(account.username, opts) : await importLichess(account.username, opts)
      if (friend) useSettings.getState().addFriend(account)
      else useSettings.getState().addAccount(account)
      set({ lastResult: { account, count } })
      track('games_imported', { platform: account.platform, games: count, friend })
      return count
    } catch (e) {
      const err = e as Error
      if (err.name !== 'AbortError') {
        const msg =
          err.message === 'Failed to fetch' || err.name === 'TypeError'
            ? `Couldn't reach ${account.platform === 'chesscom' ? 'chess.com' : 'lichess'} (network or CORS error).`
            : err.message
        set({ error: msg })
      }
      return null
    } finally {
      if (get().controller === controller) set({ running: null, progress: null, controller: null })
    }
  },
  cancel() {
    get().controller?.abort()
  },
}))
