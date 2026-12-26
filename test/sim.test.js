import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, ITEMS, MODES } from '../src/engine.js';
import { lcg, playRound, aiPolicy, randomPolicy, sensiblePolicy, teamOf } from './helpers.js';

function invariants(g, events) {
  const s = g.state;
  for (const seat of s.seats) {
    assert.ok(s.lives[seat] >= 0 && s.lives[seat] <= s.maxLives[seat]);
    assert.ok(s.fare[seat] >= 0 && s.fare[seat] <= 9);
    assert.ok(s.bag[seat].length <= 4 && s.bag[seat].every((id) => ITEMS[id]));
  }
  assert.equal(s.damage, 1 + s.nerve[s.turn]);
  assert.ok(s.damage >= 1 && s.damage <= 3 && s.loadSize >= 6 && s.loadSize <= 12);
  assert.ok(s.blankLeft >= 0 && s.liveLeft >= 0);
  assert.equal(s.blankLeft + s.liveLeft, s.loadSize - s.shellIndex);
  const end = events.findIndex((e) => e.type === 'roundEnd');
  if (s.phase === 'play') {
    assert.equal(end, -1);
    assert.ok(s.shellIndex < s.loadSize && s.lives[s.turn] > 0 && s.winner === null);
  } else {
    assert.ok(end >= 0 && events.slice(end + 1).every((e) => e.type === 'gameEnd'));
    assert.ok(!events.some((e) => e.type === 'chamber' || e.type === 'turnStart'));
  }
}

function campaign(mode, seed, policyFor) {
  const g = createGame({ mode, seed });
  g.start();
  for (let rounds = 1; ; rounds++) {
    playRound(g, policyFor, invariants);
    if (g.state.phase !== 'roundOver') break;
    assert.ok(rounds < 3);
    g.nextRound();
  }
  assert.ok((mode === 'duel' ? ['over'] : ['won', 'lost']).includes(g.state.phase));
}

for (const mode of ['solo', 'duel', 'coop']) {
  test(`${mode}: 1500 games (AI and random seats) terminate with invariants intact`, () => {
    for (let i = 0; i < 1500; i++) {
      const bySeat = Object.fromEntries(
        MODES[mode].seats.map((seat, k) => [
          seat,
          (i + k) % 3 === 0 ? randomPolicy(lcg(i + k + 1)) : aiPolicy(lcg(i + k + 2), (i % 5) / 4),
        ]),
      );
      campaign(mode, i, (seat) => bySeat[seat]);
    }
  });
}

function winRate(mode, round, N) {
  let wins = 0;
  for (let i = 0; i < N; i++) {
    const g = createGame({ mode, seed: 500000 + i, round });
    g.start();
    const ai = aiPolicy(lcg(i + 500));
    if (playRound(g, (seat) => (seat === 'con' ? ai : sensiblePolicy)) === 'A') wins++;
  }
  return (100 * wins) / N;
}

for (const [mode, targets] of [['solo', [60, 53, 45]], ['coop', [70, 60, 50]]]) {
  test(`balance: ${mode} sensible players win about ${targets.join('/')}%`, (t) => {
    targets.forEach((target, round) => {
      const rate = winRate(mode, round, 6000);
      t.diagnostic(`${mode} round ${round + 1}: ${rate.toFixed(1)}%`);
      assert.ok(Math.abs(rate - target) <= 4, `round ${round + 1}: ${rate}`);
    });
  });
}

test('balance: duel between equal players is close to even', (t) => {
  for (const [label, policy] of [['sensible', () => sensiblePolicy], ['AI', (i) => aiPolicy(lcg(i + 5))]]) {
    let p1 = 0;
    let opener = 0;
    let rounds = 0;
    const N = 4000;
    for (let i = 0; i < N; i++) {
      const g = createGame({ mode: 'duel', seed: i });
      g.start();
      const play = policy(i);
      for (;;) {
        const first = g.state.turn;
        if (playRound(g, () => play) === teamOf('duel', first)) opener++;
        rounds++;
        if (g.state.phase === 'over') break;
        g.nextRound();
      }
      if (g.state.winner === 'A') p1++;
    }
    const match = (100 * p1) / N;
    const edge = (100 * opener) / rounds;
    t.diagnostic(`${label}: p1 wins ${match.toFixed(1)}% of matches; the opener wins ${edge.toFixed(1)}% of rounds`);
    assert.ok(Math.abs(match - 50) <= 3);
    assert.ok(edge >= 43 && edge <= 57);
  }
});
