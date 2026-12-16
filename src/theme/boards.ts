export interface BoardTheme {
  id: string
  name: string
  light: string
  dark: string
}

// Flat two-colour boards, drawn as SVG so no image assets are needed.
export const BOARD_THEMES: BoardTheme[] = [
  { id: 'brown', name: 'Brown', light: '#f0d9b5', dark: '#b58863' },
  { id: 'wood', name: 'Wood', light: '#e8c99b', dark: '#a6763f' },
  { id: 'green', name: 'Green', light: '#eeeed2', dark: '#769656' },
  { id: 'blue', name: 'Blue', light: '#dee3e6', dark: '#8ca2ad' },
  { id: 'ice', name: 'Ice', light: '#e9f0f5', dark: '#93b3cd' },
  { id: 'purple', name: 'Purple', light: '#e4dcef', dark: '#8a6fae' },
  { id: 'coral', name: 'Coral', light: '#f3e4d8', dark: '#cf8a6d' },
  { id: 'grey', name: 'Grey', light: '#dcdcdc', dark: '#9a9a9a' },
  { id: 'night', name: 'Night', light: '#9aa7b6', dark: '#56657a' },
]

export const PIECE_SETS: { id: string; name: string; license: string }[] = [
  { id: 'cburnett', name: 'Cburnett', license: 'GPLv2+ — Colin M.L. Burnett' },
  { id: 'merida', name: 'Merida', license: 'GPLv2+ — Armando Hernandez Marroquin' },
  { id: 'mpchess', name: 'MPChess', license: 'GPLv3+ — Maxime Chupin' },
  { id: 'chessnut', name: 'Chessnut', license: 'Apache 2.0 — Alexis Luengas' },
  { id: 'fantasy', name: 'Fantasy', license: 'MIT — Maurizio Monge' },
  { id: 'spatial', name: 'Spatial', license: 'MIT — Maurizio Monge' },
  { id: 'celtic', name: 'Celtic', license: 'MIT — Maurizio Monge' },
  { id: 'pirouetti', name: 'Pirouetti', license: 'AGPLv3+ — pirouetti' },
  { id: 'shapes', name: 'Shapes', license: 'CC BY-SA 4.0 — flugsio' },
  { id: 'rhosgfx', name: 'RhosGFX', license: 'CC0 — RhosGFX' },
  { id: 'letter', name: 'Letter', license: 'AGPLv3+ — usolando' },
  { id: 'pixel', name: 'Pixel', license: 'AGPLv3+ — therealqtpi' },
]

export const SOUND_SETS: { id: string; name: string; note?: string }[] = [
  { id: 'recorded', name: 'Recorded', note: 'Real wooden pieces, recorded by the PyChess project' },
  { id: 'wood', name: 'Wood', note: 'Wooden pieces on a wooden board (synthesised)' },
  { id: 'soft', name: 'Felt', note: 'Softer and quieter, felt-bottomed pieces' },
  { id: 'crisp', name: 'Marble', note: 'Bright and sharp, like a stone board' },
  { id: 'sfx', name: 'SFX' },
  { id: 'piano', name: 'Piano' },
  { id: 'nes', name: 'NES' },
  { id: 'futuristic', name: 'Futuristic' },
  { id: 'off', name: 'Off' },
]

export function boardSvg(light: string, dark: string): string {
  let rects = ''
  for (let r = 0; r < 8; r++)
    for (let f = 0; f < 8; f++) if ((r + f) % 2 === 1) rects += `<rect x="${f}" y="${r}" width="1" height="1"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges"><rect width="8" height="8" fill="${light}"/><g fill="${dark}">${rects}</g></svg>`
  return `url("data:image/svg+xml;base64,${btoa(svg)}")`
}

const ROLES = { pawn: 'P', knight: 'N', bishop: 'B', rook: 'R', queen: 'Q', king: 'K' } as const

/** Inject the CSS for the chosen board and piece set. */
export function applyBoardStyle(themeId: string, pieceSet: string) {
  const theme = BOARD_THEMES.find((t) => t.id === themeId) ?? BOARD_THEMES[0]
  let css = `.cg-wrap cg-board { background-color: ${theme.light}; background-image: ${boardSvg(theme.light, theme.dark)}; }
:root { --board-light: ${theme.light}; --board-dark: ${theme.dark}; }
`
  for (const [role, letter] of Object.entries(ROLES))
    for (const [color, c] of [
      ['white', 'w'],
      ['black', 'b'],
    ])
      css += `.cg-wrap piece.${role}.${color} { background-image: url('/pieces/${pieceSet}/${c}${letter}.svg'); }\n`
  let el = document.getElementById('board-style') as HTMLStyleElement | null
  if (!el) {
    el = document.createElement('style')
    el.id = 'board-style'
    document.head.appendChild(el)
  }
  el.textContent = css
}
