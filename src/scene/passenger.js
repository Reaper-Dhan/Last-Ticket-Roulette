// The night travellers. Same rig and animation set as the Conductor, four ordinary people:
// 0 quilted jacket and wool cap, 1 long teal coat and brimmed hat, 2 plum cape, headscarf and
// spectacles, 3 mustard duffel coat and ear-flap hat.
import { PAL, bake, mesh, loft as fullLoft, sweep as fullSweep, lathe, solidMaterial } from './props.js';
import { createRig, createArm, stitches } from './conductor.js';
import { HUMANS, human, createBody, ghostParts } from './human.js';

const CLOTH = [0.94, 0, 0.45], LEATHER = [0.58, 0, 0.25], SKIN = [0.68, 0, 0.12], BRASS = [0.34, 0.75, 0.15], HAIR = [0.62, 0, 0.3];
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const bell = (d, w) => Math.exp(-((d / w) ** 2));
const noise = (p) => Math.abs(Math.sin(p.x * 127.1 + p.y * 311.7 + p.z * 74.7) * 43758.5453) % 1;
const snow = (p, n) => clamp01((n.y - 0.6) * 0.9 + (noise(p) - 0.7) * 0.3);

// four passengers can share the screen, so theirs are lighter than the Conductor's
const thin = (n, k, min) => Math.max(min, Math.round(n * k));
const sweep = (T, pts, r, o = {}) => fullSweep(T, pts, r, { ...o, seg: thin(o.seg ?? 16, 0.58, 3), rad: thin(o.rad ?? 10, 0.66, 4) });
const loft = (T, rings, o = {}) => fullLoft(T, rings, { ...o, seg: thin(o.seg ?? 32, 0.74, 14), sub: thin(o.sub ?? 4, 0.66, 1) });

const LOOKS = [
  {
    coat: 0x7a5230, dark: 0x2c2420, glove: 0x5c3018, seam: 0x2e170c, skin: 0x8a5e48, hair: 0x2c1d14,
    waistY: 0.6, shoulder: [0.25, 0.995, -0.012], neck: [0, 0.53, 0.02], glovescale: 1.02,
    rings: [[-0.04, 0.235, 0.175, 0, 2.4], [0.1, 0.235, 0.18, 0, 2.4], [0.24, 0.265, 0.195, 0, 2.5], [0.36, 0.305, 0.185, 0, 2.6], [0.43, 0.29, 0.16, -0.006, 2.4], [0.48, 0.23, 0.125, -0.012, 2.3], [0.52, 0.135, 0.095, -0.008, 2.1], [0.56, 0.06, 0.058, 0, 2]],
    upper: [0.098, 0.082, 0.07], fore: [0.072, 0.062, 0.052], face: 1.07, jaw: 1.12,
    posture: { lean: 0.035, headP: 0.02, headR: 0, rest: 0.22 },
  },
  {
    coat: 0x46868a, dark: 0x1f3c42, glove: 0x1d1b20, seam: 0x4a454f, skin: 0xa4755f, hair: 0x3a2416,
    waistY: 0.62, shoulder: [0.19, 1.04, -0.01], neck: [0, 0.56, 0.015], glovescale: 0.86,
    rings: [[-0.04, 0.165, 0.128, 0, 2.3], [0.13, 0.148, 0.122, 0, 2.3], [0.28, 0.182, 0.14, 0.008, 2.4], [0.39, 0.228, 0.132, 0, 2.6], [0.455, 0.222, 0.108, -0.008, 2.3], [0.505, 0.155, 0.085, -0.01, 2.1], [0.55, 0.08, 0.064, -0.004, 2], [0.6, 0.044, 0.044, 0, 2]],
    upper: [0.07, 0.056, 0.048], fore: [0.05, 0.043, 0.039], face: 0.93, jaw: 0.86,
    posture: { lean: -0.05, headP: -0.05, headR: -0.04, rest: 0.16 },
  },
  {
    coat: 0x5d3363, dark: 0x2b1730, glove: 0x4b4650, seam: 0x8a8292, skin: 0x9b6f5c, hair: 0x9d9a98,
    waistY: 0.57, shoulder: [0.195, 0.95, -0.008], neck: [0, 0.5, 0.04], glovescale: 0.84,
    rings: [[-0.04, 0.2, 0.15, 0, 2.3], [0.12, 0.19, 0.152, 0, 2.3], [0.26, 0.21, 0.165, 0.005, 2.4], [0.36, 0.228, 0.15, -0.005, 2.4], [0.43, 0.2, 0.125, -0.018, 2.2], [0.48, 0.12, 0.095, -0.012, 2], [0.52, 0.055, 0.055, 0, 2]],
    upper: [0.072, 0.06, 0.05], fore: [0.054, 0.048, 0.04], face: 0.98, jaw: 0.9,
    posture: { lean: 0.11, headP: 0.03, headR: 0.06, rest: 0.1 },
  },
  {
    coat: 0xb0822c, dark: 0x3b3428, glove: 0x8a6a42, seam: 0x4a3620, skin: 0x70493a, hair: 0x17100c,
    waistY: 0.63, shoulder: [0.225, 1.075, -0.01], neck: [0, 0.57, 0.012], glovescale: 0.94,
    rings: [[-0.04, 0.2, 0.15, 0, 2.6], [0.12, 0.188, 0.148, 0, 2.6], [0.27, 0.215, 0.158, 0.004, 2.8], [0.4, 0.268, 0.15, 0, 3], [0.475, 0.258, 0.125, -0.008, 2.7], [0.525, 0.17, 0.095, -0.01, 2.2], [0.56, 0.085, 0.07, -0.004, 2], [0.6, 0.048, 0.048, 0, 2]],
    upper: [0.086, 0.072, 0.062], fore: [0.064, 0.058, 0.05], face: 0.97, jaw: 0.95,
    posture: { lean: 0.05, headP: 0.05, headR: 0.11, rest: 0.2 },
  },
];

const shared = new WeakMap(); // one material for every passenger
function material(THREE) {
  let m = shared.get(THREE);
  if (!m) shared.set(THREE, m = solidMaterial(THREE, { rim: 0.13 }));
  return m;
}

/* ------------------------------------------------------------------ head */

const HEAD = [[0.043, 0.012, 0.014, 0.066], [0.052, 0.037, 0.04, 0.05], [0.066, 0.056, 0.062, 0.031], [0.086, 0.068, 0.079, 0.015], [0.108, 0.076, 0.087, 0.006], [0.14, 0.083, 0.092, 0], [0.165, 0.086, 0.094, -0.002], [0.195, 0.087, 0.097, -0.006], [0.23, 0.076, 0.087, -0.009], [0.252, 0.053, 0.063, -0.01], [0.263, 0.008, 0.009, -0.01]];

