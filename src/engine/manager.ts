import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../settings'
import { Engine } from './engine'
import type { EngineLine } from './types'

type Role = 'review' | 'live'
const engines: Partial<Record<Role, { key: string; engine: Engine }>> = {}

/** Shared engine for a role, recreated when engine settings change. */
export function getEngine(role: Role): Engine {
  const s = useSettings.getState()
  const key = `${s.engine}|${s.threads}|${s.hash}`
  const existing = engines[role]
  if (existing && existing.key === key) return existing.engine
  existing?.engine.terminate()
  // The live engine gets fewer threads so the UI stays responsive while reviewing.
  const threads = role === 'live' ? Math.max(1, Math.ceil(s.threads / 2)) : s.threads
  const engine = new Engine(s.engine, { threads, hash: s.hash })
  engines[role] = { key, engine }
  return engine
}

export interface LiveLine {
  cp?: number
  mate?: number
  pv: string[]
  depth: number
}

const NO_LINES: LiveLine[] = []

/** Continuously analyse `fen` while `enabled`; lines are from White's point of view. */
export function useLiveAnalysis(fen: string | null, enabled: boolean) {
  const liveDepth = useSettings((s) => s.liveDepth)
  const liveLines = useSettings((s) => s.liveLines)
  const engineKey = useSettings((s) => `${s.engine}|${s.threads}|${s.hash}`)
  // Lines are kept with the position they belong to: for one render after `fen`
  // changes, the stored lines are still the old position's.
  const [result, setResult] = useState<{ fen: string | null; lines: LiveLine[] }>({ fen: null, lines: [] })
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const token = useRef(0)

  useEffect(() => {
    if (!fen || !enabled) {
      setResult({ fen: null, lines: [] })
      setRunning(false)
      return
    }
    const my = ++token.current
    let engine: Engine
    try {
      engine = getEngine('live')
    } catch (e) {
      setError((e as Error).message)
      return
    }
    const sign = fen.split(' ')[1] === 'w' ? 1 : -1
    const toWhite = (ls: EngineLine[]): LiveLine[] =>
      ls.map((l) => ({
        cp: l.score.cp === undefined ? undefined : sign * l.score.cp,
        mate: l.score.mate === undefined ? undefined : sign * l.score.mate,
        pv: l.pv,
        depth: l.depth,
      }))
    setResult({ fen, lines: [] })
    setRunning(true)
    engine.stop()
    engine
      .search({
        fen,
        depth: liveDepth,
        multiPv: liveLines,
        onInfo: (ls) => {
          if (token.current === my) setResult({ fen, lines: toWhite(ls) })
        },
      })
      .then(() => {
        if (token.current === my) setRunning(false)
      })
      .catch((e: Error) => {
        if (token.current === my) {
          setError(e.message)
          setRunning(false)
        }
      })
    return () => {
      engine.stop()
    }
  }, [fen, enabled, liveDepth, liveLines, engineKey])

  const lines = result.fen === fen ? result.lines : NO_LINES
  return { lines, running, error, depth: lines[0]?.depth ?? 0 }
}
