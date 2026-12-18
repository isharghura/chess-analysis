import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { myGames, weeklyReport } from '../stats/weekly'
import { WeeklyReportCard } from '../components/WeeklyReport'
import { db, type GameRecord } from '../db/db'
import { useImport } from '../import/importStore'
import { gameFromPgn } from '../import/pgn'
import { loadBook } from '../openings/book'
import { useSettings, type Account } from '../settings'
import { isFriendGame } from '../import/owner'
import { GameRow } from '../components/GameRow'
import { SyncLine } from '../components/AccountSync'
import { useAutoSync } from '../import/useAutoSync'
import { useIsSaved } from '../import/useIsSaved'
import { useBatch } from '../analysis/batch'
import { formatDate } from '../lib/format'
import { track } from '../lib/analytics'
import { isSeen, useSeen } from '../lib/seen'

const RECENT = 10
const PLATFORM_KEY = 'home-platform'

export default function Home() {
  const accounts = useSettings((s) => s.accounts)
  const recent = useLiveQuery(
    () => db.games.orderBy('date').reverse().filter((g) => !isFriendGame(g)).limit(RECENT).toArray(),
    [],
  )
  useAutoSync()

  // Wait for the games to load before choosing a layout, so returning users don't see the welcome flash by.
  if (accounts.length === 0 && recent === undefined) return null
  const returning = accounts.length > 0 || (recent?.length ?? 0) > 0
  return returning ? <Returning games={recent} /> : <Welcome />
}

/** First visit: what this is, and one box to type your username into. */
function Welcome() {
  const [pgnOpen, setPgnOpen] = useState(false)
  return (
    <div className="mx-auto max-w-2xl space-y-6 p-4 py-10">
      <div className="space-y-2 text-center">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Free game review for everyone</h1>
        <p className="text-stone-500">
          Import your games from chess.com or lichess, see where you went wrong, and train on your own mistakes. Runs Stockfish in your
          browser. Nothing to install, nothing to pay.
        </p>
      </div>
      <ImportForm />
      {pgnOpen ? (
        <PgnForm />
      ) : (
        <div className="text-center">
          <button type="button" className="text-sm text-stone-500 underline" onClick={() => setPgnOpen(true)}>
            Paste a PGN instead
          </button>
        </div>
      )}
    </div>
  )
}

