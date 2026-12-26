// Who sits where, and where everything lies on the table. Positions only: director.js moves things about.
import * as THREE from 'three';
import { TABLE_Y, tableFor } from './table.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const T = (x, z, lift = 0) => V(x, TABLE_Y + lift, z);

// Where everything sits, relative to the local player: near = you, far = across, left = the seat at the
// side (co-op partner), right = the fourth seat of Full Carriage, and four more chairs between them for a
// table of up to eight. Tall screens pull the outer things in. Clockwise from the local seat.
export const ROLES = ['near', 'left', 'left2', 'farLeft', 'far', 'farRight', 'right2', 'right'];
export const OTHERS = ROLES.slice(1);
export const SIDE = new Set(['left', 'left2', 'right', 'right2']);
export const hand = (role) => (/left/i.test(role) ? 1 : /right/i.test(role) ? -1 : 0); // 1: on your left
// the chairs taken in Full Carriage, by how many others there are
const CHAIRS = [
  [], ['far'], ['left', 'right'], ['left', 'far', 'right'], ['left', 'farLeft', 'farRight', 'right'],
  ['left', 'farLeft', 'far', 'farRight', 'right'], ['left', 'left2', 'farLeft', 'farRight', 'right2', 'right'], OTHERS,
];
export const seatNo = (seat) => Math.max(0, Number(seat?.[1]) - 1 || 0);

// Five or more sit one to a side of a hexagon or an octagon. Everything of theirs lies along that side.
function crowdPlaces(L, shape, others) {
  const out = { angle: {}, case: {}, tickets: {}, ticketYaw: {}, fare: {}, who: {} };
  const a = shape.reach, step = (Math.PI * 2) / shape.sides;
  // `r` out from the middle toward the side, `s` along it (rising toward your left hand as you sit there)
  const at = (turn, r, s, lift = 0) => T(Math.sin(turn) * r + Math.cos(turn) * s, Math.cos(turn) * r - Math.sin(turn) * s, lift);
  const sides = shape.sides === 6 ? { left: 1, farLeft: 2, far: 3 } : { left: 1, left2: 2, farLeft: 3, far: 4 };
  for (const role of CHAIRS[others]) {
    const way = hand(role) || 1; // 1 on your left
    const left = role.replace(/[rR]ight/, (w) => (w[0] === 'R' ? 'Left' : 'left'));
    const turn = -way * sides[left] * step;
    out.angle[role] = turn;
    out.case[role] = (i) => at(turn, a - 0.115, (i - 1.5) * 0.071, 0.012);
    out.tickets[role] = at(turn, a - 0.255, way * 0.01);
    out.fare[role] = at(turn, a - 0.215, -way * 0.155);
    // the tickets turn their faces to you as far as they can
    out.ticketYaw[role] = way * { 1: -0.6, 2: 0.8, 3: 0.7, 4: 0 }[shape.sides === 6 && sides[left] > 1 ? sides[left] + 1 : sides[left]];
    const out2 = a + (role === 'far' ? 0.44 : 0.37), x = Math.sin(turn) * out2, z = Math.cos(turn) * out2;
    // tall screens are narrow: the side chairs slide in and back a little
    out.who[role] = { pos: V(x * L(1, 0.93), 0, z - L(0, role === 'far' ? 0 : 0.1)), yaw: way * (Math.PI - sides[left] * step) * 0.86 };
  }
  // you have a whole side to yourself
  const z = a - 0.13, tight = shape.sides === 8;
  out.case.near = (i) => T((i - 1.5) * (tight ? 0.112 : 0.13), z, 0.012);
  out.tickets.near = T(tight ? -0.13 : -0.17, a - 0.27);
  out.ticketYaw.near = 0.08;
  out.fare.near = T(tight ? 0.259 : 0.292, z + 0.005);
  out.who.host = { pos: V(others % 2 ? L(0.36, 0.26) : 0, 0, L(-2.05, -2.35)), yaw: -0.1 };
  return out;
}

