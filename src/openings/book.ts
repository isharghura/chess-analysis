import { fenKey } from '../lib/chess'

interface BookData {
  names: Record<string, [string, string]>
  book: string[]
}

let loaded: { names: Map<string, [string, string]>; book: Set<string> } | null = null
let loading: Promise<void> | null = null

/** Lazily load the opening book (~1 MB, split into its own chunk). */
export async function loadBook() {
  if (loaded) return
  loading ??= import('./book.json').then((m) => {
    const data = (m.default ?? m) as unknown as BookData
    loaded = { names: new Map(Object.entries(data.names)), book: new Set(data.book) }
  })
  await loading
}

export function isBookPosition(fen: string): boolean {
  return loaded?.book.has(fenKey(fen)) ?? false
}

export function openingName(fen: string): { eco: string; name: string } | null {
  const hit = loaded?.names.get(fenKey(fen))
  return hit ? { eco: hit[0], name: hit[1] } : null
}

/** Deepest named opening reached by a sequence of positions. */
export function identifyOpening(fens: string[]): { eco: string; name: string } | null {
  let found: { eco: string; name: string } | null = null
  for (const fen of fens) {
    const hit = openingName(fen)
    if (hit) found = hit
  }
  return found
}
