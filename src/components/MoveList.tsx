import { memo, useEffect, useRef } from 'react'
import type { MoveReview } from '../analysis/types'
import { ClassIcon } from './ClassIcon'
import { scrollWithin } from '../lib/scroll'

export const MoveList = memo(function MoveList(props: {
  sans: string[]
  reviews?: MoveReview[]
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

  const cell = (p?: number) => {
    if (p === undefined) return <span />
    const r = reviews?.[p - 1]
    const isActive = p === ply
    return (
      <button
        ref={isActive ? active : undefined}
        onClick={() => props.onSelect(p)}
        className={`flex items-center gap-1.5 rounded px-1.5 py-0.5 text-left font-mono text-[13px] ${
          isActive ? 'bg-accent/25 font-semibold' : 'hover:bg-black/5 dark:hover:bg-white/5'
        }`}
      >
        {r && <ClassIcon cls={r.cls} size={15} />}
        <span>{sans[p - 1]}</span>
      </button>
    )
  }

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
