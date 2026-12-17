import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { myGames, weeklyReport } from '../stats/weekly'
import { WeeklyReportCard } from '../components/WeeklyReport'
import { db } from '../db/db'
import { useImport } from '../import/importStore'
import { gameFromPgn } from '../import/pgn'
import { loadBook } from '../openings/book'
import { useSettings, type Account } from '../settings'
import { isFriendGame } from '../import/owner'
import { GameRow } from '../components/GameRow'
import { track } from '../lib/analytics'

export default function Home() {
  const navigate = useNavigate()
  const accounts = useSettings((s) => s.accounts)
  const imp = useImport()
  const [platform, setPlatform] = useState<Account['platform']>('chesscom')
  const [username, setUsername] = useState('')
  const [pgn, setPgn] = useState('')
  const [pgnError, setPgnError] = useState<string | null>(null)
  const recent = useLiveQuery(() => db.games.orderBy('date').reverse().filter((g) => !isFriendGame(g)).limit(8).toArray(), [])

  const doImport = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username.trim()) return
    const n = await imp.start({ platform, username: username.trim() })
    if (n !== null) navigate('/games')
  }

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
    <div className="mx-auto max-w-4xl space-y-8 p-4 py-10">
      <div className="space-y-2 text-center">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Free game review for everyone</h1>
        <p className="text-stone-500">
          Import your games from chess.com or lichess, see where you went wrong, and train on your own mistakes. Runs Stockfish in your
          browser. Nothing to install, nothing to pay.
        </p>
      </div>

      <HomeWeek />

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
          <button className="btn-primary py-2.5 px-6 text-base sm:py-1.5" disabled={!!imp.running || !username.trim()}>
            {imp.running ? 'Importing…' : 'Import games'}
          </button>
        </div>
        {imp.running && imp.progress && (
          <div className="flex items-center justify-between text-sm text-stone-500">
            <span>
              {imp.progress.phase} · {imp.progress.games} games
            </span>
            <button type="button" className="underline" onClick={imp.cancel}>
              Cancel
            </button>
          </div>
        )}
        {imp.error && <div className="text-sm text-red-500">{imp.error}</div>}
        {accounts.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-stone-500">Your accounts:</span>
            {accounts.map((a) => (
              <button
                type="button"
                key={`${a.platform}:${a.username}`}
                className="chip bg-black/5 hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/10"
                title="Sync new games"
                onClick={() => imp.start(a)}
                disabled={!!imp.running}
              >
                ↻ {a.username} <span className="text-stone-500">({a.platform === 'chesscom' ? 'chess.com' : 'lichess'})</span>
              </button>
            ))}
            <Link to="/settings" className="text-stone-500 underline">
              Manage
            </Link>
          </div>
        )}
      </form>

      <div className="card space-y-3 p-5">
        <div className="font-semibold">Or paste a PGN</div>
        <textarea
          className="input h-28 w-full font-mono text-xs"
          placeholder={'[Event "..."]\n1. e4 e5 2. Nf3 ...'}
          value={pgn}
          onChange={(e) => setPgn(e.target.value)}
        />
        <div className="flex items-center justify-between">
          <span className="text-sm text-red-500">{pgnError}</span>
          <button className="btn-primary" disabled={!pgn.trim()} onClick={doPgn}>
            Review this game
          </button>
        </div>
      </div>

      {recent && recent.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Recent games</h2>
            <Link to="/games" className="text-sm text-accent hover:underline">
              All games →
            </Link>
          </div>
          <div className="card divide-y divide-black/5 dark:divide-white/5">
            {recent.map((g) => (
              <GameRow key={g.id} game={g} />
            ))}
          </div>
        </div>
      )}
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
