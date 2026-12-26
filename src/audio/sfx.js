// One recipe per sound name. Each gets (kit, t, opts) and writes into kit.v.
import { tone, noise, filtered, rand, jitter, clamp01 } from './synth.js';

// struck iron or brass: inharmonic partials, higher ones die sooner
function metal(k, t, f, gain = 0.2, dur = 0.3, ratios = [1, 1.59, 2.74, 4.12]) {
  const base = jitter(f, 0.03);
  ratios.forEach((r, i) => {
    if (base * r < 13000) tone(k.v, { t, freq: jitter(base * r, 0.005), gain: gain / (1 + i * 0.8), dur: dur / (1 + i * 0.5), attack: 0.002 });
  });
  noise(k.v, k.white, { t, dur: 0.025, freq: Math.min(9000, base * 2.5), q: 1, gain: gain * 0.8, attack: 0.002 });
}

const knock = (k, t, f = 120, gain = 0.3, dur = 0.12) => {
  tone(k.v, { t, freq: jitter(f, 0.06), to: f * 0.5, gain, dur, attack: 0.003 });
  noise(k.v, k.brown, { t, dur: dur * 0.7, type: 'lowpass', freq: f * 7, gain: gain * 1.2, attack: 0.002 });
};

const click = (k, t, f = 2600, gain = 0.3) =>
  noise(k.v, k.white, { t, dur: 0.018, freq: jitter(f, 0.08), q: 2.5, gain, attack: 0.001 });

const scrape = (k, t, f, to, dur, gain = 0.2, q = 2) =>
  noise(k.v, k.white, { t, dur, freq: jitter(f, 0.08), to: jitter(to, 0.08), q, gain, attack: dur * 0.3, release: dur * 0.4 });

// one shell thumbed into the tube
function thumb(k, t) {
  scrape(k, t, 900, 1700, 0.07, 0.18);
  click(k, t + 0.065, 1900, 0.4);
  knock(k, t + 0.068, 190, 0.18, 0.07);
}

// one hard mechanical stop: snap, body and weight
function clack(k, t, f, gain) {
  noise(k.v, k.white, { t, dur: 0.009, type: 'highpass', freq: 2200, q: 0.7, gain: gain * 1.5, attack: 0.0006 });
  noise(k.v, k.white, { t, dur: 0.045, freq: jitter(f, 0.06), q: 1.8, gain: gain * 1.7, attack: 0.001 });
  metal(k, t + 0.001, f * 0.62, gain * 0.3, 0.11, [1, 1.47, 2.09, 3.4]);
  knock(k, t, 175, gain * 0.75, 0.08);
}

// the lever thrown down, the case out, and slammed home: ka-CHAK
function lever(k, t) {
  if (k.pump) { // the recorded action; the synthesised one is for when it has not arrived
    const src = k.v.ctx.createBufferSource(), g = k.v.ctx.createGain();
    src.buffer = k.pump;
    src.playbackRate.value = rand(0.97, 1.03);
    g.gain.value = PUMP;
    src.connect(g).connect(k.v.input);
    src.start(t);
    k.v.add(src, t + 0.8);
    knock(k, t + 0.04, 170, 0.2, 0.06); // its weight, felt through the hands
    knock(k, t + 0.245, 140, 0.34, 0.08);
    return;
  }
  scrape(k, t, 900, 2100, 0.075, 0.16, 2);
  clack(k, t + 0.07, 1500, 0.42);
  scrape(k, t + 0.115, 2600, 1500, 0.09, 0.13, 2);
  clack(k, t + 0.215, 1150, 0.62);
  click(k, t + 0.245, 3300, 0.14);
}

function lift(k, t) {
  scrape(k, t, 300, 800, 0.3, 0.14, 0.8); // stock dragged off the cloth
  metal(k, t + 0.16, 410, 0.08, 0.25);
  click(k, t + 0.3, 1500, 0.2);
  knock(k, t + 0.34, 110, 0.16, 0.1);
}

