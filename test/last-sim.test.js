import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, ITEMS } from '../src/engine.js';
import { liveChance } from '../src/ai.js';
import { lcg, playRound, aiPolicy, sensiblePolicy, randomPolicy, shoot } from './helpers.js';

const SEATS = ['p1', 'p2', 'p3', 'p4'];
const living = (s) => SEATS.filter((x) => s.lives[x] > 0);

function invariants(g, events, seat) {
  const s = g.state;
  for (const x of SEATS) {
    assert.ok(s.lives[x] >= 0 && s.lives[x] <= 4 && s.fare[x] >= 0 && s.fare[x] <= 9);
    assert.ok(s.bag[x].length <= 4 && s.bag[x].every((id) => ITEMS[id]));
  }
  assert.equal(s.blankLeft + s.liveLeft, s.loadSize - s.shellIndex);
  if (s.phase === 'play') {
    assert.ok(s.lives[s.turn] > 0 && living(s).length > 1 && s.winnerSeat === null);
    if (events.some((e) => e.type === 'turnStart')) assert.notEqual(s.turn, seat);
  } else {
    assert.deepEqual(living(s), [s.winnerSeat]);
    assert.ok(!events.some((e) => e.type === 'chamber' || e.type === 'turnStart'));
  }
}

test('3000 four-seat games end with exactly one living seat', () => {
  for (let i = 0; i < 3000; i++) {
    const g = createGame({ mode: 'last', seed: i });
    g.start();
    const policy = i % 3 ? aiPolicy(lcg(i + 1)) : randomPolicy(lcg(i + 2));
    playRound(g, () => policy, invariants);
    assert.equal(g.state.phase, 'over');
    assert.deepEqual(living(g.state), [g.state.winnerSeat]);
  }
});

test('balance: four equal AIs each win 25% within 3 points', (t) => {
  const N = 6000;
  const wins = { p1: 0, p2: 0, p3: 0, p4: 0 };
  const actions = [];
  for (let i = 0; i < N; i++) {
    const g = createGame({ mode: 'last', seed: 200000 + i });
    g.start();
    const ai = aiPolicy(lcg(i + 3));
    let n = 0;
    playRound(g, () => ai, () => n++);
    wins[g.state.winnerSeat]++;
    actions.push(n);
  }
  actions.sort((a, b) => a - b);
  t.diagnostic(`seats ${SEATS.map((s) => ((100 * wins[s]) / N).toFixed(1)).join('/')}%; median ${actions[N / 2]} actions`);
  for (const s of SEATS) assert.ok(Math.abs((100 * wins[s]) / N - 25) <= 3, s);
  assert.ok(actions[N / 2] >= 40 && actions[N / 2] <= 84);
});

test('balance: a sensible human against three AIs wins 27-35% and is not ganged up on', (t) => {
  const N = 6000;
  let wins = 0;
  let aimed = 0;
  let fair = 0;
  for (let i = 0; i < N; i++) {
    const g = createGame({ mode: 'last', seed: 300000 + i });
    g.start();
    const human = SEATS[i % 4];
    const ai = aiPolicy(lcg(i + 7));
    playRound(g, (s) => (s === human ? sensiblePolicy : ai), (game, events) => {
      for (const e of events) {
        if (e.type !== 'fire' || e.by === human || e.by === e.target) continue;
        const rivals = SEATS.filter((s) => s !== e.by && (game.state.lives[s] > 0 || s === e.target));
        if (rivals.length < 2 || !rivals.includes(human)) continue;
        fair += 1 / rivals.length;
        if (e.target === human) aimed++;
      }
    });
    if (g.state.winnerSeat === human) wins++;
  }
  t.diagnostic(`human wins ${((100 * wins) / N).toFixed(1)}%; aimed at ${(aimed / fair).toFixed(2)}x an even share`);
  assert.ok((100 * wins) / N >= 27 && (100 * wins) / N <= 35);
  assert.ok(Math.abs(aimed / fair - 1) <= 0.1);
});

test('the advice on the rules page pays: shoot yourself when a blank is nearly sure, not on even odds', (t) => {
  const N = 2000;
  const wins = (cut) => {
    let won = 0;
    for (let i = 0; i < N; i++) {
      const g = createGame({ mode: 'last', seed: 700000 + i });
      g.start();
      const human = SEATS[i % 4];
      const ai = aiPolicy(lcg(i + 9));
      const gambler = (view, legal) => {
        const p = liveChance(view);
        return p > 0.25 && p < cut && view.lives[human] > 1 && sensiblePolicy(view, legal).type === 'shoot' ? shoot(human) : sensiblePolicy(view, legal);
      };
      playRound(g, (s) => (s === human ? gambler : ai));
      if (g.state.winnerSeat === human) won++;
    }
    return (100 * won) / N;
  };
  const [advised, gambling] = [wins(0), wins(0.5)];
  t.diagnostic(`as advised ${advised.toFixed(1)}%, gambling on even odds ${gambling.toFixed(1)}%`);
  assert.ok(advised > gambling + 5);
});
