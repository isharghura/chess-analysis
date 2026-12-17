// Joins move labels read from chess.com's events viewer with the same games'
// PGNs from chess.com's public API, and writes them where the classification
// benchmark reads extra label sets: .bench-cache/labels/ (never committed).
//
//   node scripts/bench/events-labels.mjs <name> <crawl-file> --tournament <id>
//   node scripts/bench/events-labels.mjs <name> <crawl-file> --players a,b --months 2025/04,2025/05
//
// --tournament takes the public API's id of a tournament played on chess.com,
// e.g. titled-tuesday-blitz-december-15-2026-31273148. --players and --months
// look in those players' monthly archives instead, for events the API doesn't
// list as a tournament.
//
// <crawl-file> has one game per line, as the events viewer was read:
//   <hash> <plies> <labels> <accuracies> [<white rating> <black rating> <result> <label>] [| <SAN moves>]
// <hash> is FNV-1a of the SAN moves joined by spaces. <labels> is ply numbers each
// followed by a letter (see CODES), e.g. 36m48g67g, or - for none. <accuracies> is
// white/black. A game the API doesn't have is rebuilt from its SAN moves when the
// line carries them.
//
// The events viewer colours only brilliant, great, mistake, miss and blunder, so
// the games are written with covers = those five: an unmarked ply got none of them.
//
// Reading the viewer (https://www.chess.com/events/<event>/<round>/<White>-<Black>):
// each move is .main-line-ply[data-node="0-<ply - 1>"], and a labelled one holds a
// .node-highlight-content styled "color: var(--color-classification-<label>)".
// Accuracies are the two .accuracy-score-value, ratings the .player-rating in
// .board-layout-bottom (White) and .board-layout-top (Black).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Chess } from 'chess.js'

const CODES = { B: 'brilliant', g: 'great', m: 'mistake', s: 'miss', b: 'blunder' }
const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const [name, crawlFile, ...rest] = process.argv.slice(2)
const option = (flag) => (rest.includes(flag) ? rest[rest.indexOf(flag) + 1] : undefined)
if (!name || !crawlFile) {
  console.error('usage: node scripts/bench/events-labels.mjs <name> <crawl-file> [--tournament <id> | --players a,b --months 2025/04]')
  process.exit(1)
}

const fnv = (s) => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

const dir = join(ROOT, '.bench-cache/events', name)
mkdirSync(dir, { recursive: true })
/** A public API response, kept in .bench-cache/ so a rerun asks for nothing. */
const cached = async (file, url) => {
  const path = join(dir, file)
  if (!existsSync(path)) {
    const res = await fetch(url, { headers: { 'User-Agent': 'eloholic-benchmark' } })
    writeFileSync(path, res.ok ? await res.text() : '{"games":[]}')
  }
  return JSON.parse(readFileSync(path, 'utf8'))
}

// Every candidate game, by the hash of its moves.
const byHash = new Map()
const add = (games) => {
  for (const g of games ?? []) {
    if (g.rules !== 'chess' || !g.pgn) continue
    const chess = new Chess()
    try {
      chess.loadPgn(g.pgn)
    } catch {
      continue
    }
    const san = chess.history()
    if (san.length) byHash.set(fnv(san.join(' ')), { pgn: g.pgn, url: g.url, plies: san.length })
  }
}
const tournament = option('--tournament')
if (tournament) {
  const api = `https://api.chess.com/pub/tournament/${tournament}`
  const rounds = (await cached('tournament.json', api)).settings.total_rounds
  for (let r = 1; r <= rounds; r++) add((await cached(`round-${r}.json`, `${api}/${r}/1`)).games)
}
for (const player of option('--players')?.split(',') ?? [])
  for (const month of option('--months')?.split(',') ?? [])
    add((await cached(`${player}-${month.replace('/', '-')}.json`, `https://api.chess.com/pub/player/${player}/games/${month}`)).games)

/** A PGN from bare SAN moves, for a game the API doesn't have. */
const pgnFromMoves = (label, white, black, result, san) => {
  const chess = new Chess()
  for (const move of san) chess.move(move) // throws on a move that doesn't fit
  const text = san.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(' ')
  const res = result === '½-½' ? '1/2-1/2' : result
  return `[Event "${label}"]\n[White "?"]\n[Black "?"]\n[Result "${res}"]\n[WhiteElo "${white}"]\n[BlackElo "${black}"]\n\n${text} ${res}\n`
}

const games = []
let unmatched = 0
let rebuilt = 0
for (const line of readFileSync(crawlFile, 'utf8').split('\n')) {
  const [fields, moves] = line.split('|').map((part) => part.trim())
  const [hash, plies, lab, acc, white, black, result, label] = fields.split(/\s+/)
  if (!hash) continue
  let game = byHash.get(hash)
  if (game && game.plies !== Number(plies)) game = undefined
  if (!game && moves) {
    const san = moves.split(/\s+/)
    if (fnv(san.join(' ')) !== hash || san.length !== Number(plies)) throw new Error(`moves don't match their hash: ${fields}`)
    game = { pgn: pgnFromMoves(label, white, black, result, san), url: `https://www.chess.com/events/${label}` }
    rebuilt++
  }
  if (!game) {
    unmatched++
    console.log(`no PGN: ${fields}`)
    continue
  }
  const labels = {}
  for (const [, ply, code] of lab.matchAll(/(\d+)([A-Za-z])/g)) {
    if (!CODES[code]) throw new Error(`unknown label code ${code} in ${line}`)
    labels[ply] = CODES[code]
  }
  const [whiteAcc, blackAcc] = (acc ?? '').split('/').map(Number)
  games.push({
    name: game.url,
    pgn: game.pgn,
    labels,
    complete: false,
    covers: Object.values(CODES),
    source: option('--source') ?? 'events',
    ...(whiteAcc && blackAcc ? { accuracies: { white: whiteAcc, black: blackAcc } } : {}),
  })
}

const out = join(ROOT, '.bench-cache/labels')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, `events-${name}.json`), JSON.stringify(games))
const tally = {}
for (const g of games) for (const l of Object.values(g.labels)) tally[l] = (tally[l] ?? 0) + 1
console.log(`${games.length} games written (${rebuilt} rebuilt from their moves), ${unmatched} without a PGN.`, tally)
