// The last dining car: walnut, oxblood, brass, black frosted windows, one swinging lamp.
import * as THREE from 'three';
import { createSolid } from './solid.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTexture } from './fx.js';
import { windowMaterial } from './windows.js';
import { themeOf } from '../themes.js';
import { TABLE_Y, TABLES } from './table.js';


const HALF = 1.75;        // saloon half width
const NARROW = 0.56;      // corridor half width
const FRONT = 3.6, BULK = -4.5, DOOR = -9.2;

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- textures ----------
function woodTexture(seed, [base, dark], light) {
  const R = rng(seed);
  return canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 150; i++) {
      const x = R() * w, amp = 4 + R() * 14, ph = R() * 6, f = 0.006 + R() * 0.012;
      g.strokeStyle = R() < 0.62 ? `rgba(${dark},${0.12 + R() * 0.3})` : `rgba(${light},${0.03 + R() * 0.09})`;
      g.lineWidth = 0.6 + R() * 2.6;
      g.beginPath();
      for (let y = 0; y <= h; y += 16) g.lineTo(x + Math.sin(y * f + ph) * amp, y);
      g.stroke();
    }
  });
}

function panelTexture({ panel, grain, bevel }) {
  const R = rng(4);
  return canvasTexture(512, 512, (g, w, h) => {
    g.drawImage(woodTexture(2, panel, grain).image, 0, 0);
    // two raised panels per tile with a lit top edge and a shadowed foot
    for (const x of [28, 284]) {
      for (const [inset, lit, shade] of [[0, 'rgba(0,0,0,0.6)', `rgba(${bevel},0.35)`], [22, `rgba(${bevel},0.3)`, 'rgba(0,0,0,0.55)']]) {
        const y = 56 + inset, x0 = x + inset, pw = 200 - inset * 2, ph = 400 - inset * 2;
        g.lineWidth = 7;
        g.strokeStyle = lit; g.beginPath(); g.moveTo(x0, y + ph); g.lineTo(x0, y); g.lineTo(x0 + pw, y); g.stroke();
        g.strokeStyle = shade; g.beginPath(); g.moveTo(x0 + pw, y); g.lineTo(x0 + pw, y + ph); g.lineTo(x0, y + ph); g.stroke();
      }
    }
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(255,220,180,${R() * 0.05})`; g.fillRect(R() * w, R() * h, 1, 1); }
  });
}

function carpetTexture([base, line]) {
  const R = rng(6);
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.strokeStyle = `rgba(${line},0.34)`; g.lineWidth = 3;
    for (let y = -64; y < h + 64; y += 64) for (let x = 0; x <= w; x += 64) {
      const ox = (y / 64) % 2 ? 32 : 0;
      g.beginPath(); g.moveTo(x + ox, y - 22); g.lineTo(x + ox + 20, y); g.lineTo(x + ox, y + 22); g.lineTo(x + ox - 20, y); g.closePath(); g.stroke();
    }
    for (let i = 0; i < 5000; i++) { g.fillStyle = R() < 0.5 ? 'rgba(0,0,0,0.35)' : 'rgba(210,170,150,0.08)'; g.fillRect(R() * w, R() * h, 2, 2); }
  });
}

// Relief is the same in every theme and slow to work out, so each drawing is kept for the next scene.
const reliefs = new Map();
function relief(key, make) {
  if (!reliefs.has(key)) reliefs.set(key, make().image);
  const t = new THREE.CanvasTexture(reliefs.get(key));
  t.anisotropy = 4;
  return t;
}

// A tangent-space normal map from a painted height canvas (white = raised).
function normalFrom(height, strength) {
  const { width: w, height: h } = height;
  const src = height.getContext('2d').getImageData(0, 0, w, h).data;
  return canvasTexture(w, h, (g) => {
    const out = g.createImageData(w, h), d = out.data;
    const at = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * strength, ny = (at(x, y + 1) - at(x, y - 1)) * strength;
      const l = Math.hypot(nx, ny, 1), i = (y * w + x) * 4;
      d[i] = 128 + (nx / l) * 127; d[i + 1] = 128 + (ny / l) * 127; d[i + 2] = 128 + (1 / l) * 127; d[i + 3] = 255;
    }
    g.putImageData(out, 0, 0);
  }, { srgb: false });
}

const canvas = (w, h, draw) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
};

// blotches: tarnish, wear, roughness variation
function mottle(g, w, h, seed, n, rMin, rMax, light, dark, a) {
  const R = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = R() * w, y = R() * h, r = rMin + R() * (rMax - rMin), c = R() < 0.5 ? light : dark;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${c},${a * (0.4 + R() * 0.6)})`); gr.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

// the moulding of the two raised panels in panelTexture(), as relief
function panelRelief() {
  return canvas(512, 512, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    g.filter = 'blur(2px)';
    for (const x of [28, 284]) {
      g.fillStyle = '#d0d0d0'; g.fillRect(x - 6, 50, 212, 412);
      g.fillStyle = '#404040'; g.fillRect(x + 8, 64, 184, 384);
      g.fillStyle = '#b0b0b0'; g.fillRect(x + 24, 80, 152, 352);
    }
    g.filter = 'none';
    const R = rng(31);
    for (let i = 0; i < 260; i++) {
      g.strokeStyle = `rgba(0,0,0,${0.05 + R() * 0.12})`; g.lineWidth = 0.7 + R();
      const x = R() * w, y = R() * h;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 6, y + 20 + R() * 80); g.stroke();
    }
  });
}

// deep-buttoned hide: diamond pleats running between sunk buttons, and fine creases
function leatherRelief() {
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, w, h);
    mottle(g, w, h, 33, 500, 2, 9, '255,255,255', '0,0,0', 0.2);
    const R = rng(34);
    for (let i = 0; i < 320; i++) {
      g.strokeStyle = `rgba(0,0,0,${0.1 + R() * 0.3})`; g.lineWidth = 0.6 + R() * 1.2;
      const x = R() * w, y = R() * h, a = R() * 6.3, l = 5 + R() * 24;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 3, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    g.filter = 'blur(3px)';
    g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 6;
    for (let k = -w; k <= w * 2; k += 128) {
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k + h, h); g.moveTo(k, 0); g.lineTo(k - h, h); g.stroke();
    }
    g.fillStyle = '#202020';
    for (let y = 0; y <= h; y += 64) for (let x = (y / 64) % 2 ? 64 : 0; x <= w; x += 128) { g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); }
    g.filter = 'none';
  });
}

function grainCanvas(seed, size, n, r, a) {
  return canvas(size, size, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    mottle(g, w, h, seed, n, r * 0.4, r, '255,255,255', '0,0,0', a);
  });
}

