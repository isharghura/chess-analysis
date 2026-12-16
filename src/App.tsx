import { Bot, ChartColumn, House, ListChecks, Puzzle, Settings as SettingsIcon, Users } from 'lucide-react'
import { lazy, Suspense, useEffect } from 'react'
import { AchievementToasts } from './components/Achievements'
import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom'
import { useBatch } from './analysis/batch'
import { useImport } from './import/importStore'
import { useAutoPuzzles, usePuzzleFinder } from './puzzles/find'
import Home from './pages/Home'
import { useSettings } from './settings'
import { applyBoardStyle } from './theme/boards'
import { unlockAudio } from './theme/sound'
import { CoachAppLink } from './coach/AppLink'

const Review = lazy(() => import('./pages/Review'))
const Games = lazy(() => import('./pages/Games'))
const Stats = lazy(() => import('./pages/Stats'))
const Puzzles = lazy(() => import('./pages/Puzzles'))
const Settings = lazy(() => import('./pages/Settings'))
const Play = lazy(() => import('./pages/Play'))
const Shared = lazy(() => import('./pages/Shared'))
const Compare = lazy(() => import('./pages/Compare'))

const NAV = [
  { to: '/', label: 'Home', icon: House, tab: true },
  { to: '/games', label: 'Games', icon: ListChecks, tab: true },
  { to: '/play', label: 'Play', icon: Bot, tab: true },
  { to: '/stats', label: 'Stats', icon: ChartColumn, tab: true },
  { to: '/puzzles', label: 'Puzzles', icon: Puzzle, tab: true },
  { to: '/compare', label: 'Compare', icon: Users, tab: false },
  { to: '/settings', label: 'Settings', icon: SettingsIcon, tab: false },
]

/** Phones: the main pages as a tab bar at the bottom, within thumb reach. Compare and Settings stay up top. */
function BottomNav() {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-black/5 bg-stone-100/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden dark:border-white/5 dark:bg-[#1f1e1c]/95">
      <div className="flex">
        {NAV.filter((n) => n.tab).map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            className={({ isActive }) =>
              `flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${isActive ? 'text-accent' : 'text-stone-500'}`
            }
          >
            {({ isActive }) => (
              <>
                <n.icon size={22} strokeWidth={isActive ? 2.4 : 1.8} aria-hidden />
                {n.label}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}

function Header() {
  const imp = useImport()
  const batch = useBatch()
  const finder = usePuzzleFinder()
  return (
    <header className="sticky top-0 z-30 border-b pt-[env(safe-area-inset-top)] border-black/5 bg-stone-100/90 backdrop-blur dark:border-white/5 dark:bg-[#1f1e1c]/90">
      <div className="mx-auto flex h-12 max-w-[1400px] items-center gap-1 px-3">
        <NavLink to="/" className="mr-auto flex shrink-0 items-center gap-2 font-bold md:mr-3">
          <img src="/favicon.svg" alt="" className="h-7 w-7" />
          <span className="leading-tight">
            Eloholic
            <span className="hidden text-[10px] font-medium text-stone-500 sm:block">one more game, then review it</span>
          </span>
        </NavLink>
        {/* Phones: just Compare and Settings, on the right; the rest are in the bottom bar. */}
        <nav className="order-last flex gap-0.5 overflow-x-auto md:order-none">
          {NAV.slice(1).map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              aria-label={n.label}
              className={({ isActive }) =>
                `${n.tab ? 'hidden md:flex' : 'flex'} h-10 min-w-10 items-center justify-center gap-1.5 rounded-md px-2.5 text-sm font-medium md:h-auto md:py-1.5 ${isActive ? 'bg-black/5 dark:bg-white/10' : 'text-stone-500 hover:text-stone-900 dark:hover:text-stone-100'}`
              }
            >
              <n.icon className="h-5 w-5 md:h-[15px] md:w-[15px]" aria-hidden />
              <span className="hidden md:inline">{n.label}</span>
            </NavLink>
          ))}
        </nav>
        {imp.running && imp.progress && (
          <div className="ml-auto truncate text-xs text-stone-500">
            Importing {imp.running.friend ? `friend ${imp.running.username}` : imp.running.username}: {imp.progress.games} games…
          </div>
        )}
        {!imp.running && batch.total > 0 && (
          <div className="ml-auto truncate text-xs text-stone-500">
            Reviewing games {batch.done}/{batch.total}…
          </div>
        )}
        {!imp.running && batch.total === 0 && finder.running && (
          <NavLink to="/puzzles" className="ml-auto truncate text-xs text-stone-500 hover:underline">
            Finding puzzles…{finder.found > 0 && ` ${finder.found} ready`}
          </NavLink>
        )}
      </div>
    </header>
  )
}

export default function App() {
  const boardTheme = useSettings((s) => s.boardTheme)
  const pieceSet = useSettings((s) => s.pieceSet)
  const uiTheme = useSettings((s) => s.uiTheme)

  useAutoPuzzles()
  useEffect(() => applyBoardStyle(boardTheme, pieceSet), [boardTheme, pieceSet])
  useEffect(() => {
    document.documentElement.classList.toggle('dark', uiTheme === 'dark')
    // The phone's status bar and browser chrome follow the page background.
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', uiTheme === 'dark' ? '#1f1e1c' : '#f5f5f4')
  }, [uiTheme])
  useEffect(() => {
    // Browsers keep audio suspended until the first gesture; unlock it there so the first move isn't silent.
    const once = () => {
      unlockAudio()
      window.removeEventListener('pointerdown', once)
      window.removeEventListener('keydown', once)
    }
    window.addEventListener('pointerdown', once)
    window.addEventListener('keydown', once)
    return () => {
      window.removeEventListener('pointerdown', once)
      window.removeEventListener('keydown', once)
    }
  }, [])

  return (
    <BrowserRouter>
      <CoachAppLink />
      <Header />
      <div className="pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <Suspense fallback={<div className="p-8 text-stone-500">Loading…</div>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/games" element={<Games />} />
          <Route path="/review/:id" element={<Review />} />
          <Route path="/stats" element={<Stats />} />
          <Route path="/puzzles" element={<Puzzles />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/s" element={<Shared />} />
          <Route path="/compare" element={<Compare />} />
          <Route path="/play" element={<Play />} />
        </Routes>
      </Suspense>
      </div>
      <BottomNav />
      <AchievementToasts />
    </BrowserRouter>
  )
}
