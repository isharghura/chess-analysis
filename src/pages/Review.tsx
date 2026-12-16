import { Chess } from 'chess.js'
import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { parseGame, reviewGame, whiteWin, type ReviewProgress } from '../analysis/reviewGame'
import type { MoveClass, MoveReview } from '../analysis/types'
import { Board, type Promotion } from '../components/board/Board'
import { ClassIcon } from '../components/ClassIcon'
import { CLASS_META, classBadgeSvg } from '../components/classMeta'
import { EngineLines } from '../components/EngineLines'
import { EvalBar } from '../components/EvalBar'
import { EvalGraph } from '../components/EvalGraph'
import { HumanMoves } from '../components/HumanMoves'
import { MoveList } from '../components/MoveList'
import { db, type AnalysisRecord, type GameRecord } from '../db/db'
import { getEngine, useLiveAnalysis } from '../engine/manager'
import type { PositionEval } from '../engine/types'
import { parseClocks } from '../import/pgn'
import { colorName, legalDests, moveToUci, parseUci } from '../lib/chess'
import { formatDate, formatEval, pct } from '../lib/format'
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

const RETRY_CLASSES = new Set<MoveClass>(['mistake', 'miss', 'blunder'])
const SHOW_BETTER = new Set<MoveClass>(['inaccuracy', 'mistake', 'miss', 'blunder', 'good', 'excellent'])

