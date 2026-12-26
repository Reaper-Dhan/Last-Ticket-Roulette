import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, MODES } from '../src/engine.js';
import { chooseAction, liveChance, ROUND_SKILL } from '../src/ai.js';
import { rig, lcg, shoot } from './helpers.js';

const think = (g, seat = 'con', skill = 1, seed = 7) =>
  chooseAction(g.view(seat), g.legal(seat), { seat, skill, rng: lcg(seed) });
const setup = (order, bag = [], opts = {}) => {
  const g = rig(order, { round: 1, ...opts });
  g.state.turn = 'con';
  g.state.rack = [null, null, null, null];
  g.state.bag.con = bag;
  return g;
};
const chosen = (g, a) => (a.type === 'use' ? g.state.bag.con[a.index] : a.type);

test('ROUND_SKILL has three values in 0..1 for every mode', () => {
  for (const mode of ['solo', 'duel', 'coop']) {
    assert.equal(ROUND_SKILL[mode].length, 3);
    assert.ok(ROUND_SKILL[mode].every((v) => v >= 0 && v <= 1));
  }
});

test('liveChance uses counts plus knowledge', () => {
  const v = { shellIndex: 1, loadSize: 5, liveLeft: 2, known: ['blank', null, 'live', null, null] };
  assert.equal(liveChance(v), 1 / 3);
  assert.equal(liveChance({ ...v, known: ['blank', 'live', null, null, null] }), 1);
});

test('sharp play listens with the fork before an uncertain choice', () => {
  const g = setup(['live'], ['fork']);
  assert.equal(chosen(g, think(g)), 'fork');
});

test('sharp play coals a sure live shell, then aims it at the passenger', () => {
  const g = setup(['live'], ['fork', 'coal']);
  g.act('con', think(g));
  assert.equal(chosen(g, think(g)), 'coal');
  g.act('con', think(g));
  assert.deepEqual(think(g), shoot('p1'));
});

test('aims a sure blank at itself at any skill', () => {
  const g = setup(['blank']);
  g.state.liveLeft = 0;
  for (const skill of [0, 0.5, 1]) assert.deepEqual(think(g, 'con', skill), shoot('con'));
});

test('pulls the brake when both choices are bad', () => {
  const g = setup(['blank'], ['brake']);
  g.state.loadSize = 12;
  g.state.liveLeft = 9;
  g.state.lives.p1 = 4;
  g.state.badge.p1 = true;
  assert.equal(chosen(g, think(g)), 'brake');
});

test('co-op: usually finishes the weak passenger, without hounding one', () => {
  const g = setup(['live'], [], { mode: 'coop' });
  g.state.liveLeft = g.state.loadSize;
  g.state.blankLeft = 0;
  g.state.fare.con = 0;
  const count = () => {
    const hits = { p1: 0, p2: 0, con: 0 };
    for (let seed = 1; seed <= 400; seed++) hits[think(g, 'con', 1, seed * 7919).target]++;
    return hits;
  };
  g.state.lives.p2 = 1;
  const weak = count();
  assert.ok(weak.p2 > 300 && weak.p1 > 0 && weak.con === 0, JSON.stringify(weak));
  g.state.lives.p2 = 3;
  g.state.lives.p1 = 4;
  const even = count();
  assert.ok(even.p1 > 130 && even.p2 > 130, JSON.stringify(even));
});

test('co-op: a passenger pours the thermos for a hurt partner and aims a sure live shell at the Conductor', () => {
  const g = rig(['live'], { mode: 'coop' });
  g.state.bag.p1 = ['thermos'];
  g.state.lives.p2 = 1;
  assert.deepEqual(think(g, 'p1'), { type: 'use', index: 0, target: 'p2' });
  g.state.bag.p1 = [];
  g.state.rack = [null, null, null, null];
  g.state.liveLeft = g.state.loadSize;
  g.state.blankLeft = 0;
  assert.deepEqual(think(g, 'p1'), shoot('con'));
});

test('always returns a member of legal, whatever it is handed', () => {
  const legal = [shoot('con'), shoot('p1')];
  assert.ok(legal.includes(chooseAction({}, legal, { seat: 'con', skill: 1, rng: lcg(11) })));
  assert.ok(legal.includes(chooseAction(null, legal, {})));
  assert.ok(legal.includes(chooseAction(undefined, legal)));
  const g = createGame({ seed: 5 });
  g.start();
  const a = chooseAction(g.view('p1'), g.legal('p1'));
  assert.ok(g.legal('p1').some((b) => JSON.stringify(a) === JSON.stringify(b)));
});

test('does not cheat: identical views give identical choices', () => {
  const g = setup(['blank']);
  const view = g.view('con');
  const pick = (v) => chooseAction(v, g.legal('con'), { seat: 'con', skill: 0.5, rng: lcg(3) });
  assert.deepEqual(pick(view), pick(JSON.parse(JSON.stringify(view))));
});