function headShape(L) {
  const ring = (y) => {
    let i = 0;
    while (i < HEAD.length - 2 && y > HEAD[i + 1][0]) i++;
    const a = HEAD[i], b = HEAD[i + 1], k = clamp01((y - a[0]) / (b[0] - a[0]));
    const l = (j) => a[j] + (b[j] - a[j]) * k;
    const jaw = 1 + (L.jaw - 1) * clamp01((0.13 - y) / 0.07);
    return [l(1) * L.face * jaw, l(2), l(3)];
  };
  // the features, as bumps and hollows on the front of the skull
  const relief = (x, y) => {
    const ax = Math.abs(x);
    let d = 0.0085 * bell(ax - 0.03, 0.026) * bell(y - 0.165, 0.0085)        // brow
      - 0.0125 * bell(ax - 0.031, 0.0155) * bell(y - 0.146, 0.0115)          // eye sockets
      + 0.012 * bell(x, 0.0072) * bell(y - 0.139, 0.024)                     // bridge
      + 0.022 * bell(x, 0.0095) * bell(y - 0.119, 0.0095)                    // tip
      + 0.0095 * bell(ax - 0.0115, 0.0056) * bell(y - 0.1155, 0.0056)        // nostrils
      - 0.004 * bell(x, 0.011) * bell(y - 0.106, 0.0045)
      + 0.0058 * bell(x, 0.02) * bell(y - 0.0975, 0.0045)                    // lips
      - 0.0075 * bell(x, 0.022) * bell(y - 0.0902, 0.0024)
      + 0.0066 * bell(x, 0.0175) * bell(y - 0.0828, 0.0048)
      - 0.004 * bell(x, 0.018) * bell(y - 0.074, 0.005)
      + 0.0065 * bell(x, 0.022) * bell(y - 0.06, 0.011)                      // chin
      + 0.0045 * bell(ax - 0.05, 0.019) * bell(y - 0.124, 0.015)             // cheekbones
      - 0.0035 * bell(ax - 0.045, 0.017) * bell(y - 0.09, 0.018);            // hollows
    return d;
  };
  const z = (x, y) => {
    const [hw, hd, z0] = ring(y);
    return z0 + hd * Math.sqrt(Math.max(0, 1 - (x / Math.max(hw, 0.001)) ** 2)) + relief(x, y);
  };
  return { ring, relief, z };
}

