// The Conductor (original character) and the seated-figure rig the passengers share.
// Origin on the floor under the seat, facing +Z. His right hand is on -X.
import { PAL, bake, mesh, loft, sweep, profile, lathe, canvasTex, glowSprite, solidMaterial, smooth } from './props.js';
import { createBody, ghostParts } from './human.js';

export const ANIMS = ['idle', 'greet', 'think', 'reach', 'aim', 'aimSelf', 'flinch', 'hurt', 'heal', 'laugh', 'win', 'fall'];

/* ------------------------------------------------------------------ rig */

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const EASE = {
  inOut: smooth,
  out: (t) => 1 - (1 - t) ** 3,
  in: (t) => t * t * t,
  back: (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2,
};
const copyPose = (p) => { const o = {}; for (const k in p) o[k] = Array.isArray(p[k]) ? p[k].slice() : p[k]; return o; };
function mixPose(out, a, b, k) {
  for (const key in out) {
    if (Array.isArray(out[key])) for (let i = 0; i < 3; i++) out[key][i] = a[key][i] + (b[key][i] - a[key][i]) * k;
    else out[key] = a[key] + (b[key] - a[key]) * k;
  }
  return out;
}

const ZERO = { lean: 0, twist: 0, tilt: 0, bob: 0, headP: 0, headY: 0, headR: 0, headZ: 0, shrug: 0, sag: 0, lamp: 1, curlL: 0.18, curlR: 0.18, rollL: 0, rollR: 0, tap: 1 };

// Where the muzzle sits relative to the grip on createShotgun (barrel +Z, up +Y).
const MUZZLE = { z: 0.622, y: 0.056 };
const STOCK = 0.318; // grip to butt plate
const ZERO3 = [0, 0, 0];

/*
 cfg: { waistY, shoulder:[x,y,z], L1, L2, hand: scale, neck:[x,y,z] (torso local), rest:[x,y,z], reachAt, aimAt, aimGrip, selfGrip, selfPoint (head local) }
 parts: { group, torso, chest, head, armL:{upper,fore,wrist,glove,fingers}, armR, anchor }
*/
export function createRig(THREE, cfg, parts) {
  const V = (a) => new THREE.Vector3(...a);
  const { torso, chest, head } = parts;
  const reachAt = V(cfg.reachAt), aimAt = V(cfg.aimAt);
  const handOff = V([0, -0.034, 0.078]).multiplyScalar(cfg.hand);

  const R = cfg.rest;
  const base = {
    ...ZERO,
    aL: [R[0], R[1], R[2]], fL: [-0.42, -0.04, 0.9], uL: [0, 1, 0],
    aR: [-R[0], R[1], R[2]], fR: [0.42, -0.04, 0.9], uR: [0, 1, 0],
  };
  if (cfg.restDir) { // standing: arms hang at the sides
    base.fL = cfg.restDir.slice(); base.fR = [-cfg.restDir[0], cfg.restDir[1], cfg.restDir[2]];
    base.uL = [1, 0, 0]; base.uR = [-1, 0, 0]; base.tap = 0; base.curlL = base.curlR = 0.3;
  }
  const idlePose = (t) => {
    const p = copyPose(base);
    const br = Math.sin(t * 1.25);
    p.lean = 0.035 + br * 0.012;
    p.bob = br * 0.004;
    p.shrug = br * 0.006;
    p.tilt = Math.sin(t * 0.23) * 0.018;
    p.headY = Math.sin(t * 0.19) * 0.07;
    // the slow, ticking tilt: eases between held angles every couple of seconds
    const beat = t / 2.6, i = Math.floor(beat), f = smooth(clamp01((beat - i) * 5));
    const ang = (n) => Math.sin(n * 12.9898) * 0.085;
    p.headR = ang(i - 1) + (ang(i) - ang(i - 1)) * f;
    p.headP = 0.1 + Math.sin(t * 0.41) * 0.025;
    if (cfg.posture) { p.lean += cfg.posture.lean; p.headP += cfg.posture.headP; p.headR += cfg.posture.headR; }
    return p;
  };

  const pose = idlePose(0), from = idlePose(0), target = idlePose(0);
  let clip = null, held = null;

  const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  // grip position that puts the muzzle `gap` in front of point P, aiming from `grip` toward it
  function selfGripPose() {
    const p = head.userData.selfPoint; // group space, refreshed every frame
    const g = cfg.selfGrip;
    const f = norm([p.x - g[0], p.y - g[1], p.z - g[2]]);
    const up = norm([-f[0] * f[1], 1 - f[1] * f[1], -f[2] * f[1]]);
    const reach = MUZZLE.z + (cfg.selfGap ?? 0); // the muzzle stops short of the face
    const a = [0, 1, 2].map((i) => [p.x, p.y, p.z][i] - f[i] * reach - up[i] * MUZZLE.y);
    return { a, f, up };
  }
  // The real figures shoulder it: butt in the pocket of the right shoulder, left side turned forward.
  const pocket = V(ZERO3), turnQ = new THREE.Quaternion(), turnE = new THREE.Euler();
  function shoulderPose(o, raise = 1) {
    o.lean = 0.1 * raise; o.twist = -0.42 * raise; o.tilt = 0.05 * raise; o.shrug = 0.02; o.tap = 0;
    turnQ.setFromEuler(turnE.set(o.lean, o.twist, o.tilt, 'XYZ'));
    pocket.set(-(cfg.shoulder[0] - 0.05), cfg.shoulder[1] - cfg.waistY + 0.045, cfg.shoulder[2] + 0.1).applyQuaternion(turnQ);
    pocket.y += cfg.waistY - (1 - raise) * 0.2;
    let f = [0, 0, 1], a = pocket.toArray();
    for (let i = 0; i < 3; i++) {
      a = [pocket.x + f[0] * STOCK, pocket.y + f[1] * STOCK + 0.036, pocket.z + f[2] * STOCK];
      f = norm([aimAt.x - a[0], aimAt.y - a[1] - MUZZLE.y, aimAt.z - a[2]]);
    }
    o.aR = a; o.fR = f; o.uR = [0, 1, 0]; o.curlR = 0.95; o.curlL = 1.05;
    o.aL = [a[0] + f[0] * 0.25, a[1] + f[1] * 0.25, a[2] + f[2] * 0.25];
    o.headP = 0.1 * raise; o.headR = 0.2 * raise; o.headY = 0.2 * raise; // cheek to the stock, eyes on the target
  }
  function aimPose(o) {
    const g = cfg.aimGrip;
    const f = norm([aimAt.x - g[0], aimAt.y - g[1] - MUZZLE.y, aimAt.z - g[2]]);
    o.aR = g.slice(); o.fR = f; o.uR = [0, 1, 0]; o.curlR = 0.95; o.rollR = 1.35;
    o.aL = [g[0] + f[0] * 0.25 + 0.012, g[1] + f[1] * 0.25 - 0.012, g[2] + f[2] * 0.25];
    o.fL = norm([f[0] - 0.7, f[1], f[2]]); o.uL = [0, 1, 0]; o.curlL = 0.75; o.rollL = -0.75;
  }

  const wide = cfg.shoulder[0] + 0.08;

  // Where the body ends up: over the table, back in the seat, or slid down sideways in it.
  function limp(p) {
    p.sag = 1; p.lamp = 0; p.shrug = -0.05; p.tap = 0; p.curlL = p.curlR = 0.5; p.bob = 0;
    if (cfg.falls === 'back') {
      p.lean = -0.86; p.twist = 0.1; p.tilt = -0.12; p.headP = -0.62; p.headR = -0.42; p.headY = -0.2;
      p.aL = [0.34, 0.5, 0.06]; p.aR = [-0.36, 0.48, 0.02]; p.fL = [0.1, -1, 0.15]; p.fR = [-0.1, -1, 0.12]; p.uL = [1, 0, 0]; p.uR = [-1, 0, 0];
    } else if (cfg.falls === 'side') {
      p.lean = -0.28; p.twist = -0.3; p.tilt = 0.62; p.headP = 0.55; p.headR = 0.62; p.headY = 0.2;
      p.aL = [0.62, 0.42, 0.16]; p.aR = [-0.06, 0.62, 0.34]; p.fL = [0.2, -1, 0.1]; p.fR = [0.4, -0.5, 0.75]; p.uL = [1, 0, 0];
    } else {
      p.lean = 0.5; p.twist = 0.12; p.tilt = -0.08; p.headP = 0.42; p.headR = -0.5; p.headY = -0.3;
      p.aL = [0.36, base.aL[1] + 0.005, 0.56]; p.aR = [-0.4, base.aR[1] + 0.005, 0.5]; p.fL = [0.35, -0.05, 0.9]; p.fR = [-0.6, -0.05, 0.75]; p.rollL = -0.5; p.rollR = 0.5;
    }
  }

  // Each clip: keys [duration, build(pose) , ease]. `hold` keeps the last key until the next play().
  const CLIPS = {
    idle: { keys: [[0.55, null]] },
    greet: { keys: [
      [0.55, (p) => { p.aR = [-cfg.shoulder[0] * 0.55, cfg.neck[1] + cfg.waistY + 0.2, 0.3]; p.fR = [0.6, 0.55, -0.55]; p.uR = [-0.3, 0.2, 0.9]; p.curlR = 0.35; p.headP = 0.02; }],
      [0.35, (p) => { p.aR = [-cfg.shoulder[0] * 0.55, cfg.neck[1] + cfg.waistY + 0.19, 0.31]; p.fR = [0.6, 0.55, -0.55]; p.uR = [-0.3, 0.2, 0.9]; p.curlR = 0.6; p.headP = 0.38; p.lean = 0.14; }],
      [0.25, (p) => { p.aR = [-cfg.shoulder[0] * 0.55, cfg.neck[1] + cfg.waistY + 0.19, 0.31]; p.fR = [0.6, 0.55, -0.55]; p.uR = [-0.3, 0.2, 0.9]; p.curlR = 0.6; p.headP = 0.34; p.lean = 0.12; }],
      [0.65, null],
    ] },
    think: { keys: [
      [0.6, (p) => { p.aR = [-0.1, cfg.neck[1] + cfg.waistY - 0.14, 0.34]; p.fR = [0.55, 0.75, -0.1]; p.uR = [-0.2, 0.1, 1]; p.curlR = 0.65; p.headR = 0.26; p.headY = 0.2; p.headP = 0.2; p.lean = 0.12; }],
      [0.55, (p) => { p.aR = [-0.11, cfg.neck[1] + cfg.waistY - 0.13, 0.35]; p.fR = [0.55, 0.75, -0.1]; p.uR = [-0.2, 0.1, 1]; p.curlR = 0.4; p.headR = 0.3; p.headY = 0.12; p.headP = 0.24; p.lean = 0.13; p.tap = 3; }],
      [0.4, (p) => { p.headR = -0.18; p.headY = -0.24; p.headP = 0.16; p.lean = 0.1; p.tap = 3; }],
      [0.55, null],
    ] },
    reach: { hold: 2.5, keys: [
      [0.62, (p) => {
        p.lean = 0.3; p.twist = -0.12; p.headP = 0.3; p.headY = -0.12;
        p.aR = [reachAt.x, reachAt.y, reachAt.z]; p.fR = [0.25, -0.3, 0.92]; p.uR = [0, 1, 0.3]; p.curlR = 0.75; p.rollR = 0.5;
        p.aL = [base.aL[0] + 0.04, base.aL[1], base.aL[2] - 0.04]; p.curlL = 0.05;
      }],
    ] },
    aim: { hold: Infinity, keys: [
      [0.3, (p) => { if (cfg.real) return shoulderPose(p, 0.4); aimPose(p); p.aR[1] -= 0.12; p.aR[2] -= 0.06; p.aL[1] -= 0.14; p.lean = 0.02; p.headP = 0.1; }],
      [0.45, (p) => { if (cfg.real) return shoulderPose(p); aimPose(p); p.lean = 0.1; p.twist = 0.1; p.headP = 0.2; p.headR = -0.16; p.headY = -0.06; p.shrug = 0.025; p.tap = 0; }],
    ] },
    aimSelf: { hold: Infinity, keys: [
      [0.45, (p) => {
        const s = selfGripPose();
        p.aR = [s.a[0] - 0.14, s.a[1] - 0.1, s.a[2] - 0.05]; p.fR = norm([0.35, 0.7, 0.2]); p.uR = [0, 0.3, -1]; p.curlR = 0.9; p.rollR = 1.35; p.lean = 0;
      }],
      [0.75, (p) => {
        const s = selfGripPose();
        p.aR = s.a; p.fR = s.f; p.uR = s.up; p.curlR = 0.95; p.rollR = 1.35;
        p.aL = [s.a[0] + s.f[0] * 0.25 + 0.015, s.a[1] + s.f[1] * 0.25 - 0.015, s.a[2] + s.f[2] * 0.25];
        p.fL = norm([-0.9, -0.1, -0.45]); p.uL = [0, 1, 0]; p.curlL = cfg.real ? 1.05 : 0.75; p.rollL = -0.75;
        p.lean = -0.02; p.headP = cfg.selfHeadP; p.headR = 0.03; p.headY = 0; p.tap = 0;
      }],
    ] },
    flinch: { keys: [
      [0.11, (p) => { p.lean = -0.14; p.headP = -0.22; p.headR = 0.1; p.shrug = 0.06; p.aL[1] += 0.07; p.aR[1] += 0.09; p.aL[2] -= 0.05; p.aR[2] -= 0.05; p.curlL = 0.7; p.curlR = 0.7; p.lamp = 1.6; }, 'out'],
      [0.55, null],
    ] },
    hurt: { keys: [
      [0.12, (p) => { p.lean = -0.3; p.twist = 0.28; p.tilt = 0.12; p.headP = -0.45; p.headR = 0.42; p.headY = 0.3; p.shrug = 0.07; p.aR = [-0.52, base.aR[1] + 0.3, 0.3]; p.fR = [-0.3, 0.6, 0.7]; p.curlR = 0; p.aL[1] += 0.14; p.curlL = 0.9; p.lamp = 2.1; }, 'out'],
      [0.42, (p) => { p.lean = 0.24; p.twist = 0.1; p.headP = 0.5; p.headR = 0.22; p.aL = [0.3, base.aL[1], 0.45]; p.curlL = 0.9; p.curlR = 0.6; p.lamp = 0.45; }],
      [0.4, (p) => { p.lean = 0.2; p.headP = 0.36; p.headR = -0.08; p.lamp = 0.9; p.curlL = 0.5; }],
      [0.55, null],
    ] },
    heal: { keys: [
      [0.55, (p) => { p.lean = -0.06; p.headP = -0.14; p.aR = [-0.08, cfg.waistY + 0.4, 0.34]; p.fR = [0.95, 0.25, -0.05]; p.uR = [0, 0.2, 1]; p.curlR = 0.1; p.lamp = 1.2; p.shrug = 0.035; }],
      [0.4, (p) => { p.lean = -0.08; p.headP = -0.18; p.aR = [-0.08, cfg.waistY + 0.41, 0.34]; p.fR = [0.95, 0.25, -0.05]; p.uR = [0, 0.2, 1]; p.curlR = 0.25; p.lamp = 1.9; p.shrug = 0.045; }],
      [0.6, null],
    ] },
    laugh: {
      keys: [
        [0.3, (p) => { p.lean = -0.13; p.headP = -0.3; p.headR = 0.14; p.lamp = 1.3; p.aR[2] -= 0.03; p.curlR = 0.6; p.curlL = 0.6; }],
        [1.1, (p) => { p.lean = -0.1; p.headP = -0.24; p.headR = -0.14; p.lamp = 1.35; p.curlR = 0.6; p.curlL = 0.6; }],
        [0.45, null],
      ],
      wobble(p, c) { // silent shaking of the shoulders, lamp beating in time
        const w = Math.sin(clamp01(c / 1.6) * Math.PI), s = Math.sin(c * 19);
        p.shrug += Math.abs(s) * 0.045 * w; p.bob += s * 0.012 * w; p.headP += s * 0.06 * w; p.lamp += s * 0.45 * w; p.aR[1] += Math.abs(s) * 0.02 * w;
      },
    },
    win: { keys: [
      [0.7, (p) => { p.lean = -0.1; p.headP = -0.08; p.shrug = 0.05; p.bob = 0.03; p.aL = [wide, base.aL[1] + 0.02, 0.46]; p.aR = [-wide, base.aR[1] + 0.02, 0.46]; p.fL = [0.3, -0.03, 1]; p.fR = [-0.3, -0.03, 1]; p.curlL = 0; p.curlR = 0; p.lamp = 1.4; }],
      [0.6, (p) => { p.lean = 0.3; p.headP = 0.12; p.headZ = 0.05; p.headR = 0.16; p.shrug = 0.07; p.bob = 0.035; p.aL = [wide, base.aL[1] + 0.02, 0.48]; p.aR = [-wide, base.aR[1] + 0.02, 0.48]; p.fL = [0.3, -0.03, 1]; p.fR = [-0.3, -0.03, 1]; p.curlL = 0.3; p.curlR = 0.3; p.lamp = 1.9; }],
      [0.4, (p) => { p.lean = 0.3; p.headP = 0.12; p.headZ = 0.05; p.headR = 0.14; p.shrug = 0.07; p.bob = 0.035; p.aL = [wide, base.aL[1] + 0.02, 0.48]; p.aR = [-wide, base.aR[1] + 0.02, 0.48]; p.fL = [0.3, -0.03, 1]; p.fR = [-0.3, -0.03, 1]; p.curlL = 0.3; p.curlR = 0.3; p.lamp = 1.9; }],
      [0.6, null],
    ] },
    // Thrown back by the blow, a moment with nothing holding him up, then dead weight and one small bounce.
    fall: { hold: Infinity, still: true, keys: [
      [0.07, (p) => {
        p.lean = -0.42; p.twist = 0.22; p.tilt = 0.06; p.headP = 0.34; p.headR = 0.1; p.shrug = 0.05; p.lamp = 2.2; p.tap = 0; p.curlL = p.curlR = 0;
        p.aL = [wide + 0.02, base.aL[1] + 0.2, 0.5]; p.aR = [-wide - 0.06, base.aR[1] + 0.26, 0.46]; p.fL = [0.3, 0.4, 0.85]; p.fR = [-0.4, 0.5, 0.75];
      }, 'out'],
      [0.13, (p) => {
        p.lean = -0.56; p.twist = 0.3; p.tilt = 0.1; p.headP = -0.62; p.headR = 0.24; p.shrug = 0.06; p.lamp = 0.5; p.tap = 0; p.curlL = p.curlR = 0.1;
        p.aL = [wide + 0.06, base.aL[1] + 0.3, 0.38]; p.aR = [-wide - 0.1, base.aR[1] + 0.36, 0.3]; p.fL = [0.4, 0.6, 0.6]; p.fR = [-0.5, 0.7, 0.5];
      }, 'out'],
      [0.46, (p) => { limp(p); p.lean += 0.05; p.headP *= 1.15; }, 'in'],
      [0.12, (p) => { limp(p); p.lean -= 0.035; p.headP *= 0.86; }, 'out'],
      [0.18, limp, 'in'],
    ] },
  };

  // Somebody has the gun on them. Laid over whatever they are doing, three ways: hands up, a palm held out
  // toward the barrel, or shrunk behind both arms.
  let fear = 0, afraid = 0, shaky = true;
  const BRAVE = new Set(['fall', 'hurt', 'aim', 'aimSelf', 'flinch']); // the body is busy with something worse
  const top = cfg.waistY + cfg.neck[1]; // where the neck starts
  function cower(p, t) {
    const x = cfg.shoulder[0], way = (cfg.fright ?? 0) % 3;
    const shake = shaky ? Math.sin(t * 41) * 0.005 + Math.sin(t * 27 + 1) * 0.004 : 0;
    p.tap = 0; p.bob = 0; p.shrug = 0.055;
    if (way === 0) {
      p.lean = -0.17; p.headP = -0.04; p.headR = 0.05; p.headY = 0;
      p.aL = [x + 0.13, top + 0.05 + shake, 0.24]; p.aR = [-x - 0.13, top + 0.04 - shake, 0.24];
      p.fL = [0.12, 1, 0.08]; p.fR = [-0.12, 1, 0.08]; p.uL = [0, 0.1, -1]; p.uR = [0, 0.1, -1]; p.curlL = p.curlR = 0.08;
    } else if (way === 1) {
      p.lean = -0.13; p.twist = 0.2; p.headP = 0.04; p.headY = -0.34; p.headR = -0.1;
      p.aR = [-x * 0.55, top - 0.1 + shake, 0.46]; p.fR = [0.1, 1, 0.12]; p.uR = [0, 0.12, -1]; p.curlR = 0.04;
      p.aL = [x * 0.35, top - 0.24 - shake, 0.2]; p.fL = [-0.85, 0.45, 0.1]; p.uL = [0, 0.1, 1]; p.curlL = 0.3;
    } else {
      p.lean = -0.06; p.headP = 0.26; p.headY = 0.24; p.headR = 0.12; p.shrug = 0.08;
      p.aL = [x * 0.5, top + 0.02 + shake, 0.3]; p.aR = [-x * 0.5, top - 0.03 - shake, 0.33];
      p.fL = [-0.3, 1, -0.05]; p.fR = [0.3, 1, -0.05]; p.uL = [0, 0.05, -1]; p.uR = [0, 0.05, -1]; p.curlL = p.curlR = 0.22;
    }
  }

  const listeners = [];
  function finish(c) {
    if (c.done) return;
    c.done = true;
    clearTimeout(c.timer);
    c.resolve();
  }
  function play(name) {
    const def = CLIPS[name] || CLIPS.idle;
    if (clip) finish(clip);
    held = null;
    mixPose(from, pose, pose, 0);
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    const total = def.keys.reduce((s, k) => s + k[0], 0);
    const c = clip = { name, def, time: 0, i: 0, keyT: 0, resolve, done: false };
    // never leave a caller waiting, even if update() stops being called
    c.timer = setTimeout(() => finish(c), total * 1000 + 400);
    for (const fn of listeners) fn(name);
    return promise;
  }

  /* ----- solving ----- */
  const qT = new THREE.Quaternion(), qI = new THREE.Quaternion(), qH = new THREE.Quaternion();
  const eul = new THREE.Euler(0, 0, 0, 'YXZ');
  const S = new THREE.Vector3(), T = new THREE.Vector3(), E = new THREE.Vector3(), W = new THREE.Vector3(), n = new THREE.Vector3(), pole = new THREE.Vector3();
  const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(), M = new THREE.Matrix4(), Z = new THREE.Vector3(0, 0, 1);
  function basisQuat(q, f, u) {
    z.set(...f).applyQuaternion(qI).normalize();
    y.set(...u).applyQuaternion(qI);
    x.crossVectors(y, z).normalize();
    y.crossVectors(z, x);
    return q.setFromRotationMatrix(M.makeBasis(x, y, z));
  }
  function solveArm(arm, side, a, f, u, curl, roll, shrug, sag) {
    S.set(side * cfg.shoulder[0], cfg.shoulder[1] - cfg.waistY + shrug - sag * 0.17, cfg.shoulder[2]);
    basisQuat(qH, f, u);
    T.set(...a); T.y -= cfg.waistY + shown.bob; T.applyQuaternion(qI);
    T.sub(W.copy(handOff).applyQuaternion(qH));
    const d = Math.max(0.05, Math.min(cfg.L1 + cfg.L2 - 0.004, T.distanceTo(S)));
    n.subVectors(T, S).normalize();
    const along = (cfg.L1 ** 2 - cfg.L2 ** 2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, cfg.L1 ** 2 - along * along));
    if (cfg.restDir) pole.set(side * 0.5, -0.1, -1); else pole.set(side * 0.9, -0.75, -0.45);
    pole.addScaledVector(n, -pole.dot(n)).normalize();
    E.copy(S).addScaledVector(n, along).addScaledVector(pole, h);
    arm.fore.position.copy(E);
    n.subVectors(T, E).normalize();
    arm.fore.quaternion.setFromUnitVectors(Z, n);
    arm.wrist.position.copy(E).addScaledVector(n, cfg.L2);
    arm.sleeve.set(S, E, arm.wrist.position);
    arm.wrist.quaternion.copy(qH);
    arm.glove.rotation.z = roll;
    arm.curl = curl;
  }

  head.userData.selfPoint = new THREE.Vector3();
  const inv = new THREE.Matrix4(), tmp = new THREE.Vector3();

  let stillAt = 0;
  function update(dt, t) {
    // the dead do not breathe: the small idle movements stop with the last of the fall
    const limpNow = (clip ?? held)?.def.still;
    if (!limpNow) stillAt = t;
    const idle = idlePose(limpNow ? stillAt : t);
    const c = clip;
    if (c) {
      c.time += dt; c.keyT += dt;
      let keys = c.def.keys;
      while (c.i < keys.length - 1 && c.keyT >= keys[c.i][0]) { // step to the next key
        c.keyT -= keys[c.i][0];
        const k = keys[c.i];
        mixPose(from, buildKey(k, idle), from, 0);
        c.i++;
      }
      const k = keys[c.i];
      const u = clamp01(c.keyT / k[0]);
      mixPose(pose, from, buildKey(k, idle), (EASE[k[2]] || EASE.inOut)(u));
      c.def.wobble?.(pose, c.time);
      if (u >= 1 && c.i === keys.length - 1) {
        finish(c);
        clip = null;
        if (c.def.hold) held = { name: c.name, def: c.def, key: k, left: c.def.hold };
      }
    } else if (held) {
      mixPose(target, buildKey(held.key, idle), idle, 0);
      mixPose(pose, pose, target, Math.min(1, dt * 14));
      if ((held.left -= dt) <= 0) play('idle');
    } else mixPose(pose, idle, idle, 0);
    const busy = BRAVE.has((clip ?? held)?.name);
    const want = cfg.fright === undefined || busy ? 0 : afraid;
    fear += (want - fear) * Math.min(1, dt * (want > fear ? 11 : busy ? 16 : 3.5)); // up at once, down slowly
    if (fear < 0.004) fear = 0;
    mixPose(shown, pose, pose, 0);
    if (fear) {
      mixPose(cowed, idle, idle, 0);
      cower(cowed, t);
      mixPose(shown, pose, cowed, fear);
    }
    apply(t);
  }
  const keyPose = idlePose(0), cowed = idlePose(0), shown = idlePose(0);
  function buildKey(k, idle) {
    mixPose(keyPose, idle, idle, 0);
    k[1]?.(keyPose);
    return keyPose;
  }

  const taps = [0, 0, 0, 0];
  function apply(t) {
    const p = shown, sag = p.sag;
    torso.position.set(0, cfg.waistY + p.bob, 0);
    torso.rotation.set(p.lean, p.twist, p.tilt, 'XYZ');
    qT.copy(torso.quaternion); qI.copy(qT).invert();
    const br = (Math.sin(t * 1.25) * 0.5 + 0.5) * (1 - sag);
    chest.scale.set(1 + br * 0.012 + sag * 0.04, 1 - sag * 0.24, 1 + br * 0.035 - sag * 0.38);
    head.position.set(cfg.neck[0], cfg.neck[1] - sag * 0.15, cfg.neck[2] + p.headZ + sag * 0.05);
    // the head keeps its own level: most of the torso's lean is cancelled
    eul.set(p.headP, p.headY, p.headR);
    head.quaternion.copy(qI).slerp(qH.identity(), 0.35).multiply(qH.setFromEuler(eul));

    // the point the barrel must reach for aimSelf, in group space
    inv.compose(torso.position, torso.quaternion, torso.scale);
    head.updateMatrix();
    head.userData.selfPoint.set(...cfg.selfPoint).applyMatrix4(head.matrix).applyMatrix4(inv);

    solveArm(parts.armL, 1, p.aL, p.fL, p.uL, p.curlL, p.rollL, p.shrug, sag);
    solveArm(parts.armR, -1, p.aR, p.fR, p.uR, p.curlR, p.rollR, p.shrug, sag);

    for (const [arm, side] of [[parts.armL, 1], [parts.armR, -1]]) {
      // gloves tap on the table: a slow roll from little finger to index, now and then
      const phase = (t * 0.45 + (side > 0 ? 0.55 : 0)) % 1;
      for (let i = 0; i < 4; i++) {
        const tap = Math.max(0, Math.sin(clamp01((phase * p.tap ** 0.3 - 0.06 * (3 - i)) * 6) * Math.PI));
        taps[i] = tap * 0.3 * Math.min(1, p.tap) * (arm.curl < 0.4 ? 1 : 0);
      }
      arm.hand.set(arm.curl, taps);
    }
  }

  return {
    pose: shown, play, update, onPlay: (fn) => listeners.push(fn),
    /** 0 to 1: how frightened they look. `still`: without the trembling. */
    setFear(k, still) { afraid = k; shaky = !still; },
    get fear() { return fear; },
    current: () => clip?.name ?? held?.name ?? 'idle',
    // world-space overrides for where to reach and what to aim at
    setReachTarget(v) { reachAt.copy(tmp.copy(v)); parts.group.worldToLocal(reachAt); },
    setAimTarget(v) { aimAt.copy(tmp.copy(v)); parts.group.worldToLocal(aimAt); },
    setTableHeight(h) { if (cfg.restDir) return; base.aL[1] = base.aR[1] = h + 0.032; reachAt.y = h + 0.06; },
  };
}

