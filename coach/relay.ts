// The relay between the Eloholic app in your browser and whatever runs the
// coach: a WebSocket the app connects to (paired with a code), plus a local
// HTTP endpoint that board-mcp.ts processes use to run board tools in the app.
//
// Two programs start it:
// - `npm run coach` (bridge.ts), which also runs in-app chat turns through Claude Code.
// - board-mcp.ts, when your own agent (Codex, Gemini CLI, OpenCode, Cursor,
//   Claude Code…) starts it and no relay is running yet.
import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { boardToolOf, PROTOCOL_VERSION, type ClientMessage, type Effort, type ServerMessage } from '../src/coach/protocol.ts'
import { saveConfig, type CoachConfig } from './config.ts'
import { originAllowed, sameSecret } from './security.ts'

const TOOL_TIMEOUT_MS = 30_000
/** After a restart, how long a tool call waits for the app to reconnect before giving up. */
const RECONNECT_WAIT_MS = 12_000

export interface ChatTurn {
  id: string
  thread: string
  text: string
  effort?: Effort
}

/** In-app chat, provided by the bridge. Without it the app is told to use your agent. */
export interface RelayChat {
  /** Shown to the app as `claude` in `ready`. */
  version: string | null
  /** Run one turn. Send `delta`/`tool_use`/`done` through `send`. Returns a function that stops it. */
  run(conn: { id: string; send: (m: ServerMessage) => void }, turn: ChatTurn): () => void
  reset(thread: string): void
}

export interface RelayOptions {
  port: number
  cfg: CoachConfig
  /** Extra page origins allowed to connect (COACH_ORIGINS). */
  origins: string[]
  chat?: RelayChat
  /** Command that starts board-mcp.ts, shown in the app for connecting other agents. */
  mcp: string
  log: (s: string) => void
}

export interface Relay {
  /** Run a board tool in the app: the one that asked (`clientId`), else the one used last. */
  callApp(clientId: string | undefined, name: string, args: Record<string, unknown>): Promise<unknown>
  close(): Promise<void>
}

interface Conn {
  id: string
  ws: WebSocket
  authed: boolean
  lastActive: number
  turns: Map<string, () => void>
  pending: Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>
}

/** What a tool returns when no app is connected: the agent passes the pairing code on. */
export function notConnected(token: string): string {
  return (
    'The Eloholic app is not connected. Ask the user to open Eloholic in Chrome or Firefox (https://eloholic.pages.dev, or their own copy), ' +
    `open any game, choose the Coach tab and paste this pairing code: ${token}. ` +
    'They only need to do this once. If they already did, ask them to reload the page.'
  )
}

