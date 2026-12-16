import type { MoveClass } from '../analysis/types'
import { BADGE_PATH, CLASS_META } from './classMeta'

export function ClassIcon({ cls, size = 18 }: { cls: MoveClass; size?: number }) {
  const m = CLASS_META[cls]
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0" role="img" aria-label={m.label}>
      <title>{m.label}</title>
      <path d={BADGE_PATH} fill={m.color} />
      {m.glyph.map((p, i) =>
        p.fill ? (
          <path key={i} d={p.d} fill="#fff" />
        ) : (
          <path
            key={i}
            d={p.d}
            fill="none"
            stroke={p.cut ? m.color : '#fff'}
            strokeWidth={p.stroke ?? 2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ),
      )}
    </svg>
  )
}
