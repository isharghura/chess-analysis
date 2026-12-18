import { memo, useEffect, useRef, type RefObject } from 'react'
import type { MoveClass, MoveReview } from '../analysis/types'
import { ClassIcon } from './ClassIcon'
import { CLASS_META } from './classMeta'

/** Moves worth flagging in a one-line strip; the rest stay plain so the notable ones stand out. */
const FLAGGED = new Set<MoveClass>(['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder'])

/**
 * The game as one scrolling line of moves, for phones, where the full move list is below the fold.
 * Follows the current move; tap a move to jump to it. Swipes on it scroll it rather than step the board.
 */
export const MoveStrip = memo(function MoveStrip(props: {
  sans: string[]
  reviews?: (MoveReview | undefined)[]
  ply: number
  startsWithBlack?: boolean
  onSelect: (ply: number) => void
}) {
  const { sans, reviews, ply } = props
  const box = useRef<HTMLDivElement>(null)
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // Measure in the next frame, when the browser lays the page out anyway, rather than forcing a layout now.
    const raf = requestAnimationFrame(() => {
      const b = box.current
      // Hidden on wide screens: nothing to scroll.
      if (!b || b.clientWidth === 0) return
      const a = active.current
      b.scrollLeft = ply === 0 || !a ? 0 : a.offsetLeft + a.offsetWidth / 2 - b.clientWidth / 2
    })
    return () => cancelAnimationFrame(raf)
  }, [ply])

  const offset = props.startsWithBlack ? 1 : 0
  return (
    <div ref={box} data-no-swipe className="no-scrollbar relative flex items-center gap-0.5 overflow-x-auto whitespace-nowrap py-1 font-mono text-[13px]">
      {sans.map((san, i) => {
        const idx = i + offset
        const number = idx % 2 === 0 ? `${idx / 2 + 1}.` : i === 0 ? `${Math.floor(idx / 2) + 1}…` : null
        return (
          <StripMove
            key={i}
            ply={i + 1}
            san={san}
            number={number}
            cls={reviews?.[i]?.cls}
            activeRef={i + 1 === ply ? active : undefined}
            onSelect={props.onSelect}
          />
        )
      })}
    </div>
  )
})

/** One move of the strip. Memoized: stepping changes two moves, not the whole strip. */
const StripMove = memo(function StripMove(props: {
  ply: number
  san: string
  number: string | null
  cls?: MoveClass
  /** Set on the current move only. */
  activeRef?: RefObject<HTMLButtonElement | null>
  onSelect: (ply: number) => void
}) {
  const flagged = props.cls && FLAGGED.has(props.cls) ? props.cls : undefined
  const isActive = props.activeRef !== undefined
  return (
    <span className="flex shrink-0 items-center">
      {props.number && <span className="pl-1.5 pr-0.5 text-stone-400">{props.number}</span>}
      <button
        ref={props.activeRef}
        onClick={() => props.onSelect(props.ply)}
        className={`flex h-8 items-center gap-1 rounded px-1.5 ${isActive ? 'bg-accent/25 font-semibold' : ''}`}
        style={flagged ? { color: CLASS_META[flagged].color } : undefined}
      >
        {flagged && <ClassIcon cls={flagged} size={14} />}
        {props.san}
      </button>
    </span>
  )
})
