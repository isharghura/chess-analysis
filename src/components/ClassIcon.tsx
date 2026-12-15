import type { MoveClass } from '../analysis/types'
import { CLASS_META } from './classMeta'

export function ClassIcon({ cls, size = 18 }: { cls: MoveClass; size?: number }) {
  const m = CLASS_META[cls]
  const emoji = /\p{Extended_Pictographic}/u.test(m.symbol)
  return (
    <span
      title={m.label}
      className="inline-flex shrink-0 items-center justify-center rounded-full font-extrabold text-white"
      style={{
        width: size,
        height: size,
        background: m.color,
        fontSize: emoji ? size * 0.55 : m.symbol.length > 1 ? size * 0.5 : size * 0.62,
        lineHeight: 1,
      }}
    >
      {m.symbol}
    </span>
  )
}