export function layoutFor(p, mode = 'solo', others = 3) {
  const L = (a, b) => THREE.MathUtils.lerp(a, b, p);
  const last = mode === 'last', coop = mode === 'coop';
  const sideCase = (s) => (i) => T(s * L(0.55, 0.44), (i - 1.5) * L(0.11, 0.105) - 0.05, 0.012);
  const crowd = last && others > 3;
  const shape = tableFor(others + 1);
  const layout = {
    shape,
    angle: { near: 0, far: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 }, // the way each side faces
    small: crowd ? 0.66 : 1, // how big the others' things are
    gun: T(0, L(0.02, 0.0), 0.022),
    // twelve to a load: two rows of six
    spent: (i) => T((i % 6 - 2.5) * L(0.082, 0.074), (i < 6 ? L(0.15, 0.13) : L(0.255, 0.235))),
    // with someone sitting on the right, the rack moves to the middle, behind the gun
    rack: last ? (i) => T((i - 1.5) * L(0.14, 0.125), L(-0.175, -0.16), 0.045)
      : (i) => T(L(0.54, 0.43), (i - 1.5) * L(0.14, 0.13) - 0.04, 0.045),
    case: {
      near: (i) => T((i - 1.5) * L(0.138, 0.12), L(0.45, 0.47), 0.012),
      far: (i) => T((i - 1.5) * L(0.12, 0.11), L(-0.38, -0.39), 0.012),
      left: sideCase(-1),
      right: sideCase(1),
    },
    tickets: {
      near: T(L(-0.46, -0.31), L(0.36, 0.31)), far: T(L(0.45, 0.3), L(-0.42, -0.29)),
      left: T(L(-0.49, -0.33), L(-0.43, -0.28)), right: T(L(0.485, 0.36), L(0.27, 0.2)),
    },
    ticketYaw: { near: L(0.18, 0.1), far: -0.12, left: 0.55, right: -0.5 },
    fare: {
      near: last ? T(L(0.32, 0.2), L(0.46, 0.31)) : T(L(0.46, 0.2), L(0.3, 0.31)), far: T(L(-0.4, -0.2), L(-0.34, -0.29)),
      left: T(L(-0.57, -0.45), L(0.2, 0.2)), right: T(L(0.55, 0.45), L(-0.33, -0.3)),
    },
    self: crowd ? T(shape.sides === 8 ? 0.16 : 0.2, shape.reach - 0.27) : last ? T(L(0.48, 0.35), L(0.48, 0.32)) : T(L(0.45, 0.35), L(0.47, 0.32)),
    charge: crowd ? T(0, L(-0.32, -0.3)) : last ? T(L(0.39, 0.3), L(-0.29, -0.3)) : T(0, L(-0.17, -0.15)),
    who: {
      far: { pos: V(coop ? L(0, 0.16) : 0, 0, L(-1.12, last ? -1.3 : -1.08)), yaw: 0 },
      left: { pos: V(L(-1.02, last ? -0.62 : -0.58), 0, L(-0.22, -0.6)), yaw: L(Math.PI * 0.42, 0.9) },
      right: { pos: V(L(1.02, 0.62), 0, L(-0.22, -0.6)), yaw: -L(Math.PI * 0.42, 0.9) },
      host: { pos: V(L(0.5, 0.3), 0, L(-2.0, -2.3)), yaw: -0.1 },
    },
  };
  if (crowd) for (const [part, places] of Object.entries(crowdPlaces(L, shape, others))) Object.assign(layout[part], places);
  return layout;
}

export const rolesFor = (mode, mine, seats) => {
  const none = { ...Object.fromEntries(ROLES.map((r) => [r, null])), near: mine };
  if (mode === 'last') {
    const all = seats?.length > 1 ? seats : ['p1', 'p2', 'p3', 'p4'];
    const at = Math.max(0, all.indexOf(mine));
    CHAIRS[all.length - 1].forEach((role, k) => { none[role] = all[(at + k + 1) % all.length]; });
    return none;
  }
  const other = mine === 'p2' ? 'p1' : 'p2';
  if (mode === 'duel') return { ...none, far: other };
  if (mode === 'coop') return { ...none, far: 'con', left: other };
  return { ...none, far: 'con' };
};
