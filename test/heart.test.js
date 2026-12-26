import test from 'node:test';
import assert from 'node:assert/strict';
import { pulse, dubAfter } from '../src/audio/heart.js';

test('fewer lives make a faster and louder heart, up to a dead one', () => {
  for (const max of [3, 4, 5, 8]) {
    const by = Array.from({ length: max }, (_, i) => pulse({ lives: max - i, max }));
    for (let i = 1; i < by.length; i++) {
      const calm = max - i >= 5; // with so many left one more or less changes nothing but the first
      assert.ok(calm ? by[i].bpm >= by[i - 1].bpm : by[i].bpm > by[i - 1].bpm, `${max - i} of ${max}`);
      assert.ok(calm ? by[i].force >= by[i - 1].force : by[i].force > by[i - 1].force, `${max - i} of ${max}`);
    }
  }
  assert.equal(pulse({ lives: 0, max: 4 }), null);
});

test('a gun pointed at you frightens, more so the likelier it is live, and never beyond a real heart', () => {
  const at = (lives, danger) => pulse({ lives, max: 4, danger });
  assert.ok(at(3, 0.4).bpm > at(3, 0).bpm && at(3, 1).bpm > at(3, 0.4).bpm);
  assert.ok(at(1, 1).bpm > 130 && at(1, 9).bpm < 160);
  assert.ok(at(1, 1).force <= 1);
  assert.ok(at(4, 0).bpm < 72, 'calm while nothing is lost');
});

test('it stays a lub-dub and a pause, however fast', () => {
  for (let bpm = 34; bpm <= 140; bpm += 2) {
    const pause = 60 / bpm - dubAfter(bpm);
    assert.ok(pause > 1.7 * dubAfter(bpm), `${bpm} a minute`);
    assert.ok(dubAfter(bpm) >= 0.14, `${bpm}: two sounds, not one`);
  }
});
