import type { MoveClass } from '../analysis/types'

export const CLASS_META: Record<MoveClass, { label: string; color: string; symbol: string }> = {
  brilliant: { label: 'Brilliant', color: '#1baca6', symbol: '!!' },
  great: { label: 'Great', color: '#5c8bb0', symbol: '!' },
  best: { label: 'Best', color: '#81b64c', symbol: '★' },
  excellent: { label: 'Excellent', color: '#81b64c', symbol: '👍' },
  good: { label: 'Good', color: '#77915f', symbol: '✓' },
  book: { label: 'Book', color: '#a88865', symbol: '📖' },
  forced: { label: 'Forced', color: '#8f8f8f', symbol: '□' },
  inaccuracy: { label: 'Inaccuracy', color: '#f0c15c', symbol: '?!' },
  mistake: { label: 'Mistake', color: '#e6912c', symbol: '?' },
  miss: { label: 'Miss', color: '#ee6b55', symbol: '✕' },
  blunder: { label: 'Blunder', color: '#ca3431', symbol: '??' },
}

/** Badge drawn in the top-right corner of a square (chessground customSvg, 100×100 = one square). */
export function classBadgeSvg(cls: MoveClass): string {
  const m = CLASS_META[cls]
  const emoji = m.symbol.length > 2 || /\p{Extended_Pictographic}/u.test(m.symbol)
  const size = emoji ? 17 : m.symbol.length > 1 ? 19 : 24
  return `<g transform="translate(66 -2)">
    <circle cx="18" cy="18" r="17" fill="${m.color}" stroke="#fff" stroke-width="2.5"/>
    <text x="18" y="18" text-anchor="middle" dominant-baseline="central" font-size="${size}" font-weight="800" font-family="system-ui, sans-serif" fill="#fff">${m.symbol}</text>
  </g>`
}