// a breath drawn and held
function breath(k, t) {
  noise(k.v, k.white, { t, dur: 0.85, freq: jitter(700, 0.1), to: 1350, q: 1.4, gain: 0.16, attack: 0.55, release: 0.12 });
  noise(k.v, k.white, { t, dur: 0.85, freq: 2600, to: 3400, q: 2, gain: 0.04, attack: 0.55, release: 0.12 });
}

function shellDrop(k, t) {
  metal(k, t, 2100, 0.1, 0.09);
  knock(k, t, 260, 0.12, 0.05);
  metal(k, t + rand(0.11, 0.15), 2250, 0.055, 0.07);
  metal(k, t + rand(0.21, 0.26), 2180, 0.025, 0.05);
}

function ticket(k, t) {
  // fibres giving way, then the stub parting
  for (let i = 0; i < 16; i++) {
    noise(k.v, k.white, { t: t + i * 0.014 + rand(0, 0.008), dur: 0.02, freq: 1800 + i * 190 + rand(-200, 200), q: 1.4,
      gain: rand(0.14, 0.34), attack: 0.002 });
  }
  noise(k.v, k.white, { t: t + 0.24, dur: 0.07, type: 'highpass', freq: 2500, gain: 0.3, attack: 0.002 });
}

// the hammer falls on nothing much: a hard steel snap, the spring, a cough of dust
function puff(k, t) {
  noise(k.v, k.white, { t, dur: 0.012, type: 'highpass', freq: 1800, q: 0.7, gain: 1.1, attack: 0.0006 });
  noise(k.v, k.white, { t, dur: 0.05, freq: jitter(1250, 0.06), q: 1.6, gain: 1.1, attack: 0.001 });
  metal(k, t + 0.001, 940, 0.2, 0.09, [1, 1.83, 2.9, 4.6]);
  knock(k, t, 210, 0.5, 0.07);
  metal(k, t + 0.012, 2850, 0.035, 0.22, [1, 1.34]); // spring
  noise(k.v, k.white, { t: t + 0.015, dur: 0.16, freq: jitter(480, 0.08), to: 260, q: 1.6, gain: 0.4, attack: 0.01 });
}

const PUMP = 1;
let lastShot = -1;
function blast(k, t) {
  // never the same recording twice running
  let i = Math.floor(Math.random() * k.shots.length);
  if (i === lastShot) i = (i + 1) % k.shots.length;
  lastShot = i;
  const src = k.v.ctx.createBufferSource();
  src.buffer = k.shots[i];
  src.playbackRate.value = rand(0.97, 1.02);
  src.connect(k.v.input);
  src.start(t);
  k.v.add(src, t + 2.3);
}

function fork(k, t) {
  knock(k, t, 300, 0.1, 0.04);
  const f = jitter(440, 0.004);
  tone(k.v, { t: t + 0.02, freq: f, gain: 0.2, dur: 2.0, attack: 0.012 });
  tone(k.v, { t: t + 0.02, freq: f + 2.3, gain: 0.08, dur: 1.7, attack: 0.012 });
  tone(k.v, { t: t + 0.02, freq: f * 6.27, gain: 0.04, dur: 0.3, attack: 0.002 });
}

// a station bell counting off: for the timetable
function timetable(k, t) {
  scrape(k, t, 1800, 4200, 0.22, 0.14, 0.9);
  scrape(k, t + 0.24, 3600, 1500, 0.18, 0.11, 0.9);
  for (let i = 0; i < 4; i++) click(k, t + 0.46 + i * 0.075 + rand(0, 0.01), 2100, 0.28);
  metal(k, t + 0.8, 1180, 0.08, 0.5, [1, 2.4, 3.9]);
}

function brake(k, t) {
  scrape(k, t, 500, 1400, 0.1, 0.2);
  metal(k, t + 0.08, 340, 0.15, 0.2);
  const f = jitter(2500, 0.05);
  for (const [r, g] of [[1, 0.09], [1.013, 0.07], [1.51, 0.04]]) {
    tone(k.v, { t: t + 0.12, freq: f * r, to: f * r * 0.86, gain: g, dur: 0.95, attack: 0.05, vibrato: { rate: rand(24, 31), depth: 40 } });
  }
  noise(k.v, k.white, { t: t + 0.12, dur: 1.1, freq: 4200, to: 2200, q: 2, gain: 0.14, attack: 0.06 });
}

