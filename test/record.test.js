import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyRecord, recordOf, dayOf, dailyDone, dailyRun, dailySeed, dailyText, result, watch, STAMPS } from '../src/ui/record.js';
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
    { type: 'fire', by: 'p1', target: 'p1', kind: 'blank' }, { type: 'nerve', seat: 'p1', nerve: 2 },
    { type: 'fire', by: 'p1', target: 'p2', kind: 'live' }, { type: 'hurt', seat: 'p2', amount: 3 },
    { type: 'fire', by: 'p2', target: 'p2', kind: 'blank' }, { type: 'fire', by: 'p2', target: 'p1', kind: 'live' }, { type: 'hurt', seat: 'p1', amount: 1 },
    { type: 'fire', by: 'p1', target: 'p1', kind: 'live' }, { type: 'hurt', seat: 'p1', amount: 1 },
  ], 'p1');
  assert.deepEqual(got, ['nerve', 'heavy']);
  assert.deepEqual([r.blanks, r.taken], [1, 3]);
});

test('the daily ticket counts once a day, and days in a row across a month and a missed day', () => {
  const r = emptyRecord();
  assert.equal(dayOf(new Date(2026, 1, 3, 23, 59)), '2026-02-03');
  assert.equal(dailyDone(r, '2026-02-28', { place: 1, lives: 2 }).counted, true);
  assert.equal(dailyDone(r, '2026-02-28', { place: 4, lives: 0 }).counted, false);
  assert.equal(r.daily.place, 1);
  dailyDone(r, '2026-03-01', { place: 2, lives: 0 });
  assert.equal(r.daily.run, 2);
  assert.equal(dailyRun(r, '2026-03-02'), 2);
  assert.equal(dailyRun(r, '2026-03-03'), 0);
  assert.match(dailyText(r, 'https://x/'), /2026-03-01\n2nd of 4 · 2 days in a row\nhttps:\/\/x\/$/);
  dailyDone(r, '2026-03-04', { place: 1, lives: 1 });
  assert.equal(r.daily.run, 1);
  for (let d = 5; d < 10; d++) dailyDone(r, `2026-03-0${d}`, { place: 3, lives: 0 });
  assert.deepEqual(dailyDone(r, '2026-03-10', { place: 3, lives: 0 }).got, ['season']);
  assert.deepEqual([r.daily.days, r.daily.wins, r.daily.bestRun], [9, 2, 7]);
});

test('a record saved by an older version is filled in', () => {
  assert.deepEqual(recordOf(undefined), emptyRecord());
  assert.equal(recordOf({ streak: 2, daily: { run: 3 } }).daily.bestRun, 0);
});

async function playDaily(day, moves) {
  const log = [];
  const s = createLocalSession({ engine, ai, mode: 'last', rivals: 3, seed: dailySeed(day), fixed: true, speed: 0, emit: (b) => log.push(...b.events) });
  s.start();
  for (let n = 0; n < 400 && s.view.phase === 'play'; n++) {
    if (s.aiTurn()) await s.drive(async () => {});
    else if (s.view.lives.p1 > 0) s.act({ type: 'shoot', target: moves(s.view) });
  }
  return log;
}
const firstRival = (v) => ['p2', 'p3', 'p4'].find((x) => v.lives[x] > 0);

test('the same day and the same choices give the same game; another day another', async () => {
  const [a, b, c] = await Promise.all([playDaily('2026-12-26', firstRival), playDaily('2026-12-26', firstRival), playDaily('2026-12-27', firstRival)]);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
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