/* ------------------------------------------------------------------ hands & arms */

const smoothstep = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const bell = (d, w) => Math.exp(-((d / w) ** 2));

// A row of stitches: small flat dashes laid along a polyline, facing `normal` (or normal(point)).
export function stitches(THREE, pts, { step = 0.014, len = 0.008, width = 0.0022, normal = [0, 0, 1] } = {}) {
  const pos = [], idx = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), t = new THREE.Vector3(), n = new THREE.Vector3(), w = new THREE.Vector3(), c = new THREE.Vector3();
  let left = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    a.set(...pts[i]); b.set(...pts[i + 1]);
    const d = a.distanceTo(b);
    t.subVectors(b, a).normalize();
    let at = left;
    for (; at < d; at += step) {
      c.copy(a).addScaledVector(t, at);
      n.set(...(typeof normal === 'function' ? normal([c.x, c.y, c.z]) : normal)).normalize();
      w.crossVectors(n, t).normalize().multiplyScalar(width / 2);
      const k = pos.length / 3;
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pos.push(c.x + t.x * u * len * 0.5 + w.x * v, c.y + t.y * u * len * 0.5 + w.y * v, c.z + t.z * u * len * 0.5 + w.z * v);
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    left = at - d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* One continuous sleeve from inside the chest to the cuff, rebuilt from shoulder, elbow and wrist
   positions, so there is no joint to see and the cloth creases where the arm bends. */
function createSleeve(THREE, { side, mat, radii, color, surf = [0.93, 0, 0.45], layer = 'wool', frost = 0, seg = 48, rad = 18, inner = 0.085 }) {
  const cols = rad + 1;
  const count = (seg + 1) * cols;
  const rest = new Float32Array(count * 3), idx = [];
  for (let i = 0; i <= seg; i++) {
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * Math.PI * 2;
      rest.set([Math.sin(a) * radii[2], Math.cos(a) * radii[2], (i / seg) * 0.8], (i * cols + j) * 3);
    }
  }
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < rad; j++) {
      const a = i * cols + j, b = a + 1, c = a + cols, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(rest, 3));
  g.setIndex(idx);
  const geo = bake(THREE, [{
    g, c: color, s: surf, t: layer,
    // darker along the seam, frost on the crown of the shoulder
    cf: (p, c) => { const a = Math.atan2(p.x, p.y); c.multiplyScalar(1 - 0.35 * bell(Math.abs(a) - Math.PI, 0.12)); },
    frost: (p) => frost * bell(p.z - 0.1, 0.12) * Math.max(0, p.y / radii[2]),
  }]);
  const m = mesh(THREE, new THREE.Group(), geo, mat);
  m.frustumCulled = false;
  const P = geo.attributes.position, N = geo.attributes.normal;
  P.setUsage(THREE.DynamicDrawUsage); N.setUsage(THREE.DynamicDrawUsage);

  const P0 = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Vector3(), W = new THREE.Vector3();
  const u0 = new THREE.Vector3(), u1 = new THREE.Vector3(), u2 = new THREE.Vector3(), bend = new THREE.Vector3();
  const c = new THREE.Vector3(), T = new THREE.Vector3(), U = new THREE.Vector3(), V = new THREE.Vector3(), q = new THREE.Vector3();
  const last = new Float32Array(9);
  // point at arc length s along P0-S-E-W with rounded corners
  function along(s, l0, l1, out) {
    const corner = (at, C, a, b, f) => {
      const k = (s - (at - f)) / (2 * f);
      return out.copy(C).addScaledVector(a, -f * (1 - k) ** 2).addScaledVector(b, f * k * k);
    };
    const f0 = Math.min(l0, 0.07), f1 = 0.085;
    if (s < l0 - f0) return out.copy(P0).addScaledVector(u0, s);
    if (s < l0 + f0) return corner(l0, S, u0, u1, f0);
    if (s < l0 + l1 - f1) return out.copy(S).addScaledVector(u1, s - l0);
    if (s < l0 + l1 + f1) return corner(l0 + l1, E, u1, u2, f1);
    return out.copy(E).addScaledVector(u2, s - l0 - l1);
  }
  function set(s0, e0, w0) {
    const now = [s0.x, s0.y, s0.z, e0.x, e0.y, e0.z, w0.x, w0.y, w0.z];
    let moved = 0;
    for (let i = 0; i < 9; i++) moved += Math.abs(now[i] - last[i]);
    if (moved < 0.004) return; // the breathing alone is not worth a rebuild
    last.set(now);
    S.copy(s0); E.copy(e0); W.copy(w0);
    u2.subVectors(W, E).normalize();
    W.addScaledVector(u2, -0.045); // ends inside the cuff
    P0.set(S.x - side * inner, S.y - 0.035, S.z - 0.01);
    u0.subVectors(S, P0); u1.subVectors(E, S);
    const l0 = u0.length(), l1 = u1.length(), l2 = W.distanceTo(E);
    u0.normalize(); u1.normalize();
    bend.subVectors(u2, u1);
    const bent = Math.min(1, bend.length() * 0.8);
    bend.normalize();
    const total = l0 + l1 + l2;
    const stations = [0, l0, l0 + l1 * 0.5, l0 + l1, l0 + l1 + l2 * 0.45, total];
    U.set(0, 1, 0);
    for (let i = 0; i <= seg; i++) {
      const s = (i / seg) * total;
      along(s, l0, l1, c);
      along(Math.max(0, s - 0.012), l0, l1, q);
      along(Math.min(total, s + 0.012), l0, l1, T).sub(q).normalize();
      U.addScaledVector(T, -U.dot(T)).normalize();
      V.crossVectors(T, U);
      let k = 0;
      while (k < 4 && s > stations[k + 1]) k++;
      const f = clamp01((s - stations[k]) / Math.max(1e-4, stations[k + 1] - stations[k]));
      let r = radii[k] + (radii[k + 1] - radii[k]) * smooth(f);
      if (i === 0) r *= 0.3;
      const d = s - l0 - l1;
      for (let j = 0; j <= rad; j++) {
        const a = (j / rad) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const nx = U.x * ca + V.x * sa, ny = U.y * ca + V.y * sa, nz = U.z * ca + V.z * sa;
        const inside = Math.max(0, nx * bend.x + ny * bend.y + nz * bend.z);
        const fold = 1
          + Math.sin(d * 165 + sa * 1.6) * bell(d, 0.075) * (0.035 + 0.13 * inside * bent) // elbow creases
          + 0.07 * bell(d, 0.05) * (1 - inside) * bent
          + Math.sin(s * 74 + a * 2) * 0.016 + Math.sin(s * 33 - a * 3 + 1) * 0.022 * smoothstep(l0, l0 + 0.08, s)
          + Math.sin(d * 120 - a) * bell(total - s - 0.06, 0.05) * 0.05 // gathered at the wrist
          - 0.065 * bell(Math.abs(a - Math.PI), 0.14) - 0.03 * bell(Math.abs(a - 1.2), 0.1);
        P.setXYZ(i * cols + j, c.x + nx * r * fold, c.y + ny * r * fold, c.z + nz * r * fold);
      }
    }
    geo.computeVertexNormals();
    for (let i = 0; i <= seg; i++) { // weld the normals where the tube closes
      const a = i * cols, b = a + rad;
      q.set(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize();
      N.setXYZ(a, q.x, q.y, q.z); N.setXYZ(b, q.x, q.y, q.z);
    }
    P.needsUpdate = true; N.needsUpdate = true;
  }
  return { mesh: m, set };
}

