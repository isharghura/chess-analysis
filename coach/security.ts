import { timingSafeEqual } from 'node:crypto'

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/
/** The official deployment (and its old address). They still need your pairing code. */
export const OFFICIAL_ORIGINS = ['https://blunderfulchess.pages.dev', 'https://check-yourself-5ig.pages.dev']

/**
 * Pages allowed to talk to the bridge: the app on this machine (any port),
 * the official site, plus anything listed in COACH_ORIGINS (your own copy).
 */
export function originAllowed(origin: string | undefined, extra: string[]): boolean {
  if (!origin) return false
  if (LOCAL.test(origin) || OFFICIAL_ORIGINS.includes(origin)) return true
  return extra.some((o) => o.replace(/\/+$/, '') === origin)
}

export function parseOrigins(env: string | undefined): string[] {
  return (env ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)
}

/** Constant-time comparison, ignoring case and dashes in pairing codes. */
export function sameSecret(a: string, b: string): boolean {
  const norm = (s: string) => Buffer.from(s.toUpperCase().replace(/[^A-Z0-9]/g, ''))
  const x = norm(a)
  const y = norm(b)
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y)
}

/** A friendlier message for the errors people actually hit. */
export function explainClaudeError(stderr: string): string | null {
  if (/not logged in|\/login|invalid api key|authentication/i.test(stderr))
    return 'Claude Code is not logged in. Run `claude` once in a terminal and log in with your Claude account.'
  if (/usage limit|rate limit|limit reached/i.test(stderr)) return 'You have hit your Claude usage limit. It resets soon; try again later.'
  return null
}
