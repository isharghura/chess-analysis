import { useSettings } from '../settings'

export type SoundName =
  | 'move'
  | 'capture'
  | 'check'
  | 'castle'
  | 'promote'
  | 'gameEnd'
  | 'error'
  | 'correct'
  | 'notify'
  | 'victory'
  | 'defeat'
  | 'draw'
  | 'lowTime'

/**
 * lichess's SFX set (public/sounds), mapped the way lichess maps it: checkmate
 * plays Check and correct plays GenericNotify. It has no castle or promotion
 * sound, so those use Move. Its Error and OutOfBound are links to lichess's
 * non-free standard set, so `error` has no sound.
 */
const FILES: Record<SoundName, string | null> = {
  move: 'Move',
  capture: 'Capture',
  check: 'Check',
  castle: 'Move',
  promote: 'Move',
  gameEnd: 'Check',
  error: null,
  correct: 'GenericNotify',
  notify: 'GenericNotify',
  victory: 'Victory',
  defeat: 'Defeat',
  draw: 'Draw',
  lowTime: 'LowTime',
}

let ctx: AudioContext | null = null
let master: GainNode | null = null
const buffers = new Map<string, Promise<AudioBuffer | null>>()

/** Shared context → volume → speakers. */
function audio(): { ctx: AudioContext; master: GainNode } {
  if (!ctx || !master) {
    ctx = new AudioContext({ latencyHint: 'interactive' })
    master = ctx.createGain()
    master.connect(ctx.destination)
  }
  return { ctx, master }
}

/** Browsers only start audio after a user gesture: call this from the first pointer or key event. */
export function unlockAudio() {
  const { ctx } = audio()
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  preloadSounds()
}

function load(file: string): Promise<AudioBuffer | null> {
  let p = buffers.get(file)
  if (!p) {
    const { ctx } = audio()
    p = fetch(`/sounds/${file}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))))
      .then((b) => ctx.decodeAudioData(b))
      .catch(() => null)
    buffers.set(file, p)
  }
  return p
}

/** Preload the move sounds so the first move isn't silent. */
export function preloadSounds() {
  for (const f of ['Move', 'Capture', 'Check']) load(f)
}

export async function playSound(name: SoundName) {
  const { volume } = useSettings.getState()
  const file = FILES[name]
  if (volume <= 0 || !file) return
  const { ctx, master } = audio()
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {})
  master.gain.value = volume
  const buffer = await load(file)
  if (!buffer) return
  const src = ctx.createBufferSource()
  src.buffer = buffer
  src.connect(master)
  src.start()
}

/** Pick the sound for a move from its SAN. */
export function soundForSan(san: string): SoundName {
  if (san.includes('#')) return 'gameEnd'
  if (san.includes('+')) return 'check'
  if (san.startsWith('O-O')) return 'castle'
  if (san.includes('=')) return 'promote'
  if (san.includes('x')) return 'capture'
  return 'move'
}
