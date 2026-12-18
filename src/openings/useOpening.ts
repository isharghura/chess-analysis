import { useEffect, useMemo, useState } from 'react'
import { identifyOpening, loadBook } from './book'

/**
 * The opening a sequence of positions is in: the deepest named one reached so far,
 * which stays once the game leaves the book. Null until the book has loaded, or
 * before any named position.
 */
export function useOpening(fens: readonly string[]): { eco: string; name: string } | null {
  const [ready, setReady] = useState(false)
  const any = fens.length > 1
  useEffect(() => {
    if (any) loadBook().then(() => setReady(true))
  }, [any])
  const key = fens.join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (ready ? identifyOpening(fens as string[]) : null), [ready, key])
}
