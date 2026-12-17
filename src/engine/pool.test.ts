import { describe, expect, it } from 'vitest'
import type { SearchOptions } from './engine'
import { EnginePool } from './pool'
import type { EngineLine } from './types'

/** A fake engine: each search resolves when the test releases it. */
function fakeFactory(log: string[]) {
  const members: { release: (fen: string) => void; stopped: number }[] = []
  const factory = () => {
    const waiting = new Map<string, (l: EngineLine[]) => void>()
    const m = {
      stopped: 0,
      release: (fen: string) => waiting.get(fen)?.([{ multipv: 1, depth: 1, score: { cp: 0 }, pv: [fen] }]),
      search(opts: SearchOptions) {
        log.push(opts.fen)
        return new Promise<EngineLine[]>((r) => waiting.set(opts.fen, r))
      },
      stop() {
        m.stopped++
      },
      terminate() {},
    }
    members.push(m)
    return m
  }
  return { factory, members }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('EnginePool', () => {
  it('runs up to `size` searches at once and queues the rest', async () => {
    const log: string[] = []
    const { factory, members } = fakeFactory(log)
    const pool = new EnginePool(2, { factory })
    const results = ['a', 'b', 'c'].map((fen) => pool.search({ fen }))
    expect(log).toEqual(['a', 'b'])
    expect(members).toHaveLength(2)
    expect(pool.pending).toBe(1)
    members[0].release('a')
    expect((await results[0])[0].pv).toEqual(['a'])
    await tick()
    expect(log).toEqual(['a', 'b', 'c'])
  })

  it('puts urgent searches ahead of waiting ones', async () => {
    const log: string[] = []
    const { factory, members } = fakeFactory(log)
    const pool = new EnginePool(1, { factory })
    pool.search({ fen: 'busy' })
    pool.search({ fen: 'normal' })
    pool.urgentView().search({ fen: 'urgent' })
    members[0].release('busy')
    await tick()
    expect(log).toEqual(['busy', 'urgent'])
  })

  it('stop() resolves waiting searches empty and stops running ones', async () => {
    const log: string[] = []
    const { factory, members } = fakeFactory(log)
    const pool = new EnginePool(1, { factory })
    pool.search({ fen: 'running' })
    const waiting = pool.search({ fen: 'waiting' })
    pool.stop()
    expect(await waiting).toEqual([])
    expect(members[0].stopped).toBe(1)
    expect(pool.pending).toBe(0)
  })

  it('drops a waiting search once its signal aborts, without touching other work', async () => {
    const log: string[] = []
    const { factory, members } = fakeFactory(log)
    const pool = new EnginePool(1, { factory })
    const ctrl = new AbortController()
    pool.search({ fen: 'running', signal: ctrl.signal })
    const dropped = pool.search({ fen: 'dropped', signal: ctrl.signal })
    pool.search({ fen: 'other' })
    ctrl.abort()
    members[0].release('running')
    await expect(dropped).rejects.toMatchObject({ name: 'AbortError' })
    await tick()
    expect(log).toEqual(['running', 'other'])
    expect(members[0].stopped).toBe(0)
  })
})
