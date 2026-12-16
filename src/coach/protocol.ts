// Messages between the app and the local coach bridge (coach/bridge.ts), and
// the board tools the coach can call. Shared by the browser and Node, so keep
// this file free of imports.

export const COACH_PORT = 7317
export const COACH_URL = `ws://127.0.0.1:${COACH_PORT}`
export const PROTOCOL_VERSION = 1

export type Effort = 'low' | 'medium' | 'high'

/** App → bridge. */
export type ClientMessage =
  | { type: 'hello'; token: string; version: number }
  /** One chat turn. `thread` keeps a conversation going (one per game). */
  | { type: 'chat'; id: string; thread: string; text: string; effort?: Effort }
  | { type: 'cancel'; id: string }
  | { type: 'reset'; thread: string }
  | { type: 'tool_result'; callId: string; ok: true; result: unknown }
  | { type: 'tool_result'; callId: string; ok: false; error: string }

/** Bridge → app. */
export type ServerMessage =
  /**
   * `chat`: in-app chat works (the bridge runs Claude Code). Without it, the
   * coach is the user's own agent talking to the board through MCP.
   * `mcp`: the command that starts the board MCP server, for other agents.
   */
  | { type: 'ready'; version: number; claude: string | null; chat?: boolean; mcp?: string }
  | { type: 'denied'; reason: string }
  | { type: 'delta'; id: string; text: string }
  /** The coach started using a board tool (for a "drawing…" hint). */
  | { type: 'tool_use'; id: string; name: BoardToolName }
  | { type: 'done'; id: string; error?: string }
  /** A board tool call to run in the app; answer with `tool_result`. */
  | { type: 'tool_call'; callId: string; name: BoardToolName; args: Record<string, unknown> }

export const BOARD_TOOLS = [
  'get_state',
  'goto_ply',
  'draw',
  'play_line',
  'analyse',
  'human_moves',
  'get_profile',
  'say',
  'list_games',
  'open_game',
  'get_review',
] as const
export type BoardToolName = (typeof BOARD_TOOLS)[number]

export const isBoardTool = (s: string): s is BoardToolName => (BOARD_TOOLS as readonly string[]).includes(s)

export const SHAPE_COLORS = ['green', 'red', 'blue', 'yellow', 'purple'] as const
export type ShapeColor = (typeof SHAPE_COLORS)[number]

export interface DrawArgs {
  arrows?: { from: string; to: string; color?: ShapeColor; label?: string }[]
  circles?: { square: string; color?: ShapeColor; label?: string }[]
  /** Replace what the coach drew before (default true). */
  clear?: boolean
}

// ---- Claude Code stream-json → bridge events ----

export type StreamEvent =
  | { kind: 'session'; sessionId: string }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; name: string }
  | { kind: 'result'; ok: boolean; sessionId?: string; error?: string }

/**
 * Turns one line of `claude -p --output-format stream-json --include-partial-messages`
 * output into the events the bridge cares about. Unknown lines give nothing.
 */
export function parseStreamLine(line: string): StreamEvent[] {
  let o: Record<string, unknown>
  try {
    o = JSON.parse(line)
  } catch {
    return []
  }
  const out: StreamEvent[] = []
  if (o.type === 'system' && o.subtype === 'init' && typeof o.session_id === 'string') {
    out.push({ kind: 'session', sessionId: o.session_id })
  } else if (o.type === 'stream_event') {
    const ev = o.event as { type?: string; delta?: { type?: string; text?: string }; content_block?: { type?: string; name?: string } }
    if (ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) out.push({ kind: 'text', text: ev.delta.text })
    if (ev?.type === 'content_block_start' && ev.content_block?.type === 'tool_use' && ev.content_block.name)
      out.push({ kind: 'tool', name: ev.content_block.name })
  } else if (o.type === 'result') {
    const ok = o.subtype === 'success' && o.is_error !== true
    out.push({
      kind: 'result',
      ok,
      sessionId: typeof o.session_id === 'string' ? o.session_id : undefined,
      error: ok ? undefined : String(o.result ?? o.subtype ?? 'The coach stopped with an error'),
    })
  }
  return out
}

/** `mcp__board__draw` → `draw`. */
export function boardToolOf(name: string): BoardToolName | null {
  const short = name.replace(/^mcp__board__/, '')
  return isBoardTool(short) ? short : null
}
