import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { EngineFlavor } from './engine/types'
import type { Platform } from './db/db'

export interface Account {
  platform: Exclude<Platform, 'pgn'>
  username: string
}

export interface Settings {
  accounts: Account[]
  engine: EngineFlavor
  reviewDepth: number
  /** Depth for background reviews of many games (stats & puzzles). */
  batchDepth: number
  liveDepth: number
  liveLines: number
  threads: number
  hash: number
  useCloud: boolean
  useTablebase: boolean
  boardTheme: string
  pieceSet: string
  soundSet: string
  volume: number
  coordinates: boolean
  animationMs: number
  uiTheme: 'dark' | 'light'
  showBestArrow: boolean
  importLimit: number
  /** Optional lichess personal API token (no scopes needed), kept in this browser only. */
  lichessToken: string
  puzzleRating: number
  puzzleGames: number
}

const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2

export const DEFAULT_SETTINGS: Settings = {
  accounts: [],
  engine: 'lite',
  reviewDepth: 16,
  batchDepth: 12,
  liveDepth: 22,
  liveLines: 3,
  threads: Math.max(1, Math.min(8, cores - 1)),
  hash: 64,
  useCloud: true,
  useTablebase: true,
  boardTheme: 'brown',
  pieceSet: 'cburnett',
  soundSet: 'sfx',
  volume: 0.7,
  coordinates: true,
  animationMs: 200,
  uiTheme: 'dark',
  showBestArrow: true,
  importLimit: 2000,
  lichessToken: '',
  puzzleRating: 1500,
  puzzleGames: 0,
}

interface SettingsStore extends Settings {
  set: (patch: Partial<Settings>) => void
  addAccount: (a: Account) => void
  removeAccount: (a: Account) => void
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set, get) => ({
      ...DEFAULT_SETTINGS,
      set: (patch) => set(patch),
      addAccount: (a) => {
        const username = a.username.trim().toLowerCase()
        if (get().accounts.some((x) => x.platform === a.platform && x.username === username)) return
        set({ accounts: [...get().accounts, { platform: a.platform, username }] })
      },
      removeAccount: (a) =>
        set({ accounts: get().accounts.filter((x) => !(x.platform === a.platform && x.username === a.username)) }),
    }),
    { name: 'chess-analysis-settings', version: 1 },
  ),
)

export const accountKey = (a: Account) => `${a.platform}:${a.username}`