export default function ReviewPage() {
  const { id } = useParams()
  // null = looked up and missing; undefined = still loading.
  const game = useLiveQuery(async () => (id ? ((await db.games.get(decodeURIComponent(id))) ?? null) : null), [id])
  const analysis = useLiveQuery(() => (id ? db.analyses.get(decodeURIComponent(id)) : undefined), [id])

  if (game === undefined) return <div className="p-8 text-stone-500">Loading…</div>
  if (!game) {
    return (
      <div className="p-8">
        Game not found.{' '}
        <Link className="text-[#81b64c] underline" to="/games">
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
  const [hoverHuman, setHoverHuman] = useState<string | null>(null)
  const [tab, setTab] = useState<'review' | 'moves'>('review')
  const [retry, setRetry] = useState<{ queue: number[]; idx: number; state: 'ask' | 'wrong' | 'right' | 'shown' } | null>(null)
  const abort = useRef<AbortController | null>(null)

  const reviews: MoveReview[] | undefined = savedAnalysis?.moves
  const positions: PositionEval[] = savedAnalysis?.positions ?? partial
  const reviewing = progress !== null && !savedAnalysis

  // ---- Run the review ----
  const startReview = useCallback(async () => {
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setError(null)
    setPartial([])
    setProgress({ done: 0, total: parsed.fens.length })
    try {
      const engine = getEngine('review')
      const s = useSettings.getState()
      const result = await reviewGame(
        parsed,
        { engine, depth: s.reviewDepth, useCloud: s.useCloud, useTablebase: s.useTablebase },
        (p, evals) => {
          if (ctrl.signal.aborted) return
          setProgress(p)
          setPartial([...evals])
        },
        ctrl.signal,
      )
      if (ctrl.signal.aborted) return
      await db.analyses.put({
        gameId: game.id,
        engine: engine.flavor,
        depth: s.reviewDepth,
        createdAt: Date.now(),
        ...result,
      })
      playSound('notify')
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message)
    } finally {
      if (abort.current === ctrl) setProgress(null)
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
  const review = !variation && ply > 0 ? reviews?.[ply - 1] : undefined
  const chess = useMemo(() => new Chess(fen), [fen])
  const turnColor = chess.turn() === 'w' ? 'white' : 'black'

  const retryTarget = retry ? reviews?.[retry.queue[retry.idx] - 1] : undefined
  const live = useLiveAnalysis(fen, liveOn && !reviewing && retry === null)

  // Eval shown on the bar: live engine if running, else stored review eval.
  const storedEval = !variation ? positions[ply] : undefined
  const barScore = live.lines[0] ?? storedEval?.lines[0]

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

  /** Play an engine line from the current position as a variation. */
  function playLine(pv: string[]) {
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
  }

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
  if (showHuman && hoverHuman) {
    const h = parseUci(hoverHuman)
    shapes.push({ orig: h.from as Key, dest: h.to as Key, brush: 'human' })
  }
  if (review && mainMove && !retry) {
    shapes.push({ orig: mainMove.to as Key, customSvg: { html: classBadgeSvg(review.cls), center: 'orig' } })
    highlights.set(mainMove.from, `cls-${review.cls}`)
    highlights.set(mainMove.to, `cls-${review.cls}`)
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
  if (settings.showBestArrow && !retry && arrowSource[0]?.pv?.[0]) {
    const b = parseUci(arrowSource[0].pv[0])
    shapes.push({ orig: b.from as Key, dest: b.to as Key, brush: 'best' })
  }

  const canMove = retry ? retry.state === 'ask' || retry.state === 'wrong' : true
  const dests = canMove && !chess.isGameOver() ? legalDests(chess) : undefined

  // ---- Clocks ----
  const clockAt = (color: 'w' | 'b') => {
    if (clocks.length === 0) return null
    const p = variation ? variation.basePly : ply
    const firstIdx = parsed.startFen.split(' ')[1] === color ? 0 : 1
    let last: number | null = null
    for (let i = firstIdx; i < Math.min(p, clocks.length); i += 2) last = clocks[i]
    return last
  }

  const whiteWins = positions.map(whiteWin)
  const summary = savedAnalysis?.summary
  const topPlayer = orientation === 'white' ? 'b' : 'w'
  const bottomPlayer = orientation === 'white' ? 'w' : 'b'

  return (
    <div className="mx-auto grid max-w-[1400px] gap-4 p-3 lg:grid-cols-[minmax(0,1fr)_400px] lg:p-5">
      {/* Board column */}
      <div className="mx-auto w-full" style={{ maxWidth: 'min(100%, calc(100vh - 170px))' }}>
        <PlayerBar game={game} color={topPlayer} clock={clockAt(topPlayer)} accuracy={summary?.accuracy[colorName(topPlayer)]} />
        <div className="my-1.5 flex gap-2">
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
        <div className="mt-3 flex items-center justify-center gap-1">
          <NavButton label="⏮" title="Start (↑)" onClick={() => goto(0)} />
          <NavButton label="◀" title="Back (←)" onClick={() => step(-1)} />
          <NavButton label="▶" title="Forward (→)" onClick={() => step(1)} />
          <NavButton label="⏭" title="End (↓)" onClick={() => goto(n)} />
          <NavButton label="⇅" title="Flip board (f)" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} />
        </div>
      </div>

      {/* Side panel */}
      <div className="card flex max-h-[calc(100vh-110px)] min-h-[500px] flex-col overflow-hidden">
        <div className="flex border-b border-black/5 dark:border-white/5">
          {(['review', 'moves'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 py-2.5 text-sm font-semibold capitalize ${tab === t ? 'border-b-2 border-[#81b64c]' : 'text-stone-500'}`}
            >
              {t === 'review' ? 'Game Review' : 'Moves'}
            </button>
          ))}
          <ShareButton game={game} analysis={savedAnalysis} ply={variation ? variation.basePly : ply} orientation={orientation} />
        </div>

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
                <div className="h-full bg-[#81b64c] transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
              </div>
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
            <EvalGraph whiteWin={whiteWins} moves={reviews ?? []} ply={variation ? variation.basePly : ply} onSelect={(p) => goto(p)} />
          )}

          {retry && retryTarget ? (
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
          ) : (
            <>
              {review && <CoachCard review={review} />}
              {tab === 'review' && summary && ply === 0 && !variation && (
                <Summary game={game} summary={summary} onKeyMoment={goto} onRetry={startRetry} retryCount={retryQueue.length} />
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
                    className={`rounded px-1 ${i + 1 === variation.idx ? 'bg-[#81b64c]/30' : ''}`}
                  >
                    {m.san}
                  </button>
                ))}
              </div>
            </div>
          )}

          {(tab === 'moves' || (summary && (ply > 0 || variation))) && (
            <MoveList
              sans={parsed.moves.map((m) => m.san)}
              reviews={reviews}
              ply={variation ? variation.basePly : ply}
              startsWithBlack={parsed.startFen.split(' ')[1] === 'b'}
              onSelect={(p) => goto(p)}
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
                onHover={setHoverHuman}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function NavButton(props: { label: string; title: string; onClick: () => void }) {
  return (
    <button className="btn-ghost h-10 w-14 text-lg" title={props.title} onClick={props.onClick}>
      {props.label}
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
        <span className={`truncate font-semibold ${isUser ? 'text-[#81b64c]' : ''}`}>{p.name}</span>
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
  return (
    <div className="flex gap-3 rounded-lg p-3" style={{ background: `${meta.color}22` }}>
      <ClassIcon cls={review.cls} size={28} />
      <div className="min-w-0 text-sm">
        <div className="font-semibold" style={{ color: meta.color }}>
          {review.san} is {meta.label.toLowerCase() === 'miss' ? 'a miss' : meta.label.toLowerCase()}
        </div>
        <div className="text-stone-600 dark:text-stone-300">{review.coach}</div>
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
        <div className="absolute right-2 top-full z-20 mt-1 w-80 space-y-2 rounded-lg bg-white p-3 text-sm shadow-lg ring-1 ring-black/10 dark:bg-[#2b2926] dark:ring-white/10">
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

function Summary(props: {
  game: GameRecord
  summary: AnalysisRecord['summary']
  onKeyMoment: (ply: number) => void
  onRetry: () => void
  retryCount: number
}) {
  const { summary, game } = props
  const order: MoveClass[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder']
  return (
    <div className="space-y-4">
      <div className="text-center text-xs text-stone-500">
        {summary.opening ? `${summary.opening.eco} · ${summary.opening.name}` : 'Unknown opening'} · {formatDate(game.date)}
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-y-2 text-center">
        <div className="truncate text-sm font-semibold">{game.white.name}</div>
        <div />
        <div className="truncate text-sm font-semibold">{game.black.name}</div>
        <AccuracyBox value={summary.accuracy.white} light />
        <div className="px-2 text-xs text-stone-500">Accuracy</div>
        <AccuracyBox value={summary.accuracy.black} />
        <div className="text-lg font-bold">{summary.estimatedRating.white ?? '–'}</div>
        <div className="px-2 text-xs text-stone-500">Game rating*</div>
        <div className="text-lg font-bold">{summary.estimatedRating.black ?? '–'}</div>
      </div>
      <div className="space-y-1">
        {order.map((c) => (
          <div key={c} className="grid grid-cols-[1fr_auto_1fr] items-center text-sm">
            <span className="text-center font-semibold" style={{ color: CLASS_META[c].color }}>
              {summary.counts.white[c] ?? 0}
            </span>
            <span className="flex w-32 items-center gap-2">
              <ClassIcon cls={c} size={18} />
              {CLASS_META[c].label}
            </span>
            <span className="text-center font-semibold" style={{ color: CLASS_META[c].color }}>
              {summary.counts.black[c] ?? 0}
            </span>
          </div>
        ))}
      </div>
      {summary.keyMoments.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Key moments</div>
          <div className="flex flex-wrap gap-1.5">
            {summary.keyMoments.map((p) => (
              <button key={p} className="btn-ghost px-2 py-1 text-xs" onClick={() => props.onKeyMoment(p)}>
                Move {Math.ceil(p / 2)}
                {p % 2 === 1 ? '.' : '…'}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex gap-2">
        <button className="btn-primary flex-1" onClick={() => props.onKeyMoment(1)}>
          Start review
        </button>
        {props.retryCount > 0 && (
          <button className="btn-ghost flex-1" onClick={props.onRetry}>
            Retry mistakes ({props.retryCount})
          </button>
        )}
      </div>
      <p className="text-[11px] text-stone-500">*Game rating is a rough estimate from accuracy, not an official rating.</p>
    </div>
  )
}

function AccuracyBox({ value, light }: { value: number | null; light?: boolean }) {
  return (
    <div
      className={`mx-auto rounded-md px-4 py-2 text-xl font-bold tabular-nums ${
        light ? 'bg-white text-stone-900 ring-1 ring-black/10' : 'bg-[#403d39] text-white'
      }`}
    >
      {pct(value)}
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
      {state === 'wrong' && <div className="text-sm font-semibold text-[#ca3431]">Not quite — try again.</div>}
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
