import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useBatch } from '../analysis/batch'
import { db, type PuzzleRecord } from '../db/db'
import { PuzzleSolver } from '../components/PuzzleSolver'
import { usePuzzleFinder } from '../puzzles/find'
import { fetchOpeningPuzzle } from '../puzzles/lichessPuzzles'
import { accountKey, useSettings } from '../settings'
import { openingStats } from '../stats/compute'
import { LoadingQuip } from '../components/LoadingQuip'
import { track } from '../lib/analytics'

type Mode = { kind: 'mine'; filter: 'tactic' | 'drill' | 'due' } | { kind: 'opening'; family: string; color: 'white' | 'black' }

/** Next review date after an attempt (simple spaced repetition). */
function schedule(p: PuzzleRecord, success: boolean): Pick<PuzzleRecord, 'due' | 'streak' | 'lastAttempt'> {
  const day = 86400_000
  const now = Date.now()
  if (!success) return { due: now + day, streak: 0, lastAttempt: now }
  const intervals = [3, 7, 21, 60, 180]
  const streak = p.streak + 1
  return { due: now + intervals[Math.min(streak - 1, intervals.length - 1)] * day, streak, lastAttempt: now }
}

/** In the review queue: attempted before and due again. */
const isDueReview = (p: PuzzleRecord, now: number) => p.lastAttempt !== undefined && p.due <= now

/** Elo-style update of the local puzzle rating against a rated puzzle. */
function updateRating(puzzleRating: number, success: boolean) {
  const { puzzleRating: r, puzzleGames: n, set } = useSettings.getState()
  const k = n < 20 ? 48 : 24
  const expected = 1 / (1 + 10 ** ((puzzleRating - r) / 400))
  set({ puzzleRating: Math.round(r + k * ((success ? 1 : 0) - expected)), puzzleGames: n + 1 })
}

