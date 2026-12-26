import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, ITEMS, MODES, ROUNDS } from '../src/engine.js';
import { rig, give, use, types, shoot, lcg, randomPolicy } from './helpers.js';

const useFirst = { type: 'use', index: 0 };
const started = (opts) => {
  const g = createGame({ seed: 1, ...opts });
  g.start();
  return g;
};
const refuses = (g, seat, action, pattern) => {
  assert.throws(() => g.act(seat, action), pattern);
  assert.ok(!g.legal(seat).some((a) => JSON.stringify(a) === JSON.stringify(action)));
};
const at = (mode, seat) => {
  const g = started({ mode });
  g.state.turn = seat;
  return g;
};

test('item, round and mode tables follow the contract', () => {
  assert.deepEqual(Object.fromEntries(Object.values(ITEMS).map((i) => [i.id, i.cost])),
    { fork: 1, timetable: 1, brake: 1, thermos: 2, coal: 1, points: 1, badge: 2, whistle: 1 });
  assert.deepEqual(ROUNDS.map((r) => [r.name, r.lives]), [['Departure', 3], ['Tunnel', 4], ['Terminus', 5]]);
  assert.deepEqual(MODES.solo.order, ['p1', 'con']);
  assert.deepEqual(MODES.duel.order, ['p1', 'p2']);
  assert.deepEqual(MODES.coop.order, ['p1', 'con', 'p2', 'con']);
  assert.deepEqual(MODES.coop.teams, { A: ['p1', 'p2'], B: ['con'] });
  assert.throws(() => createGame({ mode: 'trio' }), /no mode/);
  assert.throws(() => createGame({ round: 3 }), /no round/);
});

test('start: events, starting values, load composition in every mode', () => {
  for (const mode of ['solo', 'duel', 'coop']) {
    for (let round = 0; round < 3; round++) {
      for (let seed = 0; seed < 150; seed++) {
        const g = createGame({ mode, seed, round });
        const ev = g.start();
        assert.deepEqual(types(ev), ['roundStart', 'loaded', ...(mode === 'duel' ? ['badge'] : []), 'turnStart', 'chamber']);
        const s = g.state;
        assert.equal(s.turn, ev.at(-2).seat);
        for (const seat of s.seats) assert.equal(s.badge[seat], mode === 'duel' && seat !== s.turn, 'a badge for going second');
        if (mode !== 'duel') assert.equal(s.turn, 'p1');
        for (const seat of s.seats) {
          const extra = mode === 'coop' && seat === 'con' ? ROUNDS[round].conExtra : 0;
          assert.equal(s.lives[seat], ROUNDS[round].lives + extra);
          assert.equal(s.fare[seat], 2);
          assert.deepEqual(s.bag[seat], []);
        }
        assert.deepEqual(ev[0].lives, s.maxLives);
        assert.ok(s.loadSize >= 6 && s.loadSize <= 12);
        assert.ok(s.liveLeft >= 1 && s.liveLeft < s.loadSize && s.blankLeft + s.liveLeft === s.loadSize);
        assert.ok(s.liveLeft / s.loadSize >= 0.33 && s.liveLeft / s.loadSize <= 0.56);
        assert.ok(s.rack.length === 4 && s.rack.every((id) => ITEMS[id]));
        assert.equal(s.winner, null);
      }
    }
  }
});

test('blank at yourself: fare, nerve, turn kept', () => {
  const g = rig(['blank']);
  const ev = g.act('p1', shoot('p1'));
  assert.deepEqual(types(ev), ['fire', 'fare', 'nerve', 'chamber']);
  assert.deepEqual(ev[0], { type: 'fire', by: 'p1', target: 'p1', kind: 'blank' });
  assert.equal(g.state.turn, 'p1');
  assert.equal(g.state.fare.p1, 3);
  assert.deepEqual([g.state.nerve, g.state.damage], [{ p1: 1, con: 0 }, 2]);
});

test('blank at another: they gain fare, turn passes', () => {
  const g = rig(['blank']);
  const ev = g.act('p1', shoot('con'));
  assert.deepEqual(types(ev), ['fire', 'fare', 'turnStart', 'chamber']);
  assert.equal(g.state.fare.con, 3);
  assert.equal(g.state.turn, 'con');
});

