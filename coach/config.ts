// Where the bridge keeps its pairing code, the secret its MCP server uses,
// and the Claude Code session for each conversation.
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** The app used to be called Check Yourself: keep using that folder if it's there, so pairing survives. */
const LEGACY_DIR = join(homedir(), '.config', 'check-yourself')
export const CONFIG_DIR = process.env.COACH_HOME ?? (existsSync(LEGACY_DIR) ? LEGACY_DIR : join(homedir(), '.config', 'eloholic'))
export const CONFIG_FILE = join(CONFIG_DIR, 'coach.json')
/** Claude Code runs here, an empty folder, so no project's CLAUDE.md or settings leak in. */
export const SESSIONS_DIR = join(CONFIG_DIR, 'sessions')

export interface CoachConfig {
  /** What you paste into the app once to pair it. */
  token: string
  /** Shared with the MCP server so only it can call /tool. */
  secret: string
  port: number
  /** Conversation thread → Claude Code session id. */
  threads: Record<string, string>
  /** An app has paired with this code before (so it will reconnect on its own). */
  paired?: boolean
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
function pairingCode(): string {
  const bytes = randomBytes(12)
  const chars = [...bytes].map((b) => ALPHABET[b % ALPHABET.length])
  return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8, 12)].map((g) => g.join('')).join('-')
}

export function loadConfig(port: number): CoachConfig {
  mkdirSync(SESSIONS_DIR, { recursive: true })
  let cfg: Partial<CoachConfig> = {}
  if (existsSync(CONFIG_FILE)) {
    try {
      cfg = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'))
    } catch {
      cfg = {}
    }
  }
  const full: CoachConfig = {
    token: cfg.token ?? pairingCode(),
    secret: cfg.secret ?? randomBytes(32).toString('hex'),
    port,
    threads: cfg.threads ?? {},
    paired: cfg.paired ?? false,
  }
  saveConfig(full)
  return full
}

export function saveConfig(cfg: CoachConfig) {
  mkdirSync(CONFIG_DIR, { recursive: true })
  writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2))
  try {
    chmodSync(CONFIG_FILE, 0o600)
  } catch {
    // Not supported on this file system; the folder is in your home anyway.
  }
}

/** Read-only view for the MCP server when Claude Code starts it from a terminal. */
export function readConfig(): CoachConfig | null {
  try {
    return JSON.parse(readFileSync(CONFIG_FILE, 'utf8'))
  } catch {
    return null
  }
}
