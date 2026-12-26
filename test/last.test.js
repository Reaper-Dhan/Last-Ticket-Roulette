import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, lastLives, LAST_SEATS, MAX_LIVES, MODES } from '../src/engine.js';
import { chooseAction, ROUND_SKILL } from '../src/ai.js';
import { lcg, shoot, give, use, types, rig } from './helpers.js';

const SEATS = ['p1', 'p2', 'p3', 'p4'];
const started = (seed = 1) => {
  const g = createGame({ mode: 'last', seed });
  g.start();
  return g;
};
const live = (opts) => rig(['live'], { mode: 'last', ...opts });

test('Full Carriage tables, start state and a random opener', () => {
  assert.deepEqual(MODES.last.order, SEATS);
  assert.deepEqual(MODES.last.teams, { A: ['p1'], B: ['p2'], C: ['p3'], D: ['p4'] });
  assert.equal(ROUND_SKILL.last.length, 1);
  const openers = new Set();
  for (let seed = 0; seed < 200; seed++) {
    const g = createGame({ mode: 'last', seed });
    const ev = g.start();
    assert.deepEqual(types(ev), ['roundStart', 'loaded', 'turnStart', 'chamber']);
    const s = g.state;
    openers.add(s.turn);
    assert.deepEqual([s.phase, s.winner, s.winnerSeat, s.score], ['play', null, null, { A: 0, B: 0, C: 0, D: 0 }]);
    assert.deepEqual(Object.values(s.lives), [4, 4, 4, 4]);
    assert.ok(s.loadSize >= 6 && s.loadSize <= 12);
  }
  assert.equal(openers.size, 4);
  assert.throws(() => createGame({ mode: 'last', round: 1 }), /no round/);
});

test('turn order is clockwise and skips any pattern of eliminated seats', () => {
  for (let mask = 1; mask < 16; mask++) {
    const living = SEATS.filter((_, i) => mask & (1 << i));
    if (living.length < 2) continue;
    for (const from of living) {
      const g = live();
      for (const s of SEATS) g.state.lives[s] = living.includes(s) ? 4 : 0;
      g.state.turn = from;
      g.act(from, shoot(from));
      assert.equal(g.state.turn, from, 'a shot at yourself keeps the gun');
      g.state.shellIndex = 0;
      g.pass(from);
      const at = SEATS.indexOf(from);
      const next = [1, 2, 3].map((k) => SEATS[(at + k) % 4]).find((s) => living.includes(s));
      assert.equal(g.state.turn, next, `${living} from ${from}`);
    }
  }
});

test('any living seat may be targeted; the dead may not', () => {
  const g = started();
  const me = g.state.turn;
  const [a, b] = SEATS.filter((s) => s !== me);
  g.state.lives[b] = 0;
  const targets = g.legal(me).filter((x) => x.type === 'shoot').map((x) => x.target);
  assert.deepEqual(targets, SEATS.filter((s) => s !== b));
  assert.ok(targets.includes(a) && targets.includes(me));
  assert.throws(() => g.act(me, shoot(b)), /already out/);
  assert.throws(() => g.act(me, shoot('con')), /nobody/);
});

test('whistle takes any living opponent; thermos is for yourself; nothing to give', () => {
  const g = started();
  const me = g.state.turn;
  const [a, b, c] = SEATS.filter((s) => s !== me);
  g.state.lives[c] = 0;
  g.state.lives.p1 = g.state.lives.p1 && 2;
  g.state.lives[me] = 2;
  give(g, 'whistle', 'thermos');
  const legal = g.legal(me);
  assert.deepEqual(legal.filter((x) => x.type === 'use' && x.index === 0).map((x) => x.target), [a, b]);
  assert.deepEqual(legal.filter((x) => x.type === 'use' && x.index === 1), [{ type: 'use', index: 1 }]);
  assert.ok(!legal.some((x) => x.type === 'give'));
  assert.throws(() => use(g, 0), /Choose/);
  assert.throws(() => use(g, 0, c), /nothing/);
  assert.throws(() => use(g, 1, a), /pour/);
  assert.throws(() => g.act(me, { type: 'give', index: 0, to: a }), /nobody/);
  use(g, 0, b);
  assert.deepEqual(SEATS.filter((s) => g.state.silenced[s]), [b]);
});

