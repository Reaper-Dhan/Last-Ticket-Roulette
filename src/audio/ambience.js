// The last dining car: wheels over rail joints, groaning timber and iron, wind and snow
// on the panes, a buzzing lamp and, now and then, a horn a long way off. Each theme has its own weather.
import { tone, noise, createVoice, filtered, rand } from './synth.js';
import { PERIOD, onRail } from './rail.js';

// how loud the wind and the wheels are, and what is heard over them: [bed of rain, press of water]
const WEATHER = {
  snow: { wind: 1, wheels: 1, rain: 0, water: 0 },
  sand: { wind: 1.7, wheels: 0.9, rain: 0, water: 0 },
  rain: { wind: 0.5, wheels: 0.9, rain: 1, water: 0 },
  marsh: { wind: 0.35, wheels: 0.75, rain: 0, water: 0.15 },
  bubbles: { wind: 0.06, wheels: 0.6, rain: 0, water: 1 },
};

export function createAmbience(ctx, bus, buffers, state) {
  const start = ctx.currentTime;
  const gain = (v, to) => {
    const g = ctx.createGain();
    g.gain.value = v;
    g.connect(to);
    return g;
  };
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, start);
  out.gain.linearRampToValueAtTime(1, start + 2.5);
  out.connect(bus.dry);
  const wheelsLevel = gain(1, out), windLevel = gain(1, out); // set by the theme
  const rainOut = gain(0, out), waterOut = gain(0, out);
  const rumbleOut = gain(1, wheelsLevel); // follows the train's speed
  const windOut = gain(1, windLevel);
  const lampOut = gain(1, out);

  function bed(to, buffer, type, freq, q, level, lfoRate, lfoDepth, sweep = 0) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = gain(level, to);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = lfoRate;
    const depth = ctx.createGain();
    depth.gain.value = level * lfoDepth;
    lfo.connect(depth);
    depth.connect(g.gain);
    if (sweep) {
      const s = ctx.createGain();
      s.gain.value = sweep;
      lfo.connect(s);
      s.connect(f.frequency);
    }
    src.connect(f);
    f.connect(g);
    src.start(start, Math.random() * buffer.duration * 0.9);
    lfo.start(start);
  }
  bed(rumbleOut, buffers.brown, 'lowpass', 190, 0.4, 0.085, 0.31, 0.18);
  bed(rumbleOut, buffers.brown, 'bandpass', 420, 0.8, 0.022, 0.17, 0.4);
  bed(windOut, buffers.white, 'bandpass', 620, 2.2, 0.014, 0.083, 0.7, 260);
  bed(windOut, buffers.white, 'bandpass', 1500, 5, 0.004, 0.131, 0.8, 420);
  bed(windOut, buffers.white, 'highpass', 6500, 0.5, 0.003, 0.057, 0.5);
  bed(rainOut, buffers.white, 'bandpass', 3400, 0.35, 0.017, 0.071, 0.25);
  bed(rainOut, buffers.brown, 'bandpass', 700, 0.6, 0.03, 0.043, 0.3);
  bed(waterOut, buffers.brown, 'lowpass', 150, 0.9, 0.17, 0.061, 0.35, 40);
  bed(waterOut, buffers.white, 'bandpass', 380, 3, 0.006, 0.097, 0.6, 130);

  // lamp: mains hum with a thin rattle in the glass
  for (const [freq, type, level] of [[100, 'sawtooth', 0.0045], [2400.5, 'sine', 0.0007]]) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq < 200 ? 320 : freq;
    f.Q.value = 2;
    osc.connect(f);
    f.connect(gain(level * 2, lampOut));
    osc.start(start);
  }

  let joint = onRail(start);
  let snow = start + 0.2; // the next grain, drop, chirp or bubble
  let weather = 'snow';
  let groan = start + rand(3, 8);
  let flicker = start + rand(5, 12);
  let horn = start + rand(9, 18);
  let halt = null; // { from, dur } while the train is stopping
  let mode = 'title';

  const voice = (opts, to = out) => createVoice(ctx, { dry: to, wet: bus.wet }, opts);
  const speed = (t) => (halt ? Math.max(0, 1 - Math.max(0, t - halt.from) / halt.dur) : 1);

  // one axle crossing a joint: a knock in the floor and a short ring of iron
  function clack(t, level, pan) {
    const v = voice({ send: 0.12, pan, level });
    if (mode === 'play') { // no weight in it at the table: a deep da-dum would pass for somebody's heart
      noise(v, buffers.white, { t, dur: 0.035, freq: rand(1500, 2300), q: 3, gain: 0.05, attack: 0.002 });
      noise(v, buffers.white, { t, dur: 0.06, freq: rand(620, 820), q: 1.6, gain: 0.05, attack: 0.003 });
      return;
    }
    noise(v, buffers.brown, { t, dur: 0.11, type: 'lowpass', freq: rand(380, 520), gain: 0.34, attack: 0.004 });
    tone(v, { t, freq: rand(78, 92), to: 52, gain: 0.11, dur: 0.12, attack: 0.005 });
    noise(v, buffers.white, { t, dur: 0.045, freq: rand(1500, 2100), q: 4, gain: 0.05, attack: 0.002 });
  }

  function wheels(until) {
    while (joint < until) {
      const s = speed(joint);
      if (s < 0.14) break;
      const stretch = 1 / s;
      const k = Math.sqrt(s);
      // two bogies: da-dum ... da-dum, never quite the same twice
      for (const [at, level, pan] of [[0, 1, -0.3], [0.14, 0.75, -0.2], [0.63, 0.6, 0.25], [0.77, 0.45, 0.35]]) {
        clack(joint + (at + rand(-0.012, 0.012)) * Math.min(stretch, 2.5), level * k * rand(0.8, 1.15), pan);
      }
      joint += halt ? PERIOD * stretch : PERIOD;
    }
  }

  // brakes easing off: a falling squeal and a long sigh of air
  function brakes(t) {
    const v = voice({ send: 0.45 });
    for (const [f, g] of [[2350, 0.022], [2371, 0.018], [3720, 0.008]]) {
      tone(v, { t, freq: f, to: f * 0.82, gain: g, dur: 3.2, attack: 0.6, release: 2.2, vibrato: { rate: rand(7, 11), depth: 14 } });
    }
    noise(v, buffers.white, { t: t + 2.2, dur: 2.6, freq: 3200, to: 900, q: 0.8, gain: 0.07, attack: 0.15, release: 2 });
    // thaw: water off the window frames
    for (let i = 0; i < 26; i++) {
      const d = voice({ send: 0.6, pan: rand(-0.8, 0.8) });
      const f = rand(700, 1700);
      tone(d, { t: t + 3 + i * 0.42 + rand(0, 0.3), freq: f, to: f * 1.7, glide: 0.06, gain: rand(0.012, 0.028), dur: 0.14, attack: 0.006 });
    }
  }

  // the dynamo giving up
  function powerDown(t) {
    const v = voice({ send: 0.35 });
    const lp = filtered(v, t, { freq: 1400, to: 120, dur: 5 });
    tone(v, { t, out: lp, type: 'sawtooth', freq: 200, to: 24, gain: 0.09, dur: 5.5, attack: 0.05 });
    tone(v, { t, out: lp, type: 'sawtooth', freq: 203, to: 23, gain: 0.07, dur: 5.5, attack: 0.05 });
    for (const d of [0.1, 0.55, 0.72, 1.9]) {
      noise(v, buffers.white, { t: t + d, dur: 0.06, freq: rand(900, 3200), q: 2, gain: 0.09, attack: 0.002 });
    }
    tone(v, { t: t + 2.1, freq: 62, to: 38, gain: 0.2, dur: 0.5, attack: 0.006 });
    const g = lampOut.gain;
    g.setValueAtTime(1, t);
    for (const [d, x] of [[0.1, 0.1], [0.3, 0.9], [0.55, 0], [0.7, 0.7], [1.9, 0.5], [2.1, 0]]) g.linearRampToValueAtTime(x, t + d);
  }

  function setMode(name, now) {
    if (name === mode) return;
    mode = name;
    const stopping = name === 'win' || name === 'lose';
    for (const p of [rumbleOut.gain, windOut.gain, lampOut.gain]) {
      p.cancelScheduledValues(now);
      p.setTargetAtTime(1, now, 0.6);
    }
    if (stopping) {
      halt = { from: now + 0.2, dur: name === 'win' ? 7 : 9 };
      rumbleOut.gain.setTargetAtTime(name === 'win' ? 0.08 : 0, now + 1, halt.dur / 3.5);
      windOut.gain.setTargetAtTime(name === 'win' ? 0.3 : 0.12, now + 2, 3);
      if (name === 'win') brakes(now + 0.1);
      else {
        lampOut.gain.cancelScheduledValues(now);
        powerDown(now + 0.1);
      }
    } else if (halt) {
      halt = null;
      joint = onRail(now + 0.3);
    }
  }

  // each plays one sound at `t` and returns the wait until the next
  const SOUNDS = {
    sand(t) {
      const v = voice({ send: 0.05, pan: rand(-0.9, 0.9) }, windOut);
      noise(v, buffers.white, { t, dur: rand(0.03, 0.16), type: 'bandpass', freq: rand(2600, 5200), q: 0.8, gain: rand(0.004, 0.014), attack: 0.02 });
      return Math.random() < 0.12 ? rand(0.5, 1.6) : rand(0.03, 0.14);
    },
    rain(t) {
      const v = voice({ send: 0.12, pan: rand(-0.95, 0.95) });
      noise(v, buffers.white, { t, dur: rand(0.01, 0.028), type: 'bandpass', freq: rand(1500, 4800), q: 2.5, gain: rand(0.008, 0.034), attack: 0.001 });
      return rand(0.03, 0.12);
    },
    // frogs near the line and something smaller in the reeds
    marsh(t) {
      const v = voice({ send: 0.5, pan: rand(-0.9, 0.9) });
      if (Math.random() < 0.35) {
        const f = rand(150, 240);
        for (let i = 0; i < 2 + Math.floor(rand(0, 3)); i++) tone(v, { t: t + i * 0.19, type: 'triangle', freq: f, to: f * 1.5, glide: 0.08, gain: rand(0.012, 0.024), dur: 0.12, attack: 0.012 });
        return rand(0.9, 2.6);
      }
      const f = rand(3100, 4200);
      for (let i = 0; i < 4 + Math.floor(rand(0, 5)); i++) tone(v, { t: t + i * 0.062, freq: f, gain: 0.0045, dur: 0.035, attack: 0.006 });
      return rand(0.35, 1.3);
    },
    bubbles(t) {
      const v = voice({ send: 0.45, pan: rand(-0.8, 0.8) });
      const n = 1 + Math.floor(rand(0, 5));
      for (let i = 0; i < n; i++) {
        const f = rand(240, 620);
        tone(v, { t: t + i * rand(0.05, 0.1), freq: f, to: f * rand(1.7, 2.5), glide: 0.07, gain: rand(0.008, 0.02), dur: 0.08, attack: 0.006 });
      }
      return rand(0.4, 2.2);
    },
  };

  function setWeather(name, now) {
    weather = Object.hasOwn(WEATHER, name) ? name : 'snow';
    const w = WEATHER[weather];
    for (const [node, level] of [[windLevel, w.wind], [wheelsLevel, w.wheels], [rainOut, w.rain], [waterOut, w.water]]) node.gain.setTargetAtTime(level, now, 0.7);
  }

  return {
    setMode,
    setWeather,
    pump(now, until) {
      if (joint < now) joint = onRail(now);
      snow = Math.max(snow, now);
      groan = Math.max(groan, now);
      flicker = Math.max(flicker, now);
      horn = Math.max(horn, now);
      wheels(until);
      while (weather !== 'snow' && snow < until) snow += Math.max(0.01, SOUNDS[weather](snow));
      // grains of snow ticking on the glass, thicker in gusts
      while (snow < until) {
        const v = voice({ send: 0.1, pan: rand(-0.9, 0.9) }, windOut);
        noise(v, buffers.white, { t: snow, dur: rand(0.008, 0.02), type: 'highpass', freq: rand(4200, 8000), gain: rand(0.006, 0.03), attack: 0.002 });
        snow += Math.random() < 0.15 ? rand(0.4, 1.1) : rand(0.04, 0.16);
      }
      while (groan < until) {
        const v = voice({ send: 0.55, pan: rand(-0.7, 0.7) });
        const f = filtered(v, groan, { type: 'bandpass', freq: rand(260, 640), q: 8 });
        const base = rand(31, 58);
        tone(v, { t: groan, out: f, type: 'sawtooth', freq: base, to: base * rand(0.75, 1.3), gain: rand(0.07, 0.13),
          dur: rand(0.7, 1.7), attack: 0.3, release: 0.45, vibrato: { rate: rand(5, 10), depth: 110 } });
        groan += rand(7, 17);
      }
      while (flicker < until) {
        if (!halt) {
          const v = voice({ send: 0.15, pan: 0.1 }, lampOut);
          for (let i = 0; i < 3; i++) {
            noise(v, buffers.white, { t: flicker + i * rand(0.04, 0.09), dur: 0.02, freq: rand(1800, 3600), q: 3, gain: rand(0.015, 0.035), attack: 0.002 });
          }
        }
        flicker += rand(6, 19);
      }
      while (horn < until) {
        if (!halt && state.tension < 0.6) {
          const v = voice({ send: 0.9, pan: rand(-0.6, 0.6) });
          const lp = filtered(v, horn, { freq: 520 });
          for (const f of [155.6, 156.9, 185]) {
            tone(v, { t: horn, out: lp, type: 'sawtooth', freq: f * 0.985, to: f, glide: 0.5, gain: 0.022, dur: 3.4, attack: 0.7, release: 1.8 });
          }
        }
        horn += rand(34, 70);
      }
    },
  };
}
