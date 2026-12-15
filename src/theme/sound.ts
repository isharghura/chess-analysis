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

const FILES: Record<SoundName, string> = {
  move: 'Move',
  capture: 'Capture',
  check: 'Check',
  castle: 'Move',
  promote: 'Move',
  gameEnd: 'Checkmate',
  error: 'Error',
  correct: 'Confirmation',
  notify: 'GenericNotify',
  victory: 'Victory',
  defeat: 'Defeat',
}

let ctx: AudioContext | null = null
const buffers = new Map<string, Promise<AudioBuffer | null>>()

function load(url: string): Promise<AudioBuffer | null> {
  let p = buffers.get(url)
  if (!p) {
    ctx ??= new AudioContext()
    const audio = ctx
    p = fetch(url)
      .then((r) => r.arrayBuffer())
      .then((b) => audio.decodeAudioData(b))
      .catch(() => null)
    buffers.set(url, p)
  }
  return p
}

/** Preload the move sounds for the current set so the first move isn't silent. */
export function preloadSounds() {
  const set = useSettings.getState().soundSet
  if (set === 'off') return
  for (const f of ['Move', 'Capture', 'Check']) load(`/sounds/${set}/${f}.mp3`)
}

export async function playSound(name: SoundName) {
  const { soundSet, volume } = useSettings.getState()
  if (soundSet === 'off' || volume <= 0) return
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {})
  const buffer = await load(`/sounds/${soundSet}/${FILES[name]}.mp3`)
  if (!buffer || !ctx) return
  const src = ctx.createBufferSource()
  const gain = ctx.createGain()
  gain.gain.value = volume
  src.buffer = buffer
  src.connect(gain).connect(ctx.destination)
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
