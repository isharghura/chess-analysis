import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { GameRecord } from '../db/db'

const DAY = 86_400_000
const KEEP = 500

interface SeenState {
  /** Games you've opened, newest first (the last 500). */
  ids: string[]
  /** Games played before this count as seen: a day before this browser first kept track. */
  since: number
  mark: (id: string) => void
}

/** Which games you've opened in Review, so Home can point you at the ones you haven't. */
export const useSeen = create<SeenState>()(
  persist(
    (set, get) => ({
      ids: [],
      since: Date.now() - DAY,
      mark: (id) => {
        if (get().ids[0] === id) return
        set({ ids: [id, ...get().ids.filter((x) => x !== id)].slice(0, KEEP) })
      },
    }),
    { name: 'seen-games', partialize: ({ ids, since }) => ({ ids, since }) },
  ),
)

export const isSeen = (s: Pick<SeenState, 'ids' | 'since'>, g: Pick<GameRecord, 'id' | 'date'>) => g.date < s.since || s.ids.includes(g.id)
