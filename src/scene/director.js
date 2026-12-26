// Table layout and choreography. Keeps its own picture of the table (`v`), moved
// forward one event at a time, because `view` already holds the end of the action.
import { createBlood } from './blood.js';
import * as THREE from 'three';
import { createConductor } from './conductor.js';
import { createPassenger } from './passenger.js';
import { HUMANS, human, awaited, loadHumans } from './human.js';
import { createShotgun, createShell, createItem, createTickets } from './props.js';
import { ease, canvasTexture, KIND_COLOR } from './fx.js';
import { TABLE_Y } from './world.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const T = (x, z, lift = 0) => V(x, TABLE_Y + lift, z);
const clamp = THREE.MathUtils.clamp;
const UP = V(0, 1, 0);

const GUN_SCALE = 0.8;
const GUN_MID = 0.146;                              // gun origin is the grip; its middle is this far up the barrel
const MUZZLE = (0.622 - GUN_MID) * GUN_SCALE;       // muzzle, from the middle

// Where everything sits, relative to the local player: near = you, far = across, left = the seat at the
// side (co-op partner), right = the fourth seat of Last Ticket, and four more chairs between them for a
// table of up to eight. Tall screens pull the outer things in. Clockwise from the local seat.
const ROLES = ['near', 'left', 'left2', 'farLeft', 'far', 'farRight', 'right2', 'right'];
const OTHERS = ROLES.slice(1);
const SIDE = new Set(['left', 'left2', 'right', 'right2']);
const hand = (role) => (/left/i.test(role) ? 1 : /right/i.test(role) ? -1 : 0); // 1: on your left
// the chairs taken in Last Ticket, by how many others there are
const CHAIRS = [
  [], ['far'], ['left', 'right'], ['left', 'far', 'right'], ['left', 'farLeft', 'farRight', 'right'],
  ['left', 'farLeft', 'far', 'farRight', 'right'], ['left', 'left2', 'farLeft', 'farRight', 'right2', 'right'], OTHERS,
];
const seatNo = (seat) => Math.max(0, Number(seat?.[1]) - 1 || 0);

// More than three others: smaller places, closer together. Mirrored, so only the left is written down.
function crowdPlaces(L, others) {
  const two = others > 5, mid = others % 2 === 1; // two to a side; one straight across
  const chairs = {
    left: two ? [L(1.02, 0.74), L(0.06, -0.3)] : [L(1.02, 0.72), L(-0.22, -0.5)],
    left2: [L(1.02, 0.82), L(-0.6, -0.92)],
    farLeft: [mid ? L(0.62, 0.46) : L(0.38, 0.3), L(-1.14, -1.45)],
    far: [0, L(-1.2, -1.55)],
  };
  const rows = { left: two ? 0.1 : -0.16, left2: -0.38, farLeft: mid ? 0.4 : 0.22, far: 0 };
  const edge = L(0.575, 0.52);
  const out = { case: {}, tickets: {}, ticketYaw: {}, fare: {}, who: {} };
  for (const role of OTHERS) {
    const left = role.replace(/[rR]ight/, (w) => (w[0] === 'R' ? 'Left' : 'left')), s = -(hand(role) || 1), side = SIDE.has(role);
    const row = rows[left], [x, z] = chairs[left];
    out.case[role] = (i) => (side ? T(s * edge, row + (i - 1.5) * 0.066, 0.012) : T(s * row + (i - 1.5) * 0.066, -0.53, 0.012));
    out.tickets[role] = side ? T(s * (edge - 0.12), row) : T(s * row, -0.43);
    out.ticketYaw[role] = side ? -s * 0.55 : -s * row * 0.5;
    out.fare[role] = side ? T(s * (edge - 0.12), row + 0.12) : T(s * row + 0.12, -0.43);
    out.who[role] = { pos: V(s * x, 0, z), yaw: Math.atan2(-s * x, side ? 0.35 : 1.5) };
  }
  out.who.host = { pos: V(mid ? L(0.32, 0.24) : 0, 0, L(-2.05, -2.35)), yaw: -0.1 };
  return out;
}

function layoutFor(p, mode = 'solo', others = 3) {
  const L = (a, b) => THREE.MathUtils.lerp(a, b, p);
  const last = mode === 'last', coop = mode === 'coop';
  const sideCase = (s) => (i) => T(s * L(0.55, 0.44), (i - 1.5) * L(0.11, 0.105) - 0.05, 0.012);
  const crowd = last && others > 3;
  const layout = {
    small: crowd ? 0.62 : 1, // how big the others' things are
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
      left: T(L(-0.49, -0.33), L(-0.43, -0.28)), right: T(L(0.51, 0.36), L(0.27, 0.2)),
    },
    ticketYaw: { near: L(0.18, 0.1), far: -0.12, left: 0.55, right: -0.5 },
    fare: {
      near: last ? T(L(0.32, 0.2), L(0.46, 0.31)) : T(L(0.46, 0.2), L(0.3, 0.31)), far: T(L(-0.4, -0.2), L(-0.34, -0.29)),
      left: T(L(-0.57, -0.45), L(0.2, 0.2)), right: T(L(0.55, 0.45), L(-0.33, -0.3)),
    },
    self: last ? T(L(0.48, 0.35), L(0.48, 0.32)) : T(L(0.45, 0.35), L(0.47, 0.32)),
    charge: crowd ? T(0, L(-0.32, -0.3)) : last ? T(L(0.39, 0.3), L(-0.29, -0.3)) : T(0, L(-0.17, -0.15)),
    who: {
      far: { pos: V(coop ? L(0, 0.16) : 0, 0, L(-1.12, last ? -1.3 : -1.08)), yaw: 0 },
      left: { pos: V(L(-1.02, last ? -0.62 : -0.58), 0, L(-0.22, -0.6)), yaw: L(Math.PI * 0.42, 0.9) },
      right: { pos: V(L(1.02, 0.62), 0, L(-0.22, -0.6)), yaw: -L(Math.PI * 0.42, 0.9) },
      host: { pos: V(L(0.5, 0.3), 0, L(-2.0, -2.3)), yaw: -0.1 },
    },
  };
  if (crowd) for (const [part, places] of Object.entries(crowdPlaces(L, others))) Object.assign(layout[part], places);
  return layout;
}

