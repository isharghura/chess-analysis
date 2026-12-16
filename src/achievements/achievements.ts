import type { MoveReview } from '../analysis/types'
import type { AnalysisRecord, GameRecord, PuzzleAttempt } from '../db/db'
import { parseClocks, sanTokens } from '../import/pgn'

// Badges earned from your games, reviews and puzzles. Pure: everything is
// worked out from the database each time, so nothing extra is stored except
// which badges you have already been told about.

export type AchievementIcon =
  | 'sparkles'
  | 'gem'
  | 'shield'
  | 'target'
  | 'comeback'
  | 'giant'
  | 'flame'
  | 'rocket'
  | 'hundred'
  | 'mountain'
  | 'crown'
  | 'timer'
  | 'book'
  | 'scale'
  | 'search'
  | 'horse'
  | 'ghost'
  | 'puzzle'
  | 'zap'
  | 'bot'
  | 'moon'

export type Tier = 'bronze' | 'silver' | 'gold'

export interface Achievement {
  id: string
  name: string
  description: string
  icon: AchievementIcon
  tier: Tier
  unlocked: boolean
  /** When it was first earned (the game's date, or the puzzle attempt). */
  at?: number
  gameId?: string
  progress?: { value: number; goal: number }
}

export interface AchievementInput {
  /** Your own games (not friends'). */
  games: GameRecord[]
  analyses: Map<string, AnalysisRecord>
  /** Games against the Maia bot. */
  botGames?: GameRecord[]
  puzzleAttempts?: PuzzleAttempt[]
}

interface Def {
  id: string
  name: string
  description: string
  icon: AchievementIcon
  tier: Tier
  goal?: number
}

const DEFS: Def[] = [
  { id: 'first-brilliant', name: 'Brilliant!', description: 'Play a brilliant move', icon: 'sparkles', tier: 'bronze' },
  { id: 'brilliant-10', name: 'Genius at work', description: 'Play 10 brilliant moves', icon: 'gem', tier: 'gold', goal: 10 },
  { id: 'clean-sheet', name: 'Clean sheet', description: 'Win a game of 20+ moves with no mistakes or blunders', icon: 'shield', tier: 'silver' },
  { id: 'surgeon', name: 'Surgeon', description: '90%+ accuracy in a game of 20+ moves', icon: 'target', tier: 'silver' },
  { id: 'comeback', name: 'Comeback kid', description: 'Win a game you were losing badly', icon: 'comeback', tier: 'gold' },
  { id: 'giant-slayer', name: 'Giant slayer', description: 'Beat someone rated 200+ above you', icon: 'giant', tier: 'silver' },
  { id: 'streak-5', name: 'On fire', description: 'Win 5 games in a row', icon: 'flame', tier: 'bronze', goal: 5 },
  { id: 'streak-10', name: 'Unstoppable', description: 'Win 10 games in a row', icon: 'rocket', tier: 'gold', goal: 10 },
  { id: 'games-100', name: 'Centurion', description: 'Play 100 games', icon: 'hundred', tier: 'bronze', goal: 100 },
  { id: 'games-1000', name: 'Marathoner', description: 'Play 1,000 games', icon: 'mountain', tier: 'gold', goal: 1000 },
  { id: 'quick-mate', name: 'Quick kill', description: 'Checkmate in 15 moves or fewer', icon: 'crown', tier: 'bronze' },
  { id: 'photo-finish', name: 'Photo finish', description: 'Win with under 5 seconds on your clock', icon: 'timer', tier: 'silver' },
  { id: 'theorist', name: 'Theorist', description: 'Play 10 book moves in one game', icon: 'book', tier: 'bronze' },
  { id: 'both-sides', name: 'Both sides', description: 'Win 10 games as White and 10 as Black', icon: 'scale', tier: 'bronze', goal: 10 },
  { id: 'self-critic', name: 'Self-critic', description: 'Review 25 of your games', icon: 'search', tier: 'bronze', goal: 25 },
  { id: 'knight-rider', name: 'Knight rider', description: 'Promote a pawn to a knight', icon: 'horse', tier: 'silver' },
  { id: 'holy-hell', name: 'Holy hell', description: 'Capture en passant (in a reviewed game)', icon: 'ghost', tier: 'bronze' },
  { id: 'puzzles-25', name: 'Puzzle solver', description: 'Solve 25 puzzles', icon: 'puzzle', tier: 'bronze', goal: 25 },
  { id: 'puzzle-streak-10', name: 'In the zone', description: 'Solve 10 puzzles in a row', icon: 'zap', tier: 'silver', goal: 10 },
  { id: 'bot-slayer', name: 'Human after all', description: 'Beat the Maia bot at 1800 or higher', icon: 'bot', tier: 'silver' },
  { id: 'night-owl', name: 'Night owl', description: 'Win a game between midnight and 5am', icon: 'moon', tier: 'bronze' },
]

export const ACHIEVEMENT_COUNT = DEFS.length

