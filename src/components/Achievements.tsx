import {
  Book,
  Bot,
  CalendarRange,
  Crown,
  Flame,
  Gem,
  Ghost,
  Hash,
  Lock,
  Moon,
  Mountain,
  Puzzle,
  Rocket,
  Scale,
  Search,
  Shield,
  Sparkles,
  Swords,
  Target,
  Timer,
  TrendingDown,
  TrendingUp,
  Trophy,
  Undo2,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import type { Achievement, AchievementIcon, Tier } from '../achievements/achievements'
import type { WeekReport } from '../achievements/report'
import { dismissToast, useAchievementToasts } from '../achievements/store'
import { ClassIcon } from './ClassIcon'
import { CLASS_META } from './classMeta'
import { MiniBoard, WdlDonut } from './statsVisuals'
import { Card } from './statsUi'

const ICON: Record<AchievementIcon, LucideIcon> = {
  sparkles: Sparkles,
  gem: Gem,
  shield: Shield,
  target: Target,
  comeback: Undo2,
  giant: Swords,
  flame: Flame,
  rocket: Rocket,
  hundred: Hash,
  mountain: Mountain,
  crown: Crown,
  timer: Timer,
  book: Book,
  scale: Scale,
  search: Search,
  horse: Trophy,
  ghost: Ghost,
  puzzle: Puzzle,
  zap: Zap,
  bot: Bot,
  moon: Moon,
}

const TIER: Record<Tier, { ring: string; fill: string; label: string }> = {
  bronze: { ring: '#c0814a', fill: 'linear-gradient(135deg, #e3a76f, #a5653a)', label: 'Bronze' },
  silver: { ring: '#a7b0ba', fill: 'linear-gradient(135deg, #e4e9ee, #8e98a3)', label: 'Silver' },
  gold: { ring: '#e0b13a', fill: 'linear-gradient(135deg, #ffd866, #c98f10)', label: 'Gold' },
}

export function Badge({ a, size = 52 }: { a: Achievement; size?: number }) {
  const Icon = a.icon === 'horse' ? KnightIcon : ICON[a.icon]
  const t = TIER[a.tier]
  return (
    <div
      className={`relative flex shrink-0 items-center justify-center rounded-2xl ${a.unlocked ? '' : 'opacity-35 grayscale'}`}
      style={{ width: size, height: size, background: a.unlocked ? t.fill : 'var(--chart-grid)', boxShadow: a.unlocked ? `0 0 0 2px ${t.ring}55, 0 3px 0 ${t.ring}` : undefined }}
    >
      <Icon size={size * 0.5} className={a.unlocked ? 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]' : 'text-stone-500'} aria-hidden />
      {!a.unlocked && (
        <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-stone-500 text-white">
          <Lock size={11} aria-hidden />
        </span>
      )}
    </div>
  )
}

/** Lucide has no knight; a small chess knight in the same stroke style. */
function KnightIcon(props: { size?: number; className?: string }) {
  return (
    <svg width={props.size} height={props.size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={props.className}>
      <path d="M8 21h10M9 17h8l-1-5 2-2-1-4-3-2h-3L7 8l-1 4 3 1 2-1-3 5Z" />
    </svg>
  )
}

export function AchievementsCard({ list }: { list: Achievement[] }) {
  const unlocked = list.filter((a) => a.unlocked)
  // Earned first (newest first), then the closest to being earned.
  const sorted = [
    ...unlocked.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)),
    ...list
      .filter((a) => !a.unlocked)
      .sort((a, b) => (b.progress ? b.progress.value / b.progress.goal : 0) - (a.progress ? a.progress.value / a.progress.goal : 0)),
  ]
  return (
    <Card title="Achievements" icon={Trophy} note={`${unlocked.length} of ${list.length} earned`}>
      <div className="mb-3 h-2 overflow-hidden rounded-full bg-black/5 dark:bg-white/5">
        <div className="h-full rounded-full bg-[#e0b13a]" style={{ width: `${(unlocked.length / list.length) * 100}%` }} />
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {sorted.map((a) => {
          const body = (
            <>
              <Badge a={a} size={44} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-sm font-semibold">
                  <span className="truncate">{a.name}</span>
                  {a.unlocked && <span className="text-[10px] font-medium uppercase tracking-wide text-stone-500">{TIER[a.tier].label}</span>}
                </div>
                <div className="truncate text-xs text-stone-500">{a.description}</div>
                {!a.unlocked && a.progress && (
                  <div className="mt-1 flex items-center gap-2">
                    <div className="h-1.5 flex-1 rounded-full bg-black/5 dark:bg-white/5">
                      <div className="h-full rounded-full bg-[var(--series-1)]" style={{ width: `${(a.progress.value / a.progress.goal) * 100}%` }} />
                    </div>
                    <span className="text-[11px] tabular-nums text-stone-500">
                      {a.progress.value}/{a.progress.goal}
                    </span>
                  </div>
                )}
                {a.unlocked && a.at && <div className="text-[11px] text-stone-500">{new Date(a.at).toLocaleDateString()}</div>}
              </div>
            </>
          )
          return a.unlocked && a.gameId ? (
            <Link key={a.id} to={`/review/${encodeURIComponent(a.gameId)}`} className="flex items-center gap-3 rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/5" title="Open the game">
              {body}
            </Link>
          ) : (
            <div key={a.id} className="flex items-center gap-3 rounded-xl p-2">
              {body}
            </div>
          )
        })}
      </div>
    </Card>
  )
}

