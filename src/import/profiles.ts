import type { Platform } from '../db/db'
import { fetchChesscom } from './chesscom'

/** What a player bar shows beyond the name: a profile picture and a country flag. */
export interface PlayerProfile {
  avatar?: string
  /** File name (without .svg) in public/flags. */
  flag?: string
  /** The flag's country or region, for its tooltip. */
  country?: string
}

const TTL = 7 * 24 * 3600 * 1000
const KEY = 'eloholic.profile.v1:'
const USERNAME = /^[A-Za-z0-9_-]{1,40}$/

/** Codes that aren't ISO countries, mapped to the flag files that have them. Others get no flag. */
const CHESSCOM_REGIONS: Record<string, string> = { XE: 'GB-ENG', XS: 'GB-SCT', XW: 'GB-WLS', XC: 'ES-CT', XK: 'XK' }
const REGION_NAMES: Record<string, string> = {
  'GB-ENG': 'England',
  'GB-SCT': 'Scotland',
  'GB-WLS': 'Wales',
  'GB-NIR': 'Northern Ireland',
  'ES-CT': 'Catalonia',
  XK: 'Kosovo',
  EU: 'European Union',
}
const LICHESS_REGIONS = new Set(['GB-ENG', 'GB-SCT', 'GB-WLS', 'GB-NIR', 'ES-CT', 'EU'])

let regionNames: Intl.DisplayNames | undefined
function countryName(flag: string): string {
  if (REGION_NAMES[flag]) return REGION_NAMES[flag]
  try {
    regionNames ??= new Intl.DisplayNames(['en'], { type: 'region' })
    return regionNames.of(flag) ?? flag
  } catch {
    return flag
  }
}

/** A flag file for a chess.com country code or a lichess flag, if there is one. */
export function flagFile(platform: 'chesscom' | 'lichess', code: string | undefined): string | undefined {
  if (!code) return undefined
  const c = code.toUpperCase()
  if (platform === 'chesscom' && c.startsWith('X')) return CHESSCOM_REGIONS[c]
  if (/^[A-Z]{2}$/.test(c) && !c.startsWith('X')) return c
  return platform === 'lichess' && LICHESS_REGIONS.has(c) ? c : undefined
}

function withCountry(avatar: string | undefined, flag: string | undefined): PlayerProfile {
  return { avatar, flag, country: flag ? countryName(flag) : undefined }
}

async function fetchProfile(platform: 'chesscom' | 'lichess', name: string): Promise<PlayerProfile | null> {
  if (platform === 'chesscom') {
    const res = await fetchChesscom(`https://api.chess.com/pub/player/${encodeURIComponent(name.toLowerCase())}`)
    if (res.status === 404 || res.status === 410) return {}
    if (!res.ok) return null
    const p = (await res.json()) as { avatar?: string; country?: string }
    return withCountry(p.avatar, flagFile('chesscom', p.country?.split('/').pop()))
  }
  // Lichess has no profile pictures, only a flag.
  const res = await fetch(`https://lichess.org/api/user/${encodeURIComponent(name)}`)
  if (res.status === 404) return {}
  if (!res.ok) return null
  const p = (await res.json()) as { profile?: { flag?: string } }
  return withCountry(undefined, flagFile('lichess', p.profile?.flag))
}

const inFlight = new Map<string, Promise<PlayerProfile>>()

/** A player's profile, cached for a week. Empty when the platform has none or can't be reached. */
export function playerProfile(platform: Platform, name: string): Promise<PlayerProfile> {
  if (platform === 'pgn' || !USERNAME.test(name) || (platform === 'lichess' && name === 'Anonymous')) return Promise.resolve({})
  const key = `${KEY}${platform}:${name.toLowerCase()}`
  try {
    const cached = JSON.parse(localStorage.getItem(key) ?? 'null') as { at: number; profile: PlayerProfile } | null
    if (cached && Date.now() - cached.at < TTL) return Promise.resolve(cached.profile)
  } catch {
    // Unreadable entry: refetch.
  }
  let p = inFlight.get(key)
  if (!p) {
    p = fetchProfile(platform, name)
      .then((profile) => {
        if (!profile) return {}
        try {
          localStorage.setItem(key, JSON.stringify({ at: Date.now(), profile }))
        } catch {
          // Storage full or blocked: just don't cache.
        }
        return profile
      })
      .catch(() => ({}))
      .finally(() => inFlight.delete(key))
    inFlight.set(key, p)
  }
  return p
}
