// Tweens, procedural textures, stamp marks and the short-lived effects.
import * as THREE from 'three';

export const ease = {
  linear: (k) => k,
  in: (k) => k * k * k,
  out: (k) => 1 - (1 - k) ** 3,
  inOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2),
  back: (k) => 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2,
};

// Wall-clock tweens: a slow frame rate skips steps instead of stretching time.
export function createTweens() {
  const live = new Set();
  return {
    run(seconds, fn = () => {}, curve = ease.inOut) {
      return new Promise((resolve) => {
        live.add({ start: performance.now(), dur: Math.max(1, seconds * 1000), fn, curve, resolve });
      });
    },
    wait(seconds) { return this.run(seconds); },
    update() {
      const now = performance.now();
      for (const tw of [...live]) {
        const k = Math.min(1, (now - tw.start) / tw.dur);
        try { tw.fn(tw.curve(k), k); } catch (err) { console.warn('tween', err); live.delete(tw); tw.resolve(); continue; }
        if (k >= 1) { live.delete(tw); tw.resolve(); }
      }
    },
    // Resolve everything without applying the end state (a sync is about to).
    cancelAll() {
      for (const tw of live) tw.resolve();
      live.clear();
    },
  };
}

export function canvasTexture(w, h, draw, { srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const radial = (stops) => canvasTexture(64, 64, (g) => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, a] of stops) r.addColorStop(at, `rgba(255,255,255,${a})`);
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
});

// Shape carries the meaning as well as colour: solid star = live, open ring = blank,
// an eye = somebody looked (and nothing more).
export function drawMark(g, kind, s) {
  g.save();
  g.translate(s / 2, s / 2);
  g.scale(s / 100, s / 100);
  g.lineJoin = 'round';
  g.fillStyle = '#0c0d10';
  g.beginPath(); g.arc(0, 0, 47, 0, 7); g.fill();
  g.lineWidth = 3; g.strokeStyle = kind === 'live' ? '#d8382b' : '#b98a3e'; g.stroke();
  if (kind === 'live') {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 17 : 41;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fillStyle = '#ff4a38'; g.fill();
  } else if (kind === 'blank') {
    g.lineWidth = 11; g.strokeStyle = '#e8eef2';
    g.beginPath(); g.arc(0, 0, 26, 0, 7); g.stroke();
  } else {
    g.lineWidth = 6; g.strokeStyle = '#e6a23a';
    g.beginPath(); g.moveTo(-36, 0); g.quadraticCurveTo(0, -36, 36, 0); g.quadraticCurveTo(0, 36, -36, 0); g.stroke();
    g.fillStyle = '#e6a23a';
    g.beginPath(); g.arc(0, 0, 10, 0, 7); g.fill();
  }
  g.restore();
}

export const KIND_COLOR = { live: 0xd8382b, blank: 0xb8cbd6, unknown: 0xe6a23a };

