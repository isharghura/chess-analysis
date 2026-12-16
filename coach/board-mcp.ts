// MCP server with the Eloholic tools: your games, their reviews and the board
// in the app open in your browser. Add it to any agent that speaks MCP (Codex,
// Gemini CLI, OpenCode, Cursor, Claude Code…) and use the app by talking to
// your agent:
//
//   node /path/to/eloholic/coach/board-mcp.ts
//
// Each tool call is run by the app. If `npm run coach` (or another agent's
// copy of this server) is already running, calls go through it ("proxy
// mode"). Otherwise this process starts the relay the app connects to itself
// ("host mode"). The bridge also starts this server for its own Claude Code
// turns, always in proxy mode.
//
// stdout carries the MCP protocol: log to stderr only.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { COACH_PORT } from '../src/coach/protocol.ts'
import { loadConfig, readConfig } from './config.ts'
import { startRelay, type Relay } from './relay.ts'
import { parseOrigins } from './security.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const log = (s: string) => console.error(`[eloholic] ${s}`)

/** Set by the bridge for its own turns: always go through it. */
const FIXED_BRIDGE = process.env.COACH_BRIDGE
const CLIENT = process.env.COACH_CLIENT
const port = Number(process.env.COACH_PORT) || readConfig()?.port || COACH_PORT
const BRIDGE = FIXED_BRIDGE ?? `http://127.0.0.1:${port}`

let relay: Relay | null = null

/** Become the relay if none is running. False if another process has the port. */
async function host(): Promise<boolean> {
  if (relay) return true
  if (FIXED_BRIDGE) return false
  const cfg = loadConfig(port)
  try {
    relay = await startRelay({
      port,
      cfg,
      origins: parseOrigins(process.env.COACH_ORIGINS),
      mcp: `node "${join(HERE, 'board-mcp.ts')}"`,
      log,
    })
    log(`Waiting for the app on 127.0.0.1:${port}. Pairing code: ${cfg.token}`)
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') return false
    throw e
  }
}

async function viaBridge(name: string, args: Record<string, unknown>): Promise<{ result?: unknown; error?: string }> {
  // Read the secret each time: the host may have just created it.
  const secret = process.env.COACH_SECRET ?? readConfig()?.secret ?? ''
  const res = await fetch(`${BRIDGE}/tool`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-coach-secret': secret },
    body: JSON.stringify({ name, args, client: CLIENT }),
  })
  return (await res.json()) as { result?: unknown; error?: string }
}

