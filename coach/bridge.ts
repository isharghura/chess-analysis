// The coach bridge: connects the Check Yourself app in your browser to Claude
// Code on this machine, so the coach runs on your own Claude subscription.
//
//   npm run coach
//
// For each chat turn it runs `claude -p` with no built-in tools (no shell, no
// files), only the board tools from board-mcp.ts. Those tool calls come back
// here over local HTTP and are relayed to the app over a WebSocket.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocket, WebSocketServer } from 'ws'
import {
  boardToolOf,
  COACH_PORT,
  parseStreamLine,
  PROTOCOL_VERSION,
  type ClientMessage,
  type Effort,
  type ServerMessage,
} from '../src/coach/protocol.ts'
import { loadConfig, saveConfig, SESSIONS_DIR } from './config.ts'
import { explainClaudeError, originAllowed, parseOrigins, sameSecret } from './security.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const BOARD_MCP = join(HERE, 'board-mcp.ts')
const PROMPT_FILE = join(HERE, 'coach-prompt.md')
const CLAUDE = process.env.COACH_CLAUDE ?? 'claude'
const TOOL_TIMEOUT_MS = 30_000

const port = Number(process.env.COACH_PORT) || COACH_PORT
const extraOrigins = parseOrigins(process.env.COACH_ORIGINS)
const cfg = loadConfig(port)

function claudeVersion(): string | null {
  try {
    return execFileSync(CLAUDE, ['--version'], { encoding: 'utf8', timeout: 15_000 }).trim()
  } catch {
    return null
  }
}
const claude = claudeVersion()

// ---------- Connections from the app ----------

interface Conn {
  id: string
  ws: WebSocket
  authed: boolean
  lastActive: number
  turns: Map<string, ChildProcess>
  pending: Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>
}
const conns = new Map<string, Conn>()

const send = (c: Conn, m: ServerMessage) => {
  if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(m))
}

function onMessage(c: Conn, m: ClientMessage) {
  if (m.type === 'hello') {
    if (sameSecret(m.token, cfg.token)) {
      c.authed = true
      c.lastActive = Date.now()
      send(c, { type: 'ready', version: PROTOCOL_VERSION, claude })
      log(`App paired (${conns.size} connected).`)
    } else {
      // Slow down guessing.
      setTimeout(() => {
        send(c, { type: 'denied', reason: 'Wrong pairing code. Copy the one `npm run coach` printed.' })
        c.ws.close()
      }, 1000)
    }
    return
  }
  if (!c.authed) return c.ws.close()
  c.lastActive = Date.now()
  switch (m.type) {
    case 'chat':
      runTurn(c, m.id, m.thread, m.text, m.effort)
      break
    case 'cancel':
      c.turns.get(m.id)?.kill('SIGTERM')
      break
    case 'reset':
      delete cfg.threads[m.thread]
      saveConfig(cfg)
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

// ---------- One chat turn = one `claude -p` run ----------

function runTurn(c: Conn, id: string, thread: string, text: string, effort: Effort | undefined, retried = false) {
  if (!claude) {
    send(c, { type: 'done', id, error: 'Claude Code was not found. Install it (https://claude.com/claude-code) and log in, then restart `npm run coach`.' })
    return
  }
  const session = cfg.threads[thread]
  const mcpConfig = {
    mcpServers: {
      board: {
        command: process.execPath,
        args: [BOARD_MCP],
        env: { COACH_BRIDGE: `http://127.0.0.1:${port}`, COACH_SECRET: cfg.secret, COACH_CLIENT: c.id },
      },
    },
  }
  const args = [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    '--include-partial-messages',
    // No built-in tools: the coach cannot run commands or touch files.
    '--tools', '',
    '--strict-mcp-config',
    '--mcp-config', JSON.stringify(mcpConfig),
    '--allowedTools', 'mcp__board',
    // Skip your own settings, hooks and plugins: a clean, quick coach.
    '--setting-sources', '',
    '--disable-slash-commands',
    '--system-prompt-file', PROMPT_FILE,
  ]
  if (session) args.push('--resume', session)
  if (effort) args.push('--effort', effort)
  if (process.env.COACH_MODEL) args.push('--model', process.env.COACH_MODEL)

  // Use your Claude subscription, never an API key that happens to be set.
  const env = { ...process.env }
  delete env.ANTHROPIC_API_KEY
  delete env.ANTHROPIC_AUTH_TOKEN

  const child = spawn(CLAUDE, args, { cwd: SESSIONS_DIR, env, stdio: ['pipe', 'pipe', 'pipe'] })
  c.turns.set(id, child)
  child.stdin.end(text)

  let buf = ''
  let stderr = ''
  let finished = false
  const finish = (error?: string) => {
    if (finished) return
    finished = true
    c.turns.delete(id)
    send(c, { type: 'done', id, error })
  }

  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    buf += chunk
    let nl
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl)
      buf = buf.slice(nl + 1)
      for (const ev of parseStreamLine(line)) {
        if (ev.kind === 'session') remember(thread, ev.sessionId)
        else if (ev.kind === 'text') send(c, { type: 'delta', id, text: ev.text })
        else if (ev.kind === 'tool') {
          const name = boardToolOf(ev.name)
          if (name) send(c, { type: 'tool_use', id, name })
        } else if (ev.kind === 'result') {
          if (ev.sessionId) remember(thread, ev.sessionId)
          finish(ev.ok ? undefined : (explainClaudeError(ev.error ?? '') ?? ev.error))
        }
      }
    }
  })
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (s: string) => (stderr = (stderr + s).slice(-4000)))
  child.on('error', (e) => finish(`Could not start Claude Code: ${e.message}`))
  child.on('close', (code, signal) => {
    if (finished) return
    if (signal === 'SIGTERM') return finish('Stopped.')
    // An old session that Claude Code no longer has: start a fresh one.
    if (session && !retried && /no conversation found|session.*not found/i.test(stderr)) {
      delete cfg.threads[thread]
      saveConfig(cfg)
      c.turns.delete(id)
      return runTurn(c, id, thread, text, effort, true)
    }
    finish(explainClaudeError(stderr) ?? (stderr.trim().split('\n').slice(-3).join(' ') || `Claude Code exited with code ${code}.`))
  })
}