test('live shot at another: nerve is spent, turn passes', () => {
  const g = rig(['live']);
  g.state.nerve.p1 = 1;
  g.state.damage = 2;
  const ev = g.act('p1', shoot('con'));
  assert.deepEqual(types(ev), ['fire', 'hurt', 'nerve', 'turnStart', 'chamber']);
  assert.deepEqual(ev[1], { type: 'hurt', seat: 'con', amount: 2, warded: false });
  assert.deepEqual([g.state.nerve.p1, g.state.damage, g.state.turn], [0, 1, 'con']);
});

test('live shot at yourself: one life whatever your nerve, which stays, and so does the gun', () => {
  const g = rig(['live']);
  g.state.nerve.p1 = 2;
  g.state.damage = 3;
  const ev = g.act('p1', shoot('p1'));
  assert.deepEqual(types(ev), ['fire', 'hurt', 'chamber']);
  assert.equal(ev[1].amount, 1);
  assert.deepEqual([g.state.nerve.p1, g.state.damage, g.state.turn], [2, 3, 'p1']);
});

test('nerve makes a hit take three lives at most, is kept through misses, and is each seat\'s own', () => {
  const g = rig(['blank', 'blank', 'blank', 'blank'], { round: 2 });
  for (const [nerve, damage] of [[1, 2], [2, 3], [2, 3]]) {
    g.act('p1', shoot('p1'));
    assert.deepEqual([g.state.nerve.p1, g.state.damage], [nerve, damage]);
  }
  const ev = g.act('p1', shoot('con'));
  assert.equal(ev.find((e) => e.type === 'turnStart').damage, 1);
  assert.deepEqual([g.state.nerve, g.state.damage, g.state.turn], [{ p1: 2, con: 0 }, 1, 'con']);
});

test('a whistle breaks nerve', () => {
  const g = rig(['blank']);
  g.state.nerve.con = 2;
  give(g, 'whistle');
  assert.deepEqual(use(g).slice(1), [{ type: 'silenced', seat: 'con' }, { type: 'nerve', seat: 'con', nerve: 0, damage: 1 }]);
  assert.deepEqual([g.state.nerve.con, g.state.damage], [0, 1]);
});

test('empty gun reloads; turn is kept or passed as usual, fare +1, rack refilled', () => {
  for (const keep of [true, false]) {
    const g = rig(['blank']);
    g.state.loadSize = g.state.shellIndex + 1;
    g.state.liveLeft = 0;
    g.state.blankLeft = 1;
    g.state.rack = [null, 'fork', null, null];
    const ev = g.act('p1', shoot(keep ? 'p1' : 'con'));
    const want = ['fire', 'fare', ...(keep ? ['nerve'] : []), 'loaded', 'fare', 'fare', ...(keep ? [] : ['turnStart']), 'chamber'];
    assert.deepEqual(types(ev), want);
    assert.equal(g.state.turn, keep ? 'p1' : 'con');
    assert.equal(g.state.shellIndex, 0);
    assert.equal(g.state.rack[1], 'fork');
    assert.ok(g.state.rack.every(Boolean));
  }
});

test('the trolley restocks the rack and pays 1 fare once, halfway through the load', () => {
  const g = createGame({ seed: 5 });
  g.start();
  const seen = [];
  const half = Math.ceil(g.state.loadSize / 2);
  for (let i = 1; i < g.state.loadSize; i++) {
    g.state.bag[g.state.turn] = ['brake'];
    if (i === half) g.state.rack = [null, 'fork', null, null];
    const ev = types(use(g));
    if (ev.includes('restock')) seen.push([i, ...ev]);
  }
  assert.deepEqual(seen, [[half, 'use', 'eject', 'restock', 'fare', 'fare', 'chamber', 'reveal']]);
  assert.ok(g.state.rack.every(Boolean) && g.state.rack[1] === 'fork');
  assert.deepEqual(g.state.fare, { p1: 3, con: 3 });
});

