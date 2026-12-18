import { Chess } from 'chess.js'
import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { applyDeeperEval, parseGame, reviewGame, type ReviewProgress } from '../analysis/reviewGame'
import { useVariationReview } from '../analysis/variationReview'
import { whiteWin } from '../analysis/winChance'
import { loadBook } from '../openings/book'
import type { MoveClass, MoveReview } from '../analysis/types'
import { Board, type Promotion } from '../components/board/Board'
import { ClassIcon } from '../components/ClassIcon'
import { CLASS_META, classBadgeSvg } from '../components/classMeta'
import { EngineLines } from '../components/EngineLines'
import { EvalBar } from '../components/EvalBar'
import { EvalGraph } from '../components/EvalGraph'
import { HumanMoves } from '../components/HumanMoves'
import { MoveList } from '../components/MoveList'
import { MoveStrip } from '../components/MoveStrip'
import { ReviewSummary } from '../components/ReviewSummary'
import { LoadingQuip } from '../components/LoadingQuip'
import { moveQuip } from '../lib/quips'
import { CoachPanel } from '../components/CoachPanel'
import { boardContext, useBoardCoach, type CoachBoard } from '../coach/useBoardCoach'
import { gamePrompt } from '../coach/prompt'
import { ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, type LucideIcon } from 'lucide-react'
import { db, type AnalysisRecord, type GameRecord } from '../db/db'
import { useLiveAnalysis } from '../engine/manager'
import { getFullPool, getPool, releaseFullPool } from '../engine/pool'
import type { PositionEval } from '../engine/types'
import { parseClocks } from '../import/pgn'
import { colorName, legalDests, moveToUci, parseUci } from '../lib/chess'
import { formatEval, pct } from '../lib/format'
import { useSwipe } from '../lib/swipe'
import { useWakeLock } from '../lib/wakeLock'
import { track } from '../lib/analytics'
import { encodeShare, shareUrl } from '../share/share'
import { useSettings } from '../settings'
import { playSound, soundForSan } from '../theme/sound'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'

interface VarMove {
  uci: string
  san: string
  fen: string
  from: string
  to: string
}

/** A side line explored from a mainline position. */
interface Variation {
  basePly: number
  moves: VarMove[]
  idx: number // number of variation moves currently applied (0 = at base)
}

const NO_REVIEWS: MoveReview[] = []
const PROGRESS_MS = 250
const RETRY_CLASSES = new Set<MoveClass>(['mistake', 'miss', 'blunder'])
const SHOW_BETTER = new Set<MoveClass>(['inaccuracy', 'mistake', 'miss', 'blunder', 'good', 'excellent'])
/** The coach card's headline: "Nf3 is best", "Bxe7 is a blunder". */
const VERDICT: Record<MoveClass, string> = {
  brilliant: 'brilliant',
  great: 'great',
  best: 'best',
  excellent: 'excellent',
  good: 'good',
  book: 'a book move',
  forced: 'forced',
  inaccuracy: 'an inaccuracy',
  mistake: 'a mistake',
  miss: 'a miss',
  blunder: 'a blunder',
}

export default function ReviewPage() {
  const { id } = useParams()
  // null = looked up and missing; undefined = still loading.
  const game = useLiveQuery(async () => (id ? ((await db.games.get(decodeURIComponent(id))) ?? null) : null), [id])
  // Same here: the view decides on mount whether to start a review, so it must not
  // mount before this lookup is done, or it re-reviews (and overwrites) a reviewed game.
  const analysis = useLiveQuery(async () => (id ? ((await db.analyses.get(decodeURIComponent(id))) ?? null) : null), [id])

  if (game === undefined || analysis === undefined) return <div className="p-8 text-stone-500">Loading…</div>
  if (!game) {
    return (
      <div className="p-8">
        Game not found.{' '}
        <Link className="text-accent underline" to="/games">
          Back to games
        </Link>
      </div>
    )
  }
  return <ReviewView key={game.id} game={game} savedAnalysis={analysis ?? null} />
}

