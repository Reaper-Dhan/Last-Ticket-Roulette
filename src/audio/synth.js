// Tiny WebAudio building blocks. Everything works on AudioContext and OfflineAudioContext.

export const rand = (a, b) => a + Math.random() * (b - a);
export const jitter = (v, amount = 0.03) => v * (1 + (Math.random() * 2 - 1) * amount);
export const clamp01 = (v, fallback = 0) => (Number.isFinite(+v) ? Math.min(1, Math.max(0, +v)) : fallback);
export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

const FLOOR = 0.001;

export function createNoise(ctx, kind = 'white', seconds = 4) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'brown') {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.2;
    } else d[i] = w;
  }
  return buf;
}

export function createImpulse(ctx, seconds = 2.8) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  const pre = Math.floor(ctx.sampleRate * 0.012);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = pre; i < n; i++) {
      const x = (i - pre) / (n - pre);
      // the tail darkens as it decays, like a closed wooden carriage
      const k = 0.85 - 0.7 * x;
      lp += k * (Math.random() * 2 - 1 - lp);
      d[i] = lp * Math.pow(1 - x, 3.2);
    }
  }
  return buf;
}

// A voice is one sound: a level node feeding a bus (dry and reverb send).
export function createVoice(ctx, bus, { level = 1, send = 0.2, pan = 0 } = {}) {
  const input = ctx.createGain();
  input.gain.value = level;
  let tail = input;
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    input.connect(p);
    tail = p;
  }
  tail.connect(bus.dry);
  let sendNode = null;
  if (send > 0) {
    sendNode = ctx.createGain();
    sendNode.gain.value = send;
    tail.connect(sendNode);
    sendNode.connect(bus.wet);
  }
  const voice = {
    ctx,
    input,
    end: 0,
    live: 0,
    sources: [],
    add(src, stopAt) {
      voice.live++;
      voice.sources.push(src);
      voice.end = Math.max(voice.end, stopAt);
      src.onended = () => {
        if (--voice.live === 0) {
          input.disconnect();
          if (tail !== input) tail.disconnect();
          if (sendNode) sendNode.disconnect();
        }
      };
    },
    kill(t) {
      input.gain.setTargetAtTime(0, t, 0.012);
      for (const s of voice.sources) {
        try { s.stop(t + 0.08); } catch { /* already stopped */ }
      }
      voice.end = t;
    },
  };
  return voice;
}

// Attack then exponential decay to silence.
function pluck(param, t, peak, attack, dur) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + attack);
  // very short grains: keep the three points in order
  const low = t + Math.max(attack + 0.003, dur - 0.008);
  param.exponentialRampToValueAtTime(Math.max(peak * FLOOR, 1e-6), low);
  param.linearRampToValueAtTime(0, Math.max(t + dur, low + 0.003));
}

// Slow swell: fade in, hold, fade out.
function swell(param, t, peak, attack, release, dur) {
  const a = Math.min(attack, dur * 0.5);
  const r = Math.min(release, dur - a);
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + a);
  param.setValueAtTime(peak, t + dur - r);
  param.linearRampToValueAtTime(0, t + dur);
}

function shape(param, o, t, dur, peak) {
  const attack = Math.min(o.attack ?? 0.004, dur * 0.6);
  if (o.release) swell(param, t, peak, attack, o.release, dur);
  else pluck(param, t, peak, attack, dur);
}

export function tone(v, o) {
  const { ctx } = v;
  const t = o.t;
  const dur = o.dur ?? 0.5;
  const osc = ctx.createOscillator();
  if (o.wave) osc.setPeriodicWave(o.wave);
  else osc.type = o.type || 'sine';
  osc.frequency.setValueAtTime(o.freq, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide ?? dur));
  if (o.detune) osc.detune.value = o.detune;
  const g = ctx.createGain();
  g.gain.value = 0; // silent until the envelope starts, or noise can click
  shape(g.gain, o, t, dur, o.gain ?? 0.2);
  osc.connect(g);
  if (o.vibrato) {
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = o.vibrato.rate;
    depth.gain.value = o.vibrato.depth;
    lfo.connect(depth);
    depth.connect(osc.detune);
    lfo.start(t);
    lfo.stop(t + dur + 0.02);
    v.add(lfo, t + dur + 0.02);
  }
  g.connect(o.out || v.input);
  osc.start(t);
  osc.stop(t + dur + 0.02);
  v.add(osc, t + dur + 0.02);
  return osc;
}

export function noise(v, buffer, o) {
  const { ctx } = v;
  const t = o.t;
  const dur = o.dur ?? 0.3;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = o.type || 'bandpass';
  f.frequency.setValueAtTime(o.freq ?? 1000, t);
  if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide ?? dur));
  f.Q.value = o.q ?? 1;
  const g = ctx.createGain();
  g.gain.value = 0; // silent until the envelope starts, or noise can click
  shape(g.gain, o, t, dur, o.gain ?? 0.2);
  src.connect(f);
  f.connect(g);
  let last = g;
  if (o.tremolo) {
    // amplitude flutter (wings, rustles)
    const am = ctx.createGain();
    am.gain.value = 0.5;
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.setValueAtTime(o.tremolo.rate, t);
    if (o.tremolo.to) lfo.frequency.linearRampToValueAtTime(o.tremolo.to, t + dur);
    depth.gain.value = 0.5;
    lfo.connect(depth);
    depth.connect(am.gain);
    lfo.start(t);
    lfo.stop(t + dur + 0.02);
    v.add(lfo, t + dur + 0.02);
    g.connect(am);
    last = am;
  }
  last.connect(o.out || v.input);
  src.start(t, Math.random() * buffer.duration * 0.9);
  src.stop(t + dur + 0.02);
  v.add(src, t + dur + 0.02);
  return src;
}

// A filter in front of a voice, optionally sweeping. Use the result as `out`.
export function filtered(v, t, { type = 'lowpass', freq = 800, to, dur = 1, q = 0.7 } = {}) {
  const f = v.ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  f.connect(v.input);
  return f;
}