function headGeometry(THREE, shape, rows = 36, cols = 30) {
  const pos = [], idx = [];
  const y0 = HEAD[0][0], y1 = HEAD[HEAD.length - 1][0];
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    // rows crowd round the nose and mouth
    const y = y0 + (y1 - y0) * (v - 0.075 * Math.sin(v * Math.PI * 2));
    const [hw, hd, z0] = shape.ring(y);
    for (let i = 0; i <= cols; i++) {
      const u = (i / cols) * 2 - 1;
      const a = Math.PI * (u * 0.42 + 0.58 * u * u * u); // columns crowd the face
      const x = hw * Math.sin(a), c = Math.cos(a);
      pos.push(x, y, z0 + hd * c + (c > 0 ? shape.relief(x, y) * Math.min(1, c * 1.8) : 0));
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function faceParts(THREE, L, shape, v) {
  const lip = new THREE.Color(L.skin).lerp(new THREE.Color(0x7a2a2a), v === 2 ? 0.5 : 0.36);
  const stubble = new THREE.Color(L.hair);
  const warm = new THREE.Color(0x8c3a2c), shade = new THREE.Color(0x150c10);
  const paint = (p, c, n) => {
    if (p.z < 0.02) return;
    const x = Math.abs(p.x), y = p.y;
    c.lerp(warm, 0.3 * bell(x - 0.048, 0.022) * bell(y - 0.115, 0.018) + 0.22 * bell(p.x, 0.014) * bell(y - 0.117, 0.012));
    c.lerp(lip, 0.9 * bell(p.x, 0.02) * Math.max(bell(y - 0.097, 0.0046), bell(y - 0.0835, 0.0052)));
    c.lerp(shade, 0.7 * bell(p.x, 0.021) * bell(y - 0.0902, 0.0022) + 0.45 * bell(x - 0.031, 0.016) * bell(y - 0.148, 0.012));
    c.lerp(shade, 0.35 * bell(x - 0.0105, 0.0035) * bell(y - 0.1085, 0.003)); // nostril shadow
    if (v === 3) c.lerp(stubble, 0.35 * clamp01((0.105 - y) / 0.02) * (1 - bell(p.x, 0.02) * bell(y - 0.09, 0.012)));
    c.lerp(shade, 0.42 * clamp01((y - 0.158) / 0.03)); // under the hat
  };
  const parts = [
    { g: headGeometry(THREE, shape), c: L.skin, s: SKIN, t: 'skin', cf: paint },
    { g: lathe(THREE, [[0.05, -0.05], [0.042, -0.012], [0.04, 0.03], [0.044, 0.07], [0.03, 0.1]], 14), c: L.skin, s: SKIN, t: 'skin', p: [0, 0, -0.004], sc: [L.face * L.jaw, 1, 1], cf: (p, c) => c.lerp(shade, 0.55 * clamp01((p.y - 0.01) / 0.05)) },
  ];
  const at = (x, y, out = 0) => [x, y, shape.z(x, y) + out];
  for (const s of [-1, 1]) {
    const x = s * 0.031 * L.face, y = 0.1455, z = shape.z(x, y) - 0.0062;
    parts.push({ g: new THREE.SphereGeometry(0.0092, 9, 7), c: 0x8d857c, s: [0.12, 0, 0], t: 'flat', p: [x, y, z] });
    parts.push({ g: new THREE.SphereGeometry(0.0046, 6, 4), c: 0x140d0a, s: [0.05, 0, 0], t: 'flat', p: [x - s * 0.0006, y - 0.0004, z + 0.0064] });
    // lids and brows
    parts.push({ g: sweep(THREE, [[x - 0.0115, y + 0.0004, z + 0.0045], [x, y + 0.0058, z + 0.0092], [x + 0.0115, y + 0.0004, z + 0.0045]], [0.0018, 0.0031, 0.0018], { seg: 8, rad: 6 }), c: L.skin, s: SKIN, t: 'skin', cf: (p, c) => c.multiplyScalar(0.75) });
    parts.push({ g: sweep(THREE, [[x - 0.012, y - 0.0012, z + 0.0046], [x, y - 0.0052, z + 0.0082], [x + 0.012, y - 0.0012, z + 0.0046]], [0.0012, 0.0021, 0.0012], { seg: 8, rad: 5 }), c: L.skin, s: SKIN, t: 'skin' });
    parts.push({ g: sweep(THREE, [at(s * 0.01, 0.1625, 0.0008), at(s * 0.028, 0.1668, 0.0012), at(s * 0.05, 0.1625, 0)], [0.0028, 0.0036, 0.0012], { seg: 10, rad: 5, flat: 0.55 }), c: L.hair, s: HAIR, t: 'felt', ts: 30 });
    // ears
    const [hw] = shape.ring(0.135);
    const ex = s * (hw - 0.001);
    parts.push({ g: new THREE.TorusGeometry(0.0165, 0.0058, 5, 11, Math.PI * 1.65), c: L.skin, s: SKIN, t: 'skin', p: [ex, 0.135, -0.012], r: [0, s * 1.35, s > 0 ? -1.3 : 4.44], sc: [0.82, 1.2, 0.8] });
    parts.push({ g: new THREE.SphereGeometry(0.017, 7, 5), c: L.skin, s: SKIN, t: 'skin', p: [ex - s * 0.004, 0.133, -0.012], sc: [0.35, 1.05, 0.72], cf: (p, c) => c.multiplyScalar(0.7) });
  }
  return parts;
}

// a soft cap of hair or felt over the back and sides of the skull
const shell = (THREE, shape, ys, grow, a0, color, extra = {}) => ({
  g: loft(THREE, ys.map((y) => { const [hw, hd, z0] = shape.ring(Math.min(0.261, Math.max(0.045, y))); return [y, hw + grow, hd + grow, z0]; }), { seg: 30, sub: 2, a0, a1: Math.PI * 2 - a0, mod: extra.mod, capTop: extra.capTop }),
  c: color, s: extra.s || HAIR, t: extra.t || 'felt', ts: extra.ts || 22, frost: extra.frost,
});

function hatParts(THREE, L, shape, v) {
  const h = [];
  const tilt = (parts, r, p) => { for (const part of parts) { part.r = r; part.p = p; } h.push(...parts); };
  const ring = (y, rx, rz, z = 0, n = 18) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [Math.sin(a) * rx, y, z + Math.cos(a) * rz]; });
  if (v === 0) {
    // ribbed wool cap with a turned band and bobble, short beard and moustache
    const rib = (p, a) => { const f = 1 + Math.abs(Math.sin(a * 17)) * 0.03; p.x *= f; p.z *= f; };
    h.push({ g: loft(THREE, [[0.183, 0.1, 0.106, -0.005], [0.23, 0.095, 0.1, -0.008], [0.27, 0.07, 0.076, -0.015], [0.292, 0.03, 0.033, -0.02]], { seg: 40, sub: 3, capTop: true, mod: rib }), c: 0x35543f, s: [1, 0, 0.5], t: 'knit', ts: 9, frost: snow });
    h.push({ g: sweep(THREE, ring(0.19, 0.096, 0.103, -0.005), 0.019, { seg: 40, rad: 9, closed: true, mod: (t) => 1 + Math.sin(t * 270) * 0.07 }), c: 0x466b50, s: [1, 0, 0.5], t: 'knit', ts: 10 });
    h.push({ g: new THREE.IcosahedronGeometry(0.036, 1), c: 0xc4b291, s: [1, 0, 1], t: 'felt', ts: 16, p: [0, 0.32, -0.022], cf: (p, c) => c.multiplyScalar(0.7 + noise(p) * 0.55) });
    h.push({ g: loft(THREE, [[0.036, 0.034, 0.034, 0.05], [0.055, 0.064, 0.064, 0.038], [0.082, 0.082, 0.08, 0.022], [0.108, 0.086, 0.09, 0.007]], { seg: 34, sub: 4, a0: -1.55, a1: 1.55, cap: true, mod: (p, a, t) => { const k = 1 + Math.sin(a * 41 + p.y * 500) * 0.022 + Math.sin(a * 23 - p.y * 300) * 0.02; p.x *= k; p.z *= k; p.y += Math.sin(a * 2) ** 2 * t * 0.012; } }), c: L.hair, s: HAIR, t: 'felt', ts: 26 });
    for (const s of [-1, 1]) h.push({ g: sweep(THREE, [[0, 0.104, shape.z(0, 0.104) + 0.004], [s * 0.022, 0.099, shape.z(0.022, 0.099) + 0.006], [s * 0.042, 0.082, shape.z(0.042, 0.082) + 0.003]], [0.0075, 0.0068, 0.0015], { seg: 10, rad: 7 }), c: L.hair, s: HAIR, t: 'felt', ts: 30 });
    h.push(shell(THREE, shape, [0.09, 0.14, 0.19], 0.005, 1.75, L.hair));
  } else if (v === 1) {
    // hair to the nape, a wide-brimmed felt hat with a band and a feather
    h.push(shell(THREE, shape, [0.05, 0.11, 0.17, 0.23], 0.009, 1.45, L.hair, { mod: (p, a) => { const f = 1 + Math.sin(a * 37) * 0.025 + Math.sin(a * 17) * 0.02; p.x *= f; p.z *= f; } }));
    tilt([
      { g: lathe(THREE, [[0.089, 0.214], [0.135, 0.204], [0.17, 0.207], [0.183, 0.217], [0.18, 0.222], [0.166, 0.216], [0.135, 0.215], [0.094, 0.226], [0.091, 0.235], [0.081, 0.298], [0.072, 0.314], [0.056, 0.318], [0.032, 0.304], [0, 0.301]], 24), c: 0x2e2a33, s: [0.9, 0, 0.3], t: 'felt', ts: 12, frost: snow },
      { g: lathe(THREE, [[0.0945, 0.228], [0.0935, 0.245], [0.0912, 0.258]], 24), c: 0x8c3a26, s: LEATHER, t: 'leather' },
      { g: sweep(THREE, [[0.09, 0.242, 0.03], [0.112, 0.3, -0.012], [0.102, 0.362, -0.082]], [0.0025, 0.017, 0.001], { seg: 24, rad: 6, flat: 0.16, mod: (t) => 1 + Math.abs(Math.sin(t * 70)) * 0.18 - 0.1 }), c: 0xb8cbd6, s: CLOTH, t: 'paper' },
      { g: new THREE.SphereGeometry(0.008, 10, 7), c: PAL.brass, s: BRASS, t: 'brass', sc: [0.5, 1, 1] },
    ], [0.1, 0, -0.07], [0.016, -0.01, -0.018]);
    h[h.length - 1].p = [0.109, 0.235, 0.012];
  } else if (v === 2) {
    // a knitted headscarf tied under the chin, grey hair, round brass spectacles
    h.push(shell(THREE, shape, [0.09, 0.15, 0.21, 0.25], 0.006, 1.25, L.hair, { capTop: true }));
    for (const s of [-1, 1]) {
      h.push({ g: sweep(THREE, [[0, 0.232, shape.z(0, 0.232) + 0.002], [s * 0.036, 0.219, shape.z(0.036, 0.219) + 0.003], [s * 0.064, 0.188, shape.z(0.064, 0.188) + 0.001], [s * 0.077, 0.148, shape.z(0.077, 0.148) - 0.006]], [0.011, 0.019, 0.016, 0.007], { seg: 24, rad: 9, flat: 0.45, mod: (t, a) => 1 + Math.sin(a * 6 + t * 8) * 0.1 }), c: L.hair, s: HAIR, t: 'felt', ts: 30 });
    }
    const scarf = loft(THREE, [[0.045, 0.055, 0.062, 0.012, 2], [0.09, 0.09, 0.095, 0.004, 2], [0.16, 0.106, 0.112, -0.006, 2], [0.23, 0.098, 0.11, -0.012, 2], [0.275, 0.064, 0.078, -0.018, 2], [0.292, 0.008, 0.012, -0.02, 2]], { seg: 40, sub: 4, a0: 0.92, a1: Math.PI * 2 - 0.92, mod: (p, a, t) => { const f = 1 + Math.sin(a * 7 + t * 5) * 0.025 * (1 - t); p.x *= f; p.z *= f; if (t > 0.72) p.z += (t - 0.72) * 0.1 * Math.max(0, Math.cos(a)); } });
    h.push({ g: scarf, c: 0x6f7f92, s: [0.98, 0, 0.4], t: 'knit', ts: 9, frost: snow });
    const edge = (s) => [[0.03, 0.035], [0.068, 0.085], [0.084, 0.15], [0.073, 0.215], [0.04, 0.25], [0, 0.262]].map(([x, y]) => [s * x, y, shape.z(x, Math.min(y, 0.26)) - 0.006 - x * 0.12]);
    for (const s of [-1, 1]) {
      h.push({ g: sweep(THREE, edge(s), 0.011, { seg: 30, rad: 7, mod: (t) => 1 + Math.sin(t * 150) * 0.12 }), c: 0x8292a6, s: [0.98, 0, 0.4], t: 'knit', ts: 14 });
      h.push({ g: sweep(THREE, [[0, 0.028, 0.072], [s * 0.022, -0.002, 0.085], [s * 0.04, -0.055, 0.14]], [0.011, 0.017, 0.022], { seg: 14, rad: 7, flat: 0.3 }), c: 0x6f7f92, s: [0.98, 0, 0.4], t: 'knit', ts: 12 });
      const x = s * 0.0305, z = shape.z(x, 0.146) + 0.011;
      h.push({ g: new THREE.TorusGeometry(0.0172, 0.00165, 4, 18), c: 0xd8b060, s: [0.25, 0.85, 0.1], t: 'brass', p: [x, 0.1455, z] });
      h.push({ g: sweep(THREE, [[x + s * 0.017, 0.148, z], [s * 0.08, 0.15, z - 0.04], [s * 0.089, 0.14, -0.012]], 0.0012, { seg: 12, rad: 4 }), c: 0xd8b060, s: [0.3, 0.85, 0.1], t: 'brass' });
    }
    h.push({ g: sweep(THREE, [[-0.0135, 0.147, shape.z(0.0135, 0.147) + 0.012], [0, 0.152, shape.z(0, 0.152) + 0.008], [0.0135, 0.147, shape.z(0.0135, 0.147) + 0.012]], 0.0012, { seg: 8, rad: 4 }), c: 0xd8b060, s: [0.3, 0.85, 0.1], t: 'brass' });
    h.push({ g: new THREE.IcosahedronGeometry(0.019, 1), c: 0x6f7f92, s: [0.98, 0, 0.4], t: 'knit', p: [0, 0.028, 0.078], sc: [1.3, 0.9, 0.9] });
  } else {
    // fur-lined ear-flap hat with goggles pushed up, and a tangle of dark hair
    const fuzz = (p) => { const f = 1 + (noise(p) - 0.5) * 0.11; p.x *= f; p.z *= f; };
    const FUR = [1, 0, 0.9];
    h.push(shell(THREE, shape, [0.09, 0.14, 0.19], 0.007, 1.5, L.hair));
    h.push({ g: loft(THREE, [[0.186, 0.104, 0.11, -0.006, 2.4], [0.232, 0.102, 0.108, -0.008, 2.6], [0.272, 0.083, 0.09, -0.012, 2.4], [0.292, 0.035, 0.04, -0.015, 2]], { seg: 32, sub: 3, capTop: true }), c: 0x3e342a, s: LEATHER, t: 'leather', frost: snow });
    h.push({ g: sweep(THREE, [[-0.085, 0.2, 0.062], [-0.045, 0.212, 0.108], [0, 0.216, 0.118], [0.045, 0.212, 0.108], [0.085, 0.2, 0.062]], [0.018, 0.028, 0.031, 0.028, 0.018], { seg: 30, rad: 12, mod: (t, a) => 1 + Math.sin(t * 140 + a * 5) * 0.09 + Math.sin(a * 11 - t * 90) * 0.08 }), c: 0xb59c76, s: FUR, t: 'felt', ts: 15 });
    for (const s of [-1, 1]) {
      h.push({ g: sweep(THREE, [[s * 0.093, 0.205, -0.008], [s * 0.107, 0.15, -0.012], [s * 0.103, 0.09, -0.006], [s * 0.09, 0.05, 0.004]], [0.028, 0.04, 0.034, 0.014], { seg: 24, rad: 12, flat: 0.34, mod: (t, a) => 1 + Math.sin(t * 90 + a * 5) * 0.07 }), c: 0x9c8460, s: FUR, t: 'felt', ts: 15 });
      h.push({ g: sweep(THREE, [[s * 0.09, 0.05, 0.004], [s * 0.075, -0.01, 0.045], [s * 0.082, -0.075, 0.075]], 0.0028, { seg: 12, rad: 5 }), c: 0x2a221a, s: LEATHER });
      h.push({ g: new THREE.TorusGeometry(0.024, 0.0065, 5, 16), c: PAL.brass, s: [0.4, 0.75, 0.3], t: 'brass', p: [s * 0.029, 0.252, 0.089], r: [-0.42, s * 0.22, 0] });
      h.push({ g: new THREE.CircleGeometry(0.02, 18), c: 0x223038, s: [0.04, 0.6, 0], t: 'flat', p: [s * 0.029, 0.252, 0.091], r: [-0.42, s * 0.22, 0] });
    }
    h.push({ g: sweep(THREE, ring(0.245, 0.101, 0.108, -0.009), 0.0065, { seg: 40, rad: 5, closed: true, flat: 1.5 }), c: 0x1d1712, s: LEATHER });
  }
  return h;
}

