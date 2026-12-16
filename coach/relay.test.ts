import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import type { ServerMessage } from '../src/coach/protocol.ts'

// Keep the test's pairing out of the real ~/.config/eloholic.
process.env.COACH_HOME = mkdtempSync(join(tmpdir(), 'eloholic-relay-'))
const { loadConfig } = await import('./config.ts')
const { startRelay } = await import('./relay.ts')

const PORT = 17000 + Math.floor(Math.random() * 1000)
const cfg = loadConfig(PORT)
let relay: Awaited<ReturnType<typeof startRelay>>

beforeAll(async () => {
  relay = await startRelay({ port: PORT, cfg, origins: [], mcp: 'node board-mcp.ts', log: () => {} })
})
afterAll(() => relay.close())

/** An app tab: connects, pairs, and answers tool calls with `answer`. */
async function app(token: string, answer?: (name: string, args: unknown) => unknown) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`, { origin: 'http://localhost:5173' })
  const msgs: ServerMessage[] = []
  ws.on('message', (d) => {
    const m = JSON.parse(String(d)) as ServerMessage
    msgs.push(m)
    if (m.type === 'tool_call' && answer) ws.send(JSON.stringify({ type: 'tool_result', callId: m.callId, ok: true, result: answer(m.name, m.args) }))
  })
  await new Promise((r) => ws.on('open', r))
  ws.send(JSON.stringify({ type: 'hello', token, version: 1 }))
  const first = await new Promise<ServerMessage>((resolve) => {
    const t = setInterval(() => msgs.length && (clearInterval(t), resolve(msgs[0])), 20)
  })
  return { ws, msgs, first }
}

describe('relay', () => {
  it('gives the pairing code when no app is connected', async () => {
    await expect(relay.callApp(undefined, 'get_state', {})).rejects.toThrow(cfg.token)
  })

  it('refuses pages from other sites', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}`, { origin: 'https://evil.example' })
    const err = await new Promise((r) => ws.on('error', r))
    expect(String(err)).toMatch(/403/)
  })

  it('pairs an app, runs tools in it, and says chat is off without Claude Code', async () => {
    const a = await app(cfg.token, (name, args) => ({ name, args }))
    expect(a.first).toMatchObject({ type: 'ready', chat: false, mcp: 'node board-mcp.ts' })
    expect(await relay.callApp(undefined, 'goto_ply', { ply: 3 })).toEqual({ name: 'goto_ply', args: { ply: 3 } })
    await expect(relay.callApp(undefined, 'rm_rf', {})).rejects.toThrow(/Unknown board tool/)

    a.ws.send(JSON.stringify({ type: 'chat', id: 't1', thread: 'g', text: 'hi' }))
    await new Promise((r) => setTimeout(r, 100))
    expect(a.msgs.at(-1)).toMatchObject({ type: 'done', id: 't1', error: expect.stringMatching(/your agent/) })
    a.ws.close()
  })

  it('denies a wrong code', async () => {
    const a = await app('WRON-GCOD-EXXX')
    expect(a.first).toMatchObject({ type: 'denied' })
  })
})