test('fare is capped at 9', () => {
  const g = rig(['blank']);
  g.state.fare.p1 = 9;
  assert.deepEqual(types(g.act('p1', shoot('p1'))), ['fire', 'nerve', 'chamber']);
  assert.equal(g.state.fare.p1, 9);
});

test('buy: pays, empties the slot, fills the case; refusals', () => {
  const g = started();
  g.state.rack = ['thermos', null, 'fork', 'fork'];
  const ev = g.act('p1', { type: 'buy', slot: 0 });
  assert.deepEqual(ev, [{ type: 'buy', seat: 'p1', slot: 0, id: 'thermos', cost: 2 }]);
  assert.deepEqual([g.state.fare.p1, g.state.rack[0], g.state.bag.p1], [0, null, ['thermos']]);
  refuses(g, 'p1', { type: 'buy', slot: 0 }, /empty/);
  refuses(g, 'p1', { type: 'buy', slot: 2 }, /coins/);
  refuses(g, 'p1', { type: 'buy', slot: 9 }, /empty/);
  refuses(g, 'p1', { type: 'buy', slot: '2' }, /empty/);
  g.state.fare.p1 = 5;
  give(g, 'fork', 'fork', 'fork', 'fork');
  refuses(g, 'p1', { type: 'buy', slot: 2 }, /full/);
});

test('illegal actions: seats, turn, targets, shapes, phase', () => {
  const unstarted = createGame({ seed: 2 });
  assert.throws(() => unstarted.act('p1', shoot('con')), /not started/);
  assert.deepEqual(unstarted.legal('p1'), []);
  const g = started({ mode: 'coop' });
  const before = JSON.stringify(g.state);
  refuses(g, 'con', shoot('p1'), /not your turn/);
  assert.throws(() => g.act('nobody', shoot('p1')), /no seat/);
  for (const bad of [null, {}, { type: 'dance' }]) assert.throws(() => g.act('p1', bad), /Unknown action/);
  for (const t of [undefined, 'p3', '__proto__']) assert.throws(() => g.act('p1', shoot(t)), /nobody/);
  for (const index of [0, -1, 'length', 1.5]) {
    assert.throws(() => g.act('p1', { type: 'use', index }), /no item/);
    assert.throws(() => g.act('p1', { type: 'give', index, to: 'p2' }), /no item/);
  }
  assert.equal(JSON.stringify(g.state), before);
  assert.deepEqual(g.legal('p2'), []);
  assert.throws(() => g.nextRound(), /no next round/);
  assert.throws(() => g.retryRound(), /lost/);
  g.state.lives.p2 = 0;
  refuses(g, 'p1', shoot('p2'), /already out/);
  g.state.phase = 'roundOver';
  assert.throws(() => g.act('p1', shoot('con')), /over/);
});

test('fork and timetable reveal to the user only', () => {
  const g = rig(['live']);
  give(g, 'fork');
  const ev = use(g);
  assert.deepEqual(ev, [
    { type: 'use', seat: 'p1', id: 'fork', index: 0 },
    { type: 'reveal', seat: 'p1', position: 0, kind: 'live', source: 'fork' },
  ]);
  assert.equal(g.view('p1').known[0], 'live');
  assert.equal(g.view('con').known[0], null);
  assert.equal(g.eventsFor('p1', ev)[1].kind, 'live');
  assert.ok(!('kind' in g.eventsFor('con', ev)[1]));
  assert.equal(ev[1].kind, 'live', 'the original is untouched');

  give(g, 'timetable');
  const [, seen] = use(g);
  assert.ok(seen.position > 0 && seen.source === 'timetable');
  assert.equal(g.view('p1').known[seen.position], seen.kind);
});

test('timetable is refused when there is nothing left to learn', () => {
  const g = rig(['live']);
  give(g, 'timetable');
  g.state.liveLeft = 0;
  refuses(g, 'p1', useFirst, /nothing new/);
});

