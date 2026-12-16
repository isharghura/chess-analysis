import { useEffect, useState } from 'react'
import { LOADING_QUIPS } from '../lib/quips'

/** A rotating funny line for long waits (reviews, puzzle searches). */
export function LoadingQuip({ every = 4000 }: { every?: number }) {
  const [i, setI] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setI((n) => n + 1), every)
    return () => clearInterval(t)
  }, [every])
  return (
    <div key={i} className="animate-[toast-in_0.3s_ease-out] text-xs italic text-stone-500" aria-live="off">
      {LOADING_QUIPS[i % LOADING_QUIPS.length]}
    </div>
  )
}
