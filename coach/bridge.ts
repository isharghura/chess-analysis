// The coach bridge: connects the Eloholic app in your browser to Claude
// Code on this machine, so the coach chat in the app runs on your own Claude
// subscription.
//
//   npm run coach
//
// For each chat turn it runs `claude -p` with no built-in tools (no shell, no
// files), only the board tools from board-mcp.ts. Those tool calls come back
// over local HTTP and are relayed to the app over a WebSocket (relay.ts).
import { execFileSync, spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { boardToolOf, COACH_PORT, parseStreamLine, type Effort, type ServerMessage } from '../src/coach/protocol.ts'
import { loadConfig, saveConfig, SESSIONS_DIR } from './config.ts'
import { startRelay, type RelayChat } from './relay.ts'
import { explainClaudeError, parseOrigins } from './security.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const BOARD_MCP = join(HERE, 'board-mcp.ts')
const PROMPT_FILE = join(HERE, 'coach-prompt.md')
const CLAUDE = process.env.COACH_CLAUDE ?? 'claude'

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

// ---------- One chat turn = one `claude -p` run ----------

interface TurnConn {
  id: string
  send: (m: ServerMessage) => void
}

/** Runs one turn; returns a function that stops it. */
function runTurn(c: TurnConn, id: string, thread: string, text: string, effort: Effort | undefined, retried = false): () => void {
  let stopRetry: (() => void) | null = null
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
  child.stdin.end(text)

  let buf = ''
  let stderr = ''
  let finished = false
  const finish = (error?: string) => {
    if (finished) return
    finished = true
    c.send({ type: 'done', id, error })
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
        else if (ev.kind === 'text') c.send({ type: 'delta', id, text: ev.text })
        else if (ev.kind === 'tool') {
          const name = boardToolOf(ev.name)
          if (name) c.send({ type: 'tool_use', id, name })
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
      stopRetry = runTurn(c, id, thread, text, effort, true)
      return
    }
    finish(explainClaudeError(stderr) ?? (stderr.trim().split('\n').slice(-3).join(' ') || `Claude Code exited with code ${code}.`))
  })
  return () => (stopRetry ? stopRetry() : child.kill('SIGTERM'))
}

function remember(thread: string, sessionId: string) {
  if (cfg.threads[thread] === sessionId) return
  cfg.threads[thread] = sessionId
  saveConfig(cfg)
}

// ---------- Start ----------

function log(s: string) {
  console.log(`[coach] ${s}`)
}

const MCP_COMMAND = `node "${BOARD_MCP}"`

const chat: RelayChat | undefined = claude
  ? {
      version: claude,
      run: (c, t) => runTurn(c, t.id, t.thread, t.text, t.effort),
      reset: (thread) => {
        delete cfg.threads[thread]
        saveConfig(cfg)
      },
    }
  : undefined

try {
  await startRelay({ port, cfg, origins: extraOrigins, chat, mcp: MCP_COMMAND, log })
} catch (e) {
  if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE')
    console.error(`[coach] Port ${port} is busy. Is the coach already running, or an agent with the Eloholic MCP server open? (Set COACH_PORT to use another port.)`)
  else console.error(e)
  process.exit(1)
}

const bold = (s: string) => `\x1b[1m${s}\x1b[0m`
console.log('')
console.log(bold('  Eloholic coach is running'))
console.log(`  Claude Code: ${claude ?? 'not found, so chat in the app is off. Install it and log in, then restart this to chat in the app.'}`)
console.log(`  Pairing code: ${bold(cfg.token)}`)
console.log('  Paste it into the Coach tab of a game review. You only need to do this once.')
console.log('')
console.log('  Use your own agent too (Codex, Gemini CLI, OpenCode, Cursor, Claude Code…): add this MCP server to it:')
console.log(`    ${MCP_COMMAND}`)
if (extraOrigins.length) console.log(`  Also accepting: ${extraOrigins.join(', ')}`)
console.log('')