export default function Puzzles() {
  const [params, setParams] = useSearchParams()
  const accounts = useSettings((s) => s.accounts)
  const rating = useSettings((s) => s.puzzleRating)
  const [mode, setMode] = useState<Mode | null>(null)

  const owners = useMemo(() => new Set(accounts.map(accountKey)), [accounts])
  const games = useLiveQuery(() => db.games.orderBy('date').reverse().toArray(), [])
  const myGames = useMemo(() => (games ?? []).filter((g) => g.userColor && owners.has(g.owner)), [games, owners])
  const puzzles = useLiveQuery(() => db.puzzles.toArray(), [])
  const attempts = useLiveQuery(() => db.puzzleAttempts.count(), [])

  const now = Date.now()
  const mine = (puzzles ?? []).filter((p) => p.source === 'mine')
  const due = (puzzles ?? []).filter((p) => isDueReview(p, now))

  // Openings to train: most played families per colour, plus the most recent ones.
  const openingChoices = useMemo(() => {
    const rows = openingStats(myGames.slice(0, 500), new Map()).filter((r) => r.name !== 'Unknown')
    const top = rows.slice(0, 8)
    const recent = [...rows].sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 4)
    const seen = new Set<string>()
    return [...top, ...recent].filter((r) => {
      const k = `${r.color}|${r.name}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
  }, [myGames])

  // Deep link from the stats page: /puzzles?opening=Sicilian%20Defense
  useEffect(() => {
    const family = params.get('opening')
    if (!family || !games) return
    const row = openingChoices.find((r) => r.name === family)
    setMode({ kind: 'opening', family, color: row?.color ?? 'white' })
    setParams({}, { replace: true })
  }, [params, games, openingChoices, setParams])

  if (mode) return <Trainer mode={mode} onExit={() => setMode(null)} />

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Puzzles</h1>
          <p className="text-sm text-stone-500">Train on the positions you got wrong, and on tactics from the openings you play.</p>
        </div>
        <div className="flex gap-3">
          <Stat label="Puzzle rating" value={rating} />
          <Stat label="Attempts" value={attempts ?? 0} />
          <Stat label="Due for review" value={due.length} />
        </div>
      </div>

      <FromMyGames
        myGamesCount={myGames.length}
        tactics={mine.filter((p) => p.kind === 'tactic').length}
        drills={mine.filter((p) => p.kind === 'drill').length}
        due={due.length}
        onTrain={(filter) => setMode({ kind: 'mine', filter })}
        recentIds={myGames.slice(0, 20).map((g) => g.id)}
      />

      <section className="card space-y-3 p-5">
        <div>
          <h2 className="font-semibold">Your openings</h2>
          <p className="text-sm text-stone-500">
            Puzzles from real games in the openings you play most and most recently, from lichess's public puzzle database.
          </p>
        </div>
        {openingChoices.length === 0 ? (
          <div className="text-sm text-stone-500">
            <Link to="/" className="text-accent underline">
              Import your games
            </Link>{' '}
            to get opening puzzles.
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {openingChoices.map((r) => (
              <button
                key={`${r.color}|${r.name}`}
                onClick={() => setMode({ kind: 'opening', family: r.name, color: r.color })}
                className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left ring-1 ring-black/10 hover:bg-black/5 dark:ring-white/10 dark:hover:bg-white/5"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`h-3 w-3 shrink-0 rounded-sm ring-1 ring-black/30 ${r.color === 'white' ? 'bg-white' : 'bg-stone-800'}`} />
                  <span className="truncate text-sm font-medium">{r.name}</span>
                </span>
                <span className="shrink-0 text-xs text-stone-500">{r.games} games</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="card px-4 py-2 text-center">
      <div className="text-xl font-bold tabular-nums">{value}</div>
      <div className="text-[11px] text-stone-500">{label}</div>
    </div>
  )
}

function FromMyGames(props: {
  myGamesCount: number
  tactics: number
  drills: number
  due: number
  recentIds: string[]
  onTrain: (filter: 'tactic' | 'drill' | 'due') => void
}) {
  const batch = useBatch()
  const finder = usePuzzleFinder()
  const ready = props.tactics + props.drills

  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">From your games</h2>
          <p className="text-sm text-stone-500">
            Positions where you went wrong or missed a chance in your last 20 games, checked by Stockfish. New games are
            searched automatically after each import.
          </p>
        </div>
        <div className="flex gap-2">
          {finder.running && ready > 0 && (
            <button className="btn-primary" onClick={() => props.onTrain(props.tactics ? 'tactic' : 'drill')}>
              Start solving ({ready} ready)
            </button>
          )}
          <button
            className={finder.running && ready > 0 ? 'btn-ghost' : 'btn-primary'}
            onClick={() => usePuzzleFinder.getState().run(props.recentIds)}
            disabled={finder.running || props.myGamesCount === 0}
          >
            {finder.running ? 'Searching…' : 'Find puzzles in recent games'}
          </button>
        </div>
      </div>
      {finder.running && (
        <div className="space-y-1.5">
          <div className="flex justify-between text-sm text-stone-500">
            <span>
              {batch.total > 0 ? `Reviewing games ${batch.done}/${batch.total}` : 'Checking candidate positions'}
              {finder.found > 0 && ` · ${finder.found} new puzzles so far`}
            </span>
            <span className="tabular-nums">
              {finder.done}/{finder.total} games searched
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
            <div className="h-full bg-accent transition-all" style={{ width: `${(finder.done / Math.max(1, finder.total)) * 100}%` }} />
          </div>
          <LoadingQuip />
        </div>
      )}
      {!finder.running && finder.last && (
        <div className="text-sm text-accent">
          {finder.last.found ? `Found ${finder.last.found} new puzzles.` : 'No new puzzles in those games. Nice!'}
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        <ModeCard title="Missed tactics" count={props.tactics} note="Mistakes, blunders and missed chances" onClick={() => props.onTrain('tactic')} />
        <ModeCard title="Opening drill" count={props.drills} note="Where you left the best path in the opening" onClick={() => props.onTrain('drill')} />
        <ModeCard title="Review queue" count={props.due} note="Puzzles you missed, coming back" onClick={() => props.onTrain('due')} />
      </div>
    </section>
  )
}

function ModeCard(props: { title: string; count: number; note: string; onClick: () => void }) {
  return (
    <button
      disabled={props.count === 0}
      onClick={props.onClick}
      className="rounded-lg p-3 text-left ring-1 ring-black/10 enabled:hover:bg-black/5 disabled:opacity-50 dark:ring-white/10 dark:enabled:hover:bg-white/5"
    >
      <div className="flex items-baseline justify-between">
        <span className="font-semibold">{props.title}</span>
        <span className="text-lg font-bold tabular-nums">{props.count}</span>
      </div>
      <div className="text-xs text-stone-500">{props.note}</div>
    </button>
  )
}

function Trainer({ mode, onExit }: { mode: Mode; onExit: () => void }) {
  const [puzzle, setPuzzle] = useState<PuzzleRecord | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [count, setCount] = useState(0)
  const [seen] = useState(() => new Set<string>())
  const [game, setGame] = useState<{ white: string; black: string } | null>(null)

  const next = async () => {
    setError(null)
    setPuzzle(null)
    try {
      if (mode.kind === 'opening') {
        setPuzzle(await fetchOpeningPuzzle(mode.family, mode.color))
        return
      }
      const now = Date.now()
      const all = await db.puzzles.toArray()
      const pool = all
        .filter((p) => !seen.has(p.id))
        .filter((p) =>
          mode.filter === 'due' ? isDueReview(p, now) : p.source === 'mine' && p.kind === mode.filter && p.due <= now,
        )
        .sort((a, b) => b.createdAt - a.createdAt)
      const p = pool[0]
      if (!p) {
        setError(count ? 'All done for now. Come back later for reviews.' : 'No puzzles here yet.')
        return
      }
      seen.add(p.id)
      setPuzzle(p)
      if (p.gameId && !p.gameId.startsWith('http')) {
        const g = await db.games.get(p.gameId)
        setGame(g ? { white: g.white.name, black: g.black.name } : null)
      } else setGame(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  useEffect(() => {
    next()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onResult = async (success: boolean) => {
    if (!puzzle) return
    setCount((c) => c + 1)
    await db.puzzleAttempts.add({ puzzleId: puzzle.id, at: Date.now(), success })
    track('puzzle_attempted', { success, source: puzzle.source, kind: puzzle.kind })
    if (puzzle.rating) updateRating(puzzle.rating, success)
    if (puzzle.source === 'mine') {
      await db.puzzles.update(puzzle.id, schedule(puzzle, success))
    } else if (!success) {
      // Missed opening puzzles go into the review queue.
      await db.puzzles.put({ ...puzzle, ...schedule(puzzle, false) })
    } else if (await db.puzzles.get(puzzle.id)) {
      await db.puzzles.update(puzzle.id, schedule(puzzle, true))
    }
  }

  const title =
    mode.kind === 'opening'
      ? `${mode.family} · as ${mode.color}`
      : mode.filter === 'tactic'
        ? 'Missed tactics'
        : mode.filter === 'drill'
          ? 'Opening drill'
          : 'Review queue'

  return (
    <div className="mx-auto max-w-[1300px] space-y-3 px-1.5 py-3 sm:p-3 lg:p-5">
      <div className="flex items-center gap-3">
        <button className="btn-ghost" onClick={onExit}>
          ← Puzzles
        </button>
        <h1 className="font-semibold">{title}</h1>
        <span className="text-sm text-stone-500">{count} done</span>
      </div>
      {error && (
        <div className="card p-6 text-center">
          <div className="mb-3 text-stone-500">{error}</div>
          <button className="btn-ghost" onClick={mode.kind === 'opening' ? next : onExit}>
            {mode.kind === 'opening' ? 'Try again' : 'Back'}
          </button>
        </div>
      )}
      {!puzzle && !error && <div className="p-8 text-stone-500">Loading puzzle…</div>}
      {puzzle && (
        <PuzzleSolver
          key={puzzle.id}
          puzzle={puzzle}
          onResult={onResult}
          onNext={next}
          context={
            puzzle.source === 'mine' && puzzle.playedSan ? (
              <div className="rounded-md bg-black/5 p-3 text-sm dark:bg-white/5">
                {game && (
                  <div className="mb-1 text-xs text-stone-500">
                    {game.white} vs {game.black}
                  </div>
                )}
                In the game you played <b>{puzzle.playedSan}</b>.{' '}
                {puzzle.kind === 'drill' ? 'Find the stronger opening move.' : 'There was something much better.'}
              </div>
            ) : puzzle.opening ? (
              <div className="text-sm text-stone-500">From a real game in the {puzzle.opening}.</div>
            ) : null
          }
        />
      )}
    </div>
  )
}