// roughness multiplies material.roughness: mostly smooth, with dull tarnish and fine scratches
function tarnish(seed, base) {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = `rgb(${base},${base},${base})`; g.fillRect(0, 0, w, h);
    mottle(g, w, h, seed, 140, 6, 46, '255,255,255', '40,40,40', 0.55);
    const R = rng(seed + 1);
    for (let i = 0; i < 220; i++) {
      g.strokeStyle = R() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(30,30,30,0.3)'; g.lineWidth = 0.6;
      const x = R() * w, y = R() * h;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + 8 + R() * 30, y + (R() - 0.5) * 6); g.stroke();
    }
  }, { srgb: false });
}

// Fern frost growing in from the four corners and the sill: red = ice density.
function frostTexture() {
  const R = rng(51);
  return canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (const [x, y, r] of [[0, 0, 190], [w, 0, 150], [0, h, 260], [w, h, 280]]) {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(190,190,190,0.95)'); gr.addColorStop(0.55, 'rgba(110,110,110,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
    const sill = g.createLinearGradient(0, h, 0, h - 90);
    sill.addColorStop(0, 'rgba(180,180,180,0.85)'); sill.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sill; g.fillRect(0, 0, w, h);
    g.lineCap = 'round';
    const fern = (x, y, a, len, width, depth) => {
      let px = x, py = y;
      const steps = 7;
      for (let i = 1; i <= steps; i++) {
        a += (R() - 0.5) * 0.22;
        const nx = px + Math.cos(a) * (len / steps), ny = py + Math.sin(a) * (len / steps);
        g.strokeStyle = `rgba(255,255,255,${0.2 + 0.5 * (1 - i / steps)})`; g.lineWidth = width * (1 - i / (steps + 2));
        g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke();
        px = nx; py = ny;
        if (depth > 0) for (const side of [-1, 1]) fern(px, py, a + side * 0.95, len * 0.34 * (1 - i / (steps + 1)), width * 0.55, depth - 1);
      }
    };
    for (const [x, y, from] of [[0, 0, 0], [w, 0, Math.PI / 2], [w, h, Math.PI], [0, h, -Math.PI / 2]]) {
      for (let i = 0; i < 7; i++) fern(x, y, from + (i + 0.5 + (R() - 0.5) * 0.6) * (Math.PI / 14), (y ? 190 : 130) * (0.55 + R() * 0.6), 3.2, 2);
    }
    for (let i = 0; i < 46; i++) fern(R() * w, h, -Math.PI / 2 + (R() - 0.5), 20 + R() * 44, 1.8, 1);
  }, { srgb: false });
}

// Collects boxes and tubes per material so the whole car costs a handful of draw calls.
function builder() {
  const bins = new Map();
  const add = (mat, geo) => {
    if (!bins.has(mat)) bins.set(mat, []);
    const flat = geo.index ? geo.toNonIndexed() : geo;
    if (geo.userData.folds && geo.index) flat.userData = { folds: geo.userData.folds, order: geo.index.array };
    bins.get(mat).push(flat);
  };
  const UP = new THREE.Vector3(0, 1, 0);
  return {
    add,
    // uvScale maps metres to texture repeats so grain keeps the same size everywhere
    box(mat, w, h, d, x, y, z, { ry = 0, rx = 0, uv = 0 } = {}) {
      const g = new THREE.BoxGeometry(w, h, d);
      if (uv) {
        const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv;
        for (let i = 0; i < p.count; i++) {
          const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
          t.setXY(i, (nx > 0.5 ? p.getZ(i) + z : p.getX(i) + x) * uv, (ny > 0.5 ? p.getZ(i) + z : p.getY(i) + y) * uv);
        }
      }
      if (rx) g.rotateX(rx);
      if (ry) g.rotateY(ry);
      g.translate(x, y, z);
      add(mat, g);
    },
    rod(mat, a, b, r, seg = 8) {
      const d = b.clone().sub(a);
      const g = new THREE.CylinderGeometry(r, r, d.length(), seg);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize()));
      g.translate(a.x + d.x / 2, a.y + d.y / 2, a.z + d.z / 2);
      add(mat, g);
    },
    build(group, { cast = false, receive = true } = {}) {
      for (const [mat, list] of bins) {
        if (mat.vertexColors) list.forEach(shade);
        const m = new THREE.Mesh(mergeGeometries(list), mat);
        m.castShadow = cast; m.receiveShadow = receive;
        m.matrixAutoUpdate = false;
        group.add(m);
        list.forEach((g) => g.dispose());
      }
      bins.clear();
    },
  };
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Occlusion baked into vertex colours: dark by the floor, under the racks, in the roof's shoulders.
function shade(geo) {
  const p = geo.attributes.position, c = new Float32Array(p.count * 3);
  const ss = THREE.MathUtils.smoothstep;
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(p.getX(i)), y = p.getY(i);
    let v = 0.55 + 0.45 * ss(y, 0.02, 0.75);
    v *= 1 - 0.3 * ss(x, 1.3, 1.75) * ss(y, 1.9, 2.15) * (1 - ss(y, 2.3, 2.6));
    if (y > 2.4) v *= 0.75 + 0.25 * ss(y, 2.45, 2.95);
    const k = geo.userData.folds ? geo.userData.folds[geo.userData.order ? geo.userData.order[i] : i] : 1;
    c.set([v * k, v * k, v * k], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
}

// the old route map, the stopped clock, the tags nobody collected, one red glove
function buildStory(mats) {
  const group = new THREE.Group();
  const R = rng(71);
  const printed = (tex, o = {}) => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.14, ...o });
  const map = canvasTexture(512, 384, (g, w, h) => {
    g.fillStyle = '#e4d8bd'; g.fillRect(0, 0, w, h);
    mottle(g, w, h, 72, 60, 14, 70, '255,248,225', '120,90,50', 0.3);
    g.strokeStyle = '#3a2418'; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#2a1a10'; g.textAlign = 'center';
    g.font = 'bold 54px Georgia, serif'; g.fillText('HOLLOW LINE', w / 2, 74);
    g.strokeStyle = '#4a1c1c'; g.lineWidth = 8; g.beginPath();
    g.moveTo(46, 300); g.bezierCurveTo(150, 300, 120, 150, 230, 170); g.bezierCurveTo(330, 190, 330, 290, 470, 130); g.stroke();
    g.fillStyle = '#e4d8bd'; g.lineWidth = 4;
    for (const [x, y] of [[46, 300], [142, 220], [230, 170], [470, 130]]) { g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); g.stroke(); }
    // the viaduct, drawn large and ringed in red
    g.strokeStyle = '#2a1a10'; g.lineWidth = 4; g.beginPath(); g.moveTo(286, 238); g.lineTo(392, 238); g.stroke();
    for (let x = 294; x < 390; x += 24) { g.beginPath(); g.arc(x + 8, 258, 9, Math.PI, 0); g.lineTo(x + 17, 270); g.moveTo(x - 1, 258); g.lineTo(x - 1, 270); g.stroke(); }
    g.strokeStyle = '#d8382b'; g.lineWidth = 5; g.beginPath(); g.ellipse(340, 252, 70, 36, -0.08, 0, 7); g.stroke();
    g.font = 'italic 30px Georgia, serif'; g.fillText('the Viaduct', 340, 326);
  });
  const framed = (w, h, x, y, z, ry, mat) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    const rim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.05, h + 0.05, 0.022), mats.brass);
    rim.position.z = -0.013;
    m.add(rim);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    group.add(m);
    return m;
  };
  framed(0.6, 0.45, -1.1, 1.66, BULK + 0.11, 0, printed(map));
  const face = canvasTexture(256, 256, (g, w) => {
    g.translate(w / 2, w / 2);
    g.fillStyle = '#e4d8bd'; g.beginPath(); g.arc(0, 0, 124, 0, 7); g.fill();
    g.fillStyle = '#1a120c'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 26px Georgia, serif';
    ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, i) => g.fillText(n, Math.sin((i / 12) * 6.283) * 96, -Math.cos((i / 12) * 6.283) * 96));
    const hand = (a, len, wid) => { g.lineWidth = wid; g.strokeStyle = '#1a120c'; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.sin(a) * len, -Math.cos(a) * len); g.stroke(); };
    hand((11.88 / 12) * 6.283, 56, 9); hand((53 / 60) * 6.283, 84, 6); // stopped at seven minutes to midnight
    g.strokeStyle = 'rgba(40,30,20,0.6)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-20, -124); g.lineTo(14, -60); g.lineTo(-4, -20); g.lineTo(40, 30); g.stroke();
  });
  const clock = new THREE.Mesh(new THREE.CircleGeometry(0.17, 40), printed(face));
  clock.position.set(1.08, 1.72, BULK + 0.11);
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.183, 0.022, 10, 40), mats.brass);
  clock.add(bezel);
  group.add(clock);

  // lost property tags, swinging from the racks on their strings
  const tag = canvasTexture(128, 64, (g, w, h) => {
    g.fillStyle = '#e4d8bd'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#4a1c1c'; g.font = 'bold 17px Georgia, serif'; g.textAlign = 'center';
    g.fillText('LOST', 74, 24); g.fillText('PROPERTY', 74, 44);
    g.fillStyle = '#1a120c'; g.beginPath(); g.arc(14, 32, 6, 0, 7); g.fill();
  });
  const cards = [], strings = [];
  for (const s of [-1, 1]) for (const z of [0.5, -0.55, -1.5, -2.35, -3.5]) {
    const x = s * (HALF - 0.37), y = 1.95 - R() * 0.04;
    const c = new THREE.PlaneGeometry(0.11, 0.055);
    c.rotateZ(-Math.PI / 2 + (R() - 0.5) * 0.5);
    c.rotateY(-s * 1.1);
    c.translate(x, y, z + (R() - 0.5) * 0.2);
    cards.push(c);
    const p = c.boundingBox ?? (c.computeBoundingBox(), c.boundingBox);
    strings.push(V((p.min.x + p.max.x) / 2, p.max.y, (p.min.z + p.max.z) / 2), V(x, 2.06, (p.min.z + p.max.z) / 2));
  }
  group.add(new THREE.Mesh(mergeGeometries(cards), printed(tag, { side: THREE.DoubleSide })));
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(strings), new THREE.LineBasicMaterial({ color: 0xb98a3e })));

  // one small red wool glove, hanging off the rack where anyone could see it
  const knit = canvasTexture(64, 64, (g, w, h) => {
    g.fillStyle = '#d8382b'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(90,10,8,0.6)'; g.lineWidth = 2;
    for (let x = 0; x < w; x += 6) for (let y = 0; y < h; y += 6) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + 3, y + 5); g.lineTo(x + 6, y); g.stroke(); }
  });
  knit.wrapS = knit.wrapT = THREE.RepeatWrapping;
  const wool = new THREE.MeshStandardMaterial({ map: knit, roughness: 1, emissive: 0xd8382b, emissiveIntensity: 0.32 });
  const parts = [];
  const limb = (r, len, x, y, rz) => { const g = new THREE.CapsuleGeometry(r, len, 3, 8); g.rotateZ(rz); g.translate(x, y, 0); parts.push(g); };
  limb(0.042, 0.04, 0, 0, 0);
  for (let i = 0; i < 4; i++) limb(0.0115, 0.05 - Math.abs(i - 1.3) * 0.008, -0.031 + i * 0.021, -0.085, (i - 1.5) * 0.07);
  limb(0.013, 0.038, 0.052, -0.025, 0.75);
  const cuff = new THREE.CylinderGeometry(0.037, 0.043, 0.05, 12);
  cuff.translate(0, 0.078, 0);
  parts.push(cuff);
  const glove = new THREE.Mesh(mergeGeometries(parts), wool);
  glove.scale.set(1.4, 1.4, 0.75);
  glove.position.set(HALF - 0.4, 1.9, -3.1);
  glove.rotation.set(0, -1.1, 0.16);
  group.add(glove);
  return group;
}

