# Eloholic

**Live:** https://eloholic.pages.dev

*One more game. Then review it.*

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
- **AI coach (Claude Code)**:
  - A Coach tab in every game review. Ask about any move ("why was this bad?", "what's the plan?") and the coach answers in plain words while drawing arrows and circles on the board, playing out lines, and checking them with Stockfish and Maia.
  - **Live coaching**: step through your game and the coach comments on each important move as you land on it.
  - "What's my playstyle?" reads your stats and gives you a (fun) profile.
  - It runs on **your own Claude plan through Claude Code** on your computer, so there's no API key. See [The coach](#the-coach).
- **Play a human-like bot**:
  - Pick a rating (600–2600) and the bot plays the moves real players at that rating tend to play, mistakes included. It samples from Maia-3's predictions.
  - Optional clock (1 min to 15|10), take-backs in untimed games, rematch.
  - Finished games are saved with clock data, one click from a full review. They don't count toward your stats.
- **Achievements and weekly report**:
  - 21 badges in bronze, silver and gold, from *Brilliant!* and *Clean sheet* to *Comeback kid*, *Giant slayer*, *Holy hell* (en passant) and *Night owl*. Locked badges show your progress, and a toast pops up when you earn one.
  - **Your week** on the home page: results, accuracy and rating change against last week, your move of the week on a mini board, where your mistakes happen, puzzles solved and badges earned. Step back through earlier weeks.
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
  - Board sounds from lichess's SFX set. Light and dark UI, keyboard navigation (← → ↑ ↓, `f` to flip, space to play the best move).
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
| `src/achievements/` | Badge rules, the weekly report and unlock toasts (pure functions over your games) |
| `src/play/` | The Maia bot: move sampling, think time, results and saved games |
| `src/puzzles/` | Puzzle generation from your games, lichess opening puzzles |
| `src/db/` | Dexie (IndexedDB) schema, export and import |
| `src/coach/`, `coach/` | Coach client and board tools in the app; the local bridge and MCP server that run Claude Code |

## The coach

Three ways to get coaching on a game, from no setup to the most hands-on:

- **Any AI chat (ChatGPT, Gemini, Claude…).** In a game's **Coach** tab, press **Copy this game for any AI chat** and paste it in. You get the game, its review, the key moments and the PGN in one prompt. Nothing to install.
- **Your own agent.** Add Eloholic's MCP server to Codex, Gemini CLI, OpenCode, Cursor, Claude Code or any agent that speaks MCP, then talk to the agent: "open my last loss and show me where it went wrong". It finds your games, opens them in the browser, reads their reviews and draws on the board while you watch.
- **Chat in the app with Claude Code.** `npm run coach` runs Claude Code behind the Coach tab, on your own Claude plan. No API key.

The last two run on your computer, so they need this repo cloned (`npm install`) and Node 22.18 or newer, which runs the TypeScript directly. Safari may block a page from talking to `127.0.0.1`; use Chrome or Firefox. Both work with the official site too.

### Use your own agent

The server is `coach/board-mcp.ts`, started as `node /absolute/path/to/eloholic/coach/board-mcp.ts`. `npm run coach` prints the exact command for your checkout. Name it `eloholic` and add it to your agent:

**Claude Code**
```bash
claude mcp add --transport stdio --scope user eloholic -- node /path/to/eloholic/coach/board-mcp.ts
```

**Codex CLI**
```bash
codex mcp add eloholic -- node /path/to/eloholic/coach/board-mcp.ts
```
or in `~/.codex/config.toml`:
```toml
[mcp_servers.eloholic]
command = "node"
args = ["/path/to/eloholic/coach/board-mcp.ts"]
```

**Gemini CLI**
```bash
gemini mcp add --scope user eloholic node /path/to/eloholic/coach/board-mcp.ts
```
Gemini CLI only starts local MCP servers in folders you trust (`gemini trust`), and asks before each tool call unless you add `--trust`.

**OpenCode**, in `~/.config/opencode/opencode.json`:
```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "eloholic": { "type": "local", "command": ["node", "/path/to/eloholic/coach/board-mcp.ts"], "enabled": true }
  }
}
```

