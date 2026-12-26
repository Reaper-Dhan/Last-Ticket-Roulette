import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TABLES, tableFor } from '../src/scene/table.js';
import { layoutFor, rolesFor, OTHERS } from '../src/scene/layout.js';

const SEATS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
const SCREENS = [0, 0.5, 1]; // wide, square, tall

test('a square seats up to four, a hexagon six, an octagon eight', () => {
  assert.deepEqual([2, 3, 4, 5, 6, 7, 8].map((n) => tableFor(n).sides), [4, 4, 4, 6, 6, 8, 8]);
  for (const mode of ['solo', 'duel', 'coop']) assert.equal(layoutFor(0, mode, mode === 'coop' ? 2 : 1).shape.sides, 4);
});

test('the shapes know their own edges', () => {
  for (const t of Object.values(TABLES)) {
    assert.ok(t.holds(0, t.reach - 0.001) && !t.holds(0, t.reach + 0.001)); // a flat side toward you
    const a = Math.PI / t.sides, [x, z] = [Math.sin(a), Math.cos(a)];
    assert.ok(t.holds(x * (t.corner - 0.001), z * (t.corner - 0.001)) && !t.holds(x * (t.corner + 0.001), z * (t.corner + 0.001)));
    const k = t.keep(3, 1, 0.1);
    assert.ok(t.holds(k.x, k.z, 0.0999) && !t.holds(k.x, k.z, 0.101));
    assert.ok(Math.abs(k.x / k.z - 3) < 1e-9);
    assert.deepEqual(t.keep(0.1, -0.1, 0.1), { x: 0.1, z: -0.1 });
  }
});

test('with five or more, everyone has a side of their own', () => {
  for (const n of [5, 6, 7, 8]) for (const p of SCREENS) {
    const L = layoutFor(p, 'last', n - 1), roles = rolesFor('last', 'p1', SEATS.slice(0, n));
    const taken = [L.shape.nearest(0, 1).n];
    for (const role of OTHERS.filter((r) => roles[r])) {
      const { pos } = L.who[role], tray = L.case[role](1).lerp(L.case[role](2), 0.5);
      const mine = L.shape.nearest(tray.x, tray.z).n;
      assert.equal(L.shape.nearest(pos.x, pos.z).n, mine, `${n} seats, ${role}: the chair is not at its own tray`);
      assert.ok(!L.shape.holds(pos.x, pos.z, -0.2), `${role} sits in the table`);
      taken.push(mine);
    }
    assert.equal(new Set(taken).size, n);
  }
});

// footprints on the table, as rectangles: middle, half length, half width, turn
function footprints(L, roles) {
  const list = [];
  const add = (name, at, w, d, turn = 0) => list.push({ name, x: at.x, z: at.z, w, d, turn });
  for (const role of ['near', ...OTHERS].filter((r) => roles[r])) {
    const k = role === 'near' ? 1 : L.small, a = L.case[role](0), b = L.case[role](3);
    add(`${role} tray`, a.clone().lerp(b, 0.5), a.distanceTo(b) / 2 + 0.0625 * k, 0.059 * k, L.angle[role]);
    add(`${role} tickets`, L.tickets[role], 0.165 * k, 0.012 * k, L.ticketYaw[role]);
    add(`${role} coins`, L.fare[role].clone().setX(L.fare[role].x + 0.024 * k), 0.045 * k, 0.026 * k);
  }
  add('self', L.self, 0.055, 0.055);
  add('rack', L.rack(1).lerp(L.rack(2), 0.5), L.rack(0).distanceTo(L.rack(3)) / 2 + 0.061, 0.061);
  add('gun', L.gun, 0.25, 0.03);
  for (let i = 0; i < 12; i++) add(`shell ${i}`, L.spent(i), 0.014, 0.014);
  return list;
}
const corners = ({ x, z, w, d, turn }) => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [
  x + Math.cos(turn) * a * w + Math.sin(turn) * b * d, z - Math.sin(turn) * a * w + Math.cos(turn) * b * d]);
const apart = (a, b) => [a, b].some(({ turn }) => [[Math.cos(turn), -Math.sin(turn)], [Math.sin(turn), Math.cos(turn)]].some(([x, z]) => {
  const span = (r) => corners(r).map((c) => c[0] * x + c[1] * z);
  const p = span(a), q = span(b);
  return Math.max(...p) <= Math.min(...q) || Math.max(...q) <= Math.min(...p);
}));

test('nothing hangs over the edge or lies on something else, at any size of table', () => {
  const wrong = [];
  for (let n = 2; n <= 8; n++) for (const p of SCREENS) {
    const L = layoutFor(p, 'last', n - 1), list = footprints(L, rolesFor('last', 'p1', SEATS.slice(0, n)));
    for (const r of list) if (!corners(r).every(([x, z]) => L.shape.holds(x, z))) wrong.push(`${n} seats, screen ${p}: ${r.name} over the edge`);
    if (n > 4) list.forEach((a, i) => list.slice(i + 1).forEach((b) => { if (!apart(a, b)) wrong.push(`${n} seats, screen ${p}: ${a.name} on ${b.name}`); }));
  }
  assert.deepEqual(wrong, []);
});