test('the last living seat wins, and rematch starts a fresh match', () => {
  const g = live();
  assert.throws(() => g.rematch(), /rematch/);
  const me = g.state.turn;
  const victim = SEATS.find((s) => s !== me);
  for (const s of SEATS) g.state.lives[s] = s === me ? 4 : s === victim ? 1 : 0;
  const ev = g.act(me, shoot(victim));
  assert.deepEqual(types(ev), ['fire', 'hurt', 'out', 'roundEnd', 'gameEnd']);
  const team = 'ABCD'[SEATS.indexOf(me)];
  assert.deepEqual([g.state.phase, g.state.winner, g.state.winnerSeat, g.state.score[team]], ['over', team, me, 1]);
  assert.deepEqual(g.legal(me), []);
  assert.throws(() => g.nextRound());
  assert.throws(() => g.retryRound());
  assert.deepEqual(types(g.rematch()), ['roundStart', 'loaded', 'turnStart', 'chamber']);
  assert.deepEqual([g.state.phase, g.state.winnerSeat, g.state.score[team]], ['play', null, 0]);
  assert.deepEqual(Object.values(g.state.lives), [4, 4, 4, 4]);
});

test('rematch also serves duel, and co-op once it is won', () => {
  const duel = createGame({ mode: 'duel', seed: 3 });
  duel.start();
  assert.throws(() => duel.rematch());
  duel.state.phase = 'over';
  duel.rematch();
  assert.deepEqual([duel.state.phase, duel.state.score], ['play', { A: 0, B: 0 }]);
  assert.ok(!('winnerSeat' in duel.state) && !('grudge' in duel.state));
  const coop = createGame({ mode: 'coop', seed: 3 });
  coop.start();
  Object.assign(coop.state, { phase: 'won', round: 2 });
  coop.rematch();
  assert.deepEqual([coop.state.phase, coop.state.round], ['play', 0]);
  for (const [mode, phase] of [['solo', 'won'], ['coop', 'lost']]) {
    const g = createGame({ mode, seed: 3 });
    g.start();
    g.state.phase = phase;
    assert.throws(() => g.rematch(), /rematch/);
  }
});

test('privacy for four seats: a reveal reaches its own seat only', () => {
  for (const seat of SEATS) {
    const g = live();
    g.state.turn = seat;
    give(g, 'fork');
    const ev = use(g);
    for (const viewer of [...SEATS, 'onlooker']) {
      assert.equal(g.view(viewer).known[0], viewer === seat ? 'live' : null);
      assert.equal('kind' in g.eventsFor(viewer, ev)[1], viewer === seat);
    }
    assert.doesNotMatch(JSON.stringify(g.state), /"(known|shells|seen)"/);
  }
});

test('an injected rng drives the opener and the loads', () => {
  const run = (seed) => {
    let calls = 0;
    const draw = lcg(4);
    const g = createGame({ mode: 'last', seed, rng: () => (calls++, draw()) });
    const ev = g.start();
    assert.ok(calls > 0);
    return JSON.stringify([ev, g.state]);
  };
  assert.equal(run(1), run(2));
  assert.equal(createGame({ mode: 'last', rng: () => 0.999 }).start().find((e) => e.type === 'turnStart').seat, 'p4');
});

test('the AI aims by the table, not by seat name, and remembers who aimed at it', () => {
  const g = live();
  g.state.turn = 'p2';
  g.state.liveLeft = g.state.loadSize;
  g.state.blankLeft = 0;
  g.state.rack = [null, null, null, null];
  const count = () => {
    const hits = { p1: 0, p2: 0, p3: 0, p4: 0 };
    const view = g.view('p2');
    for (let i = 1; i <= 900; i++) hits[chooseAction(view, g.legal('p2'), { seat: 'p2', skill: 1, rng: lcg(i * 7919) }).target]++;
    return hits;
  };
  const even = count();
  assert.ok([even.p1, even.p3, even.p4].every((n) => n > 240) && even.p2 === 0, JSON.stringify(even));
  g.state.grudge.p2 = 'p4';
  const sore = count();
  assert.ok(sore.p4 > sore.p1 + 60 && sore.p4 > sore.p3 + 60, JSON.stringify(sore));
});