const teamOf = (seat, mode) => (mode === 'last' ? 'ABCDEFGH'[seatNo(seat)] : mode === 'duel' ? (seat === 'p2' ? 'B' : 'A') : seat === 'con' ? 'B' : 'A');
const rolesFor = (mode, mine, seats) => {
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

const shadows = (obj) => obj.traverse((o) => {
  if (o.isMesh && !o.material?.transparent) { o.castShadow = true; o.receiveShadow = true; }
});

export function createDirector({ scene, world, fx, tweens, rig, onCue }) {
  const root = new THREE.Group();
  root.name = 'table';
  scene.add(root);

  let gen = 0, mode = 'title', reduced = false, portrait = 0;
  let gameMode = 'solo', mine = 'p1', roles = rolesFor('solo', 'p1');
  let L = layoutFor(0);
  let lastView = null;

  const roleOf = (seat) => ROLES.find((r) => roles[r] === seat) ?? 'far';
  const small = (role) => (role === 'near' ? 1 : L.small);
  const seatsNow = () => ROLES.map((r) => roles[r]).filter(Boolean);

  // ---------- set dressing ----------
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const brass = world.mats.brass, iron = world.mats.iron;
  const leather = std({ color: 0x3f1718, roughness: 0.55 });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const cornerBrass = std({ color: 0x8a6830, metalness: 0.6, roughness: 0.65 }); // dull, so it never outshines the pieces
  const slab = (parent, mat, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(box, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    m.castShadow = h > 0.02;
    parent.add(m);
    return m;
  };

  // a travelling case: leather tray, brass corners, four wells
  const wellGeo = new THREE.RingGeometry(0.038, 0.044, 28);
  const wellMat = new THREE.MeshBasicMaterial({ color: 0xb98a3e, transparent: true, opacity: 0.45, depthWrite: false });
  const caseTrays = {};
  for (const role of ROLES) {
    const g = new THREE.Group();
    const wells = [];
    slab(g, leather, 1, 0.011, 1, 0, 0.0055, 0).name = 'base';
    for (let i = 0; i < 4; i++) {
      const w = new THREE.Mesh(wellGeo, wellMat);
      w.rotation.x = -Math.PI / 2;
      root.add(w);
      wells.push(w);
    }
    for (let i = 0; i < 4; i++) slab(g, cornerBrass, 0.018, 0.015, 0.018, 0, 0.0075, 0).name = 'corner';
    root.add(g);
    caseTrays[role] = { g, wells };
  }
  // the rack: a stepped brass stand at the side
  const rackGroup = new THREE.Group();
  const rackPads = [];
  for (let i = 0; i < 4; i++) {
    const g = new THREE.Group();
    slab(g, iron, 0.112, 0.04, 0.112, 0, 0.02, 0);
    slab(g, brass, 0.122, 0.006, 0.122, 0, 0.042, 0);
    slab(g, leather, 0.098, 0.004, 0.098, 0, 0.046, 0);
    rackGroup.add(g);
    rackPads.push(g);
  }
  const railRod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.62, 8), brass);
  railRod.rotation.x = Math.PI / 2;
  rackGroup.add(railRod);
  root.add(rackGroup);

  // "turn it on yourself": an engraved brass plate with a hooked arrow
  const selfTex = canvasTexture(256, 256, (g) => {
    g.fillStyle = '#b98a3e'; g.beginPath(); g.arc(128, 128, 126, 0, 7); g.fill();
    g.strokeStyle = '#3a2418'; g.lineWidth = 7; g.beginPath(); g.arc(128, 128, 110, 0, 7); g.stroke();
    g.lineWidth = 19; g.lineCap = 'round'; g.strokeStyle = '#1b1210';
    g.beginPath(); g.moveTo(92, 88); g.lineTo(92, 96); g.arc(128, 96, 40, Math.PI, 0); g.lineTo(168, 130); g.arc(146, 130, 22, 0, Math.PI / 2); g.lineTo(104, 152); g.stroke();
    g.fillStyle = '#1b1210'; g.beginPath(); g.moveTo(74, 152); g.lineTo(112, 126); g.lineTo(112, 178); g.fill();
    g.font = 'bold 30px serif'; g.textAlign = 'center'; g.fillText('SELF', 128, 214);
  });
  const selfPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.068, 0.014, 32), [std({ color: 0x8a6830, metalness: 0.85, roughness: 0.4 }), std({ map: selfTex, metalness: 0.45, roughness: 0.45, emissive: 0x1a1206 }), iron]);
  selfPlate.castShadow = selfPlate.receiveShadow = true;
  root.add(selfPlate);

  // heat: three little coal sockets, lit ones say how much the next live shell takes
  const chargeGroup = new THREE.Group();
  const chargeCoals = [];
  const coalGeo = new THREE.IcosahedronGeometry(0.017, 0);
  slab(chargeGroup, iron, 0.17, 0.01, 0.052, 0, 0.005, 0);
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(coalGeo, std({ color: 0x141112, roughness: 0.8, flatShading: true }));
    m.position.set((i - 1) * 0.052, 0.022, 0);
    chargeGroup.add(m);
    chargeCoals.push(m);
  }
  root.add(chargeGroup);

  // fare: stacks of brass tokens
  const coinGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.0065, 18);
  const coinMat = std({ color: 0xd2a352, metalness: 0.9, roughness: 0.3 });
  const coins = {};
  for (const role of ROLES) {
    coins[role] = Array.from({ length: 9 }, (_, i) => {
      const m = new THREE.Mesh(coinGeo, coinMat);
      m.userData.at = V(i > 4 ? 0.048 : 0, 0.0035 + (i % 5) * 0.0068, i > 4 ? 0.012 : 0);
      m.castShadow = true;
      root.add(m);
      return m;
    });
  }

  // soft pool under whoever's turn it is
  const flat = (tex, color, w, h, opacity, additive = true) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, opacity, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
    m.rotation.x = -Math.PI / 2;
    m.scale.set(w, h, 1);
    m.renderOrder = 2;
    root.add(m);
    return m;
  };
  const turnPool = flat(fx.glow, 0xe6a23a, 0.8, 0.3, 0);

  // badge and silence markers
  const badgeMarks = {}, hushMarks = {};
  const crossTex = canvasTexture(128, 128, (g) => {
    g.lineCap = 'round';
    for (const [c, w] of [['#0c0d10', 30], ['#d8382b', 18]]) {
      g.strokeStyle = c; g.lineWidth = w;
      g.beginPath(); g.moveTo(24, 24); g.lineTo(104, 104); g.moveTo(104, 24); g.lineTo(24, 104); g.stroke();
    }
  });
  for (const role of ROLES) {
    const b = createItem(THREE, 'badge');
    b.scale.setScalar(0.45);
    root.add(b);
    badgeMarks[role] = b;
    hushMarks[role] = flat(crossTex, 0xffffff, 0.12, 0.12, 0.95, false);
  }
  // a little darkness over the seats of the dead
  const SHROUD = 0.3;
  const shrouds = {};
  for (const role of OTHERS) {
    const s = fx.sprite(fx.glow, 0x000000, 1.5, false);
    s.material.opacity = 0;
    s.material.depthTest = false;
    s.renderOrder = 1;
    root.add(s);
    shrouds[role] = s;
  }

  // ---------- the gun ----------
  const gunModel = createShotgun(THREE);
  const gun = new THREE.Group(), gunRoll = new THREE.Group();
  gunModel.scale.setScalar(GUN_SCALE);
  gunModel.position.z = -GUN_MID * GUN_SCALE;
  gunRoll.add(gunModel);
  gun.add(gunRoll);
  root.add(gun);
  const gunData = gunModel.userData;
  const cue = (name, opts) => { try { onCue?.(name, opts); } catch (err) { console.warn('cue', name, err); } };
  const safely = (fn) => { try { return Promise.resolve(fn()).catch(() => {}); } catch (err) { console.warn(err); return Promise.resolve(); } };
  const cycleGun = () => Promise.race([safely(() => gunData.cycle?.()), tweens.wait(0.62)]);

  const quatLook = (dir) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(dir, V(0, 0, 0), UP));
  const restYaw = () => Math.PI / 2; // barrel to the right, stock to the left
  let held = false, restAim = 0;
  function restPose() {
    return { pos: L.gun.clone(), quat: new THREE.Quaternion().setFromAxisAngle(UP, restYaw() + restAim), roll: Math.PI / 2 };
  }
  function setPose(p) {
    gun.scale.setScalar(1);
    gun.position.copy(p.pos);
    gun.quaternion.copy(p.quat);
    gunRoll.rotation.z = p.roll;
  }
  // While a character has the gun it follows their hand: the grip is its origin, +Z the barrel.
  let follow = null; // { role, k, from: {pos, quat, roll} }
  const hp = new THREE.Vector3(), hq = new THREE.Quaternion();
  function applyFollow() {
    const c = follow && chars[follow.role];
    if (!c) return;
    c.holder.updateMatrixWorld(true);
    c.model.handAnchor.getWorldPosition(hp);
    c.model.handAnchor.getWorldQuaternion(hq);
    const size = THREE.MathUtils.lerp(GUN_SCALE, 1, follow.k);
    hp.add(V(0, 0, GUN_MID * size).applyQuaternion(hq));
    gun.scale.setScalar(size / GUN_SCALE);
    gun.position.lerpVectors(follow.from.pos, hp, follow.k);
    gun.position.y += Math.sin(follow.k * Math.PI) * 0.08;
    gun.quaternion.slerpQuaternions(follow.from.quat, hq, follow.k);
    gunRoll.rotation.z = follow.from.roll * (1 - follow.k);
  }
  // turn and lean the shooter toward the target, and tell the rig where to point
  function applyAim(role) {
    const c = chars[role];
    if (!c?.aim) return;
    const w = L.who[role], { target, self } = c.aim, crowd = L.small < 1;
    const to = self ? null : (roleOf(target) === 'near' ? rig.camera().clone() : headOf(target).add(V(0, -0.12, 0)));
    c.holder.position.copy(w.pos);
    let yaw = w.yaw;
    if (to) {
      const d = to.clone().sub(w.pos).setY(0);
      // lean in, but across a short gap draw back, or the muzzle would pass through them
      const reach = roleOf(target) === 'near' ? (SIDE.has(role) ? 0.3 : 0.55) : Math.min(0.08, d.length() - (crowd ? 1.12 : 1.32));
      d.normalize();
      c.holder.position.addScaledVector(d, reach * c.lunge);
      yaw += (Math.atan2(d.x, d.z) - w.yaw) * c.lunge;
    }
    c.holder.rotation.y = yaw;
    c.holder.updateMatrixWorld(true);
    if (to) c.model.group.userData.setAimTarget?.(to);
  }

  // Your own body, only there while you hold the gun: it hangs from the camera, headless, and looks
  // straight at the target, so the gun sits in view the same way whatever the screen or the seat.
  const EYE = V(0, 0.115, 0.075); // from the head bone to between the eyes
  const FACE_ON = { shoot: V(0.035, -0.055, 0.1), self: V(0, 0, 0.13) }; // body relative to the eye: +x left, +z ahead
  const SELF_REACH = 0.16;
  const meAt = V(0, 0, 0), meM = new THREE.Matrix4(), meV = V(0, 0, 0);
  function buildMe() {
    const variant = gameMode === 'last' ? seatNo(mine) : mine === 'p2' ? 1 : 0;
    if (chars.near?.variant === variant || chars.near?.dead || !human(HUMANS[variant])) return;
    if (chars.near) { root.remove(chars.near.holder); delete chars.near; }
    buildChar('near', 'passenger', variant);
    const c = chars.near, body = c?.model.group.userData.body;
    if (!body) { if (c) { root.remove(c.holder); delete chars.near; } return; }
    body.bones.head.scale.setScalar(1e-4);
    // turned on yourself, the barrel comes up out of your lap and stops just under your eyes
    body.muzzleAt = body.head.position.clone().add(EYE).sub(FACE_ON.self).add(V(-0.05, -0.2, 0.3));
    c.model.group.userData.selfGrip.splice(0, 3, body.muzzleAt.x - 0.24, body.muzzleAt.y - 0.42, body.muzzleAt.z + 0.36);
    c.model.group.traverse((o) => { o.castShadow = false; });
    c.holder.position.set(0, -8, 0); // out of sight, but drawn once so the first shot does not stall
    c.warm = 4;
  }
  // Dead: your whole body, in your own seat, for the camera that has just left it.
  const MY_SEAT = V(0, 0, 1.13);
  const chair = new THREE.Group(); // only ever seen from outside
  chair.position.set(0, 0, 1.2);
  chair.visible = false;
  root.add(chair);
  slab(chair, leather, 0.46, 0.06, 0.44, 0, 0.4, 0);
  slab(chair, world.mats.walnut ?? leather, 0.5, 0.05, 0.48, 0, 0.35, 0);
  slab(chair, leather, 0.42, 0.34, 0.05, 0, 0.86, 0.23);
  for (const x of [-0.22, 0.22]) {
    slab(chair, world.mats.walnut ?? leather, 0.045, 1.08, 0.045, x, 0.54, 0.24);
    slab(chair, world.mats.walnut ?? leather, 0.045, 0.36, 0.045, x, 0.18, -0.2);
  }
  function layMe(at = 'fall') {
    const c = chars.near;
    if (!c) return false;
    c.aim = null;
    c.dead = true;
    chair.visible = true;
    c.model.group.userData.body.bones.head.scale.setScalar(1);
    c.model.group.traverse((o) => { o.castShadow = true; });
    c.model.group.userData.setFall('forward');
    if (at) safely(() => c.model.play(at));
    applyMe();
    return true;
  }
  function raiseMe() {
    const c = chars.near;
    chair.visible = false;
    if (!c?.dead) return;
    c.dead = false;
    c.model.group.userData.body.bones.head.scale.setScalar(1e-4);
    c.model.group.traverse((o) => { o.castShadow = false; });
    safely(() => c.model.play('idle'));
  }
  function applyMe() {
    const c = chars.near;
    if (!c) return;
    if (c.dead) {
      c.holder.visible = true;
      c.holder.position.copy(MY_SEAT);
      c.holder.rotation.set(0, Math.PI, 0);
      c.holder.updateMatrixWorld(true);
      return;
    }
    if (!c.aim) { c.holder.visible = c.warm-- > 0; if (c.holder.visible) c.holder.position.set(0, -8, 0); return; }
    c.holder.visible = true;
    const { target, self } = c.aim, cam = rig.camera(), body = c.model.group.userData.body;
    const to = self ? c.aim.ahead.clone().add(cam) : headOf(target).add(V(0, -0.1, 0));
    c.holder.quaternion.setFromRotationMatrix(meM.lookAt(to, cam, UP)); // +Z to the target
    meAt.copy(body.head.position).add(EYE).sub(self ? FACE_ON.self : FACE_ON.shoot);
    body.gun.reach = self ? SELF_REACH : 0; // a hand on the barrel where you can see it
    c.holder.position.copy(cam).sub(meAt.applyQuaternion(c.holder.quaternion));
    c.holder.updateMatrixWorld(true);
    if (!self) c.model.group.userData.setAimTarget(to);
  }

  function moveGun(pose, dur, { lift = 0, curve = ease.inOut } = {}) {
    const from = gun.position.clone(), q = gun.quaternion.clone(), r = gunRoll.rotation.z;
    return tweens.run(dur, (k, raw) => {
      gun.position.lerpVectors(from, pose.pos, k);
      gun.position.y += Math.sin(clamp(raw, 0, 1) * Math.PI) * lift;
      gun.quaternion.slerpQuaternions(q, pose.quat, k);
      gunRoll.rotation.z = THREE.MathUtils.lerp(r, pose.roll, k);
    }, curve);
  }

  // ---------- characters ----------
  // Real figures replace the drawn ones as they arrive, but never under someone holding the gun.
  let stale = false;
  const chars = {}; // role -> { model, holder, head, key }
  function buildChar(role, kind, variant) {
    const key = `${kind}${variant}${human(kind === 'conductor' ? kind : HUMANS[variant]) ? ' real' : ''}`;
    if (chars[role]?.key === key) return;
    if (chars[role]) { root.remove(chars[role].holder); delete chars[role]; }
    if (!kind) return;
    let model;
    try {
      if (kind === 'conductor') model = createConductor(THREE, variant ? { standing: true } : undefined);
      else {
        try { model = createPassenger(THREE, { variant }); } catch { model = createPassenger(THREE, { variant: variant % 2 }); }
      }
    } catch (err) {
      console.warn('scene: character failed', err);
      return;
    }
    const holder = new THREE.Group();
    holder.visible = !awaited(kind === 'conductor' ? kind : HUMANS[variant]);
    holder.add(model.group);
    root.add(holder);
    shadows(model.group);
    if (role !== 'host') model.group.userData.setTableHeight?.(TABLE_Y);
    chars[role] = { model, holder, key, kind, variant, head: V(0, 1.4, -1), mood: '', lunge: 0, aim: null };
  }
  function placeChars() {
    for (const role of OTHERS) {
      const c = chars[role];
      if (!c) continue;
      const w = L.who[role];
      if (c.model.group.userData.body) c.model.group.userData.body.gun.kick = 0;
      c.holder.position.copy(w.pos);
      c.holder.rotation.y = w.yaw;
      c.lunge = 0; c.aim = null;
      c.holder.updateMatrixWorld(true);
      safely(() => c.model.update(0.016, 0));
      c.holder.updateMatrixWorld(true);
      if (c.model.headAnchor) c.model.headAnchor.getWorldPosition(c.head);
      else c.head.set(w.pos.x, 1.45, w.pos.z);
      const s = shrouds[role];
      s.position.set(c.head.x, c.head.y - 0.22, c.head.z + 0.12);
      hit.seat[role].position.set(c.head.x, c.head.y - 0.26, c.head.z);
      hit.seat[role].scale.x = L.small < 1 ? 0.75 : 1;
    }
    const h = chars.host;
    if (h) {
      h.holder.position.copy(L.who.host.pos);
      h.holder.rotation.y = L.who.host.yaw;
    }
  }
  const pose_ = (role) => chars[role]?.model.group.userData.current?.();
  const act = (role, name) => {
    const c = chars[role];
    // the dead stay where they fell
    if (!c || (pose_(role) === 'fall' && (name === 'fall' || v.out[roles[role]]))) return;
    safely(() => c.model.play(name));
  };
  const setMood = (role, m) => { const c = chars[role]; if (c && c.mood !== m) { c.mood = m; safely(() => c.model.setMood?.(m)); } };

  // ---------- tickets ----------
  const tickets = {};
  function buildTickets(seat, max) {
    const role = roleOf(seat);
    let t = tickets[role];
    if (!t || t.max !== max) {
      if (t) root.remove(t.obj);
      const obj = createTickets(THREE, max);
      root.add(obj);
      obj.scale.setScalar(Math.min(1.1, 0.3 / (obj.userData.width ?? 0.3)) * small(role));
      t = tickets[role] = { obj, max };
    }
    t.obj.position.copy(L.tickets[role]);
    t.obj.rotation.y = L.ticketYaw[role];
    t.obj.visible = true;
    return t;
  }
  function setLives(seat, n, animate) {
    v.lives[seat] = n;
    const t = tickets[roleOf(seat)];
    return t ? safely(() => t.obj.userData.setLives(n, animate && !reduced)) : Promise.resolve();
  }

  // ---------- items ----------
  const sized = (id) => {
    const holder = new THREE.Group();
    const m = createItem(THREE, id);
    const b = new THREE.Box3().setFromObject(m);
    const s = b.getSize(new THREE.Vector3());
    const k = Math.min(0.14 / (s.y || 1), 0.1 / (Math.max(s.x, s.z) || 1), 1);
    m.scale.multiplyScalar(k);
    holder.add(m);
    holder.userData = { id, h: s.y * k };
    root.add(holder);
    return holder;
  };
  let rackObjs = [null, null, null, null];
  const bagObjs = Object.fromEntries(ROLES.map((r) => [r, []]));
  function ensure(current, id, pos, scale = 1) {
    if (!id) { if (current) root.remove(current); return null; }
    let o = current;
    if (o?.userData.id !== id) { if (o) root.remove(o); o = sized(id); }
    if (o.parent !== root) root.add(o);
    o.position.copy(pos);
    o.rotation.set(0, 0, 0);
    o.scale.setScalar(scale);
    return o;
  }

  // ---------- shells ----------
  const shellModel = (kind) => {
    const s = createShell(THREE, kind);
    shadows(s);
    return s;
  };
  const markPlane = (kind, size) => {
    const m = flat(fx.marks[kind], 0xffffff, size, size, 1, false);
    return m;
  };
  let spentObjs = [];
  function spentEntry(i, kind) {
    const p = L.spent(i);
    let e = spentObjs[i];
    if (e && e.kind === kind) {
      e.shell.position.copy(p); e.disc.position.set(p.x, TABLE_Y + 0.002, p.z + 0.052);
      return e;
    }
    dropSpent(i);
    const shell = shellModel(kind);
    shell.scale.setScalar(0.9);
    shell.position.copy(p);
    shell.rotation.set(0, 0, 0);
    root.add(shell);
    const disc = markPlane(kind, 0.055);
    disc.position.set(p.x, TABLE_Y + 0.002, p.z + 0.052);
    e = spentObjs[i] = { kind, shell, disc };
    return e;
  }
  function dropSpent(i) {
    const e = spentObjs[i];
    if (!e) return;
    root.remove(e.shell, e.disc);
    e.disc.material.dispose();
    spentObjs[i] = null;
  }
  const clearSpent = () => { for (let i = 0; i < spentObjs.length; i++) dropSpent(i); spentObjs = []; v.spent = []; };

  // what you have been told about shells still in the gun
  const knownMarks = [];
  function refreshMarks() {
    for (let i = 0; i < 12; i++) {
      const rel = i - v.index;
      const kind = rel >= 0 && i < v.size ? v.known[i] : null;
      let m = knownMarks[i];
      if (!kind) { if (m) m.visible = false; continue; }
      if (!m) { m = knownMarks[i] = fx.mark(kind); root.add(m); }
      m.material.map = fx.marks[kind];
      m.visible = !held;
      m.userData.rel = rel;
      m.position.set(L.gun.x - 0.04 + (rel && 0.036 + rel * 0.042), TABLE_Y + (rel ? 0.1 : 0.125), L.gun.z - 0.02);
      m.scale.setScalar(rel ? 0.046 : 0.085);
    }
  }

  // ---------- the visual model ----------
  const v = {
    size: 0, index: 0, known: [], spent: [], coal: false, damage: 1, turn: 'p1',
    rack: [null, null, null, null], bag: {}, lives: {}, max: {}, fare: {}, badge: {}, silenced: {}, out: {},
  };

  // What the title screen shows before there is a game.
  const demo = () => ({
    turn: mine, phase: 'play', seats: seatsNow(), damage: 2, heat: 3, coal: false, loadSize: 12, shellIndex: 2,
    rack: ['thermos', 'brake', 'whistle', 'fork'],
    bag: Object.fromEntries(seatsNow().map((s, i) => [s, i ? ['timetable', 'coal'] : ['points', 'badge', 'thermos']])),
    lives: Object.fromEntries(seatsNow().map((s) => [s, 3])), maxLives: Object.fromEntries(seatsNow().map((s) => [s, 3])),
    fare: Object.fromEntries(seatsNow().map((s) => [s, 4])), badge: {}, silenced: {}, known: Array(12).fill(null),
    spent: ['blank', 'live'],
  });

  function take(s) {
    v.turn = s.turn;
    v.size = s.loadSize ?? 0;
    v.index = s.shellIndex ?? 0;
    v.damage = s.damage || 1;
    v.coal = !!s.coal;
    v.rack = [0, 1, 2, 3].map((i) => s.rack?.[i] ?? null);
    for (const seat of seatsNow()) {
      v.bag[seat] = [...(s.bag?.[seat] ?? [])];
      v.max[seat] = s.maxLives?.[seat] || s.lives?.[seat] || 3;
      v.lives[seat] = s.lives?.[seat] ?? v.max[seat];
      v.fare[seat] = s.fare?.[seat] ?? 0;
      v.badge[seat] = !!s.badge?.[seat];
      v.silenced[seat] = !!s.silenced?.[seat];
      v.out[seat] = v.lives[seat] <= 0;
    }
    v.known = [...(s.known ?? v.known)];
    for (let i = 0; i < v.index; i++) v.spent[i] = s.spent?.[i] ?? s.known?.[i] ?? v.spent[i] ?? null;
    v.spent.length = v.index;
  }

  // Put every prop where the model says it is.
  function place() {
    for (const role of ROLES) {
      const seat = roles[role], tray = caseTrays[role];
      const on = !!seat;
      tray.g.visible = on;
      tray.wells.forEach((w) => { w.visible = on; });
      badgeMarks[role].visible = on && !!v.badge[seat];
      hushMarks[role].visible = on && !!v.silenced[seat];
      for (const c of coins[role]) c.visible = false;
      if (tickets[role] && !on) tickets[role].obj.visible = false;
      if (!on) { bagObjs[role].forEach((o) => o && root.remove(o)); bagObjs[role] = []; continue; }
      const p0 = L.case[role](0), p3 = L.case[role](3);
      const along = SIDE.has(role);
      const k = small(role), wide = 0.118 * k;
      const len = (along ? p3.z - p0.z : p3.x - p0.x) + 0.125 * k;
      tray.g.position.set((p0.x + p3.x) / 2, TABLE_Y, (p0.z + p3.z) / 2);
      let corner = 0;
      for (const child of tray.g.children) {
        if (child.name === 'base') child.scale.set(along ? wide : len, 0.011, along ? len : wide);
        else {
          const w = along ? wide : len, d = along ? len : wide;
          child.scale.set(0.018 * k, 0.015, 0.018 * k);
          child.position.set((corner & 1 ? 1 : -1) * (w / 2 - 0.006), 0.008, (corner & 2 ? 1 : -1) * (d / 2 - 0.006));
          corner++;
        }
      }
      tray.wells.forEach((w, i) => { w.position.copy(L.case[role](i)).y += 0.0006; w.scale.setScalar(k); });
      const bag = v.bag[seat] ?? [];
      for (let i = 0; i < 4; i++) bagObjs[role][i] = ensure(bagObjs[role][i], bag[i] ?? null, L.case[role](i), k);
      buildTickets(seat, v.max[seat]);
      setLives(seat, v.lives[seat], false);
      coins[role].forEach((c, i) => {
        c.visible = i < (v.fare[seat] ?? 0);
        c.scale.setScalar(k);
        c.position.copy(L.fare[role]).addScaledVector(c.userData.at, k);
      });
      badgeMarks[role].scale.setScalar(0.45 * k);
      badgeMarks[role].position.copy(L.tickets[role]).add(V((role === 'near' ? 0.17 : -0.17) * k, 0, 0.02));
      hushMarks[role].position.copy(tray.g.position).y += 0.09;
      if (role !== 'near') shrouds[role].material.opacity = v.out[seat] ? SHROUD : 0;
    }
    for (let i = 0; i < 4; i++) {
      const p = L.rack(i);
      rackPads[i].position.set(p.x, TABLE_Y, p.z);
      rackObjs[i] = ensure(rackObjs[i], v.rack[i], p.clone().add(V(0, 0.003, 0)));
    }
    const across = gameMode === 'last'; // the rack runs along x there
    railRod.rotation.set(across ? 0 : Math.PI / 2, 0, across ? Math.PI / 2 : 0);
    if (across) railRod.position.set(0, TABLE_Y + 0.05, L.rack(0).z - 0.075);
    else railRod.position.set(L.rack(0).x + 0.075, TABLE_Y + 0.05, (L.rack(0).z + L.rack(3).z) / 2);
    selfPlate.position.copy(L.self).y += 0.007;
    chargeGroup.position.copy(L.charge);
    setDamage(v.damage);
    for (let i = 0; i < Math.max(12, spentObjs.length); i++) {
      if (i < v.index && v.spent[i]) spentEntry(i, v.spent[i]);
      else dropSpent(i);
    }
    held = false;
    follow = null;
    settleMe();
    for (const role of OTHERS) {
      const c = chars[role], seat = roles[role];
      if (!c || !seat) continue;
      c.lunge = 0; c.aim = null;
      c.holder.position.copy(L.who[role].pos);
      c.holder.rotation.y = L.who[role].yaw;
      const now = pose_(role);
      const body = c.model.group.userData.body;
      if (v.out[seat]) { act(role, 'fall'); if (blood.enabled) body?.setBlood(SOAKED); }
      else if (v.lives[seat] >= v.max[seat]) body?.setBlood(0);
      else if (now === 'fall' || now === 'aim' || now === 'aimSelf') act(role, 'idle');
      // the lamp's glass carries the damage
      c.model.group.userData.setCrack?.(clamp(1 - v.lives[seat] / v.max[seat], 0, 1) * 0.9);
    }
    setPose(restPose());
    gun.visible = true;
    gunData.setCoal?.(v.coal);
    gunData.setHeat?.((v.damage - 1) / 2);
    refreshMarks();
  }

  function setDamage(d) {
    v.damage = d;
    chargeCoals.forEach((m, i) => {
      const on = i < d;
      m.material.emissive.setHex(on ? (i ? 0xd8382b : 0xc8641e) : 0x000000);
      m.material.emissiveIntensity = on ? 1.7 : 0;
      m.scale.setScalar(on ? 1.1 : 0.8);
    });
  }

  function sync(view) {
    gen++;
    tweens.cancelAll();
    fx.clear();
    hush(0);
    struck = null;
    if (chars.near) chars.near.aim = null;
    rig.turn(null);
    lastView = view ?? null;
    const real = view && !(mode === 'title');
    take(real ? view : demo());
    place();
    for (const role of OTHERS) if (chars[role]) setMood(role, moodFor(roles[role]));
  }

  const moodFor = (seat) => {
    const mineLeft = v.lives[roles.near] ?? 1, theirs = v.lives[seat] ?? 1;
    return theirs <= 1 ? 'angry' : theirs < mineLeft ? 'wary' : theirs > mineLeft ? 'pleased' : 'calm';
  };

  const layout = () => layoutFor(portrait, gameMode, seatsNow().length - 1);
  function setSeats({ mine: m = 'p1', mode: md = 'solo', seats = null } = {}) {
    gameMode = md;
    mine = m;
    wipe();
    roles = rolesFor(md, m, seats);
    L = layout();
    if (md === 'last') loadHumans(() => { stale = true; }, seatsNow().map((s) => HUMANS[seatNo(s)]));
    // a traveller keeps their face whichever chair you see them from
    const variant = (seat) => (md === 'last' ? seatNo(seat) : seat === 'p2' ? 1 : 0);
    for (const role of OTHERS) {
      const seat = roles[role];
      buildChar(role, !seat ? null : seat === 'con' ? 'conductor' : 'passenger', seat && seat !== 'con' ? variant(seat) : 0);
      hit.seat[role].visible = !!seat;
    }
    // in Last Ticket nobody plays him: he stands behind the far seat and officiates
    buildChar('host', md === 'last' ? 'conductor' : null, 1);
    buildMe();
    spectate(false);
    for (const role of ROLES) {
      if (tickets[role]) { root.remove(tickets[role].obj); delete tickets[role]; }
      bagObjs[role].forEach((o) => o && root.remove(o));
      bagObjs[role] = [];
    }
    for (const role of OTHERS) if (!roles[role]) shrouds[role].material.opacity = 0;
    placeChars();
    v.spent = []; v.known = [];
    sync(lastView);
  }

  function setPortrait(p) {
    if (Math.abs(p - portrait) < 0.01) return;
    portrait = p;
    L = layout();
    placeChars();
    sync(lastView);
  }

  // ---------- helpers ----------
  function hush(k) { world.mood.hush = k; rig.vignette(k); }
  // out in Last Ticket: you lean back and watch the rest, with a little of the colour gone
  let watching = false;
  function spectate(on) { watching = on; rig.spectate(on); }
  const restHush = () => (fallen ? 0 : v.out[mine] && !watching ? 0.85 : 0);

  // ---------- being hit ----------
  let struck = null; // the seat whose wound has already been shown, on the frame of the shot
  let fallen = false; // the camera has left you
  function getUp() {
    fallen = false;
    rig.outside(null);
    rig.blood(0, true);
    raiseMe();
  }
  // from across the table, on the side the shot did not come from
  function leaveBody(side = 1) {
    fallen = true;
    rig.outside(V(1.04 * side, 1.56, 0.3), V(-0.04 * side, 0.93, 0.98));
  }
  // the state after any animation: still in your seat, dead and watching, or dead and done
  function settleMe() {
    const dead = !!v.out[roles.near], on = lastView?.phase === 'play';
    spectate(dead && on);
    if (!dead) return getUp();
    if (!chars.near?.dead) layMe();
    if (blood.enabled) chars.near?.model.group.userData.body.setBlood(SOAKED);
    if (on) { fallen = false; rig.outside(null); rig.blood(0, true); } else if (chars.near && !fallen) leaveBody();
  }
  const SOAKED = 1.3; // the dead
  function wound(c, dies, dir, self, at) {
    // a second wound adds to the first
    c.wounds = (c.wounds ?? 0) + 1;
    c.model.group.userData.body?.setBlood(dies ? SOAKED : Math.min(1.25, 0.65 + c.wounds * 0.25), self);
    fx.smoke(at, { color: 0x6c0a07, n: dies ? 22 : 15, dur: 0.9, size: dies ? 0.52 : 0.36, spread: 0.34, rise: 0.14, dir, alpha: 0.55 });
    const back = V(-c.holder.position.x, 0, -c.holder.position.z).normalize(); // and toward the table
    const near = at.clone().addScaledVector(back, 0.14);
    // a fine fast spray, then the heavy drops that fall short
    blood.spray(at, dir, { n: dies ? 300 : 170, force: dies ? 3.4 : 2.7, spread: 0.6 });
    blood.spray(at, dir, { n: dies ? 60 : 28, force: 1.7, spread: 0.7, size: 0.012 });
    blood.spray(near, back, { n: dies ? 280 : 160, force: dies ? 2.3 : 1.9, spread: 0.7 });
    blood.spray(near, back, { n: dies ? 55 : 26, force: 1.2, spread: 0.7, size: 0.0115 });
    blood.splash(at, dir, world.solid, { n: dies ? 80 : 36, spread: dies ? 0.5 : 0.42, size: dies ? 0.12 : 0.085 });
    // the heart goes on for a while
    const g = gen, from = V(0, 0, 0), beats = dies ? 11 : 4;
    for (let i = 1; i <= beats; i++) {
      tweens.wait(0.1 + i * (dies ? 0.15 : 0.24)).then(() => {
        if (g !== gen) return;
        c.model.headAnchor.getWorldPosition(from).y -= self ? 0.12 : 0.22;
        const left = 1 - i / (beats + 1);
        blood.spray(from.addScaledVector(back, 0.12), back.clone().setY(0.35), { n: Math.round((dies ? 55 : 26) * left) + 4, force: (dies ? 1.6 : 1) * (0.4 + 0.6 * left), spread: 0.4, size: 0.0105 });
      });
    }
  }
  function bleedOut(c) {
    const g = gen;
    tweens.wait(0.62).then(() => {
      if (g !== gen) return;
      cue('collapse');
      world.kick(0.35);
      // it runs out over the edge of the table where they fell
      const p = c.holder.position, x = clamp(p.x, -0.48, 0.48), z = clamp(p.z, -0.44, 0.44);
      blood.pool(x, z, 0.82);
      blood.pool(x * 0.78 + Math.random() * 0.1, z * 0.72, 0.5);
      blood.pool(x * 0.9 - Math.random() * 0.14, z * 0.9, 0.36);
      blood.leak(p.x, p.z, 9);
    });
  }
  function wipe() {
    blood.clear();
    getUp();
    for (const c of Object.values(chars)) { c.wounds = 0; c.model.group.userData.body?.setBlood(0); }
  }
  /** The blow lands: `dir` is the way the shot was travelling. */
  function strike(seat, dies, dir, self) {
    const role = roleOf(seat);
    struck = seat;
    cue('strike', { dies });
    if (role === 'near') {
      rig.tint(0xb01208, 1);
      if (blood.enabled) rig.blood(dies ? 1 : 0.95);
      // yours lands on the cloth in front of you
      const at = rig.local(V(0, -0.34, -0.42));
      blood.spray(at, V(0, 0.1, -1), { n: 240, force: 1.7, spread: 0.75, size: 0.0055 });
      blood.spray(at, V(0, 0.05, -1), { n: 30, force: 1, spread: 0.8, size: 0.009 });
      if (dies) {
        // one blow behind your own eyes, then the camera is across the table, watching it happen to you
        const g = gen, from = Math.sign(dir.x) || 1; // away from the shooter's side
        fallen = true;
        tweens.wait(0.14).then(() => {
          if (g !== gen || !layMe()) return;
          const c = chars.near;
          rig.blood(0, true);
          hush(0);
          leaveBody(Math.abs(dir.x) > 0.3 ? from : 1);
          slow = reduced ? 1 : 0.55; // the first moment of it takes its time
          tweens.wait(0.5).then(() => { slow = 1; });
          if (blood.enabled) wound(c, true, self ? V(0, 0.5, 0.7) : V(dir.x * 0.6, 0.1, 1).normalize(), self, MY_SEAT.clone().add(V(0, self ? 1.2 : 1.06, -0.1)));
          bleedOut(c);
        });
      }
      return;
    }
    const c = chars[role];
    if (!c) return;
    act(role, dies ? 'fall' : 'hurt');
    const at = c.head.clone().add(V(0, self ? -0.12 : -0.3, 0)).addScaledVector(dir, -0.1);
    if (blood.enabled) {
      wound(c, dies, dir, self, at);
      if (!fallen) rig.blood(dies ? 0.42 : 0.26); // some of it reaches you
    }
    if (c.kind === 'conductor') { // the lens cracks
      const lens = c.head.clone().add(V(0, 0, 0.14));
      fx.scatter(lens, { n: 26, color: 0xb8cbd6, speed: 0.9, size: 0.008, dur: 0.9 });
      fx.smoke(lens, { n: 6, size: 0.14 });
    }
    if (dies) bleedOut(c);
  }
  let slow = 1;
  const blood = createBlood(root);
  const fadeHush = (to, dur) => { const from = world.mood.hush; return tweens.run(dur, (k) => hush(from + (to - from) * k)); };
  const move = (obj, to, dur, { lift = 0, curve = ease.inOut, onStep } = {}) => {
    const from = obj.position.clone(), end = to.clone();
    return tweens.run(dur, (k, raw) => {
      obj.position.lerpVectors(from, end, k);
      obj.position.y += Math.sin(clamp(raw, 0, 1) * Math.PI) * lift;
      onStep?.(k, raw);
    }, curve);
  };
  // roughly the chest and face of a seat
  const headOf = (seat) => (seat === roles.near ? rig.camera().clone() : (chars[roleOf(seat)]?.head.clone() ?? V(0, 1.4, -1)));
  const seatAnchor = (seat) => L.tickets[roleOf(seat)].clone().add(V(0, 0.09, 0));
  const muzzleWorld = () => gun.localToWorld(V(0, 0.056 * GUN_SCALE, MUZZLE));
  const barrelDir = () => V(0, 0, 1).applyQuaternion(gun.quaternion);

  // the gun held by `by`, turned on `target`
  function aimPose(by, target) {
    const br = roleOf(by), tr = roleOf(target);
    const self = by === target;
    let muzzle, dir;
    if (tr === 'near') {
      // straight down the barrel; turned on yourself it comes up from below, in camera space
      const cam = rig.camera().clone();
      if (self) muzzle = rig.local(V(0.035, -0.085, -0.44));
      else {
        muzzle = cam.clone().addScaledVector(headOf(by).add(V(0, -0.3, 0.3)).sub(cam).normalize(), 0.42);
        muzzle.y -= 0.022;
      }
      dir = cam.clone().add(V(0, -0.045, 0)).sub(muzzle).normalize();
    } else if (self) {
      // under the chin, pointing up
      const h = headOf(by);
      muzzle = h.clone().add(V(hand(br) * 0.16 || 0.07, -0.22, SIDE.has(br) ? 0.05 : 0.2));
      dir = h.clone().add(V(0, 0.06, 0)).sub(muzzle).normalize();
    } else {
      const t = headOf(target).add(V(0, -0.12, 0));
      if (br === 'near') muzzle = V(0.1, TABLE_Y + 0.47, portrait ? 0.3 : 0.36);
      else muzzle = headOf(by).add(V(hand(br) * 0.34 || 0.14, -0.4, SIDE.has(br) ? 0.1 : 0.45));
      dir = t.sub(muzzle).normalize();
    }
    return { pos: muzzle.clone().addScaledVector(dir, -MUZZLE), quat: quatLook(dir), roll: 0 };
  }

  function lookedAt(seat) {
    const role = roleOf(seat);
    const eye = fx.mark('unknown', 0.11);
    eye.position.copy(chars[role]?.head ?? V(0, 1.4, -1)).add(V(0.3, 0.08, 0.1));
    root.add(eye);
    return tweens.run(1.1, (_, k) => {
      eye.material.opacity = Math.min(1, Math.sin(k * Math.PI) * 2.2);
      eye.position.y += 0.0004;
    }, ease.linear).then(() => { root.remove(eye); eye.material.dispose(); });
  }

  async function ejectShell(kind, index, dur = 0.6) {
    const s = shellModel(kind);
    root.add(s);
    const from = gun.localToWorld(V(0.03, 0.06, -0.06));
    const to = L.spent(index);
    s.position.copy(from);
    await move(s, to, dur, { lift: 0.24, curve: ease.linear, onStep: (k) => { s.rotation.set((1 - k) * 9, (1 - k) * 3, (1 - k) * 6); s.scale.setScalar(1 - 0.1 * k); } });
    root.remove(s);
    v.spent[index] = kind;
    spentEntry(index, kind);
    fx.scatter(to.clone().add(V(0, 0.01, 0)), { n: 5, color: 0xd9a84e, dur: 0.3, speed: 0.3, size: 0.006, floor: TABLE_Y });
  }

  const BLACK = 2.25;
  function goDark(seat, view) {
    const role = roleOf(seat);
    v.out[seat] = true;
    if (role === 'near') {
      // the lights go out; whoever watches the rest does it from a little further back
      const on = view?.phase === 'play';
      return tweens.wait(1.1).then(() => (on ? fadeHush(BLACK, 0.7) : null)).then(() => {
        if (!on) return null;
        fallen = false;
        rig.outside(null);
        spectate(true);
        return fadeHush(0, 0.8);
      });
    }
    act(role, 'fall');
    const s = shrouds[role];
    return tweens.run(1.4, (k) => { s.material.opacity = SHROUD * k; });
  }

  // ---------- events ----------
  const handlers = {
    async roundStart(e) {
      clearSpent();
      wipe();
      spectate(false);
      v.known = []; v.size = 0; v.index = 0; v.damage = 1; v.coal = false;
      v.rack = [null, null, null, null];
      for (const seat of seatsNow()) {
        v.bag[seat] = []; v.badge[seat] = v.silenced[seat] = v.out[seat] = false;
        v.max[seat] = v.lives[seat] = e.lives?.[seat] ?? e.lives ?? 3;
        v.fare[seat] = 2;
      }
      hush(0);
      place();
      world.kick(0.25);
      for (const r of OTHERS) { act(r, r === 'far' ? 'greet' : 'idle'); setMood(r, 'calm'); }
      act('host', 'greet'); setMood('host', 'calm');
      for (const seat of seatsNow()) {
        setLives(seat, 0, false);
        setLives(seat, v.max[seat], true);
        fx.motes(world.lampPosition.clone(), seatAnchor(seat), 0xe4d8bd, 8, 0.9);
      }
      await tweens.wait(1.2);
    },

    async loaded(e, view, ok) {
      clearSpent();
      v.size = e.size; v.index = 0; v.known = Array(e.size).fill(null); v.coal = false;
      gunData.setCoal?.(false);
      v.rack = [0, 1, 2, 3].map((i) => e.rack?.[i] ?? v.rack[i]);
      refreshMarks();
      const fresh = v.rack.map((id, i) => (id && rackObjs[i]?.userData.id !== id ? i : -1)).filter((i) => i >= 0);
      for (let i = 0; i < 4; i++) rackObjs[i] = ensure(rackObjs[i], v.rack[i], L.rack(i).add(V(0, 0.003, 0)));
      fresh.forEach((i) => rackObjs[i].scale.setScalar(0.01));

      // show them, count them: live first, so the order says nothing
      const kinds = [...Array(e.live).fill('live'), ...Array(e.blank).fill('blank')];
      const gap = portrait > 0.5 ? 0.07 : 0.09;
      const row = kinds.map((kind, i) => {
        const g = new THREE.Group();
        const s = shellModel(kind);
        s.position.y = -0.055;
        s.scale.setScalar(1.1);
        const tag = fx.mark(kind, 0.05);
        tag.position.y = 0.068;
        g.add(s, tag);
        // live on the upper row, blanks on the lower
        const [at, of, up] = kind === 'live' ? [i, e.live, 0.2] : [i - e.live, e.blank, 0];
        g.position.set((at - (of - 1) / 2) * gap, TABLE_Y + 0.16 + up, L.gun.z + 0.1);
        g.visible = false;
        root.add(g);
        return { g, s, tag };
      });
      const cleanup = () => row.forEach((r) => { root.remove(r.g); r.tag.material.dispose(); });
      try {
        await tweens.run(0.75, (_, k) => {
          row.forEach((r, i) => {
            const u = clamp((k - (i / row.length) * 0.75) / 0.25, 0, 1);
            r.g.visible = u > 0;
            r.g.scale.setScalar(Math.max(0.01, ease.back(u)));
          });
          fresh.forEach((i) => rackObjs[i]?.scale.setScalar(Math.max(0.01, ease.back(clamp(k * 1.4 - i * 0.1, 0, 1)))));
        }, ease.linear);
        if (!ok()) return;
        await tweens.wait(0.55);
        if (!ok()) return;
        // turned face down, shuffled, and thumbed into the tube
        row.forEach((r) => {
          r.g.remove(r.s, r.tag);
          r.tag.material.dispose();
          r.s = shellModel('hidden');
          r.s.position.y = -0.055; r.s.scale.setScalar(1.1);
          r.g.add(r.s);
        });
        const xs = row.map((r) => r.g.position.x);
        await tweens.run(0.25, (k) => row.forEach((r, i) => {
          r.g.position.x = xs[i] * (1 - 0.35 * Math.sin(k * Math.PI));
          r.g.position.z = L.gun.z + 0.1 + (i % 2 ? 1 : -1) * Math.sin(k * Math.PI) * 0.06;
        }));
        if (!ok()) return;
        const gate = gun.localToWorld(V(0, 0.02, -0.03));
        const starts = row.map((r) => r.g.position.clone());
        await tweens.run(0.6, (_, k) => row.forEach((r, i) => {
          const u = clamp((k - (i / row.length) * 0.65) / 0.35, 0, 1);
          r.g.position.lerpVectors(starts[i], gate, ease.in(u));
          r.g.position.y += Math.sin(u * Math.PI) * 0.07;
          r.s.rotation.x = -u * Math.PI / 2;
          r.g.scale.setScalar(1 - u * 0.45);
          r.g.visible = u < 1;
          r.s.visible = u < 1;
        }), ease.linear);
      } finally {
        cleanup();
      }
    },

    // the trolley comes by halfway through a load
    async restock(e) {
      const fresh = [0, 1, 2, 3].filter((i) => e.rack?.[i] && !v.rack[i]);
      v.rack = [0, 1, 2, 3].map((i) => e.rack?.[i] ?? v.rack[i]);
      if (!fresh.length) return;
      for (const i of fresh) (rackObjs[i] = ensure(rackObjs[i], v.rack[i], L.rack(i).add(V(0, 0.003, 0)))).scale.setScalar(0.01);
      world.kick(0.1);
      await tweens.run(0.45, (_, k) => fresh.forEach((i, n) => rackObjs[i]?.scale.setScalar(Math.max(0.01, ease.back(clamp(k * 1.4 - n * 0.1, 0, 1))))), ease.linear);
    },

    async turnStart(e) {
      v.turn = e.seat;
      const role = roleOf(e.seat);
      v.silenced[e.seat] = !!e.blocked;
      if (roles[role]) hushMarks[role].visible = !!e.blocked;
      for (const r of OTHERS) {
        if (!roles[r] || v.out[roles[r]]) continue;
        act(r, r === role ? 'think' : 'idle');
        setMood(r, moodFor(roles[r]));
      }
      await tweens.wait(role === 'near' ? 0.3 : 0.65);
    },

    async chamber(e) {
      v.index = e.index;
      refreshMarks();
      world.kick(0.04);
      await cycleGun();
    },

    async buy(e) {
      const { seat, slot, id } = e;
      const role = roleOf(seat);
      if (role !== 'near') act(role, 'reach');
      const i = v.bag[seat].length;
      chars[role]?.model.group.userData.setReachTarget?.(L.case[role](Math.min(i, 3)).add(V(0, 0.06, 0)));
      v.bag[seat].push(id);
      v.rack[slot] = null;
      v.fare[seat] = Math.max(0, v.fare[seat] - (e.cost ?? 0));
      const o = rackObjs[slot]?.userData.id === id ? rackObjs[slot] : sized(id);
      if (rackObjs[slot] !== o) { o.position.copy(L.rack(slot)); if (rackObjs[slot]) root.remove(rackObjs[slot]); }
      rackObjs[slot] = null;
      if (bagObjs[role][i]) root.remove(bagObjs[role][i]);
      bagObjs[role][i] = o;
      const paid = coins[role].slice(v.fare[seat], v.fare[seat] + (e.cost ?? 0));
      paid.forEach((c, k) => move(c, L.rack(slot), 0.45 + k * 0.08, { lift: 0.14 }).then(() => { c.visible = false; }));
      await move(o, L.case[role](i), 0.7, { lift: 0.22, onStep: (k) => { o.rotation.y = k * Math.PI * 2; o.scale.setScalar(1 + (small(role) - 1) * k); } });
    },

    async use(e, view, ok) {
      const { seat, index, id } = e;
      const role = roleOf(seat);
      chars[role]?.model.group.userData.setReachTarget?.(L.case[role](index).add(V(0, 0.08, 0)));
      if (role !== 'near') act(role, 'reach');
      v.bag[seat].splice(index, 1);
      const o = bagObjs[role][index] ?? sized(id);
      bagObjs[role].splice(index, 1);
      const from = o.position.clone();
      const up = from.clone().add(V(0, 0.2, role === 'near' ? -0.08 : SIDE.has(role) ? 0 : 0.08));
      if (SIDE.has(role)) up.x += hand(role) * 0.1;
      const big = small(role);
      await move(o, up, 0.35, { curve: ease.out, onStep: (k) => { o.scale.setScalar(big + k * 0.6); o.rotation.y = k * 0.6; } });
      if (!ok()) { root.remove(o); return; }
      const mid = up.clone().add(V(0, o.userData.h * 0.7, 0));
      let flourish = 0.45;
      if (id === 'fork') { fx.rings(mid, 0xb8cbd6, { n: 4, dur: 0.8, size: 0.2 }); flourish = 0.6; }
      else if (id === 'timetable') { fx.scatter(mid, { n: 6, color: 0xe4d8bd, glowing: false, speed: 0.35, gravity: 0.5, size: 0.025, dur: 0.7 }); }
      else if (id === 'brake') { world.kick(1); rig.shake(0.8); fx.scatter(V(0, TABLE_Y + 0.06, 0), { n: 26, speed: 1.1 }); }
      else if (id === 'thermos') { fx.smoke(mid, { color: 0xd9e2e8, n: 10, size: 0.1, rise: 0.3, spread: 0.06, alpha: 0.4 }); }
      else if (id === 'coal') { fx.scatter(mid, { n: 18, color: 0xff7a22, speed: 0.6 }); }
      else if (id === 'points') { world.kick(0.4); fx.scatter(mid, { n: 14, color: 0xffd27a, speed: 0.8 }); }
      else if (id === 'badge') { fx.rings(mid, 0xe6a23a, { n: 2, size: 0.15 }); }
      else if (id === 'whistle') {
        fx.smoke(mid, { color: 0xeef4f8, n: 12, size: 0.14, rise: 0.4, spread: 0.08, dur: 0.9 });
        fx.rings(mid, 0xe4d8bd, { n: 5, size: 0.42, dur: 0.9 });
        world.kick(0.3);
        flourish = 0.6;
      }
      if (e.target && e.target !== seat) fx.motes(mid, seatAnchor(e.target), id === 'thermos' ? 0x4fae6e : 0xe4d8bd, 10, 0.55);
      await tweens.run(flourish, (_, k) => {
        o.rotation.y = 0.6 + (id === 'brake' || id === 'points' ? 0 : k * 3);
        o.rotation.z = id === 'brake' || id === 'points' ? Math.sin(k * Math.PI) * 0.6 : id === 'fork' ? Math.sin(k * 90) * 0.06 * (1 - k) : 0;
        o.position.y = up.y - (id === 'brake' ? Math.sin(Math.min(1, k * 2) * Math.PI / 2) * 0.07 : 0);
      }, ease.linear);
      if (id === 'coal' && ok()) await move(o, gun.localToWorld(V(0, 0.07, -0.06)), 0.3, { curve: ease.in });
      await tweens.run(0.2, (k) => o.scale.setScalar(Math.max(0.01, (big + 0.6) * (1 - k))));
      root.remove(o);
      // close the gap in the case
      if (ok()) await Promise.all(bagObjs[role].map((n, i) => (n && i >= index ? move(n, L.case[role](i), 0.18) : null)));
    },

    async give(e) {
      const { seat, to, id } = e;
      const a = roleOf(seat), b = roleOf(to);
      if (a !== 'near') act(a, 'reach');
      const at = v.bag[seat].indexOf(id);
      if (at < 0) return;
      v.bag[seat].splice(at, 1);
      const j = v.bag[to].length;
      v.bag[to].push(id);
      const o = bagObjs[a][at] ?? sized(id);
      bagObjs[a].splice(at, 1);
      if (bagObjs[b][j]) root.remove(bagObjs[b][j]);
      bagObjs[b][j] = o;
      await Promise.all([
        move(o, L.case[b](j), 0.8, { lift: 0.25 }),
        ...bagObjs[a].map((n, i) => (n && i >= at ? move(n, L.case[a](i), 0.3) : null)),
      ]);
    },

    async reveal(e) {
      if (e.seat !== mine) { // somebody looked; you never learn what
        const role = roleOf(e.seat);
        if (role !== 'near') { act(role, 'think'); setMood(role, 'pleased'); }
        fx.motes(gun.position.clone().add(V(0, 0.05, 0)), headOf(e.seat), 0xe6a23a, 8, 0.8);
        await lookedAt(e.seat);
        return;
      }
      if (!e.kind || !(e.position >= 0)) return;
      v.known[e.position] = e.kind;
      refreshMarks();
      const m = knownMarks[e.position];
      if (!m?.visible) return;
      const size = m.scale.x, home = m.position.clone();
      await fadeHush(0.6, 0.2);
      fx.rings(home.clone(), KIND_COLOR[e.kind], { n: 3, size: 0.2 });
      await tweens.run(0.9, (_, k) => {
        const lift = Math.sin(Math.min(1, k * 1.15) * Math.PI);
        m.scale.setScalar(size * (1 + lift * 1.3));
        m.position.copy(home).y += lift * 0.1;
      }, ease.linear);
      m.position.copy(home);
      m.scale.setScalar(size);
      await fadeHush(0, 0.2);
    },

    async eject(e, view, ok) {
      const i = v.index;
      v.coal = false;
      gunData.setCoal?.(false);
      world.kick(0.15);
      cycleGun();
      await tweens.wait(0.2);
      if (!ok()) return;
      v.index = i + 1;
      v.known[i] = e.kind;
      refreshMarks();
      await ejectShell(e.kind, i, 0.75);
    },

    async swap(e, view, ok) {
      const i = v.index, j = v.size - 1;
      if (i >= j) return;
      v.coal = false;
      gunData.setCoal?.(false);
      [v.known[i], v.known[j]] = [v.known[j], v.known[i]];
      held = true; refreshMarks();
      const at = (dx) => V(L.gun.x + dx, TABLE_Y + 0.14, L.gun.z + 0.05);
      const a = shellModel('hidden'), b = shellModel('hidden');
      root.add(a, b);
      try {
        const pa = at(-0.16), pb = at(0.16);
        fx.motes(pa, pb, 0xb8cbd6, 12, 0.9);
        fx.motes(pb, pa, 0xe6a23a, 12, 0.9);
        await tweens.run(1.0, (_, k) => {
          const u = ease.inOut(k), arc = Math.sin(u * Math.PI);
          a.position.lerpVectors(pa, pb, u); b.position.lerpVectors(pb, pa, u);
          a.position.y += arc * 0.13; b.position.y -= arc * 0.05;
          a.rotation.z = u * Math.PI * 2; b.rotation.z = -u * Math.PI * 2;
          const s = Math.min(1, Math.sin(k * Math.PI) * 4);
          a.scale.setScalar(s); b.scale.setScalar(s);
        }, ease.linear);
      } finally {
        root.remove(a, b);
        held = false; refreshMarks();
      }
      if (ok()) await cycleGun();
    },

    async coal(e, view, ok) {
      const at = gun.localToWorld(V(0, 0.08, -0.06));
      v.coal = true;
      gunData.setCoal?.(true);
      fx.scatter(at, { n: 24, color: 0xff7a22, speed: 0.5, gravity: 0.6, dur: 0.8 });
      fx.smoke(at, { color: 0x6b6460, n: 7, size: 0.1 });
      await tweens.wait(0.7);
    },

    async heal(e) {
      const at = seatAnchor(e.seat);
      const role = roleOf(e.seat);
      await fx.motes(world.lampPosition.clone(), at, 0x4fae6e, 14, 0.75);
      if (role !== 'near') { act(role, 'heal'); setMood(role, 'pleased'); }
      fx.rings(at.clone(), 0x4fae6e, { n: 2, size: 0.14, dur: 0.6 });
      await Promise.all([setLives(e.seat, Math.min(v.max[e.seat], v.lives[e.seat] + e.amount), true), tweens.wait(0.5)]);
    },

    async badge(e) {
      const role = roleOf(e.seat);
      v.badge[e.seat] = true;
      const b = badgeMarks[role];
      const home = L.tickets[role].clone().add(V((role === 'near' ? 0.17 : -0.17) * small(role), 0, 0.02));
      b.visible = true;
      b.position.copy(home).y += 0.25;
      await move(b, home, 0.55, { curve: ease.in });
      fx.rings(home.clone().add(V(0, 0.02, 0)), 0xe6a23a, { n: 2, size: 0.16, dur: 0.5 });
      await tweens.wait(0.25);
    },

    async silenced(e) {
      const role = roleOf(e.seat);
      v.silenced[e.seat] = true;
      const m = hushMarks[role];
      m.visible = true;
      if (role !== 'near') { act(role, 'flinch'); setMood(role, 'wary'); }
      await tweens.run(0.7, (k) => m.scale.set(0.12 * (2.5 - 1.5 * k), 0.12 * (2.5 - 1.5 * k), 1), ease.out);
    },

    async fire(e, view, ok) {
      const { by, target, kind } = e;
      const br = roleOf(by), tr = roleOf(target);
      const atMe = tr === 'near', self = by === target;
      const i = v.index;
      const c = chars[br] ?? null, me = br === 'near';
      const body = c?.model.group.userData.body;
      held = true; refreshMarks();
      if (c) { setMood(br, self ? 'wary' : 'angry'); }
      if (atMe) setMood('far', 'angry');
      fadeHush(atMe ? 1 : 0.65, 0.5);
      // lifted, then levelled
      cue('aim', { by, target });
      if (c) {
        c.aim = { target, self, ahead: rig.ahead(1.2).sub(rig.camera()).setY(-0.2) };
        c.lunge = 0;
        if (me) {
          safely(() => c.model.play(self ? 'aimSelf' : 'aim'));
          applyMe();
          rig.turn(self ? rig.ahead(0.8).add(V(0, -0.3, 0)) : headOf(target), self ? 0.9 : 0.5);
        } else applyAim(br);
        follow = { role: br, k: 0, from: restPose() };
        const f = follow;
        if (!me) act(br, self ? 'aimSelf' : 'aim');
        await Promise.all([
          tweens.run(0.4, (k) => { f.k = k; }),
          tweens.run(self ? 1.15 : 0.8, (k) => { c.lunge = k; }),
        ]);
      } else await moveGun(aimPose(by, target), 0.6, { lift: self ? 0.04 : 0.1 });
      if (!ok()) return;
      // the held breath
      const home = gun.position.clone();
      await tweens.run(atMe ? 0.6 : 0.4, (_, k) => {
        rig.push((atMe ? 1.5 : 0.6) * ease.inOut(Math.min(1, k * 1.5)));
        if (!reduced && !c) {
          const tremble = 0.0016 * (1 - k * 0.8);
          gun.position.set(home.x + Math.sin(k * 40) * tremble, home.y + Math.sin(k * 7) * 0.003, home.z);
        }
      }, ease.linear);
      if (!ok()) return;

      gun.updateMatrixWorld(true);
      const dir = barrelDir();
      const mouth = muzzleWorld();
      // how far off the barrel is, in degrees (tooling)
      const aimAt = self ? (c ? c.model.headAnchor.getWorldPosition(new THREE.Vector3()) : rig.camera().clone()) : atMe ? rig.camera().clone() : headOf(target).add(V(0, -0.12, 0));
      lastAim = { by, target, degrees: Math.round(THREE.MathUtils.radToDeg(dir.angleTo(aimAt.sub(mouth)))) };
      cue('fire', { kind, by, target }); // the same frame as the flash or the click
      if (kind === 'live') {
        const power = rig.flash(atMe ? 1 : 0.55); // capped for photosensitive players
        if (!atMe && !reduced) safely(() => gunData.flash?.());
        fx.muzzle(mouth, dir, { size: reduced ? 0.18 : atMe ? 0.5 : 0.6, power: reduced ? 0.45 : 0.9 });
        world.muzzleLight(mouth, power * 9);
        world.kick(1);
        rig.shake(atMe ? 2.2 : 1.1);
        if (!reduced && !(view?.lives?.[target] < v.lives[target])) fx.gust(atMe ? rig.local(V(0, -0.12, -0.62)) : headOf(target).add(V(0, -0.2, 0.08)), { n: atMe ? 22 : 38 });
        if (atMe) hush(1.5); // everything goes black but the smoke
        else if (!self && !(view?.lives?.[target] < v.lives[target])) act(tr, 'flinch');
      } else {
        // a dry click and a puff of dust
        rig.shake(0.2);
        fx.smoke(mouth, { dir, n: 5, size: atMe ? 0.05 : 0.09, dur: 0.8, color: 0xc9bda4, spread: 0.04, alpha: 0.45 });
      }
      const left = view?.lives?.[target] ?? v.lives[target];
      const hurts = kind === 'live' && left < v.lives[target];
      const dies = hurts && left <= 0;
      if (hurts) strike(target, dies, self ? V(0, 0.5, 0).addScaledVector(dir, 0.6).normalize() : dir, self);
      if (hurts && self) { // shot by their own hand: the gun drops out of it
        follow = null;
        c.aim = null;
        c.lunge = 0;
        if (c.model.group.userData.body) c.model.group.userData.body.gun.kick = 0;
        tweens.wait(0.35).then(() => { if (ok()) fadeHush(restHush(), 0.5); });
        if (me) { rig.turn(null); safely(() => c.model.play('idle')); }
        await moveGun(restPose(), 0.42, { lift: 0.05, curve: ease.in });
        if (!ok()) return;
        rig.shake(0.35);
        cue('drop');
        v.index = i + 1; v.known[i] = kind; v.coal = false;
        gunData.setCoal?.(false);
        rig.push(0);
        held = false; refreshMarks();
        await tweens.wait(dies ? 0.5 : 0.25);
        if (!ok()) return;
        cue('cycle');
        cycleGun();
        ejectShell(kind, i, 0.4);
        await tweens.wait(0.1);
        return;
      }
      const back = gun.position.clone();
      const kickBack = kind === 'live' ? 0.11 : 0.012;
      const rigged = follow;
      if (!body) follow = null; // a drawn figure cannot take the recoil: the gun does it alone
      await tweens.run(kind === 'live' ? 0.35 : 0.25, (_, k) => {
        if (body) { // a hard shove, then settling
          body.gun.kick = (kind === 'live' ? 1.25 : 0.1) * Math.min(1, k * 9) * Math.exp(-Math.max(0, k - 0.11) * 4.2);
          return;
        }
        const j = Math.sin(Math.min(1, k * 2.5) * Math.PI) * kickBack;
        gun.position.copy(back).addScaledVector(dir, -j);
        gun.position.y += j * 0.6;
      }, ease.linear);
      if (!ok()) return;

      // lowered, levered, the case rolls onto the table
      v.index = i + 1;
      v.known[i] = kind;
      v.coal = false;
      gunData.setCoal?.(false);
      tweens.run(0.4, (k) => rig.push((atMe ? 1.5 : 0.6) * (1 - k)));
      fadeHush(restHush(), 0.5);
      if (c) {
        follow = { ...rigged, role: br, k: 1, from: restPose() };
        const f = follow;
        if (me) rig.turn(null);
        else act(br, kind === 'blank' && self ? 'laugh' : 'idle');
        const kick0 = body?.gun.kick ?? 0;
        await tweens.run(0.4, (k) => { f.k = 1 - k; c.lunge = 1 - k; if (body) body.gun.kick = kick0 * (1 - k); });
        if (!ok()) return;
        follow = null; c.aim = null;
        if (me) safely(() => c.model.play('idle'));
        else {
          c.holder.position.copy(L.who[br].pos);
          c.holder.rotation.y = L.who[br].yaw;
        }
        setPose(restPose());
      } else await moveGun(restPose(), 0.4, { lift: 0.06 });
      if (!ok()) return;
      held = false; refreshMarks();
      cue('cycle');
      cycleGun();
      ejectShell(kind, i, 0.4);
      await tweens.wait(0.1);
    },

    async fare(e) {
      const role = roleOf(e.seat);
      const from = v.fare[e.seat];
      const to = v.fare[e.seat] = Math.min(9, from + e.amount);
      await Promise.all(coins[role].slice(from, to).map((c, k) => {
        const home = L.fare[role].clone().add(c.userData.at);
        c.visible = true;
        c.position.copy(home).y += 0.22 + k * 0.05;
        return move(c, home, 0.35 + k * 0.08, { curve: ease.in, onStep: (u) => { c.rotation.x = (1 - u) * 6; } });
      }));
    },

    async hurt(e) {
      const seat = e.seat, role = roleOf(seat);
      const n = Math.max(0, v.lives[seat] - e.amount);
      const at = seatAnchor(seat);
      if (e.warded) {
        v.badge[seat] = false;
        fx.scatter(badgeMarks[role].position.clone().add(V(0, 0.04, 0)), { n: 18, color: 0xe6a23a, speed: 0.7 });
        badgeMarks[role].visible = false;
      }
      if (e.amount > 0) {
        setLives(seat, n, true);
        fx.scatter(at, { n: 6 + e.amount * 4, color: 0xe4d8bd, glowing: false, speed: 0.75, gravity: 0.9, size: 0.018, dur: 1.2, floor: TABLE_Y + 0.004 });
        // normally shown already, with the shot itself
        if (struck !== seat) strike(seat, n <= 0, role === 'near' ? V(0, 0, 1) : V(chars[role]?.head.x ?? 0, 0, -1).normalize(), false);
        struck = null;
        if (role !== 'near' && n > 0) setMood(role, n <= 1 ? 'angry' : 'wary');
      }
      await tweens.wait(0.95);
    },

    async out(e, view) {
      setLives(e.seat, 0, true);
      world.kick(0.5);
      await goDark(e.seat, view);
    },

    async heat(e) {
      const rose = e.damage > v.damage;
      setDamage(e.damage);
      gunData.setHeat?.((e.damage - 1) / 2);
      if (rose) {
        const at = chargeGroup.position.clone().add(V(0, 0.04, 0));
        fx.scatter(at, { n: 16, color: 0xff7a22, speed: 0.45, gravity: 0.3 });
        fx.smoke(muzzleWorld(), { n: 6, size: 0.1, color: 0x6b6460 });
        await tweens.wait(0.55);
      } else await tweens.wait(0.2);
    },

    async roundEnd(e) {
      const won = e.winner === teamOf(mine, gameMode);
      for (const role of OTHERS) {
        const seat = roles[role];
        if (!seat) continue;
        const good = e.winner === teamOf(seat, gameMode);
        act(role, good ? (role === 'far' && !won ? 'laugh' : 'win') : 'fall');
        if (gameMode === 'last' && good) act('host', 'greet');
        setMood(role, good ? 'pleased' : 'wary');
      }
      world.kick(0.4);
      if (!won) await fadeHush(fallen ? 0.35 : 0.8, 0.6);
      else {
        fx.rings(seatAnchor(mine), 0xe6a23a, { n: 4, size: 0.4, dur: 1.2 });
        fx.motes(world.lampPosition.clone(), seatAnchor(mine), 0xe6a23a, 18, 1.2);
      }
      await tweens.wait(won ? 1.5 : 0.9);
      await fadeHush(0, 0.3);
    },

    async gameEnd(e) {
      const won = e.winner === teamOf(mine, gameMode);
      if (gameMode !== 'last') act('far', e.winner === teamOf(roles.far, gameMode) ? 'win' : 'fall');
      else act('host', 'win');
      api.setMode(won ? 'win' : 'lose');
      await tweens.wait(2.2);
    },
  };

  async function play(event, view) {
    const g = gen;
    const ok = () => g === gen;
    lastView = view ?? lastView;
    const run = handlers[event?.type];
    if (!run) return;
    let timer;
    try {
      const expired = await Promise.race([
        run(event, view, ok).then(() => false),
        new Promise((resolve) => { timer = setTimeout(resolve, 6000, true); }),
      ]);
      // stalled: drop what is left rather than let it run on into the next one
      if (expired && ok() && view) sync(view);
    } catch (err) {
      console.warn(`scene: ${event.type} failed`, err);
      if (ok() && view) sync(view);
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------- picking ----------
  const pickMat = new THREE.MeshBasicMaterial({ visible: false });
  const pickables = [];
  const addHit = (geo, target, active, ringR) => {
    const m = new THREE.Mesh(geo, pickMat);
    m.userData = { target, active, ringR };
    root.add(m);
    pickables.push(m);
    return m;
  };
  const alive = (role) => () => !!roles[role] && !v.out[roles[role]];
  const charBox = new THREE.BoxGeometry(0.56, 0.86, 0.34);
  const cube = new THREE.BoxGeometry(0.13, 0.19, 0.13);
  const hit = {
    self: addHit(new THREE.CylinderGeometry(0.095, 0.095, 0.09, 16), { kind: 'self' }, alive('near'), 0.092),
    tickets: addHit(new THREE.BoxGeometry(0.33, 0.17, 0.11), { kind: 'self' }, alive('near'), 0),
    seat: Object.fromEntries(OTHERS.map((r) => [r, addHit(charBox, { kind: 'seat', get seat() { return roles[r]; } }, alive(r), 0)])),
    rack: [0, 1, 2, 3].map((slot) => addHit(cube, { kind: 'rack', slot }, () => !!v.rack[slot], 0.07)),
    case: [0, 1, 2, 3].map((index) => addHit(cube, { kind: 'case', index }, () => !!v.bag[roles.near]?.[index], 0.064)),
  };
  function placeHits() {
    hit.self.position.copy(L.self).y += 0.04;
    hit.tickets.position.copy(L.tickets.near).y += 0.085;
    hit.rack.forEach((m, i) => m.position.copy(L.rack(i)).add(V(0, 0.07, 0)));
    hit.case.forEach((m, i) => m.position.copy(L.case.near(i)).add(V(0, 0.07, 0)));
  }

  const hoverRing = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffd58a, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
  hoverRing.rotation.x = -Math.PI / 2;
  hoverRing.visible = false;
  hoverRing.renderOrder = 4;
  root.add(hoverRing);
  let hovered = null;

  const itemFor = (t) => (t.kind === 'rack' ? rackObjs[t.slot] : t.kind === 'case' ? bagObjs.near[t.index] : null);
  function setHover(mesh) {
    if (hovered === mesh) return;
    if (hovered) itemFor(hovered.userData.target)?.scale.setScalar(1);
    hovered = mesh;
    hoverRing.visible = false;
    if (!mesh) return;
    const t = mesh.userData.target;
    itemFor(t)?.scale.setScalar(1.18);
    hoverRing.visible = true;
    if (t.kind === 'seat') {
      const role = roleOf(t.seat);
      hoverRing.position.copy(L.case[role](1)).lerp(L.case[role](2), 0.5).y = TABLE_Y + 0.016;
      hoverRing.scale.setScalar(0.27 * L.small);
    } else if (t.kind === 'self') {
      hoverRing.position.copy(L.self).y += 0.018;
      hoverRing.scale.setScalar(0.092);
    } else {
      hoverRing.position.copy(mesh.position).y -= t.kind === 'rack' ? 0.016 : 0.066;
      hoverRing.scale.setScalar(mesh.userData.ringR);
    }
  }
  // the gun drifts toward whoever you are considering
  let considered = null; // someone pointed at on the HUD
  const crown = V(0, 0, 0);
  // where each seat's plate hangs: just over the head
  function crowns(camera, w, h) {
    const out = {};
    for (const role of OTHERS) {
      const c = chars[role];
      if (!c || !roles[role]) continue;
      const side = c.kind === 'conductor'; // he is tall, and his lamp is his face: the plate goes beside it
      crown.copy(c.head);
      if (side) crown.x += 0.2; else crown.y += 0.16;
      crown.project(camera);
      out[roles[role]] = { x: ((crown.x + 1) / 2) * w, y: ((1 - crown.y) / 2) * h, side };
    }
    return out;
  }
  function aimPreview() {
    const t = hovered?.userData.target ?? considered;
    if (!t || mode !== 'play') return 0;
    if (t.kind === 'self') return -1.15;
    if (t.kind === 'seat' && L.small < 1) { // straight at them: the chairs are too close for a rough guess
      const h = headOf(t.seat);
      return Math.atan2(L.gun.z - h.z, h.x - L.gun.x);
    }
    if (t.kind === 'seat') return { left: 2.3, far: 1.2, right: -0.2 }[roleOf(t.seat)] ?? 0;
    return 0;
  }

  // ---------- per frame ----------
  let nextBreath = 2, lastAim = null;
  // the Conductor's lamp spills its mood colour over his end of the table
  const lampPool = flat(fx.glow, 0x4fae6e, 0.9, 0.55, 0);
  // soft contact shade under whatever is resting on the table: one instanced draw
  const BLOBS = 160;
  const blobs = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: fx.glow, color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false, fog: false }),
    BLOBS,
  );
  blobs.frustumCulled = false;
  blobs.renderOrder = -1;
  scene.add(blobs);
  const feet = new WeakMap(), bounds = new THREE.Box3(), size = new THREE.Vector3(), mid = new THREE.Vector3(), blob = new THREE.Matrix4();
  let frame = 0;
  function contactShadows() {
    if (frame++ % 3) return;
    let n = 0;
    for (const o of root.children) {
      if (n >= BLOBS || !o.visible || o.isSprite || o.userData.noShade || Math.abs(o.position.y - TABLE_Y) > 0.07) continue;
      let f = feet.get(o);
      if (!f || (frame + o.id) % 45 < 3) {
        bounds.setFromObject(o);
        bounds.getSize(size); bounds.getCenter(mid);
        // flat markings and anything large enough to be furniture cast none
        const solid = size.y > 0.008 && size.x < 1 && size.z < 0.6;
        feet.set(o, (f = solid ? { sx: size.x * 1.5 + 0.03, sz: size.z * 1.7 + 0.04, dx: mid.x - o.position.x, dz: mid.z - o.position.z } : { sx: 0, sz: 0, dx: 0, dz: 0 }));
      }
      if (!f.sx) continue;
      blob.makeScale(f.sx, 1, f.sz).setPosition(o.position.x + f.dx, TABLE_Y + 0.0025, o.position.z + f.dz);
      blobs.setMatrixAt(n++, blob);
    }
    blobs.count = n;
    blobs.instanceMatrix.needsUpdate = true;
  }

  function update(dt, t) {
    contactShadows();
    blood.update(dt * slow);
    swapIn();
    for (const role of OTHERS) if (chars[role] && roles[role]) safely(() => chars[role].model.update(dt, t));
    if (chars.host) safely(() => chars.host.model.update(dt, t));
    if (chars.near?.aim || chars.near?.dead) safely(() => chars.near.model.update(dt * slow, t));
    for (const role of OTHERS) applyAim(role);
    applyMe();
    applyFollow();
    const keeper = gameMode === 'last' ? chars.host : chars.far;
    const lamp = keeper?.model.group.userData;
    if (lamp?.lampColor) {
      lampPool.material.color.copy(lamp.lampColor);
      lampPool.material.opacity = Math.min(0.2, 0.11 * (lamp.lampPower ?? 1));
      lampPool.position.set(keeper.holder.position.x, TABLE_Y + 0.006, -0.42);
    } else lampPool.material.opacity = 0;
    placeHits();
    if (!held) {
      const want = aimPreview();
      if (Math.abs(want - restAim) > 0.002) {
        restAim += (want - restAim) * Math.min(1, dt * 6);
        setPose(restPose());
      }
    }
    for (const m of knownMarks) {
      if (m?.visible && m.userData.rel === 0 && !reduced) m.material.rotation = Math.sin(t * 1.7) * 0.06;
    }
    // breath in the cold
    if (t > nextBreath && !reduced) {
      nextBreath = t + 3 + Math.random() * 3;
      const present = OTHERS.filter((r) => roles[r]);
      const role = present[Math.floor(Math.random() * present.length)];
      const c = chars[role];
      if (c && !v.out[roles[role]]) {
        const d = V(SIDE.has(role) ? hand(role) : 0, -0.1, SIDE.has(role) ? 0 : 1);
        fx.smoke(c.head.clone().addScaledVector(d, 0.16).add(V(0, -0.1, 0)), { dir: d, n: 5, size: 0.1, dur: 2.2, color: 0xb8cbd6, rise: 0.08, spread: 0.04, alpha: 0.16 });
      }
    }
    chargeCoals.forEach((m, i) => { if (i < v.damage) m.material.emissiveIntensity = 1.5 + Math.sin(t * 5 + i * 2) * 0.35; });
    const role = roles[roleOf(v.turn)] ? roleOf(v.turn) : 'near';
    const at = L.case[role](1).lerp(L.case[role](2), 0.5);
    turnPool.position.set(at.x, TABLE_Y + 0.013, at.z);
    turnPool.scale.set(SIDE.has(role) ? 0.28 : 0.75, SIDE.has(role) ? 0.7 : 0.27, 1).multiplyScalar(role === 'near' ? 1 : (1 + L.small) / 2);
    const want = mode === 'play' ? 0.32 + (reduced ? 0 : Math.sin(t * 2.4) * 0.06) : 0;
    turnPool.material.opacity += (want - turnPool.material.opacity) * Math.min(1, dt * 3);
  }

  // what is on the table right now (tooling)
  function snapshot() {
    return {
      mine, gameMode, size: v.size, index: v.index, damage: v.damage, known: [...v.known], spent: [...v.spent],
      rack: rackObjs.map((o) => o?.userData.id ?? null),
      cases: Object.fromEntries(seatsNow().map((s) => [s, bagObjs[roleOf(s)].filter(Boolean).map((o) => o.userData.id)])),
      lives: Object.fromEntries(seatsNow().map((s) => [s, tickets[roleOf(s)]?.obj.userData.count?.()])),
      fare: Object.fromEntries(seatsNow().map((s) => [s, coins[roleOf(s)].filter((c) => c.visible).length])),
      out: Object.fromEntries(seatsNow().map((s) => [s, !!v.out[s]])),
    };
  }

  const api = {
    /** The figures for the last four chairs are only fetched when a table may need them. */
    expectCrowd() { loadHumans(() => { stale = true; }, HUMANS); },
    sync, play, update, setHover, crowns, busy: () => held,
    consider(seat) { considered = seat ? (seat === mine ? { kind: 'self' } : { kind: 'seat', seat }) : null; },
    snapshot, setSeats, setPortrait, aim: () => lastAim,
    cast: () => ({ chars, mouth: muzzleWorld(), dir: barrelDir(), camera: rig.camera().clone() }), // tooling
    pickables: () => pickables.filter((m) => m.userData.active()),
    setReducedMotion(b) { reduced = b; },
    setBlood(on) {
      blood.setEnabled(on);
      if (!on) { rig.blood(0, true); for (const c of Object.values(chars)) c.model.group.userData.body?.setBlood(0); }
    },
    setLamp(mood) { setMood(gameMode === 'last' ? 'host' : 'far', mood); },
    setMode(m) {
      const was = mode;
      mode = m;
      if (was !== m && (m === 'title' || was === 'title')) sync(lastView);
      if (m === 'title') act('far', 'idle');
      if (m === 'lose') { setMood('far', 'angry'); }
      if (m === 'win') { setMood('far', 'calm'); }
    },
  };

  setSeats({ mine: 'p1', mode: 'solo' });
  function swapIn() {
    if (!stale || held || follow) return;
    stale = false;
    for (const [role, c] of Object.entries(chars)) {
      if (role === 'near') continue;
      buildChar(role, c.kind, c.variant);
      chars[role].holder.visible = !awaited(c.kind === 'conductor' ? c.kind : HUMANS[c.variant]);
    }
    buildMe();
    placeChars();
  }
  loadHumans(() => { stale = true; }, ['conductor', ...HUMANS.slice(0, 4)]);
  return api;
}