function ReviewView({ game, savedAnalysis }: { game: GameRecord; savedAnalysis: AnalysisRecord | null }) {
  const settings = useSettings()
  const parsed = useMemo(() => parseGame(game.pgn), [game.pgn])
  const clocks = useMemo(() => parseClocks(game.pgn), [game.pgn])
  const n = parsed.moves.length
  const sans = useMemo(() => parsed.moves.map((m) => m.san), [parsed])
  const startsWithBlack = parsed.startFen.split(' ')[1] === 'b'

  const [search] = useSearchParams()
  const [ply, setPly] = useState(() => Math.max(0, Math.min(n, Number(search.get('ply')) || 0)))
  const [variation, setVariation] = useState<Variation | null>(null)
  const [orientation, setOrientation] = useState<'white' | 'black'>(() =>
    search.get('o') === 'b' ? 'black' : search.get('o') === 'w' ? 'white' : (game.userColor ?? 'white'),
  )
  const [progress, setProgress] = useState<ReviewProgress | null>(null)
  const [partial, setPartial] = useState<PositionEval[]>([])
  const [error, setError] = useState<string | null>(null)
  const [liveOn, setLiveOn] = useState(true)
  const [humanPick, setHumanPick] = useState<{ fen: string; uci: string } | null>(null)
  const [tab, setTab] = useState<'review' | 'moves' | 'coach'>('review')
  const [retry, setRetry] = useState<{ queue: number[]; idx: number; state: 'ask' | 'wrong' | 'right' | 'shown' } | null>(null)
  const abort = useRef<AbortController | null>(null)

  const reviews: MoveReview[] | undefined = savedAnalysis?.moves
  const positions: PositionEval[] = savedAnalysis?.positions ?? partial
  const reviewing = progress !== null && !savedAnalysis
  // A review runs for a minute or more; don't let the phone dim and sleep through it.
  useWakeLock(reviewing)

  // ---- Run the review ----
  const startReview = useCallback(async () => {
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setError(null)
    setPartial([])
    setProgress({ done: 0, total: parsed.fens.length })
    try {
      const s = useSettings.getState()
      // Reviews run on a pool: several single-threaded engines, each on its own position, which
      // is far faster than one threaded engine at review depth (and is what the label benchmarks
      // run). The lite pool is shared with background reviews, which this one goes ahead of. The
      // full engine gets a smaller pool of its own, freed when the review ends.
      const lite = s.engine === 'lite' || s.engine === 'lite-single'
      const pool = lite ? getPool() : getFullPool()
      const engine = lite ? pool.urgentView() : pool
      // Positions finish several times a second, and each update redraws the page (eval graph,
      // eval bar, progress): pass them on a few times a second, so stepping through the moves
      // already evaluated stays smooth while the rest are worked on.
      let pending: { p: ReviewProgress; evals: PositionEval[] } | null = null
      let timer: ReturnType<typeof setTimeout> | undefined
      const flush = () => {
        timer = undefined
        if (!pending || ctrl.signal.aborted) return
        setProgress(pending.p)
        setPartial(pending.evals)
        pending = null
      }
      const result = await reviewGame(
        parsed,
        { engine, depth: s.reviewDepth, useCloud: s.useCloud, useTablebase: s.useTablebase, concurrency: pool.size },
        (p, evals) => {
          pending = { p, evals: [...evals] }
          timer ??= setTimeout(flush, PROGRESS_MS)
        },
        ctrl.signal,
      ).finally(() => clearTimeout(timer))
      if (ctrl.signal.aborted) return
      await db.analyses.put({
        gameId: game.id,
        engine: engine.flavor,
        depth: s.reviewDepth,
        createdAt: Date.now(),
        ...result,
      })
      track('game_reviewed', { platform: game.platform, engine: engine.flavor, depth: s.reviewDepth, moves: parsed.fens.length - 1 })
      playSound('notify')
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message)
    } finally {
      // Unless a new review has taken over the full pool, give its memory back.
      if (abort.current === ctrl) {
        setProgress(null)
        releaseFullPool()
      }
    }
  }, [game.id, parsed])

  useEffect(() => {
    if (!savedAnalysis) startReview()
    return () => abort.current?.abort()
    // Start once per game; re-running is explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id])

  // ---- Current position ----
  const varMove = variation && variation.idx > 0 ? variation.moves[variation.idx - 1] : null
  const fen = varMove ? varMove.fen : parsed.fens[variation ? variation.basePly : ply]
  const mainMove = !variation && ply > 0 ? parsed.moves[ply - 1] : null
  const mainReview = !variation && ply > 0 ? reviews?.[ply - 1] : undefined
  const chess = useMemo(() => new Chess(fen), [fen])
  const turnColor = chess.turn() === 'w' ? 'white' : 'black'

  const retryTarget = retry ? reviews?.[retry.queue[retry.idx] - 1] : undefined
  const live = useLiveAnalysis(fen, liveOn && !reviewing && retry === null)

  // Moves tried in a side line get rated like the game's own.
  const varReviews = useVariationReview(
    parsed,
    retry ? null : savedAnalysis,
    variation ? { basePly: variation.basePly, ucis: variation.moves.map((m) => m.uci) } : null,
  )
  const review = mainReview ?? (variation && variation.idx > 0 ? varReviews[variation.idx - 1] : undefined)
  // The move that led to the current position, in the game or in the side line.
  const shownMove = mainMove ?? varMove

  // Eval shown on the bar: live engine if running, else stored review eval.
  const storedEval = !variation ? positions[ply] : undefined
  const barScore = live.lines[0] ?? storedEval?.lines[0]

  // When the live engine has searched this position deeper than the review did and
  // prefers another move, its verdict replaces the saved one for the move played
  // from here, so the arrow and that move's label always agree.
  useEffect(() => {
    if (!savedAnalysis || variation || retry || ply >= parsed.moves.length || live.lines.length === 0) return
    let cancelled = false
    loadBook().then(() => {
      if (cancelled) return
      const updated = applyDeeperEval(parsed, savedAnalysis.positions, ply, live.lines, savedAnalysis.moves)
      if (updated) db.analyses.put({ ...savedAnalysis, ...updated })
    })
    return () => {
      cancelled = true
    }
  }, [savedAnalysis, variation, retry, ply, parsed, live.lines])

  // ---- Navigation ----
  const goto = useCallback(
    (p: number, sound = true) => {
      const target = Math.max(0, Math.min(n, p))
      setVariation(null)
      setPly(target)
      if (sound && target > 0 && target !== ply) playSound(soundForSan(parsed.moves[target - 1].san))
    },
    [n, ply, parsed.moves],
  )

  const step = useCallback(
    (dir: 1 | -1) => {
      if (variation) {
        const idx = variation.idx + dir
        if (idx < 0) return setVariation(null)
        if (idx > variation.moves.length) return
        setVariation({ ...variation, idx })
        if (dir === 1) playSound(soundForSan(variation.moves[idx - 1].san))
        return
      }
      goto(ply + dir)
    },
    [variation, ply, goto],
  )

  /** Play an engine line from the current position as a variation. */
  const playLine = useCallback((pv: string[]) => {
    const c = new Chess(fen)
    const base = variation ?? { basePly: ply, moves: [], idx: 0 }
    const moves = base.moves.slice(0, base.idx)
    for (const u of pv.slice(0, 12)) {
      try {
        const mv = c.move(parseUci(u))
        moves.push({ uci: u, san: mv.san, fen: c.fen(), from: mv.from, to: mv.to })
      } catch {
        break
      }
    }
    if (moves.length === base.idx) return
    setVariation({ basePly: base.basePly, moves, idx: base.idx + 1 })
    playSound(soundForSan(moves[base.idx].san))
  }, [fen, variation, ply])

  // Phones: swipe left for the next move, right for the previous one (as if paging through the game).
  const boardColumn = useRef<HTMLDivElement>(null)
  useSwipe(boardColumn, (dir) => step(dir === 'left' ? 1 : -1))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'ArrowUp' || e.key === 'Home') goto(0)
      else if (e.key === 'ArrowDown' || e.key === 'End') goto(n)
      else if (e.key === 'f') setOrientation((o) => (o === 'white' ? 'black' : 'white'))
      else if (e.key === ' ' && live.lines[0]) {
        e.preventDefault()
        playLine([live.lines[0].pv[0]])
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ---- User moves on the board ----
  const applyUserMove = (from: string, to: string, promotion?: Promotion) => {
    const c = new Chess(fen)
    let mv
    try {
      mv = c.move({ from, to, promotion: promotion ?? 'q' })
    } catch {
      playSound('error')
      return
    }
    const uci = moveToUci(mv)

    if (retry && retryTarget) {
      const pos = positions[retryTarget.ply - 1]
      const best = pos?.lines[0]
      const second = pos?.lines[1]
      const ok =
        uci === retryTarget.bestUci ||
        (second && second.move === uci && Math.abs((second.cp ?? 0) - (best?.cp ?? 0)) <= 30 && second.mate === best?.mate)
      if (ok) {
        playSound('correct')
        setVariation({ basePly: retryTarget.ply - 1, moves: [{ uci, san: mv.san, fen: c.fen(), from, to }], idx: 1 })
        setRetry({ ...retry, state: 'right' })
      } else {
        playSound('error')
        setRetry({ ...retry, state: 'wrong' })
        setVariation(null)
        setPly(retryTarget.ply - 1)
      }
      return
    }

    // Following the game move just advances the mainline.
    if (!variation && ply < n && moveToUci(parsed.moves[ply]) === uci) {
      goto(ply + 1)
      return
    }
    playSound(soundForSan(mv.san))
    const base = variation ?? { basePly: ply, moves: [], idx: 0 }
    const moves = [...base.moves.slice(0, base.idx), { uci, san: mv.san, fen: c.fen(), from, to }]
    setVariation({ basePly: base.basePly, moves, idx: moves.length })
  }

  // ---- Coach ----
  const thread = `game:${game.id}`
  const coachBoard = useRef<CoachBoard | null>(null)
  useEffect(() => {
    coachBoard.current = {
      game,
      parsed,
      reviews,
      summary: savedAnalysis?.summary,
      progress,
      positions,
      ply,
      fen,
      variation: variation ? { basePly: variation.basePly, sans: variation.moves.map((m) => m.san), idx: variation.idx } : null,
      liveLines: live.lines,
      goto: (p) => goto(p),
      showLine: (basePly, uci) => {
        const c = new Chess(parsed.fens[basePly])
        const moves: VarMove[] = []
        for (const u of uci) {
          const mv = c.move(parseUci(u))
          moves.push({ uci: u, san: mv.san, fen: c.fen(), from: mv.from, to: mv.to })
        }
        setPly(basePly)
        setVariation({ basePly, moves, idx: moves.length })
        playSound(soundForSan(moves[moves.length - 1].san))
      },
    }
  })
  const coachShapes = useBoardCoach(coachBoard, thread, game.id, { ply, fen, onVariation: !!variation, reviewed: !!reviews })
  const coachContext = () => (coachBoard.current ? boardContext(coachBoard.current) : '')
  const coachPrompt = () => (coachBoard.current ? gamePrompt(coachBoard.current) : '')
  const where = variation ? 'in this side line' : ply === 0 ? 'at the start' : `after ${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'} ${parsed.moves[ply - 1].san}`

  // ---- Retry mistakes ----
  const myColor = game.userColor ? (game.userColor === 'white' ? 'w' : 'b') : null
  const retryQueue = useMemo(
    () =>
      (reviews ?? [])
        .filter((r) => RETRY_CLASSES.has(r.cls) && (myColor ? r.color === myColor : true) && r.bestUci)
        .map((r) => r.ply),
    [reviews, myColor],
  )
  const startRetry = () => {
    if (retryQueue.length === 0) return
    setRetry({ queue: retryQueue, idx: 0, state: 'ask' })
    setVariation(null)
    setPly(retryQueue[0] - 1)
    setOrientation(colorName(reviews![retryQueue[0] - 1].color))
  }
  const nextRetry = () => {
    if (!retry) return
    const idx = retry.idx + 1
    if (idx >= retry.queue.length) {
      setRetry(null)
      setVariation(null)
      return
    }
    setRetry({ ...retry, idx, state: 'ask' })
    setVariation(null)
    setPly(retry.queue[idx] - 1)
  }

  // ---- Board decorations ----
  const lastMove: [string, string] | undefined = varMove
    ? [varMove.from, varMove.to]
    : variation && variation.basePly > 0
      ? [parsed.moves[variation.basePly - 1].from, parsed.moves[variation.basePly - 1].to]
      : mainMove
        ? [mainMove.from, mainMove.to]
        : undefined

  const shapes: DrawShape[] = []
  const highlights = new Map<string, string>()
  const showHuman = settings.humanMoves && retry === null
  // The arrow belongs to the position it was picked in; stepping on drops it.
  const hoverHuman = humanPick?.fen === fen ? humanPick.uci : null
  if (showHuman && hoverHuman) {
    const h = parseUci(hoverHuman)
    shapes.push({ orig: h.from as Key, dest: h.to as Key, brush: 'human' })
  }
  if (review && shownMove && !retry) {
    shapes.push({ orig: shownMove.to as Key, customSvg: { html: classBadgeSvg(review.cls), center: 'orig' } })
    highlights.set(shownMove.from, `cls-${review.cls}`)
    highlights.set(shownMove.to, `cls-${review.cls}`)
    if (SHOW_BETTER.has(review.cls) && review.bestUci && review.bestUci !== review.uci && settings.showBestArrow) {
      const b = parseUci(review.bestUci)
      shapes.push({ orig: b.from as Key, dest: b.to as Key, brush: 'good' })
    }
  }
  if (retry?.state === 'shown' && retryTarget?.bestUci) {
    const b = parseUci(retryTarget.bestUci)
    shapes.push({ orig: b.from as Key, dest: b.to as Key, brush: 'good' })
  }
  const arrowSource = live.lines.length ? live.lines : (storedEval?.lines ?? [])
  // The coach's drawings replace the engine arrow while they are up.
  if (coachShapes.length && !retry) shapes.push(...coachShapes)
  else if (settings.showBestArrow && !retry && arrowSource[0]?.pv?.[0]) {
    const b = parseUci(arrowSource[0].pv[0])
    shapes.push({ orig: b.from as Key, dest: b.to as Key, brush: 'best' })
  }

  const canMove = retry ? retry.state === 'ask' || retry.state === 'wrong' : true
  // Every legal move in the position: worth keeping while the page re-renders around it.
  const dests = useMemo(() => (canMove && !chess.isGameOver() ? legalDests(chess) : undefined), [chess, canMove])

  // ---- Clocks ----
  const clockAt = (color: 'w' | 'b') => {
    if (clocks.length === 0) return null
    const p = variation ? variation.basePly : ply
    const firstIdx = parsed.startFen.split(' ')[1] === color ? 0 : 1
    let last: number | null = null
    for (let i = firstIdx; i < Math.min(p, clocks.length); i += 2) last = clocks[i]
    return last
  }

  const retryPanel =
    retry && retryTarget ? (
      <RetryPanel
        target={retryTarget}
        state={retry.state}
        index={retry.idx}
        total={retry.queue.length}
        onShow={() => setRetry({ ...retry, state: 'shown' })}
        onNext={nextRetry}
        onExit={() => {
          setRetry(null)
          setVariation(null)
        }}
      />
    ) : null

  const whiteWins = useMemo(() => positions.map(whiteWin), [positions])
  const summary = savedAnalysis?.summary
  const topPlayer = orientation === 'white' ? 'b' : 'w'
  const bottomPlayer = orientation === 'white' ? 'w' : 'b'

  return (
    <div className="mx-auto grid max-w-[1400px] gap-4 px-1.5 py-3 sm:p-3 lg:grid-cols-[minmax(0,1fr)_400px] lg:p-5">
      {/* Board column */}
      <div ref={boardColumn} className="mx-auto w-full min-w-0 touch-pan-y touch-pinch-zoom" style={{ maxWidth: 'min(100%, calc(100dvh - 170px))' }}>
        <PlayerBar game={game} color={topPlayer} clock={clockAt(topPlayer)} accuracy={summary?.accuracy[colorName(topPlayer)]} />
        <div className="my-1.5 flex gap-[3px] sm:gap-2">
          <div className="flex">
            <EvalBar score={barScore} orientation={orientation} />
          </div>
          <div className="min-w-0 flex-1">
            <Board
              fen={fen}
              orientation={orientation}
              lastMove={lastMove}
              check={chess.inCheck()}
              turnColor={turnColor}
              dests={dests}
              onMove={applyUserMove}
              shapes={shapes}
              highlights={highlights}
            />
          </div>
        </div>
        <PlayerBar game={game} color={bottomPlayer} clock={clockAt(bottomPlayer)} accuracy={summary?.accuracy[colorName(bottomPlayer)]} />
        <div className="mt-1.5 lg:hidden">
          <MoveStrip
            sans={sans}
            reviews={reviews}
            ply={variation ? variation.basePly : ply}
            startsWithBlack={startsWithBlack}
            onSelect={goto}
          />
        </div>
        <div className="mt-2 flex lg:mt-3 items-center justify-center gap-1">
          <NavButton icon={ChevronsLeft} title="Start (↑)" onClick={() => goto(0)} />
          <NavButton icon={ChevronLeft} title="Back (←)" onClick={() => step(-1)} repeat />
          <NavButton icon={ChevronRight} title="Forward (→)" onClick={() => step(1)} repeat />
          <NavButton icon={ChevronsRight} title="End (↓)" onClick={() => goto(n)} />
          <NavButton icon={ArrowUpDown} title="Flip board (f)" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} />
        </div>
        {/* On a phone the panel is below the fold: keep the verdict on the move, or the retry prompt, next to the board. */}
        {retryPanel ? (
          <div className="mt-3 lg:hidden">{retryPanel}</div>
        ) : (
          review && (
            <div className="mt-3 lg:hidden">
              <CoachCard review={review} />
            </div>
          )
        )}
      </div>

      {/* Side panel */}
      <div className="card flex max-h-[calc(100dvh-60px-3.5rem-env(safe-area-inset-bottom))] min-h-[500px] flex-col overflow-hidden md:max-h-[calc(100dvh-60px)] lg:max-h-[calc(100dvh-110px)]">
        <div className="flex border-b border-black/5 dark:border-white/5">
          {(['review', 'moves', 'coach'] as const).map((t) => (
            <button
              key={t}
              onClick={() => {
                if (t === 'coach' && tab !== 'coach') track('coach_opened')
                setTab(t)
              }}
              className={`flex flex-1 items-center justify-center gap-1.5 py-2.5 text-sm font-semibold capitalize ${tab === t ? 'border-b-2 border-accent' : 'text-stone-500'}`}
            >
              {t === 'review' ? 'Game Review' : t === 'moves' ? 'Moves' : 'Coach'}
            </button>
          ))}
          <ShareButton game={game} analysis={savedAnalysis} ply={variation ? variation.basePly : ply} orientation={orientation} />
        </div>

        {tab === 'coach' ? (
          <CoachPanel thread={thread} context={coachContext} where={where} prompt={coachPrompt} />
        ) : (
        <>
        <div className="no-scrollbar flex-1 space-y-4 overflow-y-auto p-4">
          {reviewing && progress && (
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="font-medium">Analysing positions…</span>
                <span className="text-stone-500">
                  {progress.done}/{progress.total}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                <div
                  className="h-full origin-left bg-accent transition-transform"
                  style={{ transform: `scaleX(${progress.done / progress.total})` }}
                />
              </div>
              <LoadingQuip />
              <div className="text-xs text-stone-500">
                {settings.engine} · depth {settings.reviewDepth} · {settings.useCloud ? 'cloud evals on' : 'local only'}
              </div>
            </div>
          )}
          {error && (
            <div className="rounded-md bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">
              {error}{' '}
              <button className="underline" onClick={startReview}>
                Retry
              </button>
            </div>
          )}

          {whiteWins.length > 1 && (
            <EvalGraph whiteWin={whiteWins} moves={reviews ?? NO_REVIEWS} ply={variation ? variation.basePly : ply} onSelect={goto} />
          )}

          {retryPanel ? (
            <div className="hidden lg:block">{retryPanel}</div>
          ) : (
            <>
              {review && (
                <div className="hidden lg:block">
                  <CoachCard review={review} />
                </div>
              )}
              {tab === 'review' && summary && ply === 0 && !variation && (
                <ReviewSummary
                  game={game}
                  summary={summary}
                  moves={savedAnalysis?.moves ?? []}
                  onKeyMoment={goto}
                  onRetry={startRetry}
                  retryCount={retryQueue.length}
                />
              )}
              {tab === 'review' && summary && (ply > 0 || variation) && (
                <div className="flex gap-2">
                  <button className="btn-ghost flex-1" onClick={() => goto(0)}>
                    Summary
                  </button>
                  {retryQueue.length > 0 && (
                    <button className="btn-ghost flex-1" onClick={startRetry}>
                      Retry mistakes ({retryQueue.length})
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {variation && (
            <div className="rounded-md bg-black/5 p-2 text-sm dark:bg-white/5">
              <div className="mb-1 flex items-center justify-between text-xs text-stone-500">
                <span>Exploring a variation</span>
                <button className="underline" onClick={() => setVariation(null)}>
                  Back to game
                </button>
              </div>
              <div className="flex flex-wrap gap-1 font-mono text-[13px]">
                {variation.moves.map((m, i) => (
                  <button
                    key={i}
                    onClick={() => setVariation({ ...variation, idx: i + 1 })}
                    className={`flex items-center gap-1 rounded px-1 ${i + 1 === variation.idx ? 'bg-accent/30' : ''}`}
                  >
                    {varReviews[i] ? (
                      <ClassIcon cls={varReviews[i]!.cls} size={14} />
                    ) : (
                      savedAnalysis &&
                      !retry && <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-black/10 dark:bg-white/15" title="Rating this move…" />
                    )}
                    {m.san}
                  </button>
                ))}
              </div>
            </div>
          )}

          {(tab === 'moves' || (summary && (ply > 0 || variation))) && (
            <MoveList
              sans={sans}
              reviews={reviews}
              ply={variation ? variation.basePly : ply}
              startsWithBlack={startsWithBlack}
              onSelect={goto}
            />
          )}
          {tab === 'review' && !summary && !reviewing && !error && (
            <button className="btn-primary w-full" onClick={startReview}>
              Start review
            </button>
          )}
        </div>

        {/* Engine panel */}
        <div className="border-t border-black/5 p-3 dark:border-white/5">
          <div className="mb-1 flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={liveOn} onChange={(e) => setLiveOn(e.target.checked)} />
              Live engine
            </label>
            {storedEval && !live.lines.length && (
              <span className="text-xs text-stone-500">
                review eval {formatEval(storedEval.lines[0])} ({storedEval.source})
              </span>
            )}
          </div>
          {liveOn && !reviewing && retry === null && (
            <EngineLines fen={fen} lines={live.lines} depth={live.depth} running={live.running} onPlayLine={playLine} />
          )}
          {live.error && <div className="text-xs text-red-500">{live.error}</div>}
          {reviewing && <div className="text-xs text-stone-500">Live engine pauses while the review runs.</div>}
          <label className="mt-2 flex items-center gap-2 text-xs font-medium" title="Maia-3 predicts what players of a given rating would play">
            <input type="checkbox" checked={settings.humanMoves} onChange={(e) => settings.set({ humanMoves: e.target.checked })} />
            Human moves (Maia)
          </label>
          {showHuman && (
            <div className="mt-1">
              <HumanMoves
                fen={fen}
                ratings={{ w: game.white.rating, b: game.black.rating }}
                engineBest={live.lines[0]?.pv[0] ?? (!variation ? positions[ply]?.lines[0]?.move : undefined)}
                nextPlayed={!variation && parsed.moves[ply] ? moveToUci(parsed.moves[ply]) : undefined}
                last={
                  mainMove
                    ? {
                        fenBefore: mainMove.before,
                        uci: moveToUci(mainMove),
                        san: mainMove.san,
                        cls: review?.cls,
                        bestUci: review?.bestUci,
                        bestSan: review?.bestSan,
                      }
                    : undefined
                }
                selected={hoverHuman}
                onHover={(uci) => setHumanPick(uci ? { fen, uci } : null)}
              />
            </div>
          )}
        </div>
        </>
        )}
      </div>
    </div>
  )
}

/** With `repeat`, holding the button keeps stepping (after a short pause), like holding an arrow key. */
function NavButton(props: { icon: LucideIcon; title: string; onClick: () => void; repeat?: boolean }) {
  const onClick = useRef(props.onClick)
  useEffect(() => {
    onClick.current = props.onClick
  })
  const timer = useRef<{ delay?: ReturnType<typeof setTimeout>; tick?: ReturnType<typeof setInterval>; fired: boolean }>({ fired: false })
  const stop = () => {
    clearTimeout(timer.current.delay)
    clearInterval(timer.current.tick)
  }
  useEffect(() => stop, [])
  const Icon = props.icon
  return (
    <button
      className="btn-ghost h-11 flex-1 select-none sm:h-10 sm:w-14 sm:flex-none"
      title={props.title}
      aria-label={props.title}
      onPointerDown={(e) => {
        if (!props.repeat || e.button !== 0) return
        stop()
        timer.current.fired = false
        timer.current.delay = setTimeout(() => {
          timer.current.fired = true
          onClick.current()
          timer.current.tick = setInterval(() => onClick.current(), 110)
        }, 350)
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => props.repeat && e.preventDefault()}
      onClick={() => {
        // A hold already stepped; the click that ends it shouldn't step once more.
        if (timer.current.fired) timer.current.fired = false
        else props.onClick()
      }}
    >
      <Icon size={22} aria-hidden />
    </button>
  )
}

function formatClock(s: number) {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = Math.floor(s % 60)
  const tenths = s < 20 ? `.${Math.floor((s * 10) % 10)}` : ''
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}${tenths}`
}

function PlayerBar(props: { game: GameRecord; color: 'w' | 'b'; clock: number | null; accuracy?: number | null }) {
  const p = props.color === 'w' ? props.game.white : props.game.black
  const isUser = props.game.userColor === colorName(props.color)
  return (
    <div className="flex items-center justify-between gap-2 px-1 text-sm">
      <div className="flex min-w-0 items-center gap-2">
        <span className={`h-4 w-4 shrink-0 rounded-sm ring-1 ring-black/20 ${props.color === 'w' ? 'bg-white' : 'bg-stone-800'}`} />
        <span className={`truncate font-semibold ${isUser ? 'text-accent' : ''}`}>{p.name}</span>
        {p.rating && <span className="text-stone-500">({p.rating})</span>}
        {props.accuracy != null && <span className="chip bg-black/5 dark:bg-white/10">{pct(props.accuracy)}%</span>}
      </div>
      {props.clock !== null && (
        <span className="rounded bg-black/5 px-2 py-0.5 font-mono text-sm tabular-nums dark:bg-white/10">{formatClock(props.clock)}</span>
      )}
    </div>
  )
}

function CoachCard({ review }: { review: MoveReview }) {
  const meta = CLASS_META[review.cls]
  const quip = moveQuip(review.cls, `${review.ply}${review.san}${review.fenBefore}`)
  return (
    <div className="flex gap-3 rounded-lg p-3" style={{ background: `${meta.color}22` }}>
      <ClassIcon cls={review.cls} size={28} />
      <div className="min-w-0 text-sm">
        <div className="font-semibold" style={{ color: meta.color }}>
          {review.san} is {VERDICT[review.cls]}
        </div>
        <div className="text-stone-600 dark:text-stone-300">{review.coach}</div>
        {quip && <div className="mt-1 text-xs italic text-stone-500">{quip}</div>}
      </div>
    </div>
  )
}

function ShareButton(props: { game: GameRecord; analysis: AnalysisRecord | null; ply: number; orientation: 'white' | 'black' }) {
  const [link, setLink] = useState<{ url: string; copied: boolean } | null>(null)
  const share = async () => {
    const { game, analysis } = props
    const fragment = await encodeShare({
      pgn: game.pgn,
      positions: analysis?.positions,
      depth: analysis?.depth,
      ply: props.ply,
      orientation: props.orientation,
    })
    const url = shareUrl(window.location.origin, fragment)
    // Phones: the system share sheet (Messages, WhatsApp, …). Desktop browsers mostly fall through to the copy box.
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ url, title: `${game.white.name} vs ${game.black.name} · Eloholic review` })
        return
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
      }
    }
    let copied = false
    try {
      await navigator.clipboard.writeText(url)
      copied = true
    } catch {
      // Clipboard blocked (permissions, insecure context): the link is shown below to copy by hand.
    }
    setLink({ url, copied })
  }
  return (
    <div className="relative">
      <button className="h-full px-3 text-sm font-semibold text-stone-500 hover:text-stone-900 dark:hover:text-stone-100" onClick={share} title="Share this review">
        Share
      </button>
      {link && (
        <div className="absolute right-2 top-full z-20 mt-1 w-[min(20rem,calc(100vw-1.5rem))] space-y-2 rounded-lg bg-white p-3 text-sm shadow-lg ring-1 ring-black/10 dark:bg-[#2b2926] dark:ring-white/10">
          <div className="flex items-center justify-between">
            <span className="font-semibold">{link.copied ? 'Link copied' : 'Share link'}</span>
            <button className="text-stone-500" onClick={() => setLink(null)} aria-label="Close">
              ✕
            </button>
          </div>
          <input
            className="input w-full font-mono text-xs"
            readOnly
            value={link.url}
            data-testid="share-url"
            onFocus={(e) => e.currentTarget.select()}
          />
          <p className="text-xs text-stone-500">
            {props.analysis
              ? 'The game and its review are inside the link. Nothing is uploaded anywhere.'
              : 'The review is still running, so this link has the game only. The recipient’s browser will analyse it.'}
          </p>
        </div>
      )}
    </div>
  )
}

function RetryPanel(props: {
  target: MoveReview
  state: 'ask' | 'wrong' | 'right' | 'shown'
  index: number
  total: number
  onShow: () => void
  onNext: () => void
  onExit: () => void
}) {
  const { target, state } = props
  return (
    <div className="space-y-3 rounded-lg bg-black/5 p-4 dark:bg-white/5">
      <div className="flex items-center justify-between text-xs text-stone-500">
        <span>
          Retry {props.index + 1} / {props.total}
        </span>
        <button className="underline" onClick={props.onExit}>
          Exit
        </button>
      </div>
      {state === 'ask' && (
        <div className="text-sm">
          You played <b>{target.san}</b> here ({CLASS_META[target.cls].label.toLowerCase()}). Find a better move for{' '}
          {colorName(target.color)}.
        </div>
      )}
      {state === 'wrong' && <div className="text-sm font-semibold text-[#ca3431]">Not quite. Try again.</div>}
      {state === 'right' && <div className="text-sm font-semibold text-[#81b64c]">Correct! {target.bestSan} was the move.</div>}
      {state === 'shown' && (
        <div className="text-sm">
          The best move was <b>{target.bestSan}</b>.
        </div>
      )}
      <div className="flex gap-2">
        {(state === 'ask' || state === 'wrong') && (
          <button className="btn-ghost flex-1" onClick={props.onShow}>
            Show answer
          </button>
        )}
        <button className="btn-primary flex-1" onClick={props.onNext}>
          {props.index + 1 >= props.total ? 'Finish' : 'Next'}
        </button>
      </div>
    </div>
  )
}
