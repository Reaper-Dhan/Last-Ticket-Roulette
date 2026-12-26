// The shotgun, worked out sample by sample: a live round fired inside a closed wooden carriage.
// Node graphs smear the first millisecond, and that is where a gunshot lives.

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// two-pole state variable filter: returns low, band and high at once; the cutoff may move
function svf(rate, q) {
  let low = 0, band = 0, at = -1, g = 0, a = 0;
  const k = 1 / q;
  const out = { low: 0, band: 0, high: 0 };
  return (x, hz) => {
    if (Math.abs(hz - at) > at * 0.004) { at = hz; g = Math.tan((Math.PI * Math.min(hz, rate * 0.45)) / rate); a = 1 / (1 + g * (g + k)); }
    const v3 = x - low, v1 = a * (band + g * v3), v2 = low + g * v1;
    band = 2 * v1 - band; low = 2 * v2 - low;
    out.low = v2; out.band = v1; out.high = x - k * v1 - v2;
    return out;
  };
}

/** Stereo samples of one shot, about two seconds, peaking just under full scale. */
export function renderShot(rate = 48000, seed = 1) {
  const rnd = random(seed * 7919 + 13), white = () => rnd() * 2 - 1;
  const vary = (v, k) => v * (1 + white() * k);
  const n = Math.floor(rate * 2.1);
  const dry = new Float32Array(n), L = new Float32Array(n), R = new Float32Array(n);

  // ---- at the muzzle
  const crackF = svf(rate, 0.6), midF = svf(rate, 0.7), chestF = svf(rate, 0.8), airF = svf(rate, 0.6);
  const top = vary(190, 0.08), floor = vary(58, 0.06);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate, w = white();
    // pressure wave: straight up, then through zero into a short suction
    let x = t < 0.0011 ? 1.5 * (1 - (2.1 * t) / 0.0011) : -1.65 * Math.exp(-(t - 0.0011) / 0.0009);
    x += crackF(w, 2600).high * 2.1 * Math.exp(-t / 0.011);
    x += midF(w, 850).band * 6.5 * Math.exp(-t / 0.042);
    x += chestF(w, 260).band * 7.5 * Math.exp(-t / 0.085);
    x += airF(w, 110).low * 3.2 * Math.exp(-t / 0.16) * (1 - Math.exp(-t / 0.01));
    // the thump in the chest
    phase += (2 * Math.PI * (floor + (top - floor) * Math.exp(-t / 0.028))) / rate;
    x += Math.sin(phase) * 1.15 * (1 - Math.exp(-t / 0.0012)) * Math.exp(-t / 0.095);
    dry[i] = Math.tanh(x * 1.5);
  }

  // ---- off the panelling: close walls first, then the length of the car
  const walls = [[3.7, 0.52], [6.1, 0.46], [9.8, 0.42], [14.3, 0.36], [21.5, 0.3], [31, 0.25], [47, 0.2], [68, 0.17], [97, 0.12], [131, 0.08]];
  for (const [out, spread] of [[L, 0.93], [R, 1.08]]) {
    for (let i = 0; i < n; i++) out[i] = dry[i];
    walls.forEach(([ms, gain], j) => {
      const d = Math.round((ms * spread * vary(1, 0.03) * rate) / 1000), k = Math.exp((-2 * Math.PI * (5200 / (1 + j * 0.55))) / rate);
      let lp = 0;
      const g = gain * (j % 2 === (spread > 1 ? 1 : 0) ? 1 : 0.72);
      for (let i = d; i < n; i++) { lp = dry[i - d] * (1 - k) + lp * k; out[i] += lp * g; }
    });
    // the ring of the room, darkening as it goes
    const tail = svf(rate, 0.55), rumble = svf(rate, 0.7);
    for (let i = 0; i < n; i++) {
      const t = i / rate, w = white();
      const rise = 1 - Math.exp(-t / 0.018);
      out[i] += tail(w, 190 + 3000 * Math.exp(-t / 0.2)).low * rise * (1.25 * Math.exp(-t / 0.15) + 0.42 * Math.exp(-t / 0.5));
      out[i] += rumble(w, 90).low * rise * 0.6 * Math.exp(-t / 0.42);
    }
  }

  // ---- glasses, lamp chains and window catches jump afterwards
  for (let j = 0; j < 16; j++) {
    const at = 0.045 + rnd() ** 1.6 * 0.6, hz = 1900 + rnd() * 4600, die = 0.012 + rnd() * 0.035, g = (0.02 + rnd() * 0.035) * (1 - at), pan = rnd();
    const s = Math.floor(at * rate), e = Math.min(n, s + Math.floor(die * 7 * rate));
    for (let i = s; i < e; i++) {
      const t = (i - s) / rate, v = g * Math.exp(-t / die) * (Math.sin(2 * Math.PI * hz * t) + 0.5 * Math.sin(2 * Math.PI * hz * 2.71 * t));
      L[i] += v * (1 - pan * 0.7); R[i] += v * (0.3 + pan * 0.7);
    }
  }

  // nothing below 40 Hz: it only eats headroom
  for (const out of [L, R]) { const hp = svf(rate, 0.7); for (let i = 0; i < n; i++) out[i] = hp(out[i], 42).high; }

  let peak = 0;
  for (const out of [L, R]) for (let i = 0; i < n; i++) { out[i] = Math.tanh(out[i] * 0.95); peak = Math.max(peak, Math.abs(out[i])); }
  const fade = Math.floor(rate * 0.25);
  for (const out of [L, R]) for (let i = 0; i < n; i++) out[i] *= (0.94 / peak) * Math.min(1, (n - 1 - i) / fade);
  return [L, R];
}