export function createFx(scene, tweens, shaken = 0xdbe8f4) {
  const root = new THREE.Group();
  root.name = 'fx';
  scene.add(root);
  const glow = radial([[0, 1], [0.3, 0.5], [1, 0]]);
  const puff = canvasTexture(64, 64, (g) => {
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4, d = Math.sqrt(i / 26) * 18;
      const x = 32 + Math.cos(a) * d, y = 32 + Math.sin(a) * d;
      const r = g.createRadialGradient(x, y, 0, x, y, 13);
      r.addColorStop(0, 'rgba(255,255,255,0.16)'); r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    }
  });
  const star = canvasTexture(256, 256, (g) => {
    g.translate(128, 128);
    const core = g.createRadialGradient(0, 0, 0, 0, 0, 120);
    core.addColorStop(0, 'rgba(255,255,255,1)'); core.addColorStop(0.18, 'rgba(255,226,160,0.95)');
    core.addColorStop(0.5, 'rgba(240,130,40,0.35)'); core.addColorStop(1, 'rgba(200,60,20,0)');
    g.fillStyle = core; g.beginPath();
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2, r = i % 2 ? 30 : 74 + ((i * 37) % 50);
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.fill();
  });
  const marks = {};
  for (const k of ['live', 'blank', 'unknown']) marks[k] = canvasTexture(128, 128, (g) => drawMark(g, k, 128));

  const temps = new Set();
  const temp = (obj) => { temps.add(obj); root.add(obj); return obj; };
  const drop = (obj) => {
    if (!temps.delete(obj)) return;
    root.remove(obj);
    obj.material?.dispose();
    if (obj.isMesh) obj.geometry.dispose();
  };

  function sprite(map, color, size, additive = true) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, depthWrite: false, fog: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
    s.scale.setScalar(size);
    return s;
  }

  const rnd = (k = 1) => (Math.random() - 0.5) * 2 * k;

  // Rolling puffs that drift along `dir`: gun smoke, dust, steam, breath.
  function smoke(pos, { color = 0x9aa4ac, n = 9, dur = 1.2, size = 0.14, spread = 0.12, rise = 0.18, dir, alpha = 0.55 } = {}) {
    const items = Array.from({ length: n }, (_, i) => {
      const s = temp(sprite(puff, color, size * 0.3, false));
      s.position.copy(pos);
      s.material.opacity = 0;
      s.material.rotation = rnd(3);
      const v = new THREE.Vector3(rnd(spread), Math.random() * rise, rnd(spread));
      if (dir) v.addScaledVector(dir, 0.12 + Math.random() * 0.28);
      return { s, v, delay: (i / n) * 0.3 };
    });
    return tweens.run(dur, (_, k) => {
      for (const it of items) {
        const u = THREE.MathUtils.clamp((k - it.delay) / (1 - it.delay), 0, 1);
        it.s.position.copy(pos).addScaledVector(it.v, ease.out(u));
        it.s.scale.setScalar(size * (0.3 + u * 1.1));
        it.s.material.opacity = Math.sin(Math.min(1, u * 1.6) * Math.PI * 0.5) * (1 - u) * alpha * 1.6;
      }
    }, ease.linear).then(() => items.forEach((it) => drop(it.s)));
  }

  // Sparks, embers, glass splinters or paper scraps flung under gravity.
  function scatter(pos, { color = 0xffb45a, n = 20, dur = 0.7, speed = 0.9, gravity = 2.4, size = 0.012, glowing = true, dir, floor = 0 } = {}) {
    const items = Array.from({ length: n }, () => {
      let m;
      if (glowing) m = temp(sprite(glow, color, size * 2.2));
      else {
        m = temp(new THREE.Mesh(new THREE.PlaneGeometry(size, size * 1.6), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.15, side: THREE.DoubleSide, transparent: true })));
      }
      const v = new THREE.Vector3(rnd(), Math.random() * 0.9, rnd()).multiplyScalar(speed * 0.55);
      if (dir) v.addScaledVector(dir, speed * (0.3 + Math.random()));
      return { m, v, spin: rnd(9) };
    });
    return tweens.run(dur, (_, k) => {
      const t = k * dur;
      for (const it of items) {
        it.m.position.copy(pos).addScaledVector(it.v, t);
        it.m.position.y = Math.max(floor, it.m.position.y - gravity * t * t * 0.5);
        if (!glowing) it.m.rotation.set(it.spin * t, it.spin * t * 0.7, it.spin);
        it.m.material.opacity = k < 0.65 ? 1 : (1 - k) / 0.35;
      }
    }, ease.linear).then(() => items.forEach((it) => drop(it.m)));
  }

  // Expanding sound / light rings (tuning fork, whistle).
  function rings(pos, color, { n = 3, dur = 0.8, size = 0.22 } = {}) {
    const items = Array.from({ length: n }, () => {
      const m = temp(new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })));
      m.position.copy(pos);
      m.rotation.x = -Math.PI / 2;
      return m;
    });
    return tweens.run(dur, (_, k) => items.forEach((m, i) => {
      const u = THREE.MathUtils.clamp(k * 1.6 - i * 0.2, 0, 1);
      m.scale.setScalar(0.01 + ease.out(u) * size);
      m.material.opacity = u > 0 ? (1 - u) * 0.8 : 0;
    }), ease.linear).then(() => items.forEach(drop));
  }

  function motes(from, to, color, n = 9, dur = 0.7) {
    const items = Array.from({ length: n }, (_, i) => {
      const s = temp(sprite(glow, color, 0.035));
      s.material.opacity = 0;
      return { s, delay: (i / n) * 0.35, side: rnd(0.07) };
    });
    return tweens.run(dur, (_, k) => {
      for (const it of items) {
        const u = THREE.MathUtils.clamp((k - it.delay) / 0.65, 0, 1);
        it.s.position.lerpVectors(from, to, ease.inOut(u));
        it.s.position.y += Math.sin(u * Math.PI) * 0.16;
        it.s.position.x += Math.sin(u * Math.PI) * it.side;
        it.s.material.opacity = u <= 0 || u >= 1 ? 0 : 1;
      }
    }, ease.linear).then(() => items.forEach((it) => drop(it.s)));
  }

  // The fireball itself: a hot core, a ragged star, tongues down the barrel, embers that arc away and
  // two layers of smoke that hang after it. `power` is already capped for photosensitive players.
  function muzzle(pos, dir, { size = 0.55, power = 1 } = {}) {
    const at = pos.clone(), d = dir.clone().normalize();
    const flame = (map, color, k, s) => {
      const p = temp(sprite(map, color, s));
      p.position.copy(at).addScaledVector(d, k * size);
      p.material.rotation = Math.random() * 6;
      p.renderOrder = 20;
      return { p, s };
    };
    const parts = [flame(glow, 0xfff1d0, 0.02, size * 0.55), flame(star, 0xffffff, 0.04, size), flame(star, 0xff9040, 0.16, size * 0.6)];
    for (let i = 1; i < 5; i++) parts.push(flame(puff, i < 3 ? 0xffc060 : 0xff6a20, i * 0.13, size * (0.52 - i * 0.07)));
    scatter(at, { n: Math.round(8 + 16 * power), color: 0xff9a3a, dur: 0.85, speed: 1.1 * (0.5 + power * 0.5), gravity: 1.6, size: 0.008, dir: d });
    smoke(at, { color: 0xc8b8a4, n: 6, dur: 0.9, size: size * 0.32, spread: 0.1, rise: 0.1, dir: d, alpha: 0.4 });
    smoke(at, { color: 0x6b707a, n: 8, dur: 2.0, size: size * 0.55, spread: 0.2, rise: 0.32, dir: d, alpha: 0.3 });
    return tweens.run(0.24, (_, k) => {
      for (const { p, s } of parts) {
        p.scale.setScalar(s * (0.7 + ease.out(k) * 0.6));
        p.material.opacity = power * (1 - k) ** 1.6;
      }
    }, ease.linear).then(() => parts.forEach(({ p }) => drop(p)));
  }

  // The blow shakes loose the snow (or sand, or spray) the passengers brought in with them.
  function gust(pos, { n = 34, dur = 1.3 } = {}) {
    const items = Array.from({ length: n }, () => {
      const s = temp(sprite(glow, shaken, 0.012 + Math.random() * 0.02));
      return { s, v: new THREE.Vector3(rnd(0.5), Math.random() * 0.35, rnd(0.35)), phase: Math.random() * 6 };
    });
    smoke(pos, { color: shaken, n: 6, dur, size: 0.2, spread: 0.3, rise: 0.12, alpha: 0.22 });
    return tweens.run(dur, (_, k) => {
      const t = k * dur;
      for (const it of items) {
        it.s.position.copy(pos).addScaledVector(it.v, ease.out(Math.min(1, k * 1.6)));
        it.s.position.x += Math.sin(t * 5 + it.phase) * 0.04;
        it.s.position.y -= t * t * 0.14;
        it.s.material.opacity = (1 - k) * 0.85;
      }
    }, ease.linear).then(() => items.forEach((it) => drop(it.s)));
  }

  return {
    smoke, scatter, rings, motes, muzzle, gust, marks, glow, puff, sprite,
    mark(kind, size = 0.08) {
      const s = sprite(marks[kind] ?? marks.unknown, 0xffffff, size, false);
      s.material.depthTest = false;
      s.renderOrder = 30;
      return s;
    },
    clear() { for (const o of [...temps]) drop(o); },
    dispose() {
      this.clear();
      scene.remove(root);
      glow.dispose(); puff.dispose(); star.dispose();
      Object.values(marks).forEach((t) => t.dispose());
    },
  };
}
