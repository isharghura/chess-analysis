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

const Review = lazy(() => import('./pages/Review'))
const Games = lazy(() => import('./pages/Games'))
const Stats = lazy(() => import('./pages/Stats'))
const Puzzles = lazy(() => import('./pages/Puzzles'))
const Settings = lazy(() => import('./pages/Settings'))
const Play = lazy(() => import('./pages/Play'))
const Shared = lazy(() => import('./pages/Shared'))
const Compare = lazy(() => import('./pages/Compare'))

const NAV = [
  { to: '/', label: 'Home', icon: House },
  { to: '/games', label: 'Games', icon: ListChecks },
  { to: '/play', label: 'Play', icon: Bot },
  { to: '/stats', label: 'Stats', icon: ChartColumn },
  { to: '/puzzles', label: 'Puzzles', icon: Puzzle },
  { to: '/compare', label: 'Compare', icon: Users },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
]

function Header() {
  const imp = useImport()
  const batch = useBatch()
  const finder = usePuzzleFinder()
  return (
    <header className="sticky top-0 z-30 border-b border-black/5 bg-stone-100/90 backdrop-blur dark:border-white/5 dark:bg-[#1f1e1c]/90">
      <div className="mx-auto flex h-12 max-w-[1400px] items-center gap-1 px-3">
        <NavLink to="/" className="mr-3 flex items-center gap-2 font-bold">
          <img src="/favicon.svg" alt="" className="h-7 w-7" />
          <span className="hidden leading-tight sm:block">
            Blunderful
            <span className="block text-[10px] font-medium text-stone-500">your blunders, beautifully reviewed</span>
          </span>
        </NavLink>
        <nav className="flex gap-0.5 overflow-x-auto">
          {NAV.slice(1).map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              className={({ isActive }) =>
                `flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium ${isActive ? 'bg-black/5 dark:bg-white/10' : 'text-stone-500 hover:text-stone-900 dark:hover:text-stone-100'}`
              }
            >
              <n.icon size={15} aria-hidden />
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
      <Header />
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
      <AchievementToasts />
    </BrowserRouter>
  )
}
