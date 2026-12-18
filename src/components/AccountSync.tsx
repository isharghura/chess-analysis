import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../db/db'
import { useImport, type SyncResult } from '../import/importStore'
import { ownerKey } from '../import/owner'
import { accountKey, useSettings, type Account } from '../settings'
import { timeAgo } from '../lib/format'
import { useIsSaved } from '../import/useIsSaved'

const site = (a: Account) => (a.platform === 'chesscom' ? 'chess.com' : 'lichess')


/** Re-render every minute so "5 min ago" stays true. */
function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  return now
}

function resultText(r: SyncResult): string {
  const games = r.newGames === 0 ? 'No new games' : `${r.newGames} new ${r.newGames === 1 ? 'game' : 'games'}`
  const failed = r.failed.length ? `. Couldn't reach ${r.failed.map((a) => a.username).join(', ')}` : ''
  return `${games}${failed}.`
}

/** "Refreshing 2 of 3: magnus (lichess) · 40 games" while a refresh runs. */
function Progress() {
  const imp = useImport()
  const saved = useIsSaved()
  if (!imp.running || !saved(imp.running)) return null
  return (
    <div className="flex items-center justify-between gap-3 text-sm text-stone-500">
      <span className="min-w-0 truncate">
        Refreshing {imp.queue && imp.queue.total > 1 && `${imp.queue.index + 1} of ${imp.queue.total}: `}
        {imp.running.username} ({site(imp.running)}){imp.progress && ` · ${imp.progress.games} games checked`}
      </span>
      <button type="button" className="shrink-0 underline" onClick={imp.cancel}>
        Cancel
      </button>
    </div>
  )
}

function Outcome({ link = true }: { link?: boolean }) {
  const imp = useImport()
  const saved = useIsSaved()
  if (imp.running || imp.queue) return null
  const error = imp.error && saved(imp.errorFor) ? imp.error : null
  if (!imp.lastSync && !error) return null
  return (
    <div className="space-y-1 text-sm">
      {imp.lastSync && (
        <div>
          {resultText(imp.lastSync)}{' '}
          {link && imp.lastSync.newGames > 0 && (
            <Link to="/games" className="text-accent underline">
              See them
            </Link>
          )}
        </div>
      )}
      {error && <div className="text-red-500">{error}</div>}
    </div>
  )
}

/** Your accounts, each with a Refresh button and when it last synced, plus Refresh all. */
export function AccountSync() {
  const accounts = useSettings((s) => s.accounts)
  const imp = useImport()
  const busy = !!imp.running || !!imp.queue
  const now = useNow()
  const synced = useLiveQuery(async () => {
    const rows = await db.sync.bulkGet(accounts.map((a) => ownerKey(a.platform, a.username)))
    return Object.fromEntries(accounts.map((a, i) => [accountKey(a), rows[i]?.lastSync]))
  }, [accounts])

  if (accounts.length === 0) return null

  return (
    <section className="card space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">Your accounts</h2>
          <p className="text-sm text-stone-500">Just played? Refresh to pull in your newest games.</p>
        </div>
        {accounts.length > 1 && (
          <button className="btn-primary px-4 py-2" disabled={busy} onClick={() => imp.syncAll()}>
            {imp.queue ? 'Refreshing…' : 'Refresh all accounts'}
          </button>
        )}
      </div>
      <ul className="divide-y divide-black/5 dark:divide-white/5">
        {accounts.map((a) => {
          const at = synced?.[accountKey(a)]
          const thisOne = imp.running?.platform === a.platform && imp.running.username === a.username && !imp.running.friend
          return (
            <li key={accountKey(a)} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="truncate font-medium">{a.username}</div>
                <div className="text-xs text-stone-500">
                  {site(a)} · {thisOne ? 'refreshing…' : at ? `synced ${timeAgo(at, now)}` : 'not synced yet'}
                </div>
              </div>
              <button
                className={accounts.length > 1 ? 'btn-ghost shrink-0' : 'btn-primary shrink-0 px-4 py-2'}
                disabled={busy}
                onClick={() => imp.start(a)}
              >
                {thisOne ? 'Refreshing…' : 'Refresh'}
              </button>
            </li>
          )
        })}
      </ul>
      <Progress />
      <Outcome />
      <Link to="/settings" className="inline-block text-sm text-stone-500 underline">
        Manage accounts
      </Link>
    </section>
  )
}

/** One button for the Games page header: refreshes every account. */
export function RefreshAllButton() {
  const accounts = useSettings((s) => s.accounts)
  const imp = useImport()
  if (accounts.length === 0) return null
  const busy = !!imp.running || !!imp.queue
  return (
    <button className="btn-primary px-4 py-2" disabled={busy} onClick={() => imp.syncAll()}>
      {busy ? 'Refreshing…' : accounts.length > 1 ? 'Refresh all accounts' : 'Refresh games'}
    </button>
  )
}

/** Progress and result lines for pages that only show the button. */
export function SyncStatus() {
  return (
    <>
      <Progress />
      <Outcome link={false} />
    </>
  )
}
