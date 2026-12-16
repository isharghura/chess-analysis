// Board sounds synthesised with Web Audio, so there are no sample files to
// license. A piece landing is a very short noise burst exciting a few tuned
// resonators (the "tock" of the piece and board), plus a low pitch-dropping
// thump for the body of the hit and a little high click for the contact.

export type SynthSound =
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
  | 'lowTime'

interface Material {
  /** Resonances: frequency (Hz), Q (higher rings longer), relative gain. */
  modes: [number, number, number][]
  thump: { from: number; to: number; gain: number; decay: number }
  click: { gain: number; cutoff: number }
  /** Low-pass on the whole hit; lower is duller. */
  tone: number
  /** Overall level so the sets sound equally loud. */
  level: number
}

export const MATERIALS: Record<string, Material> = {
  wood: {
    modes: [
      [560, 26, 1],
      [1240, 34, 0.55],
      [2480, 40, 0.22],
    ],
    thump: { from: 170, to: 85, gain: 0.55, decay: 0.07 },
    click: { gain: 0.12, cutoff: 3500 },
    tone: 6000,
    level: 1,
  },
  soft: {
    modes: [
      [400, 14, 1],
      [880, 16, 0.3],
    ],
    thump: { from: 130, to: 70, gain: 0.7, decay: 0.09 },
    click: { gain: 0.02, cutoff: 3000 },
    tone: 2200,
    level: 0.6,
  },
  crisp: {
    modes: [
      [960, 48, 1],
      [2150, 60, 0.6],
      [3950, 70, 0.28],
    ],
    thump: { from: 220, to: 120, gain: 0.25, decay: 0.05 },
    click: { gain: 0.28, cutoff: 5000 },
    tone: 9000,
    level: 2,
  },
}

export const SYNTH_SETS = Object.keys(MATERIALS)

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>()
function noise(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(ctx)
  if (!b) {
    b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    noiseCache.set(ctx, b)
  }
  return b
}

/** Exponential ramp to near-silence; exponentialRamp can't reach 0. */
function decayTo(param: AudioParam, at: number, peak: number, attack: number, decay: number) {
  param.setValueAtTime(0.0001, at)
  param.exponentialRampToValueAtTime(peak, at + attack)
  param.exponentialRampToValueAtTime(0.0001, at + attack + decay)
}

const jitter = (x: number, amount: number) => x * (1 + (Math.random() * 2 - 1) * amount)

/** One piece hitting the board. `pitch` scales every frequency, `force` the level. */
function knock(ctx: BaseAudioContext, out: AudioNode, m: Material, at: number, force = 1, pitch = 1) {
  const p = jitter(pitch, 0.025)
  const bus = ctx.createBiquadFilter()
  bus.type = 'lowpass'
  bus.frequency.value = m.tone
  const level = ctx.createGain()
  level.gain.value = m.level * force
  bus.connect(level).connect(out)

  // Excitation: a 1 ms attack, ~5 ms burst of noise.
  const src = ctx.createBufferSource()
  src.buffer = noise(ctx)
  const env = ctx.createGain()
  decayTo(env.gain, at, 1, 0.001, 0.006)
  src.connect(env)
  src.start(at, Math.random() * 0.3, 0.05)

  for (const [f, q, g] of m.modes) {
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = jitter(f * p, 0.02)
    bp.Q.value = q
    const gain = ctx.createGain()
    // A narrow band-pass passes little energy, so scale up by Q to keep modes comparable.
    gain.gain.value = g * Math.sqrt(q) * 0.9
    env.connect(bp).connect(gain).connect(bus)
  }

  // Contact click: the raw burst, high-passed.
  const hp = ctx.createBiquadFilter()
  hp.type = 'highpass'
  hp.frequency.value = m.click.cutoff
  const clickGain = ctx.createGain()
  clickGain.gain.value = m.click.gain
  env.connect(hp).connect(clickGain).connect(bus)

  // Body thump.
  const osc = ctx.createOscillator()
  osc.frequency.setValueAtTime(m.thump.from * p, at)
  osc.frequency.exponentialRampToValueAtTime(m.thump.to * p, at + m.thump.decay)
  const tg = ctx.createGain()
  decayTo(tg.gain, at, m.thump.gain, 0.002, m.thump.decay)
  osc.connect(tg).connect(bus)
  osc.start(at)
  osc.stop(at + m.thump.decay + 0.05)
}

