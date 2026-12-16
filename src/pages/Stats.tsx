import { useLiveQuery } from 'dexie-react-hooks'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, CalendarDays, Clock, Target, Flag, Flame, Gamepad2, Ruler, Swords, Timer, TrendingDown, TrendingUp, Trophy, Zap } from 'lucide-react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useBatch } from '../analysis/batch'
import { RANGES, TIME_CLASSES } from '../stats/filters'
import { Card, Tile, Empty, ChartTip, WdlText, WdlBar, WdlRow, TermList } from '../components/statsUi'
import { MiniBoard, ResultStrip, ScoreHeatmap, Sparkline, WdlDonut, WdlLegend } from '../components/statsVisuals'
import { TIME_CLASS_ICON } from '../components/icons'
import { InsightCards, PlaystyleCard } from '../components/PlaystyleCard'
import { AchievementsCard } from '../components/Achievements'
import { useAchievements } from '../achievements/useAchievements'
import { insights } from '../stats/insights'
import { playstyle } from '../stats/playstyle'
import { ClassIcon } from '../components/ClassIcon'
import { db, type AnalysisRecord, type GameRecord, type TimeClass } from '../db/db'
import { dateTick, formatDate } from '../lib/format'
import { PHASES } from '../lib/chess'
import { phaseGrade } from '../analysis/accuracy'
import { familyFen, loadBook } from '../openings/book'
import { accountKey, useSettings } from '../settings'
import { isFriendGame } from '../import/owner'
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
        !isFriendGame(g) &&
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
        <Link to="/" className="text-accent underline">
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
      <StatsAchievements />
    </div>
  )
}

function StatsAchievements() {
  const a = useAchievements()
  return a ? <AchievementsCard list={a.list} /> : null
}