function buildCar(uniforms, mats, theme) {
  const group = new THREE.Group();
  const b = builder();
  const { panel, walnut, brass, leather, iron, carpet, ceiling, curtain, black } = mats;
  const R = rng(17);

  // floor
  b.box(black, HALF * 2 + 0.3, 0.1, FRONT - DOOR, 0, -0.06, (FRONT + DOOR) / 2);
  b.box(carpet, 1.5, 0.012, FRONT - BULK, 0, 0, (FRONT + BULK) / 2, { uv: 1.4 });
  b.box(carpet, NARROW * 2 - 0.1, 0.012, BULK - DOOR, 0, 0.001, (BULK + DOOR) / 2, { uv: 1.4 });
  for (const s of [-1, 1]) b.box(brass, 0.018, 0.016, FRONT - DOOR, s * 0.46, 0.006, (FRONT + DOOR) / 2);

  // side walls: wainscot, window bays, header
  const windows = [];
  const pitch = 1.3, winW = 0.98, first = 1.7;
  for (const s of [-1, 1]) {
    const x = s * HALF;
    b.box(panel, 0.12, 0.98, FRONT - BULK, x, 0.49, (FRONT + BULK) / 2, { uv: 1.0 });
    b.box(walnut, 0.2, 0.05, FRONT - BULK, x - s * 0.05, 1.005, (FRONT + BULK) / 2, { uv: 1 });
    b.box(brass, 0.012, 0.012, FRONT - BULK, x - s * 0.156, 1.0, (FRONT + BULK) / 2);
    b.box(walnut, 0.12, 0.55, FRONT - BULK, x, 2.22, (FRONT + BULK) / 2, { uv: 1 });
    b.box(brass, 0.014, 0.016, FRONT - BULK, x - s * 0.066, 1.97, (FRONT + BULK) / 2);
    for (let z = first; z > BULK + 0.3; z -= pitch) {
      const post = pitch - winW;
      b.box(panel, 0.13, 0.95, post, x - s * 0.005, 1.48, z - pitch / 2, { uv: 1.3 });
      const g = new THREE.PlaneGeometry(winW, 0.95);
      g.rotateY(-s * Math.PI / 2);
      g.translate(x + s * 0.02, 1.48, z);
      windows.push(g);
      for (const [dy, h] of [[1.04, 0.028], [1.93, 0.028]]) b.box(brass, 0.03, h, winW, x - s * 0.05, dy, z);
      for (const dz of [-winW / 2, winW / 2]) b.box(brass, 0.03, 0.92, 0.022, x - s * 0.05, 1.48, z + dz);
      b.box(iron, 0.02, 0.018, winW, x - s * 0.02, 1.74, z);
      // curtains tied back to both sides, hung from a brass rail
      for (const side of [-1, 1]) {
        const c = new THREE.PlaneGeometry(0.25, 0.98, 14, 10);
        const p = c.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const u = p.getX(i) / 0.25 + 0.5, v = p.getY(i) / 0.98 + 0.5;
          const waist = 1 - 0.55 * Math.exp(-(((v - 0.32) / 0.16) ** 2));
          p.setX(i, (p.getX(i) - side * 0.125) * waist + side * 0.125);
          p.setZ(i, Math.sin(u * Math.PI * 7) * 0.026 * (0.4 + waist));
        }
        c.computeVertexNormals();
        c.userData.folds = Float32Array.from({ length: p.count }, (_, i) => 0.55 + 0.45 * THREE.MathUtils.clamp(0.5 - p.getZ(i) / 0.05, 0, 1) );
        c.rotateY(-s * Math.PI / 2);
        c.translate(x - s * 0.11, 1.48, z + side * (winW / 2 - 0.1));
        b.add(curtain, c);
        b.box(brass, 0.05, 0.035, 0.1, x - s * 0.13, 1.3, z + side * (winW / 2 - 0.05));
      }
      b.rod(brass, V(x - s * 0.13, 1.98, z - winW / 2 - 0.06), V(x - s * 0.13, 1.98, z + winW / 2 + 0.06), 0.009);
    }
    // brass luggage rack above the windows, with a few cases nobody will collect
    for (const dx of [0.1, 0.22, 0.34]) b.rod(brass, V(x - s * dx, 2.06, FRONT), V(x - s * dx, 2.06, BULK), 0.009);
    b.rod(brass, V(x - s * 0.36, 2.13, FRONT), V(x - s * 0.36, 2.13, BULK), 0.012);
    for (let z = FRONT - 0.2; z > BULK; z -= 0.65) {
      b.rod(brass, V(x - s * 0.02, 2.2, z), V(x - s * 0.36, 2.06, z), 0.011, 6);
      b.rod(brass, V(x - s * 0.36, 2.06, z), V(x - s * 0.36, 2.13, z), 0.008, 6);
    }
    for (let z = 0.6; z > BULK + 0.4; z -= 0.9 + R() * 0.6) {
      const w = 0.3 + R() * 0.2, h = 0.14 + R() * 0.1;
      const lz = 0.34 + R() * 0.25;
      b.box(R() < 0.5 ? leather : walnut, w, h, lz, x - s * 0.21, 2.07 + h / 2, z, { uv: 2 });
      for (const k of [-0.28, 0.28]) b.box(brass, w + 0.008, h + 0.008, 0.02, x - s * 0.21, 2.07 + h / 2, z + k * lz);
    }
  }

  // barrel ceiling
  const roof = new THREE.CylinderGeometry(1, 1, FRONT - BULK, 24, 1, true, Math.PI / 2, Math.PI);
  roof.rotateX(Math.PI / 2);
  roof.scale(HALF, 0.55, 1);
  roof.translate(0, 2.48, (FRONT + BULK) / 2);
  b.add(ceiling, roof);
  for (let z = FRONT - 0.4; z > BULK; z -= pitch) {
    const pts = Array.from({ length: 13 }, (_, i) => {
      const a = (i / 12) * Math.PI;
      return V(Math.cos(a) * (HALF - 0.03), 2.46 + Math.sin(a) * 0.54, z);
    });
    b.add(walnut, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, 0.04, 6));
  }

  // booths: tufted oxblood backs either side of the aisle, a small table between each pair
  const buttons = [];
  for (const s of [-1, 1]) {
    for (const [z, face] of [[-1.55, -1], [-2.75, 1], [-3.05, -1], [-4.32, 1]]) {
      const cx = s * 1.25, w = 0.88;
      b.box(panel, w + 0.06, 1.14, 0.1, cx, 0.57, z - face * 0.05, { uv: 1.1 });
      b.box(walnut, w + 0.09, 0.09, 0.13, cx, 1.18, z - face * 0.05, { uv: 1.4 });
      b.box(brass, w + 0.07, 0.014, 0.012, cx, 1.13, z - face * 0.108);
      b.box(brass, w + 0.07, 0.014, 0.012, cx, 0.16, z - face * 0.108);
      b.box(leather, w, 0.72, 0.09, cx, 0.93, z + face * 0.03, { uv: 3 });
      for (let i = 0; i < 6; i++) {
        const roll = new THREE.CapsuleGeometry(0.045, 0.6, 4, 10);
        roll.translate(cx - w / 2 + 0.075 + i * 0.146, 0.93, z + face * 0.065);
        b.add(leather, roll);
      }
      b.box(leather, w, 0.14, 0.42, cx, 0.42, z + face * 0.25, { uv: 3 });
      b.box(walnut, w, 0.36, 0.34, cx, 0.18, z + face * 0.22, { uv: 1.4 });
      b.rod(brass, V(cx - w / 2 - 0.02, 1.25, z - face * 0.02), V(cx + w / 2 + 0.02, 1.25, z - face * 0.02), 0.022, 10);
      for (const y of [1.08, 0.86]) for (let i = 0; i < 5; i++) buttons.push([cx - w / 2 + 0.15 + i * 0.146, y, z + face * 0.1]);
    }
    for (const z of [-2.15, -3.7]) {
      b.box(walnut, 0.66, 0.035, 0.46, s * 1.36, 0.74, z, { uv: 1.6 });
      b.box(brass, 0.67, 0.012, 0.47, s * 1.36, 0.722, z);
      b.rod(iron, V(s * 1.36, 0, z), V(s * 1.36, 0.73, z), 0.03);
    }
  }
  for (const [x, y, z] of buttons) {
    const g = new THREE.SphereGeometry(0.014, 8, 6);
    g.translate(x, y, z);
    b.add(brass, g);
  }

  // bulkhead into the narrow corridor
  for (const s of [-1, 1]) {
    const w = HALF - NARROW;
    b.box(panel, w, 2.5, 0.14, s * (NARROW + w / 2), 1.25, BULK, { uv: 1.0 });
    b.box(walnut, 0.11, 2.3, 0.2, s * (NARROW + 0.02), 1.15, BULK + 0.02, { uv: 1 });
    b.rod(brass, V(s * (NARROW - 0.045), 0.6, BULK + 0.14), V(s * (NARROW - 0.045), 1.7, BULK + 0.14), 0.014);
  }
  b.box(walnut, HALF * 2, 0.9, 0.16, 0, 2.7, BULK, { uv: 1 });
  b.box(brass, NARROW * 2 + 0.1, 0.03, 0.03, 0, 2.24, BULK + 0.09);
  // corridor
  for (const s of [-1, 1]) {
    b.box(panel, 0.08, 2.3, BULK - DOOR, s * (NARROW + 0.02), 1.15, (BULK + DOOR) / 2, { uv: 1.0 });
    b.rod(brass, V(s * (NARROW - 0.06), 1.02, BULK - 0.1), V(s * (NARROW - 0.06), 1.02, DOOR + 0.2), 0.016);
    for (let z = BULK - 0.9; z > DOOR; z -= 1.15) b.box(walnut, 0.05, 2.3, 0.1, s * (NARROW - 0.03), 1.15, z, { uv: 1 });
  }
  b.box(ceiling, NARROW * 2 + 0.2, 0.08, BULK - DOOR, 0, 2.3, (BULK + DOOR) / 2);
  // the end door, with its small window
  b.box(walnut, NARROW * 2 + 0.2, 2.35, 0.1, 0, 1.17, DOOR - 0.05, { uv: 1.2 });
  b.box(panel, 0.74, 1.0, 0.02, 0, 0.6, DOOR + 0.01, { uv: 1.4 });
  for (const [w, h, x, y] of [[0.4, 0.035, 0, 1.335], [0.4, 0.035, 0, 1.765], [0.035, 0.46, -0.185, 1.55], [0.035, 0.46, 0.185, 1.55], [0.012, 0.44, 0, 1.55]]) b.box(brass, w, h, 0.04, x, y, DOOR + 0.02);
  b.rod(brass, V(0.26, 1.0, DOOR + 0.05), V(0.36, 1.0, DOOR + 0.05), 0.02);
  // rear wall, seen only from the title dolly
  b.box(panel, HALF * 2, 3.2, 0.1, 0, 1.6, FRONT, { uv: 1 });

  b.build(group);

  const win = mergeGeometries(windows);
  windows.forEach((g) => g.dispose());
  group.add(new THREE.Mesh(win, windowMaterial(uniforms, theme.view)));
  const doorWin = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.42), new THREE.MeshBasicMaterial({ color: theme.doorWin }));
  doorWin.position.set(0, 1.55, DOOR + 0.005);
  group.add(doorWin);
  return { group, doorWin };
}

