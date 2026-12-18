import { useOpening } from '../openings/useOpening'

/** "C50 · Italian Game: Blackburne-Kostić Gambit" for the positions so far, or nothing. */
export function OpeningName({ fens, className = '' }: { fens: readonly string[]; className?: string }) {
  const opening = useOpening(fens)
  if (!opening) return null
  return (
    <div className={`truncate text-xs text-stone-500 ${className}`} title={`${opening.eco} · ${opening.name}`} data-testid="opening-name">
      <span className="font-semibold tabular-nums">{opening.eco}</span> · {opening.name}
    </div>
  )
}
