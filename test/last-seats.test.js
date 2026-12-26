import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, LAST_SEATS } from '../src/engine.js';
import { lcg, playRound, aiPolicy } from './helpers.js';

for (const n of [2, 3, 5, 6, 7, 8]) {
  test(`balance: ${n} equal AIs win equally often, in reasonable time`, (t) => {
    const N = 2500;
    const seats = LAST_SEATS.slice(0, n);
    const wins = Object.fromEntries(seats.map((s) => [s, 0]));
    const actions = [];
    for (let i = 0; i < N; i++) {
      const g = createGame({ mode: 'last', seed: 700000 + i, seats });
      g.start();
      const ai = aiPolicy(lcg(i + 3));
      let count = 0;
      playRound(g, () => ai, () => count++);
      wins[g.state.winnerSeat]++;
      actions.push(count);
    }
    actions.sort((a, b) => a - b);
    const median = actions[N / 2];
    t.diagnostic(`${n} seats: ${seats.map((s) => ((100 * wins[s]) / N).toFixed(1)).join('/')}%; median ${median} actions`);
    for (const s of seats) assert.ok(Math.abs((100 * wins[s]) / N - 100 / n) <= 3.5, s);
    assert.ok(median >= 15 && median <= 110);
  });
}
