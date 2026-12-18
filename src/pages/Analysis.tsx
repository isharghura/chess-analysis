import { Chess } from 'chess.js'
import { ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { gameAccuracy } from '../analysis/accuracy'
import { useLineReview } from '../analysis/lineReview'
import { whiteWin } from '../analysis/winChance'
import type { MoveReview } from '../analysis/types'
import { Board, type Promotion } from '../components/board/Board'
import { CoachCard, SHOW_BETTER } from '../components/CoachCard'
import { classBadgeSvg } from '../components/classMeta'
import { EngineLines } from '../components/EngineLines'
import { EvalBar } from '../components/EvalBar'
import { EvalGraph } from '../components/EvalGraph'
import { MoveList } from '../components/MoveList'
import { MoveStrip } from '../components/MoveStrip'
import { NavButton } from '../components/NavButton'
import { useLiveAnalysis } from '../engine/manager'
import { legalDests, moveToUci, parseUci, START_FEN } from '../lib/chess'
import { formatEval, pct } from '../lib/format'
import { useSwipe } from '../lib/swipe'
import { useSettings } from '../settings'
import { playSound, soundForSan } from '../theme/sound'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'

interface LineMove {
  uci: string
  san: string
  fen: string
  from: string
  to: string
}

/** Play `ucis` from `fen`, stopping at the first move that isn't legal. */
function playLine(fen: string, ucis: string[]): LineMove[] {
  const c = new Chess(fen)
  const out: LineMove[] = []
  for (const u of ucis) {
    try {
      const mv = c.move(parseUci(u))
      out.push({ uci: u, san: mv.san, fen: c.fen(), from: mv.from, to: mv.to })
    } catch {
      break
    }
  }
  return out
}

function validFen(fen: string): boolean {
  try {
    new Chess(fen)
    return true
  } catch {
    return false
  }
}

/** A pasted FEN or PGN, as a start position and moves; null if it is neither. */
function parsePasted(text: string): { fen: string; ucis: string[] } | null {
  const t = text.trim()
  if (!t) return null
  if (validFen(t)) return { fen: t, ucis: [] }
  try {
    const c = new Chess()
    c.loadPgn(t, { strict: false })
    const moves = c.history({ verbose: true })
    if (moves.length === 0) return null
    return { fen: moves[0].before, ucis: moves.map(moveToUci) }
  } catch {
    return null
  }
}

/**
 * A free board: set up any position, play moves for both sides, and each move is
 * graded the way a reviewed game's moves are. The position and moves live in the
 * URL, so a refresh keeps them and the link can be shared.
 */
export default function AnalysisPage() {
  const [search, setSearch] = useSearchParams()
  const [startFen, setStartFen] = useState(() => {
    const f = search.get('fen')
    return f && validFen(f) ? f : START_FEN
  })
  const [moves, setMoves] = useState<LineMove[]>(() => playLine(startFen, (search.get('moves') ?? '').split(/[ ,]+/).filter(Boolean)))
  const [ply, setPly] = useState(() => moves.length)
  const [orientation, setOrientation] = useState<'white' | 'black'>(() =>
    search.get('o') === 'b' ? 'black' : search.get('o') === 'w' ? 'white' : startFen.split(' ')[1] === 'b' ? 'black' : 'white',
  )
  const [liveOn, setLiveOn] = useState(true)
  const [paste, setPaste] = useState('')
  const [pasteError, setPasteError] = useState(false)
  const showBestArrow = useSettings((s) => s.showBestArrow)

  // Keep the URL in step, without adding a history entry per move.
  useEffect(() => {
    const next = new URLSearchParams()
    if (startFen !== START_FEN) next.set('fen', startFen)
    if (moves.length) next.set('moves', moves.map((m) => m.uci).join(','))
    if (orientation === 'black') next.set('o', 'b')
    if (next.toString() !== search.toString()) setSearch(next, { replace: true })
  }, [startFen, moves, orientation, search, setSearch])

  const ucis = useMemo(() => moves.map((m) => m.uci), [moves])
  const { reviews, positions } = useLineReview(startFen, ucis)

  const fen = ply === 0 ? startFen : moves[ply - 1].fen
  const shownMove = ply > 0 ? moves[ply - 1] : null
  const review = ply > 0 ? reviews[ply - 1] : undefined
  const chess = useMemo(() => new Chess(fen), [fen])
  const live = useLiveAnalysis(fen, liveOn)
  const storedEval = positions[ply]
  const barScore = live.lines[0] ?? storedEval?.lines[0]

  // ---- Navigation ----
  const goto = useCallback(
    (p: number, sound = true) => {
      const target = Math.max(0, Math.min(moves.length, p))
      setPly(target)
      if (sound && target > 0 && target !== ply) playSound(soundForSan(moves[target - 1].san))
    },
    [moves, ply],
  )
  const step = useCallback((dir: 1 | -1) => goto(ply + dir), [goto, ply])

  /** Play moves from the current position: they replace whatever followed it. */
  const extend = useCallback(
    (line: string[]) => {
      // Following the line already there just steps forward.
      if (line.length === 1 && moves[ply]?.uci === line[0]) return goto(ply + 1)
      const added = playLine(fen, line)
      if (added.length === 0) return
      setMoves([...moves.slice(0, ply), ...added])
      setPly(ply + 1)
      playSound(soundForSan(added[0].san))
    },
    [moves, ply, fen, goto],
  )

  const onMove = (from: string, to: string, promotion?: Promotion) => {
    const c = new Chess(fen)
    try {
      extend([moveToUci(c.move({ from, to, promotion: promotion ?? 'q' }))])
    } catch {
      playSound('error')
    }
  }

  const boardColumn = useRef<HTMLDivElement>(null)
  useSwipe(boardColumn, (dir) => step(dir === 'left' ? 1 : -1))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'ArrowUp' || e.key === 'Home') goto(0)
      else if (e.key === 'ArrowDown' || e.key === 'End') goto(moves.length)
      else if (e.key === 'f') setOrientation((o) => (o === 'white' ? 'black' : 'white'))
      else if (e.key === ' ' && live.lines[0]) extend([live.lines[0].pv[0]])
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const load = () => {
    const got = parsePasted(paste)
    if (!got) return setPasteError(true)
    setPasteError(false)
    setPaste('')
    setStartFen(got.fen)
    const line = playLine(got.fen, got.ucis)
    setMoves(line)
    setPly(line.length)
    setOrientation(got.fen.split(' ')[1] === 'b' && line.length === 0 ? 'black' : 'white')
  }
  const reset = () => {
    setStartFen(START_FEN)
    setMoves([])
    setPly(0)
    setOrientation('white')
  }

  // ---- Board decorations ----
  const shapes: DrawShape[] = []
  const highlights = new Map<string, string>()
  if (review && shownMove) {
    shapes.push({ orig: shownMove.to as Key, customSvg: { html: classBadgeSvg(review.cls), center: 'orig' } })
    highlights.set(shownMove.from, `cls-${review.cls}`)
    highlights.set(shownMove.to, `cls-${review.cls}`)
    if (SHOW_BETTER.has(review.cls) && review.bestUci && review.bestUci !== review.uci && showBestArrow) {
      const b = parseUci(review.bestUci)
      shapes.push({ orig: b.from as Key, dest: b.to as Key, brush: 'good' })
    }
  }
  const arrow = live.lines[0]?.pv?.[0] ?? storedEval?.lines[0]?.move
  if (showBestArrow && arrow) {
    const b = parseUci(arrow)
    shapes.push({ orig: b.from as Key, dest: b.to as Key, brush: 'best' })
  }
  const dests = useMemo(() => (chess.isGameOver() ? undefined : legalDests(chess)), [chess])

  // ---- Grades ----
  const sans = useMemo(() => moves.map((m) => m.san), [moves])
  const startsWithBlack = startFen.split(' ')[1] === 'b'
  // The eval graph runs as far as the positions evaluated so far.
  const whiteWins = useMemo(() => {
    const out: number[] = []
    for (const p of positions) {
      if (!p) break
      out.push(whiteWin(p))
    }
    return out
  }, [positions])
  const allGraded = moves.length > 0 && reviews.every(Boolean)
  const accuracy = allGraded ? gameAccuracy(whiteWins, !startsWithBlack) : null
  const pending = shownMove && !review

  return (
    <div className="mx-auto grid max-w-[1400px] gap-4 px-1.5 py-3 sm:p-3 lg:grid-cols-[minmax(0,1fr)_400px] lg:p-5">
      {/* Board column */}
      <div ref={boardColumn} className="mx-auto w-full min-w-0 touch-pan-y touch-pinch-zoom" style={{ maxWidth: 'min(100%, calc(100dvh - 170px))' }}>
        <SideBar color={orientation === 'white' ? 'black' : 'white'} accuracy={accuracy} />
        <div className="my-1.5 flex gap-[3px] sm:gap-2">
          <div className="flex">
            <EvalBar score={barScore} orientation={orientation} />
          </div>
          <div className="min-w-0 flex-1">
            <Board
              fen={fen}
              orientation={orientation}
              lastMove={shownMove ? [shownMove.from, shownMove.to] : undefined}
              check={chess.inCheck()}
              turnColor={chess.turn() === 'w' ? 'white' : 'black'}
              dests={dests}
              onMove={onMove}
              shapes={shapes}
              highlights={highlights}
            />
          </div>
        </div>
        <SideBar color={orientation} accuracy={accuracy} />
        {moves.length > 0 && (
          <div className="mt-1.5 lg:hidden">
            <MoveStrip sans={sans} reviews={reviews} ply={ply} startsWithBlack={startsWithBlack} onSelect={goto} />
          </div>
        )}
        <div className="mt-2 flex items-center justify-center gap-1 lg:mt-3">
          <NavButton icon={ChevronsLeft} title="Start (↑)" onClick={() => goto(0)} />
          <NavButton icon={ChevronLeft} title="Back (←)" onClick={() => step(-1)} repeat />
          <NavButton icon={ChevronRight} title="Forward (→)" onClick={() => step(1)} repeat />
          <NavButton icon={ChevronsRight} title="End (↓)" onClick={() => goto(moves.length)} />
          <NavButton icon={ArrowUpDown} title="Flip board (f)" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} />
        </div>
        <div className="mt-3 lg:hidden">
          <Verdict review={review} pending={!!pending} />
        </div>
      </div>

      {/* Side panel */}
      <div className="card flex max-h-[calc(100dvh-60px-3.5rem-env(safe-area-inset-bottom))] min-h-[500px] flex-col overflow-hidden md:max-h-[calc(100dvh-60px)] lg:max-h-[calc(100dvh-110px)]">
        <div className="flex items-center border-b border-black/5 px-4 py-2.5 dark:border-white/5">
          <h1 className="mr-auto font-display text-lg font-semibold">Analysis board</h1>
          <button className="text-sm font-semibold text-stone-500 hover:text-stone-900 dark:hover:text-stone-100" onClick={reset}>
            New board
          </button>
        </div>

        <div className="no-scrollbar flex-1 space-y-4 overflow-y-auto p-4">
          {moves.length === 0 && (
            <p className="text-sm text-stone-500">
              Play moves for either side and each one gets graded, the same way a reviewed game is. Or paste a position or a game below.
            </p>
          )}
          {whiteWins.length > 1 && <EvalGraph whiteWin={whiteWins} moves={reviews.filter(Boolean) as MoveReview[]} ply={ply} onSelect={goto} />}
          <div className="hidden lg:block">
            <Verdict review={review} pending={!!pending} />
          </div>
          {moves.length > 0 && <MoveList sans={sans} reviews={reviews} ply={ply} startsWithBlack={startsWithBlack} onSelect={goto} />}

          <div className="space-y-2">
            <textarea
              className="input h-20 w-full resize-none font-mono text-xs"
              placeholder="Paste a FEN or PGN"
              value={paste}
              onChange={(e) => {
                setPaste(e.target.value)
                setPasteError(false)
              }}
            />
            <div className="flex items-center gap-2">
              <button className="btn-ghost" onClick={load} disabled={!paste.trim()}>
                Load
              </button>
              {pasteError && <span className="text-xs text-red-600 dark:text-red-400">That isn't a FEN or a PGN this board can read.</span>}
            </div>
          </div>
        </div>

        {/* Engine panel */}
        <div className="border-t border-black/5 p-3 dark:border-white/5">
          <div className="mb-1 flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={liveOn} onChange={(e) => setLiveOn(e.target.checked)} />
              Live engine
            </label>
            {storedEval && !live.lines.length && <span className="text-xs text-stone-500">eval {formatEval(storedEval.lines[0])}</span>}
          </div>
          {liveOn && <EngineLines fen={fen} lines={live.lines} depth={live.depth} running={live.running} onPlayLine={(pv) => extend(pv.slice(0, 12))} />}
          {live.error && <div className="text-xs text-red-500">{live.error}</div>}
        </div>
      </div>
    </div>
  )
}

function SideBar(props: { color: 'white' | 'black'; accuracy: { white: number | null; black: number | null } | null }) {
  const acc = props.accuracy?.[props.color]
  return (
    <div className="flex items-center gap-2 px-1 text-sm">
      <span className={`h-4 w-4 shrink-0 rounded-sm ring-1 ring-black/20 ${props.color === 'white' ? 'bg-white' : 'bg-stone-800'}`} />
      <span className="font-semibold capitalize">{props.color}</span>
      {acc != null && <span className="chip bg-black/5 dark:bg-white/10">{pct(acc)}%</span>}
    </div>
  )
}

function Verdict(props: { review?: MoveReview; pending: boolean }) {
  if (props.review) return <CoachCard review={props.review} />
  if (!props.pending) return null
  return (
    <div className="flex items-center gap-3 rounded-lg bg-black/5 p-3 text-sm text-stone-500 dark:bg-white/5">
      <span className="h-7 w-7 shrink-0 animate-pulse rounded-full bg-black/10 dark:bg-white/15" />
      Grading this move…
    </div>
  )
}