const seated = (seats, seed = 1) => {
  const g = createGame({ mode: 'last', seed, seats });
  g.start();
  return g;
};

test('two to eight seats, any of them; a bigger table gets fewer lives each', () => {
  for (let n = 2; n <= 8; n++) {
    const taken = LAST_SEATS.slice(8 - n); // the first seats need not be the ones taken
    const g = seated(taken);
    assert.deepEqual(g.state.seats, taken);
    assert.deepEqual(Object.values(g.state.lives), taken.map(() => lastLives(n)));
    const me = g.state.turn;
    assert.deepEqual(g.legal(me).filter((a) => a.type === 'shoot').map((a) => a.target).sort(), taken);
  }
  assert.deepEqual([2, 4, 5, 8].map(lastLives), [4, 4, 3, 3]);
  assert.deepEqual(seated(['p7', 'p2', 'p5']).state.seats, ['p2', 'p5', 'p7'], 'clockwise, however they are given');
  for (const bad of [[], ['p1'], ['p1', 'p1'], ['p1', 'con'], ['p1', 'p9']]) {
    assert.throws(() => createGame({ mode: 'last', seats: bad }), /two to eight/, String(bad));
  }
});

test('an absent player: the turn goes by, or they are out for good', () => {
  const g = seated(['p1', 'p3', 'p6'], 5);
  const me = g.state.turn;
  const next = g.state.seats[(g.state.seats.indexOf(me) + 1) % 3];
  const other = g.state.seats.find((s) => s !== me && s !== next);
  assert.deepEqual(g.pass(next), [], 'not their turn');
  assert.deepEqual(types(g.pass(me)), ['pass', 'turnStart', 'chamber']);
  assert.deepEqual([g.state.turn, g.state.shellIndex], [next, 0]);

  assert.deepEqual(types(g.forfeit(next)), ['out', 'turnStart'], 'on their own turn');
  assert.deepEqual([g.state.lives[next], g.state.turn], [0, other]);
  assert.deepEqual(g.forfeit(next), [], 'only once');
  assert.deepEqual(types(g.forfeit(me)), ['out', 'roundEnd', 'gameEnd'], 'the last one left has won');
  assert.deepEqual([g.state.phase, g.state.winnerSeat], ['over', other]);
  assert.deepEqual(g.forfeit(other), []);

  const waiting = seated(['p1', 'p2', 'p3'], 5);
  const turn = waiting.state.turn;
  assert.deepEqual(types(waiting.forfeit(waiting.state.seats.find((s) => s !== turn))), ['out'], 'out of turn');
  assert.equal(waiting.state.turn, turn);
  const solo = createGame({ mode: 'solo', seed: 1 });
  solo.start();
  assert.deepEqual(solo.forfeit('p1'), [], 'a story cannot be forfeited');
  for (const phase of ['play', 'roundOver']) { // leaving a duel hands the match to the rival
    const duel = createGame({ mode: 'duel', seed: 1 });
    duel.start();
    duel.state.phase = phase;
    assert.equal(types(duel.forfeit('p1')).at(-1), 'gameEnd');
    assert.deepEqual([duel.state.phase, duel.state.winner], ['over', 'B']);
    assert.deepEqual(duel.forfeit('p2'), []);
  }
});

test('the table can agree on one to eight lives, which a rematch keeps', () => {
  for (const lives of [1, 5, MAX_LIVES]) {
    const g = createGame({ mode: 'last', seed: 4, seats: ['p1', 'p2', 'p5'], lives });
    g.start();
    assert.deepEqual(g.view('p1').maxLives, { p1: lives, p2: lives, p5: lives });
    for (let n = 0; g.state.phase === 'play' && n < 2000; n++) {
      const seat = g.state.turn;
      g.act(seat, g.legal(seat).find((a) => a.type === 'shoot' && a.target !== seat));
    }
    assert.equal(g.state.phase, 'over');
    g.rematch();
    assert.deepEqual(g.state.lives, { p1: lives, p2: lives, p5: lives });
  }
  for (const lives of [0, MAX_LIVES + 1, 2.5, '4', null]) assert.throws(() => createGame({ mode: 'last', lives }), /not allowed/);
  assert.throws(() => createGame({ mode: 'solo', lives: 5 }), /not allowed/);
});
