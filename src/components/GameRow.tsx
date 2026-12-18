import { Link } from 'react-router-dom'
import type { GameRecord } from '../db/db'
import { formatDate, pct } from '../lib/format'

const RESULT_STYLE = {
  win: 'bg-[#81b64c] text-white',
  loss: 'bg-[#ca3431] text-white',
  draw: 'bg-stone-400 text-white',
}

export function GameRow({ game, analysed, reviewing }: { game: GameRecord; analysed?: boolean; reviewing?: boolean }) {
  const acc = game.userColor ? game.platformAccuracy?.[game.userColor] : undefined
  return (
    <Link
      to={`/review/${encodeURIComponent(game.id)}`}
      className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-2.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.03] sm:grid-cols-[auto_1fr_1fr_auto]"
    >
      <span
        className={`chip w-8 text-center ${game.userResult ? RESULT_STYLE[game.userResult] : 'bg-black/5 dark:bg-white/10'}`}
        title={game.result}
      >
        {game.userResult ? game.userResult[0].toUpperCase() : game.result === '1/2-1/2' ? '½' : game.result}
      </span>
      <div className="min-w-0 text-sm">
        <div className="truncate">
          <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-white ring-1 ring-black/30" />
          <span className={game.userColor === 'white' ? 'font-semibold' : ''}>{game.white.name}</span>
          {game.white.rating && <span className="text-stone-500"> {game.white.rating}</span>}
        </div>
        <div className="truncate">
          <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-stone-800 ring-1 ring-black/30" />
          <span className={game.userColor === 'black' ? 'font-semibold' : ''}>{game.black.name}</span>
          {game.black.rating && <span className="text-stone-500"> {game.black.rating}</span>}
        </div>
      </div>
      <div className="hidden min-w-0 text-sm text-stone-500 sm:block">
        <div className="truncate">{game.opening ?? '-'}</div>
        <div className="text-xs">
          {game.timeClass} · {Math.ceil(game.plies / 2)} moves · {game.platform === 'chesscom' ? 'chess.com' : game.platform}
        </div>
      </div>
      <div className="text-right text-xs text-stone-500">
        <div>{formatDate(game.date)}</div>
        <div className="flex justify-end gap-1">
          {acc !== undefined && <span className="chip bg-black/5 px-1.5 py-0 dark:bg-white/10">{pct(acc)}%</span>}
          {analysed && <span className="chip bg-accent/20 px-1.5 py-0 text-accent">reviewed</span>}
          {!analysed && reviewing && <span className="chip bg-black/5 px-1.5 py-0 dark:bg-white/10">reviewing…</span>}
        </div>
      </div>
    </Link>
  )
}