// The player's table: walnut rim, dark leather inlay, brass edge, iron legs.
// One table top of the given shape (table.js), in walnut and felt, on an iron pedestal.
function buildTable(mats, [cloth, worn, line], shape) {
  const group = new THREE.Group();
  const { sides, reach } = shape, step = (Math.PI * 2) / sides;
  const RAIL = 0.055, ROUND = sides === 4 ? 0.09 : 0.06;
  // drawn from above: x to the right, y away from you. Side 0 is yours.
  const facing = (i) => -Math.PI / 2 + i * step;
  const hub = (r, round, i) => { // where the corner after side i is rounded from
    const a = facing(i) + step / 2, d = (r - round) / Math.cos(step / 2);
    return [Math.cos(a) * d, Math.sin(a) * d];
  };
  const outline = (r, round) => {
    const s = new THREE.Shape();
    for (let i = 0; i < sides; i++) s.absarc(...hub(r, round, i), round, facing(i), facing(i + 1));
    s.closePath();
    return s;
  };
  const slab = (r, h, y, mat) => {
    const g = new THREE.ExtrudeGeometry(outline(r, ROUND), { depth: h, bevelEnabled: false, curveSegments: 6 });
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, mat);
    m.position.y = y - h;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const flat = (s, y, mat) => {
    const m = new THREE.Mesh(new THREE.ShapeGeometry(s, 6).rotateX(-Math.PI / 2), mat);
    m.position.y = y;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  const inner = reach - RAIL, half = sides === 6 ? inner / Math.cos(step / 2) : inner; // half the width of the cloth
  const R = rng(8);
  const felt = canvasTexture(768, 768, (g, w, h) => {
    const px = w / 2 / half;
    g.fillStyle = cloth; g.fillRect(0, 0, w, h);
    // worn thin where hands and the gun have rested
    mottle(g, w, h, 61, 80, 24, 120, worn, '8,10,8', 0.3);
    for (let i = 0; i < 16000; i++) {
      g.fillStyle = R() < 0.5 ? `rgba(0,0,0,${R() * 0.25})` : `rgba(220,190,150,${R() * 0.07})`;
      g.beginPath(); g.arc(R() * w, R() * h, R() * 2.6, 0, 7); g.fill();
    }
    // scratches from a great many games
    for (let i = 0; i < 90; i++) {
      g.strokeStyle = `rgba(228,216,189,${0.03 + R() * 0.09})`; g.lineWidth = 0.8;
      const x = R() * w, y = R() * h, a = R() * 7, l = 10 + R() * 80;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    g.translate(w / 2, h / 2);
    const corner = (r, i) => { const a = -facing(i) + step / 2, d = (r * px) / Math.cos(step / 2); return [Math.cos(a) * d, Math.sin(a) * d]; };
    const ring = (r, width, alpha) => {
      g.strokeStyle = `rgba(${line},${alpha})`; g.lineWidth = width;
      g.beginPath();
      for (let i = 0; i < sides; i++) g.lineTo(...corner(r, i));
      g.closePath(); g.stroke();
    };
    ring(inner - 0.03, 5, 0.85);
    ring(inner - 0.046, 2.2, 0.75);
    // the middle: a wheel with a spoke to every corner
    ring(0.2, 2.2, 0.5);
    ring(0.185, 3.4, 0.42);
    g.strokeStyle = `rgba(${line},0.32)`; g.lineWidth = 2.2;
    for (let i = 0; i < sides; i++) {
      g.beginPath(); g.moveTo(...corner(0.2, i)); g.lineTo(...corner(inner - 0.075, i)); g.stroke();
      g.beginPath(); g.moveTo(...corner(0.05, i)); g.lineTo(...corner(0.185, i)); g.stroke();
    }
    g.beginPath(); g.arc(0, 0, 0.05 * px, 0, 7); g.stroke();
    // a roundel in every corner
    for (let i = 0; i < sides; i++) {
      const [x, y] = corner(inner - 0.034, i);
      g.fillStyle = cloth; g.strokeStyle = `rgba(${line},0.85)`; g.lineWidth = 2.6;
      g.beginPath(); g.arc(x, y, 0.021 * px, 0, 7); g.fill(); g.stroke();
      g.fillStyle = `rgba(${line},0.5)`;
      g.beginPath(); g.arc(x, y, 0.008 * px, 0, 7); g.fill();
    }
  });
  slab(reach, 0.05, TABLE_Y - 0.004, mats.walnutSheen).castShadow = true;
  slab(reach + 0.007, 0.012, TABLE_Y - 0.022, mats.brass);
  slab(reach - 0.05, 0.05, TABLE_Y - 0.054, mats.walnutSheen); // the apron underneath
  const cover = flat(outline(inner, ROUND * 0.5), TABLE_Y, new THREE.MeshStandardMaterial({ map: felt, normalMap: relief('felt', () => normalFrom(grainCanvas(62, 256, 7000, 1.6, 0.5), 0.6)), roughness: 0.9 }));
  const uv = cover.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + uv.getX(i) / half / 2, 0.5 + uv.getY(i) / half / 2);
  const line3 = (r, round, y, color, opacity) => {
    const pts = outline(r, round).getPoints(8).map((p) => V(p.x, y, -p.y));
    group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity })));
  };
  line3(reach - 0.01, ROUND, TABLE_Y - 0.0035, 0xb8865a, 0.35); // rubbed pale along the rim

  const b = builder();
  // brass caps where the rails meet, dulled by a great many sleeves
  const dull = new THREE.MeshStandardMaterial({ color: mats.brass.color.clone().multiplyScalar(0.62), metalness: 0.6, roughness: 0.68 });
  for (let i = 0; i < sides; i++) {
    const edge = (r, round) => {
      const [x, y] = hub(r, round, i), pts = [];
      for (let k = 0; k <= 6; k++) { const a = facing(i) + (k / 6) * step; pts.push([x + Math.cos(a) * round, y + Math.sin(a) * round]); }
      const reachOn = 0.045, a0 = facing(i), a1 = facing(i + 1);
      pts.unshift([pts[0][0] + Math.sin(a0) * reachOn, pts[0][1] - Math.cos(a0) * reachOn]);
      const end = pts.at(-1);
      pts.push([end[0] - Math.sin(a1) * reachOn, end[1] + Math.cos(a1) * reachOn]);
      return pts;
    };
    const cap = new THREE.Shape([...edge(reach - 0.003, ROUND), ...edge(inner + 0.006, ROUND * 0.5).reverse()].map(([x, y]) => new THREE.Vector2(x, y)));
    flat(cap, TABLE_Y - 0.002, dull);
  }
  // cast iron pedestal: a column, and feet and brackets reaching for the corners
  b.rod(mats.iron, V(0, 0.08, 0), V(0, TABLE_Y - 0.1, 0), 0.055);
  b.rod(mats.brass, V(0, 0.36, 0), V(0, 0.4, 0), 0.064);
  const feet = sides === 8 ? 4 : sides;
  for (let i = 0; i < feet; i++) {
    const a = facing(0) + ((i + 0.5) / feet) * Math.PI * 2, x = Math.cos(a), z = -Math.sin(a), out = shape.corner;
    b.add(mats.iron, new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V(x * 0.03, 0.34, z * 0.03), V(x * out * 0.4, 0.3, z * out * 0.4), V(x * out * 0.66, 0.02, z * out * 0.66)), 12, 0.026, 7));
    b.add(mats.iron, new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V(x * 0.03, 0.44, z * 0.03), V(x * out * 0.12, TABLE_Y - 0.14, z * out * 0.12), V(x * out * 0.7, TABLE_Y - 0.11, z * out * 0.7)), 12, 0.014, 6));
  }
  b.build(group);
  return group;
}