function thermos(k, t) {
  for (let i = 0; i < 3; i++) click(k, t + i * 0.07, 1300 + i * 200, 0.22); // cap unscrewing
  noise(k.v, k.white, { t: t + 0.3, dur: 0.75, freq: jitter(520, 0.06), to: 1500, q: 7, gain: 0.45, attack: 0.1, release: 0.2 });
  for (let i = 0; i < 9; i++) {
    const f = 260 + i * 60;
    tone(k.v, { t: t + 0.34 + i * 0.07 + rand(0, 0.02), freq: f, to: f * 1.8, glide: 0.04, gain: 0.05, dur: 0.07, attack: 0.006 });
  }
  tone(k.v, { t: t + 1.05, freq: 392, gain: 0.05, dur: 0.8, attack: 0.3 });
}

function coal(k, t) {
  metal(k, t, 1500, 0.09, 0.08); // tongs
  noise(k.v, k.white, { t: t + 0.08, dur: 1.2, type: 'highpass', freq: 5200, to: 2400, gain: 0.22, attack: 0.015 });
  noise(k.v, k.brown, { t: t + 0.08, dur: 0.6, type: 'lowpass', freq: 500, gain: 0.2, attack: 0.02 });
  for (let i = 0; i < 11; i++) click(k, t + 0.1 + rand(0, 0.9), rand(1800, 5000), rand(0.05, 0.2));
}

function points(k, t) {
  scrape(k, t, 250, 520, 0.28, 0.3, 4);
  knock(k, t + 0.27, 90, 0.5, 0.22);
  metal(k, t + 0.27, 230, 0.24, 0.6);
  knock(k, t + 0.46, 70, 0.3, 0.18); // the far rail answering
  metal(k, t + 0.46, 310, 0.1, 0.35);
}

function badge(k, t) {
  metal(k, t, 1650, 0.14, 0.7, [1, 1.51, 2.63, 3.7]);
  click(k, t + 0.09, 3000, 0.2);
  metal(k, t + 0.1, 1990, 0.07, 0.4);
}

function whistle(k, t) {
  const f = jitter(2150, 0.02);
  for (const [s, dur] of [[0, 0.16], [0.21, 0.6]]) {
    for (const [r, g] of [[1, 0.13], [1.18, 0.07]]) {
      tone(k.v, { t: t + s, freq: f * r * 0.96, to: f * r, glide: 0.05, gain: g, dur, attack: 0.025, release: 0.08,
        vibrato: { rate: rand(28, 34), depth: 55 } }); // the pea
    }
    noise(k.v, k.white, { t: t + s, dur, freq: f, q: 5, gain: 0.12, attack: 0.02, release: 0.08 });
  }
}

function coins(k, t, n = 1, gap = 0.09) {
  for (let i = 0; i < n; i++) metal(k, t + i * gap + rand(0, 0.012), rand(2500, 3300), 0.1, 0.22, [1, 1.47, 2.09]);
}

// muted brass, a short announcement-chime of our own
function horns(k, t, notes, step, gain = 0.1, dur = 1.4) {
  const lp = filtered(k.v, t, { freq: 1100 });
  notes.forEach((f, i) => {
    for (const d of [-6, 6]) tone(k.v, { t: t + i * step, out: lp, type: 'sawtooth', freq: f, detune: d, gain: gain * 0.5, dur, attack: 0.09 });
    tone(k.v, { t: t + i * step, freq: f, gain: gain * 0.5, dur, attack: 0.09 });
  });
}

const count = (v, max = 4) => Math.max(1, Math.min(max, Math.abs(v | 0) || 1));

