"""Masters the recorded shotgun (Winchester Model 12, The Free Firearm Sound Library, CC0) for the game.

    python3 -I tools/audio/shots.py "<Prepared SFX Library folder>" public/audio

The gun was recorded in the open. Here each shot is taken from the near microphone, given its low end from the
middle one, stood inside a closed wooden carriage, and brought up the way a loud sound is heard.
"""
import subprocess, sys
import numpy as np

SR = 48000
src, out = sys.argv[1], sys.argv[2]
rng = np.random.default_rng(12)


def load(name):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{src}/{name}', '-ar', str(SR), '-ac', '2', '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)


def cut(x, at, dur, pre=0.0015):
    """From just before the first loud sample after `at`."""
    a = int(at * SR)
    on = a + int(np.argmax(np.abs(x[a:a + SR // 2]).max(1) > 0.12))
    s = on - int(pre * SR)
    y = x[s:s + int(dur * SR)].copy()
    y[:int(pre * SR)] *= np.linspace(0, 1, int(pre * SR))[:, None]
    return y


def band(x, lo=None, hi=None, order=2):
    """Zero-phase would ring before the shot, so: causal one-pole pairs."""
    y = x
    f = np.fft.rfftfreq(2 * len(x), 1 / SR)
    h = np.ones_like(f, dtype=complex)
    s = 1j * f
    if hi: h = h / (1 + 1.414 * s / hi + (s / hi) ** 2) ** (order / 2)
    if lo: h = h * ((s / lo) ** 2 / (1 + 1.414 * s / lo + (s / lo) ** 2)) ** (order / 2)
    return np.fft.irfft(np.fft.rfft(y, 2 * len(x), axis=0) * h[:, None], axis=0)[:len(x)]


def env(x, attack, release):
    a, r = np.exp(-1 / (attack * SR)), np.exp(-1 / (release * SR))
    m, e, o = np.abs(x).max(1), 0.0, np.empty(len(x))
    for i, v in enumerate(m):
        k = a if v > e else r
        e = v + (e - v) * k
        o[i] = e
    return o


def lift(x, ratio, attack=0.0004, release=0.03, floor=0.004):
    """Upward compression: the quiet part of the shot is raised, its first instant is left alone."""
    e = np.maximum(env(x, attack, release), floor)
    return x * ((e / e.max()) ** (1 / ratio - 1))[:, None]


def carriage(dur=1.1):
    """Impulse response of the car: panelling close by, seats soaking up the top, a short dark ring."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    ir = np.zeros((n, 2))
    for ms, g in [(3.4, .55), (5.9, .5), (8.8, .42), (12.7, .38), (17.9, .3), (24.5, .27), (33, .2), (46, .17), (63, .12)]:
        for c in range(2):
            ir[int(ms * (1 + 0.09 * (c - .5) + rng.normal() * .02) * SR / 1000), c] += g * (1 if rng.random() > .3 else -1)
    for lo, hi, rt, g in [(45, 220, .95, .034), (220, 1100, .85, .050), (1100, 4200, .60, .046), (4200, 12000, .32, .030)]:
        noise = rng.normal(size=(n, 2))
        if hi < 300: noise[:, 1] = noise[:, 0]  # low notes have no side
        ir += band(noise, lo, hi) * (np.exp(-6.9 * t / rt) * (1 - np.exp(-t / .006)))[:, None] * g * np.sqrt(9000 / (hi - lo)) ** .5
    return band(ir, 60, 11000)


def convolve(x, ir):
    n = len(x) + len(ir)
    return np.fft.irfft(np.fft.rfft(x, n, axis=0) * np.fft.rfft(ir, n, axis=0), n, axis=0)[:len(x)]


def save(name, y, peak):
    y = y * (peak / np.abs(y).max())
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-',
                    '-c:a', 'flac', '-sample_fmt', 's16', '-compression_level', '12', f'{out}/{name}.flac'],
                   input=y.astype(np.float32).tobytes(), check=True)


near, mid = load('Model 12/K_22P.wav'), load('Model 12/K_17P.wav')
DUR, WET = 2.1, 0.34
room = carriage()
for k, (a, b) in enumerate([(0.78, 0.84), (7.38, 6.99), (0.78, 6.99)], 1):
    n, m = cut(near, a, DUR), cut(mid, b, DUR)
    t = np.arange(len(n)) / SR
    # the open-air echo off the far bank belongs to the range, not to a train
    shut = np.where(t < .07, 1, np.exp(-(t - .07) / .11))[:, None]
    unit = lambda x: x / np.sqrt((x[:int(.05 * SR)] ** 2).mean())
    # each part of the sound is raised on its own, or the boom would hold the crack down
    dry = (1.0 * unit(lift(band(m * shut, 38, 140), 1.6, release=.05))
           + 0.80 * unit(lift(band(n * shut, 140, 600), 1.8))
           + 1.00 * unit(lift(band(n * shut, 600, 2600), 1.8))
           + 0.85 * unit(lift(band(n * shut, 2600, 15000), 1.7, release=.02)))
    # the two near microphones stand well apart, and summed they comb: one is the gun, the room gives the width
    dry = np.repeat(dry[:, [k // 3]], 2, axis=1) + 0.12 * dry
    wet = convolve(dry, room)
    y = dry / np.abs(dry).max() + WET * wet / np.abs(wet).max()
    y = band(y, 34, None)
    y = np.tanh(y / np.abs(y).max() * 4.5)  # a loud sound squares off in the ear
    y *= np.minimum(1, (DUR - t) / .5)[:, None] ** 1.5
    save(f'shot{k}', y, 0.94)

# the pump, worked between the two shots: back, then home
def stroke(a, b):
    y = band(near[int(a * SR):int(b * SR)], 90, None)
    e = np.minimum(1, np.minimum(np.arange(len(y)) / (.006 * SR), np.arange(len(y))[::-1] / (.05 * SR)))
    return y * e[:, None]

back, home = stroke(4.245, 4.42), stroke(4.69, 5.02)
gap = int(.20 * SR)
y = np.zeros((int(.75 * SR), 2))
y[:len(back)] += back / np.abs(back).max() * .8
y[gap - int(.10 * SR):gap - int(.10 * SR) + len(home)] += home / np.abs(home).max()
y = lift(y, 1.35, floor=.02)
y = y + .3 * convolve(y, room)
save('pump', y, 0.8)
