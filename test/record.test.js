import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyRecord, recordOf, result, watch, STAMPS } from '../src/ui/record.js';
import { createLocalSession } from '../src/ui/session.js';
import * as engine from '../src/engine.js';
import * as ai from '../src/ai.js';

test('results keep streaks and give each stamp once', () => {
  const r = emptyRecord();
  assert.deepEqual(result(r, { mode: 'last', won: true, lives: 1, maxLives: 4, seats: 8 }), ['first', 'crowd', 'thread']);
  assert.deepEqual(result(r, { mode: 'last', won: true, lives: 1, maxLives: 4, seats: 8 }), []);
  assert.deepEqual(result(r, { mode: 'last', won: true, lives: 4, maxLives: 4, seats: 4 }), ['spotless']);
  result(r, { mode: 'duel', won: true });
  assert.deepEqual(result(r, { mode: 'solo', won: true, lives: 3, maxLives: 5 }), ['terminus', 'streak']);
  result(r, { mode: 'solo', won: false });
  assert.equal(r.streak, 0);
  assert.equal(r.bestStreak, 5);
  assert.deepEqual([r.played, r.won], [{ last: 3, duel: 1, solo: 2 }, { last: 3, duel: 1, solo: 1 }]);
  for (const id of r.stamps) assert.ok(STAMPS[id], id);
});

test('only your own shots are counted', () => {
  const r = emptyRecord();
  const got = watch(r, [
    { type: 'fire', by: 'p1', target: 'p1', kind: 'blank' }, { type: 'fire', by: 'p1', target: 'p1', kind: 'blank' },
    { type: 'fire', by: 'p1', target: 'p2', kind: 'live' }, { type: 'hurt', seat: 'p2', amount: 2 }, { type: 'turnStart', seat: 'p2' },
    { type: 'fire', by: 'p2', target: 'p2', kind: 'blank' }, { type: 'fire', by: 'p2', target: 'p1', kind: 'live' }, { type: 'hurt', seat: 'p1', amount: 1 },
    { type: 'fire', by: 'p1', target: 'p1', kind: 'live' }, { type: 'hurt', seat: 'p1', amount: 1 },
  ], 'p1');
  assert.deepEqual(got, ['nerve', 'heavy']);
  assert.deepEqual([r.blanks, r.taken], [2, 2]);
  const other = emptyRecord();
  const blank = { type: 'fire', by: 'p1', target: 'p1', kind: 'blank' };
  assert.deepEqual([watch(other, [blank, { type: 'turnStart', seat: 'p2' }], 'p1'), watch(other, [blank], 'p1')], [[], []], 'a turn apart is not in a row');
  assert.deepEqual(watch(other, [blank], 'p1'), ['nerve'], 'and moves arrive one by one');
});

test('a record saved by an older version is filled in', () => {
  assert.deepEqual(recordOf(undefined), emptyRecord());
  const old = recordOf({ streak: 2, stamps: ['first', 'season'], daily: { run: 3 } });
  assert.deepEqual(old, { ...emptyRecord(), streak: 2, stamps: ['first'] }, 'and what is gone from the game is forgotten');
});

test('a lost seat at a table of AI passengers can skip to the end', () => {
  let batches = [];
  const s = createLocalSession({ engine, ai, mode: 'last', rivals: 7, seed: 5, speed: 0, emit: (b) => batches.push(b) });
  s.start();
  assert.equal(s.skip(), false, 'not while you are alive');
  for (let n = 0; n < 500 && s.view.lives.p1 > 0 && s.view.phase === 'play'; n++) {
    if (s.view.turn === 'p1') s.act({ type: 'shoot', target: 'p1' });
    else s.playAI();
  }
  assert.equal(s.view.lives.p1, 0);
  batches = [];
  assert.equal(s.skip(), true);
  assert.equal(s.view.phase, 'over');
  assert.equal(batches.length, 1);
  assert.equal(batches[0].quick, true);
  assert.equal(batches[0].events.at(-1).type, 'gameEnd');
});