function remember(thread: string, sessionId: string) {
  if (cfg.threads[thread] === sessionId) return
  cfg.threads[thread] = sessionId
  saveConfig(cfg)
}

// ---------- Board tool calls from board-mcp.ts ----------

function callApp(clientId: string | undefined, name: string, args: Record<string, unknown>): Promise<unknown> {
  // The app that started this turn, else (terminal mode) the one used last.
  let c = clientId ? conns.get(clientId) : undefined
  if (!c || !c.authed) c = [...conns.values()].filter((x) => x.authed).sort((a, b) => b.lastActive - a.lastActive)[0]
  if (!c) return Promise.reject(new Error('The Check Yourself app is not connected. Open a game in the app and pair the coach.'))
  const conn = c
  const tool = boardToolOf(name)
  if (!tool) return Promise.reject(new Error(`Unknown board tool: ${name}`))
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

const server = createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') return json(res, 200, { ok: true, claude: claude !== null })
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
  if (!originAllowed(req.headers.origin, extraOrigins)) {
    log(`Refused a connection from ${req.headers.origin ?? 'an unknown page'}. Add it to COACH_ORIGINS if it is yours.`)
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
      for (const child of c.turns.values()) child.kill('SIGTERM')
      for (const p of c.pending.values()) {
        clearTimeout(p.timer)
        p.reject(new Error('The app disconnected.'))
      }
    })
  })
})

function log(s: string) {
  console.log(`[coach] ${s}`)
}

server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') console.error(`[coach] Port ${port} is busy. Is the bridge already running? (Set COACH_PORT to use another port.)`)
  else console.error(e)
  process.exit(1)
})

server.listen(port, '127.0.0.1', () => {
  const bold = (s: string) => `\x1b[1m${s}\x1b[0m`
  console.log('')
  console.log(bold('  Check Yourself coach is running'))
  console.log(`  Claude Code: ${claude ?? 'NOT FOUND. Install it and log in, then restart this.'}`)
  console.log(`  Pairing code: ${bold(cfg.token)}`)
  console.log('  Paste it into the Coach tab of a game review. You only need to do this once.')
  if (extraOrigins.length) console.log(`  Also accepting: ${extraOrigins.join(', ')}`)
  console.log('')
})
