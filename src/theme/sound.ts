import { useSettings } from '../settings'
import { SYNTH_SETS, synthesize, type SynthSound } from './synth'

export type SoundName = SynthSound

/** Sample files for the lila sets; sounds they lack fall back to the closest one. */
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
  lowTime: 'LowTime',
}

let ctx: AudioContext | null = null
let master: GainNode | null = null
const buffers = new Map<string, Promise<AudioBuffer | null>>()

/** Shared context → volume → compressor → speakers (the compressor stops overlapping sounds clipping). */
function audio(): { ctx: AudioContext; master: GainNode } {
  if (!ctx || !master) {
    ctx = new AudioContext({ latencyHint: 'interactive' })
    master = ctx.createGain()
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -10
    comp.knee.value = 6
    comp.ratio.value = 8
    comp.attack.value = 0.002
    comp.release.value = 0.12
    master.connect(comp).connect(ctx.destination)
  }
  return { ctx, master }
}

/** Browsers only start audio after a user gesture: call this from the first pointer or key event. */
export function unlockAudio() {
  const { ctx } = audio()
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  preloadSounds()
}

function load(url: string): Promise<AudioBuffer | null> {
  let p = buffers.get(url)
  if (!p) {
    const { ctx } = audio()
    p = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))))
      .then((b) => ctx.decodeAudioData(b))
      .catch(() => null)
    buffers.set(url, p)
  }
  return p
}

const isSynth = (set: string) => SYNTH_SETS.includes(set)

/** Preload the move sounds for a sample set so the first move isn't silent. */
export function preloadSounds() {
  const set = useSettings.getState().soundSet
  if (set === 'off' || isSynth(set)) return
  for (const f of ['Move', 'Capture', 'Check']) load(`/sounds/${set}/${f}.mp3`)
}

export async function playSound(name: SoundName, set = useSettings.getState().soundSet) {
  const { volume } = useSettings.getState()
  if (set === 'off' || volume <= 0) return
  const { ctx, master } = audio()
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {})
  master.gain.value = volume
  if (isSynth(set)) {
    synthesize(ctx, master, set, name)
    return
  }
  const buffer = await load(`/sounds/${set}/${FILES[name]}.mp3`)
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
