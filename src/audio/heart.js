// The player's own heart. Slow and hardly there with every life left, loud and fast on the last one, and faster
// still while the gun points at them. It is not part of the score: a shot that deafens the carriage leaves it beating.
import { tone, noise, createVoice, rand, clamp01 } from './synth.js';

const FEAR = [0, 1, 0.64, 0.36, 0.2, 0.12]; // by lives left; more than five is as calm as it gets
const LAST_BEATS = 4; // after the last life
export const AHEAD = 0.25; // seconds planned in advance: short, so that it can jump

/** How a heart beats with `lives` of `max` left. `danger`, 0 to 1: how likely the gun is about to hit them. Null once they are dead. */
export function pulse({ lives, max, danger = 0 }) {
  if (!(lives > 0)) return null;
  const fear = FEAR[Math.min(lives, FEAR.length - 1)] * (lives >= max ? 0.55 : 1); // nothing lost yet
  const scared = clamp01(danger);
  return { bpm: 56 + 66 * fear + 34 * scared, force: Math.min(1, 0.17 + 0.46 * fear + 0.32 * scared) };
}

export function createHeart(ctx, bus, buffers) {
  let aim = null; // where it is going: { bpm, force }
  let bpm = 0, force = 0;
  let last = 0, next = 0;
  let fading = 0; // beats left to a dead heart

  function thud(t, level, low, dur) {
    const v = createVoice(ctx, bus, { level, send: 0.04 });
    tone(v, { t, freq: low, to: low * 0.56, gain: 0.5, dur, attack: 0.012 });
    // small speakers play nothing that low: this part is what they are for
    tone(v, { t, freq: low * 1.95, to: low * 1.1, gain: 0.3, dur: dur * 0.7, attack: 0.008 });
    noise(v, buffers.brown, { t, dur: 0.07, type: 'lowpass', freq: 260, gain: 0.3, attack: 0.008 });
  }

  function beat(t) {
    thud(t, force, 68, 0.23);
    thud(t + Math.max(0.16, 0.31 - (bpm - 56) * 0.0015), force * 0.66, 84, 0.16);
  }

  return {
    /** What `pulse` takes, or null for silence at once. */
    set(who, now) {
      const to = who && pulse(who);
      if (!to) {
        fading = who && aim ? LAST_BEATS : who ? fading : 0;
        aim = null;
        return;
      }
      if (!aim) {
        ({ bpm, force } = to);
        next = now + 0.3;
      } else if (to.bpm > bpm + 6) { // fright is quick...
        bpm += (to.bpm - bpm) * 0.6;
        force += (to.force - force) * 0.6;
        next = Math.min(next, Math.max(now + 0.05, last + 60 / bpm));
      }
      aim = to;
      fading = 0;
    },
    pump(now, until) {
      if (!aim && !fading) return;
      if (next < now) next = now + 0.02;
      while (next < until && (aim || fading)) {
        beat(next);
        if (aim) {
          const k = aim.bpm > bpm ? 0.5 : 0.13; // ...and calm is slow
          bpm += (aim.bpm - bpm) * k;
          force += (aim.force - force) * k;
        } else {
          fading -= 1;
          bpm = Math.max(34, bpm * 0.68);
          force *= 0.72;
        }
        last = next;
        next += (60 / bpm) * rand(0.98, 1.02);
      }
    },
  };
}
