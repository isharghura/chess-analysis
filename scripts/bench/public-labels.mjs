// Turns chess.com Game Review labels that other people have published on GitHub
// into label sets for the classification benchmark. Everything is downloaded into
// .bench-cache/public/ and written to .bench-cache/labels/ (never committed: none
// of it is licensed for reuse).
//
//   node scripts/bench/public-labels.mjs [--titled-games 250]
//
// Sources, all with a label on every move:
// - Dash1971/open-brilly-finder: the review of 1,005 games of titled players
//   (median rating about 2800), one row per move. Its "miss" and "blunder" names
//   are the wrong way round (the rows it calls miss lose a median 0.35 expected
//   points and leave the mover lost; the ones it calls blunder follow an opponent's
//   error and leave the game level), so they are swapped back here. --titled-games
//   takes that many of the games, evenly spread; 0 takes them all.
// - carlopognant-spec/ChessProfessor: 18 games rated about 400 to 1100,
//   transcribed from review screenshots, labels in Italian.
// - jonasyr/SecondBoard: one game rated about 470, as the review service sent it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { Chess } from 'chess.js'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const DIR = join(ROOT, '.bench-cache/public')
const OUT = join(ROOT, '.bench-cache/labels')
mkdirSync(DIR, { recursive: true })
mkdirSync(OUT, { recursive: true })
const args = process.argv.slice(2)
const titledGames = Number(args.includes('--titled-games') ? args[args.indexOf('--titled-games') + 1] : 250)

/** A file from GitHub, kept in .bench-cache/public/ so a rerun downloads nothing. */
const download = async (file, url) => {
  const path = join(DIR, file)
  if (!existsSync(path)) {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
    writeFileSync(path, Buffer.from(await res.arrayBuffer()))
  }
  return readFileSync(path)
}
const header = (pgn, name) => new RegExp(`\\[${name} "([^"]*)"\\]`).exec(pgn)?.[1]
/** A clean PGN: the headers the benchmark reads, and the moves. */
const pgnOf = (source, san) => {
  const tags = ['Event', 'Date', 'White', 'Black', 'Result', 'WhiteElo', 'BlackElo', 'TimeControl', 'Link']
    .filter((t) => header(source, t))
    .map((t) => `[${t} "${header(source, t)}"]`)
  const text = san.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(' ')
  return `${tags.join('\n')}\n\n${text} ${header(source, 'Result') ?? '*'}\n`
}
const save = (file, games) => {
  writeFileSync(join(OUT, file), JSON.stringify(games))
  const tally = {}
  for (const g of games) for (const l of Object.values(g.labels)) tally[l] = (tally[l] ?? 0) + 1
  console.log(`${file}: ${games.length} games`, tally)
}