/** Pops up in the corner when you earn a badge. */
export function AchievementToasts() {
  const { badges, key } = useAchievementToasts()
  const count = badges.length
  useEffect(() => {
    if (count === 0) return
    const t = setTimeout(dismissToast, Math.min(10_000, 5000 + count * 1000))
    return () => clearTimeout(t)
  }, [key, count])
  if (count === 0) return null
  const one = count === 1 ? badges[0] : null
  return (
    <div className="fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-50 flex sm:inset-x-auto sm:right-4 md:bottom-4 sm:w-80 animate-[toast-in_.35s_ease-out] items-center gap-3 rounded-2xl bg-stone-900 p-3 text-white shadow-2xl ring-1 ring-white/10" role="status">
      {one ? (
        <Badge a={one} size={48} />
      ) : (
        <div className="flex shrink-0 -space-x-4">
          {badges.slice(0, 3).map((a) => (
            <Badge key={a.id} a={a} size={40} />
          ))}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-[#e0b13a]">{one ? 'Achievement unlocked' : `${count} new badges`}</div>
        <div className="truncate font-bold">{one ? one.name : badges.map((a) => a.name).join(', ')}</div>
        <div className="truncate text-xs text-stone-400">{one ? one.description : 'See them all on the Stats page'}</div>
      </div>
      <button className="self-start text-stone-400 hover:text-white" onClick={dismissToast} aria-label="Dismiss">
        <X size={16} />
      </button>
    </div>
  )
}

const pct = (v: number | null) => (v === null ? '–' : `${v.toFixed(0)}%`)
function Delta({ now, before, suffix = '' }: { now: number | null; before: number | null; suffix?: string }) {
  if (now === null || before === null) return null
  const d = now - before
  if (Math.abs(d) < 0.5) return <span className="text-xs text-stone-500">same as last week</span>
  const Up = d > 0 ? TrendingUp : TrendingDown
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${d > 0 ? 'text-[var(--win)]' : 'text-[var(--loss)]'}`}>
      <Up size={12} aria-hidden /> {d > 0 ? '+' : ''}
      {d.toFixed(0)}
      {suffix} vs last week
    </span>
  )
}

export function WeeklyReportCard({ r, onPrev, onNext, canNext }: { r: WeekReport; onPrev: () => void; onNext: () => void; canNext: boolean }) {
  const fmt = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return (
    <Card
      title="Your week"
      icon={CalendarRange}
      note={`${fmt(r.start)} – ${fmt(r.end - 1)}`}
      action={
        <div className="flex gap-1 text-sm">
          <button className="btn-ghost !px-2 !py-1" onClick={onPrev} aria-label="Previous week">
            ←
          </button>
          <button className="btn-ghost !px-2 !py-1 disabled:opacity-30" onClick={onNext} disabled={!canNext} aria-label="Next week">
            →
          </button>
        </div>
      }
    >
      {r.games === 0 ? (
        <div className="py-6 text-center text-sm text-stone-500">No games this week{r.prev.games ? ` (${r.prev.games} the week before)` : ''}.</div>
      ) : (
        <div className="grid gap-4 md:grid-cols-[auto_1fr_1fr]">
          <div className="flex items-center gap-3">
            <WdlDonut w={r.wdl} size={84} label={`${r.games} games`} />
            <div className="space-y-1 text-sm">
              <div>
                <b>{r.wdl.win}</b> won · <b>{r.wdl.draw}</b> drawn · <b>{r.wdl.loss}</b> lost
              </div>
              <Delta now={r.score} before={r.prev.score} suffix="%" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <Stat label="Accuracy" value={pct(r.accuracy)} sub={<Delta now={r.accuracy} before={r.prev.accuracy} />} />
            <Stat
              label={r.rating ? `${r.rating.timeClass} rating` : 'Rating'}
              value={r.rating ? String(r.rating.to) : '–'}
              sub={
                r.rating ? (
                  <span className={`text-xs font-semibold ${r.rating.to >= r.rating.from ? 'text-[var(--win)]' : 'text-[var(--loss)]'}`}>
                    {r.rating.to >= r.rating.from ? '+' : ''}
                    {r.rating.to - r.rating.from} this week
                  </span>
                ) : null
              }
            />
            <Stat label="Puzzles solved" value={String(r.puzzlesSolved)} />
            <Stat
              label="Most mistakes in"
              value={r.mistakesByPhase ? r.mistakesByPhase.phase : '–'}
              sub={r.mistakesByPhase ? <span className="text-xs text-stone-500">{r.mistakesByPhase.count} mistakes</span> : r.reviewed ? null : <span className="text-xs text-stone-500">review games to see</span>}
            />
          </div>
          {r.bestMove ? (
            <Link
              to={`/review/${encodeURIComponent(r.bestMove.gameId)}?ply=${r.bestMove.ply}`}
              className="flex items-center gap-3 rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/5"
              title="See it in the review"
            >
              <MiniBoard fen={r.bestMove.fenBefore} size={96} orientation={r.bestMove.fenBefore.split(' ')[1] === 'w' ? 'white' : 'black'} arrow={r.bestMove.uci} />
              <div className="min-w-0 text-sm">
                <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">Move of the week</div>
                <div className="flex items-center gap-1.5 text-lg font-bold">
                  <ClassIcon cls={r.bestMove.cls} size={20} />
                  {Math.ceil(r.bestMove.ply / 2)}
                  {r.bestMove.ply % 2 ? '.' : '...'} {r.bestMove.san}
                </div>
                <div className="text-xs text-stone-500">
                  {CLASS_META[r.bestMove.cls].label} vs {r.bestMove.opponent}
                </div>
              </div>
            </Link>
          ) : (
            <div className="flex items-center text-sm text-stone-500">{r.reviewed ? 'No brilliant or great moves this week. Next week!' : 'Review this week’s games to find your move of the week.'}</div>
          )}
          {r.badges.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 md:col-span-3">
              <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">Badges earned</span>
              {r.badges.map((a) => (
                <span key={a.id} className="flex items-center gap-1.5 rounded-full bg-black/5 py-0.5 pl-0.5 pr-2.5 text-xs font-medium dark:bg-white/5">
                  <Badge a={a} size={22} /> {a.name}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}

function Stat(props: { label: string; value: string; sub?: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-black/[0.03] p-2 dark:bg-white/[0.04]">
      <div className="text-[11px] capitalize text-stone-500">{props.label}</div>
      <div className="text-lg font-bold capitalize tabular-nums">{props.value}</div>
      {props.sub}
    </div>
  )
}