/* A glove as one mesh: the fingers bend joint by joint on the CPU. Grip anchor at its origin,
   fingers +Z, back of hand +Y. */
function createHand(THREE, { side, mat, s, glove, seam, lowPoly }) {
  const gl = [0.56, 0, 0.16];
  const inner = -side; // thumb faces the body's centre line
  const q = (n) => Math.max(5, Math.round(n * (lowPoly ? 0.54 : 0.92)));
  const scale = (v) => v.map((k) => k * s);
  const lens = [0.079, 0.092, 0.087, 0.067];
  const knuckleX = lens.map((_, i) => -inner * (i - 1.5) * 0.0243);
  const parts = [
    // palm, with knuckles pushing through the leather and a padded heel
    { g: loft(THREE, [[-0.086, 0.031, 0.024], [-0.062, 0.033, 0.022], [-0.04, 0.043, 0.023], [-0.01, 0.052, 0.022], [0.012, 0.052, 0.019], [0.028, 0.044, 0.012]], { seg: q(28), sub: q(4), cap: true, capTop: true, mod: (p) => {
      const back = p.z < 0 ? 1 : 0;
      for (const x of knuckleX) p.z -= back * 0.0058 * bell(p.x - x, 0.0085) * bell(p.y - 0.014, 0.011);
      for (const x of knuckleX) p.z -= back * 0.002 * bell(p.x - x * 0.7, 0.004) * bell(p.y + 0.022, 0.03);
      if (!back) p.z += 0.007 * bell(p.x - inner * 0.028, 0.018) * bell(p.y + 0.038, 0.028);
    } }), c: glove, s: gl, t: 'leather', ts: 14, r: [Math.PI / 2, 0, 0], p: [0, 0.031 * s, 0], sc: s },
    // gauntlet flare, its piping and a strap button
    { g: lathe(THREE, [[0.035, 0], [0.04, 0.012], [0.047, 0.03], [0.058, 0.054], [0.055, 0.055], [0.044, 0.032]], q(22)), c: glove, s: gl, t: 'leather', ts: 14, r: [-Math.PI / 2, 0, 0], p: [0, 0.031 * s, -0.064 * s], sc: [s, s, s * 0.8] },
    { g: new THREE.TorusGeometry(0.0365 * s, 0.0026 * s, 5, q(22)), c: seam, s: gl, t: 'leather', p: [0, 0.031 * s, -0.064 * s], sc: [1, 0.82, 1] },
    { g: new THREE.SphereGeometry(0.0062 * s, q(9), 6), c: PAL.brass, s: [0.3, 0.8, 0.1], p: scale([0, 0.0555, -0.06]) },
  ];
  // three raised points stitched down the back
  for (let i = -1; i <= 1; i++) {
    parts.push({ g: sweep(THREE, [[i * 0.015, 0.0525, -0.052], [i * 0.019, 0.0545, -0.028], [i * 0.022, 0.0535, -0.006]].map(scale), [0.0009 * s, 0.0022 * s, 0.0009 * s], { seg: q(10), rad: 5 }), c: seam, s: gl, t: 'leather' });
  }
  const ranges = [];
  let at = 0;
  for (const p of parts) at += p.g.attributes.position.count;
  for (let i = 0; i < 4; i++) {
    const len = lens[i] * s, x = knuckleX[i] * s, y = 0.031 * s, z = 0.02 * s;
    const j2 = 0.45, j3 = 0.73;
    const swell = (t) => 1 + 0.1 * bell(t - j2 - 0.05, 0.05) + 0.08 * bell(t - j3 - 0.03, 0.045) - 0.06 * bell(t - 0.27, 0.09) - 0.05 * bell(t - 0.6, 0.07);
    const finger = [
      { g: sweep(THREE, [[x, y, z - 0.016 * s], [x, y + 0.001 * s, z + len * 0.5], [x, y, z + len]], [0.0146 * s, 0.0132 * s, 0.0106 * s], { seg: q(14), rad: q(11), cap: false,
        mod: (t, a) => swell(t) * (1 + 0.055 * bell(Math.sin(a), 0.16)) * (1 - 0.05 * bell(t - j2, 0.015) - 0.05 * bell(t - j3, 0.015)) }), c: glove, s: gl, t: 'leather', ts: 14 },
      { g: new THREE.SphereGeometry(0.0106 * s, q(10), q(7), 0, Math.PI * 2, 0, Math.PI / 2), c: glove, s: gl, t: 'leather', ts: 14, p: [x, y, z + len], r: [Math.PI / 2, 0, 0], sc: [1, 1.15, 1] },
    ];
    const n = finger.reduce((sum, p) => sum + p.g.attributes.position.count, 0);
    ranges.push({ from: at, to: at + n, y, z, joints: [z, z + len * j2, z + len * j3] });
    at += n;
    parts.push(...finger);
  }
  const thumb = sweep(THREE, [[inner * 0.028, 0.02, -0.048], [inner * 0.056, 0.014, -0.02], [inner * 0.064, 0.004, 0.012], [inner * 0.063, -0.004, 0.036]].map(scale), [0.022 * s, 0.0165 * s, 0.0135 * s, 0.0112 * s], { seg: q(18), rad: q(12), mod: (t) => 1 + 0.09 * bell(t - 0.66, 0.05) - 0.05 * bell(t - 0.45, 0.08) });
  const tip = new THREE.SphereGeometry(0.0112 * s, q(10), q(7));
  const thumbRange = { from: at, to: at + thumb.attributes.position.count + tip.attributes.position.count, base: scale([inner * 0.028, 0.02, -0.048]) };
  parts.push({ g: thumb, c: glove, s: gl, t: 'leather', ts: 14 }, { g: tip, c: glove, s: gl, t: 'leather', ts: 14, p: scale([inner * 0.063, -0.004, 0.036]) });

  const geo = bake(THREE, parts);
  const group = new THREE.Group(); // rotates about the grip anchor
  group.position.set(0, -0.034 * s, 0.078 * s);
  const m = mesh(THREE, group, geo, mat);
  m.frustumCulled = false;
  const P = geo.attributes.position, N = geo.attributes.normal;
  P.setUsage(THREE.DynamicDrawUsage); N.setUsage(THREE.DynamicDrawUsage);
  const restP = P.array.slice(), restN = N.array.slice();
  const state = new Float32Array(5).fill(99);
  const blend = 0.009 * s;
  // rotate about the X axis through (y0,z0), blended by w
  let py, pz, ny, nz;
  const turn = (angle, y0, z0, w) => {
    if (w <= 0) return;
    const c = Math.cos(angle * w), k = Math.sin(angle * w), dy = py - y0, dz = pz - z0;
    py = y0 + dy * c - dz * k; pz = z0 + dy * k + dz * c;
    const a = ny * c - nz * k;
    nz = ny * k + nz * c; ny = a;
  };
  function set(curl, taps) {
    let diff = Math.abs(curl - state[4]);
    for (let i = 0; i < 4; i++) diff += Math.abs(taps[i] - state[i]);
    if (diff < 0.006) return;
    state.set(taps); state[4] = curl;
    ranges.forEach((r, f) => {
      const a1 = curl * 0.95 - taps[f], a2 = curl * 0.82 + 0.13, a3 = curl * 0.5 + 0.1;
      for (let i = r.from; i < r.to; i++) {
        const o = i * 3, z0 = restP[o + 2];
        py = restP[o + 1]; pz = z0; ny = restN[o + 1]; nz = restN[o + 2];
        turn(a3, r.y, r.joints[2], smoothstep(-blend, blend, z0 - r.joints[2]));
        turn(a2, r.y, r.joints[1], smoothstep(-blend, blend, z0 - r.joints[1]));
        turn(a1, r.y, r.joints[0], smoothstep(-blend, blend, z0 - r.joints[0]));
        P.array[o + 1] = py; P.array[o + 2] = pz; N.array[o + 1] = ny; N.array[o + 2] = nz;
      }
    });
    const [, by, bz] = thumbRange.base;
    for (let i = thumbRange.from; i < thumbRange.to; i++) {
      const o = i * 3, z0 = restP[o + 2];
      py = restP[o + 1]; pz = z0; ny = restN[o + 1]; nz = restN[o + 2];
      turn(curl * 0.42, by, bz, smoothstep(0, 0.035 * s, z0 - bz));
      P.array[o + 1] = py; P.array[o + 2] = pz; N.array[o + 1] = ny; N.array[o + 2] = nz;
    }
    P.needsUpdate = true; N.needsUpdate = true;
  }
  set(0.18, [0, 0, 0, 0]);
  return { group, set };
}

