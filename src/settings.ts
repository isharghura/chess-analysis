import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { EngineFlavor } from './engine/types'
import type { Platform } from './db/db'
import type { MaiaModel } from './maia/models'

export interface Account {
  platform: Exclude<Platform, 'pgn'>
  username: string
}

export interface Settings {
  accounts: Account[]
  /** Friends whose games are imported for the Compare page (kept apart from yours). */
  friends: Account[]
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
  /** Show Maia's human-move predictions on the review page (downloads the model on first use). */
  humanMoves: boolean
  maiaModel: MaiaModel
  /** Rating used when the game has no ratings, or for the "custom" chip. */
  maiaRating: number
  /** Pop-ups when you unlock a badge: with a sound, without, or none at all. */
  achievementPopups: 'on' | 'silent' | 'off'
}

const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2

export const DEFAULT_SETTINGS: Settings = {
  accounts: [],
  friends: [],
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
  soundSet: 'recorded',
  volume: 0.7,
  coordinates: true,
  animationMs: 200,
  uiTheme: 'dark',
  showBestArrow: true,
  importLimit: 2000,
  lichessToken: '',
  puzzleRating: 1500,
  puzzleGames: 0,
  humanMoves: false,
  maiaModel: 'small',
  maiaRating: 1500,
  achievementPopups: 'on',
}

interface SettingsStore extends Settings {
  set: (patch: Partial<Settings>) => void
  addAccount: (a: Account) => void
  removeAccount: (a: Account) => void
  addFriend: (a: Account) => void
  removeFriend: (a: Account) => void
}

const norm = (a: Account): Account => ({ platform: a.platform, username: a.username.trim().toLowerCase() })
const same = (a: Account, b: Account) => a.platform === b.platform && a.username === b.username

export const useSettings = create<SettingsStore>()(
  persist(
    (set, get) => ({
      ...DEFAULT_SETTINGS,
      set: (patch) => set(patch),
      addAccount: (a) => {
        if (get().accounts.some((x) => same(x, norm(a)))) return
        set({ accounts: [...get().accounts, norm(a)] })
      },
      removeAccount: (a) => set({ accounts: get().accounts.filter((x) => !same(x, norm(a))) }),
      addFriend: (a) => {
        if (get().friends.some((x) => same(x, norm(a)))) return
        set({ friends: [...get().friends, norm(a)] })
      },
      removeFriend: (a) => set({ friends: get().friends.filter((x) => !same(x, norm(a))) }),
    }),
    {
      name: 'chess-analysis-settings',
      version: 4,
      // v2 added `friends`. v3 made the synthesised "wood" set the default, so
      // anyone still on the old default moves to it once.
      migrate: (state, version) => {
        const s = { ...(state as Partial<Settings>) }
        s.friends ??= []
        if (version < 3 && (s.soundSet === undefined || s.soundSet === 'sfx')) s.soundSet = 'wood'
        // v4: the recorded set replaces the synthesised Wood as the default.
        if (version < 4 && s.soundSet === 'wood') s.soundSet = 'recorded'
        return s as SettingsStore
      },
    },
  ),
)

export const accountKey = (a: Account) => `${a.platform}:${a.username}`