export const SFX = {
  // ---- flow events ----
  roundStart(k, t, o) {
    const up = Math.pow(2, -(o.round | 0) / 12); // each round sits lower
    horns(k, t, [220 * up, 146.8 * up, 155.6 * up], 0.42, 0.14, 1.7);
    knock(k, t, 70, 0.3, 0.4);
  },
  // every shell sounds alike: the order stays secret
  loaded(k, t, o) {
    const n = Math.max(1, Math.min(12, o.size | 0 || 12)), step = Math.min(0.19, 1.2 / n);
    for (let i = 0; i < n; i++) thumb(k, t + i * step + rand(0, 0.015));
    lever(k, t + n * step + 0.14);
  },
  restock(k, t) {
    for (let i = 0; i < 3; i++) metal(k, t + i * 0.09, 740 + i * 120, 0.05, 0.3, [1, 2.7, 4.1]);
    knock(k, t + 0.3, 110, 0.25, 0.15);
  },
  turnStart(k, t, o) {
    if (o.blocked) {
      knock(k, t, 100, 0.25, 0.2);
      knock(k, t + 0.16, 85, 0.2, 0.2);
    } else {
      metal(k, t, o.seat === 'con' ? 392 : 587, 0.09, 0.8, [1, 2.4, 3.9]);
    }
  },
  chamber(k, t) {
    lever(k, t);
  },
  buy(k, t) {
    coins(k, t, 2);
    scrape(k, t + 0.2, 600, 1300, 0.16, 0.14);
    knock(k, t + 0.36, 210, 0.12, 0.07);
  },
  // the case latch; the item's own sound follows
  use(k, t) {
    click(k, t, 1800, 0.35);
    metal(k, t + 0.01, 900, 0.07, 0.12);
  },
  give(k, t) {
    scrape(k, t, 500, 1600, 0.35, 0.22, 1.2);
    knock(k, t + 0.34, 180, 0.16, 0.09);
  },
  // deliberately the same whatever was seen
  reveal(k, t) {
    for (const [d, f] of [[0, 1244], [0.13, 1318]]) tone(k.v, { t: t + d, freq: f, gain: 0.07, dur: 0.9, attack: 0.18 });
    scrape(k, t, 1500, 5000, 0.6, 0.07, 3);
  },
  eject(k, t) {
    lever(k, t);
    shellDrop(k, t + 0.36);
  },
  swap(k, t) {
    scrape(k, t, 700, 1500, 0.22, 0.2, 4);
    scrape(k, t + 0.18, 1500, 700, 0.22, 0.18, 4);
    metal(k, t + 0.4, 520, 0.13, 0.2);
  },
  heal(k, t, o) {
    const n = count(o.amount, 3);
    [220, 277.2, 330, 440].slice(0, 1 + n).forEach((f, i) =>
      tone(k.v, { t: t + i * 0.14, freq: f, type: 'triangle', gain: 0.13, dur: 1.2, attack: 0.12 }));
  },
  fare(k, t, o) {
    coins(k, t, count(o.amount));
  },
  hurt(k, t, o) {
    const n = count(o.amount, 3);
    for (let i = 0; i < n; i++) ticket(k, t + i * 0.34);
    knock(k, t, 75, 0.3, 0.25);
    if (o.warded) badge(k, t + 0.03);
  },
  // shot meeting cloth and what is under it: a dull slap with a wet edge
  strike(k, t, o) {
    knock(k, t + 0.015, 92, o.dies ? 0.6 : 0.42, 0.16);
    noise(k.v, k.white, { t: t + 0.012, dur: 0.07, type: 'lowpass', freq: 1500, to: 380, gain: 0.5, attack: 0.002 });
    for (let i = 0; i < (o.dies ? 9 : 5); i++) noise(k.v, k.white, { t: t + 0.09 + i * 0.035 + rand(0, 0.03), dur: 0.028, freq: rand(700, 1500), to: rand(300, 500), q: 3, gain: rand(0.06, 0.16), attack: 0.003 });
  },
  // dead weight: the body, then the head, then an arm
  collapse(k, t) {
    knock(k, t, 64, 0.7, 0.4);
    knock(k, t + 0.09, 150, 0.4, 0.12);
    scrape(k, t + 0.05, 520, 200, 0.4, 0.16, 1);
    knock(k, t + 0.24, 210, 0.16, 0.07);
  },
  // the gun let go over the table
  drop(k, t) {
    clack(k, t, 900, 0.5);
    knock(k, t, 120, 0.45, 0.16);
    metal(k, t + 0.09, 620, 0.12, 0.2);
    knock(k, t + 0.1, 170, 0.2, 0.08);
  },
  out(k, t) {
    horns(k, t + 0.2, [110, 103.8], 0.5, 0.11, 1.8);
  },
  nerve(k, t, o) {
    const x = count(o.damage, 3);
    // iron creeping as it warms
    for (let i = 0; i < 2 + x; i++) metal(k, t + i * rand(0.09, 0.15), 1700 + i * 160, 0.06, 0.1, [1, 2.2]);
    noise(k.v, k.white, { t, dur: 0.5 + x * 0.2, type: 'highpass', freq: 4800, gain: 0.03 * x, attack: 0.2, release: 0.3 });
  },
  roundEnd(k, t, o) {
    if (o.winner === 'B') horns(k, t, [196, 185, 130.8], 0.36, 0.12, 1.8);
    else horns(k, t, [146.8, 220, 370], 0.22, 0.11, 1.8);
    metal(k, t, 660, 0.06, 1.2, [1, 2.4, 3.9]);
  },
  gameEnd(k, t, o) {
    knock(k, t, 60, 0.4, 0.7);
    if (o.winner === 'B') horns(k, t, [155.6, 146.8, 103.8, 73.4], 0.5, 0.11, 2.8);
    else horns(k, t, [73.4, 110, 185, 220, 329.6], 0.28, 0.09, 3);
  },

  // ---- the gun ----
  fire(k, t, o) {
    if (o.kind === 'live') blast(k, t);
    else puff(k, t);
  },
  load(k, t) {
    thumb(k, t);
  },
  cycle: lever,
  lift,
  breath,
  // gun raised, then the held breath
  aim(k, t) {
    lift(k, t);
    breath(k, t + 0.35);
  },

  // ---- items (ids double as event names where they match) ----
  fork,
  timetable,
  brake,
  thermos,
  coal,
  points,
  badge,
  whistle,
  silenced(k, t) {
    tone(k.v, { t, freq: 1900, to: 420, gain: 0.08, dur: 0.45, attack: 0.02 });
    knock(k, t + 0.4, 95, 0.3, 0.2);
  },

  // ---- interface ----
  hover(k, t) {
    tone(k.v, { t, freq: jitter(1100, 0.05), gain: 0.05, dur: 0.06, attack: 0.008 });
    click(k, t, 2400, 0.03);
  },
  click(k, t) {
    click(k, t, 2000, 0.4);
    metal(k, t, 1250, 0.09, 0.1);
  },
  deny(k, t) {
    knock(k, t, 130, 0.35, 0.1);
    knock(k, t + 0.13, 105, 0.35, 0.12);
  },
};