/* ------------------------------------------------------------------ body */

// Seat height and bearing of the real figures.
const SEATED = [
  { seat: 0.52, z: -0.05, headDown: -0.06, posture: { lean: 0.05, headP: 0, headR: 0, rest: 0.2 } },
  { seat: 0.5, z: -0.04, headDown: -0.06, posture: { lean: -0.02, headP: 0, headR: -0.03, rest: 0.17 } },
  { seat: 0.65, z: 0.06, headDown: -0.1, posture: { lean: 0.07, headP: 0.02, headR: 0.04, rest: 0.13 } },
  { seat: 0.48, z: -0.05, headDown: -0.06, posture: { lean: 0.03, headP: 0, headR: 0.03, rest: 0.2 } },
  { seat: 0.52, z: -0.04, headDown: -0.06, posture: { lean: -0.01, headP: 0, headR: 0.03, rest: 0.16 } },
  { seat: 0.52, z: -0.04, headDown: -0.06, posture: { lean: 0.05, headP: 0.01, headR: -0.03, rest: 0.18 } },
  { seat: 0.52, z: -0.04, headDown: -0.06, posture: { lean: 0.03, headP: 0, headR: -0.02, rest: 0.15 } },
  { seat: 0.51, z: -0.04, headDown: -0.06, posture: { lean: 0, headP: 0, headR: 0.04, rest: 0.18 } },
];
const MOOD = { calm: 0, pleased: -0.05, wary: 0.07, angry: 0.13 };

