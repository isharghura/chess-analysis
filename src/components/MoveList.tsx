import { memo, useEffect, useRef, type RefObject } from 'react'
import type { MoveClass, MoveReview } from '../analysis/types'
import { ClassIcon } from './ClassIcon'
import { scrollWithin } from '../lib/scroll'

export const MoveList = memo(function MoveList(props: {
  sans: string[]
  reviews?: (MoveReview | undefined)[]
  ply: number
  startsWithBlack?: boolean
  onSelect: (ply: number) => void
}) {
  const { sans, reviews, ply } = props
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // In the next frame, so following the move doesn't force a layout of its own.
    const raf = requestAnimationFrame(() => scrollWithin(active.current))
    return () => cancelAnimationFrame(raf)
  }, [ply])

  const offset = props.startsWithBlack ? 1 : 0
  const rows: { num: number; white?: number; black?: number }[] = []
  for (let i = 0; i < sans.length; i++) {
    const idx = i + offset
    const num = Math.floor(idx / 2) + 1
    if (idx % 2 === 0) rows.push({ num, white: i + 1 })
    else {
      if (rows.length === 0 || rows[rows.length - 1].black !== undefined) rows.push({ num })
      rows[rows.length - 1].black = i + 1
    }
  }

  const cell = (p?: number) =>
    p === undefined ? (
      <span />
    ) : (
      <MoveCell ply={p} san={sans[p - 1]} cls={reviews?.[p - 1]?.cls} activeRef={p === ply ? active : undefined} onSelect={props.onSelect} />
    )

  return (
    <div className="grid grid-cols-[2.25rem_1fr_1fr] gap-y-0.5 text-sm">
      {rows.map((r) => (
        <div key={r.num} className="contents">
          <span className="py-0.5 pr-1 text-right font-mono text-[13px] text-stone-400">{r.num}.</span>
          {cell(r.white)}
          {cell(r.black)}
        </div>
      ))}
    </div>
  )
})

/** One move. Memoized: stepping changes two cells, not the whole list. */
const MoveCell = memo(function MoveCell(props: {
  ply: number
  san: string
  cls?: MoveClass
  /** Set on the current move only. */
  activeRef?: RefObject<HTMLButtonElement | null>
  onSelect: (ply: number) => void
}) {
  const isActive = props.activeRef !== undefined
  return (
    <button
      ref={props.activeRef}
      onClick={() => props.onSelect(props.ply)}
      className={`flex items-center gap-1.5 rounded px-1.5 py-0.5 text-left font-mono text-[13px] ${
        isActive ? 'bg-accent/25 font-semibold' : 'hover:bg-black/5 dark:hover:bg-white/5'
      }`}
    >
      {props.cls && <ClassIcon cls={props.cls} size={15} />}
      <span>{props.san}</span>
    </button>
  )
})
