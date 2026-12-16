import { useEffect } from 'react'
import { create } from 'zustand'
import {
  COACH_URL,
  PROTOCOL_VERSION,
  type BoardToolName,
  type ClientMessage,
  type Effort,
  type ServerMessage,
} from './protocol'

// Talks to the local coach relay: `npm run coach` (which runs Claude Code for
// the chat in this panel) or the Eloholic MCP server started by the user's
// own agent. Either way the coach runs on the user's computer, with their
// own login. Once paired, the app stays connected on every page, so an agent
// can open games for the user.

export interface ChatMsg {
  id: string
  role: 'user' | 'coach'
  text: string
  /** Board tools the coach used while writing this reply. */
  tools: BoardToolName[]
  pending?: boolean
  error?: string
  /** An automatic live-coaching turn (shown compactly). */
  live?: boolean
}

type Status = 'unpaired' | 'connecting' | 'ready' | 'offline' | 'denied'

/** Board tools, implemented by the page that shows a board. */
export type BoardHandlers = Partial<Record<BoardToolName, (args: Record<string, unknown>) => Promise<unknown> | unknown>>

interface CoachState {
  status: Status
  claude: string | null
  /** In-app chat works (Claude Code). False when the coach is the user's own agent. */
  chat: boolean
  /** The command that starts the board MCP server, for connecting other agents. */
  mcp: string | null
  error: string | null
  token: string
  live: boolean
  threads: Record<string, ChatMsg[]>
  /** The turn being written, if any. */
  busy: string | null
}

const TOKEN_KEY = 'coach-token'
const LIVE_KEY = 'coach-live'

export const useCoach = create<CoachState>(() => ({
  status: localStorage.getItem(TOKEN_KEY) ? 'connecting' : 'unpaired',
  claude: null,
  chat: true,
  mcp: null,
  error: null,
  token: localStorage.getItem(TOKEN_KEY) ?? '',
  live: localStorage.getItem(LIVE_KEY) === '1',
  threads: {},
  busy: null,
}))

let ws: WebSocket | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let users = 0
/** Reconnect delay: short at first, then every 10 s (a relay started by an agent comes and goes with it). */
let backoff = 2000
let boards: { h: BoardHandlers; gameId?: string }[] = []
let boardWaiters: (() => void)[] = []
const turnThread = new Map<string, string>()
// Profile tools do not need a board; they are provided once, app-wide.
let globalHandlers: BoardHandlers = {}

const set = useCoach.setState
const get = useCoach.getState

function post(m: ClientMessage) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m))
}

function connect() {
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = null
  const { token } = get()
  if (!token || users === 0) return
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return
  set({ status: 'connecting', error: null })
  let socket: WebSocket
  try {
    socket = new WebSocket(COACH_URL)
  } catch {
    set({ status: 'offline' })
    return
  }
  ws = socket
  socket.onopen = () => post({ type: 'hello', token: get().token, version: PROTOCOL_VERSION })
  socket.onmessage = (e) => onServer(JSON.parse(String(e.data)) as ServerMessage)
  socket.onclose = () => {
    if (ws !== socket) return
    ws = null
    // Any reply in progress is lost.
    const busy = get().busy
    if (busy) finishTurn(busy, 'The coach bridge disconnected.')
    if (get().status !== 'denied') {
      set({ status: get().token ? 'offline' : 'unpaired' })
      if (users > 0) retryTimer = setTimeout(connect, backoff)
      backoff = Math.min(10_000, backoff * 2)
    }
  }
}

function onServer(m: ServerMessage) {
  switch (m.type) {
    case 'ready':
      backoff = 2000
      set({ status: 'ready', claude: m.claude, chat: m.chat ?? true, mcp: m.mcp ?? null, error: null })
      break
    case 'denied':
      set({ status: 'denied', error: m.reason })
      break
    case 'delta':
      patchTurn(m.id, (msg) => ({ ...msg, text: msg.text + m.text }))
      break
    case 'tool_use':
      patchTurn(m.id, (msg) => ({ ...msg, tools: msg.tools.includes(m.name) ? msg.tools : [...msg.tools, m.name] }))
      break
    case 'done':
      finishTurn(m.id, m.error)
      break
    case 'tool_call':
      runTool(m.callId, m.name, m.args)
      break
  }
}