/** A soft bell-like note: sine plus a quiet octave triangle. */
function tone(ctx: BaseAudioContext, out: AudioNode, freq: number, at: number, dur: number, gain = 0.18) {
  for (const [type, mult, g] of [
    ['sine', 1, 1],
    ['triangle', 2, 0.18],
  ] as const) {
    const osc = ctx.createOscillator()
    osc.type = type
    osc.frequency.value = freq * mult
    const env = ctx.createGain()
    decayTo(env.gain, at, gain * g * 1.9, 0.008, dur)
    osc.connect(env).connect(out)
    osc.start(at)
    osc.stop(at + dur + 0.05)
  }
}

/** A muted low thud for wrong answers. */
function thud(ctx: BaseAudioContext, out: AudioNode, at: number) {
  const osc = ctx.createOscillator()
  osc.frequency.setValueAtTime(150, at)
  osc.frequency.exponentialRampToValueAtTime(70, at + 0.16)
  const env = ctx.createGain()
  decayTo(env.gain, at, 0.6, 0.004, 0.18)
  osc.connect(env).connect(out)
  osc.start(at)
  osc.stop(at + 0.25)
}

/** Schedule `name` on `out` starting at `at` (seconds, context time). */
/** The tonal part of check, promote and game end, played over a knock (synthesised or recorded). */
export function chime(ctx: BaseAudioContext, out: AudioNode, name: SynthSound, at = ctx.currentTime) {
  if (name === 'check') {
    tone(ctx, out, 784, at + 0.05, 0.22, 0.12)
    tone(ctx, out, 1175, at + 0.11, 0.3, 0.12)
  } else if (name === 'promote') {
    ;[659, 880, 1319].forEach((f, i) => tone(ctx, out, f, at + 0.06 + i * 0.07, 0.35, 0.12))
  } else if (name === 'gameEnd') {
    ;[523, 659, 784].forEach((f) => tone(ctx, out, f, at + 0.08, 1.1, 0.1))
  }
}

export function synthesize(ctx: BaseAudioContext, out: AudioNode, set: string, name: SynthSound, at = ctx.currentTime) {
  const m = MATERIALS[set] ?? MATERIALS.wood
  switch (name) {
    case 'move':
      return knock(ctx, out, m, at)
    case 'capture':
      // A firmer landing, with the captured piece knocked aside just after.
      knock(ctx, out, m, at, 1.25, 0.94)
      return knock(ctx, out, m, at + 0.022, 0.55, 1.18)
    case 'castle':
      knock(ctx, out, m, at, 1, 1)
      return knock(ctx, out, m, at + 0.085, 0.9, 0.92)
    case 'check':
      knock(ctx, out, m, at, 1.1)
      return chime(ctx, out, name, at)
    case 'promote':
      knock(ctx, out, m, at)
      return chime(ctx, out, name, at)
    case 'gameEnd':
      knock(ctx, out, m, at, 1.2)
      return chime(ctx, out, name, at)
    case 'correct':
      tone(ctx, out, 880, at, 0.18, 0.16)
      return tone(ctx, out, 1319, at + 0.09, 0.32, 0.16)
    case 'error':
      return thud(ctx, out, at)
    case 'notify':
      return tone(ctx, out, 1047, at, 0.35, 0.14)
    case 'victory':
      return [523, 659, 784, 1047].forEach((f, i) => tone(ctx, out, f, at + i * 0.09, i === 3 ? 0.9 : 0.3, 0.14))
    case 'defeat':
      return [440, 349, 294].forEach((f, i) => tone(ctx, out, f, at + i * 0.14, i === 2 ? 0.9 : 0.35, 0.14))
    case 'lowTime': {
      const quiet = ctx.createGain()
      quiet.gain.value = 0.3
      quiet.connect(out)
      return knock(ctx, quiet, MATERIALS.crisp, at, 1, 1.6)
    }
  }
}
