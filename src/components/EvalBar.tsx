import { winPercent } from '../analysis/winChance'
import { formatEval } from '../lib/format'

/** Vertical bar showing White's share; flips with the board. */
export function EvalBar({ score, orientation }: { score?: { cp?: number; mate?: number }; orientation: 'white' | 'black' }) {
  const white = score ? winPercent(score) : 50
  const label = formatEval(score)
  const whiteAhead = white >= 50
  const flipped = orientation === 'black'
  return (
    <div className="relative h-full w-6 shrink-0 overflow-hidden rounded-sm bg-[#403d39] sm:w-7">
      <div
        className="absolute inset-x-0 bg-stone-100 transition-[height] duration-500 ease-out"
        style={{ height: `${white}%`, ...(flipped ? { top: 0 } : { bottom: 0 }) }}
      />
      {label && (
        <div
          className={`absolute inset-x-0 text-center text-[10px] font-bold ${whiteAhead ? 'text-stone-800' : 'text-stone-100'}`}
          style={whiteAhead !== flipped ? { bottom: 4 } : { top: 4 }}
        >
          {label.replace('+', '')}
        </div>
      )}
    </div>
  )
}