export function createArm(THREE, { side, mat, s = 1, L2, upperRadii, foreRadii, sleeve, cuff, cuffColor, glove, seam = 0x8d949c, buttons = true, lowPoly = false, layer = 'wool', surf, frost = 0, inner }) {
  const fore = new THREE.Group(), wrist = new THREE.Group();
  const q = (n) => Math.max(5, Math.round(n * (lowPoly ? 0.65 : 1)));
  const end = foreRadii[foreRadii.length - 1];
  const radii = [upperRadii[0] * 0.95, upperRadii[0], upperRadii[1], Math.max(upperRadii[upperRadii.length - 1], foreRadii[0]) * 1.02, foreRadii[1], end * 0.96];
  const slv = createSleeve(THREE, { side, mat, radii, color: sleeve, layer, surf, frost, inner, seg: lowPoly ? 36 : 48, rad: lowPoly ? 12 : 18 });

  // turned-back cuff with a rolled edge, stitching and buttons
  const ring = (z, r, tube, c, sf) => ({ g: new THREE.TorusGeometry(r, tube, 6, q(26)), c, s: sf, p: [0, 0, z] });
  const parts = [
    { g: sweep(THREE, [[0, 0, L2 - 0.135], [0, 0, L2 - 0.08], [0, 0, L2 - 0.018]], [end * 1.12, end * 1.18, end * 1.24], { seg: q(8), rad: q(24), cap: false, mod: (t, a) => 1 + Math.sin(a * 2 + t * 5) * 0.012 - 0.04 * bell(Math.abs(a - Math.PI), 0.12) }), c: cuffColor, s: [0.92, 0, 0.45], t: layer },
    ring(L2 - 0.018, end * 1.215, 0.0065 * s, cuff, [0.4, 0.7, 0.2]),
    ring(L2 - 0.135, end * 1.125, 0.0052 * s, cuff, [0.4, 0.7, 0.2]),
  ];
  for (const [z, r] of [[L2 - 0.031, end * 1.235], [L2 - 0.122, end * 1.145]]) {
    const loop = Array.from({ length: 25 }, (_, i) => [Math.sin((i / 24) * Math.PI * 2) * r, Math.cos((i / 24) * Math.PI * 2) * r, z]);
    parts.push({ g: stitches(THREE, loop, { step: 0.013, len: 0.007, normal: (p) => [p[0], p[1], 0] }), c: cuff, s: [0.7, 0.2, 0] });
  }
  if (buttons) {
    for (let i = 0; i < 3; i++) {
      const p = [side * end * 1.2, 0.012, L2 - 0.108 + i * 0.033];
      parts.push({ g: new THREE.SphereGeometry(0.0115 * s, q(10), q(7)), c: PAL.brass, s: [0.3, 0.8, 0.1], p, sc: [0.55, 1, 1] });
      parts.push({ g: new THREE.TorusGeometry(0.0115 * s, 0.0022 * s, 4, q(12)), c: 0x8a6428, s: [0.4, 0.8, 0.1], p, r: [0, Math.PI / 2, 0] });
    }
  }
  mesh(THREE, fore, bake(THREE, parts), mat);

  const hand = createHand(THREE, { side, mat, s, glove, seam, lowPoly });
  wrist.add(hand.group);
  return { sleeve: slv, fore, wrist, glove: hand.group, hand, curl: 0.2 };
}

