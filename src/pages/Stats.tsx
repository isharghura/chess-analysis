import { useLiveQuery } from 'dexie-react-hooks'
import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useBatch } from '../analysis/batch'
import { ClassIcon } from '../components/ClassIcon'
import { db, type AnalysisRecord, type GameRecord, type TimeClass } from '../db/db'
import { formatDate } from '../lib/format'
import { accountKey, useSettings } from '../settings'
import {
  mistakeProfile,
  openingStats,
  overview,
  ratingHistory,
  repertoireTree,
  score,
  timeUsage,
  total,
  type OpeningRow,
  type TreeNode,
  type Wdl,
} from '../stats/compute'

const RANGES = [
  { id: 'all', label: 'All time', days: Infinity },
  { id: '365', label: '1 year', days: 365 },
  { id: '90', label: '90 days', days: 90 },
  { id: '30', label: '30 days', days: 30 },
]
const TIME_CLASSES: TimeClass[] = ['bullet', 'blitz', 'rapid', 'classical', 'daily']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export default function Stats() {
  const accounts = useSettings((s) => s.accounts)
  const [account, setAccount] = useState('all')
  const [timeClass, setTimeClass] = useState<TimeClass | 'all'>('all')
  const [range, setRange] = useState('all')
  const [ratedOnly, setRatedOnly] = useState(false)

  const allGames = useLiveQuery(() => db.games.toArray(), [])
  const analysesList = useLiveQuery(() => db.analyses.toArray(), [])
  const analyses = useMemo(() => new Map((analysesList ?? []).map((a) => [a.gameId, a])), [analysesList])

  const games = useMemo(() => {
    const owners = new Set(accounts.map(accountKey))
    const days = RANGES.find((r) => r.id === range)!.days
    const since = Number.isFinite(days) ? Date.now() - days * 86400_000 : 0
    return (allGames ?? []).filter(
      (g) =>
        g.userColor &&
        (account === 'all' ? owners.has(g.owner) || owners.size === 0 : g.owner === account) &&
        (timeClass === 'all' || g.timeClass === timeClass) &&
        g.date >= since &&
        (!ratedOnly || g.rated),
    )
  }, [allGames, accounts, account, timeClass, range, ratedOnly])

  if (!allGames) return <div className="p-8 text-stone-500">Loading…</div>
  if (games.length === 0 && allGames.length === 0)
    return (
      <div className="mx-auto max-w-xl p-10 text-center text-stone-500">
        No games yet.{' '}
        <Link to="/" className="text-[#81b64c] underline">
          Import your games
        </Link>{' '}
        to see your stats.
      </div>
    )

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold">Stats</h1>
        <select className="input" value={account} onChange={(e) => setAccount(e.target.value)}>
          <option value="all">All accounts</option>
          {accounts.map((a) => (
            <option key={accountKey(a)} value={accountKey(a)}>
              {a.username} ({a.platform === 'chesscom' ? 'chess.com' : 'lichess'})
            </option>
          ))}
        </select>
        <select className="input" value={timeClass} onChange={(e) => setTimeClass(e.target.value as TimeClass | 'all')}>
          <option value="all">All time controls</option>
          {TIME_CLASSES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <div className="flex rounded-md bg-black/5 p-0.5 dark:bg-white/5">
          {RANGES.map((r) => (
            <button
              key={r.id}
              onClick={() => setRange(r.id)}
              className={`rounded px-2.5 py-1 text-sm ${range === r.id ? 'bg-white shadow-sm dark:bg-white/15' : 'text-stone-500'}`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={ratedOnly} onChange={(e) => setRatedOnly(e.target.checked)} /> Rated only
        </label>
      </div>
      {games.length === 0 ? (
        <div className="card p-10 text-center text-stone-500">No games match these filters.</div>
      ) : (
        <StatsBody games={games} analyses={analyses} timeClass={timeClass} />
      )}
    </div>
  )
}

function StatsBody({ games, analyses, timeClass }: { games: GameRecord[]; analyses: Map<string, AnalysisRecord>; timeClass: TimeClass | 'all' }) {
  const o = useMemo(() => overview(games), [games])
  const openings = useMemo(() => openingStats(games, analyses), [games, analyses])
  const mistakes = useMemo(() => mistakeProfile(games, analyses), [games, analyses])
  const time = useMemo(() => timeUsage(games), [games])
  const mostPlayedTc = (Object.entries(o.byTimeClass) as [TimeClass, Wdl][]).sort((a, b) => total(b[1]) - total(a[1]))[0]?.[0] ?? 'blitz'
  const [ratingTc, setRatingTc] = useState<TimeClass | null>(null)
  const tc = timeClass !== 'all' ? timeClass : (ratingTc ?? mostPlayedTc)
  const ratings = useMemo(() => ratingHistory(games, tc), [games, tc])

  return (
    <div className="space-y-5">
      {/* Headline tiles */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Games" value={total(o.all).toLocaleString()} />
        <Tile label="Score" value={`${score(o.all).toFixed(1)}%`} sub={<WdlText w={o.all} />} />
        <Tile
          label={`Current ${tc} rating`}
          value={ratings.at(-1)?.rating ?? '–'}
          sub={ratings.length ? `peak ${Math.max(...ratings.map((r) => r.rating))}` : undefined}
        />
        <Tile label="Win streak" value={o.streak.current} sub={`best ${o.streak.best}`} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <Card title="Rating">
          {timeClass === 'all' && (
            <div className="mb-2 flex flex-wrap gap-1">
              {TIME_CLASSES.filter((t) => o.byTimeClass[t]).map((t) => (
                <button
                  key={t}
                  onClick={() => setRatingTc(t)}
                  className={`chip capitalize ${tc === t ? 'bg-[#81b64c] text-white' : 'bg-black/5 dark:bg-white/5'}`}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
          {ratings.length < 2 ? (
            <Empty>Not enough rated {tc} games.</Empty>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={ratings} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
                <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                <XAxis
                  dataKey="date"
                  type="number"
                  scale="time"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={dateTick(ratings[0].date, ratings[ratings.length - 1].date)}
                  tick={{ fill: 'var(--chart-text)', fontSize: 11 }}
                  stroke="var(--chart-grid)"
                  minTickGap={40}
                />
                <YAxis domain={['dataMin - 25', 'dataMax + 25']} tick={{ fill: 'var(--chart-text)', fontSize: 11 }} stroke="var(--chart-grid)" width={48} />
                <Tooltip
                  content={({ active, payload }) =>
                    active && payload?.[0] ? (
                      <ChartTip>
                        <b>{payload[0].payload.rating}</b> · {formatDate(payload[0].payload.date)}
                      </ChartTip>
                    ) : null
                  }
                />
                <Line type="monotone" dataKey="rating" stroke="var(--series-1)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </Card>
        <Card title="Results">
          <div className="space-y-3">
            <WdlRow label="As White" w={o.byColor.white} />
            <WdlRow label="As Black" w={o.byColor.black} />
            <hr className="border-black/5 dark:border-white/5" />
            {TIME_CLASSES.filter((t) => o.byTimeClass[t]).map((t) => (
              <WdlRow key={t} label={t} w={o.byTimeClass[t]!} />
            ))}
          </div>
        </Card>
      </div>

      <OpeningsSection openings={openings} games={games} />

      <ReviewInsights games={games} mistakes={mistakes} />

      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Vs opponent rating">
          <div className="space-y-3">
            {o.byOppDiff.map((b) => (
              <WdlRow key={b.label} label={b.label} w={b.wdl} />
            ))}
          </div>
        </Card>
        <Card title="By game length">
          <div className="space-y-3">
            {o.byLength.map((b) => (
              <WdlRow key={b.label} label={b.label} w={b.wdl} />
            ))}
          </div>
        </Card>
        <Card title="How your games end">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <TermList title="Wins" m={o.terminations.wins} />
            <TermList title="Losses" m={o.terminations.losses} />
          </div>
        </Card>
        <Card title="Time management" note="Average seconds per move (with increment), from clock data">
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={time.perMove} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
              <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
              <XAxis dataKey="label" tick={{ fill: 'var(--chart-text)', fontSize: 11 }} stroke="var(--chart-grid)" />
              <YAxis tick={{ fill: 'var(--chart-text)', fontSize: 11 }} stroke="var(--chart-grid)" />
              <Tooltip
                cursor={{ fill: 'var(--chart-grid)' }}
                content={({ active, payload }) =>
                  active && payload?.[0] ? (
                    <ChartTip>
                      {payload[0].payload.label}: <b>{payload[0].payload.seconds.toFixed(1)}s</b> per move ({payload[0].payload.n} moves)
                    </ChartTip>
                  ) : null
                }
              />
              <Bar dataKey="seconds" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={48} />
            </BarChart>
          </ResponsiveContainer>
          <div className="mt-2 text-sm text-stone-500">
            Lost on time: <b className="text-stone-900 dark:text-stone-100">{time.timeouts}</b> games
            {mistakes.analysed > 0 && (
              <>
                {' '}
                · Blunders with under 30s left: <b className="text-stone-900 dark:text-stone-100">{mistakes.lowClockBlunders}</b>
              </>
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Score by hour of day">
          <ScoreBars data={o.byHour.map((w, h) => ({ label: `${h}`, w }))} />
        </Card>
        <Card title="Score by weekday">
          <ScoreBars data={o.byWeekday.map((w, d) => ({ label: WEEKDAYS[d], w }))} />
        </Card>
      </div>
    </div>
  )
}

// ---------- Openings ----------

function OpeningsSection({ openings, games }: { openings: OpeningRow[]; games: GameRecord[] }) {
  const [explore, setExplore] = useState<{ color: 'white' | 'black'; family?: string } | null>(null)
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        {(['white', 'black'] as const).map((color) => (
          <Card
            key={color}
            title={`Openings as ${color === 'white' ? 'White' : 'Black'}`}
            action={
              <button className="text-xs text-[#81b64c] hover:underline" onClick={() => setExplore({ color })}>
                Explore your moves →
              </button>
            }
          >
            <OpeningTable rows={openings.filter((r) => r.color === color).slice(0, 10)} onExplore={(family) => setExplore({ color, family })} />
          </Card>
        ))}
      </div>
      {explore && <RepertoireExplorer games={games} color={explore.color} family={explore.family} onClose={() => setExplore(null)} />}
    </div>
  )
}

function OpeningTable({ rows, onExplore }: { rows: OpeningRow[]; onExplore: (family: string) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  if (rows.length === 0) return <Empty>No games.</Empty>
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-stone-500">
          <th className="pb-2 font-medium">Opening</th>
          <th className="pb-2 text-right font-medium">Games</th>
          <th className="w-28 pb-2 pl-3 font-medium">Results</th>
          <th className="pb-2 text-right font-medium">Score</th>
          <th className="pb-2 text-right font-medium" title="Average accuracy in reviewed games">
            Acc.
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <Fragment key={r.name}>
            <tr
              className="cursor-pointer border-t border-black/5 hover:bg-black/[0.03] dark:border-white/5 dark:hover:bg-white/[0.03]"
              onClick={() => setOpen(open === r.name ? null : r.name)}
            >
              <td className="max-w-0 truncate py-1.5 pr-2" title={r.name}>
                <span className="mr-1 text-stone-400">{open === r.name ? '▾' : '▸'}</span>
                {r.name}
              </td>
              <td className="py-1.5 text-right tabular-nums">{r.games}</td>
              <td className="py-1.5 pl-3">
                <WdlBar w={r.wdl} />
              </td>
              <td className="py-1.5 text-right tabular-nums">{score(r.wdl).toFixed(0)}%</td>
              <td className="py-1.5 text-right tabular-nums text-stone-500">{r.accuracy ? r.accuracy.toFixed(0) : '–'}</td>
            </tr>
            {open === r.name && (
              <tr>
                <td colSpan={5} className="pb-3">
                  <div className="space-y-1 rounded-md bg-black/[0.03] p-2 dark:bg-white/[0.03]">
                    {[...r.variations.entries()]
                      .sort((a, b) => b[1].games - a[1].games)
                      .slice(0, 6)
                      .map(([name, v]) => (
                        <div key={name} className="grid grid-cols-[1fr_auto_6rem_auto] items-center gap-2 text-xs">
                          <span className="truncate" title={name}>
                            {name.split(':')[1]?.trim() || name}
                          </span>
                          <span className="tabular-nums text-stone-500">{v.games}</span>
                          <WdlBar w={v.wdl} />
                          <span className="w-9 text-right tabular-nums">{score(v.wdl).toFixed(0)}%</span>
                        </div>
                      ))}
                    <div className="flex gap-3 pt-1 text-xs">
                      <button className="text-[#81b64c] hover:underline" onClick={() => onExplore(r.name)}>
                        Explore moves
                      </button>
                      <Link className="text-[#81b64c] hover:underline" to={`/puzzles?opening=${encodeURIComponent(r.name)}`}>
                        Train this opening
                      </Link>
                    </div>
                  </div>
                </td>
              </tr>
            )}
          </Fragment>
        ))}
      </tbody>
    </table>
  )
}

function RepertoireExplorer(props: { games: GameRecord[]; color: 'white' | 'black'; family?: string; onClose: () => void }) {
  const tree = useMemo(
    () =>
      repertoireTree(props.games, props.color, 16, props.family ? (g) => (g.opening ?? '').split(':')[0].trim() === props.family : undefined),
    [props.games, props.color, props.family],
  )
  const [path, setPath] = useState<string[]>([])
  let node: TreeNode = tree
  for (const san of path) node = node.children.get(san) ?? node
  const children = [...node.children.values()].sort((a, b) => b.games - a.games)
  const myTurn = (path.length % 2 === 0) === (props.color === 'white')

  return (
    <Card
      title={`Your moves as ${props.color === 'white' ? 'White' : 'Black'}${props.family ? ` · ${props.family}` : ''}`}
      action={
        <button className="text-xs text-stone-500 hover:underline" onClick={props.onClose}>
          Close
        </button>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-1 font-mono text-sm">
        <button className="chip bg-black/5 dark:bg-white/5" onClick={() => setPath([])}>
          Start
        </button>
        {path.map((san, i) => (
          <button key={i} className="chip bg-black/5 dark:bg-white/5" onClick={() => setPath(path.slice(0, i + 1))}>
            {i % 2 === 0 ? `${i / 2 + 1}.` : ''}
            {san}
          </button>
        ))}
      </div>
      <div className="mb-2 text-xs text-stone-500">
        {node.games} games reach this position · {myTurn ? 'your move' : "opponent's move"}
      </div>
      {children.length === 0 ? (
        <Empty>No further moves in your games.</Empty>
      ) : (
        <div className="space-y-1">
          {children.slice(0, 12).map((c) => (
            <button
              key={c.san}
              onClick={() => setPath([...path, c.san])}
              className="grid w-full grid-cols-[4.5rem_4rem_1fr_3rem] items-center gap-3 rounded px-2 py-1 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5"
            >
              <span className="font-mono font-semibold">{c.san}</span>
              <span className="tabular-nums text-stone-500">
                {c.games} <span className="text-xs">({((c.games / node.games) * 100).toFixed(0)}%)</span>
              </span>
              <WdlBar w={c.wdl} />
              <span className="text-right tabular-nums">{score(c.wdl).toFixed(0)}%</span>
            </button>
          ))}
        </div>
      )}
    </Card>
  )
}

// ---------- Review-based insights ----------

function ReviewInsights({ games, mistakes }: { games: GameRecord[]; mistakes: ReturnType<typeof mistakeProfile> }) {
  const batch = useBatch()
  const recent = useMemo(() => [...games].sort((a, b) => b.date - a.date), [games])
  const analyseRecent = (n: number) => batch.enqueue(recent.slice(0, n).map((g) => g.id))
  const running = batch.total > 0

  return (
    <Card
      title="Mistakes & accuracy"
      note={`From ${mistakes.analysed} reviewed game${mistakes.analysed === 1 ? '' : 's'} of ${games.length}. Reviews run in your browser.`}
      action={
        running ? (
          <div className="flex items-center gap-2 text-xs text-stone-500">
            Reviewing {batch.done}/{batch.total}…
            <button className="underline" onClick={batch.cancel}>
              Stop
            </button>
          </div>
        ) : (
          <div className="flex gap-1">
            {[20, 50, 100].map((n) => (
              <button key={n} className="btn-ghost px-2 py-1 text-xs" onClick={() => analyseRecent(n)}>
                Review last {n}
              </button>
            ))}
          </div>
        )
      }
    >
      {batch.error && <div className="mb-2 text-sm text-red-500">{batch.error}</div>}
      {mistakes.analysed === 0 && mistakes.accuracyTrend.length === 0 ? (
        <Empty>Review some games to see where you lose points.</Empty>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1fr_1.3fr]">
          <div className="space-y-4">
            {mistakes.analysed > 0 && (
              <>
                <div className="grid grid-cols-4 gap-2">
                  {(['inaccuracy', 'mistake', 'miss', 'blunder'] as const).map((c) => (
                    <div key={c} className="rounded-lg bg-black/[0.03] p-2 text-center dark:bg-white/[0.04]">
                      <div className="flex justify-center">
                        <ClassIcon cls={c} size={20} />
                      </div>
                      <div className="mt-1 text-lg font-bold tabular-nums">{mistakes.perGame[c].toFixed(1)}</div>
                      <div className="text-[11px] capitalize text-stone-500">{c === 'miss' ? 'misses' : c === 'inaccuracy' ? 'inaccuracies' : `${c}s`} / game</div>
                    </div>
                  ))}
                </div>
                <div>
                  <div className="mb-1 text-xs font-medium text-stone-500">Mistakes + blunders per 100 moves, by phase</div>
                  <div className="space-y-2">
                    {mistakes.byPhase.map((p) => {
                      const rate = p.moves ? ((p.blunders + p.mistakes) / p.moves) * 100 : 0
                      const max = Math.max(...mistakes.byPhase.map((x) => (x.moves ? ((x.blunders + x.mistakes) / x.moves) * 100 : 0)), 1)
                      return (
                        <div key={p.phase} className="grid grid-cols-[6rem_1fr_3rem] items-center gap-2 text-sm" title={`${p.blunders} blunders, ${p.mistakes} mistakes in ${p.moves} moves`}>
                          <span>{p.phase}</span>
                          <div className="h-3 rounded-r bg-black/5 dark:bg-white/5">
                            <div className="h-full rounded-r bg-[var(--series-1)]" style={{ width: `${(rate / max) * 100}%` }} />
                          </div>
                          <span className="text-right tabular-nums">{rate.toFixed(1)}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
          <div>
            <div className="mb-1 text-xs font-medium text-stone-500">Accuracy per game</div>
            {mistakes.accuracyTrend.length < 2 ? (
              <Empty>Need at least two games with accuracy.</Empty>
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={mistakes.accuracyTrend} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis
                    dataKey="date"
                    type="number"
                    scale="time"
                    domain={['dataMin', 'dataMax']}
                    tickFormatter={dateTick(mistakes.accuracyTrend[0].date, mistakes.accuracyTrend[mistakes.accuracyTrend.length - 1].date)}
                    tick={{ fill: 'var(--chart-text)', fontSize: 11 }}
                    stroke="var(--chart-grid)"
                    minTickGap={40}
                  />
                  <YAxis domain={[0, 100]} tick={{ fill: 'var(--chart-text)', fontSize: 11 }} stroke="var(--chart-grid)" />
                  <Tooltip
                    content={({ active, payload }) =>
                      active && payload?.[0] ? (
                        <ChartTip>
                          <b>{payload[0].payload.accuracy.toFixed(1)}%</b> · {formatDate(payload[0].payload.date)}
                        </ChartTip>
                      ) : null
                    }
                  />
                  <Line type="monotone" dataKey="accuracy" stroke="var(--series-1)" strokeWidth={2} dot={{ r: 2 }} activeDot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}

// ---------- Small pieces ----------

/** Axis date labels: days for short spans, months for long ones. */
const dateTick = (from: number, to: number) => (d: number) =>
  new Date(d).toLocaleDateString(
    undefined,
    to - from < 2 * 86400_000
      ? { hour: 'numeric', minute: '2-digit' }
      : to - from < 90 * 86400_000
        ? { month: 'short', day: 'numeric' }
        : { month: 'short', year: '2-digit' },
  )

function Card(props: { title: string; note?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{props.title}</h2>
          {props.note && <p className="text-xs text-stone-500">{props.note}</p>}
        </div>
        {props.action}
      </div>
      {props.children}
    </section>
  )
}

function Tile(props: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="card p-4">
      <div className="text-xs capitalize text-stone-500">{props.label}</div>
      <div className="text-2xl font-bold tabular-nums">{props.value}</div>
      {props.sub && <div className="text-xs text-stone-500">{props.sub}</div>}
    </div>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="py-6 text-center text-sm text-stone-500">{children}</div>
}

function ChartTip({ children }: { children: React.ReactNode }) {
  return <div className="rounded-md bg-stone-900 px-2 py-1 text-xs text-white shadow-lg">{children}</div>
}

function WdlText({ w }: { w: Wdl }) {
  return (
    <span>
      {w.win}W · {w.draw}D · {w.loss}L
    </span>
  )
}

/** Stacked win/draw/loss bar; numbers are in the tooltip and beside it, not colour alone. */
function WdlBar({ w }: { w: Wdl }) {
  const t = total(w) || 1
  return (
    <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded" title={`${w.win} wins · ${w.draw} draws · ${w.loss} losses`}>
      {w.win > 0 && <div style={{ width: `${(w.win / t) * 100}%`, background: 'var(--win)' }} />}
      {w.draw > 0 && <div style={{ width: `${(w.draw / t) * 100}%`, background: 'var(--draw)' }} />}
      {w.loss > 0 && <div style={{ width: `${(w.loss / t) * 100}%`, background: 'var(--loss)' }} />}
    </div>
  )
}

function WdlRow({ label, w }: { label: string; w: Wdl }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-3 text-sm">
      <span className="truncate capitalize">{label}</span>
      <WdlBar w={w} />
      <span className="w-28 text-right text-xs tabular-nums text-stone-500">
        {total(w) ? `${score(w).toFixed(0)}% · ${total(w)} games` : '—'}
      </span>
    </div>
  )
}

function TermList({ title, m }: { title: string; m: Map<string, number> }) {
  const entries = [...m.entries()].sort((a, b) => b[1] - a[1])
  const sum = entries.reduce((s, [, n]) => s + n, 0) || 1
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-stone-500">{title}</div>
      {entries.length === 0 && <div className="text-stone-500">—</div>}
      {entries.map(([k, n]) => (
        <div key={k} className="flex justify-between">
          <span className="capitalize">{k}</span>
          <span className="tabular-nums text-stone-500">
            {n} ({((n / sum) * 100).toFixed(0)}%)
          </span>
        </div>
      ))}
    </div>
  )
}

function ScoreBars({ data }: { data: { label: string; w: Wdl }[] }) {
  const rows = data.map((d) => ({ label: d.label, score: total(d.w) ? score(d.w) : 0, games: total(d.w) }))
  return (
    <ResponsiveContainer width="100%" height={180}>
      <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
        <XAxis dataKey="label" tick={{ fill: 'var(--chart-text)', fontSize: 11 }} stroke="var(--chart-grid)" interval="preserveStartEnd" />
        <YAxis domain={[0, 100]} tick={{ fill: 'var(--chart-text)', fontSize: 11 }} stroke="var(--chart-grid)" />
        <Tooltip
          cursor={{ fill: 'var(--chart-grid)' }}
          content={({ active, payload }) =>
            active && payload?.[0] ? (
              <ChartTip>
                {payload[0].payload.label}: <b>{payload[0].payload.score.toFixed(0)}%</b> score in {payload[0].payload.games} games
              </ChartTip>
            ) : null
          }
        />
        <Bar dataKey="score" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  )
}
