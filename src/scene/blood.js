// Blood: drops flung through the air, the marks they leave on the table, and slow pools.
// Everything is two instanced meshes, so a hit costs a couple of draw calls however messy it is.
import * as THREE from 'three';
import { canvasTexture } from './fx.js';
import { TABLE_Y, TABLE_W, TABLE_D } from './world.js';

const DROPS = 1300, MARKS = 1500;
const rnd = (k = 1) => (Math.random() - 0.5) * 2 * k;

// a ragged blot with a few satellites; white, tinted per instance
const blot = () => canvasTexture(128, 128, (g, s) => {
  g.translate(s / 2, s / 2);
  g.fillStyle = '#fff';
  g.beginPath();
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const r = 30 + Math.sin(a * 3 + 1) * 4 + Math.sin(a * 7 + 2) * 3.5 + Math.sin(a * 13) * 2;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.fill();
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4, d = 36 + ((i * 29) % 22);
    g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, 1 + ((i * 7) % 4), 0, 7); g.fill();
  }
});

export function createBlood(parent) {
  const map = blot();
  // what it reflects comes back red, or a pool under the lamp turns the colour of the lamp
  const wet = { color: 0xffffff, roughness: 0.34, metalness: 0, envMapIntensity: 0.7, specularColor: new THREE.Color(1, 0.16, 0.12), specularIntensity: 0.75 };
  const drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshPhysicalMaterial({ ...wet, emissive: 0x240202 }), DROPS);
  const marks = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshPhysicalMaterial({ ...wet, alphaMap: map, map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    MARKS,
  );
  for (const m of [drops, marks]) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    parent.add(m);
  }
  marks.receiveShadow = true;
  const air = [], down = [], rays = [], leaks = [];
  const N = new THREE.Vector3();
  let next = 0, enabled = true, dirty = false, flying = false;
  const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
  // one speck under the floor is always drawn, so the shaders are ready before the first hit
  const none = (m) => { m.setMatrixAt(0, M.makeScale(1e-4, 1e-4, 1e-4).setPosition(0, -5, 0)); m.instanceMatrix.needsUpdate = true; m.count = 1; };
  const shade = () => C.setRGB(0.085 + Math.random() * 0.07, 0.0016, 0.002);

  for (const m of [drops, marks]) { m.setColorAt(0, shade()); none(m); }

  function mark(x, z, size, { yaw = Math.random() * 6.3, long = 1, grow = 0.07 } = {}) {
    if (Math.abs(x) > TABLE_W / 2 - 0.02 || Math.abs(z) > TABLE_D / 2 - 0.02) return;
    const i = next++ % MARKS;
    down[i] = { p: new THREE.Vector3(x, TABLE_Y + 0.0022 + (i % 9) * 0.0001, z), q: new THREE.Quaternion().setFromAxisAngle(UP, yaw), size, long, grow, age: 0, run: 0 };
    paint(i);
  }
  // on a wall or a seat back; it runs down for a while
  function stick(p, normal, size, wait) {
    const i = next++ % MARKS;
    const level = normal.y > 0.7;
    const down0 = level ? new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize() : new THREE.Vector3(0, -1, 0).addScaledVector(normal, normal.y).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(normal, down0), normal, down0));
    down[i] = { p: p.clone().addScaledVector(normal, 0.004 + (i % 9) * 0.0003), q, size, long: 1, grow: 0.08, age: -wait, run: !level && Math.random() < 0.45 ? 1 + Math.random() * 2.6 : 0 };
    paint(i);
  }
  function paint(i) {
    marks.setColorAt(i, shade());
    marks.instanceColor.needsUpdate = true;
    dirty = true;
  }

  return {
    setEnabled(on) { enabled = on; if (!on) this.clear(); },
    get enabled() { return enabled; },
    /** Drops leave `at` mostly along `dir`; `force` is metres a second. */
    spray(at, dir, { n = 60, force = 2.6, spread = 0.5, size = 0.0085 } = {}) {
      if (!enabled) return;
      for (let i = 0; i < n && air.length < DROPS; i++) {
        const v = dir.clone().multiplyScalar(force * (0.25 + Math.random() ** 2));
        v.x += rnd(spread * force * 0.6); v.y += rnd(spread * force * 0.5) + 0.5; v.z += rnd(spread * force * 0.6);
        air.push({ p: at.clone().add(P.set(rnd(0.03), rnd(0.03), rnd(0.03))), v, r: size * (0.22 + Math.random() ** 3 * 1.5), age: 0 });
        drops.setColorAt(air.length - 1, shade());
      }
      if (drops.instanceColor) drops.instanceColor.needsUpdate = true;
    },
    /** What went past them: rays find the walls and seats behind, and mark them. */
    splash(at, dir, solid, { n = 26, spread = 0.42, size = 0.075 } = {}) {
      if (!enabled || !solid) return;
      for (let i = 0; i < n; i++) {
        const d = dir.clone().add(P.set(rnd(spread), rnd(spread * 0.8), rnd(spread))).normalize();
        rays.push({ at: at.clone(), d, solid, size: size * (0.3 + Math.random() ** 2 * 1.5) });
      }
    },
    /** Runs over the edge of the table nearest (x, z) and falls to the floor for `secs`. */
    leak(x, z, secs) {
      if (!enabled) return;
      const ex = TABLE_W / 2 - Math.abs(x), ez = TABLE_D / 2 - Math.abs(z);
      const at = new THREE.Vector3(x, TABLE_Y - 0.01, z);
      if (ex < ez) at.x = Math.sign(x) * (TABLE_W / 2 + 0.012); else at.z = Math.sign(z) * (TABLE_D / 2 + 0.012);
      leaks.push({ at, along: ex < ez ? 'z' : 'x', wait: 1.2, left: secs });
    },
    /** Spreads over a few seconds. */
    pool(x, z, size) {
      if (!enabled) return;
      mark(x, z, size, { grow: 5 });
      mark(x + rnd(size * 0.2), z + rnd(size * 0.2), size * 0.7, { grow: 7 });
    },
    update(dt) {
      for (let k = 0; k < 12 && rays.length; k++) {
        const r = rays.pop();
        const far = r.solid.cast(r.at, r.d, 0.1, 2.6, N);
        if (far) stick(r.at.addScaledVector(r.d, far), N, r.size, far / 9);
      }
      for (let i = leaks.length - 1; i >= 0; i--) {
        const l = leaks[i];
        l.left -= dt; l.wait -= dt;
        if (l.left <= 0) { leaks.splice(i, 1); continue; }
        if (l.wait > 0 || air.length >= DROPS) continue;
        l.wait = 0.03 + Math.random() * 0.12;
        const p = l.at.clone();
        p[l.along] += rnd(0.09);
        air.push({ p, v: new THREE.Vector3(rnd(0.03), -0.1, rnd(0.03)), r: 0.004 + Math.random() * 0.005, age: 0 });
        drops.setColorAt(air.length - 1, shade());
        drops.instanceColor.needsUpdate = true;
      }
      for (let i = air.length - 1; i >= 0; i--) {
        const d = air[i];
        d.age += dt;
        d.v.y -= 7.5 * dt;
        d.v.multiplyScalar(1 - 0.7 * dt);
        const above = d.p.y > TABLE_Y;
        d.p.addScaledVector(d.v, dt);
        const landed = above && d.p.y <= TABLE_Y;
        if (landed) {
          const flat = Math.hypot(d.v.x, d.v.z);
          mark(d.p.x, d.p.z, d.r * (7 + Math.random() * 6), { yaw: Math.atan2(d.v.x, d.v.z), long: 1 + Math.min(1.6, flat * 0.6) });
        }
        const onTable = landed && Math.abs(d.p.x) < TABLE_W / 2 && Math.abs(d.p.z) < TABLE_D / 2;
        if (d.p.y < 0.01 && i % 2) stick(P.set(d.p.x, 0.006, d.p.z), UP, d.r * (6 + Math.random() * 5), 0);
        if (onTable || d.p.y < 0.01 || d.age > 2) air.splice(i, 1);
      }
      if (!air.length) { if (drops.count > 1 || flying) none(drops); flying = false; } else {
        flying = true;
        air.forEach((d, i) => {
          const speed = d.v.length();
          Q.setFromUnitVectors(Z, P.copy(d.v).divideScalar(speed || 1));
          drops.setMatrixAt(i, M.compose(d.p, Q, S.set(d.r * 0.5, d.r * 0.5, d.r * (0.6 + Math.min(2.6, speed * 0.9)))));
        });
        drops.count = air.length;
        drops.instanceMatrix.needsUpdate = true;
      }
      if (!dirty) return;
      dirty = false;
      down.forEach((m, i) => {
        m.age += dt;
        const k = Math.max(0, Math.min(1, m.age / m.grow));
        if (k < 1) dirty = true;
        const s = m.age < 0 ? 0 : m.size * (0.15 + 0.85 * (1 - (1 - k) ** 2));
        const run = m.run ? m.run * (1 - Math.exp(-Math.max(0, m.age) / 1.6)) : 0;
        if (m.run && m.age < 7) dirty = true;
        // its top stays put while the rest runs
        P.copy(m.p);
        if (run) P.addScaledVector(N.set(0, 0, 1).applyQuaternion(m.q), s * run * 0.42);
        marks.setMatrixAt(i, M.compose(P, m.q, S.set(s * (1 - 0.1 * run), 1, s * (m.long + run))));
      });
      marks.count = down.length;
      marks.instanceMatrix.needsUpdate = true;
    },
    clear() { air.length = down.length = rays.length = leaks.length = next = 0; none(drops); none(marks); flying = dirty = false; },
  };
}
