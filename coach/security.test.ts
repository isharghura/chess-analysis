import { describe, expect, it } from 'vitest'
import { explainClaudeError, originAllowed, parseOrigins, sameSecret } from './security.ts'

describe('originAllowed', () => {
  it('allows the app on this machine, any port', () => {
    expect(originAllowed('http://localhost:5173', [])).toBe(true)
    expect(originAllowed('http://127.0.0.1:4173', [])).toBe(true)
    expect(originAllowed('http://[::1]:5173', [])).toBe(true)
    expect(originAllowed('https://eloholic.pages.dev', [])).toBe(true)
    // The old project was deleted, so anyone could claim its address now.
    expect(originAllowed('https://check-yourself-5ig.pages.dev', [])).toBe(false)
  })
  it('refuses other sites and look-alikes', () => {
    expect(originAllowed('https://evil.example', [])).toBe(false)
    expect(originAllowed('http://localhost.evil.example', [])).toBe(false)
    expect(originAllowed('http://evil.example/?localhost:5173', [])).toBe(false)
    expect(originAllowed(undefined, [])).toBe(false)
  })
  it('allows listed origins exactly', () => {
    const extra = parseOrigins(' https://my-copy.pages.dev/ , https://x.dev')
    expect(extra).toEqual(['https://my-copy.pages.dev', 'https://x.dev'])
    expect(originAllowed('https://my-copy.pages.dev', extra)).toBe(true)
    expect(originAllowed('https://evil.pages.dev', extra)).toBe(false)
  })
})

describe('sameSecret', () => {
  it('ignores case and dashes in pairing codes', () => {
    expect(sameSecret('abcd-efgh-jkmn', 'ABCD-EFGH-JKMN')).toBe(true)
    expect(sameSecret('ABCDEFGHJKMN', 'ABCD-EFGH-JKMN')).toBe(true)
  })
  it('rejects wrong or empty codes', () => {
    expect(sameSecret('ABCD-EFGH-JKMP', 'ABCD-EFGH-JKMN')).toBe(false)
    expect(sameSecret('', '')).toBe(false)
    expect(sameSecret('ABCD', 'ABCD-EFGH-JKMN')).toBe(false)
  })
})

describe('explainClaudeError', () => {
  it('turns login and limit errors into advice', () => {
    expect(explainClaudeError('Invalid API key · Please run /login')).toMatch(/log in/)
    expect(explainClaudeError('Claude usage limit reached')).toMatch(/usage limit/)
    expect(explainClaudeError('something else')).toBeNull()
  })
})
