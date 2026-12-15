import { create } from 'zustand'
import { db } from '../db/db'
import { getEngine } from '../engine/manager'
import { useSettings } from '../settings'
import { parseGame, reviewGame } from './reviewGame'

interface BatchState {
  queue: string[]
  current: string | null
  done: number
  total: number
  error: string | null
  /** Queue games for background review (skips games already reviewed). */
  enqueue: (ids: string[]) => Promise<void>
  cancel: () => void
  /** Resolves when the queue is empty. */
  waitIdle: () => Promise<void>
}

let controller: AbortController | null = null
let idleWaiters: (() => void)[] = []

/** Background review of many games at a lower depth, for stats and puzzles. */
export const useBatch = create<BatchState>((set, get) => {
  async function run() {
    if (get().current) return
    controller = new AbortController()
    while (get().queue.length) {
      const [id, ...rest] = get().queue
      set({ queue: rest, current: id })
      try {
        const game = await db.games.get(id)
        if (game && !(await db.analyses.get(id))) {
          const s = useSettings.getState()
          const engine = getEngine('review')
          const depth = s.batchDepth
          const result = await reviewGame(
            parseGame(game.pgn),
            { engine, depth, useCloud: s.useCloud, useTablebase: s.useTablebase },
            undefined,
            controller.signal,
          )
          await db.analyses.put({ gameId: id, engine: engine.flavor, depth, createdAt: Date.now(), ...result })
        }
      } catch (e) {
        if ((e as Error).name === 'AbortError') break
        set({ error: (e as Error).message })
      }
      set({ done: get().done + 1 })
    }
    set({ current: null })
    if (get().queue.length === 0) {
      set({ done: 0, total: 0 })
      idleWaiters.forEach((r) => r())
      idleWaiters = []
    }
  }

  return {
    queue: [],
    current: null,
    done: 0,
    total: 0,
    error: null,
    async enqueue(ids) {
      const existing = new Set(await db.analyses.where('gameId').anyOf(ids).primaryKeys())
      const fresh = ids.filter((id) => !existing.has(id) && !get().queue.includes(id) && get().current !== id)
      if (fresh.length === 0) return
      set({ queue: [...get().queue, ...fresh], total: get().total + fresh.length, error: null })
      run()
    },
    cancel() {
      controller?.abort()
      getEngine('review').stop()
      set({ queue: [], done: 0, total: 0 })
    },
    waitIdle() {
      if (!get().current && get().queue.length === 0) return Promise.resolve()
      return new Promise((r) => idleWaiters.push(r))
    },
  }
})