function realPassenger(THREE, v) {
  const { posture, ...place } = SEATED[v];
  const body = createBody(THREE, HUMANS[v], place);
  const { group, size } = body;
  group.name = 'passenger' + v;
  const parts = ghostParts(THREE, group);
  const selfGrip = [-0.26, 0.58, 0.32];
  const cfg = {
    waistY: size.waist, shoulder: size.shoulder, L1: size.L1, L2: size.L2, hand: 1, neck: [0, size.neck[1] - size.waist, size.neck[2]], posture,
    rest: [posture.rest, 0.79, 0.4], reachAt: [-0.08, 0.82, 0.55], aimAt: [0, 1.1, 1.6], aimGrip: [-0.1, size.shoulder[1] - 0.09, 0.2],
    real: true, falls: ['forward', 'back', 'forward', 'side', 'side', 'forward', 'back', 'forward'][v], selfGap: 0.11, selfGrip, selfPoint: [0, 0.03, 0.11], selfHeadP: -0.1,
    fright: v,
  };
  const rig = createRig(THREE, cfg, parts);
  const headAnchor = new THREE.Object3D(), handAnchor = new THREE.Object3D();
  headAnchor.position.set(0, 0.08, 0.1);
  body.head.add(headAnchor);
  group.add(handAnchor);
  let mood = 'calm', lean = 0;
  const taps = { l: parts.armL.taps, r: parts.armR.taps };
  const pose = {};
  function update(dt, t) {
    const time = t + v * 1.7;
    rig.update(dt, time);
    if (rig.current() !== 'fall') lean += (MOOD[mood] - lean) * Math.min(1, dt * 4);
    Object.assign(pose, rig.pose);
    pose.headP += lean;
    body.apply(pose, taps, time, dt, rig.fear > 0.3 ? 'scared' : rig.current());
    parts.head.userData.selfPoint.copy(body.muzzleAt ?? body.chin);
    handAnchor.position.copy(body.gun.position);
    handAnchor.quaternion.copy(body.gun.quaternion);
  }
  update(0, 0);
  group.userData = { variant: v, setReachTarget: rig.setReachTarget, setAimTarget: rig.setAimTarget, setTableHeight: rig.setTableHeight, current: rig.current, body, selfGrip, setFall(way) { cfg.falls = way; } };
  return {
    group, update, headAnchor, handAnchor,
    play(name) { return rig.play(name); },
    setMood(m) { if (m in MOOD) mood = m; },
    setFear: rig.setFear,
  };
}