/* ------------------------------------------------------------------ the Conductor */

const MOODS = {
  calm: { color: PAL.green, power: 0.9, flicker: 0.06, speed: 3.5, iris: 0.45 },
  pleased: { color: 0x7ee08c, power: 1.25, flicker: 0.18, speed: 1.7, iris: 0.62 },
  wary: { color: PAL.amber, power: 1.05, flicker: 0.15, speed: 7, iris: 0.34 },
  angry: { color: PAL.red, power: 1.35, flicker: 0.34, speed: 15, iris: 0.22 },
};

function lensMaterial(THREE) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(PAL.green) }, power: { value: 1 }, time: { value: 0 }, iris: { value: 0.45 } },
    vertexShader: `varying vec2 vP; varying vec3 vDir;
      void main(){ vP=position.xy/.112;
        vec3 cam=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz; vDir=cam-position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform vec3 color; uniform float power, time, iris; varying vec2 vP; varying vec3 vDir;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      // air bubbles trapped in one layer of the casting
      float bubbles(vec2 p, float scale){ vec2 c=floor(p*scale), f=fract(p*scale)-.5;
        vec2 o=vec2(h(c),h(c+7.1))-.5; float r=.05+.13*h(c+3.3), d=length(f-o*.6);
        return step(.72,h(c+1.7))*(smoothstep(r,r*.55,d)*.5-smoothstep(r*.6,0.,d)*.35+smoothstep(r*.35,0.,length(f-o*.6-vec2(-r*.35,r*.35)))); }
      void main(){
        float r=length(vP);
        vec2 par = vDir.xy/max(vDir.z,.2);
        // a flame burning behind the glass: parallax makes the lamp look hollow
        vec2 q=vP + par*.55;
        q.x+=sin(q.y*5.+time*7.)*.035*(q.y+.6);
        float flame=exp(-dot(q*vec2(1.5,.85),q*vec2(1.5,.85))/(iris*iris*.55));
        float ring=.5+.5*cos(r*34.);                       // stepped Fresnel lens
        float deep=.5+.5*cos(length(vP+par*.28)*21.);      // a second ring set further back
        float body=(1.-smoothstep(.15,1.05,r))*.55+.2;
        float cage=1.-.45*(smoothstep(.035,.0,abs(q.x-par.x*.2))+smoothstep(.035,.0,abs(q.y-par.y*.2)))*step(iris*.9,r);
        vec3 c=color*(body*(.55+.42*ring*smoothstep(.2,.55,r)+.2*deep)*cage + flame*1.5);
        c+=mix(color,vec3(1.,.95,.8),.7)*pow(flame,3.)*1.6;
        float bb = bubbles(vP+par*.12, 9.) + bubbles(vP+par*.3+3.7, 14.)*.7;
        c+=color*bb*.9;
        // soot and old condensation, thickest round the rim
        float n = vn(vP*5.)*.6 + vn(vP*14.)*.3 + vn(vP*41.)*.1;
        float grime = smoothstep(.45,1.0, r + (n-.5)*.9);
        c*=1. - grime*.62 - smoothstep(.62,.8,vn(vP*3.+11.))*.14;
        c*=power*(1.-smoothstep(.86,1.,r)*.75);
        c+=vec3(.012,.014,.018)*(1.+ring) + vec3(.02,.028,.032)*grime*n;
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function smudgeTexture(THREE) {
  return canvasTex(THREE, 256, 256, (g) => {
    g.fillStyle = '#101010'; g.fillRect(0, 0, 256, 256);
    let seed = 23;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 90; i++) {
      const x = rnd() * 256, y = rnd() * 256, r = 4 + rnd() * 26, f = g.createRadialGradient(x, y, 0, x, y, r);
      f.addColorStop(0, `rgba(190,190,190,${0.1 + rnd() * 0.3})`); f.addColorStop(1, 'rgba(190,190,190,0)');
      g.fillStyle = f; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.strokeStyle = 'rgba(170,170,170,.5)';
    for (let i = 3; i < 26; i += 3) { g.beginPath(); g.ellipse(76, 170, i, i * 1.35, 0.4, 0, 7); g.stroke(); }
  });
}

function crackTexture(THREE) {
  return canvasTex(THREE, 256, 256, (g) => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    g.lineCap = 'round';
    const hub = [156, 98];
    const spokes = [];
    for (let i = 0; i < 9; i++) {
      let a = (i / 9) * Math.PI * 2 + rnd() * 0.5, [px, py] = hub;
      const pts = [[px, py]];
      for (let k = 0; k < 6; k++) { a += (rnd() - 0.5) * 0.7; px += Math.cos(a) * 26; py += Math.sin(a) * 26; pts.push([px, py]); }
      spokes.push(pts);
    }
    const line = (pts, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...p)); g.stroke(); };
    for (const s of spokes) { line(s, 5, 'rgba(0,0,0,.9)'); line(s.map(([a, b]) => [a + 2, b + 1]), 1.6, 'rgba(235,245,255,.85)'); }
    for (const k of [1, 2]) { const ring = [...spokes.map((s) => s[k]), spokes[0][k]]; line(ring, 3, 'rgba(0,0,0,.8)'); line(ring, 1, 'rgba(225,240,255,.7)'); }
  });
}

const COAT = 0x2e3441, COAT_DARK = 0x20242e, BRASS = [0.32, 0.8, 0.15], CLOTH = [0.93, 0, 0.5], IRON = [0.52, 0.55, 0.45];

// Brass and braid for the real coat, laid on its surface.
function trim(THREE, body, mat) {
  const [sx, sy] = body.size.shoulder, neck = body.size.neck[1];
  const on = (x, y, off = 0.004) => { const p = body.surface([x, y, 1], [0, 0, -1], 'coat'); return p && [p[0], p[1], p[2] + off]; };
  const over = (x, z, off = 0.004) => { const p = body.surface([x, neck + 0.4, z], [0, -1, 0], 'coat'); return p && [p[0], p[1] + off, p[2]]; };
  const GOLD = { c: 0xc79a48, s: [0.36, 0.75, 0.2], t: 'brass' }, CORD = { c: 0xb98a3e, s: [0.7, 0.35, 0.3], t: 'knit', ts: 18 };
  const parts = [], z0 = body.size.shoulder[2];
  const line = (pts) => pts.filter(Boolean);
  for (const s of [-1, 1]) {
    // shoulder boards with a bullion fringe
    const board = line([0.42, 0.6, 0.8, 0.98].map((k) => over(s * sx * k, z0, 0.007)));
    if (board.length > 2) {
      parts.push({ g: sweep(THREE, board, 0.036, { seg: 14, rad: 10, flat: 0.22 }), c: 0x14161d, s: [0.85, 0, 0.3], t: 'wool' });
      for (const d of [-0.03, 0.03]) parts.push({ g: sweep(THREE, board.map(([x, y, z]) => [x, y + 0.004, z + d]), 0.004, { seg: 14, rad: 6 }), ...CORD });
      const [ex, ey, ez] = board.at(-1);
      parts.push({ g: new THREE.CylinderGeometry(0.009, 0.009, 0.006, 12), ...GOLD, p: [board[0][0], board[0][1] + 0.01, board[0][2]] });
      for (let i = -4; i <= 4; i++) parts.push({ g: sweep(THREE, [[ex, ey, ez + i * 0.0085], [ex + s * 0.018, ey - 0.014, ez + i * 0.0092], [ex + s * 0.021, ey - 0.05, ez + i * 0.0095]], 0.0045, { seg: 6, rad: 5 }), ...CORD });
    }
  }
  // aiguillette: two braided loops from his right shoulder to the lapel
  for (const [drop, r] of [[0.15, 0.0065], [0.2, 0.0055]]) {
    const a = [-sx * 0.86, sy + 0.005], b = [-0.075, neck - 0.17];
    const pts = line([0, 0.2, 0.4, 0.6, 0.8, 1].map((k) => on(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k - Math.sin(k * Math.PI) * drop * 0.75, 0.009)));
    if (pts.length > 3) parts.push({ g: sweep(THREE, pts, r, { seg: 48, rad: 7, mod: (t, q) => 1 + Math.sin(t * 150 + q * 2) * 0.16 }), ...CORD });
  }
  // number plate on the breast, punch chain below it
  const badge = on(0.105, neck - 0.16, 0.006);
  if (badge) {
    parts.push({ g: new THREE.BoxGeometry(0.052, 0.03, 0.005), ...GOLD, p: badge });
    parts.push({ g: new THREE.BoxGeometry(0.042, 0.02, 0.006), c: 0x1b1512, s: [0.6, 0.3, 0], t: 'flat', p: [badge[0], badge[1], badge[2] + 0.001] });
  }
  const chain = line([0, 0.25, 0.5, 0.75, 1].map((k) => on(0.03 + k * 0.1, neck - 0.33 - Math.sin(k * Math.PI) * 0.035, 0.007)));
  if (chain.length > 3) parts.push({ g: sweep(THREE, chain, 0.0042, { seg: 60, rad: 6, mod: (t) => 1 + Math.sin(t * 190) * 0.45 }), ...GOLD });
  // what the collar closes on
  parts.push({ g: new THREE.CylinderGeometry(0.058, 0.066, 0.1, 20), c: 0x15171c, s: [0.9, 0, 0], t: 'wool', p: [0, neck - 0.01, body.size.neck[2] + 0.012] });
  const holder = new THREE.Group();
  mesh(THREE, holder, bake(THREE, parts), mat);
  body.attach('spine_03', holder);
}

export function createConductor(THREE, { standing = false } = {}) {
  const group = new THREE.Group();
  group.name = 'conductor';
  const mat = solidMaterial(THREE, { rim: 0.11 });
  const noise = (p) => Math.abs(Math.sin(p.x * 127.1 + p.y * 311.7 + p.z * 74.7) * 43758.5453) % 1;
  const frostTop = (amt, bias = 0) => (p, n) => clamp01(Math.max(0, n.y) * amt + bias + (noise(p) - 0.62) * 0.35);
  const waistY = standing ? 1.05 : 0.55;
  const lift = waistY - 0.55;

  /* lower coat: skirt and lap, standing on the floor */
  const folds = (amp, k) => (p, a, v) => { const f = 1 + Math.sin(a * k + Math.sin(v * 5) * 0.8) * amp * (1 - v * 0.6); p.x *= f; p.z *= f; };
  mesh(THREE, group, bake(THREE, [
    {
      g: loft(THREE, [[0.02, 0.4, 0.29, 0.03, 2.4], [0.12, 0.37, 0.27, 0.03, 2.4], [0.36, 0.35, 0.29, 0.07, 2.6], [0.52, 0.34, 0.3, 0.07, 2.8], [0.62, 0.3, 0.24, 0.02, 2.6], [0.7, 0.26, 0.18, 0, 2.4]], { seg: 44, sub: 2, mod: folds(0.07, 13), capTop: true }),
      c: COAT_DARK, s: CLOTH, frost: (p) => clamp01((0.22 - p.y) * 3.2 + (noise(p) - 0.6) * 0.5),
    },
  ]).scale(1, standing ? 1.68 : 1, standing ? 0.78 : 1), mat);

  /* torso */
  const torso = new THREE.Group();
  group.add(torso);
  const chest = new THREE.Group();
  torso.add(chest);
  const rings = [[-0.04, 0.29, 0.2, 0, 2.5], [0.1, 0.285, 0.2, 0, 2.5], [0.3, 0.36, 0.235, 0.01, 2.6], [0.47, 0.445, 0.23, 0, 2.9], [0.59, 0.49, 0.195, -0.01, 3.1], [0.66, 0.43, 0.16, -0.01, 2.9], [0.71, 0.21, 0.12, 0, 2.2], [0.74, 0.09, 0.085, 0, 2]];
  // front surface depth at (x, y), so trim sits exactly on the coat
  const front = (x, y) => {
    let i = 0;
    while (i < rings.length - 2 && y > rings[i + 1][0]) i++;
    const a = rings[i], b = rings[i + 1], k = clamp01((y - a[0]) / (b[0] - a[0]));
    const l = (j) => a[j] + (b[j] - a[j]) * k;
    return l(3) + l(2) * Math.max(0, 1 - Math.abs(x / l(1)) ** l(4)) ** (1 / l(4));
  };
  const crease = (x, y) => Math.sin(y * 118 + Math.sin(x * 17) * 2.2) * bell(y - 0.17, 0.085) * 0.022 // bunched at the waist
    + Math.sin((y + Math.abs(x) * 0.85) * 82) * bell(Math.abs(x) - 0.27, 0.11) * bell(y - 0.36, 0.14) * 0.024 // pulled from the armpits
    + Math.sin(x * 46 + y * 9) * bell(y - 0.04, 0.1) * 0.018;
  const chestFolds = (p) => { const f = 1 + crease(p.x, p.y); p.x *= f; p.z *= f; };
  const parts = [
    { g: loft(THREE, rings, { seg: 48, sub: 6, mod: chestFolds, capTop: true }), c: COAT, s: CLOTH, cf: (p, c) => c.multiplyScalar(1 + crease(p.x, p.y) * 9), frost: (p, n) => clamp01((n.y - 0.45) * 0.9 + (p.y - 0.56) * 1.6) },
  ];
  // overlapping double-breasted front panel
  const flap = [];
  for (let j = 0; j <= 16; j++) {
    const y = 0.02 + (j / 16) * 0.55;
    for (let i = 0; i <= 12; i++) {
      const x = -0.17 + (i / 12) * 0.32;
      flap.push(x, y, front(x, y) * (1 + crease(x, y)) + 0.016);
    }
  }
  const fg = new THREE.BufferGeometry(), fi = [];
  for (let j = 0; j < 16; j++) for (let i = 0; i < 12; i++) { const a = j * 13 + i; fi.push(a, a + 1, a + 13, a + 1, a + 14, a + 13); }
  fg.setAttribute('position', new THREE.Float32BufferAttribute(flap, 3));
  fg.setIndex(fi);
  fg.computeVertexNormals();
  parts.push({ g: fg, c: 0x333a49, s: CLOTH, frost: (p) => clamp01((p.y - 0.47) * 3.5) });
  // piping round the panel
  for (const x of [-0.17, 0.15]) {
    parts.push({ g: sweep(THREE, [0.02, 0.15, 0.3, 0.45, 0.57].map((y) => [x, y, front(x, y) + 0.018]), 0.0085, { seg: 14, rad: 5 }), c: 0x6b2420, s: [0.7, 0, 0.3] });
  }
  // saddle stitching: down the front panel, round the lapels, over the shoulders
  for (const x of [-0.152, 0.132]) {
    parts.push({ g: stitches(THREE, Array.from({ length: 14 }, (_, i) => { const y = 0.02 + i * 0.042; return [x, y, front(x, y) * (1 + crease(x, y)) + 0.0185]; })), c: 0x8793a6, s: [0.8, 0, 0] });
  }
  for (const side of [-1, 1]) {
    const seam = Array.from({ length: 12 }, (_, i) => { const x = side * (0.1 + i * 0.029), y = 0.645 - Math.max(0, i - 6) * 0.004; return [x, y, front(x, y) + 0.012]; });
    parts.push({ g: sweep(THREE, seam.map((p) => [p[0], p[1], p[2] - 0.008]), 0.0042, { seg: 20, rad: 5 }), c: COAT_DARK, s: CLOTH });
    parts.push({ g: stitches(THREE, seam.map((p) => [p[0], p[1] - 0.012, p[2]])), c: 0x77839a, s: [0.8, 0, 0] });
    // pocket flaps
    const flapY = 0.255, px = side * 0.215;
    parts.push({ g: sweep(THREE, [-0.065, 0, 0.065].map((d) => [px + d, flapY - Math.abs(d) * 0.05, front(px + d, flapY) + 0.012]), [0.012, 0.02, 0.012], { seg: 14, rad: 8, flat: 0.45 }), c: COAT, s: CLOTH });
    parts.push({ g: stitches(THREE, [-0.06, -0.02, 0.02, 0.06].map((d) => [px + d, flapY - 0.022, front(px + d, flapY - 0.022) + 0.016])), c: 0x77839a, s: [0.8, 0, 0] });
  }
  // two columns of brass buttons
  for (let i = 0; i < 4; i++) {
    const y = 0.205 + i * 0.105;
    for (const x of [-0.11, 0.095]) {
      const z = front(x, y) + 0.026;
      parts.push({ g: new THREE.SphereGeometry(0.027, 16, 10), c: PAL.brass, s: BRASS, p: [x, y, z - 0.004], sc: [1, 1, 0.55] });
      parts.push({ g: new THREE.TorusGeometry(0.027, 0.0045, 6, 20), c: 0x8a6428, s: BRASS, p: [x, y, z - 0.003] });
    }
  }
  // broad lapels turned back from the throat
  for (const side of [-1, 1]) {
    const pts = [[side * 0.035, 0.42], [side * 0.2, 0.56], [side * 0.165, 0.585], [side * 0.235, 0.63], [side * 0.075, 0.71], [side * 0.02, 0.6]];
    const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ShapeGeometry(shape);
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) P.setZ(i, front(P.getX(i), P.getY(i)) + 0.034);
    g.computeVertexNormals();
    parts.push({ g: stitches(THREE, [...pts, pts[0]].map(([x, y]) => { const cx = side * 0.13, cy = 0.585; const u = x + (cx - x) * 0.14, v = y + (cy - y) * 0.14; return [u, v, front(u, v) + 0.0365]; })), c: 0x9aa6b8, s: [0.8, 0, 0] });
    parts.push({ g, c: 0x3b4252, s: CLOTH, frost: (p) => clamp01((p.y - 0.58) * 4) });
    parts.push({ g: sweep(THREE, [...pts, pts[0]].map(([x, y]) => [x, y, front(x, y) + 0.038]), 0.0055, { seg: 24, rad: 4 }), c: 0x596573, s: [0.8, 0, 0.6] });
  }
  // shirt front and a small dark knot in the gap
  parts.push({ g: new THREE.CylinderGeometry(0.085, 0.1, 0.08, 18), c: COAT_DARK, s: CLOTH, p: [0, 0.73, 0] });
  // belt and buckle
  parts.push({ g: loft(THREE, [[0.085, 0.281, 0.203, 0.002, 2.5], [0.15, 0.292, 0.216, 0.003, 2.5]], { seg: 40, sub: 1 }), c: 0x14100f, s: [0.55, 0, 0.3] });
  parts.push({ g: profile(THREE, [[-0.04, 0.078], [0.04, 0.078], [0.04, 0.158], [-0.04, 0.158]], 0.018, 0.005), c: PAL.brass, s: BRASS, r: [0, Math.PI / 2, 0], p: [0, 0, front(0, 0.12) + 0.028] });
  parts.push({ g: new THREE.BoxGeometry(0.05, 0.048, 0.008), c: 0x14100f, s: [0.6, 0, 0.2], p: [0, 0.118, front(0, 0.12) + 0.04] });
  // epaulettes with brass fringe and hanging ice
  for (const side of [-1, 1]) {
    parts.push({ g: profile(THREE, [[-0.085, 0], [0.085, 0], [0.085, 0.022], [-0.085, 0.022]], 0.17, 0.008), c: 0x14161d, s: CLOTH, p: [side * 0.375, 0.652, -0.01], r: [0, 0, -side * 0.2], frost: frostTop(0.6) });
    parts.push({ g: sweep(THREE, [[side * 0.29, 0.692, 0.072], [side * 0.445, 0.66, 0.076], [side * 0.46, 0.66, -0.01], [side * 0.445, 0.66, -0.096], [side * 0.29, 0.692, -0.092]], 0.008, { seg: 24, rad: 6 }), c: PAL.brass, s: BRASS });
    parts.push({ g: new THREE.SphereGeometry(0.022, 12, 8), c: PAL.brass, s: BRASS, p: [side * 0.32, 0.697, -0.01], sc: [1, 0.6, 1] });
    for (let i = 0; i < 9; i++) parts.push({ g: new THREE.CylinderGeometry(0.0065, 0.005, 0.06, 6), c: 0xc79a48, s: BRASS, p: [side * 0.467, 0.622, -0.082 + i * 0.019], r: [0, 0, side * 0.16] });
    for (let i = 0; i < 5; i++) {
      const len = 0.03 + noise({ x: i, y: side, z: 2 }) * 0.045;
      parts.push({ g: new THREE.ConeGeometry(0.006, len, 5), c: 0xcfe2ec, s: [0.12, 0.2, 0.1], p: [side * (0.455 - i * 0.012), 0.6 - len / 2, 0.09 - i * 0.012 + 0.01], r: [Math.PI, 0, 0] });
    }
  }
  // braided cord from the right shoulder
  for (const drop of [0, 0.055]) {
    parts.push({ g: sweep(THREE, [[-0.31, 0.66, 0.1], [-0.26, 0.5 - drop, front(-0.26, 0.5 - drop) + 0.03], [-0.19, 0.46 - drop, front(-0.19, 0.46 - drop) + 0.045], [-0.1, 0.52, front(-0.1, 0.52) + 0.04]], 0.0075, { seg: 24, rad: 5, mod: (t, a) => 1 + Math.sin(t * 90 + a * 2) * 0.25 }), c: 0xc79a48, s: BRASS });
  }
  // high flared collar, open at the throat: it frames the lamp
  const collarRings = (k) => [[0.66, 0.185 * k, 0.145 * k, -0.01], [0.75, 0.185 * k, 0.16 * k, -0.035], [0.85, 0.215 * k, 0.185 * k, -0.06], [0.93, 0.245 * k, 0.2 * k, -0.075]];
  const collarShape = (p, a, v) => {
    const open = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); // 0 front, PI back
    p.y -= v * v * 0.1 * clamp01((1.7 - open) / 1.2);              // points dip toward the front
    p.y += v * 0.035 * clamp01((open - 2.2));
  };
  const collar = (k, c, s, frost) => ({ g: loft(THREE, collarRings(k), { seg: 28, sub: 3, a0: 0.62, a1: Math.PI * 2 - 0.62, mod: collarShape }), c, s, frost });
  parts.push(collar(1, COAT, CLOTH, (p) => clamp01((p.y - 0.82) * 5)));
  parts.push(collar(0.93, PAL.oxblood, [0.85, 0, 0.45]));
  for (const k of [1.012]) {
    for (const [v, drop] of [[0.9, 0.022], [0.17, 0]]) {
      const row = Array.from({ length: 30 }, (_, i) => {
        const a = 0.66 + (i / 29) * (Math.PI * 2 - 1.32), y = 0.66 + v * 0.26;
        const r = v > 0.5 ? [0.238, 0.196, -0.07] : [0.183, 0.151, -0.016];
        const p = { x: r[0] * k * Math.sin(a), y, z: r[2] + r[1] * k * Math.cos(a) };
        collarShape(p, a, v);
        return [p.x, p.y - drop * 0.2, p.z];
      });
      parts.push({ g: stitches(THREE, row, { normal: (p) => [p[0], 0, p[2] + 0.04] }), c: 0x7a869c, s: [0.8, 0, 0] });
    }
  }
  {
    const edge = [];
    for (let i = 0; i <= 24; i++) {
      const a = 0.62 + (i / 24) * (Math.PI * 2 - 1.24);
      const p = { x: 0.245 * Math.sin(a), y: 0.93, z: -0.075 + 0.2 * Math.cos(a) };
      collarShape(p, a, 1);
      edge.push([p.x, p.y, p.z]);
    }
    parts.push({ g: sweep(THREE, edge, 0.0095, { seg: 40, rad: 5 }), c: 0x3c4655, s: [0.75, 0, 0.6], frost: () => 0.58 });
    for (let i = 1; i < 24; i += 2) {
      const [x, y, z] = edge[i], len = 0.022 + noise({ x, y, z }) * 0.035;
      parts.push({ g: new THREE.ConeGeometry(0.0055, len, 5), c: 0xcfe2ec, s: [0.12, 0.2, 0.1], p: [x * 1.02, y - len / 2 - 0.004, z * 1.02], r: [Math.PI, 0, 0] });
    }
  }
  mesh(THREE, chest, bake(THREE, parts), mat);

  /* ticket punch swinging on its chain */
  const punch = new THREE.Group();
  punch.position.set(0.2, 0.44, front(0.2, 0.44) + 0.045);
  torso.add(punch);
  {
    const p = [{ g: new THREE.SphereGeometry(0.016, 10, 8), c: PAL.brass, s: BRASS }];
    for (let i = 0; i < 9; i++) p.push({ g: new THREE.TorusGeometry(0.014, 0.0033, 4, 8), c: 0xc79a48, s: BRASS, p: [0, -0.018 - i * 0.021, 0], r: [0, i % 2 ? Math.PI / 2 : 0, 0], sc: [0.8, 1, 1] });
    for (const s of [-1, 1]) {
      p.push({ g: sweep(THREE, [[s * 0.004, -0.225, 0], [s * 0.034, -0.27, 0], [s * 0.026, -0.32, 0], [s * 0.012, -0.335, 0]], 0.0085, { seg: 14, rad: 7 }), c: PAL.brass, s: BRASS });
      p.push({ g: sweep(THREE, [[s * 0.004, -0.225, 0], [-s * 0.022, -0.2, 0], [-s * 0.016, -0.176, 0]], [0.011, 0.012, 0.006], { seg: 8, rad: 7 }), c: 0xaab6c2, s: [0.3, 0.8, 0.1] });
    }
    p.push({ g: new THREE.CylinderGeometry(0.012, 0.012, 0.022, 12), c: 0x2a2d33, s: IRON, p: [0, -0.224, 0], r: [Math.PI / 2, 0, 0] });
    mesh(THREE, punch, bake(THREE, p), mat);
  }

  /* the lamp */
  const head = new THREE.Group();
  torso.add(head);
  const LENS_Y = 0.175, LENS_Z = 0.165, HEAD_S = 0.93;
  const iron = 0x343b46, ironD = 0x222730;
  const PAINT = { c: iron, s: IRON, t: 'chipped', ts: 4.5 };
  const top = (p, n) => clamp01((n.y - 0.45) * 1.3 + (noise(p) - 0.66) * 0.5);
  const hp = [];
  // neck pipe with bellows, sinking into the collar
  hp.push({ g: lathe(THREE, [[0.062, -0.08], [0.048, -0.06], [0.064, -0.045], [0.046, -0.03], [0.062, -0.012], [0.045, 0.004], [0.055, 0.03]], 18), c: ironD, s: IRON });
  // yoke that carries the lamp, with wing bolts
  hp.push({ g: sweep(THREE, [[-0.188, 0.17, 0], [-0.18, 0.06, 0], [-0.1, 0.012, 0], [0, 0.004, 0], [0.1, 0.012, 0], [0.18, 0.06, 0], [0.188, 0.17, 0]], 0.017, { seg: 24, rad: 7, flat: 1.5 }), c: iron, s: IRON });
  for (const s of [-1, 1]) {
    hp.push({ g: new THREE.CylinderGeometry(0.03, 0.03, 0.028, 8), c: PAL.brass, s: [0.5, 0.7, 0.4], p: [s * 0.198, 0.17, 0], r: [0, 0, Math.PI / 2] });
    hp.push({ g: new THREE.BoxGeometry(0.016, 0.085, 0.02), c: PAL.brass, s: [0.5, 0.7, 0.4], p: [s * 0.214, 0.17, 0], r: [s * 0.5, 0, 0] });
  }
  // cast body
  hp.push({ g: loft(THREE, [[0.022, 0.09, 0.075, 0, 3], [0.045, 0.145, 0.115, 0, 4], [0.07, 0.158, 0.125, 0, 4.5], [0.28, 0.158, 0.125, 0, 4.5], [0.31, 0.14, 0.11, 0, 3.5], [0.338, 0.08, 0.072, 0, 2]], { seg: 32, sub: 2, cap: true, capTop: true }), ...PAINT, frost: top });
  for (const y of [0.062, 0.288]) hp.push({ g: loft(THREE, [[y - 0.012, 0.165, 0.132, 0, 4.5], [y + 0.012, 0.165, 0.132, 0, 4.5]], { seg: 32, sub: 1 }), c: ironD, s: IRON, frost: top });
  for (const y of [0.062, 0.288]) for (const x of [-0.12, -0.06, 0.06, 0.12]) for (const z of [-0.133, 0.133]) {
    if (z > 0 && Math.abs(x) < 0.1) continue;
    hp.push({ g: new THREE.SphereGeometry(0.009, 6, 4), c: 0x565e69, s: [0.4, 0.7, 0.2], p: [x, y, z] });
  }
  // side doors: hinge barrels and a small round port
  for (const s of [-1, 1]) {
    hp.push({ g: profile(THREE, [[-0.075, 0.09], [0.075, 0.09], [0.075, 0.255], [-0.075, 0.255]], 0.014, 0.004), c: ironD, s: IRON, p: [s * 0.16, 0, -0.012] });
    hp.push({ g: new THREE.TorusGeometry(0.036, 0.009, 8, 20), c: PAL.brass, s: [0.5, 0.7, 0.4], p: [s * 0.17, 0.115, -0.012], r: [0, Math.PI / 2, 0] });
    for (const y of [0.11, 0.235]) hp.push({ g: new THREE.CylinderGeometry(0.01, 0.01, 0.04, 8), c: 0x565e69, s: IRON, p: [s * 0.167, y, -0.088] });
  }
  // chimney: louvred collar, two vent caps and a bail handle
  hp.push({ g: lathe(THREE, [[0.082, 0.33], [0.07, 0.345], [0.058, 0.35], [0.058, 0.39]], 24), c: iron, s: IRON });
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; hp.push({ g: new THREE.BoxGeometry(0.02, 0.03, 0.004), c: 0x050507, s: [1, 0, 0], p: [Math.sin(a) * 0.058, 0.37, Math.cos(a) * 0.058], r: [0, a, 0] }); }
  hp.push({ g: lathe(THREE, [[0.05, 0.386], [0.108, 0.39], [0.1, 0.402], [0.052, 0.418], [0.042, 0.422], [0.042, 0.437], [0.074, 0.44], [0.066, 0.452], [0.022, 0.468], [0.012, 0.472], [0.018, 0.484], [0, 0.492]], 32), ...PAINT, ts: 8, frost: top });
  hp.push({ g: sweep(THREE, [[-0.1, 0.33, -0.05], [-0.125, 0.45, -0.055], [-0.06, 0.52, -0.06], [0, 0.535, -0.06], [0.06, 0.52, -0.06], [0.125, 0.45, -0.055], [0.1, 0.33, -0.05]], 0.0085, { seg: 22, rad: 6 }), c: 0x565e69, s: [0.45, 0.65, 0.4] });
  // lens barrel and bolted bezel
  hp.push({ g: new THREE.CylinderGeometry(0.147, 0.155, 0.05, 40, 1, true), c: ironD, s: IRON, p: [0, LENS_Y, 0.143], r: [Math.PI / 2, 0, 0] });
  hp.push({ g: new THREE.RingGeometry(0.112, 0.148, 40), c: iron, s: IRON, p: [0, LENS_Y, LENS_Z + 0.004] });
  hp.push({ g: new THREE.TorusGeometry(0.122, 0.0135, 8, 32), c: PAL.brass, s: [0.42, 0.75, 0.45], p: [0, LENS_Y, LENS_Z + 0.01] });
  hp.push({ g: new THREE.CylinderGeometry(0.113, 0.113, 0.03, 40, 1, true), c: 0x0e0f12, s: [0.9, 0.2, 0.1], p: [0, LENS_Y, LENS_Z - 0.008], r: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.31;
    hp.push({ g: new THREE.CylinderGeometry(0.0095, 0.011, 0.014, 6), c: 0x6a737e, s: [0.4, 0.75, 0.3], p: [Math.sin(a) * 0.142, LENS_Y + Math.cos(a) * 0.142, LENS_Z + 0.012], r: [Math.PI / 2, 0, 0] });
  }
  // the deep hood over the lens: a heavy brow
  {
    const n = 30, m = 6, pos = [], idx = [];
    for (let j = 0; j <= m; j++) {
      const v = j / m;
      for (let i = 0; i <= n; i++) {
        const a = -2.05 + (i / n) * 4.1;
        const len = 0.2 * Math.max(0.1, Math.cos(a * 0.7)) ** 1.1;
        const r = 0.16 + v * 0.028;
        pos.push(Math.sin(a) * r, LENS_Y + Math.cos(a) * r - v * v * 0.012, LENS_Z - 0.015 + v * len);
      }
    }
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const lip = [];
    for (let i = 0; i <= n; i += 2) lip.push(pos.slice((m * (n + 1) + i) * 3, (m * (n + 1) + i) * 3 + 3));
    hp.push({ g, ...PAINT, ts: 6, frost: top });
    hp.push({ g: sweep(THREE, lip, 0.0095, { seg: 28, rad: 6 }), c: 0x565e69, s: [0.45, 0.65, 0.4], frost: top });
    for (let i = 3; i <= 27; i += 4) {
      const [x, y, z] = pos.slice((m * (n + 1) + i) * 3, (m * (n + 1) + i) * 3 + 3);
      if (y < LENS_Y + 0.06) continue;
      const len = 0.018 + noise({ x, y, z }) * 0.032;
      hp.push({ g: new THREE.ConeGeometry(0.0048, len, 5), c: 0xcfe2ec, s: [0.12, 0.2, 0.1], p: [x, y - len / 2 - 0.006, z - 0.004], r: [Math.PI, 0, 0] });
    }
  }
  mesh(THREE, head, bake(THREE, hp), mat);

  const lensMat = lensMaterial(THREE);
  const lens = mesh(THREE, head, new THREE.CircleGeometry(0.112, 40), lensMat, false);
  lens.position.set(0, LENS_Y, LENS_Z);
  // domed glass over it, carrying the highlights
  const dome = new THREE.SphereGeometry(0.21, 32, 8, 0, Math.PI * 2, 0, Math.asin(0.112 / 0.21));
  dome.rotateX(Math.PI / 2);
  dome.translate(0, 0, -0.21 * Math.cos(Math.asin(0.112 / 0.21)));
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.55, roughnessMap: smudgeTexture(THREE), metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const glass = mesh(THREE, head, dome, glassMat, false);
  glass.position.set(0, LENS_Y, LENS_Z + 0.003);
  const crackMat = new THREE.MeshBasicMaterial({ map: crackTexture(THREE), transparent: true, opacity: 0, depthWrite: false });
  const cracks = mesh(THREE, head, new THREE.CircleGeometry(0.112, 40), crackMat, false);
  cracks.position.set(0, LENS_Y, LENS_Z + 0.036);
  cracks.visible = false;
  const halo = glowSprite(THREE, PAL.green, 0.4, 0.2);
  halo.position.set(0, LENS_Y, LENS_Z + 0.1);
  head.add(halo);

  /* arms */
  const L1 = 0.42, L2 = 0.4;
  const armCfg = {
    mat, s: 1.22, L1, L2, upperRadii: [0.128, 0.108, 0.092], foreRadii: [0.092, 0.08, 0.07],
    sleeve: COAT, cuff: PAL.brass, cuffColor: 0x14161d, glove: 0xd6d9d8, frost: 0.68, inner: 0.1,
  };
  const armL = createArm(THREE, { ...armCfg, side: 1 });
  const armR = createArm(THREE, { ...armCfg, side: -1 });
  for (const a of [armL, armR]) torso.add(a.sleeve.mesh, a.fore, a.wrist);

  head.scale.setScalar(HEAD_S);
  const headAnchor = new THREE.Object3D();
  headAnchor.position.set(0, LENS_Y, LENS_Z);
  head.add(headAnchor);
  const handAnchor = new THREE.Object3D();
  handAnchor.position.set(0, -0.034 * armCfg.s, 0.078 * armCfg.s);
  armR.wrist.add(handAnchor);

  // with the real body loaded, the drawn coat and arms go and only the lamp stays
  const body = createBody(THREE, 'conductor', standing ? { seat: null } : { seat: 0.6, z: -0.05 });
  let ghost = null;
  if (body) {
    ghost = ghostParts(THREE, group);
    group.clear();
    group.add(body.group, head, handAnchor);
    head.scale.setScalar(0.86);
    trim(THREE, body, mat);
  }
  const size = body?.size;
  const rig = createRig(THREE, body ? {
    waistY: size.waist, shoulder: size.shoulder, L1: size.L1, L2: size.L2, hand: 1, neck: [0, size.neck[1] - size.waist, size.neck[2]],
    rest: standing ? [0.36, 0.96, 0.06] : [0.24, 0.79, 0.42], restDir: standing ? [0.05, -1, 0.15] : null,
    reachAt: [-0.12, 0.82 + lift, 0.6], aimAt: [0, 1.15 + lift, 1.6], aimGrip: [-0.12, size.shoulder[1] - 0.09, 0.24],
    real: true, selfGap: 0.1, selfGrip: [-0.26, 0.6 + lift, 0.34], selfPoint: [0, LENS_Y, LENS_Z + 0.075], selfHeadP: 0.14,
  } : {
    waistY, shoulder: [standing ? 0.5 : 0.42, 1.13 + lift, -0.01], L1, L2, hand: armCfg.s, neck: [0, 0.735, 0.03],
    rest: standing ? [0.6, 0.86, 0.08] : [0.25, 0.79, 0.47], restDir: standing ? [0.05, -1, 0.15] : null, reachAt: [-0.12, 0.82 + lift, 0.66], aimAt: [0, 1.15 + lift, 1.6], aimGrip: [-0.24, 1.1 + lift, 0.38],
    selfGrip: [-0.27, 1.01 + lift, 0.74], selfPoint: [0, LENS_Y, LENS_Z + 0.075], selfHeadP: 0.14,
  }, ghost ?? { group, torso, chest, head, armL, armR });

  /* lamp behaviour */
  const n0 = new THREE.Vector3();
  let mood = 'calm', crack = 0, stutter = 0;
  const color = new THREE.Color(MOODS.calm.color), goal = new THREE.Color();
  const lampState = { power: 0.9, iris: 0.45, flicker: 0.06, speed: 3.5 };
  const lensWorld = new THREE.Vector3();
  const setCrack = (v) => {
    crack = clamp01(v);
    cracks.visible = crack > 0.01;
    crackMat.opacity = crack;
  };
  rig.onPlay((name) => {
    if (name === 'hurt') { setCrack(crack + 0.6); stutter = 1.7; }
    else if (name === 'heal') stutter = 0;
    else if (name === 'fall') { setCrack(1); stutter = 1.6; }
  });
  const spill = (renderer, scene, camera) => {
    mat.userData.uniforms.lampPos.value.copy(lensWorld).applyMatrix4(camera.matrixWorldInverse);
  };
  group.traverse((o) => { if (o.isMesh && o.material === mat) o.onBeforeRender = spill; });

  let time = 0;
  function update(dt, t) {
    time = t;
    rig.update(dt, t);
    if (body) {
      body.apply(rig.pose, { l: ghost.armL.taps, r: ghost.armR.taps }, t, dt, rig.current());
      head.position.copy(body.head.position).add(n0.set(0, -0.07, -0.005).applyQuaternion(body.head.quaternion));
      head.quaternion.copy(body.head.quaternion);
      ghost.head.userData.selfPoint.set(0, LENS_Y, LENS_Z + 0.075).multiplyScalar(0.86).applyQuaternion(head.quaternion).add(head.position);
      handAnchor.position.copy(body.gun.position);
      handAnchor.quaternion.copy(body.gun.quaternion);
    }
    punch.rotation.z = Math.sin(t * 1.9) * 0.07 - torso.rotation.z * 0.8 - rig.pose.twist * 0.4;
    punch.rotation.x = -torso.rotation.x + Math.sin(t * 1.3) * 0.04;

    const m = MOODS[mood];
    const k = Math.min(1, dt * 6);
    color.lerp(goal.set(m.color), k);
    for (const key of ['power', 'iris', 'flicker', 'speed']) lampState[key] += (m[key] - lampState[key]) * k;
    const s = t * lampState.speed;
    let power = lampState.power * (1 + (Math.sin(s) * 0.5 + Math.sin(s * 2.7 + 1) * 0.35 + Math.sin(s * 6.1) * 0.15) * lampState.flicker);
    if (stutter > 0) {
      stutter -= dt;
      const step = Math.abs(Math.sin(Math.floor(t * 17) * 91.7) * 43758.5) % 1;
      if (step < 0.45) power *= 0.12 + step * 0.5;
    }
    if (rig.current() === 'heal') setCrack(crack - dt * 1.1);
    power *= Math.max(0, rig.pose.lamp);
    lensMat.uniforms.color.value.copy(color);
    lensMat.uniforms.power.value = power * 1.15;
    lensMat.uniforms.time.value = t;
    lensMat.uniforms.iris.value = lampState.iris;
    halo.material.color.copy(color);
    halo.material.opacity = 0.09 * power;
    mat.userData.uniforms.lampColor.value.copy(color).multiplyScalar(power * 0.38);
    group.userData.lampPower = power;
    group.updateWorldMatrix(true, false);
    head.updateWorldMatrix(true, false);
    lensWorld.set(0, LENS_Y, LENS_Z + 0.09).applyMatrix4(head.matrixWorld);
  }
  update(0, 0);

  group.userData = {
    lampColor: color, lampWorld: lensWorld, lampPower: 1, setCrack,
    setReachTarget: rig.setReachTarget, setAimTarget: rig.setAimTarget, setTableHeight: rig.setTableHeight, current: rig.current, body,
  };

  return {
    group, update, headAnchor, handAnchor,
    play(name) { return rig.play(name); },
    setMood(m) { if (MOODS[m]) mood = m; },
  };
}
