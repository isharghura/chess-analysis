import type { MoveClass } from '../analysis/types'

/** Shown while a review or puzzle search runs, rotating every few seconds. */
export const LOADING_QUIPS = [
  'Consulting the oracle (Stockfish is judging your opening)…',
  'Counting blunders… this might take a while.',
  "Evaluating your isolated pawns (don't worry, they have each other)…",
  "Calculating… please don't en passant this screen.",
  'Teaching the knight to move in an L-shape…',
  'Looking for the exact moment it all went wrong…',
  'Sharpening the question marks…',
  'Asking the bishops for their side of the story…',
]

/** One-liners next to a move's verdict. Several per class, so they don't wear thin. */
export const MOVE_QUIPS: Partial<Record<MoveClass, string[]>> = {
  brilliant: ['Pure mate-rial genius.', 'Stockfish nodded slowly.', 'Frame this one.', 'Absolutely blunderful. Wait, no, the other one.'],
  great: ['The only move, and you found it.', 'Sharp eyes.', 'Exactly what the position asked for.'],
  inaccuracy: [
    'A bit sketchy, like a rook on the 7th with no backup.',
    'Fine-ish. The engine raised one eyebrow.',
    'Playable, the way cold pizza is edible.',
    'Not wrong, just not right.',
  ],
  mistake: [
    "Not a disaster. Just a disaster's warm-up act.",
    'Your advantage just castled into thin air.',
    'A plan, just not a good one.',
    'The position had other ideas.',
  ],
  miss: ['The win was right there. It waved.', 'Opportunity knocked. Nobody answered.', 'A free lunch, left on the table.'],
  blunder: [
    "You didn't just hang your queen, you framed her.",
    'Bold. Wrong, but bold.',
    'The engine has filed a complaint.',
    'Somewhere, a coach just sighed.',
    'Stockfish needed a moment to compose itself.',
  ],
}

/** The same seed always gets the same quip, so it doesn't change on every render. */
export function pickQuip(list: readonly string[], seed: string | number): string {
  const s = String(seed)
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return list[(h >>> 0) % list.length]
}

export function moveQuip(cls: MoveClass, seed: string | number): string | null {
  const list = MOVE_QUIPS[cls]
  return list ? pickQuip(list, seed) : null
}