test('brake ejects in view of all, shows its user the next shell and keeps the turn, reloading if needed', () => {
  const g = rig(['live']);
  give(g, 'brake');
  const live = g.state.liveLeft;
  const ev = use(g);
  assert.deepEqual(types(ev), ['use', 'eject', 'chamber', 'reveal']);
  assert.equal(g.view('p1').known[1], ev[3].kind);
  assert.ok(!('kind' in g.eventsFor('con', ev)[3]));
  assert.deepEqual([g.state.turn, g.state.liveLeft, g.state.shellIndex], ['p1', live - 1, 1]);
  g.state.loadSize = 2;
  give(g, 'brake');
  assert.deepEqual(types(use(g)), ['use', 'eject', 'loaded', 'fare', 'fare', 'chamber', 'reveal']);
});

test('thermos heals, not past the maximum', () => {
  const g = started();
  give(g, 'thermos');
  refuses(g, 'p1', useFirst, /full/);
  g.state.lives.p1 = 1;
  assert.deepEqual(use(g).at(-1), { type: 'heal', seat: 'p1', amount: 1 });
  assert.equal(g.state.lives.p1, 2);
});

test('co-op thermos may be poured for a living partner', () => {
  const g = started({ mode: 'coop' });
  give(g, 'thermos');
  g.state.lives.p2 = 1;
  const pour = { type: 'use', index: 0, target: 'p2' };
  assert.ok(g.legal('p1').some((a) => a.type === 'use' && a.target === 'p2'));
  assert.throws(() => g.act('p1', { ...pour, target: 'con' }), /pour/);
  const ev = g.act('p1', pour);
  assert.deepEqual(ev[0], { type: 'use', seat: 'p1', id: 'thermos', index: 0, target: 'p2' });
  assert.equal(g.state.lives.p2, 2);
  give(g, 'thermos');
  g.state.lives.p2 = 0;
  refuses(g, 'p1', pour, /out/);
  const solo = started();
  give(solo, 'thermos');
  assert.throws(() => solo.act('p1', { type: 'use', index: 0, target: 'con' }), /pour/);
});

test('coal adds one damage to this shell only', () => {
  const g = rig(['live']);
  give(g, 'coal', 'coal');
  assert.deepEqual(types(use(g)), ['use', 'coal']);
  refuses(g, 'p1', useFirst, /already/);
  assert.equal(g.act('p1', shoot('con'))[1].amount, 2);
  assert.equal(g.state.coal, false);
});

test('points swaps the chambered and last shells; knowledge moves with them', () => {
  const g = rig(['live']);
  give(g, 'fork', 'points');
  use(g);
  const last = g.state.loadSize - 1;
  assert.deepEqual(types(use(g)), ['use', 'swap', 'reveal']);
  assert.equal(g.view('p1').known[last], 'live');
  assert.ok(g.view('p1').known[0], 'and what came up is known');
  assert.equal(g.view('con').known[0], null);
  g.state.loadSize = 1;
  give(g, 'points');
  refuses(g, 'p1', useFirst, /swap/);
});

test('badge softens the next live hit once', () => {
  const g = rig(['live']);
  give(g, 'badge', 'badge');
  assert.deepEqual(types(use(g)), ['use', 'badge']);
  refuses(g, 'p1', useFirst, /already/);
  assert.deepEqual(g.act('p1', shoot('p1'))[1], { type: 'hurt', seat: 'p1', amount: 0, warded: true });
  assert.equal(g.state.badge.p1, false);
  assert.equal(g.state.lives.p1, 3);
});

test('whistle silences an opponent for exactly their next turn', () => {
  const g = rig(['blank', 'live', 'blank']);
  give(g, 'whistle');
  const ev = use(g);
  assert.deepEqual(ev[0], { type: 'use', seat: 'p1', id: 'whistle', index: 0, target: 'con' });
  assert.deepEqual(ev[1], { type: 'silenced', seat: 'con' });
  give(g, 'whistle');
  refuses(g, 'p1', { type: 'use', index: 0, target: 'con' }, /nothing/);
  assert.ok(g.act('p1', shoot('con')).some((e) => e.type === 'turnStart' && e.blocked));
  give(g, 'fork');
  g.state.rack[0] = 'fork';
  refuses(g, 'con', useFirst, /whistle/);
  refuses(g, 'con', { type: 'buy', slot: 0 }, /whistle/);
  g.act('con', shoot('p1'));
  assert.equal(g.state.silenced.con, false);
});