function StatsBody({ games, analyses, timeClass }: { games: GameRecord[]; analyses: Map<string, AnalysisRecord>; timeClass: TimeClass | 'all' }) {
  const dark = useSettings((s) => s.uiTheme === 'dark')
  const o = useMemo(() => overview(games), [games])
  const openings = useMemo(() => openingStats(games, analyses), [games, analyses])
  const mistakes = useMemo(() => mistakeProfile(games, analyses), [games, analyses])
  const time = useMemo(() => timeUsage(games), [games])
  const found = useMemo(() => insights(o, mistakes, games), [o, mistakes, games])
  const style = useMemo(() => playstyle(games, analyses), [games, analyses])
  const mostPlayedTc = (Object.entries(o.byTimeClass) as [TimeClass, Wdl][]).sort((a, b) => total(b[1]) - total(a[1]))[0]?.[0] ?? 'blitz'
  const [ratingTc, setRatingTc] = useState<TimeClass | null>(null)
  const tc = timeClass !== 'all' ? timeClass : (ratingTc ?? mostPlayedTc)
  const ratings = useMemo(() => ratingHistory(games, tc), [games, tc])
  const reviewedCount = games.filter((g) => analyses.has(g.id)).length
  const ratingDelta = ratings.length > 1 ? ratings[ratings.length - 1].rating - ratings[Math.max(0, ratings.length - 31)].rating : 0

  return (
    <div className="space-y-5">
      <InsightCards items={found} />

      {/* Headline tiles */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Tile icon={Gamepad2} label="Games" value={total(o.all).toLocaleString()} sub={`${reviewedCount} reviewed`} />
        <Tile
          icon={Trophy}
          accent="var(--win)"
          label="Score"
          value={`${score(o.all).toFixed(1)}%`}
          sub={<WdlText w={o.all} />}
          visual={<WdlDonut w={o.all} size={56} />}
        />
        <Tile
          icon={ratingDelta < 0 ? TrendingDown : TrendingUp}
          label={`${tc} rating`}
          value={ratings.at(-1)?.rating ?? '–'}
          sub={ratings.length ? `${ratingDelta >= 0 ? '+' : ''}${ratingDelta} recently · peak ${Math.max(...ratings.map((r) => r.rating))}` : undefined}
          visual={<Sparkline values={ratings.slice(-30).map((r) => r.rating)} width={96} />}
        />
        <Tile
          icon={Flame}
          accent="#e6912c"
          label="Win streak"
          value={o.streak.current}
          sub={
            <span className="flex flex-col gap-1">
              best {o.streak.best}
              <ResultStrip results={o.recent} />
            </span>
          }
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <Card title="Rating" icon={TrendingUp}>
          {timeClass === 'all' && (
            <div className="mb-2 flex flex-wrap gap-1">
              {TIME_CLASSES.filter((t) => o.byTimeClass[t]).map((t) => {
                const Icon = TIME_CLASS_ICON[t]
                return (
                  <button
                    key={t}
                    onClick={() => setRatingTc(t)}
                    className={`chip flex items-center gap-1 capitalize ${tc === t ? 'bg-accent text-accent-ink' : 'bg-black/5 dark:bg-white/5'}`}
                  >
                    <Icon size={12} aria-hidden />
                    {t}
                  </button>
                )
              })}
            </div>
          )}
          {ratings.length < 2 ? (
            <Empty>Not enough rated {tc} games.</Empty>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={ratings} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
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
                <Area type="monotone" dataKey="rating" stroke="var(--series-1)" strokeWidth={2} fill="var(--series-1)" fillOpacity={0.1} dot={false} activeDot={{ r: 4 }} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </Card>
        <Card title="Results" icon={Trophy}>
          <div className="mb-4 flex flex-wrap items-center justify-around gap-2">
            {(['white', 'black'] as const).map((c) => (
              <div key={c} className="flex flex-col items-center gap-1.5">
                <WdlDonut w={o.byColor[c]} size={96} label={`${total(o.byColor[c])} games`} />
                <span className="flex items-center gap-1.5 text-xs font-medium">
                  <span className={`h-3 w-3 rounded-sm ring-1 ring-black/30 ${c === 'white' ? 'bg-white' : 'bg-stone-800'}`} />
                  As {c === 'white' ? 'White' : 'Black'}
                </span>
              </div>
            ))}
            <WdlLegend w={o.all} />
          </div>
          <div className="space-y-3 border-t border-black/5 pt-3 dark:border-white/5">
            {TIME_CLASSES.filter((t) => o.byTimeClass[t]).map((t) => {
              const Icon = TIME_CLASS_ICON[t]
              return (
                <WdlRow
                  key={t}
                  label={
                    <span className="flex items-center gap-1.5 capitalize">
                      <Icon size={14} className="text-stone-500" aria-hidden />
                      {t}
                    </span>
                  }
                  w={o.byTimeClass[t]!}
                />
              )
            })}
          </div>
        </Card>
      </div>

      <OpeningsSection openings={openings} games={games} />

      <div className="grid gap-5 lg:grid-cols-2">
        <PlaystyleCard style={style} />
        <ReviewInsights games={games} mistakes={mistakes} />
      </div>

      <Card title="When you play best" icon={CalendarDays} note="Your score by weekday and hour. Cells need 3+ games to be coloured.">
        <ScoreHeatmap grid={o.byWeekdayHour} dark={dark} />
      </Card>

      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Vs opponent rating" icon={Swords}>
          <div className="space-y-3">
            {o.byOppDiff.map((b) => (
              <WdlRow key={b.label} label={b.label} w={b.wdl} />
            ))}
          </div>
        </Card>
        <Card title="By game length" icon={Ruler}>
          <div className="space-y-3">
            {o.byLength.map((b) => (
              <WdlRow key={b.label} label={b.label} w={b.wdl} />
            ))}
          </div>
        </Card>
        <Card title="How your games end" icon={Flag}>
          <div className="grid grid-cols-2 gap-5 text-sm">
            <TermList title="Wins" m={o.terminations.wins} tone="win" />
            <TermList title="Losses" m={o.terminations.losses} tone="loss" />
          </div>
        </Card>
        <Card title="Time management" icon={Timer} note="Average seconds per move (with increment), from clock data">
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
              <Bar dataKey="seconds" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={24} />
            </BarChart>
          </ResponsiveContainer>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-500">
            <span className="flex items-center gap-1.5">
              <Clock size={14} aria-hidden /> Lost on time: <b className="text-stone-900 dark:text-stone-100">{time.timeouts}</b>
            </span>
            {mistakes.analysed > 0 && (
              <span className="flex items-center gap-1.5">
                <Zap size={14} aria-hidden /> Blunders under 30s: <b className="text-stone-900 dark:text-stone-100">{mistakes.lowClockBlunders}</b>
              </span>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}

// ---------- Openings ----------

function OpeningsSection({ openings, games }: { openings: OpeningRow[]; games: GameRecord[] }) {
  const [explore, setExplore] = useState<{ color: 'white' | 'black'; family?: string } | null>(null)
  // The opening book (for thumbnail positions) loads lazily.
  const [bookReady, setBookReady] = useState(false)
  useEffect(() => {
    loadBook().then(() => setBookReady(true))
  }, [])
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        {(['white', 'black'] as const).map((color) => (
          <Card
            key={color}
            icon={BookOpen}
            title={`Openings as ${color === 'white' ? 'White' : 'Black'}`}
            action={
              <button className="text-xs text-accent hover:underline" onClick={() => setExplore({ color })}>
                Explore your moves →
              </button>
            }
          >
            <OpeningTable
              rows={openings.filter((r) => r.color === color).slice(0, 10)}
              color={color}
              fenOf={bookReady ? familyFen : () => null}
              onExplore={(family) => setExplore({ color, family })}
            />
          </Card>
        ))}
      </div>
      {explore && <RepertoireExplorer games={games} color={explore.color} family={explore.family} onClose={() => setExplore(null)} />}
    </div>
  )
}

function OpeningTable(props: {
  rows: OpeningRow[]
  color: 'white' | 'black'
  fenOf: (family: string) => string | null
  onExplore: (family: string) => void
}) {
  const { rows, onExplore } = props
  const [open, setOpen] = useState<string | null>(null)
  if (rows.length === 0) return <Empty>No games.</Empty>
  return (
    <table className="w-full table-fixed text-sm">
      <thead>
        <tr className="text-left text-xs text-stone-500">
          <th className="pb-2 font-medium">Opening</th>
          <th className="w-12 pb-2 text-right font-medium sm:w-14">Games</th>
          <th className="hidden w-20 pb-2 pl-3 font-medium sm:table-cell">Results</th>
          <th className="w-12 pb-2 text-right font-medium sm:w-14">Score</th>
          <th className="w-14 pb-2 text-right font-medium" title="Average accuracy in reviewed games">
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
              <td className="max-w-0 py-1.5 pr-2" title={r.name}>
                <span className="flex items-center gap-2">
                  {(() => {
                    const fen = props.fenOf(r.name)
                    return fen ? <MiniBoard fen={fen} size={34} orientation={props.color} /> : <span className="h-[34px] w-[34px] shrink-0 rounded-[3px] bg-black/5 dark:bg-white/5" />
                  })()}
                  <span className="line-clamp-2 leading-snug sm:line-clamp-1">{r.name}</span>
                </span>
              </td>
              <td className="py-1.5 text-right tabular-nums">{r.games}</td>
              <td className="hidden py-1.5 pl-3 sm:table-cell">
                <WdlBar w={r.wdl} />
              </td>
              <td className="py-1.5 text-right tabular-nums">{score(r.wdl).toFixed(0)}%</td>
              <td className="py-1.5 text-right tabular-nums text-stone-500">
                {r.accuracy ? (
                  <span className="inline-flex items-center gap-1">
                    {r.accuracy.toFixed(0)}
                    <ClassIcon cls={phaseGrade(r.accuracy)} size={14} />
                  </span>
                ) : (
                  '–'
                )}
              </td>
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
                      <button className="text-accent hover:underline" onClick={() => onExplore(r.name)}>
                        Explore moves
                      </button>
                      <Link className="text-accent hover:underline" to={`/puzzles?opening=${encodeURIComponent(r.name)}`}>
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
      icon={Target}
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
        <div className="space-y-5">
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
                <div className="grid grid-cols-3 gap-2">
                  {PHASES.map((p) => {
                    const acc = mistakes.phaseAccuracy[p]
                    return (
                      <div key={p} className="flex flex-col items-center gap-1 rounded-lg bg-black/[0.03] p-2 dark:bg-white/[0.04]" title="Average move accuracy in this phase">
                        {acc === null ? <span className="h-6 text-stone-500">–</span> : <ClassIcon cls={phaseGrade(acc)} size={24} />}
                        <div className="text-sm font-bold tabular-nums">{acc === null ? '–' : `${acc.toFixed(0)}%`}</div>
                        <div className="text-[11px] capitalize text-stone-500">{p}</div>
                      </div>
                    )
                  })}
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
