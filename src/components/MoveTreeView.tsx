import { useEffect, useRef, type ReactNode } from 'react'
import { ROOT, type MoveTree, type TreeNode } from '../analysis/moveTree'
import type { MoveReview } from '../analysis/types'
import { scrollWithin } from '../lib/scroll'
import { ClassIcon } from './ClassIcon'

/**
 * The analysis board's moves with their side branches: the main line in two
 * columns, and after a move that has alternatives, those alternatives as indented
 * lines (branches inside them in brackets).
 */
export function MoveTreeView(props: {
  tree: MoveTree
  current: string
  reviews: Map<string, MoveReview>
  onSelect: (id: string) => void
}) {
  const { tree, current, reviews, onSelect } = props
  const active = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    const raf = requestAnimationFrame(() => scrollWithin(active.current))
    return () => cancelAnimationFrame(raf)
  }, [current])

  const offset = tree.startFen.split(' ')[1] === 'b' ? 1 : 0
  const white = (n: TreeNode) => (n.ply - 1 + offset) % 2 === 0
  const num = (n: TreeNode) => Math.floor((n.ply - 1 + offset) / 2) + 1
  const node = (id: string) => tree.nodes.get(id)!

  const move = (n: TreeNode, inline: boolean, label?: string) => (
    <button
      key={n.id}
      ref={n.id === current ? active : undefined}
      onClick={() => onSelect(n.id)}
      className={`inline-flex items-center gap-1 rounded font-mono text-[13px] ${inline ? 'px-1 py-px' : 'px-1.5 py-0.5 text-left'} ${
        n.id === current ? 'bg-accent/25 font-semibold' : 'hover:bg-black/5 dark:hover:bg-white/5'
      }`}
    >
      {label && <span className="text-stone-400">{label}</span>}
      <Grade review={reviews.get(n.id)} size={inline ? 13 : 15} />
      <span>{n.san}</span>
    </button>
  )

  /** "5." before a White move; "5…" before a Black one only where it isn't obvious whose move it is. */
  const label = (n: TreeNode, always: boolean) => (white(n) ? `${num(n)}.` : always ? `${num(n)}…` : undefined)

  /** A side branch from its first move, in one flowing line. */
  const branch = (id: string): ReactNode[] => {
    let n = node(id)
    const out: ReactNode[] = [move(n, true, label(n, true))]
    let afterBracket = false
    while (n.children.length) {
      const [main, ...alts] = n.children
      const m = node(main)
      out.push(move(m, true, label(m, afterBracket)))
      for (const a of alts) {
        out.push(
          <span key={`(${a}`} className="text-stone-400">
            (
          </span>,
          ...branch(a),
          <span key={`)${a}`} className="text-stone-400">
            )
          </span>,
        )
      }
      afterBracket = alts.length > 0
      n = m
    }
    return out
  }

  // The main line, two moves to a row, broken where a move has alternatives.
  const items: ReactNode[] = []
  let p = node(ROOT)
  let rowOpen = false
  while (p.children.length) {
    const [main, ...alts] = p.children
    const m = node(main)
    if (white(m)) {
      items.push(<Num key={`n${m.id}`} n={num(m)} />, move(m, false))
      rowOpen = true
    } else {
      if (!rowOpen) items.push(<Num key={`n${m.id}`} n={num(m)} />, <span key={`e${m.id}`} className="px-1.5 py-0.5 font-mono text-[13px] text-stone-400">…</span>)
      items.push(move(m, false))
      rowOpen = false
    }
    if (alts.length) {
      if (rowOpen) items.push(<span key={`f${m.id}`} />)
      rowOpen = false
      items.push(
        <div key={`v${m.id}`} className="col-span-3 my-1 ml-3 space-y-0.5 border-l-2 border-black/10 pl-2 dark:border-white/10">
          {alts.map((a) => (
            <div key={a} className="flex flex-wrap items-center gap-x-0.5 leading-6">
              {branch(a)}
            </div>
          ))}
        </div>,
      )
    }
    p = m
  }

  return <div className="grid grid-cols-[2.25rem_1fr_1fr] gap-y-0.5 text-sm">{items}</div>
}

function Num({ n }: { n: number }) {
  return <span className="py-0.5 pr-1 text-right font-mono text-[13px] text-stone-400">{n}.</span>
}

/** The move's grade, or a placeholder while it is being worked out. */
function Grade({ review, size }: { review?: MoveReview; size: number }) {
  if (review) return <ClassIcon cls={review.cls} size={size} />
  return <span className="shrink-0 animate-pulse rounded-full bg-black/10 dark:bg-white/15" style={{ width: size, height: size }} title="Grading this move…" />
}