// Loudness trims, set from offline measurements so the sounds sit together.
export const TRIM = {
  roundStart: 1.38, loaded: 1.12, turnStart: 1.4, chamber: 1, buy: 1.91, use: 4.17,
  give: 1.62, reveal: 1.2, eject: 0.91, swap: 1.74, heal: 1.08, fare: 1.72,
  hurt: 1.65, out: 1.16, nerve: 1.19, roundEnd: 1.5, gameEnd: 1.16, load: 2.19,
  cycle: 1.01, lift: 1.68, breath: 1.57, aim: 1.72, fork: 0.83, timetable: 1.68,
  brake: 1.68, thermos: 2.26, coal: 0.84, points: 0.71, badge: 1.72, whistle: 1.02,
  silenced: 0.95, hover: 3.55, click: 6.1, deny: 0.83, live: 1, blank: 1.6,
};
export const SEND = {
  hover: 0.04, click: 0.08, deny: 0.08, fire: 0.16, loaded: 0.14, load: 0.14, chamber: 0.14, cycle: 0.14,
  hurt: 0.12, fork: 0.5, whistle: 0.5, breath: 0.08, aim: 0.14,
};

// a live shot and a blank are trimmed apart
export const trimKey = (name, o) => (name === 'fire' ? (o?.kind === 'live' ? 'live' : 'blank') : name);
export const levelFor = (name, o) => (TRIM[trimKey(name, o)] ?? 1) * clamp01(o?.volume, 1);