test('in co-op the Conductor chooses whom to whistle at', () => {
  const g = at('coop', 'con');
  give(g, 'whistle');
  assert.deepEqual(g.legal('con').filter((a) => a.type === 'use').map((a) => a.target), ['p1', 'p2']);
  assert.throws(() => g.act('con', useFirst), /Choose/);
  g.act('con', { type: 'use', index: 0, target: 'p2' });
  assert.deepEqual(g.state.silenced, { p1: false, con: false, p2: true });
  const h = at('coop', 'p1');
  give(h, 'whistle');
  assert.throws(() => h.act('p1', { type: 'use', index: 0, target: 'p2' }), /nothing/);
});

test('give: co-op only, free, to the living partner', () => {
  const g = started({ mode: 'coop' });
  give(g, 'fork', 'coal');
  const action = { type: 'give', index: 1, to: 'p2' };
  assert.ok(g.legal('p1').some((a) => a.type === 'give' && a.index === 1 && a.to === 'p2'));
  assert.throws(() => g.act('p1', { ...action, to: 'con' }), /partner/);
  assert.deepEqual(g.act('p1', action), [{ type: 'give', seat: 'p1', to: 'p2', id: 'coal' }]);
  assert.deepEqual([g.state.bag.p1, g.state.bag.p2, g.state.fare.p1, g.state.turn], [['fork'], ['coal'], 2, 'p1']);
  g.state.bag.p2 = ['fork', 'fork', 'fork', 'fork'];
  refuses(g, 'p1', { type: 'give', index: 0, to: 'p2' }, /full/);
  g.state.lives.p2 = 0;
  refuses(g, 'p1', { type: 'give', index: 0, to: 'p2' }, /out/);
  const duel = started({ mode: 'duel' });
  give(duel, 'fork');
  assert.throws(() => duel.act(duel.state.turn, { type: 'give', index: 0, to: 'p2' }), /nobody/);
});

test('co-op turn order is p1, con, p2, con', () => {
  const g = started({ mode: 'coop', round: 2 });
  const turns = [g.state.turn];
  for (let i = 0; i < 4; i++) {
    g.state.badge = { p1: true, p2: true, con: true };
    g.act(g.state.turn, shoot(g.state.turn === 'con' ? 'p1' : 'con'));
    turns.push(g.state.turn);
  }
  assert.deepEqual(turns, ['p1', 'con', 'p2', 'con', 'p1']);
});

test('an eliminated partner is skipped, the round goes on, and they return next round', () => {
  const g = rig(['live'], { mode: 'coop' });
  g.state.lives.p1 = 1;
  const ev = g.act('p1', shoot('p1'));
  assert.deepEqual(types(ev), ['fire', 'hurt', 'out', 'turnStart', 'chamber']);
  assert.equal(g.state.turn, 'con');
  assert.equal(g.state.phase, 'play');
  const seen = [];
  for (let i = 0; i < 4; i++) {
    g.state.lives = { p1: 0, con: 9, p2: 9 };
    g.act(g.state.turn, shoot(g.state.turn === 'con' ? 'p2' : 'con'));
    seen.push(g.state.turn);
  }
  assert.ok(!seen.includes('p1'));
  assert.deepEqual(seen, ['p2', 'con', 'p2', 'con'], 'turns alternate once a partner is out');
  for (let i = 0; g.state.phase === 'play' && i < 50; i++) {
    g.state.turn = 'p2';
    g.state.lives = { p1: 0, con: 1, p2: 9 };
    g.act('p2', shoot('con'));
  }
  assert.equal(g.state.phase, 'roundOver');
  assert.equal(g.state.winner, 'A');
  g.nextRound();
  assert.equal(g.state.lives.p1, ROUNDS[1].lives);
});