function buildLamp(mats, glowMap, theme) {
  const pivot = new THREE.Group();
  const drop = new THREE.Group(); // hangs below the pivot
  pivot.add(drop);
  const len = 1.0;
  const shadeMat = new THREE.MeshStandardMaterial({ color: theme.shade, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide });
  const profile = [[0.035, 0.085], [0.07, 0.07], [0.15, -0.005], [0.19, -0.05]].map(([x, y]) => new THREE.Vector2(x, y));
  const shade = new THREE.Mesh(new THREE.LatheGeometry(profile, 24), shadeMat);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.008, 8, 32), mats.brass);
  rim.rotation.x = Math.PI / 2; rim.position.y = -0.05;
  const inner = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.09, 24, 1, true), new THREE.MeshBasicMaterial({ color: theme.inner, side: THREE.BackSide }));
  inner.position.y = 0.0;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 10), new THREE.MeshBasicMaterial({ color: theme.bulb }));
  bulb.position.y = -0.035;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.04, 0.05, 12), mats.brass);
  cap.position.y = 0.1;
  const body = new THREE.Group();
  body.add(shade, rim, inner, bulb, cap);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color: theme.inner, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar(0.7); halo.position.y = -0.05;
  body.add(halo);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.56, 0.95, 32, 1, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uA: { value: 1 }, uTime: { value: 0 }, uLight: { value: V(...theme.beam) } },
    vertexShader: `varying vec3 vN, vV; varying vec3 vP;
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=-mv.xyz; vP=position; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform float uA,uTime; uniform vec3 uLight; varying vec3 vN, vV; varying vec3 vP;
      void main(){
        float soft=pow(abs(dot(normalize(vN),normalize(vV))),2.2);
        float t=vP.y/.95+.5;
        float motes=.82+.18*sin(atan(vP.x,vP.z)*9.+sin(vP.y*7.-uTime*.5)*2.);
        gl_FragColor=vec4(uLight, soft*motes*smoothstep(0.,.5,t)*(.04+.1*t)*uA);
      }`,
  }));
  beam.position.y = -0.52;
  body.add(beam);
  body.position.y = -len;
  const chain = new THREE.InstancedMesh(new THREE.TorusGeometry(0.014, 0.0036, 5, 8), mats.brass, 36);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let i = 0; i < 36; i++) {
    q.setFromAxisAngle(V(0, 1, 0), i % 2 ? Math.PI / 2 : 0);
    chain.setMatrixAt(i, m4.compose(V(0, -len + 0.13 + i * 0.024, 0), q, V(1, 1, 1)));
  }
  chain.computeBoundingSphere();
  drop.add(chain, body);
  return { group: pivot, body, bulb, halo, inner, beam, len };
}