async function runTool(callId: string, name: BoardToolName, args: Record<string, unknown>) {
  const board = boards.at(-1)?.h
  const fn = board?.[name] ?? globalHandlers[name]
  if (!fn) {
    post({ type: 'tool_result', callId, ok: false, error: 'No game is open on the board. Ask the student to open a game review.' })
    return
  }
  try {
    const result = await fn(args)
    post({ type: 'tool_result', callId, ok: true, result: result ?? 'done' })
  } catch (e) {
    post({ type: 'tool_result', callId, ok: false, error: (e as Error).message })
  }
}

function patchTurn(id: string, f: (m: ChatMsg) => ChatMsg) {
  const thread = turnThread.get(id)
  if (!thread) return
  set((s) => ({ threads: { ...s.threads, [thread]: (s.threads[thread] ?? []).map((m) => (m.id === id ? f(m) : m)) } }))
}

function finishTurn(id: string, error?: string) {
  patchTurn(id, (m) => ({ ...m, pending: false, error: error && error !== 'Stopped.' ? error : undefined }))
  turnThread.delete(id)
  if (get().busy === id) set({ busy: null })
}

function append(thread: string, msg: ChatMsg) {
  set((s) => ({ threads: { ...s.threads, [thread]: [...(s.threads[thread] ?? []), msg] } }))
}

// ---------- Public API ----------

/** Keep a connection open while a coach UI is on screen. */
export function useCoachLink() {
  useEffect(() => {
    acquire()
    return release
  }, [])
}
function acquire() {
  users++
  backoff = 2000
  connect()
}
function release() {
  users = Math.max(0, users - 1)
}

export function pair(code: string) {
  const token = code.trim().toUpperCase()
  localStorage.setItem(TOKEN_KEY, token)
  ws?.close()
  ws = null
  set({ token, status: 'connecting', error: null })
  connect()
}

export function unpair() {
  localStorage.removeItem(TOKEN_KEY)
  ws?.close()
  ws = null
  set({ token: '', status: 'unpaired', error: null })
}

export function retry() {
  if (get().status === 'denied') set({ status: 'connecting' })
  backoff = 2000
  connect()
}

export function setLive(on: boolean) {
  localStorage.setItem(LIVE_KEY, on ? '1' : '0')
  set({ live: on })
}

/**
 * Ask the coach something. `context` is sent to Claude but not shown in the
 * chat; `display` replaces the text shown for the user's message.
 */
export function ask(thread: string, text: string, opts: { context?: string; live?: boolean; effort?: Effort; display?: string } = {}) {
  if (get().status !== 'ready') return
  // A newer question replaces a reply still being written.
  const busy = get().busy
  if (busy) post({ type: 'cancel', id: busy })
  const id = crypto.randomUUID()
  append(thread, { id: `${id}-q`, role: 'user', text: opts.display ?? text, tools: [], live: opts.live })
  append(thread, { id, role: 'coach', text: '', tools: [], pending: true, live: opts.live })
  turnThread.set(id, thread)
  set({ busy: id })
  post({ type: 'chat', id, thread, text: opts.context ? `${opts.context}\n\n${text}` : text, effort: opts.effort })
}

export function stop() {
  const busy = get().busy
  if (busy) post({ type: 'cancel', id: busy })
}

export function resetThread(thread: string) {
  stop()
  post({ type: 'reset', thread })
  set((s) => ({ threads: { ...s.threads, [thread]: [] } }))
}

/** A message from the coach that did not come from a chat turn (the `say` tool). */
export function coachSays(thread: string, text: string) {
  append(thread, { id: crypto.randomUUID(), role: 'coach', text, tools: [] })
}

/** Provide board tools while a board is on screen. Returns the cleanup. */
export function provideBoard(h: BoardHandlers, gameId?: string): () => void {
  const entry = { h, gameId }
  boards.push(entry)
  for (const w of boardWaiters) w()
  return () => {
    boards = boards.filter((b) => b !== entry)
  }
}

/** The board tools of `gameId` once its review page is on screen, or null after `ms`. */
export function waitForBoard(gameId: string, ms: number): Promise<BoardHandlers | null> {
  const find = () => boards.findLast((b) => b.gameId === gameId)?.h ?? null
  const now = find()
  if (now) return Promise.resolve(now)
  return new Promise((resolve) => {
    const check = () => {
      const b = find()
      if (!b) return
      clearTimeout(timer)
      boardWaiters = boardWaiters.filter((w) => w !== check)
      resolve(b)
    }
    const timer = setTimeout(() => {
      boardWaiters = boardWaiters.filter((w) => w !== check)
      resolve(null)
    }, ms)
    boardWaiters.push(check)
  })
}

export function provideGlobal(h: BoardHandlers) {
  globalHandlers = { ...globalHandlers, ...h }
}