const BAD = new Set(['mistake', 'miss', 'blunder'])
const mine = (g: GameRecord, a: AnalysisRecord): MoveReview[] => a.moves.filter((m) => m.color === g.userColor?.[0])
const won = (g: GameRecord) => g.userResult === 'win'

/** Is this pawn capture en passant? (The target square was empty.) */
function isEnPassant(m: MoveReview): boolean {
  if (!/^[a-h]x[a-h][36]$/.test(m.san)) return false
  const sq = m.uci.slice(2, 4)
  const rows = m.fenBefore.split(' ')[0].split('/')
  const row = rows[8 - Number(sq[1])]
  let file = 0
  for (const ch of row) {
    if (/\d/.test(ch)) file += Number(ch)
    else {
      if (file === 'abcdefgh'.indexOf(sq[0])) return false
      file++
    }
  }
  return true
}

export function computeAchievements(input: AchievementInput): Achievement[] {
  const games = [...input.games].filter((g) => g.userColor).sort((a, b) => a.date - b.date)
  const hit = new Map<string, { at: number; gameId?: string }>()
  const progress = new Map<string, number>()
  const unlock = (id: string, at: number, gameId?: string) => {
    if (!hit.has(id)) hit.set(id, { at, gameId })
  }
  const bump = (id: string, value: number, goal: number, at: number, gameId?: string) => {
    progress.set(id, Math.max(progress.get(id) ?? 0, value))
    if (value >= goal) unlock(id, at, gameId)
  }

  let brilliants = 0
  let streak = 0
  let reviewed = 0
  let whiteWins = 0
  let blackWins = 0
  games.forEach((g, i) => {
    const color = g.userColor!
    const opp = color === 'white' ? g.black : g.white
    const me = g[color]

    bump('games-100', i + 1, 100, g.date, g.id)
    bump('games-1000', i + 1, 1000, g.date, g.id)
    streak = won(g) ? streak + 1 : 0
    bump('streak-5', streak, 5, g.date, g.id)
    bump('streak-10', streak, 10, g.date, g.id)
    if (won(g)) {
      if (color === 'white') whiteWins++
      else blackWins++
      bump('both-sides', Math.min(whiteWins, blackWins), 10, g.date, g.id)
      if (me.rating && opp.rating && opp.rating - me.rating >= 200) unlock('giant-slayer', g.date, g.id)
      if (g.termination === 'checkmate' && g.plies <= 30) unlock('quick-mate', g.date, g.id)
      const hour = new Date(g.date).getHours()
      if (hour < 5) unlock('night-owl', g.date, g.id)
      const clocks = parseClocks(g.pgn)
      const myClocks = clocks.filter((_, k) => (k % 2 === 0) === (color === 'white'))
      if (myClocks.length > 5 && myClocks[myClocks.length - 1] < 5) unlock('photo-finish', g.date, g.id)
    }
    // Promotion to a knight, from the moves alone.
    const sans = sanTokens(g.pgn)
    if (sans.some((s, k) => (k % 2 === 0) === (color === 'white') && /=N/.test(s))) unlock('knight-rider', g.date, g.id)

    const a = input.analyses.get(g.id)
    if (!a) return
    reviewed++
    bump('self-critic', reviewed, 25, g.date, g.id)
    const moves = mine(g, a)
    const b = moves.filter((m) => m.cls === 'brilliant').length
    if (b > 0) {
      brilliants += b
      unlock('first-brilliant', g.date, g.id)
    }
    bump('brilliant-10', brilliants, 10, g.date, g.id)
    const acc = a.summary.accuracy[color]
    if (moves.length >= 20 && acc !== null && acc >= 90) unlock('surgeon', g.date, g.id)
    if (won(g) && moves.length >= 20 && !moves.some((m) => BAD.has(m.cls))) unlock('clean-sheet', g.date, g.id)
    if (won(g) && moves.some((m) => m.epBefore <= 0.15)) unlock('comeback', g.date, g.id)
    if (moves.filter((m) => m.cls === 'book').length >= 10) unlock('theorist', g.date, g.id)
    if (moves.some(isEnPassant)) unlock('holy-hell', g.date, g.id)
  })

  for (const g of input.botGames ?? []) {
    const bot = g.userColor === 'white' ? g.black : g.white
    if (won(g) && (bot.rating ?? 0) >= 1800) unlock('bot-slayer', g.date, g.id)
  }

  const attempts = [...(input.puzzleAttempts ?? [])].sort((a, b) => a.at - b.at)
  const solved = new Set<string>()
  let run = 0
  for (const t of attempts) {
    if (t.success) {
      solved.add(t.puzzleId)
      run++
    } else run = 0
    bump('puzzles-25', solved.size, 25, t.at)
    bump('puzzle-streak-10', run, 10, t.at)
  }

  return DEFS.map((d) => {
    const h = hit.get(d.id)
    return {
      id: d.id,
      name: d.name,
      description: d.description,
      icon: d.icon,
      tier: d.tier,
      unlocked: !!h,
      at: h?.at,
      gameId: h?.gameId,
      progress: d.goal ? { value: Math.min(d.goal, progress.get(d.id) ?? 0), goal: d.goal } : undefined,
    }
  })
}
