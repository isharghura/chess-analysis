import type { MoveClass } from '../analysis/types'

/**
 * One stroke or fill of a class glyph, drawn on a 24×24 grid in white on top of
 * the class colour. `cut` strokes use the badge colour instead, to carve detail
 * into a white fill (e.g. the spine of the book).
 */
export interface GlyphPart {
  d: string
  fill?: boolean
  stroke?: number
  cut?: boolean
}

export interface ClassMeta {
  label: string
  color: string
  glyph: GlyphPart[]
}

/** Four-pointed spark centred on (x, y) with radius r. */
const spark = (x: number, y: number, r: number) =>
  `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`
const ring = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`

export const CLASS_META: Record<MoveClass, ClassMeta> = {
  brilliant: {
    label: 'Brilliant',
    color: '#1baca6',
    glyph: [{ d: spark(10, 13.5, 6.8), fill: true }, { d: spark(17.2, 6.8, 3.6), fill: true }],
  },
  great: { label: 'Great', color: '#5c8bb0', glyph: [{ d: spark(12, 12, 8), fill: true }] },
  best: {
    label: 'Best',
    color: '#81b64c',
    glyph: [{ d: 'M5.2 16.2 4.6 8.4l4.3 3.4L12 5.6l3.1 6.2 4.3-3.4-.6 7.8Z', fill: true }, { d: 'M5.6 18.6h12.8', stroke: 2.2 }],
  },
  excellent: {
    label: 'Excellent',
    color: '#81b64c',
    glyph: [{ d: 'M7 17l5-5 5 5', stroke: 2.8 }, { d: 'M7 11.5l5-5 5 5', stroke: 2.8 }],
  },
  good: { label: 'Good', color: '#77915f', glyph: [{ d: 'M6.5 12.5l3.8 3.8 7.2-8.6', stroke: 3 }] },
  book: {
    label: 'Book',
    color: '#a88865',
    glyph: [
      { d: 'M12 7.6C10 6.1 7.1 6 4.8 6.9v10.6c2.3-.9 5.2-.8 7.2.7 2-1.5 4.9-1.6 7.2-.7V6.9C16.9 6 14 6.1 12 7.6Z', fill: true },
      { d: 'M12 8v9.6', stroke: 1.3, cut: true },
    ],
  },
  forced: {
    label: 'Forced',
    color: '#8f8f8f',
    glyph: [
      { d: 'M7 11h10v7.5H7Z', fill: true },
      { d: 'M9.2 11V8.6a2.8 2.8 0 0 1 5.6 0V11', stroke: 2.2 },
    ],
  },
  inaccuracy: {
    label: 'Inaccuracy',
    color: '#f0c15c',
    glyph: [{ d: 'M4.8 12.5c2.4-4.6 4.8-4.6 7.2 0s4.8 4.6 7.2 0', stroke: 2.8 }],
  },
  mistake: {
    label: 'Mistake',
    color: '#e6912c',
    glyph: [{ d: 'M4.8 8.2l5.4 5.4 3.4-3.4 5.6 5.6', stroke: 2.7 }, { d: 'M14.2 15.8h5v-5', stroke: 2.7 }],
  },
  miss: { label: 'Miss', color: '#ee6b55', glyph: [{ d: ring(12, 12, 6.6), stroke: 2.2 }, { d: ring(12, 12, 2.4), stroke: 2.2 }] },
  blunder: { label: 'Blunder', color: '#ca3431', glyph: [{ d: 'M13.6 3.8 6.4 13.6h5.1l-1.1 6.6 7.2-9.8h-5.1Z', fill: true }] },
}

/** Rounded-square badge the glyphs sit on (24×24). */
export const BADGE_PATH = 'M7.5 1h9A6.5 6.5 0 0 1 23 7.5v9a6.5 6.5 0 0 1-6.5 6.5h-9A6.5 6.5 0 0 1 1 16.5v-9A6.5 6.5 0 0 1 7.5 1Z'

/** SVG markup for a class's glyph parts (no wrapper), for places that need a string. */
export function glyphMarkup(cls: MoveClass): string {
  const m = CLASS_META[cls]
  return m.glyph
    .map((p) =>
      p.fill
        ? `<path d="${p.d}" fill="#fff"/>`
        : `<path d="${p.d}" fill="none" stroke="${p.cut ? m.color : '#fff'}" stroke-width="${p.stroke ?? 2.5}" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    .join('')
}

/** Badge drawn in the top-right corner of a square (chessground customSvg, 100×100 = one square). */
export function classBadgeSvg(cls: MoveClass): string {
  const m = CLASS_META[cls]
  return `<g transform="translate(64 -2) scale(1.5)">
    <path d="${BADGE_PATH}" fill="${m.color}" stroke="#fff" stroke-width="1.6"/>
    ${glyphMarkup(cls)}
  </g>`
}
