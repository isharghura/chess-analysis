"""Wooden piece knocks for Eloholic's move sounds, synthesized from scratch (no samples):
a noise click through a few wooden resonances, plus a faint thump from the table.
"""
import array, math, os, random, subprocess, sys

SR = 44100


def buf(ms):
    return [0.0] * int(SR * ms / 1000)


def biquad_bp(x, f0, q):
    w = 2 * math.pi * f0 / SR
    alpha = math.sin(w) / (2 * q)
    b0, b2 = alpha, -alpha
    a0, a1, a2 = 1 + alpha, -2 * math.cos(w), 1 - alpha
    y = [0.0] * len(x)
    x1 = x2 = y1 = y2 = 0.0
    for i, v in enumerate(x):
        o = (b0 * v + b2 * x2 - a1 * y1 - a2 * y2) / a0
        x2, x1, y2, y1 = x1, v, y1, o
        y[i] = o
    return y


def add(dst, src, t_ms=0.0, gain=1.0):
    o = int(SR * t_ms / 1000)
    for i, v in enumerate(src):
        if o + i < len(dst):
            dst[o + i] += v * gain


def knock(rng, modes, click_ms=2.5, click_band=(600, 0.9), ring_db=-14, tau_ms=11, thump=(85, 62, 0.9, 16), length_ms=140, air=0.35):
    """One piece-on-board knock: a noise click through the board's resonances, plus a low thump.

    modes: [(freq, relative amp)]; ring_db: level of the ringing against the click; tau_ms: ring decay.
    thump: (start Hz, end Hz, amp, decay ms).
    """
    out = buf(length_ms)
    # Exciter: a very short noise burst.
    n = int(SR * click_ms / 1000)
    burst = [rng.uniform(-1, 1) * math.sin(math.pi * i / n) ** 0.5 for i in range(n)] + [0.0] * (len(out) - n)
    # The click itself: the burst, band-limited to the wood's range.
    click = biquad_bp(burst, click_band[0], click_band[1])
    pk = max(abs(v) for v in click) or 1
    add(out, [v / pk for v in click])
    # A little high-frequency snap on the hit, as a real piece has.
    snap = biquad_bp(burst, click_band[0] * 4.5, 0.6)
    sp = max(abs(v) for v in snap) or 1
    add(out, [v / sp for v in snap], gain=air)
    # The ring: the same burst through a resonator per mode, each dying away quickly.
    ring = buf(length_ms)
    for f, amp in modes:
        q = math.pi * f * (tau_ms / 1000)  # Q that gives this decay time
        res = biquad_bp(burst, f * rng.uniform(0.985, 1.015), q)
        rp = max(abs(v) for v in res) or 1
        add(ring, [v / rp * amp for v in res])
    rp = max(abs(v) for v in ring) or 1
    add(out, [v / rp for v in ring], gain=10 ** (ring_db / 20))
    # The thump: the table under the board.
    f0, f1, amp, tdec = thump
    ph = 0.0
    for i in range(len(out)):
        t = i / SR
        f = f1 + (f0 - f1) * math.exp(-t / 0.012)
        ph += 2 * math.pi * f / SR
        out[i] += amp * math.sin(ph) * math.exp(-t / (tdec / 1000)) * min(1, t / 0.0015)
    return out


def pulse(f, ms, tau_ms=85, attack_ms=7, second=0.12, glide_to=None, glide_ms=120):
    """A soft, nearly pure tone that swells in quickly and dies away."""
    out = buf(ms)
    ph = ph2 = 0.0
    for i in range(len(out)):
        t = i / SR
        cur = f if glide_to is None else glide_to + (f - glide_to) * (1 / (1 + math.exp((t * 1000 - glide_ms) / 12)))
        ph += 2 * math.pi * cur / SR
        ph2 += 2 * math.pi * cur * (4 / 3) / SR
        env = (1 - math.exp(-t / (attack_ms / 1000 / 3))) * math.exp(-t / (tau_ms / 1000))
        out[i] = env * (math.sin(ph) + second * math.sin(ph2))
    fade = int(SR * 0.02)
    for k in range(fade):
        out[len(out) - fade + k] *= 1 - (k + 1) / fade
    return out


def write(samples, path, peak_db=-3.0):
    pk = max(abs(v) for v in samples) or 1
    g = 10 ** (peak_db / 20) / pk
    # 4 ms fade-out so nothing clicks at the end.
    fade = min(len(samples), int(SR * 0.004))
    s = list(samples)
    for k in range(fade):
        s[len(s) - fade + k] *= 1 - (k + 1) / fade
    pcm = array.array('h', [max(-32768, min(32767, int(v * g * 32767))) for v in s])
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '128k', path],
                   input=pcm.tobytes(), check=True)


# Move/capture/castle voice: a short, dull knock with a low thump.
VARIANTS = {
    'classic': dict(name='Classic', seed=7,
                    move=[(450, .7), (530, .9), (610, 1), (650, .9), (720, .8), (830, .6)], move_tau=10, move_ring=-12, move_thump=(92, 76, .11, 13),
                    cap=[(540, .6), (590, .9), (660, .7), (830, 1), (905, .9), (1046, .8), (1110, .9)], cap_tau=9, cap_ring=-2, cap_thump=(104, 92, .085, 26),
                    click=(620, .8), tone=570),
}
