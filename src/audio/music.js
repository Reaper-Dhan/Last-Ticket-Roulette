// Original score for Last Ticket Roulette. Low brass and bowed iron hold the floor, a prepared
// piano picks at a broken five-note figure, and everything leans (loosely) on the rail
// joints. No drum machine: the only pulse is a heart that speeds with tension.
import { tone, noise, createVoice, filtered, rand, mtof } from './synth.js';
import { PERIOD, PULSE, onRail } from './rail.js';

const ROOT = 38; // D2
// how the drone's floor shifts, one entry per four rail joints
const FLOOR = { title: [0, 0, -4, -2], play: [0, 0, 1, 0, -4, -5] };

// The figure, as [pulse, semitones above D4]. It stumbles: the fourth note is often lost.
const FIGURE = [[0, 0], [1, 7], [3, 6], [6, -1], [7, 1]];
const REPLY = [[0, -5], [2, 3], [5, 1]];

export function createMusic(ctx, bus, buffers, state) {
  let mode = null;
  let section = null;
  let next = 0;
  let step = 0;
  let tension = state.tension;
  let voices = [];

  function voice(t, opts, to = section) {
    voices = voices.filter((v) => v.end > t);
    if (voices.length >= 36) voices.shift().kill(t);
    const v = createVoice(ctx, to, opts);
    v.bus = to;
    voices.push(v);
    return v;
  }

  // detuned low brass, the bell opening and closing as the player breathes
  function brass(t, midi, gain, dur, { attack = dur * 0.35, open = 520, send = 0.35 } = {}) {
    const v = voice(t, { send, pan: rand(-0.25, 0.25) });
    const f = mtof(midi);
    const lp = filtered(v, t, { freq: open * 0.45, to: open, dur: attack, q: 1.1 });
    for (const d of [-9 - tension * 10, 7 + tension * 12]) {
      tone(v, { t, out: lp, type: 'sawtooth', freq: f, detune: d, gain: gain * 0.5, dur, attack, release: dur * 0.4 });
    }
    tone(v, { t, freq: f, gain: gain * 0.45, dur, attack, release: dur * 0.4 });
  }

  // a bow drawn across a length of rail: stretched partials that beat against each other
  function bowed(t, midi, gain, dur) {
    const v = voice(t, { send: 0.75, pan: rand(-0.6, 0.6) });
    const f = mtof(midi);
    [[1, 1], [1.004, 0.7], [2.76, 0.22], [2.77, 0.14], [5.4, 0.05]].forEach(([r, a]) =>
      tone(v, { t, freq: f * r, gain: gain * a, dur, attack: dur * 0.45, release: dur * 0.45, vibrato: { rate: rand(2.5, 5), depth: 5 } }));
  }

  // prepared piano: a damped string with a bolt rattling on it
  function piano(t, midi, gain) {
    const v = voice(t, { send: 0.5, pan: rand(-0.3, 0.3) });
    const f = mtof(midi) * (1 + rand(-0.004, 0.004) * (1 + tension * 3));
    tone(v, { t, freq: f, gain, dur: 2.6, attack: 0.004 });
    tone(v, { t, freq: f * 1.007, gain: gain * 0.45, dur: 1.9, attack: 0.004 });
    tone(v, { t, freq: f * 2.41, gain: gain * 0.28, dur: 0.55, attack: 0.003 });
    tone(v, { t, freq: f * 4.83, gain: gain * 0.1, dur: 0.22, attack: 0.002 });
    noise(v, buffers.white, { t, dur: 0.05, freq: Math.min(9000, f * 6), q: 6, gain: gain * 0.5, attack: 0.002 });
  }

  function heart(t, gain) {
    const v = voice(t, { send: 0.04 });
    tone(v, { t, freq: 72, to: 40, gain, dur: 0.26, attack: 0.014 });
    tone(v, { t, freq: 144, to: 80, gain: gain * 0.22, dur: 0.13, attack: 0.01 });
  }

  const loose = (t) => t + rand(-0.035, 0.045);

  function scheduleStep(t) {
    tension += (state.tension - tension) * 0.6;
    const floors = FLOOR[mode];
    const shift = floors[Math.floor(step / 8) % floors.length];

    // drones: overlapping breaths, so the floor never drops out
    if (step % 8 === 0) {
      const dur = PERIOD * 5.4;
      brass(t, ROOT + shift, 0.085, dur, { attack: step === 0 ? 2 : PERIOD * 1.4, open: 430 + tension * 500 });
      brass(t + PULSE, ROOT + shift + 7 - (tension > 0.55 ? 1 : 0), 0.045, dur - PULSE, { open: 380 + tension * 420 });
      if (step % 16 === 8) brass(t + PERIOD, ROOT + shift + 15, 0.02, PERIOD * 3, { open: 900 });
    }
    if (step % 12 === 4) bowed(t, ROOT + shift + (step % 24 === 4 ? 31 : 27), 0.022, PERIOD * 4);

    // the broken figure, then silence, then something like an answer
    const bar = step % 32;
    const every = mode === 'title' ? 1 : 0.8;
    for (const [from, phrase] of [[4, FIGURE], [20, REPLY]]) {
      for (const [pos, semi] of phrase) {
        if (bar !== from + pos) continue;
        if (Math.random() > every || (pos === 6 && Math.random() < 0.5)) continue;
        const bend = tension > 0.6 && Math.random() < 0.4 ? 1 : 0;
        piano(loose(t), ROOT + 24 + semi + bend, 0.085);
      }
    }
    if (bar === 15 && Math.random() < 0.6) piano(loose(t), ROOT + 12 + shift, 0.09);

    if (mode !== 'play') return;

    // rising unease: a semitone rub and a tritone that creep upward
    if (tension > 0.3 && step % 4 === 0) {
      const x = (tension - 0.3) / 0.7;
      const climb = Math.floor(x * 4);
      bowed(t, ROOT + 36 + climb, 0.008 + 0.018 * x, PERIOD * 2.6);
      bowed(t + PULSE * 0.5, ROOT + 37 + climb + (tension > 0.75 ? 5 : 0), 0.006 + 0.016 * x, PERIOD * 2.4);
    }
    // heart: distant when calm, on every pulse when the muzzle is up
    const every4 = tension < 0.35 ? 4 : tension < 0.7 ? 2 : 1;
    if (step % every4 === 0) {
      const g = 0.09 + 0.24 * tension;
      heart(loose(t), g);
      heart(t + 0.24 - tension * 0.07, g * 0.6);
    }
  }

  function retire(now, fade) {
    if (!section) return;
    const old = section;
    for (const g of [old.dry, old.wet]) {
      g.gain.setValueAtTime(1, now);
      g.gain.linearRampToValueAtTime(0, now + fade);
    }
    const own = voices.filter((v) => v.bus === old);
    for (const v of own) for (const s of v.sources) {
      try { s.stop(now + fade + 0.05); } catch { /* already stopped */ }
    }
    voices = voices.filter((v) => v.bus !== old);
  }

  function open() {
    const s = { dry: ctx.createGain(), wet: ctx.createGain() };
    s.dry.connect(bus.dry);
    s.wet.connect(bus.wet);
    return s;
  }

  function setMode(name, now) {
    if (name === mode) return;
    retire(now, name === 'lose' || name === 'win' ? 0.9 : 1.8);
    section = open();
    mode = name;
    step = 0;
    next = onRail(now + 0.12, PULSE);
    if (name === 'win') warmChord(now + 1.6);
    if (name === 'lose') dying(now + 0.4);
  }

  // thaw: one chord, D major with an added ninth, and then quiet
  function warmChord(t) {
    [[38, 0.085], [45, 0.06], [54, 0.045], [57, 0.035], [64, 0.028], [69, 0.02]].forEach(([m, g], i) =>
      brass(t + i * 0.16, m, g, 11 - i * 0.16, { attack: 1.6, open: 1300, send: 0.6 }));
    [74, 78, 81].forEach((m, i) => piano(t + 1.4 + i * 0.5, m, 0.04));
  }

  // the floor sags and the figure runs down
  function dying(t) {
    const v = voice(t, { send: 0.45 });
    const lp = filtered(v, t, { freq: 600, to: 90, dur: 8 });
    for (const [m, g] of [[ROOT, 0.07], [ROOT + 6, 0.04], [ROOT + 13, 0.025]]) {
      for (const d of [-8, 9]) {
        tone(v, { t, out: lp, type: 'sawtooth', freq: mtof(m), to: mtof(m - 5), detune: d, gain: g, dur: 9, attack: 0.5, release: 6 });
      }
    }
    [[0.6, 62], [1.6, 69], [3.1, 68], [5.4, 61]].forEach(([d, m], i) => piano(t + d, m, 0.07 - i * 0.012));
  }

  return {
    setMode,
    pump(now, until) {
      if (mode !== 'title' && mode !== 'play') return;
      // after a stall, skip ahead instead of firing a burst of late notes
      if (next < now) next = onRail(now + 0.05, PULSE);
      while (next < until) {
        scheduleStep(next);
        next += PULSE;
        step++;
      }
    },
  };
}
