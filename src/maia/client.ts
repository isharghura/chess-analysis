import { useEffect, useState } from 'react'
import { create } from 'zustand'
import type { MaiaPrediction } from './encode'
import type { MaiaRequest, MaiaResponse } from './maia.worker'
import { MAIA_CACHE, type MaiaModel } from './models'

type Status = 'idle' | 'downloading' | 'loading' | 'ready' | 'error'

interface MaiaState {
  status: Status
  model: MaiaModel | null
  progress: { loaded: number; total: number } | null
  error: string | null
}

/** Load state of the Maia model, for progress UI. */
export const useMaiaStatus = create<MaiaState>(() => ({ status: 'idle', model: null, progress: null, error: null }))

let worker: Worker | null = null
let loading: Promise<void> | null = null
let loadingModel: MaiaModel | null = null
let nextId = 1
const pending = new Map<number, { resolve: (p: MaiaPrediction[]) => void; reject: (e: Error) => void }>()
let onReady: (() => void) | null = null
let onLoadError: ((e: Error) => void) | null = null

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./maia.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<MaiaResponse>) => {
    const m = e.data
    if (m.type === 'progress') useMaiaStatus.setState({ status: 'downloading', progress: { loaded: m.loaded, total: m.total } })
    else if (m.type === 'ready') {
      useMaiaStatus.setState({ status: 'ready', model: m.model, progress: null, error: null })
      onReady?.()
    } else if (m.type === 'result') {
      pending.get(m.id)?.resolve(m.predictions)
      pending.delete(m.id)
    } else if (m.type === 'error') {
      if (m.id !== undefined) {
        pending.get(m.id)?.reject(new Error(m.message))
        pending.delete(m.id)
      } else {
        useMaiaStatus.setState({ status: 'error', error: m.message, progress: null })
        onLoadError?.(new Error(m.message))
      }
    }
  }
  worker.onerror = (e) => {
    const err = new Error(e.message || 'Maia worker failed to start')
    useMaiaStatus.setState({ status: 'error', error: err.message })
    onLoadError?.(err)
  }
  return worker
}

const send = (m: MaiaRequest) => getWorker().postMessage(m)

/** Download (first time) and load a model. Safe to call repeatedly. */
export function loadMaia(model: MaiaModel): Promise<void> {
  const s = useMaiaStatus.getState()
  if (s.status === 'ready' && s.model === model) return Promise.resolve()
  if (loading && loadingModel === model) return loading
  loadingModel = model
  useMaiaStatus.setState({ status: 'loading', error: null, progress: null })
  loading = new Promise<void>((resolve, reject) => {
    onReady = resolve
    onLoadError = reject
    send({ type: 'load', model })
  }).finally(() => {
    loading = null
  })
  return loading
}

const cache = new Map<string, MaiaPrediction>()
const cacheKey = (model: MaiaModel, it: { fen: string; eloSelf: number; eloOppo: number }) =>
  `${model}|${it.eloSelf}|${it.eloOppo}|${it.fen}`

/** Predict human moves for several positions or ratings in one batch. */
export async function predictMaia(model: MaiaModel, items: { fen: string; eloSelf: number; eloOppo: number }[]): Promise<MaiaPrediction[]> {
  const missing = items.filter((it) => !cache.has(cacheKey(model, it)))
  if (missing.length) {
    await loadMaia(model)
    const id = nextId++
    const preds = await new Promise<MaiaPrediction[]>((resolve, reject) => {
      pending.set(id, { resolve, reject })
      send({ type: 'predict', id, items: missing })
    })
    missing.forEach((it, i) => cache.set(cacheKey(model, it), preds[i]))
    if (cache.size > 2000) cache.delete(cache.keys().next().value!)
  }
  return items.map((it) => cache.get(cacheKey(model, it))!)
}

/** Is the model already downloaded in this browser? */
export async function isMaiaCached(url: string): Promise<boolean> {
  if (typeof caches === 'undefined') return false
  return !!(await (await caches.open(MAIA_CACHE)).match(url))
}

/** Delete downloaded models and unload the worker. */
export async function deleteMaiaModels() {
  worker?.terminate()
  worker = null
  loading = null
  cache.clear()
  useMaiaStatus.setState({ status: 'idle', model: null, progress: null, error: null })
  await caches.delete(MAIA_CACHE)
}

/** Human-move predictions for `items`, recomputed when they change. */
export function useMaia(model: MaiaModel, items: { fen: string; eloSelf: number; eloOppo: number }[] | null) {
  const key = items ? items.map((it) => cacheKey(model, it)).join('\n') : ''
  const [result, setResult] = useState<{ key: string; preds: MaiaPrediction[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!items || !items.length) return
    let cancelled = false
    predictMaia(model, items)
      .then((preds) => !cancelled && setResult({ key, preds }))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
    // `key` captures everything in `items`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return { predictions: result?.key === key ? result.preds : null, error }
}
