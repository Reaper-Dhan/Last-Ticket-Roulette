// Last Ticket Roulette audio: WebAudio synthesis throughout, except the shotgun, which is a recording.
import { createNoise, createImpulse, createVoice, clamp01 } from './synth.js';
import { SFX, SEND, levelFor } from './sfx.js';
import { prepareShots, decodeShots, spareShot } from './shots.js';
import { createMusic } from './music.js';
import { createAmbience } from './ambience.js';
import { createHeart, pulse, AHEAD } from './heart.js';

const LOOKAHEAD = 1.5; // seconds; survives timers throttled to 1 Hz
const TICK_MS = 100;
const MAX_VOICES = 24;
const ITEM_IDS = ['fork', 'timetable', 'brake', 'thermos', 'coal', 'points', 'badge', 'whistle'];
const MODE_NAMES = ['title', 'play', 'win', 'lose'];

// options (all optional, used by tests): { context, music:false, ambience:false }
export function createAudio(options = {}) {
  const state = { tension: 0, mode: 'title', weather: 'snow', muted: false, volume: { master: 0.8, music: 0.7, sfx: 0.85 } };
  let ctx = null;
  let offline = false;
  let nodes = null;
  let music = null;
  let ambience = null;
  let heart = null;
  let who = null; // whose heart is heard: { lives, max, danger }
  let buffers = null;
  let timer = null;
  let voices = [];
  if (!options.context) prepareShots();
  const recent = new Map(); // name -> time it was last started
  const implied = new Map(); // name -> time until which an explicit call is a duplicate

  function ramp(param, value) {
    const t = ctx.currentTime;
    if (offline && t === 0) {
      param.value = value;
      return;
    }
    param.cancelScheduledValues(t);
    param.setTargetAtTime(value, t, 0.04);
  }

  function applyVolumes() {
    if (!nodes) return;
    const { master, music: m, sfx } = state.volume;
    ramp(nodes.master.gain, master);
    ramp(nodes.muter.gain, state.muted ? 0 : 1);
    ramp(nodes.direct.gain, state.muted ? 0 : Math.min(1, master * sfx * 1.35));
    for (const g of [nodes.music.dry, nodes.music.wet]) ramp(g.gain, m);
    for (const b of [nodes.sfx, nodes.ambience]) for (const g of [b.dry, b.wet]) ramp(g.gain, sfx);
  }

  // the higher the tension, the more the world closes in around the gun
  function applyTension() {
    if (!nodes) return;
    const x = state.mode === 'play' ? state.tension : 0;
    const t = ctx.currentTime;
    for (const f of nodes.narrow) {
      const hz = 15000 * Math.pow(0.12, x);
      if (offline && t === 0) f.frequency.value = hz;
      else {
        f.frequency.cancelScheduledValues(t);
        f.frequency.setTargetAtTime(hz, t, 0.5);
      }
    }
  }

  // a live shot knocks the hearing out of everything but itself for a moment
  function duck(at) {
    for (const g of nodes.duckers) {
      g.gain.cancelScheduledValues(at);
      g.gain.setTargetAtTime(0.08, at, 0.015);
      g.gain.setTargetAtTime(1, at + 0.8, 0.9);
    }
  }

  function build() {
    const gain = (v = 1) => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };
    const master = gain();
    const muter = gain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 6;
    limiter.ratio.value = 16;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    // the compressor adds its own make-up gain; take most of it back out
    const trim = gain(1.0);
    // last safety net: transparent below 0.8, never reaches 1
    const clip = ctx.createWaveShaper();
    const curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / 1024) - 1;
      const a = Math.abs(x);
      curve[i] = Math.sign(x) * (a <= 0.8 ? a : 0.8 + 0.17 * Math.tanh((a - 0.8) / 0.17));
    }
    clip.curve = curve;

    master.connect(muter);
    muter.connect(limiter);
    limiter.connect(trim);
    trim.connect(clip);
    clip.connect(ctx.destination);
    // the limiter would flatten a gunshot's first milliseconds, so shots, already mastered, join after it
    const direct = gain();
    direct.connect(trim);

    const reverb = ctx.createConvolver();
    reverb.buffer = createImpulse(ctx);
    const reverbOut = gain(0.8);
    reverb.connect(reverbOut);
    reverbOut.connect(master);

    const bus = (dry = master, wet = reverb) => {
      const b = { dry: gain(), wet: gain() };
      b.dry.connect(dry);
      b.wet.connect(wet);
      return b;
    };
    // music and ambience pass through the narrowing filter and the shot duck
    const narrow = [];
    const duckers = [];
    const hush = [];
    const world = (to) => {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = 0.5;
      f.frequency.value = 15000;
      const g = gain();
      const h = gain(); // steps back as the player's heart gets louder
      f.connect(g);
      g.connect(h);
      h.connect(to);
      hush.push(h);
      narrow.push(f);
      duckers.push(g);
      return f;
    };
    const worldDry = world(master);
    const worldWet = world(reverb);
    nodes = {
      master, muter, direct, narrow, duckers, hush, sfx: bus(),
      music: bus(worldDry, worldWet), ambience: bus(worldDry, worldWet),
    };
    applyVolumes();
    applyTension();
    buffers = { white: createNoise(ctx, 'white', 3), brown: createNoise(ctx, 'brown', 6), shots: [], pump: null };
    decodeShots(ctx, buffers).catch((err) => console.warn('shots', err));
    heart = createHeart(ctx, nodes.sfx, buffers);
    beat();
    if (options.ambience !== false) {
      ambience = createAmbience(ctx, nodes.ambience, buffers, state);
      ambience.setMode(state.mode, ctx.currentTime);
      ambience.setWeather(state.weather, ctx.currentTime);
    }
    if (options.music !== false) {
      music = createMusic(ctx, nodes.music, buffers, state);
      music.setMode(state.mode, ctx.currentTime);
    }
  }

  function beat() {
    if (!heart) return;
    const now = state.mode === 'play' ? who : null;
    heart.set(now, ctx.currentTime);
    const level = 1 - 0.55 * ((now && pulse(now)?.force) ?? 0);
    for (const h of nodes.hush) {
      if (offline && ctx.currentTime === 0) h.gain.value = level;
      else h.gain.setTargetAtTime(level, ctx.currentTime, 0.4);
    }
  }

  function pump(until = ctx.currentTime + LOOKAHEAD) {
    if (!nodes) return;
    heart.pump(ctx.currentTime, offline ? until : ctx.currentTime + AHEAD);
    music?.pump(ctx.currentTime, until);
    ambience?.pump(ctx.currentTime, until);
  }

  const hidden = () => !offline && typeof document !== 'undefined' && document.hidden;

  function onVisibility() {
    if (!ctx) return;
    const p = document.hidden ? ctx.suspend() : ctx.resume();
    p?.catch(() => {});
  }

  function unlock() {
    try {
      if (!ctx) {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
        const c = options.context || (AC ? new AC({ latencyHint: 'interactive' }) : null);
        if (!c) return;
        ctx = c;
        offline = typeof c.startRendering === 'function';
        build();
        if (!offline) {
          timer = setInterval(() => {
            try {
              if (ctx.state === 'running') pump();
            } catch (err) {
              console.warn('audio scheduler', err);
              clearInterval(timer);
            }
          }, TICK_MS);
          if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
        }
      }
      if (!offline) {
        if (!hidden() && ctx.state !== 'running') ctx.resume()?.catch(() => {});
        pump();
      }
    } catch (err) {
      console.warn('audio unavailable', err);
    }
  }

  function start(name, opts, delay) {
    const t = ctx.currentTime + 0.012 + delay;
    voices = voices.filter((v) => v.end > ctx.currentTime);
    if (voices.length >= MAX_VOICES) {
      if (name === 'hover') return;
      voices.shift().kill(ctx.currentTime);
    }
    const live = name === 'fire' && opts.kind === 'live';
    if (live && !buffers.shots.length) buffers.shots = [spareShot(ctx)];
    const v = createVoice(ctx, live ? { dry: nodes.direct, wet: nodes.sfx.wet } : nodes.sfx, { level: levelFor(name, opts), send: SEND[name] ?? 0.3 });
    voices.push(v);
    SFX[name]({ v, white: buffers.white, brown: buffers.brown, shots: buffers.shots, pump: buffers.pump }, t, opts);
    if (live) duck(t);
  }

  // Play a sound that another event carries with it (the item inside a 'use').
  function imply(name, opts, delay) {
    const now = ctx.currentTime;
    // the caller already asked for it by name
    if (now - (recent.get(name) ?? -9) < 0.3) return;
    implied.set(name, now + 1.8);
    start(name, opts, delay);
  }

  // opts: kind ('live'|'blank' for fire), id, amount, size, winner, volume, delay (seconds)
  function play(name, opts) {
    try {
      if (!nodes || hidden() || state.muted || !Object.hasOwn(SFX, name)) return;
      const o = opts || {};
      const now = ctx.currentTime;
      if (now < (implied.get(name) ?? -1)) {
        implied.delete(name);
        return;
      }
      const gap = name === 'hover' ? 0.07 : 0.035;
      if (now - (recent.get(name) ?? -9) < gap) return;
      recent.set(name, now);
      const delay = Math.max(0, Math.min(5, +o.delay || 0));
      start(name, o, delay);
      if (name === 'use' && ITEM_IDS.includes(o.id)) imply(o.id, {}, delay + 0.12);
    } catch (err) {
      console.warn('audio play', name, err);
    }
  }

  return {
    unlock,
    play,
    setTension(v) {
      state.tension = clamp01(v, state.tension);
      try {
        applyTension();
      } catch (err) {
        console.warn('audio tension', err);
      }
    },
    setMode(mode) {
      if (!MODE_NAMES.includes(mode)) return;
      state.mode = mode;
      try {
        if (nodes) {
          ambience?.setMode(mode, ctx.currentTime);
          music?.setMode(mode, ctx.currentTime);
          applyTension();
          beat();
          if (!offline) pump();
        }
      } catch (err) {
        console.warn('audio mode', err);
      }
    },
    /** The player's own heart: { lives, max, danger }, or null for none. */
    setHeart(now) {
      who = now;
      try {
        beat();
      } catch (err) {
        console.warn('audio heart', err);
      }
    },
    /** What is heard outside: 'snow', 'sand', 'rain', 'marsh' or 'bubbles'. */
    setWeather(name) {
      state.weather = name;
      if (nodes) ambience?.setWeather(name, ctx.currentTime);
    },
    setVolume(v = {}) {
      for (const key of ['master', 'music', 'sfx']) {
        if (v[key] !== undefined) state.volume[key] = clamp01(v[key], state.volume[key]);
      }
      applyVolumes();
    },
    mute(on) {
      state.muted = !!on;
      applyVolumes();
    },
    // offline rendering only: schedule music and ambience up to `seconds`
    _schedule(seconds) {
      pump(seconds);
    },
  };
}