export function createPassenger(THREE, { variant = 0 } = {}) {
  if (human(HUMANS[variant])) return realPassenger(THREE, variant);
  const v = variant & 3; // only four were ever drawn
  const L = LOOKS[v];
  const group = new THREE.Group();
  group.name = 'passenger' + v;
  const mat = material(THREE);
  const stitch = new THREE.Color(L.coat).lerp(new THREE.Color(0xd8cdb4), 0.4);

  const folds = (amp, k) => (p, a, t) => { const f = 1 + Math.sin(a * k + Math.sin(t * 6)) * amp * (1 - t * 0.7) + Math.sin(t * 26 + a * 2) * amp * 0.3; p.x *= f; p.z *= f; };
  mesh(THREE, group, bake(THREE, [{
    g: loft(THREE, v === 0
      ? [[0.04, 0.24, 0.2, 0.04, 2.4], [0.3, 0.27, 0.23, 0.08, 2.7], [0.5, 0.29, 0.25, 0.08, 2.8], [0.6, 0.265, 0.2, 0.02, 2.5], [0.68, 0.22, 0.165, 0, 2.3]]
      : v === 2 ? [[0.03, 0.34, 0.26, 0.04, 2.3], [0.3, 0.28, 0.24, 0.07, 2.5], [0.48, 0.25, 0.24, 0.07, 2.6], [0.58, 0.21, 0.17, 0.02, 2.4], [0.65, 0.18, 0.135, 0, 2.2]]
        : [[0.03, 0.3, 0.22, 0.03, 2.4], [0.3, 0.24, 0.21, 0.06, 2.5], [0.5, 0.22, 0.23, 0.07, 2.6], [0.6, 0.2, 0.17, 0.02, 2.4], [0.69, 0.165, 0.125, 0, 2.2]], { seg: 36, sub: 3, mod: folds(0.055, 11), capTop: true }),
    c: L.dark, s: CLOTH, t: v === 0 ? 'felt' : 'wool', frost: (p) => clamp01((0.2 - p.y) * 3),
  }]), mat);

  const torso = new THREE.Group(), chest = new THREE.Group(), head = new THREE.Group();
  group.add(torso);
  torso.add(chest, head);

  // cloth creases: waist, armpits, hem
  const crease = (x, y) => Math.sin(y * 135 + Math.sin(x * 23) * 2.4) * bell(y - 0.12, 0.07) * 0.028
    + Math.sin((y + Math.abs(x) * 0.9) * 105) * bell(Math.abs(x) - L.shoulder[0] * 0.66, 0.075) * bell(y - 0.29, 0.1) * 0.03
    + Math.sin(x * 61 + y * 13) * bell(y - 0.03, 0.08) * 0.022
    + (v === 0 ? -(Math.abs(Math.cos(y * 39)) ** 14) * 0.045 * clamp01((0.44 - y) / 0.04) : 0);
  const front = (x, y) => {
    const r = L.rings;
    let i = 0;
    while (i < r.length - 2 && y > r[i + 1][0]) i++;
    const a = r[i], b = r[i + 1], k = clamp01((y - a[0]) / (b[0] - a[0]));
    const l = (j) => a[j] + (b[j] - a[j]) * k;
    return l(3) + l(2) * Math.max(0, 1 - Math.abs(x / l(1)) ** l(4)) ** (1 / l(4)) * (1 + crease(x, y));
  };
  const on = (x, y, off = 0) => [x, y, front(x, y) + off];
  // a piece of cloth lying on the chest between two edges
  const patch = (y0, y1, left, right, off, rows = 14, cols = 5) => {
    const pos = [], idx = [];
    for (let j = 0; j <= rows; j++) {
      const t = j / rows, y = y0 + (y1 - y0) * t;
      for (let i = 0; i <= cols; i++) {
        const x = left(t) + (right(t) - left(t)) * (i / cols);
        pos.push(x, y, front(x, y) + off + Math.sin((i / cols) * Math.PI) * 0.003);
      }
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const a = j * (cols + 1) + i; idx.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  const seamRow = (pts, color = stitch) => ({ g: stitches(THREE, pts, { step: 0.0125, len: 0.0072, width: 0.0019 }), c: color, s: [0.85, 0, 0], t: 'flat' });
  const button = (x, y, color, r = 0.017, off = 0.006, horn = false) => [
    { g: lathe(THREE, [[0, 0.007], [r * 0.45, 0.0052], [r * 0.62, 0.0062], [r * 0.95, 0.0052], [r, 0.0018], [r * 0.85, 0]], 10), c: color, s: horn ? LEATHER : BRASS, t: horn ? 'walnut' : 'brass', ts: 20, p: on(x, y, off), r: [Math.PI / 2, 0, 0] },
  ];

  const c = [{ g: loft(THREE, L.rings, { seg: 40, sub: v === 0 ? 8 : 6, capTop: true, mod: (p) => { const f = 1 + crease(p.x, p.y); p.x *= f; p.z = p.z * f; } }), c: L.coat, s: CLOTH, t: v === 3 ? 'felt' : 'wool', ts: v === 3 ? 7 : 8, frost: snow, cf: (p, col) => col.multiplyScalar(1 + Math.min(0.1, crease(p.x, p.y) * 8) - 0.22 * clamp01((0.1 - p.y) / 0.14)) }];
  const sx = L.shoulder[0];
  for (const s of [-1, 1]) {
    // armhole and shoulder seams
    const arm = [[s * sx * 0.62, 0.47], [s * sx * 0.78, 0.4], [s * sx * 0.8, 0.31], [s * sx * 0.72, 0.24]].map(([x, y]) => on(x, y, 0.002));
    c.push({ g: sweep(THREE, arm, 0.0034, { seg: 18, rad: 5 }), c: L.coat, s: CLOTH }, seamRow(arm.map(([x, y]) => on(x - s * 0.012, y, 0.0045))));
  }
  const seamX = v === 0 ? 0.01 : 0.032;
  c.push({ g: patch(0.01, v === 1 || v === 3 ? 0.46 : 0.43, () => seamX - 0.022, () => seamX + 0.022, 0.006, 18, 3), c: L.coat, s: CLOTH, t: 'wool', cf: (p, col) => col.multiplyScalar(0.88) });
  c.push(seamRow([0.02, 0.1, 0.2, 0.3, 0.4].map((y) => on(seamX + 0.015, y, 0.0105))), seamRow([0.02, 0.1, 0.2, 0.3, 0.4].map((y) => on(seamX - 0.015, y, 0.0105))));

  if (v === 0) {
    // fleece collar, long knitted scarf, horn buttons, flapped pockets
    const ring = Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return [Math.sin(a) * 0.148, 0.495 - Math.cos(a) * 0.026, Math.cos(a) * 0.132 - 0.004]; });
    c.push({ g: sweep(THREE, ring, 0.044, { seg: 56, rad: 12, closed: true, mod: (t, a) => 1 + Math.sin(t * 210 + Math.sin(a * 3) * 2) * 0.09 + Math.sin(a * 7 + t * 85) * 0.09 }), c: 0xc4b08a, s: [1, 0, 0.8], t: 'felt', ts: 12, frost: snow });
    for (const [y, r, off] of [[0.535, 0.1, 0], [0.578, 0.088, 1.7]]) {
      const wrap = Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * Math.PI * 2; return [Math.sin(a) * r, y + Math.sin(a * 2 + off) * 0.014, 0.012 + Math.cos(a) * r * 0.93]; });
      c.push({ g: sweep(THREE, wrap, 0.033, { seg: 40, rad: 10, closed: true, mod: (t, a) => 1 + Math.sin(t * 37 + a) * 0.08 }), c: 0x97301f, s: [0.98, 0, 0.3], t: 'knit', ts: 10 });
    }
    const tail = [[-0.058, 0.53, 0.11], on(-0.105, 0.42, 0.038), on(-0.116, 0.28, 0.024), on(-0.122, 0.16, 0.022)];
    c.push({ g: sweep(THREE, tail, [0.038, 0.052, 0.056, 0.052], { seg: 28, rad: 12, flat: 0.24, mod: (t) => 1 + Math.sin(t * 17) * 0.06 }), c: 0x97301f, s: [0.98, 0, 0.3], t: 'knit', ts: 10 });
    for (const y of [0.195, 0.215]) c.push({ g: patch(y, y + 0.011, () => -0.175, () => -0.068, 0.038, 1, 6), c: 0xd8c49a, s: CLOTH, t: 'knit' });
    for (let i = -4; i <= 4; i++) c.push({ g: sweep(THREE, [on(-0.122 + i * 0.011, 0.162, 0.024), on(-0.123 + i * 0.012, 0.115, 0.022)], [0.0034, 0.0022], { seg: 3, rad: 5 }), c: 0x97301f, s: CLOTH, t: 'felt' });
    for (const y of [0.11, 0.22, 0.33]) c.push(...button(0.046, y, 0xb99a66, 0.019, 0.012, true));
    for (const s of [-1, 1]) {
      const x = s * 0.15, pts = [-0.055, 0, 0.055].map((d) => on(x + d, 0.17, 0.008));
      c.push({ g: sweep(THREE, pts, [0.012, 0.018, 0.012], { seg: 10, rad: 8, flat: 0.42 }), c: 0x4a3120, s: LEATHER, t: 'leather' });
      c.push(seamRow([-0.05, -0.017, 0.017, 0.05].map((d) => on(x + d, 0.1, 0.006))), ...button(x, 0.166, 0xb99a66, 0.009, 0.018, true));
    }
  } else if (v === 1) {
    // shawl collar, shirt points, knotted tie, waistcoat, pocket square, belt
    c.push({ g: patch(0.3, 0.55, (t) => -0.006 - t * 0.058, (t) => 0.006 + t * 0.058, 0.004, 14, 6), c: 0xcfc8b6, s: CLOTH, t: 'paper' });
    c.push({ g: patch(0.27, 0.4, (t) => -0.01 - t * 0.058, (t) => 0.01 + t * 0.058, 0.008, 8, 6), c: 0x5a2420, s: CLOTH, t: 'wool', ts: 12 });
    for (const y of [0.31, 0.345]) c.push(...button(0.001, y, 0xc79a48, 0.0065, 0.012));
    for (const s of [-1, 1]) {
      c.push({ g: sweep(THREE, [[s * 0.062, 0.575, 0.03], on(s * 0.082, 0.49, 0.01), on(s * 0.062, 0.39, 0.013), on(s * 0.02, 0.29, 0.012)], [0.016, 0.033, 0.027, 0.011], { seg: 24, rad: 9, flat: 0.36 }), c: L.dark, s: [0.75, 0, 0.3], t: 'wool', ts: 11, frost: snow });
      c.push(seamRow([on(s * 0.1, 0.49, 0.016), on(s * 0.083, 0.39, 0.019), on(s * 0.04, 0.3, 0.017)]));
      c.push({ g: sweep(THREE, [[s * 0.008, 0.562, 0.052], [s * 0.038, 0.545, 0.062], [s * 0.05, 0.51, front(0.05, 0.51) + 0.016]], [0.009, 0.015, 0.002], { seg: 10, rad: 6, flat: 0.3 }), c: 0xe0d9c6, s: CLOTH, t: 'paper' });
    }
    c.push({ g: new THREE.IcosahedronGeometry(0.0145, 1), c: 0x9a4230, s: CLOTH, t: 'knit', ts: 20, p: [0, 0.532, front(0, 0.532) + 0.016], sc: [1.1, 0.85, 0.7] });
    c.push({ g: sweep(THREE, [on(0, 0.52, 0.016), on(0, 0.46, 0.02), on(0, 0.375, 0.018)], [0.009, 0.018, 0.007], { seg: 12, rad: 7, flat: 0.3 }), c: 0x9a4230, s: CLOTH, t: 'wool', ts: 16 });
    for (const y of [0.235, 0.145]) c.push(...button(0.052, y, PAL.brass, 0.018, 0.012));
    c.push({ g: patch(0.355, 0.385, (t) => 0.1 + t * 0.012, () => 0.158, 0.007, 3, 5), c: 0xcf9a46, s: CLOTH, t: 'knit', ts: 20 });
    c.push({ g: loft(THREE, [[0.078, 0.161, 0.134, 0.002, 2.3], [0.122, 0.158, 0.133, 0.003, 2.3]], { seg: 36, sub: 1 }), c: 0x241a14, s: LEATHER, t: 'leather' });
    c.push({ g: new THREE.TorusGeometry(0.02, 0.0045, 5, 4), c: PAL.brass, s: BRASS, t: 'brass', p: [0, 0.1, 0.147], r: [0, 0, Math.PI / 4], sc: [1.2, 1, 1] });
  } else if (v === 2) {
    // a shoulder cape with a scalloped hem, lace collar and a brooch
    const scallop = (p, a, t) => { const f = 1 + Math.sin(a * 9) * 0.045 * (1 - t) + Math.sin(a * 23 + t * 9) * 0.008; p.x *= f; p.z *= f; p.y -= Math.abs(Math.sin(a * 9)) * 0.018 * clamp01(1 - t * 4); };
    const cape = [[0.245, 0.292, 0.2, 0.008, 2.3], [0.33, 0.29, 0.19, 0, 2.3], [0.41, 0.262, 0.158, -0.012, 2.2], [0.47, 0.19, 0.128, -0.014, 2.1], [0.515, 0.095, 0.085, -0.006, 2], [0.545, 0.056, 0.056, 0, 2]];
    c.push({ g: loft(THREE, cape, { seg: 56, sub: 4, mod: scallop }), c: 0x74457a, s: CLOTH, t: 'knit', ts: 7, frost: snow, cf: (p, col) => col.multiplyScalar(1 + Math.sin(Math.atan2(p.x, p.z) * 9) * 0.1) });
    const hem = Array.from({ length: 36 }, (_, i) => { const a = (i / 36) * Math.PI * 2; const p = { x: 0.292 * Math.sin(a), y: 0.245, z: 0.008 + 0.2 * Math.cos(a) }; scallop(p, a, 0); return [p.x, p.y + 0.004, p.z]; });
    c.push({ g: sweep(THREE, hem, 0.0065, { seg: 90, rad: 5, closed: true }), c: 0x9a6aa0, s: CLOTH, t: 'felt' });
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2, y = 0.508 - Math.max(0, Math.cos(a)) * 0.016;
      c.push({ g: new THREE.TorusGeometry(0.0135, 0.0048, 3, 8), c: 0xd9d0bb, s: CLOTH, t: 'paper', p: [Math.sin(a) * 0.098, y, -0.006 + Math.cos(a) * 0.094], r: [-1.1, a, 0], q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.05, a, 0, 'YXZ')) });
    }
    c.push({ g: lathe(THREE, [[0, 0.009], [0.012, 0.007], [0.016, 0.004], [0.022, 0.005], [0.024, 0]], 20), c: PAL.brass, s: BRASS, t: 'brass', p: [0, 0.478, 0.124], r: [0.95, 0, 0] });
    c.push({ g: new THREE.SphereGeometry(0.0105, 14, 10), c: 0x6a1220, s: [0.08, 0.2, 0], t: 'flat', p: [0, 0.484, 0.133], sc: [0.8, 1, 0.6] });
    for (const y of [0.09, 0.17]) c.push(...button(0.055, y, 0x2a1c22, 0.015, 0.01, true));
  } else {
    // turned-up collar, hood hanging behind, horn toggles on cord loops, satchel strap
    const collar = loft(THREE, [[0.5, 0.118, 0.1, -0.006, 2.2], [0.555, 0.105, 0.095, -0.008, 2], [0.615, 0.12, 0.108, -0.016, 2]], { seg: 36, sub: 4, a0: 0.55, a1: Math.PI * 2 - 0.55, mod: (p, a, t) => { p.y -= t * 0.038 * clamp01((1.5 - Math.abs(Math.atan2(Math.sin(a), Math.cos(a))))); } });
    c.push({ g: collar, c: L.coat, s: CLOTH, t: 'felt', ts: 8, frost: snow });
    c.push({ g: sweep(THREE, [[-0.17, 0.47, -0.04], [-0.11, 0.49, -0.12], [0, 0.47, -0.155], [0.11, 0.49, -0.12], [0.17, 0.47, -0.04]], [0.02, 0.055, 0.075, 0.055, 0.02], { seg: 24, rad: 12, mod: (t, a) => 1 + Math.sin(a * 3 + t * 14) * 0.08 }), c: L.coat, s: CLOTH, t: 'felt', ts: 8 });
    for (const s of [-1, 1]) c.push({ g: patch(0.37, 0.485, (t) => s * (0.05 + t * 0.012), (t) => s * (0.19 - t * 0.035), 0.0065, 8, 6), c: 0xa3782a, s: CLOTH, t: 'felt', ts: 8 }, seamRow([-1, 0, 1, 2, 3].map((i) => on(s * (0.06 + i * 0.03), 0.377, 0.0105))));
    for (const y of [0.11, 0.215, 0.32, 0.42]) {
      for (const s of [-1, 1]) c.push({ g: sweep(THREE, [on(seamX + s * 0.062, y + 0.004, 0.008), on(seamX + s * 0.03, y + 0.016, 0.019), on(seamX, y, 0.02)], 0.0035, { seg: 10, rad: 5 }), c: 0x2e2016, s: LEATHER });
      c.push({ g: new THREE.CapsuleGeometry(0.0085, 0.034, 2, 7), c: 0x6a4a2a, s: LEATHER, t: 'walnut', ts: 20, p: on(seamX, y, 0.026), r: [0, 0, 1.45] });
    }
    const strap = [on(-0.17, 0.455, 0.012), on(-0.085, 0.38, 0.022), on(0.02, 0.27, 0.035), on(0.12, 0.16, 0.022), on(0.185, 0.05, 0.012)];
    c.push({ g: sweep(THREE, strap, 0.024, { seg: 30, rad: 8, flat: 0.2 }), c: 0x3d2414, s: LEATHER, t: 'leather' });
    c.push(seamRow(strap.map(([x, y, z]) => [x + 0.012, y + 0.008, z + 0.006])), seamRow(strap.map(([x, y, z]) => [x - 0.012, y - 0.008, z + 0.006])));
    c.push({ g: new THREE.TorusGeometry(0.024, 0.0048, 5, 4), c: PAL.brass, s: BRASS, t: 'brass', p: on(-0.04, 0.33, 0.038), r: [0, 0, 0] });
  }
  mesh(THREE, chest, bake(THREE, c), mat);

  const shape = headShape(L);
  mesh(THREE, head, bake(THREE, [...faceParts(THREE, L, shape, v), ...hatParts(THREE, L, shape, v)]), mat);

  const armCfg = {
    mat, s: L.glovescale, L2: 0.32, upperRadii: L.upper, foreRadii: L.fore, sleeve: L.coat, layer: v === 3 ? 'felt' : v === 2 ? 'knit' : 'wool',
    cuff: v === 1 ? 0x0f2023 : v === 0 ? 0xc4b08a : v === 2 ? 0xd9d0bb : 0x4a3620, cuffColor: v === 1 ? L.dark : v === 0 ? 0x4a3220 : v === 2 ? 0x74457a : 0xa3782a,
    glove: L.glove, seam: L.seam, buttons: v === 1 || v === 3, lowPoly: true, inner: 0.085,
  };
  const armL = createArm(THREE, { ...armCfg, side: 1 });
  const armR = createArm(THREE, { ...armCfg, side: -1 });
  for (const a of [armL, armR]) torso.add(a.sleeve.mesh, a.fore, a.wrist);

  const headAnchor = new THREE.Object3D();
  headAnchor.position.set(0, 0.15, 0.09);
  head.add(headAnchor);
  const handAnchor = new THREE.Object3D();
  handAnchor.position.set(0, -0.034 * armCfg.s, 0.078 * armCfg.s);
  armR.wrist.add(handAnchor);

  const rig = createRig(THREE, {
    waistY: L.waistY, shoulder: L.shoulder, L1: 0.33, L2: 0.32, hand: armCfg.s, neck: L.neck, posture: L.posture,
    rest: [L.posture.rest, 0.79, 0.42], reachAt: [-0.08, 0.82, 0.55], aimAt: [0, 1.1, 1.6], aimGrip: [-0.1, 0.99, 0.3],
    // the barrel comes up from below to just under the chin
    selfGrip: [-0.14, 0.8, 0.54], selfPoint: [0, 0.03, 0.11], selfHeadP: -0.12, fright: v,
  }, { group, torso, chest, head, armL, armR });

  // setMood leans the body language a little: no lamp to do the talking
  let mood = 'calm', lean = 0;
  function update(dt, t) {
    rig.update(dt, t + v * 1.7);
    lean += (MOOD[mood] - lean) * Math.min(1, dt * 4);
    head.rotateX(lean);
  }
  update(0, 0);

  group.userData = { variant: v, setReachTarget: rig.setReachTarget, setAimTarget: rig.setAimTarget, setTableHeight: rig.setTableHeight, current: rig.current };
  return {
    group, update, headAnchor, handAnchor,
    play(name) { return rig.play(name); },
    setMood(m) { if (m in MOOD) mood = m; },
    setFear: rig.setFear,
  };
}