/** You've been here before: your newest games first, everything else below. */
function Returning({ games }: { games: GameRecord[] | undefined }) {
  const accounts = useSettings((s) => s.accounts)
  const imp = useImport()
  const active = useBatch((s) => s.active)
  const queued = useBatch((s) => s.queue)
  const ids = useMemo(() => (games ?? []).map((g) => g.id), [games])
  // Only the summaries: whole reviews carry every position's evals.
  const summaries = useLiveQuery(async () => {
    const rows = await db.analyses.bulkGet(ids)
    return new Map(rows.flatMap((a) => (a ? [[a.gameId, a.summary] as const] : [])))
  }, [ids])
  const [open, setOpen] = useState<'account' | 'pgn' | null>(null)
  const toggle = (which: 'account' | 'pgn') => setOpen((o) => (o === which ? null : which))
  const days = useMemo(() => groupByDay(games ?? []), [games])
  const syncing = !!imp.running || !!imp.queue
  const seen = useSeen()
  const navigate = useNavigate()
  // Games you haven't opened yet, newest first: "Review" starts at the newest, and Next game works back.
  const unseen = useMemo(() => (games ?? []).filter((g) => !isSeen(seen, g)), [games, seen])
  const reviewLatest = () => {
    track('review_latest_clicked', { unseen: unseen.length })
    navigate(`/review/${encodeURIComponent(unseen[0].id)}`)
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8 p-4 py-6 sm:py-8">
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <div className="space-y-0.5">
            <h1 className="font-display text-2xl font-semibold">Your latest games</h1>
            <SyncLine />
          </div>
          {unseen.length > 0 && (
            <button className="btn-primary w-full px-4 py-2 sm:w-auto" onClick={reviewLatest}>
              Review {unseen.length === 1 ? 'your new game' : `${unseen.length} new games`}
            </button>
          )}
        </div>
        {days.length > 0 ? (
          <div className="card divide-y divide-black/5 dark:divide-white/5">
            {days.map(({ label, games }) => (
              <div key={label}>
                <div className="bg-black/[0.02] px-4 py-1.5 text-xs font-medium text-stone-500 dark:bg-white/[0.02]">{label}</div>
                <div className="divide-y divide-black/5 dark:divide-white/5">
                  {games.map((g) => (
                    <GameRow
                      key={g.id}
                      game={g}
                      summary={summaries?.get(g.id)}
                      reviewing={active.includes(g.id) || queued.includes(g.id)}
                      fresh={!isSeen(seen, g)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="card p-5 text-sm text-stone-500">
            {syncing ? 'Fetching your games…' : accounts.length > 0 ? 'No games found yet. Play one, then come back here.' : 'No games yet.'}
          </div>
        )}
        {days.length > 0 && (
          <div className="text-right">
            <Link to="/games" className="text-sm text-accent hover:underline">
              All games →
            </Link>
          </div>
        )}
      </section>

      <HomeWeek />

      <section className="space-y-3">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-500">
          <button
            type="button"
            className={`underline ${open === 'account' ? 'text-stone-900 dark:text-stone-100' : ''}`}
            onClick={() => toggle('account')}
          >
            Add an account
          </button>
          <button type="button" className={`underline ${open === 'pgn' ? 'text-stone-900 dark:text-stone-100' : ''}`} onClick={() => toggle('pgn')}>
            Paste a PGN
          </button>
          {accounts.length > 0 && (
            <Link to="/settings" className="underline">
              Manage accounts
            </Link>
          )}
        </div>
        {open === 'account' && <ImportForm onDone={() => setOpen(null)} />}
        {open === 'pgn' && <PgnForm />}
      </section>
    </div>
  )
}

/** Games split under "Today", "Yesterday" or the date, newest first. */
function groupByDay(games: GameRecord[]): { label: string; games: GameRecord[] }[] {
  const startOf = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)
  const today = startOf(Date.now())
  const yesterday = startOf(today - 1)
  const out: { label: string; games: GameRecord[] }[] = []
  for (const g of games) {
    const day = startOf(g.date)
    const label = day === today ? 'Today' : day === yesterday ? 'Yesterday' : formatDate(g.date)
    const last = out[out.length - 1]
    if (last?.label === label) last.games.push(g)
    else out.push({ label, games: [g] })
  }
  return out
}

function ImportForm({ onDone }: { onDone?: () => void }) {
  const imp = useImport()
  const saved = useIsSaved()
  const [platform, setPlatformState] = useState<Account['platform']>(() =>
    localStorage.getItem(PLATFORM_KEY) === 'lichess' ? 'lichess' : 'chesscom',
  )
  const setPlatform = (p: Account['platform']) => {
    setPlatformState(p)
    localStorage.setItem(PLATFORM_KEY, p)
  }
  const [username, setUsername] = useState('')

  const doImport = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username.trim()) return
    // Stay here: once the account is saved, Home shows its newest games.
    const n = await imp.start({ platform, username: username.trim() })
    if (n !== null) {
      setUsername('')
      onDone?.()
    }
  }

  return (
    <form onSubmit={doImport} className="card space-y-4 p-5">
      <div className="flex gap-2">
        {(['chesscom', 'lichess'] as const).map((p) => (
          <button
            type="button"
            key={p}
            onClick={() => setPlatform(p)}
            className={`btn flex-1 py-2 ${platform === p ? 'bg-accent text-accent-ink' : 'bg-black/5 dark:bg-white/5'}`}
          >
            {p === 'chesscom' ? 'chess.com' : 'lichess'}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          className="input min-w-0 flex-1 text-base"
          placeholder={`Your ${platform === 'chesscom' ? 'chess.com' : 'lichess'} username`}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button className="btn-primary py-2.5 px-6 text-base sm:py-1.5" disabled={!!imp.running || !!imp.queue || !username.trim()}>
          {imp.running && !saved(imp.running) ? 'Importing…' : 'Import games'}
        </button>
      </div>
      {imp.running && imp.progress && !saved(imp.running) && (
        <div className="flex items-center justify-between text-sm text-stone-500">
          <span>
            {imp.progress.phase} · {imp.progress.games} games
          </span>
          <button type="button" className="underline" onClick={imp.cancel}>
            Cancel
          </button>
        </div>
      )}
      {imp.error && !saved(imp.errorFor) && <div className="text-sm text-red-500">{imp.error}</div>}
    </form>
  )
}

function PgnForm() {
  const navigate = useNavigate()
  const [pgn, setPgn] = useState('')
  const [pgnError, setPgnError] = useState<string | null>(null)

  const doPgn = async () => {
    setPgnError(null)
    try {
      await loadBook()
      const g = gameFromPgn(pgn)
      await db.games.put(g)
      track('pgn_pasted')
      navigate(`/review/${encodeURIComponent(g.id)}`)
    } catch (e) {
      setPgnError((e as Error).message || 'Could not read that PGN')
    }
  }

  return (
    <div className="card space-y-3 p-5">
      <textarea
        className="input h-28 w-full font-mono text-xs"
        placeholder={'[Event "..."]\n1. e4 e5 2. Nf3 ...'}
        value={pgn}
        onChange={(e) => setPgn(e.target.value)}
        aria-label="PGN"
      />
      <div className="flex items-center justify-between">
        <span className="text-sm text-red-500">{pgnError}</span>
        <button className="btn-primary" disabled={!pgn.trim()} onClick={doPgn}>
          Review this game
        </button>
      </div>
    </div>
  )
}

function HomeWeek() {
  const all = useLiveQuery(() => db.games.toArray(), [])
  const analyses = useLiveQuery(() => db.analyses.toArray(), [])
  const attempts = useLiveQuery(() => db.puzzleAttempts.toArray(), [])
  const accounts = useSettings((s) => s.accounts)
  const [weeksAgo, setWeeksAgo] = useState(0)
  // The report is for "now"; fixed per page load.
  const [now] = useState(() => Date.now())
  const games = useMemo(() => (all ? myGames(all, accounts) : null), [all, accounts])
  const report = useMemo(
    () =>
      games && analyses && attempts
        ? weeklyReport({ now, weeksAgo, games, analyses: new Map(analyses.map((a) => [a.gameId, a])), puzzleAttempts: attempts })
        : null,
    [games, analyses, attempts, now, weeksAgo],
  )
  if (!games || games.length === 0 || !report) return null
  return <WeeklyReportCard r={report} onPrev={() => setWeeksAgo((w) => w + 1)} onNext={() => setWeeksAgo((w) => Math.max(0, w - 1))} canNext={weeksAgo > 0} />
}
