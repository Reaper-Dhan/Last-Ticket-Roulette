// How finely the scene is drawn. Slower devices get fewer pixels, but only as long as that really makes them faster:
// at a full table it is often the number of things on it that takes the time, and a blurred picture gains nothing.
const WINDOW = 24; // frames looked at together
const TRUST_MS = 60000; // how long "it did not help" is believed

/** `timed`: the browser can time the GPU, so `gpuMs` means something. `min`: never coarser than this. */
export function createScaler({ timed, min = 0.6 }) {
  let scale = 1;
  let ceiling = 1;
  let sum = 0;
  let count = -40; // skip the first frames: shaders are still compiling
  let smooth = 0;
  let trial = null; // the scale before the last step down, and what the GPU took then
  let top = null; // where this way down began: its scale, and the time from frame to frame
  let floor = min;
  let clock = 0;
  let floorUntil = 0;

  return {
    get scale() { return scale; },
    /** The table changed: what was learnt about it no longer holds. */
    forget() { floor = min; trial = top = null; count = Math.min(count, -20); sum = 0; },
    fix(value) { scale = value; count = -1e9; },
    /** One frame took `dt` seconds. True if the scale has changed. */
    step(dt, gpuMs) {
      if (dt > 0.5) return false; // a stall or tab switch, not a slow GPU
      clock += dt * 1000;
      if (++count <= 0) return false;
      sum += dt;
      if (count < WINDOW) return false;
      const avg = sum / count;
      sum = 0;
      count = -4;
      const before = scale;
      if (floor > min && clock > floorUntil) floor = min;
      const back = (to) => {
        scale = floor = to;
        floorUntil = clock + TRUST_MS;
        trial = top = null;
        return scale !== before;
      };
      if (trial) {
        // the GPU has to gain by it...
        const spared = 1 - (scale / trial.scale) ** 2;
        if (gpuMs > trial.gpuMs * (1 - spared * 0.35)) return back(trial.scale);
        trial = null;
      }
      // ...and once there is no further to go, the player too: something else may be what holds the frames up
      if (top && (scale <= floor || gpuMs < 14)) {
        if (avg > top.avg * 0.88) return back(top.scale);
        top = null;
      }
      const slow = avg > 1 / 48 && !(timed && gpuMs < 14); // a busy processor gains nothing from a blurrier picture
      const roomy = gpuMs && gpuMs < 11;
      if (slow && scale > floor) {
        // pixel cost goes with the square of the scale
        smooth = 0;
        ceiling = scale * 0.97;
        scale = Math.max(floor, scale * Math.max(0.75, Math.min(0.92, Math.sqrt(1 / 55 / avg))));
        if (timed && gpuMs) {
          trial = { scale: before, gpuMs };
          top ??= { scale: before, avg };
        }
      } else if (!slow && (avg < 1 / 57 || roomy) && scale < (roomy ? (ceiling = 1) : ceiling)) {
        // a hitch should not leave the picture soft for good
        if (++smooth >= 6) {
          smooth = 0;
          scale = Math.min(ceiling, scale * 1.1);
        }
      } else smooth = 0;
      return scale !== before;
    },
  };
}
