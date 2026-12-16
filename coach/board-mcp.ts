// MCP server with the board tools the coach uses. Each call is passed to the
// coach bridge, which runs it in the Check Yourself app open in your browser.
//
// The bridge starts this for its own turns. To coach from an ordinary Claude
// Code session in a terminal instead (with `npm run coach` still running):
//
//   claude mcp add chess-board -- node /path/to/check-yourself/coach/board-mcp.ts
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { COACH_PORT } from '../src/coach/protocol.ts'
import { readConfig } from './config.ts'

const saved = readConfig()
const BRIDGE = process.env.COACH_BRIDGE ?? `http://127.0.0.1:${saved?.port ?? COACH_PORT}`
const SECRET = process.env.COACH_SECRET ?? saved?.secret ?? ''
const CLIENT = process.env.COACH_CLIENT

async function call(name: string, args: Record<string, unknown> = {}) {
  let body: { result?: unknown; error?: string }
  try {
    const res = await fetch(`${BRIDGE}/tool`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-coach-secret': SECRET },
      body: JSON.stringify({ name, args, client: CLIENT }),
    })
    body = (await res.json()) as typeof body
  } catch {
    body = { error: 'The coach bridge is not running. Start it with `npm run coach` in the check-yourself folder.' }
  }
  if (body.error) return { isError: true, content: [{ type: 'text' as const, text: body.error }] }
  const text = typeof body.result === 'string' ? body.result : JSON.stringify(body.result, null, 1)
  return { content: [{ type: 'text' as const, text }] }
}

const server = new McpServer({ name: 'board', version: '1.0.0' })

const square = z.string().regex(/^[a-h][1-8]$/).describe('A square such as e4')
const color = z.enum(['green', 'red', 'blue', 'yellow', 'purple']).optional()

server.registerTool(
  'get_state',
  {
    description:
      'The game and position on the board now: players, result, opening, the current ply and FEN, the move just played and its review (class, best move, eval), engine lines, and a compact move list with classes. Call this first when you need more than the context you were given.',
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
    description: 'Show a short message in the coach panel of the app. Only needed when you are run from a terminal; in the app your reply is shown already.',
    inputSchema: { text: z.string().max(2000) },
  },
  async (a) => call('say', a),
)

await server.connect(new StdioServerTransport())
