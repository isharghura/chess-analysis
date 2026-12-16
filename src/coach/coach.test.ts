import { describe, expect, it } from 'vitest'
import { boardToolOf, parseStreamLine } from './protocol'
import { parseLine, toShapes } from './board'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

describe('parseStreamLine', () => {
  it('reads the session, text deltas, tool starts and the result', () => {
    expect(parseStreamLine(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1', tools: [] }))).toEqual([{ kind: 'session', sessionId: 's1' }])
    expect(
      parseStreamLine(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Nf3 ' } } })),
    ).toEqual([{ kind: 'text', text: 'Nf3 ' }])
    expect(
      parseStreamLine(
        JSON.stringify({ type: 'stream_event', event: { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', name: 'mcp__board__draw', input: {} } } }),
      ),
    ).toEqual([{ kind: 'tool', name: 'mcp__board__draw' }])
    expect(parseStreamLine(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'hi', session_id: 's2' }))).toEqual([
      { kind: 'result', ok: true, sessionId: 's2', error: undefined },
    ])
  })
  it('reports errors and ignores everything else', () => {
    const [r] = parseStreamLine(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key' }))
    expect(r).toMatchObject({ kind: 'result', ok: false, error: 'Invalid API key' })
    expect(parseStreamLine(JSON.stringify({ type: 'system', subtype: 'hook_started' }))).toEqual([])
    expect(parseStreamLine(JSON.stringify({ type: 'rate_limit_event' }))).toEqual([])
    expect(parseStreamLine('not json')).toEqual([])
  })
})

describe('boardToolOf', () => {
  it('maps MCP names to board tools', () => {
    expect(boardToolOf('mcp__board__play_line')).toBe('play_line')
    expect(boardToolOf('draw')).toBe('draw')
    expect(boardToolOf('mcp__board__rm_rf')).toBeNull()
    expect(boardToolOf('Bash')).toBeNull()
  })
})

describe('parseLine', () => {
  it('accepts SAN, UCI and move numbers', () => {
    expect(parseLine(START, ['1. e4', 'e7e5', 'Nf3', '2...Nc6'])).toEqual({ uci: ['e2e4', 'e7e5', 'g1f3', 'b8c6'], san: ['e4', 'e5', 'Nf3', 'Nc6'] })
  })
  it('stops at the first illegal move and says why', () => {
    const r = parseLine(START, ['e4', 'Ke7', 'Qh5', 'Qxf7'])
    expect(r.san).toEqual(['e4'])
    expect(r.error).toMatch(/"Ke7" is not legal after e4/)
  })
})

describe('toShapes', () => {
  it('turns arrows and circles into coach brushes, dropping bad squares', () => {
    const shapes = toShapes({
      arrows: [
        { from: 'f3', to: 'e5', color: 'red', label: '1' },
        { from: 'z9', to: 'e5' },
        { from: 'e4', to: 'e4' },
      ],
      circles: [{ square: 'e5', color: 'yellow' }, { square: 'd4' }],
    })
    expect(shapes).toEqual([
      { orig: 'f3', dest: 'e5', brush: 'coach-red', label: { text: '1' } },
      { orig: 'e5', brush: 'coach-yellow', label: undefined },
      { orig: 'd4', brush: 'coach-purple', label: undefined },
    ])
  })
})