// Titled players: one row per move, joined with the games' headers.
{
  const base = 'https://raw.githubusercontent.com/Dash1971/open-brilly-finder/HEAD/studies'
  const rows = gunzipSync(await download('obf-review-moves.csv.gz', `${base}/brilliant-exchange-2026-11-22/data/chesscom-review-moves.csv.gz`))
    .toString()
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => line.split(','))
  const pgns = new Map()
  const all = (await download('obf-games.pgn', `${base}/brilliant-selective-2026-11-06/data/seven-accounts-last-12-months-chesscom-brilliants.pgn`)).toString()
  for (const pgn of all.split(/\n(?=\[Event )/)) pgns.set(/game\/live\/(\d+)/.exec(header(pgn, 'Link') ?? '')?.[1], pgn)

  const SWAP = { miss: 'blunder', blunder: 'miss' }
  const byGame = new Map()
  for (const [id, ply, uci, cls] of rows) {
    if (!byGame.has(id)) byGame.set(id, [])
    byGame.get(id).push({ ply: Number(ply), uci, cls: SWAP[cls] ?? cls })
  }
  const ids = [...byGame.keys()].filter((id) => pgns.has(id))
  const step = titledGames ? Math.max(1, ids.length / titledGames) : 1
  const picked = titledGames ? Array.from({ length: Math.min(titledGames, ids.length) }, (_, i) => ids[Math.floor(i * step)]) : ids
  const games = picked.map((id) => {
    // The rows drop the piece a pawn promotes to, so the moves come from the PGN
    // and the rows only have to agree with them square for square.
    const chess = new Chess()
    chess.loadPgn(pgns.get(id).replace(/\$\d+/g, ''))
    const moves = chess.history({ verbose: true })
    const rowsOf = byGame.get(id)
    if (moves.length !== rowsOf.length) throw new Error(`${id}: ${rowsOf.length} rows for ${moves.length} moves`)
    const labels = {}
    for (const { ply, uci, cls } of rowsOf) {
      const move = moves[ply - 1]
      if (move.from + move.to !== uci.slice(0, 4)) throw new Error(`${id} ply ${ply}: row ${uci}, game ${move.lan}`)
      labels[ply] = cls
    }
    return {
      name: `https://www.chess.com/game/live/${id}`,
      pgn: pgnOf(pgns.get(id), moves.map((m) => m.san)),
      labels,
      complete: true,
      source: 'public-titled',
    }
  })
  save('public-titled.json', games)
}

// Low-rated players: ChessProfessor's transcribed reviews and SecondBoard's capture.
{
  const ITALIAN = {
    Geniale: 'brilliant',
    Grande: 'great',
    Migliore: 'best',
    Ottima: 'excellent',
    Buona: 'good',
    Libro: 'book',
    Imprecisione: 'inaccuracy',
    Errore: 'mistake',
    'Mossa mancata': 'miss',
    'Errore grave': 'blunder',
    Forzata: 'forced',
  }
  const folders = [
    ...['184316313800', '184316820266', '185230000668', '185230271130', '185262315732'].map((id) => `Confermate/chesscom-${id}`),
    ...[1, 2, 3, 4, 5, 6].map((n) => `Confermate/personal-0${n}`),
    'Confermate/Storiche/game-1-chigorin-steinitz-1892',
    'Confermate/Storiche/game-2-saintamant-staunton-1843',
    ...['184965243670', '184965734932', '185120945476', '185214643360', '185215805284'].map((id) => `Validazione/Confermate/chesscom-${id}`),
  ]
  const games = []
  for (const folder of folders) {
    const url = `https://raw.githubusercontent.com/carlopognant-spec/ChessProfessor/HEAD/Partite/${folder}/riferimento.json`
    const d = JSON.parse((await download(`chessprofessor-${folder.split('/').pop()}.json`, url)).toString())
    const chess = new Chess()
    const labels = {}
    for (const a of d.annotations) {
      chess.move(a.san) // throws on a move that doesn't fit
      if (!ITALIAN[a.category]) throw new Error(`${folder}: unknown label ${a.category}`)
      labels[a.ply] = ITALIAN[a.category]
    }
    games.push({ name: `ChessProfessor ${folder}`, pgn: pgnOf(d.pgn ?? '', chess.history()), labels, complete: true, source: 'public-lowrated' })
  }

  const url = 'https://raw.githubusercontent.com/jonasyr/SecondBoard/main/docs/references/calibration-games/game-1.json'
  const d = JSON.parse((await download('secondboard-game-1.json', url)).toString())
  const chess = new Chess()
  const labels = {}
  for (const p of d.positions) {
    if (!p.playedMoveLan) continue
    const lan = p.playedMoveLan
    chess.move({ from: lan.slice(0, 2), to: lan.slice(2, 4), promotion: lan[4] })
    labels[p.ply] = p.classificationName === 'greatFind' ? 'great' : p.classificationName
  }
  games.push({ name: 'SecondBoard game-1', pgn: pgnOf(d.pgn, chess.history()), labels, complete: true, source: 'public-lowrated' })
  save('public-lowrated.json', games)
}