test('co-op is lost only when both passengers are out; a lost round can be retried', () => {
  const g = rig(['live'], { mode: 'coop', round: 1 });
  g.state.lives.p2 = 0;
  g.state.lives.p1 = 1;
  const ev = g.act('p1', shoot('p1'));
  assert.deepEqual(types(ev), ['fire', 'hurt', 'out', 'roundEnd', 'gameEnd']);
  assert.deepEqual([g.state.phase, g.state.winner, g.state.score.B], ['lost', 'B', 1]);
  assert.throws(() => g.nextRound());
  g.retryRound();
  assert.deepEqual([g.state.phase, g.state.round, g.state.lives.p2, g.state.winner], ['play', 1, ROUNDS[1].lives, null]);
});

test('solo: win all three rounds to win', () => {
  const g = started();
  for (let round = 0; round < 3; round++) {
    let ev = [];
    while (g.state.phase === 'play') {
      g.state.turn = 'p1';
      g.state.lives = { p1: 9, con: 1 };
      ev = g.act('p1', shoot('con'));
    }
    assert.ok(!ev.some((e) => e.type === 'chamber' || e.type === 'turnStart'));
    assert.equal(ev.some((e) => e.type === 'gameEnd'), round === 2);
    if (round < 2) g.nextRound();
  }
  assert.deepEqual([g.state.phase, g.state.winner, g.state.score], ['won', 'A', { A: 3, B: 0 }]);
});

test('duel is best of three and ends in "over"', () => {
  for (const results of [['A', 'A'], ['B', 'B'], ['A', 'B', 'A'], ['B', 'A', 'B']]) {
    const g = started({ mode: 'duel', seed: 8 });
    results.forEach((winner, i) => {
      while (g.state.phase === 'play') {
        const loser = winner === 'A' ? 'p2' : 'p1';
        g.state.lives = { p1: 9, p2: 9, [loser]: 1 };
        g.act(g.state.turn, shoot(loser));
      }
      assert.equal(g.state.winner, winner);
      assert.equal(g.state.phase, i === results.length - 1 ? 'over' : 'roundOver');
      if (g.state.phase === 'roundOver') g.nextRound();
    });
    assert.throws(() => g.nextRound());
  }
});

test('duel opener is tossed by the seed and swaps for the second round', () => {
  const first = new Set();
  for (let seed = 0; seed < 40; seed++) {
    const g = createGame({ mode: 'duel', seed });
    g.start();
    const a = g.state.turn;
    first.add(a);
    while (g.state.phase === 'play') {
      g.state.lives = { p1: 9, p2: 1 };
      g.act(g.state.turn, shoot('p2'));
    }
    g.nextRound();
    assert.notEqual(g.state.turn, a);
  }
  assert.equal(first.size, 2);
});

test('the same seed and actions give the same game', () => {
  for (const mode of ['solo', 'duel', 'coop']) {
    const run = () => {
      const g = createGame({ mode, seed: 'blizzard' });
      const pick = randomPolicy(lcg(5));
      const log = [g.start()];
      for (let i = 0; i < 200 && g.state.phase === 'play'; i++) log.push(g.act(g.state.turn, pick(null, g.legal(g.state.turn))));
      return JSON.stringify([log, g.state]);
    };
    assert.equal(run(), run());
  }
});

test('a given rng drives every draw, and neither it nor a seed reaches state, view or events', () => {
  for (const mode of ['solo', 'duel', 'coop']) {
    const run = (seed) => {
      let calls = 0;
      const draw = lcg(99);
      const rng = () => (calls++, draw());
      const g = createGame({ mode, seed, rng });
      const events = g.start();
      const afterStart = calls;
      assert.ok(afterStart > 0);
      for (let i = 0; i < 40 && g.state.phase === 'play' && g.state.loadSize; i++) {
        // Eject shell after shell so that the gun reloads.
        g.state.bag[g.state.turn] = ['brake'];
        g.state.silenced[g.state.turn] = false;
        events.push(...use(g));
      }
      assert.ok(calls > afterStart, 'reloads draw from it too');
      const seen = JSON.stringify([g.state, g.state.seats.map((s) => [g.view(s), g.eventsFor(s, events)]), events]);
      assert.doesNotMatch(seen, /"(rng|seed)"/);
      assert.ok(!seen.includes('31415926'));
      return JSON.stringify([events, g.state]);
    };
    assert.equal(run(31415926), run(undefined), 'the seed is ignored when an rng is given');
  }
});

