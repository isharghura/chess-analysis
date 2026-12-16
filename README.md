# OpenReview

Free, open-source chess game review. Import your games from **chess.com** or **lichess** with just a username, see every move classified (Brilliant → Blunder) with accuracy and key moments, explore your stats and openings, and train on puzzles built from your own mistakes.

Stockfish runs in your browser via WebAssembly. Your data stays in your browser (IndexedDB); there are no accounts and no server-side database.

## Features

- **Game review**:
  - Move classifications: Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss, Blunder.
  - Per-side accuracy (lichess formula) and an estimated game rating.
  - Eval bar and a clickable eval graph.
  - Short coach notes ("hangs your knight on f6", "misses mate in 2").
  - Key moments, **Retry mistakes**, live multi-line engine, and exploring variations on the board.
- **Engines**:
  - Stockfish 19 Lite (multi- or single-threaded) or Full NNUE.
  - Depth presets: 12, 16, 20 or 24, or a custom depth.
  - MultiPV, threads and hash settings.
  - Optional lichess cloud evals for opening positions.
  - lichess endgame tablebase for positions with 7 or fewer pieces.
- **Human moves (Maia-3)**:
  - Shows what players of a given rating would actually play in the position, from CSSLab's human-move model running in your browser.
  - For the move just played: "38% of 1180-rated players would play Nxe5 here; the best move is found by 46%". This tells you whether a mistake was a common one, and how hard the right move was to find.
  - Ratings: the game's own ratings, presets (1100/1500/1900) or custom.
  - Model: Small (10.8 MB) or Large (45.8 MB), downloaded once on first use.
- **Import**:
  - chess.com and lichess by username, with incremental sync.
  - Or paste a PGN.
- **Stats**:
  - Results by colour, time control, opponent rating, game length, hour and weekday.
  - Rating history, and how your games end.
  - Openings as White and Black, with variations, score and accuracy.
  - An explorer of the moves you play in your openings (your repertoire tree).
  - Mistakes per game and by phase, accuracy trend, and time management.
- **Puzzles**:
  - **Missed tactics**: generated from your recent games and checked for unique solutions with Stockfish.
  - **Opening drill**: the places where you left the best path in your openings.
  - **Your openings**: puzzles from lichess's public-domain database, picked from the openings you play most or recently.
  - Spaced-repetition review queue and a local puzzle rating.
- **Look and feel**:
  - lichess-style board (Chessground) with 9 board themes and 12 piece sets.
  - 4 sound sets, light and dark UI, keyboard navigation (← → ↑ ↓, `f` to flip, space to play the best move).
- **Compare with a friend**:
  - Import a friend's chess.com or lichess games; they're kept apart from yours.
  - Compare side by side: ratings on one chart, results, accuracy and error rates, game length, time per move, how games end.
  - Openings you share and the ones only one of you plays.
  - Your head-to-head record.
- **Share links**: one click copies a link to the review, opened at the current move. The game and its evaluations are compressed into the link's `#fragment` (under 1 KB for a typical game), so nothing is uploaded. The recipient sees exactly the same classifications without re-running the engine.
- **Data**: works offline once loaded, with backup export and import.

## Development

```bash
npm install      # also copies the engines to public/engines and builds the opening book
npm run dev      # http://localhost:5173
npm test         # unit tests + a Stockfish end-to-end test on Morphy's Opera Game
npm run build
```

### How it works

| Path | What |
| --- | --- |
| `src/engine/` | UCI wrapper around the Stockfish web worker, lichess cloud eval and tablebase clients |
| `src/analysis/` | Win%, accuracy, classification (`thresholds.ts` holds every tunable number), sacrifice detection, coach text, review pipeline, background batch reviews |
| `src/maia/` | Maia-3 input/output encoding, onnxruntime-web worker, model download and cache |
| `src/import/` | chess.com and lichess importers, PGN helpers |
| `src/stats/` | Pure stats functions |
| `src/puzzles/` | Puzzle generation from your games, lichess opening puzzles |
| `src/db/` | Dexie (IndexedDB) schema, export and import |

## Deploying

The multi-threaded engine needs the page to be [cross-origin isolated](https://web.dev/articles/cross-origin-isolation-guide). It falls back to single-threaded automatically when it isn't.

### Free hosting on Cloudflare Pages (recommended)

The free plan covers this app: unlimited bandwidth and requests for static files, and 100k function calls a day for the chess.com proxy.

1. Push this repo to GitHub.
2. In the [Cloudflare dashboard](https://dash.cloudflare.com), open **Workers & Pages → Create → Pages → Connect to Git** and pick the repo.
3. Build settings:
   - Framework preset: **None**
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Node version comes from `.node-version` (22).
4. **Save and Deploy.** You get `https://<project>.pages.dev`, and every push to `main` redeploys. Pull requests get preview URLs.

To deploy from your machine instead: `npm run build && npx wrangler pages deploy` (uses `wrangler.toml`).

How the pieces fit:
- `public/_headers` sets COOP/COEP, so the page is cross-origin isolated and the multi-threaded engine works.
- `functions/api/chesscom/[[path]].ts` is the chess.com proxy.
- Unknown paths fall back to `index.html` (SPA routing).
- Every file is under the 25 MiB per-file limit. The largest is the 14 MB ONNX runtime for Maia.

These were checked locally with `wrangler pages dev`: the headers are served, `crossOriginIsolated` is true, and the proxy returns archives.

### Vercel

`vercel.json` sets the COOP/COEP headers and SPA rewrites. `api/chesscom.ts` is the chess.com proxy.

**chess.com proxy:** the browser tries chess.com's public API directly first. If CORS blocks the request, it uses the small same-origin proxy above instead. The proxy only forwards player game-archive paths.

**Full engine:** the ~94 MB Full NNUE wasm is too large for most static hosts, so it streams from unpkg when you select it.

**lichess import:** when this was written, lichess's per-user game export (`/api/games/user/…`) was returning 404 to anonymous requests. You can add a personal lichess API token in Settings → Data; no scopes are needed.

## License

AGPL-3.0-or-later. See [CREDITS.md](CREDITS.md) for third-party code, data, piece sets and sounds.