**Cursor** (`~/.cursor/mcp.json`), **Claude Desktop** (`claude_desktop_config.json`) and most other clients:
```json
{
  "mcpServers": {
    "eloholic": { "type": "stdio", "command": "node", "args": ["/path/to/eloholic/coach/board-mcp.ts"] }
  }
}
```
VS Code uses the same entry under `"servers"` instead of `"mcpServers"`, in `.vscode/mcp.json`.

Use absolute paths. If `node` comes from nvm or another version manager, your agent may not find it: give the full path to `node` too.

The first time you ask, the agent gets a pairing code from the app's tools and gives it to you. Open any game in Eloholic, choose the **Coach** tab and paste the code. The app remembers it and stays connected on every page.

The tools: `list_games`, `open_game`, `get_review`, `get_state`, `goto_ply`, `draw`, `play_line`, `analyse` (Stockfish in your browser), `human_moves` (Maia), `get_profile` and `say` (a note in the Coach tab). The server also gives the agent instructions on how to coach with them. They only touch the app: what else your agent can do on your computer is up to the agent and its own permissions.

### Chat in the app with Claude Code

1. Install [Claude Code](https://claude.com/claude-code) and log in once (`claude`, then follow the prompts).
2. In this folder run:
   ```bash
   npm run coach
   ```
   It prints a pairing code.
3. Open a game review, choose the **Coach** tab and paste the code.

Each question runs `claude -p` with **no built-in tools** (no shell, no files) and only the board tools above. Your own Claude Code settings, hooks and plugins are not loaded. If `ANTHROPIC_API_KEY` is set, the coach removes it, so it always uses your subscription.

### How it works

The app connects to a small relay on `127.0.0.1:7317` (`coach/relay.ts`) over a WebSocket, after you pair it with a code. Board tool calls go through the relay to the app, which runs them in the page. `npm run coach` starts the relay. Your agent's MCP server starts it too when none is running, so the agent needs nothing else. When the relay is already running, other copies of the server go through it, and if it stops one of them takes over. Pages on `localhost` and the official site may connect; anything else needs `COACH_ORIGINS`.

It's meant for you, on your machine. Each person runs their own coach with their own login.

Options (environment variables, for `npm run coach` or your agent's MCP server):

| Variable | Default | What |
| --- | --- | --- |
| `COACH_ORIGINS` | – | Extra sites allowed to connect, comma-separated, e.g. `https://my-copy.pages.dev`. Pages on `localhost` and the official site are always allowed. |
| `COACH_MODEL` | Claude Code's default | Model alias for the in-app chat, e.g. `sonnet` for faster replies |
| `COACH_PORT` | `7317` | Port (the app expects 7317) |
| `COACH_HOME` | `~/.config/eloholic` | Where the pairing code and chat sessions are kept |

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
   - Node version comes from `.node-version` (24).
4. **Save and Deploy.** You get `https://<project>.pages.dev`, and every push to `main` redeploys. Pull requests get preview URLs.

To deploy from your machine instead: `npm run build && npx wrangler pages deploy` (uses `wrangler.toml`).

How the pieces fit:
- `public/_headers` sets COOP/COEP, so the page is cross-origin isolated and the multi-threaded engine works.
- `functions/api/chesscom/[[path]].ts` is the chess.com proxy.
- Unknown paths fall back to `index.html` (SPA routing).
- Every file is under the 25 MiB per-file limit. The largest is the 14 MB ONNX runtime for Maia.

The live site (https://eloholic.pages.dev) is deployed this way: the headers are served, `crossOriginIsolated` is true, and the proxy returns archives.

### Vercel

`vercel.json` sets the COOP/COEP headers and SPA rewrites. `api/chesscom.ts` is the chess.com proxy.

**chess.com proxy:** the browser tries chess.com's public API directly first. If CORS blocks the request, it uses the small same-origin proxy above instead. The proxy only forwards player game-archive paths.

**Full engine:** the ~94 MB Full NNUE wasm is too large for most static hosts, so it streams from unpkg when you select it.

**lichess import:** when this was written, lichess's per-user game export (`/api/games/user/…`) was returning 404 to anonymous requests. You can add a personal lichess API token in Settings → Data; no scopes are needed.

## License

AGPL-3.0-or-later. See [CREDITS.md](CREDITS.md) for third-party code, data, piece sets and sounds.
