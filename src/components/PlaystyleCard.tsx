import {
  Castle,
  CircleAlert,
  Clock,
  Crosshair,
  Dices,
  Fingerprint,
  GraduationCap,
  Mountain,
  Palette,
  Puzzle,
  Sparkles,
  Swords,
  ThumbsUp,
  TrendingUp,
  Trophy,
  type LucideIcon,
} from 'lucide-react'
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer } from 'recharts'
import type { Insight, InsightIcon } from '../stats/insights'
import { ARCHETYPES, type Archetype, type Playstyle, type Traits } from '../stats/playstyle'
import { Card, Empty } from './statsUi'

const ARCHETYPE_ICON: Record<Archetype, LucideIcon> = {
  berserker: Swords,
  gambler: Dices,
  sniper: Crosshair,
  professor: GraduationCap,
  fortress: Castle,
  grinder: Mountain,
  improviser: Sparkles,
}

const TRAIT_LABEL: Record<keyof Traits, string> = {
  aggression: 'Aggression',
  tactics: 'Tactics',
  solidity: 'Solidity',
  speed: 'Speed',
  endgame: 'Endgame',
}

const TRAIT_HELP: Record<keyof Traits, string> = {
  aggression: 'Captures, checks, sacrifices, pawn storms and early queen moves',
  tactics: 'How often your best moves are captures or checks',
  solidity: 'Few big swings or blunders, and castling early',
  speed: 'How fast you move for the time control',
  endgame: 'Endgame accuracy compared with the rest of your game',
}

export function PlaystyleCard({ style }: { style: Playstyle | null }) {
  if (!style)
    return (
      <Card title="Your playstyle" icon={Fingerprint}>
        <Empty>Play at least 10 games to get a playstyle.</Empty>
      </Card>
    )
  const a = ARCHETYPES[style.archetype]
  const Icon = ARCHETYPE_ICON[style.archetype]
  const data = (Object.keys(TRAIT_LABEL) as (keyof Traits)[]).map((k) => ({ trait: TRAIT_LABEL[k], value: style.traits[k], key: k }))
  return (
    <Card
      title="Your playstyle"
      icon={Fingerprint}
      note={`From ${style.games} games${style.reviewed ? `, ${style.reviewed} reviewed` : '. Review some games for tactics, solidity and endgame'}. Just for fun.`}
    >
      <div className="flex items-center gap-3 rounded-xl bg-[var(--series-1)]/10 p-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--series-1)] text-white">
          <Icon size={26} aria-hidden />
        </div>
        <div>
          <div className="text-lg font-bold">{a.name}</div>
          <div className="text-sm text-stone-600 dark:text-stone-300">{a.blurb}</div>
        </div>
      </div>
      <div className="grid items-center gap-2 sm:grid-cols-[1fr_10rem]">
        <ResponsiveContainer width="100%" height={240}>
          <RadarChart data={data} outerRadius="62%" margin={{ top: 8, right: 36, bottom: 8, left: 36 }}>
            <PolarGrid stroke="var(--chart-grid)" />
            <PolarAngleAxis dataKey="trait" tick={{ fill: 'var(--chart-text)', fontSize: 11 }} />
            <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
            <Radar dataKey="value" stroke="var(--series-1)" strokeWidth={2} fill="var(--series-1)" fillOpacity={0.15} dot={{ r: 3 }} />
          </RadarChart>
        </ResponsiveContainer>
        {/* The values in text: the radar's table view. */}
        <div className="space-y-1.5">
          {data.map((d) => (
            <div key={d.key} title={TRAIT_HELP[d.key]}>
              <div className="flex justify-between text-xs">
                <span>{d.trait}</span>
                <span className="tabular-nums text-stone-500">{d.value}</span>
              </div>
              <div className="h-1.5 rounded-full bg-black/5 dark:bg-white/5">
                <div className="h-full rounded-full bg-[var(--series-1)]" style={{ width: `${d.value}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </Card>
  )
}

const INSIGHT_ICON: Record<InsightIcon, LucideIcon> = {
  color: Palette,
  timeControl: Clock,
  phase: Puzzle,
  clock: Clock,
  upset: Trophy,
  length: TrendingUp,
  when: Sparkles,
  timeout: Clock,
}

const TONE: Record<Insight['tone'], { color: string; Badge: LucideIcon }> = {
  good: { color: 'var(--win)', Badge: ThumbsUp },
  bad: { color: 'var(--loss)', Badge: CircleAlert },
  neutral: { color: 'var(--series-1)', Badge: Sparkles },
}

/** A row of short findings, each with an icon and a strength / to-work-on marker. */
export function InsightCards({ items }: { items: Insight[] }) {
  if (items.length === 0) return null
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((i) => {
        const Icon = INSIGHT_ICON[i.icon]
        const tone = TONE[i.tone]
        return (
          <div key={i.id} className="card flex gap-3 p-3.5">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
              style={{ background: `color-mix(in srgb, ${tone.color} 16%, transparent)`, color: tone.color }}
            >
              <Icon size={18} aria-hidden />
            </div>
            <div className="min-w-0 text-sm">
              <div className="mb-0.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                <tone.Badge size={11} aria-hidden />
                {i.tone === 'good' ? 'Strength' : i.tone === 'bad' ? 'Work on' : 'Pattern'}
              </div>
              {i.text}
            </div>
          </div>
        )
      })}
    </div>
  )
}