/** Starts the relay. Rejects if the port is taken (EADDRINUSE): another relay is already running. */
export function startRelay(o: RelayOptions): Promise<Relay> {
  const { cfg } = o
  const conns = new Map<string, Conn>()
  const waiters = new Set<() => void>()

  const send = (c: Conn, m: ServerMessage) => {
    if (m.type === 'done') c.turns.delete(m.id)
    if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(m))
  }

  function onMessage(c: Conn, m: ClientMessage) {
    if (m.type === 'hello') {
      if (sameSecret(m.token, cfg.token)) {
        c.authed = true
        c.lastActive = Date.now()
        send(c, { type: 'ready', version: PROTOCOL_VERSION, claude: o.chat?.version ?? null, chat: !!o.chat, mcp: o.mcp })
        if (!cfg.paired) {
          cfg.paired = true
          saveConfig(cfg)
        }
        for (const w of waiters) w()
        o.log(`App paired (${[...conns.values()].filter((x) => x.authed).length} connected).`)
      } else {
        // Slow down guessing.
        setTimeout(() => {
          send(c, { type: 'denied', reason: 'Wrong pairing code. Use the one your coach printed or your agent gave you.' })
          c.ws.close()
        }, 1000)
      }
      return
    }
    if (!c.authed) return c.ws.close()
    c.lastActive = Date.now()
    switch (m.type) {
      case 'chat':
        if (!o.chat) {
          send(c, { type: 'done', id: m.id, error: 'This coach is your own agent: ask it in your agent’s chat, and it will work this board.' })
          break
        }
        c.turns.set(m.id, o.chat.run({ id: c.id, send: (x) => send(c, x) }, { id: m.id, thread: m.thread, text: m.text, effort: m.effort }))
        break
      case 'cancel':
        c.turns.get(m.id)?.()
        break
      case 'reset':
        o.chat?.reset(m.thread)
        break
      case 'tool_result': {
        const p = c.pending.get(m.callId)
        if (!p) return
        clearTimeout(p.timer)
        c.pending.delete(m.callId)
        if (m.ok) p.resolve(m.result)
        else p.reject(new Error(m.error))
        break
      }
    }
  }

  const pickConn = (clientId: string | undefined) => {
    const c = clientId ? conns.get(clientId) : undefined
    if (c?.authed) return c
    return [...conns.values()].filter((x) => x.authed).sort((a, b) => b.lastActive - a.lastActive)[0]
  }

  /** A paired app reconnects on its own after a restart; give it a moment. */
  const waitForConn = (ms: number) =>
    new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(t)
        waiters.delete(done)
        resolve()
      }
      const t = setTimeout(done, ms)
      waiters.add(done)
    })

  async function callApp(clientId: string | undefined, name: string, args: Record<string, unknown>): Promise<unknown> {
    let c = pickConn(clientId)
    if (!c && cfg.paired) {
      await waitForConn(RECONNECT_WAIT_MS)
      c = pickConn(clientId)
    }
    if (!c) throw new Error(notConnected(cfg.token))
    const conn = c
    const tool = boardToolOf(name)
    if (!tool) throw new Error(`Unknown board tool: ${name}`)
    const callId = randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        conn.pending.delete(callId)
        reject(new Error('The app did not answer in time.'))
      }, TOOL_TIMEOUT_MS)
      conn.pending.set(callId, { resolve, reject, timer })
      send(conn, { type: 'tool_call', callId, name: tool, args })
    })
  }

  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') return json(res, 200, { ok: true, eloholic: true, chat: !!o.chat })
    if (req.method === 'POST' && req.url === '/tool') {
      if (!sameSecret(String(req.headers['x-coach-secret'] ?? ''), cfg.secret)) return json(res, 403, { error: 'forbidden' })
      try {
        const { name, args, client } = JSON.parse(await readBody(req))
        const result = await callApp(client, String(name), args ?? {})
        return json(res, 200, { result })
      } catch (e) {
        return json(res, 200, { error: (e as Error).message })
      }
    }
    json(res, 404, { error: 'not found' })
  })

  const wss = new WebSocketServer({ noServer: true, maxPayload: 2_000_000 })
  server.on('upgrade', (req, socket, head) => {
    if (!originAllowed(req.headers.origin, o.origins)) {
      o.log(`Refused a connection from ${req.headers.origin ?? 'an unknown page'}. Add it to COACH_ORIGINS if it is yours.`)
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
      socket.destroy()
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const c: Conn = { id: randomUUID(), ws, authed: false, lastActive: 0, turns: new Map(), pending: new Map() }
      conns.set(c.id, c)
      ws.on('message', (data) => {
        try {
          onMessage(c, JSON.parse(String(data)))
        } catch {
          // Ignore malformed messages.
        }
      })
      ws.on('close', () => {
        conns.delete(c.id)
        for (const stop of c.turns.values()) stop()
        for (const p of c.pending.values()) {
          clearTimeout(p.timer)
          p.reject(new Error('The app disconnected.'))
        }
      })
    })
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(o.port, '127.0.0.1', () => {
      server.off('error', reject)
      resolve({
        callApp,
        close: () =>
          new Promise<void>((r) => {
            for (const c of conns.values()) c.ws.close()
            wss.close()
            server.close(() => r())
          }),
      })
    })
  })
}

async function readBody(req: IncomingMessage): Promise<string> {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 1_000_000) throw new Error('Body too large')
  }
  return body
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}