test('privacy: state, views and events never carry hidden order or another seat\'s knowledge', () => {
  const stateKeys = ['mode', 'score', 'round', 'turn', 'phase', 'seats', 'lives', 'maxLives', 'fare', 'nerve', 'damage', 'coal',
    'rack', 'bag', 'badge', 'silenced', 'loadSize', 'shellIndex', 'blankLeft', 'liveLeft', 'winner'].sort();
  for (const mode of ['solo', 'duel', 'coop']) {
    for (let seed = 0; seed < 150; seed++) {
      const g = createGame({ mode, seed });
      const rng = lcg(seed + 31);
      let learnt; // seat -> positions that seat has been told about
      const absorb = (events) => {
        for (const e of events) {
          if (e.type === 'loaded') learnt = Object.fromEntries(g.state.seats.map((s) => [s, new Set()]));
          if (e.type === 'reveal') learnt[e.seat].add(e.position);
          if (e.type === 'swap') {
            const [i, last] = [g.state.shellIndex, g.state.loadSize - 1];
            for (const set of Object.values(learnt)) {
              const [a, b] = [set.delete(i), set.delete(last)];
              if (a) set.add(last);
              if (b) set.add(i);
            }
          }
        }
      };
      const check = (events) => {
        absorb(events);
        const s = g.state;
        assert.deepEqual(Object.keys(s).sort(), stateKeys);
        const deduced = s.liveLeft === 0 || s.blankLeft === 0;
        for (const seat of s.seats) {
          const v = g.view(seat);
          assert.deepEqual(Object.keys(v).sort(), [...stateKeys, 'known'].sort());
          v.known.forEach((k, i) => {
            if (i >= s.shellIndex) assert.equal(k !== null, deduced || learnt[seat].has(i), `${mode} ${seed} ${seat} @${i}`);
          });
          for (const e of g.eventsFor(seat, events)) {
            if (e.type === 'reveal') assert.equal('kind' in e, e.seat === seat);
          }
        }
      };
      check(g.start());
      for (let i = 0; i < 120 && g.state.phase === 'play'; i++) {
        const seat = g.state.turn;
        const legal = g.legal(seat);
        // Lean on items so reveals and swaps happen often.
        const items = legal.filter((a) => a.type !== 'shoot');
        const pool = items.length && rng() < 0.7 ? items : legal;
        check(g.act(seat, pool[Math.floor(rng() * pool.length)]));
      }
    }
  }
});

test('views are copies', () => {
  const g = started({ mode: 'coop' });
  const v = g.view('p1');
  v.lives.p1 = 0;
  v.bag.p1.push('fork');
  assert.equal(g.state.lives.p1, ROUNDS[0].lives);
  assert.deepEqual(g.state.bag.p1, []);
});

test('every load is six to twelve shells, each size as likely; the trolley comes halfway', () => {
  const sizes = {};
  for (let seed = 0; seed < 7000; seed++) {
    const g = createGame({ mode: 'solo', seed });
    const { size, live, blank } = g.start().find((e) => e.type === 'loaded');
    assert.equal(live + blank, size);
    sizes[size] = (sizes[size] ?? 0) + 1;
  }
  assert.deepEqual(Object.keys(sizes).map(Number), [6, 7, 8, 9, 10, 11, 12]);
  for (const n of Object.values(sizes)) assert.ok(n > 850 && n < 1150, JSON.stringify(sizes));

  const met = new Set();
  for (let seed = 0; met.size < 7 && seed < 500; seed++) {
    const g = createGame({ mode: 'duel', seed });
    g.start();
    const size = g.state.loadSize;
    if (met.has(size)) continue;
    met.add(size);
    const at = [];
    for (let i = 1; i < size; i++) { // eject shell after shell
      give(g, 'brake');
      if (types(use(g)).includes('restock')) at.push(i);
    }
    assert.deepEqual(at, [Math.ceil(size / 2)], `a load of ${size}`);
  }
  assert.equal(met.size, 7);
});
