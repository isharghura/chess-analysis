import type { GameRecord, TimeClass } from '../db/db'
import { score, total, type MistakeProfile, type Overview, type Wdl } from './compute'

export type InsightIcon = 'color' | 'timeControl' | 'phase' | 'clock' | 'upset' | 'length' | 'when' | 'timeout'

export interface Insight {
  id: string
  icon: InsightIcon
  /** good = a strength, bad = something to work on. */
  tone: 'good' | 'bad' | 'neutral'
  text: string
  /** How notable it is, for ordering; bigger first. */
  weight: number
}

const MIN_GAMES = 10
const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']
const enough = (w: Wdl | undefined): w is Wdl => !!w && total(w) >= MIN_GAMES
const pct = (x: number) => `${Math.round(x)}%`

function hourLabel(h: number) {
  const fmt = (x: number) => `${x % 12 || 12}${x < 12 ? 'am' : 'pm'}`
  return `${fmt(h)}–${fmt((h + 3) % 24)}`
}

/**
 * Short, plain-language findings from your stats, strongest first. Each needs
 * enough games behind it ({@link MIN_GAMES}) to mean something.
 */
export function insights(o: Overview, mistakes: MistakeProfile, games: GameRecord[], max = 4): Insight[] {
  const out: Insight[] = []
  const all = score(o.all)

  // White vs Black.
  const { white, black } = o.byColor
  if (enough(white) && enough(black)) {
    const d = score(white) - score(black)
    if (Math.abs(d) >= 6) {
      const [hi, lo] = d > 0 ? (['White', 'Black'] as const) : (['Black', 'White'] as const)
      out.push({
        id: 'color',
        icon: 'color',
        tone: 'neutral',
        text: `You score ${pct(Math.max(score(white), score(black)))} as ${hi} but ${pct(Math.min(score(white), score(black)))} as ${lo}.`,
        weight: Math.abs(d),
      })
    }
  }

  // Best vs worst time control, by score.
  const tcs = (Object.entries(o.byTimeClass) as [TimeClass, Wdl][]).filter(([, w]) => enough(w))
  if (tcs.length >= 2) {
    tcs.sort((a, b) => score(b[1]) - score(a[1]))
    const [best, worst] = [tcs[0], tcs[tcs.length - 1]]
    const d = score(best[1]) - score(worst[1])
    if (d >= 8)
      out.push({
        id: 'timeControl',
        icon: 'timeControl',
        tone: 'neutral',
        text: `${best[0][0].toUpperCase()}${best[0].slice(1)} suits you: ${pct(score(best[1]))} there vs ${pct(score(worst[1]))} in ${worst[0]}.`,
        weight: d,
      })
  }

  // The phase where errors pile up.
  const phases = mistakes.byPhase.filter((p) => p.moves >= 60).map((p) => ({ ...p, rate: ((p.blunders + p.mistakes) / p.moves) * 100 }))
  if (phases.length >= 2) {
    phases.sort((a, b) => b.rate - a.rate)
    const [worst, best] = [phases[0], phases[phases.length - 1]]
    if (worst.rate >= 1.5 * Math.max(best.rate, 0.5) && worst.rate - best.rate >= 1)
      out.push({
        id: 'phase',
        icon: 'phase',
        tone: 'bad',
        text: `Your mistakes pile up in the ${worst.phase.toLowerCase()}: ${worst.rate.toFixed(1)} per 100 moves, vs ${best.rate.toFixed(1)} in the ${best.phase.toLowerCase()}.`,
        weight: (worst.rate / Math.max(best.rate, 0.5)) * 6,
      })
  }

  // Blunders in time trouble.
  const blunders = mistakes.perGame.blunder * mistakes.analysed
  if (blunders >= 5 && mistakes.lowClockBlunders / blunders >= 0.3)
    out.push({
      id: 'clock',
      icon: 'clock',
      tone: 'bad',
      text: `${pct((mistakes.lowClockBlunders / blunders) * 100)} of your blunders come with under 30 seconds left.`,
      weight: (mistakes.lowClockBlunders / blunders) * 30,
    })

  // Punching up.
  const up = o.byOppDiff.filter((b) => b.label.startsWith('+') || b.label.startsWith('>')).reduce(
    (w, b) => ({ win: w.win + b.wdl.win, draw: w.draw + b.wdl.draw, loss: w.loss + b.wdl.loss }),
    { win: 0, draw: 0, loss: 0 },
  )
  if (enough(up) && score(up) >= 45)
    out.push({
      id: 'upset',
      icon: 'upset',
      tone: 'good',
      text: `Giant killer: you score ${pct(score(up))} against higher-rated opponents.`,
      weight: score(up) - 35,
    })

  // Long games vs short games.
  const short = o.byLength[0]?.wdl
  const long = o.byLength[o.byLength.length - 1]?.wdl
  if (enough(short) && enough(long)) {
    const d = score(long) - score(short)
    if (Math.abs(d) >= 10)
      out.push({
        id: 'length',
        icon: 'length',
        tone: d > 0 ? 'good' : 'bad',
        text:
          d > 0
            ? `You get stronger as games go on: ${pct(score(long))} in games over 60 moves.`
            : `Long games are your weak spot: ${pct(score(long))} in games over 60 moves, ${pct(score(short))} in short ones.`,
        weight: Math.abs(d),
      })
  }

  // Best and worst time to play: 3-hour blocks per weekday.
  let bestBlock: { day: number; hour: number; w: Wdl } | null = null
  for (let day = 0; day < 7; day++)
    for (let hour = 0; hour < 24; hour += 3) {
      const w = o.byWeekdayHour[day].slice(hour, hour + 3).reduce(
        (a, b) => ({ win: a.win + b.win, draw: a.draw + b.draw, loss: a.loss + b.loss }),
        { win: 0, draw: 0, loss: 0 },
      )
      if (enough(w) && (!bestBlock || score(w) > score(bestBlock.w))) bestBlock = { day, hour, w }
    }
  if (bestBlock && score(bestBlock.w) - all >= 8)
    out.push({
      id: 'when',
      icon: 'when',
      tone: 'good',
      text: `Your best time to play: ${WEEKDAYS[bestBlock.day]} ${hourLabel(bestBlock.hour)} (${pct(score(bestBlock.w))} vs ${pct(all)} overall).`,
      weight: score(bestBlock.w) - all,
    })

  // Losing on time.
  const losses = o.all.loss
  const timeouts = games.filter((g) => g.userResult === 'loss' && g.termination === 'time').length
  if (losses >= MIN_GAMES && timeouts / losses >= 0.25)
    out.push({
      id: 'timeout',
      icon: 'timeout',
      tone: 'bad',
      text: `${pct((timeouts / losses) * 100)} of your losses are on time. The clock is beating you more than your opponents are.`,
      weight: (timeouts / losses) * 30,
    })

  return out.sort((a, b) => b.weight - a.weight).slice(0, max)
}