// Dust turning in the lamplight and a low cold haze.
function buildDust(uniforms, glowMap, theme) {
  const R = rng(21);
  const n = 260;
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos.set([(R() - 0.5) * 2.6, 0.3 + R() * 1.8, 0.8 - R() * R() * 5], i * 3);
    seed[i] = R();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: uniforms.uTime, uMap: { value: glowMap }, uScale: { value: 800 }, uA: { value: 1 }, uLamp: { value: V(0, 1.7, -0.3) }, uDust: { value: V(...theme.dust).multiplyScalar(theme.dustGlow) } },
    vertexShader: `uniform float uTime,uScale; uniform vec3 uLamp; attribute float seed; varying float vA;
      void main(){ vec3 p=position; float t=uTime*(.05+seed*.08)+seed*40.;
        p+=vec3(sin(t*1.3)*.16, sin(t*1.9+seed*5.)*.1, cos(t)*.13);
        vec3 d=p-vec3(uLamp.x,1.1,uLamp.z);
        vA=.07+.6*smoothstep(1.0,.1,length(d));
        vec4 mv=modelViewMatrix*vec4(p,1.); vA*=smoothstep(.35,.8,-mv.z);
        gl_PointSize=(.004+seed*.007)*${theme.dustSize.toFixed(2)}*uScale/-mv.z; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform sampler2D uMap; uniform float uA; uniform vec3 uDust; varying float vA;
      void main(){ float a=texture2D(uMap,gl_PointCoord).a; gl_FragColor=vec4(uDust, a*vA*uA); }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  return pts;
}

export function createWorld({ scene, quality, glowMap, theme = themeOf('winter') }) {
  const FOG = new THREE.Color(theme.fog), DAWN_FOG = new THREE.Color(theme.dawnFog);
  const uniforms = {
    uTime: { value: 0 }, uDawn: { value: 0 }, uTravel: { value: 0 },
    uSweep: { value: -9 }, uSweepA: { value: 0 }, uOut: { value: 0 }, ...(theme.view === 'winter' ? { uFrost: { value: frostTexture() } } : {}),
  };
  const group = new THREE.Group();
  scene.add(group);
  scene.fog = new THREE.FogExp2(FOG.clone(), theme.density);
  scene.background = FOG.clone();

  const tiled = (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const nmap = (key, paint, k, repeat = 1) => { const t = tiled(relief(key, () => normalFrom(paint(), k))); t.repeat.setScalar(repeat); return t; };
  const grain = nmap('grain', panelRelief, 3.2);
  const hide = nmap('hide', leatherRelief, 3.4);
  const pile = nmap('pile', () => grainCanvas(41, 128, 2600, 2.6, 0.7), 2.2, 3);
  const pits = nmap('pits', () => grainCanvas(42, 128, 900, 4, 0.6), 1.6, 2);
  const brassWear = tiled(tarnish(43, 150)), ironWear = tiled(tarnish(45, 190));
  const flat = (v) => new THREE.Vector2(v, v);
  const mats = {
    panel: std({ map: tiled(panelTexture(theme)), normalMap: grain, roughness: 0.42, metalness: 0.05, vertexColors: true }),
    walnut: std({ map: tiled(woodTexture(5, theme.walnut, theme.grain)), normalMap: pits, normalScale: flat(0.3), roughness: 0.34, vertexColors: true }),
    walnutSheen: std({ map: tiled(woodTexture(7, theme.tabletop, theme.grain)), roughnessMap: brassWear, roughness: 0.4 }),
    brass: std({ color: theme.brass, metalness: 0.94, roughness: 0.46, roughnessMap: brassWear }),
    leather: std({ color: theme.leather, roughness: 0.38, normalMap: hide, vertexColors: true }),
    iron: std({ color: theme.iron, metalness: 0.8, roughness: 0.62, roughnessMap: ironWear, normalMap: pits, normalScale: flat(0.5) }),
    carpet: std({ map: tiled(carpetTexture(theme.carpet)), normalMap: pile, roughness: 0.95, vertexColors: true }),
    ceiling: std({ color: theme.ceiling, roughness: 0.7, side: THREE.DoubleSide, vertexColors: true }),
    curtain: std({ color: theme.curtain, roughness: 0.8, normalMap: pile, normalScale: flat(0.5), side: THREE.DoubleSide, vertexColors: true }),
    black: std({ color: 0x0c0d10, roughness: 1 }),
  };
  mats.curtain.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float hang = clamp(1.96 - position.y, 0., 1.);
      transformed.x += sin(uTime*1.7 + position.z*.8) * .022 * hang * hang;
      transformed.z += sin(uTime*1.1 + position.z*.5) * .014 * hang;`);
  };

  const car = buildCar(uniforms, mats, theme);
  // one of each shape, built when it is first needed
  const tables = new Map();
  function setTable(shape) {
    if (!tables.has(shape)) {
      const made = buildTable(mats, theme.felt, shape);
      tables.set(shape, made);
      group.add(made);
    }
    for (const [s, made] of tables) made.visible = s === shape;
  }
  setTable(TABLES[4]);
  const lamp = buildLamp(mats, glowMap, theme);
  const LAMP_HOME = V(-0.66, 1.78, -0.55);
  lamp.group.position.set(LAMP_HOME.x, LAMP_HOME.y + lamp.len, LAMP_HOME.z);
  const dust = buildDust(uniforms, glowMap, theme);
  group.add(car.group, lamp.group, dust, buildStory(mats));

  // emergency lamps, one per post; the lose screen puts them out one by one
  const sconces = [];
  const glassGeo = new THREE.SphereGeometry(0.036, 10, 8);
  const addSconce = (x, y, z, size) => {
    const mat = new THREE.MeshBasicMaterial({ color: theme.sconce });
    const m = new THREE.Mesh(glassGeo, mat);
    m.position.set(x, y, z);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color: theme.sconce, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.setScalar(size);
    m.add(halo);
    const cage = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.005, 6, 16), mats.brass);
    cage.rotation.y = Math.PI / 2;
    m.add(cage);
    group.add(m);
    sconces.push({ m, mat, halo, z, on: 1 });
  };
  for (let z = 1.05; z > BULK + 0.2; z -= 1.3) for (const s of [-1, 1]) addSconce(s * (HALF - 0.11), 1.82, z, 0.34);
  for (let z = BULK - 0.3; z > DOOR; z -= 1.15) addSconce((sconces.length % 2 ? 1 : -1) * (NARROW - 0.08), 1.9, z, 0.3);
  addSconce(0, 2.12, DOOR + 0.1, 0.55);
  sconces.sort((a, b) => a.z - b.z);

  // five lights, one of them casting shadows
  const hemi = new THREE.HemisphereLight(...theme.hemi);
  const key = new THREE.SpotLight(theme.key, 10, 6, 0.98, 0.72, 1.25);
  if (quality === 'high') {
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.radius = 4;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.015;
    key.shadow.camera.near = 0.25;
    key.shadow.camera.far = 4.5;
  }
  const red = new THREE.PointLight(theme.accent, theme.accentPower, 8, 1.4);
  red.position.set(0.25, 2.1, -3.4);
  const rim = new THREE.DirectionalLight(theme.rim, 1.7);
  rim.position.set(1.8, 2.0, -2.4);
  rim.target.position.set(0, 1.1, -0.6);
  // trackside lights sweeping through; also lends itself to muzzle flashes
  const sweep = new THREE.PointLight(0xffc37a, 0, 6, 1.3);
  group.add(hemi, key, key.target, red, rim, rim.target, sweep);

  const mood = { dawn: 0, lose: 0, hush: 0 };
  const sway = { x: 0, y: 0, roll: 0 };
  const swing = { x: 0.035, vx: 0, z: 0, vz: 0.02 };
  let speed = 1, travel = 0, nextSweep = 3, sweepAt = -10, sweepSide = 1;
  let nextJolt = 2, secondJolt = 0, bump2 = 0, bumpV = 0, flashAt = -10, flashPower = 0;
  const flashPos = V(0, 1, 0);
  const tmp = V(0, 0, 0);
  const fogNight = FOG.clone();

  const world = {
    solid: createSolid(car.group, new THREE.Box3(V(-3, 0, -4), V(3, 3, 4))), // walls and seats, for whatever flies into them
    group, uniforms, mood, sway, key, lamp, mats, sconces, setTable,
    lampPosition: V(0, 0, 0),
    kick(k) { swing.vx += (Math.random() - 0.3) * k * 1.3; swing.vz += (Math.random() - 0.5) * k; bumpV += k * 0.12; },
    // one capped burst of warm light at the muzzle
    muzzleLight(pos, power) { flashPos.copy(pos); flashPower = power; flashAt = uniforms.uTime.value; },
    setPointScale(v) { dust.material.uniforms.uScale.value = v; },
    update(dt, t, reduced) {
      uniforms.uTime.value = t;
      speed += ((mood.dawn > 0.02 ? 0 : 1) - speed) * Math.min(1, dt * 0.55);
      travel += dt * speed;
      uniforms.uTravel.value = travel * 1.2;
      uniforms.uDawn.value = mood.dawn;
      uniforms.uOut.value = mood.lose;

      // rail joints: a double knock that jumps the lamp
      if (t > nextJolt && speed > 0.3) {
        nextJolt = t + 2.3 + Math.random() * 2.4;
        secondJolt = t + 0.17;
        bumpV -= 0.06 * speed; swing.vz += 0.018;
      }
      if (secondJolt && t > secondJolt) { secondJolt = 0; bumpV -= 0.045 * speed; swing.vx += 0.02; }
      bumpV += (-bump2 * 190 - bumpV * 14) * Math.min(dt, 0.03);
      bump2 += bumpV * Math.min(dt, 0.03);
      const calm = reduced ? 0 : 1;
      sway.x = (Math.sin(t * 0.83) * 0.007 + Math.sin(t * 2.1) * 0.0022) * speed * calm;
      sway.y = (bump2 * 1.4 + Math.sin(t * 1.7) * 0.0016) * speed * calm;
      sway.roll = (Math.sin(t * 0.61) * 0.0045 + Math.sin(t * 1.43) * 0.002) * speed * calm;

      // damped pendulum, kept moving by the carriage
      const h = Math.min(dt, 0.033);
      swing.vx += (-swing.x * 9.6 - swing.vx * 0.28 + Math.sin(t * 0.83) * 0.1 * speed) * h;
      swing.vz += (-swing.z * 9.6 - swing.vz * 0.35 + Math.sin(t * 1.21) * 0.035 * speed) * h;
      swing.x = THREE.MathUtils.clamp(swing.x + swing.vx * h, -0.28, 0.28);
      swing.z = THREE.MathUtils.clamp(swing.z + swing.vz * h, -0.2, 0.2);
      const k = reduced ? 0.2 : 1;
      lamp.group.rotation.set(swing.z * k, 0, swing.x * k);
      lamp.group.updateMatrixWorld(true);
      lamp.bulb.getWorldPosition(world.lampPosition);
      key.position.copy(world.lampPosition).add(tmp.set(0.06, -0.05, 0.04));
      // the cone leans with the lamp, so pools of light slide over the table
      key.target.position.set(0.04 + swing.x * k * 1.4, TABLE_Y, -0.1 - swing.z * k * 1.4);
      dust.material.uniforms.uLamp.value.copy(world.lampPosition);

      // lose: the lamps die from the far end of the car to the near one
      const n = sconces.length;
      sconces.forEach((s, i) => {
        const on = mood.lose * (n + 3) > i + 0.5 ? 0 : 1;
        s.on = on;
        const v = on * (0.88 + 0.12 * Math.sin(t * 2.3 + i)) * (1 - mood.dawn * 0.5);
        s.mat.color.setHex(theme.sconce).multiplyScalar(0.08 + v * 0.92);
        s.halo.material.opacity = 0.55 * v;
      });
      const main = 1 - THREE.MathUtils.smoothstep(mood.lose, 0.72, 0.98);
      const flicker = reduced ? 1 : 1 + Math.sin(t * 13.1) * 0.012 + Math.sin(t * 7.3) * 0.016;
      const dim = main * (1 - mood.hush * 0.38) * flicker;
      key.intensity = 10 * dim * (1 - mood.dawn * 0.45);
      lamp.bulb.material.color.setHex(theme.bulb).multiplyScalar(0.05 + main * 0.95);
      lamp.inner.material.color.setHex(theme.inner).multiplyScalar(0.05 + main * 0.95);
      lamp.halo.material.opacity = 0.4 * dim;
      lamp.beam.material.uniforms.uA.value = dim * (1 - mood.dawn * 0.8);
      lamp.beam.material.uniforms.uTime.value = t;
      red.intensity = theme.accentPower * (1 - mood.lose * 0.9) * (1 + mood.hush * 0.25) * (1 - mood.dawn * 0.85) * (reduced ? 1 : 0.92 + 0.08 * Math.sin(t * 2.3));
      hemi.intensity = theme.hemi[2] * (1 - mood.lose * 0.82) * (1 - mood.hush * 0.3) + mood.dawn * 1.9;
      hemi.color.setHex(theme.hemi[0]).lerp(tmpColor.setHex(theme.dawnHemi), mood.dawn);
      rim.intensity = 1.7 * (1 - mood.lose * 0.7) + mood.dawn * 1.4;
      rim.color.setHex(theme.rim).lerp(tmpColor.setHex(theme.dawnRim), mood.dawn);

      // a trackside light every so often, sliding the length of the car
      if (t > nextSweep && speed > 0.5) {
        nextSweep = t + 7 + Math.random() * 9;
        sweepAt = t;
        sweepSide = Math.random() < 0.5 ? -1 : 1;
      }
      const a = (t - sweepAt) / 1.5;
      const passing = a >= 0 && a < 1 ? Math.sin(a * Math.PI) ** 2 * (reduced ? 0.25 : 1) * (1 - mood.lose * 0.6) : 0;
      uniforms.uSweep.value = -7 + a * 10;
      uniforms.uSweepA.value = passing;
      const f = t - flashAt;
      if (f >= 0 && f < 0.3) {
        sweep.position.copy(flashPos);
        sweep.color.setHex(0xffb060);
        sweep.intensity = flashPower * Math.exp(-f * 11);
      } else {
        sweep.position.set(sweepSide * 1.35, 1.6, -7 + a * 10);
        sweep.color.setHex(theme.sweep);
        sweep.intensity = passing * 6;
      }

      fogNight.copy(FOG).multiplyScalar(1 - mood.lose * 0.6);
      scene.fog.color.copy(fogNight).lerp(DAWN_FOG, mood.dawn * 0.6);
      scene.background.copy(scene.fog.color);
      scene.fog.density = theme.density + mood.lose * 0.08 - mood.dawn * 0.05;
      car.doorWin.material.color.setHex(theme.doorWin).multiplyScalar(1 - mood.lose * 0.85).lerp(tmpColor.setHex(theme.dawnDoor), mood.dawn);
      dust.material.uniforms.uA.value = (1 - mood.lose * 0.8) * (1 - mood.dawn * 0.5);
    },
  };
  const tmpColor = new THREE.Color();
  return world;
}