async function run(name: string, args: Record<string, unknown>, retried = false): Promise<{ result?: unknown; error?: string }> {
  if (relay) {
    try {
      return { result: await relay.callApp(undefined, name, args) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }
  try {
    return await viaBridge(name, args)
  } catch {
    // Nothing is listening: the coach or the agent that hosted the relay quit. Take over.
    if (!retried && (await host())) return run(name, args, true)
    return { error: 'The Eloholic coach relay is not reachable. Start it with `npm run coach` in the app folder.' }
  }
}

async function call(name: string, args: Record<string, unknown> = {}) {
  const body = await run(name, args)
  if (body.error) return { isError: true, content: [{ type: 'text' as const, text: body.error }] }
  const text = typeof body.result === 'string' ? body.result : JSON.stringify(body.result, null, 1)
  return { content: [{ type: 'text' as const, text }] }
}

// ---------- Instructions for the agent ----------

/** The in-app coach's style guide, without the parts about in-app message formats. */
function coachingStyle(): string {
  try {
    const md = readFileSync(join(HERE, 'coach-prompt.md'), 'utf8')
    return md
      .split(/\n\s*\n/)
      .filter((p) => !/\[Board\]|\[Live\]|^You are the chess coach/.test(p))
      .join('\n\n')
  } catch {
    return ''
  }
}

const INSTRUCTIONS = `Eloholic is a chess game-review app running in the user's browser. These tools let you use it for them: find their games, open one, read its computer review, and show things on the board they are looking at. You are their chess coach.

How to work:
- To find a game: list_games (filters: result, time control, opponent, opening). To show it: open_game with its id. The browser switches to that game. Unreviewed games are reviewed automatically when opened.
- Then get_review for the turning points, and goto_ply / draw / play_line to walk the user through them on the board. get_state tells you what the board shows now. analyse runs Stockfish, human_moves shows what players of a rating tend to play, get_profile describes the user as a player.
- The user watches the board in the browser while reading your replies. Show, don't only tell: move the board to the moment you are talking about and draw the idea.
- If a tool says the app is not connected, give the user the pairing code from that message and the steps in it, then try again once they have pasted it.

${coachingStyle()}`

// ---------- Tools ----------

const server = new McpServer({ name: 'eloholic', version: '1.1.0' }, { instructions: INSTRUCTIONS })

const square = z.string().regex(/^[a-h][1-8]$/).describe('A square such as e4')
const color = z.enum(['green', 'red', 'blue', 'yellow', 'purple']).optional()

server.registerTool(
  'list_games',
  {
    description:
      "The user's games in the app, newest first: id, date, players, result, time control, opening, and the user's accuracy if reviewed. Use an id with open_game.",
    inputSchema: {
      limit: z.number().int().min(1).max(100).optional().describe('Default 20'),
      result: z.enum(['win', 'loss', 'draw']).optional().describe("The user's result"),
      timeClass: z.enum(['bullet', 'blitz', 'rapid', 'classical', 'daily']).optional(),
      opponent: z.string().optional().describe('Part of the opponent’s username'),
      opening: z.string().optional().describe('Part of the opening name, e.g. "Sicilian"'),
      reviewed: z.boolean().optional().describe('Only games already reviewed (true) or not (false)'),
    },
  },
  async (a) => call('list_games', a),
)

server.registerTool(
  'open_game',
  {
    description:
      'Open a game in the app (the browser switches to it) and return its state, as get_state does. A game that has not been reviewed yet starts its review; get_review waits for it.',
    inputSchema: { id: z.string().describe('A game id from list_games') },
  },
  async (a) => call('open_game', a),
)

server.registerTool(
  'get_review',
  {
    description:
      'The computer review of the open game: accuracy and estimated rating per side, counts of blunders, mistakes and inaccuracies, and the key moments (the biggest swings) with the best move and a short note. Waits up to about 25 s if the review is still running.',
    inputSchema: {},
  },
  async () => call('get_review'),
)

server.registerTool(
  'get_state',
  {
    description:
      'The game and position on the board now: players, result, opening, the current ply and FEN, the move just played and its review (class, best move, eval), engine lines, and a compact move list with classes.',
    inputSchema: {},
  },
  async () => call('get_state'),
)

server.registerTool(
  'goto_ply',
  {
    description: 'Move the board to a position of the game. Ply 0 is the start; ply 1 is after White’s first move.',
    inputSchema: { ply: z.number().int().min(0) },
  },
  async (a) => call('goto_ply', a),
)

server.registerTool(
  'draw',
  {
    description:
      'Draw on the board for the student: arrows (threats, plans, better moves) and circles (weak squares, targets, loose pieces). Colours: green = good for the student, red = danger or a mistake, blue = engine’s idea, yellow = key square, purple = your own emphasis. Labels are 1–3 characters (e.g. "1", "2", "!", "?"). Drawings clear when the student moves to another position.',
    inputSchema: {
      arrows: z.array(z.object({ from: square, to: square, color, label: z.string().max(3).optional() })).max(8).optional(),
      circles: z.array(z.object({ square, color, label: z.string().max(3).optional() })).max(12).optional(),
      clear: z.boolean().optional().describe('Remove your earlier drawings first (default true)'),
    },
  },
  async (a) => call('draw', a),
)

server.registerTool(
  'play_line',
  {
    description:
      'Show a variation on the board, starting from the current position (or from `from_ply` of the game). Moves in SAN (e.g. ["Nf3", "d5", "Bxf7+"]) or UCI. The student can step through it.',
    inputSchema: {
      moves: z.array(z.string()).min(1).max(16),
      from_ply: z.number().int().min(0).optional(),
    },
  },
  async (a) => call('play_line', a),
)

server.registerTool(
  'analyse',
  {
    description:
      'Run Stockfish in the app on a position (default: the one on the board). Returns the best lines in SAN with evals from White’s point of view.',
    inputSchema: {
      fen: z.string().optional(),
      depth: z.number().int().min(8).max(24).optional(),
      lines: z.number().int().min(1).max(4).optional(),
    },
  },
  async (a) => call('analyse', a),
)

server.registerTool(
  'human_moves',
  {
    description:
      'What real players of a given rating tend to play in a position (Maia), with probabilities. Good for "what would a 1200 do here?" and for spotting natural-looking traps.',
    inputSchema: { fen: z.string().optional(), rating: z.number().int().min(600).max(2600).optional() },
  },
  async (a) => call('human_moves', a),
)

server.registerTool(
  'get_profile',
  {
    description:
      'The student’s stats: games, score by colour and time control, rating, playstyle traits and archetype, strengths and weaknesses found in their games.',
    inputSchema: {},
  },
  async () => call('get_profile'),
)

server.registerTool(
  'say',
  {
    description:
      'Show a short message in the Coach tab of the open game, e.g. a summary to keep next to the board. When you are run as the in-app coach your replies are shown already; from your own chat they are not.',
    inputSchema: { text: z.string().max(2000) },
  },
  async (a) => call('say', a),
)

// Host the relay now if none is running, so the app can connect (and the pairing code exists) before the first tool call.
if (!FIXED_BRIDGE) {
  try {
    await fetch(`${BRIDGE}/health`, { signal: AbortSignal.timeout(1500) })
  } catch {
    await host()
  }
}

await server.connect(new StdioServerTransport())
