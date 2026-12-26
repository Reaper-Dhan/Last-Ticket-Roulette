import test from 'node:test';
import assert from 'node:assert/strict';
import { createScaler } from '../src/scene/scaler.js';

/** Runs a device whose GPU needs `fixed` ms a frame plus `pixels` ms at full size, on a 60 Hz screen. */
function run(scaler, { fixed, pixels, frames = 3000, timed = true, cpu = 0 }) {
  let changes = 0;
  let shown = 0;
  let ema = 0;
  for (let i = 0; i < frames; i++) {
    const gpu = fixed + pixels * scaler.scale ** 2;
    ema = ema ? ema * 0.9 + gpu * 0.1 : gpu;
    const dt = Math.max(1, Math.ceil(Math.max(gpu, cpu) / 16.7 - 0.01)) * 16.7;
    if (scaler.step(dt / 1000, timed ? ema : 0)) changes++;
    shown += scaler.scale;
  }
  return { scale: scaler.scale, changes, mean: shown / frames };
}

test('a GPU short of pixels gets a smaller picture, until it keeps up', () => {
  const { scale } = run(createScaler({ timed: true }), { fixed: 5, pixels: 20 });
  assert.ok(scale < 0.8 && scale >= 0.6, String(scale));
  assert.equal(run(createScaler({ timed: true }), { fixed: 4, pixels: 90 }).scale, 0.6);
  assert.ok(run(createScaler({ timed: false }), { fixed: 5, pixels: 20, timed: false }).scale < 0.85);
});

test('a GPU busy with shapes keeps the sharp picture, as it gains nothing by a soft one', () => {
  const { mean, changes } = run(createScaler({ timed: true }), { fixed: 22, pixels: 1.5 });
  assert.ok(mean > 0.98, String(mean));
  assert.ok(changes < 6, 'and it does not keep trying');
});

test('nor if the GPU gains, but the frames come no faster', () => {
  const { mean } = run(createScaler({ timed: true }), { fixed: 9, pixels: 13, cpu: 45 });
  assert.ok(mean > 0.95, String(mean));
});

test('neither does a busy processor; and a quick device is left alone', () => {
  assert.equal(run(createScaler({ timed: true }), { fixed: 3, pixels: 5, cpu: 30 }).scale, 1);
  assert.equal(run(createScaler({ timed: true }), { fixed: 3, pixels: 5 }).changes, 0);
});

test('a new table is judged afresh, and the picture is sharp again once there is time for it', () => {
  const s = createScaler({ timed: true });
  run(s, { fixed: 22, pixels: 1.5, frames: 300 });
  s.forget();
  run(s, { fixed: 4, pixels: 40, frames: 600 });
  assert.ok(s.scale < 0.75);
  run(s, { fixed: 3, pixels: 5, frames: 2000 });
  assert.equal(s.scale, 1);
});
