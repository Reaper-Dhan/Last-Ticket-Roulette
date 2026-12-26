// Last Ticket Roulette props: the Guard's Gun, shells, items, ticket lines. All procedural.
// Also exports the small modelling kit shared with conductor.js and passenger.js.

export const PAL = {
  soot: 0x0c0d10, iron: 0x23272e, oxblood: 0x4a1c1c, walnut: 0x3a2418, brass: 0xb98a3e, frost: 0xb8cbd6,
  red: 0xd8382b, amber: 0xe6a23a, green: 0x4fae6e, paper: 0xe4d8bd,
};

/* ------------------------------------------------------------------ surface library */

// One shared texture array of tiling surfaces, sampled triplanar so no part needs UVs.
// Per texel: R,G = normal slope, B = roughness offset, A = albedo / AO multiplier (0.5 = 1.0).
export const LAYERS = ['flat', 'wool', 'knit', 'felt', 'leather', 'brass', 'iron', 'walnut', 'enamel', 'paper', 'skin', 'chipped', 'frost'];
// default tiles per metre, and how strongly each surface bends the normal
const TILE = [1, 7, 6, 9, 8, 7, 8, 5, 6, 9, 11, 7, 9];
const BUMP = [0, 0.85, 1.1, 0.55, 0.75, 0.14, 0.26, 0.3, 0.14, 0.3, 0.28, 0.45, 0.35];
// 256 keeps generation quick and is already finer than a screen pixel at table distance
const SIZE = 256, K = SIZE / 512, SHIFT = Math.log2(SIZE);
let detailData = null;

function buildSurfaces() {
  if (detailData) return detailData;
  const N = SIZE, M = N - 1, area = N * N;
  let seed = 9173;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // tiling value noise, `cells` across the tile
  const noise = (cells) => {
    const lat = new Float32Array(cells * cells).map(rnd);
    const out = new Float32Array(area);
    const i0 = new Int32Array(N), i1 = new Int32Array(N), w = new Float32Array(N);
    for (let x = 0; x < N; x++) {
      const u = (x * cells) / N, a = Math.floor(u), k = u - a;
      i0[x] = a % cells; i1[x] = (a + 1) % cells; w[x] = k * k * (3 - 2 * k);
    }
    for (let y = 0; y < N; y++) {
      const r0 = i0[y] * cells, r1 = i1[y] * cells, ky = w[y];
      for (let x = 0; x < N; x++) {
        const a = lat[r0 + i0[x]], b = lat[r0 + i1[x]], c = lat[r1 + i0[x]], d = lat[r1 + i1[x]];
        const top = a + (b - a) * w[x];
        out[y * N + x] = top + (c + (d - c) * w[x] - top) * ky;
      }
    }
    return out;
  };
  const n8 = noise(8), n32 = noise(32), n128 = noise(128), white = new Float32Array(area).map(rnd);
  const data = new Uint8ClampedArray(area * 4 * LAYERS.length);
  const H = new Float32Array(area), R = new Float32Array(area), A = new Float32Array(area);
  const at = (x, y) => ((y & M) << SHIFT) | (x & M);
  // soft wrapping line stamped into a field
  const line = (field, x, y, dx, dy, len, amt) => {
    for (let i = 0; i < len; i++) {
      const k = Math.sin((Math.PI * (i + 0.5)) / len);
      const px = Math.round(x + dx * i), py = Math.round(y + dy * i);
      field[at(px, py)] += amt * k;
      field[at(px, py + 1)] += amt * k * 0.5;
    }
  };
  const scratches = (count, len, h, r, a) => {
    for (let i = 0; i < count; i++) {
      const x = rnd() * N, y = rnd() * N, t = rnd() * Math.PI, l = len * K * (0.3 + rnd());
      line(H, x, y, Math.cos(t), Math.sin(t), l, h);
      line(R, x, y, Math.cos(t), Math.sin(t), l, r);
      line(A, x, y, Math.cos(t), Math.sin(t), l, a);
    }
  };
  const prints = (count) => { // greasy whorls, seen only in the roughness
    for (let k = 0; k < count; k++) {
      const cx = rnd() * N, cy = rnd() * N, rx = (26 + rnd() * 14) * K, ry = rx * 1.35;
      for (let y = -ry; y <= ry; y++) {
        for (let x = -rx; x <= rx; x++) {
          const d = Math.hypot(x / rx, y / ry);
          if (d > 1) continue;
          const i = at(Math.round(cx + x), Math.round(cy + y));
          R[i] += (Math.sin(d * 46 + n32[i] * 5) > 0.2 ? 0.2 : 0.02) * (1 - d * d);
        }
      }
    }
  };
  const each = (fn) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) fn(x, y, y * N + x); };
  const TAU = Math.PI * 2;
  const recipes = {
    flat: () => {},
    wool: () => each((x, y, i) => { // twill ribs with stray fibres
      const rib = Math.sin((TAU * (x + y * 2)) / 8 + n32[i] * 2.2);
      const slub = n128[at(x >> 1, y)];
      H[i] = rib * 0.5 + slub * 0.8 + white[i] * 0.45;
      A[i] = 1 + rib * 0.09 + (slub - 0.5) * 0.3 + (n8[i] - 0.5) * 0.22 + (white[i] - 0.5) * 0.22;
      R[i] = (n32[i] - 0.5) * 0.12;
    }),
    knit: () => each((x, y, i) => { // columns of V stitches
      const col = (x * 20) / N, row = (y * 24) / N + Math.abs((col % 1) - 0.5) * 0.9;
      const u = (col % 1) - 0.5, v = row % 1;
      const leg = Math.max(0, 1 - ((Math.abs(u) - 0.23) / 0.21) ** 2);
      const loop = Math.sin(v * Math.PI) ** 0.5;
      H[i] = leg * (0.45 + loop * 0.55) * 3.4 + white[i] * 0.35 + n128[i] * 0.4;
      A[i] = 0.62 + leg * loop * 0.5 + (n128[i] - 0.5) * 0.3 + (n8[i] - 0.5) * 0.15;
    }),
    felt: () => {
      each((x, y, i) => { H[i] = n128[i] * 0.9 + white[i] * 0.6 + n32[i] * 0.8; A[i] = 1 + (n32[i] - 0.5) * 0.28 + (white[i] - 0.5) * 0.3 + (n8[i] - 0.5) * 0.18; });
      for (let i = 0; i < 900; i++) { const t = rnd() * TAU; line(A, rnd() * N, rnd() * N, Math.cos(t), Math.sin(t), 3 + rnd() * 4, (rnd() - 0.35) * 0.3); }
    },
    leather: () => each((x, y, i) => { // pebbled grain with creases and rubbed patches
      const j = at(x + Math.round(n32[i] * 11), y + Math.round(n32[at(y, x)] * 11));
      const crease = Math.max(0, 1 - Math.abs(n32[j] - 0.5) * 16);
      const pebble = 1 - Math.abs(n128[j] - 0.5) * 2;
      H[i] = pebble * 1.1 - crease * 1.3 + white[i] * 0.15;
      const rub = Math.max(0, n8[i] - 0.62) * 2.4;
      A[i] = 1 - crease * 0.22 + rub * 0.5 + (pebble - 0.6) * 0.14 + (white[i] - 0.5) * 0.08;
      R[i] = -rub * 0.45 + crease * 0.2;
    }),
    brass: () => { // brushed, tarnished, scratched, thumbed
      each((x, y, i) => {
        const streak = n128[at(x >> 5, y)] + white[at(x >> 3, y)] * 0.6;
        const tarnish = Math.max(0, n8[i] * 0.65 + n32[i] * 0.35 - 0.55) * 2.6;
        H[i] = streak * 0.28;
        A[i] = 1 + (streak - 0.8) * 0.2 - tarnish * 0.42 + (white[i] - 0.5) * 0.08;
        R[i] = (streak - 0.8) * 0.14 + tarnish * 0.34;
      });
      scratches(260, 46, -0.5, -0.14, 0.2);
      prints(7);
    },
    iron: () => { // cast, pitted, sooted
      each((x, y, i) => {
        const pit = Math.max(0, 0.34 - n128[i]) * 4;
        const soot = Math.max(0, n8[i] * 0.7 + n32[i] * 0.3 - 0.5) * 2.2;
        H[i] = n128[i] * 0.9 + n32[i] * 1.1 - pit * 1.4 + white[i] * 0.3;
        A[i] = 1 - soot * 0.34 - pit * 0.18 + (white[i] - 0.5) * 0.2 + (n32[i] - 0.5) * 0.2;
        R[i] = soot * 0.3 + pit * 0.2 - (1 - soot) * 0.06;
      });
      scratches(120, 30, -0.4, -0.22, 0.32);
    },
    walnut: () => each((x, y, i) => { // oiled, figured grain running along u
      const warp = n8[at(x >> 1, y)] * 3.1 + n32[at(x >> 2, y)] * 0.55;
      const t = ((y * 9) / N + warp) % 1;
      const late = Math.max(0, 1 - Math.abs(t - 0.5) * 4.5);
      const pore = white[at(x >> 3, y)] > 0.84 ? 1 : 0;
      H[i] = -late * 0.35 - pore * 0.55 + n128[at(x >> 3, y)] * 0.2;
      A[i] = 1.12 - late * 0.52 - pore * 0.26 + (n8[i] - 0.5) * 0.5 + (n128[at(x >> 4, y)] - 0.5) * 0.3;
      R[i] = -0.1 + pore * 0.24 + Math.max(0, n8[at(y, x)] - 0.55) * 0.5;
    }),
    enamel: () => {
      each((x, y, i) => { H[i] = n32[i] * 0.5; A[i] = 1 + (n8[i] - 0.5) * 0.12; R[i] = Math.max(0, n8[at(y, x)] - 0.55) * 0.5; });
      scratches(90, 34, -0.5, 0.25, 0.22);
      prints(4);
    },
    paper: () => {
      each((x, y, i) => {
        H[i] = n128[at(x, y >> 1)] * 0.7 + white[i] * 0.5 + n32[i] * 0.9;
        A[i] = 1 + (white[i] - 0.5) * 0.14 - Math.max(0, n8[i] - 0.6) * 0.5 - Math.max(0, n32[i] - 0.72) * 0.35;
      });
      scratches(26, 130, 1.1, 0, -0.07);
    },
    skin: () => each((x, y, i) => {
      H[i] = n128[i] * 0.7 + white[i] * 0.25 + Math.max(0, 0.5 - Math.abs(n32[i] - 0.5) * 9) * -0.6;
      A[i] = 1 + (n32[i] - 0.5) * 0.16 + (n8[i] - 0.5) * 0.14 + (white[i] - 0.5) * 0.1;
      R[i] = (n32[i] - 0.5) * 0.24;
    }),
    chipped: () => { // old paint flaking to bare metal (A above 0.8 marks the chips)
      each((x, y, i) => {
        const v = n8[i] * 0.45 + n32[i] * 0.4 + n128[i] * 0.15;
        const chip = v < 0.33 || (n32[at(y, x)] > 0.8 && n128[i] > 0.55);
        H[i] = (chip ? -1.1 : 0) + n128[at(x >> 2, y)] * 0.3 + white[i] * 0.2;
        A[i] = chip ? 1.9 : 1 + (n32[i] - 0.5) * 0.24 - Math.max(0, n8[at(y, x)] - 0.55) * 0.6;
        R[i] = chip ? -0.1 : (n128[at(x >> 2, y)] - 0.5) * 0.2;
      });
      scratches(80, 40, -0.35, -0.2, 0.25);
    },
    frost: () => { // fern crystals
      each((x, y, i) => { A[i] = 0.55 + (white[i] - 0.5) * 0.5 + (n128[i] - 0.5) * 0.35; });
      for (let k = 0; k < 190; k++) {
        const x = rnd() * N, y = rnd() * N, t = rnd() * TAU, len = (16 + rnd() * 34) * K, dx = Math.cos(t), dy = Math.sin(t);
        line(A, x, y, dx, dy, len, 0.55);
        for (let j = 2; j < len; j += 3) {
          for (const side of [-1, 1]) line(A, x + dx * j, y + dy * j, Math.cos(t + side), Math.sin(t + side), (len - j) * 0.45, 0.4);
        }
      }
      for (let i = 0; i < area; i++) H[i] = A[i] * 1.2;
    },
  };
  const byte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v) | 0;
  LAYERS.forEach((name, layer) => {
    H.fill(0); R.fill(0); A.fill(1);
    recipes[name]();
    for (let y = 0, i = 0, o = layer * area * 4; y < N; y++) {
      const row = y << SHIFT, up = ((y + 1) & M) << SHIFT, down = ((y - 1) & M) << SHIFT;
      for (let x = 0; x < N; x++, i++, o += 4) { // the clamped array does the rounding
        data[o] = 128 - (H[row | ((x + 1) & M)] - H[row | ((x - 1) & M)]) * 48;
        data[o + 1] = 128 - (H[up | x] - H[down | x]) * 48;
        data[o + 2] = 128 + R[i] * 255;
        data[o + 3] = A[i] * 127.5;
      }
    }
  });
  return (detailData = data);
}

const detailTextures = new WeakMap();
function detailTexture(THREE) {
  let t = detailTextures.get(THREE);
  if (t) return t;
  t = new THREE.DataArrayTexture(new Uint8Array(buildSurfaces().buffer), SIZE, SIZE, LAYERS.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  detailTextures.set(THREE, t);
  return t;
}

// which surface a part gets when it does not name one
function guessLayer([rough, metal, grain], color) {
  if (metal >= 0.68) return color.r > color.b * 1.6 ? 'brass' : 'iron';
  if (metal >= 0.4) return 'iron';
  if (grain >= 0.5 && rough < 0.5) return 'walnut';
  if (rough <= 0.3) return 'enamel';
  if (rough >= 0.92 || (grain >= 0.42 && rough > 0.8)) return 'wool';
  if (rough >= 0.85) return 'paper';
  if (rough >= 0.74 && grain <= 0.2) return 'skin';
  return 'leather';
}

/* ------------------------------------------------------------------ material */

// One material for every solid surface. Per vertex: colour + aSurf(roughness, metalness, grain, frost),
// so a whole bone or prop merges into a single draw call. lampPos/lampColor fake a local glow
// without spending a scene light (view space; the owner updates it).
export function solidMaterial(THREE, { rim = 0.07 } = {}) {
  const uniforms = {
    lampPos: { value: new THREE.Vector3() }, lampColor: { value: new THREE.Color(0, 0, 0) },
    rimAmt: { value: rim }, detail: { value: detailTexture(THREE) },
    bump: { value: BUMP.slice() },
  };
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.userData.uniforms = uniforms;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aSurf; attribute vec2 aTex; attribute vec3 aRef, aRefN;
        varying vec4 vSurf; varying vec2 vTex; varying vec3 vObj, vObjN, vAx, vAy, vAz;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSurf=aSurf; vTex=aTex; vObj=aRef; vObjN=aRefN;
        vAx=normalMatrix[0]; vAy=normalMatrix[1]; vAz=normalMatrix[2];`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        precision highp sampler2DArray;
        varying vec4 vSurf; varying vec2 vTex; varying vec3 vObj, vObjN, vAx, vAy, vAz;
        uniform vec3 lampPos, lampColor; uniform float rimAmt; uniform sampler2DArray detail; uniform float bump[${LAYERS.length}];
        float h31(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float layer = floor(vTex.x + .5);
        vec3 tp = vObj * vTex.y;
        vec3 tw = pow(abs(normalize(vObjN + 1e-5)), vec3(6.)); tw /= tw.x + tw.y + tw.z;
        tw = max(tw - .12, 0.); tw /= tw.x + tw.y + tw.z;
        vec3 tdx = dFdx(tp), tdy = dFdy(tp);
        const vec4 MID = vec4(.502, .502, .502, .502);
        vec4 tx = tw.x > 0. ? textureGrad(detail, vec3(tp.zy, layer), tdx.zy, tdy.zy) : MID;
        vec4 ty = tw.y > 0. ? textureGrad(detail, vec3(tp.xz, layer), tdx.xz, tdy.xz) : MID;
        vec4 tz = tw.z > 0. ? textureGrad(detail, vec3(tp.xy, layer), tdx.xy, tdy.xy) : MID;
        vec4 det = tx*tw.x + ty*tw.y + tz*tw.z;
        vec2 sx = tx.rg - .502, sy = ty.rg - .502, sz = tz.rg - .502;
        vec3 slope = vec3(0., sx.y, sx.x)*tw.x + vec3(sy.x, 0., sy.y)*tw.y + vec3(sz, 0.)*tw.z;
        float chip = layer == 11. ? smoothstep(.76,.86,det.a) : 0.;
        float gr = vn(vObj*70.);
        diffuseColor.rgb *= mix(det.a*2., 1., chip) * (1. + (gr-.5)*vSurf.z*.45);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.14,.085,.045)*(.6+gr), chip);
        float fr = 0.;
        if (vSurf.w > .01) {
          vec3 fp = vObj*8.;
          vec2 fuv = tw.z > .5 ? fp.xy : tw.x > tw.y ? fp.zy : fp.xz;
          float ice = textureLod(detail, vec3(fuv, 12.), 1.).a;
          fr = smoothstep(.3, .92, vSurf.w + (ice-.4)*.95 + (vn(vObj*45.)-.5)*.45);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.34,.46,.57), fr*.66);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.x + (det.b-.502)*.9 - fr*.3, .06, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(vSurf.y, .75, chip) * (1. - fr);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal + (vAx*slope.x + vAy*slope.y + vAz*slope.z) * bump[int(layer)] * 1.6);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec3 V = geometryViewDir;
          float fres = pow(1. - clamp(abs(dot(normal,V)),0.,1.), 3.);
          totalEmissiveRadiance += vec3(.35,.55,.75) * fres * rimAmt * (1. + fr*2.) * min(det.a*2.,1.3);
          // cheap reflection so brass and iron read with no environment map
          vec3 R = reflect(-V, normal);
          float tight = mix(36., 5., roughnessFactor);
          float glint = pow(max(dot(R, normalize(vec3(.25,.85,.35))),0.), tight)*(1.15-roughnessFactor) + pow(max(dot(R, normalize(vec3(-.8,.25,.5))),0.), tight)*.25 + max(R.y,0.)*.05 + .012;
          totalEmissiveRadiance += diffuseColor.rgb * metalnessFactor * glint * 1.5;
          vec3 L = lampPos + vViewPosition; float d = length(L); L /= max(d,1e-4);
          float att = 1. / (1. + d*d*34.);
          float nl = clamp(dot(normal,L)*.85 + .15, 0., 1.);
          totalEmissiveRadiance += lampColor * att * nl * (diffuseColor.rgb*2.4 + .012 + metalnessFactor*diffuseColor.rgb*3.);
        }`);
  };
  m.customProgramCacheKey = () => 'h6solid2';
  return m;
}

/* ------------------------------------------------------------------ geometry */

// parts: {g, c, s:[rough,metal,grain,frost], t:surface, ts:tiles/m, p, r, sc, q, frost(pos,n)->0..1, cf(pos,color,n)}
export function bake(THREE, parts) {
  let verts = 0, indices = 0;
  for (const { g } of parts) { verts += g.attributes.position.count; indices += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(verts * 3), nor = new Float32Array(verts * 3), col = new Float32Array(verts * 3);
  const surf = new Float32Array(verts * 4), tex = new Float32Array(verts * 2);
  const idx = verts > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let base = 0, at = 0;
  const m = new THREE.Matrix4(), nm = new THREE.Matrix3(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const v = new THREE.Vector3(), n = new THREE.Vector3(), color = new THREE.Color(), c2 = new THREE.Color();
  for (const part of parts) {
    const g = part.g;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (part.q) q.copy(part.q); else q.setFromEuler(e.set(...(part.r || [0, 0, 0])));
    const sc = part.sc ?? 1;
    m.compose(new THREE.Vector3(...(part.p || [0, 0, 0])), q, Array.isArray(sc) ? new THREE.Vector3(...sc) : new THREE.Vector3(sc, sc, sc));
    nm.getNormalMatrix(m);
    const flip = m.determinant() < 0;
    color.set(part.c);
    const s = part.s || [0.8, 0, 0.1, 0];
    const layer = Math.max(0, LAYERS.indexOf(part.t || guessLayer(s, color)));
    const tile = part.ts || TILE[layer];
    // raw arrays: this loop runs for every vertex in the game at load
    const P = g.attributes.position, N = g.attributes.normal, pa = P.array, na = N.array;
    const e4 = m.elements, e3 = nm.elements, rough = s[0], metal = s[1], grain = s[2] || 0, ice = s[3] || 0;
    const { cf, frost } = part;
    for (let i = 0, o = 0, k = base * 3; i < P.count; i++, o += 3, k += 3) {
      const x = pa[o], y = pa[o + 1], z = pa[o + 2], a = na[o], b = na[o + 1], c = na[o + 2];
      v.x = e4[0] * x + e4[4] * y + e4[8] * z + e4[12]; v.y = e4[1] * x + e4[5] * y + e4[9] * z + e4[13]; v.z = e4[2] * x + e4[6] * y + e4[10] * z + e4[14];
      let nx = e3[0] * a + e3[3] * b + e3[6] * c, ny = e3[1] * a + e3[4] * b + e3[7] * c, nz = e3[2] * a + e3[5] * b + e3[8] * c;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      n.x = nx /= len; n.y = ny /= len; n.z = nz /= len;
      let cr = color.r, cg = color.g, cb = color.b;
      if (cf) { c2.copy(color); cf(v, c2, n); cr = c2.r; cg = c2.g; cb = c2.b; }
      pos[k] = v.x; pos[k + 1] = v.y; pos[k + 2] = v.z;
      nor[k] = nx; nor[k + 1] = ny; nor[k + 2] = nz;
      col[k] = cr; col[k + 1] = cg; col[k + 2] = cb;
      const q4 = (base + i) * 4, q2 = (base + i) * 2;
      surf[q4] = rough; surf[q4 + 1] = metal; surf[q4 + 2] = grain; surf[q4 + 3] = frost ? frost(v, n) : ice;
      tex[q2] = layer; tex[q2 + 1] = tile;
    }
    const I = g.index;
    if (I) {
      const ia = I.array;
      for (let i = 0; i < I.count; i += 3) {
        idx[at++] = base + ia[i]; idx[at++] = base + ia[i + (flip ? 2 : 1)]; idx[at++] = base + ia[i + (flip ? 1 : 2)];
      }
    } else {
      for (let i = 0; i < P.count; i += 3) { idx[at++] = base + i; idx[at++] = base + i + (flip ? 2 : 1); idx[at++] = base + i + (flip ? 1 : 2); }
    }
    base += P.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  const set = (name, array, n) => out.setAttribute(name, new THREE.BufferAttribute(array, n));
  set('position', pos, 3); set('normal', nor, 3); set('color', col, 3); set('aSurf', surf, 4); set('aTex', tex, 2);
  // texture space: the shape at rest, so deforming meshes do not swim
  set('aRef', pos.slice(), 3); set('aRefN', nor.slice(), 3);
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

export function mesh(THREE, parent, geo, mat, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = m.receiveShadow = shadow;
  parent.add(m);
  return m;
}

const catmull = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
const spow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);

// Lofted shell. rings: [y, halfWidth, halfDepth, zOffset, squareness]. Angle 0 faces +Z.
export function loft(THREE, rings, { seg = 32, sub = 4, a0 = 0, a1 = Math.PI * 2, mod, cap = false, capTop = false } = {}) {
  const R = rings.map((r) => [r[0], r[1], r[2], r[3] || 0, r[4] || 2]);
  const rows = [];
  for (let i = 0; i < R.length - 1; i++) {
    for (let k = 0; k < sub; k++) {
      const t = k / sub;
      const p0 = R[Math.max(0, i - 1)], p1 = R[i], p2 = R[i + 1], p3 = R[Math.min(R.length - 1, i + 2)];
      rows.push(p1.map((_, j) => catmull(p0[j], p1[j], p2[j], p3[j], t)));
    }
  }
  rows.push(R[R.length - 1]);
  const closed = a1 - a0 > Math.PI * 1.999;
  const pos = [], idx = [];
  const cols = seg + 1;
  rows.forEach((r, j) => {
    const v = j / (rows.length - 1);
    for (let i = 0; i <= seg; i++) {
      const a = a0 + ((a1 - a0) * i) / seg;
      const k = 2 / r[4];
      const p = { x: r[1] * spow(Math.sin(a), k), y: r[0], z: r[3] + r[2] * spow(Math.cos(a), k) };
      mod?.(p, a, v);
      pos.push(p.x, p.y, p.z);
    }
  });
  for (let j = 0; j < rows.length - 1; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const addCap = (j, up) => {
    const c = pos.length / 3;
    let x = 0, y = 0, z = 0;
    for (let i = 0; i < seg; i++) { x += pos[(j * cols + i) * 3]; y += pos[(j * cols + i) * 3 + 1]; z += pos[(j * cols + i) * 3 + 2]; }
    pos.push(x / seg, y / seg, z / seg);
    const start = pos.length / 3; // duplicate the rim so the cap keeps flat normals
    for (let i = 0; i <= seg; i++) pos.push(...pos.slice((j * cols + i) * 3, (j * cols + i) * 3 + 3));
    for (let i = 0; i < seg; i++) idx.push(c, ...(up ? [start + i, start + i + 1] : [start + i + 1, start + i]));
  };
  if (cap) addCap(0, false);
  if (capTop) addCap(rows.length - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (closed) {
    const N = g.attributes.normal;
    for (let j = 0; j < rows.length; j++) {
      const a = j * cols, b = a + seg;
      const x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b);
      const l = Math.hypot(x, y, z) || 1;
      N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l);
    }
  }
  return g;
}

// Tube through points with a radius profile; flat scales the cross-section.
export function sweep(THREE, pts, radii, { seg = 16, rad = 10, closed = false, flat = 1, cap = true, mod } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed);
  const frames = curve.computeFrenetFrames(seg, closed);
  const pos = [], idx = [];
  const radiusAt = (t) => {
    if (!Array.isArray(radii)) return radii;
    const f = t * (radii.length - 1), i = Math.min(radii.length - 2, Math.floor(f));
    return radii[i] + (radii[i + 1] - radii[i]) * (f - i);
  };
  const p = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const c = curve.getPointAt(t), N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * Math.PI * 2;
      const r = radiusAt(t) * (mod ? mod(t, a) : 1);
      p.copy(c).addScaledVector(N, Math.cos(a) * r).addScaledVector(B, Math.sin(a) * r * flat);
      pos.push(p.x, p.y, p.z);
    }
  }
  const cols = rad + 1;
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < rad; j++) {
      const a = i * cols + j, b = a + 1, c = a + cols, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  if (cap && !closed) {
    for (const [i, t] of [[0, 0], [seg, 1]]) {
      const c = pos.length / 3, P = curve.getPointAt(t);
      pos.push(P.x, P.y, P.z);
      for (let j = 0; j < rad; j++) idx.push(c, ...(i ? [i * cols + j, i * cols + j + 1] : [i * cols + j + 1, i * cols + j]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Bevelled side profile: points are [z, y], thickness along X.
export function profile(THREE, pts, width, bevel = 0.006, smooth = false) {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  if (smooth) shape.splineThru(pts.slice(1).map((p) => new THREE.Vector2(...p)));
  else for (const p of pts.slice(1)) shape.lineTo(p[0], p[1]);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, width - bevel * 2), bevelThickness: bevel, bevelSize: bevel * 0.8, bevelOffset: -bevel * 0.8, bevelSegments: 3, curveSegments: 10,
  });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

export const lathe = (THREE, pts, seg = 24) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);

export function canvasTex(THREE, w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export const smooth = (t) => t * t * (3 - 2 * t);

// Frame-driven tween that still finishes in a hidden tab.
export function animate(seconds, step) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let done = false, raf = 0;
    const tick = () => {
      if (done) return;
      const k = Math.min(1, (performance.now() - t0) / (seconds * 1000));
      step(k);
      if (k >= 1) { done = true; clearTimeout(timer); resolve(); } else raf = requestAnimationFrame(tick);
    };
    const timer = setTimeout(() => { if (!done) { done = true; cancelAnimationFrame(raf); step(1); resolve(); } }, seconds * 1000 + 120);
    raf = requestAnimationFrame(tick);
  });
}

/* ------------------------------------------------------------------ surfaces */

const S = {
  iron: [0.5, 0.65, 0.22], darkIron: [0.62, 0.5, 0.3], steel: [0.3, 0.8, 0.1], brass: [0.34, 0.75, 0.16], wornBrass: [0.48, 0.65, 0.4],
  wood: [0.42, 0, 0.55], cloth: [0.95, 0, 0.45], paper: [0.9, 0, 0.12], enamel: [0.22, 0, 0.05], leather: [0.6, 0, 0.3], coal: [0.55, 0.1, 0.8],
};

const caches = new WeakMap();
function cache(THREE) {
  let c = caches.get(THREE);
  if (!c) caches.set(THREE, c = { geo: new Map(), tex: new Map(), mat: solidMaterial(THREE, { rim: 0.12 }) });
  return c;
}
const once = (map, key, make) => { let v = map.get(key); if (!v) map.set(key, v = make()); return v; };

function glowTexture(THREE) {
  return once(cache(THREE).tex, 'glow', () => canvasTex(THREE, 64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  }));
}
export function glowSprite(THREE, color, size, opacity = 1, additive = true) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(THREE), color, opacity, transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  }));
  s.scale.setScalar(size);
  return s;
}

/* ------------------------------------------------------------------ shells */

const SHELL_R = 0.021, SHELL_H = 0.084;

function starShape(THREE, ro, ri) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? ri : ro;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}

function shellGeometry(THREE, kind) {
  return once(cache(THREE).geo, 'shell:' + kind, () => {
    const R = SHELL_R, H = SHELL_H;
    const body = { live: 0xc22a1e, blank: 0xe9e2cf, hidden: 0x565b63 }[kind];
    const parts = [
      // brass head with a rounded rim and a recessed primer
      { g: lathe(THREE, [[0, H * 0.012], [R * 0.26, H * 0.012], [R * 0.3, 0.0005], [R * 0.99, 0], [R * 1.1, H * 0.008], [R * 1.13, H * 0.03], [R * 1.11, H * 0.06], [R * 1.03, H * 0.072], [R * 1.02, H * 0.255], [R * 1.045, H * 0.268], [R * 1.02, H * 0.282], [R * 0.985, H * 0.29]], 28), c: PAL.brass, s: S.brass, ts: 14 },
      { g: new THREE.CircleGeometry(R * 0.25, 16), c: 0x9a9fa8, s: S.steel, p: [0, H * 0.011, 0], r: [Math.PI / 2, 0, 0] },
      // paper hull with a star-folded crimp
      { g: loft(THREE, [[H * 0.28, R * 0.98, R * 0.98], [H * 0.9, R * 0.98, R * 0.98], [H * 0.955, R * 0.945, R * 0.945], [H * 0.99, R * 0.82, R * 0.82], [H, R * 0.66, R * 0.66]], { seg: 30, sub: 2, mod: (p, a, v) => { if (p.y > H * 0.93) p.y -= Math.abs(Math.sin(a * 3)) * H * 0.018 * v; } }), c: body, s: [0.55, 0, 0.18], t: 'paper', ts: 20 },
      { g: new THREE.CircleGeometry(R * 0.67, 24), c: body, p: [0, H * 0.981, 0], r: [-Math.PI / 2, 0, 0], s: [0.7, 0, 0.2], t: 'paper', ts: 20 },
    ];
    // the stamp: four times round the hull and once on the mouth, so it reads standing or lying
    const ink = kind === 'live' ? 0xf4e7c4 : 0x17181c;
    if (kind !== 'hidden') {
      const stamp = () => (kind === 'live'
        ? new THREE.ShapeGeometry(starShape(THREE, R * 0.6, R * 0.25))
        : new THREE.RingGeometry(R * 0.34, R * 0.58, 20));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const g = stamp();
        const P = g.attributes.position; // wrap the flat stamp round the hull
        for (let k = 0; k < P.count; k++) {
          const x = P.getX(k), y = P.getY(k), th = a + x / (R * 1.02);
          P.setXYZ(k, Math.sin(th) * R * 1.015, y + H * 0.6, Math.cos(th) * R * 1.015);
        }
        g.computeVertexNormals();
        parts.push({ g, c: ink, s: [0.6, 0, 0] });
      }
      parts.push({ g: stamp(), c: ink, p: [0, H * 1.0, 0], r: [-Math.PI / 2, 0, 0], s: [0.6, 0, 0] });
    } else {
      parts.push({ g: new THREE.CylinderGeometry(R * 1.0, R * 1.0, H * 0.09, 24, 1, true), c: 0x2b2e35, p: [0, H * 0.6, 0], s: S.cloth });
    }
    return bake(THREE, parts);
  });
}

// Origin at the base, axis +Y. About 8.5 cm tall.
export function createShell(THREE, kind = 'hidden') {
  const g = new THREE.Group();
  mesh(THREE, g, shellGeometry(THREE, kind), cache(THREE).mat);
  g.userData = { kind, height: SHELL_H, radius: SHELL_R };
  return g;
}

/* ------------------------------------------------------------------ the Guard's Gun */

// Origin at the grip (wrist of the stock). Barrel +Z, sights +Y. Muzzle at z = +0.62, butt at z = -0.33.
export function createShotgun(THREE) {
  const C = cache(THREE);
  const root = new THREE.Group();
  const mat = C.mat;
  const oct = (r0, r1, len, z, y, c = 0x3a4048, s = S.iron) => ({ g: new THREE.CylinderGeometry(r1, r0, len, 8), c, s, p: [0, y, z], r: [Math.PI / 2, Math.PI / 8, 0] });
  const band = (z, y, r, len, c = PAL.brass) => ({ g: new THREE.CylinderGeometry(r, r, len, 16), c, s: S.wornBrass, p: [0, y, z], r: [Math.PI / 2, 0, 0] });

  const body = [
    // magazine tube under the barrel
    { g: new THREE.CylinderGeometry(0.0135, 0.0135, 0.45, 14), c: 0x2e333b, s: S.iron, p: [0, 0.017, 0.355], r: [Math.PI / 2, 0, 0] },
    band(0.588, 0.017, 0.016, 0.02),
    // bands joining barrel and tube
    { g: profile(THREE, [[0, 0], [0.018, 0], [0.018, 0.064], [0, 0.064]], 0.044, 0.008), c: PAL.brass, s: S.wornBrass, p: [0, 0.006, 0.53] },
    { g: profile(THREE, [[0, 0], [0.022, 0], [0.022, 0.07], [0, 0.07]], 0.05, 0.008), c: PAL.brass, s: S.wornBrass, p: [0, 0.002, 0.34] },
    // walnut forend
    { g: profile(THREE, [[0.155, 0.002], [0.33, 0.008], [0.338, 0.04], [0.155, 0.044]], 0.047, 0.014), c: 0x5a3218, s: S.wood },
    // receiver
    { g: profile(THREE, [[-0.035, -0.004], [0.13, 0.0], [0.158, 0.01], [0.158, 0.064], [0.04, 0.068], [-0.012, 0.062], [-0.05, 0.03]], 0.046, 0.007), c: 0xa57a36, s: S.wornBrass },
    { g: new THREE.BoxGeometry(0.047, 0.018, 0.056), c: 0x15161a, s: S.darkIron, p: [0, 0.052, 0.07] }, // ejection port
    // trigger
    { g: sweep(THREE, [[0, 0.0, 0.028], [0, -0.016, 0.022], [0, -0.028, 0.03]], [0.005, 0.0045, 0.003], { seg: 8, rad: 6 }), c: 0x1b1d22, s: S.iron },
    // walnut stock: slim wrist, deep butt
    { g: profile(THREE, [[-0.028, 0.0], [-0.07, -0.006], [-0.12, -0.026], [-0.2, -0.062], [-0.31, -0.096], [-0.318, -0.04], [-0.306, 0.028], [-0.2, 0.026], [-0.11, 0.032], [-0.05, 0.046], [-0.022, 0.052]], 0.042, 0.015), c: 0x5a3218, s: S.wood },
    { g: profile(THREE, [[-0.322, -0.101], [-0.307, -0.096], [-0.296, 0.03], [-0.312, 0.034], [-0.326, -0.035]], 0.046, 0.007), c: 0x30343b, s: S.darkIron }, // butt plate
    // sights
    { g: new THREE.BoxGeometry(0.004, 0.016, 0.012), c: 0x1b1d22, s: S.iron, p: [0, 0.081, 0.6] },
    { g: new THREE.SphereGeometry(0.0045, 8, 6), c: 0xffd27a, s: S.brass, p: [0, 0.09, 0.6] },
    { g: new THREE.BoxGeometry(0.022, 0.012, 0.01), c: 0x1b1d22, s: S.iron, p: [0, 0.08, 0.19] },
  ];
  // slotted screws, the big one being the lever pivot
  const screw = (x, y, z, r, turn) => {
    const side = Math.sign(x);
    body.push({ g: lathe(THREE, [[r * 1.15, 0], [r, 0.0016], [r * 0.6, 0.0028], [0, 0.0031]], 14), c: 0x6d747e, s: S.steel, p: [x, y, z], r: [0, 0, (-side * Math.PI) / 2] });
    body.push({ g: new THREE.BoxGeometry(0.0012, r * 0.34, r * 1.7), c: 0x0a0a0c, s: [0.8, 0.2, 0], p: [x + side * 0.0029, y, z], r: [turn, 0, 0] });
  };
  for (const side of [-1, 1]) {
    screw(side * 0.0232, 0.006, 0.088, 0.0082, 0.5); // lever pivot
    screw(side * 0.0232, 0.055, 0.135, 0.0042, -0.9);
    screw(side * 0.0232, 0.012, -0.012, 0.0042, 1.2);
    screw(side * 0.0232, 0.054, -0.006, 0.0036, 0.2);
    screw(side * 0.0222, -0.02, -0.075, 0.0036, -0.4);
    // checkering on the wrist
    for (let i = 0; i < 7; i++) {
      for (const lean of [-0.75, 0.75]) body.push({ g: new THREE.BoxGeometry(0.0009, 0.033, 0.0011), c: 0x1c0f08, s: [0.7, 0, 0], p: [side * 0.0212, 0.015 - i * 0.0019, -0.045 - i * 0.0066], r: [lean, 0, 0] });
    }
  }
  body.push(
    // magazine cap, saddle ring and sling swivel
    { g: lathe(THREE, [[0.0135, 0], [0.0148, 0.004], [0.0135, 0.014], [0.006, 0.019], [0, 0.0195]], 16), c: 0x565d68, s: S.steel, p: [0, 0.017, 0.598], r: [Math.PI / 2, 0, 0] },
    { g: new THREE.TorusGeometry(0.012, 0.0026, 8, 20), c: 0xb8904a, s: S.brass, p: [-0.029, 0.01, 0.018], r: [0.3, Math.PI / 2 - 0.5, 0] },
    { g: new THREE.TorusGeometry(0.009, 0.0023, 8, 16), c: 0x565d68, s: S.steel, p: [0, -0.084, -0.246], r: [0, Math.PI / 2, 0] },
    // seam lines of the receiver side plates
    ...[-1, 1].map((side) => ({ g: sweep(THREE, [[side * 0.0232, 0.066, 0.038], [side * 0.0232, 0.05, -0.024], [side * 0.0232, 0.006, -0.02], [side * 0.0232, 0.005, 0.125], [side * 0.0232, 0.064, 0.14]], 0.0008, { seg: 40, rad: 4 }), c: 0x2a1c0a, s: [0.6, 0.3, 0] })),
  );
  mesh(THREE, root, bake(THREE, body), mat);

  // barrel: its own material so it can creep red with heat
  const barrelMat = solidMaterial(THREE, { rim: 0.14 });
  const heat = { value: 0 }, clock = { value: 0 };
  const baseCompile = barrelMat.onBeforeCompile;
  barrelMat.onBeforeCompile = (sh) => {
    baseCompile(sh);
    sh.uniforms.heat = heat;
    sh.fragmentShader = sh.fragmentShader
      .replace('uniform float rimAmt;', 'uniform float rimAmt, heat;')
      .replace('#include <opaque_fragment>', `{
        float reach = smoothstep(.62-heat*.55, .64, vObj.z + (vn(vObj*60.)-.5)*.06) * smoothstep(.0118, .0135, length(vObj.xy - vec2(0., .056))); // the bore stays black
        outgoingLight += vec3(.75,.07,.015) * reach * heat * (.55+.45*vn(vObj*vec3(90.,90.,25.)));
      }
      #include <opaque_fragment>`);
  };
  barrelMat.customProgramCacheKey = () => 'h6barrel';
  const barrel = [
    oct(0.022, 0.019, 0.47, 0.382, 0.056),
    oct(0.0215, 0.0215, 0.016, 0.61, 0.056),
    { g: new THREE.CircleGeometry(0.012, 16), c: 0x020203, s: [1, 0, 0], p: [0, 0.056, 0.6186] },
    { g: new THREE.TorusGeometry(0.0135, 0.0028, 6, 18), c: 0x4a515b, s: S.steel, p: [0, 0.056, 0.618] },
  ];
  mesh(THREE, root, bake(THREE, barrel), barrelMat);

  // enamel railway number plate on both sides of the receiver
  const plateTex = once(C.tex, 'plate', () => canvasTex(THREE, 256, 128, (g) => {
    g.fillStyle = '#e4d8bd'; g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#4a1c1c'; g.fillRect(10, 10, 236, 108);
    g.strokeStyle = '#e4d8bd'; g.lineWidth = 4; g.strokeRect(20, 20, 216, 88);
    g.fillStyle = '#e4d8bd'; g.textAlign = 'center';
    g.font = 'bold 20px serif'; g.fillText('HOLLOW LINE', 128, 42);
    g.font = 'bold 72px serif'; g.fillText('6', 128, 104);
    g.fillStyle = 'rgba(0,0,0,.35)';
    for (let i = 0; i < 140; i++) g.fillRect((i * 97) % 256, (i * 53) % 128, 1 + (i % 3), 1);
    g.fillStyle = '#17120f';
    for (const [x, y, r] of [[12, 116, 9], [240, 14, 7], [228, 118, 4]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  }));
  const plateMat = new THREE.MeshPhysicalMaterial({ map: plateTex, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.14, emissive: 0xffffff, emissiveMap: plateTex, emissiveIntensity: 0.07 });
  // both sides of a flat decal as one geometry
  const twoSides = (w, h, x, y, z) => {
    const pos = [], uv = [], nor = [], idx = [];
    for (const side of [-1, 1]) {
      const g = new THREE.PlaneGeometry(w, h);
      g.rotateY((side * Math.PI) / 2);
      g.translate(side * x, y, z);
      const base = pos.length / 3;
      pos.push(...g.attributes.position.array); uv.push(...g.attributes.uv.array); nor.push(...g.attributes.normal.array);
      for (const i of g.index.array) idx.push(base + i);
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    out.setIndex(idx);
    return out;
  };
  mesh(THREE, root, twoSides(0.048, 0.024, 0.0242, 0.027, 0.062), plateMat, false);

  // engraving: a length of track running into falling snow, inside a double rule
  const engraveTex = once(C.tex, 'engrave', () => canvasTex(THREE, 512, 192, (g, w, h) => {
    const stroke = (draw, lw) => {
      for (const [dy, col] of [[1.6, 'rgba(255,226,150,.8)'], [0, 'rgba(38,22,6,.95)']]) {
        g.save(); g.translate(0, dy); g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round'; g.beginPath(); draw(); g.stroke(); g.restore();
      }
    };
    stroke(() => g.rect(8, 10, w - 16, h - 20), 3);
    stroke(() => g.rect(17, 19, w - 34, h - 38), 1.5);
    for (const y of [142, 160]) stroke(() => { g.moveTo(34, y); g.lineTo(478, y); }, 3);
    stroke(() => { for (let x = 40; x < 480; x += 17) { g.moveTo(x, 136); g.lineTo(x - 5, 166); } }, 2.5);
    for (const [x, y, r] of [[52, 52, 17], [96, 96, 10], [462, 56, 19], [416, 100, 11], [118, 44, 7], [398, 40, 8]]) {
      stroke(() => { for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; g.moveTo(x, y); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.moveTo(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55); g.lineTo(x + Math.cos(a + 0.4) * r * 0.8, y + Math.sin(a + 0.4) * r * 0.8); } }, 2);
    }
    for (const side of [-1, 1]) {
      stroke(() => { g.moveTo(256 + side * 84, 116); g.bezierCurveTo(256 + side * 150, 126, 256 + side * 150, 50, 256 + side * 112, 56); g.bezierCurveTo(256 + side * 92, 62, 256 + side * 100, 92, 256 + side * 120, 82); }, 2.5);
    }
  }));
  const engraveMat = new THREE.MeshStandardMaterial({ map: engraveTex, transparent: true, depthWrite: false, roughness: 0.4, metalness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 });
  mesh(THREE, root, twoSides(0.152, 0.057, 0.02365, 0.029, 0.056), engraveMat, false);

  // lever loop and hammer
  const lever = new THREE.Group();
  lever.position.set(0, 0.0, 0.085);
  root.add(lever);
  mesh(THREE, lever, bake(THREE, [
    { g: sweep(THREE, [[0, -0.002, 0], [0, -0.014, -0.05], [0, -0.034, -0.07], [0, -0.066, -0.092], [0, -0.07, -0.145], [0, -0.046, -0.172], [0, -0.026, -0.14], [0, -0.022, -0.09], [0, -0.034, -0.07]], 0.0068, { seg: 36, rad: 8 }), c: 0x3a4048, s: S.iron },
  ]), mat);
  const hammer = new THREE.Group();
  hammer.position.set(0, 0.056, -0.014);
  root.add(hammer);
  mesh(THREE, hammer, bake(THREE, [
    { g: sweep(THREE, [[0, 0, 0], [0, 0.022, -0.006], [0, 0.028, -0.024]], [0.008, 0.006, 0.004], { seg: 8, rad: 7 }), c: 0x2c3037, s: S.iron },
  ]), mat);

  const marker = (x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); root.add(o); return o; };
  const muzzle = marker(0, 0.056, 0.622), grip = marker(0, 0, 0), eject = marker(0.03, 0.062, 0.07);

  // flash, smoke
  const flashGroup = new THREE.Group();
  flashGroup.position.copy(muzzle.position);
  flashGroup.visible = false;
  root.add(flashGroup);
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffc56a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const tongue = new THREE.ConeGeometry(0.045, 0.24, 7, 1, true); tongue.rotateX(Math.PI / 2); tongue.translate(0, 0, 0.12);
  mesh(THREE, flashGroup, tongue, flashMat, false);
  const petals = new THREE.ShapeGeometry(starShape(THREE, 0.13, 0.03));
  mesh(THREE, flashGroup, petals, flashMat, false);
  const bloom = glowSprite(THREE, 0xffa040, 0.45);
  flashGroup.add(bloom);
  const smoke = Array.from({ length: 6 }, () => { const s = glowSprite(THREE, 0x8d9199, 0.1, 0, false); s.visible = false; root.add(s); return s; });

  // spare case for ejection
  const spent = createShell(THREE, 'hidden');
  spent.visible = false;
  spent.scale.setScalar(0.8);
  root.add(spent);

  // coal: an ember riding the ejection port
  const coal = new THREE.Group();
  coal.position.set(0, 0.072, 0.07);
  coal.visible = false;
  root.add(coal);
  const emberGeo = new THREE.IcosahedronGeometry(0.017, 0);
  const ember = mesh(THREE, coal, emberGeo, new THREE.MeshStandardMaterial({ color: 0x140806, emissive: 0xff5a14, emissiveIntensity: 1.5, flatShading: true, roughness: 0.8 }), false);
  const emberGlow = glowSprite(THREE, 0xff6a1e, 0.14, 0.8);
  coal.add(emberGlow);
  emberGlow.onBeforeRender = () => {
    clock.value = performance.now() / 1000;
    const f = 0.8 + Math.sin(clock.value * 9) * 0.12 + Math.sin(clock.value * 23) * 0.08;
    emberGlow.material.opacity = 0.75 * f;
    ember.material.emissiveIntensity = 1.6 * f;
  };

  let cycling = 0;
  const cycle = () => {
    const id = ++cycling;
    let thrown = false;
    return animate(0.62, (k) => {
      if (id !== cycling) return;
      const open = k < 0.38 ? smooth(k / 0.38) : k < 0.55 ? 1 : 1 - smooth((k - 0.55) / 0.45);
      lever.rotation.x = -open * 0.85;
      hammer.rotation.x = -Math.min(1, k * 3) * 0.7 * (k < 0.9 ? 1 : (1 - k) * 10);
      if (k > 0.28) {
        thrown = true;
        const u = (k - 0.28) / 0.72;
        spent.visible = k < 1;
        spent.position.set(0.03 + u * 0.22, 0.062 + Math.sin(u * Math.PI * 0.85) * 0.17 - u * 0.04, 0.07 - u * 0.09);
        spent.rotation.set(u * 9, u * 3, u * 6);
      } else if (!thrown) spent.visible = false;
    });
  };
  let flashing = 0;
  const flash = () => {
    const id = ++flashing;
    flashGroup.visible = true;
    flashGroup.rotation.z = Math.random() * 6;
    return animate(0.85, (k) => {
      if (id !== flashing) return;
      const t = k * 0.85;
      const f = Math.max(0, 1 - t / 0.13);
      flashGroup.visible = f > 0;
      flashGroup.scale.setScalar(0.6 + (1 - f) * 0.7);
      flashMat.opacity = f;
      bloom.material.opacity = f;
      smoke.forEach((s, i) => {
        const u = Math.max(0, k - i * 0.035) / (1 - i * 0.035);
        s.visible = k < 1;
        s.position.set(Math.sin(i * 7.3) * 0.05 * u, 0.056 + u * u * 0.2 + Math.cos(i * 4.1) * 0.03 * u, 0.63 + (0.05 + i * 0.035) * Math.sqrt(u));
        s.scale.setScalar(0.05 + u * 0.2);
        s.material.opacity = 0.4 * Math.sin(Math.min(1, u * 1.4) * Math.PI * 0.72) * (1 - u * 0.6);
      });
    });
  };

  root.userData = {
    muzzle, grip, eject, cycle, flash,
    setHeat(v) { heat.value = Math.max(0, Math.min(1, v)); },
    setCoal(b) { coal.visible = !!b; },
    halfWidth: 0.026, // lay it flat: rotation.z = +-PI/2, position.y = table + halfWidth
    barrelLength: 0.622,
  };
  return root;
}

/* ------------------------------------------------------------------ items */

const ITEM_BUILDERS = {
  fork(T) { // tall bare U on a small wooden sounding box
    const prong = (x) => [[x, 0.165, 0], [x, 0.085, 0], [x * 0.8, 0.063, 0], [0, 0.055, 0]];
    return [
      { g: sweep(T, [...prong(-0.021), ...prong(0.021).reverse().slice(1)], 0.0068, { seg: 36, rad: 9 }), c: 0xaab6c2, s: S.steel },
      { g: lathe(T, [[0.006, 0.03], [0.006, 0.056], [0.011, 0.058], [0, 0.06]], 10), c: 0xaab6c2, s: S.steel },
      { g: profile(T, [[-0.026, 0], [0.026, 0], [0.026, 0.03], [-0.026, 0.03]], 0.085, 0.006), c: 0x6a3a1c, s: S.wood },
      { g: new T.CylinderGeometry(0.012, 0.012, 0.006, 12), c: PAL.brass, s: S.brass, p: [0, 0.033, 0] },
    ];
  },
  timetable(T) { // standing concertina of printed panels
    const parts = [];
    const w = 0.042, h = 0.115;
    for (let i = 0; i < 3; i++) {
      const dir = i % 2 ? -1 : 1, x = (i - 1) * w * 0.86, ry = dir * 0.5;
      const at = (dx, y, dz) => [x + Math.cos(ry) * dx + Math.sin(ry) * dz, y, -Math.sin(ry) * dx + Math.cos(ry) * dz];
      parts.push({ g: new T.BoxGeometry(w, h, 0.003), c: PAL.paper, s: S.paper, p: [x, h / 2, 0], r: [0, ry, 0] });
    }
    return parts;
  },
  brake(T) { // red T pull on a loose coil of red cord
    const coil = [];
    for (let i = 0; i <= 40; i++) { const a = (i / 40) * Math.PI * 2 * 2.6; coil.push([Math.cos(a) * (0.05 - i * 0.0003), 0.008 + i * 0.0007, Math.sin(a) * (0.042 - i * 0.0002)]); }
    coil.push([0.02, 0.05, 0.0], [0.0, 0.08, 0.0], [0, 0.11, 0]);
    return [
      { g: sweep(T, coil, 0.0075, { seg: 90, rad: 6 }), c: 0xb02c22, s: S.cloth },
      { g: lathe(T, [[0.0, 0.102], [0.016, 0.106], [0.013, 0.128], [0.0, 0.132]], 12), c: PAL.brass, s: S.brass },
      { g: new T.CapsuleGeometry(0.0155, 0.082, 4, 12), c: 0xd8382b, s: S.enamel, p: [0, 0.14, 0], r: [0, 0, Math.PI / 2] },
      { g: new T.CylinderGeometry(0.017, 0.017, 0.008, 12), c: PAL.brass, s: S.brass, p: [-0.047, 0.14, 0], r: [0, 0, Math.PI / 2] },
      { g: new T.CylinderGeometry(0.017, 0.017, 0.008, 12), c: PAL.brass, s: S.brass, p: [0.047, 0.14, 0], r: [0, 0, Math.PI / 2] },
    ];
  },
  thermos(T) {
    return [
      { g: lathe(T, [[0, 0], [0.036, 0], [0.038, 0.008], [0.038, 0.11], [0.03, 0.126]], 22), c: 0x3f5a52, s: S.enamel },
      { g: lathe(T, [[0.039, 0.008], [0.0405, 0.012], [0.0405, 0.026], [0.039, 0.03]], 22), c: 0x9aa4ae, s: S.steel },
      { g: lathe(T, [[0.039, 0.088], [0.0405, 0.092], [0.0405, 0.106], [0.039, 0.11]], 22), c: 0x9aa4ae, s: S.steel },
      { g: lathe(T, [[0.03, 0.124], [0.031, 0.128], [0.028, 0.168], [0.024, 0.174], [0, 0.174]], 22), c: 0xb7c0c9, s: S.steel },
      { g: sweep(T, [[0.037, 0.1, 0], [0.064, 0.09, 0], [0.064, 0.045, 0], [0.037, 0.035, 0]], 0.0065, { seg: 16, rad: 8 }), c: 0x1d1f24, s: S.leather },
    ];
  },
  coal(T) { // lumps in a little iron scuttle tray; the glow is added separately
    const lump = (r, p, c) => {
      const g = new T.IcosahedronGeometry(r, 1);
      const P = g.attributes.position;
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
        const k = 1 + Math.sin(x * 311 + y * 173) * 0.22 + Math.sin(z * 257 - y * 401) * 0.18;
        P.setXYZ(i, x * k, y * k * 0.85, z * k);
      }
      g.computeVertexNormals();
      return { g, c, s: S.coal, p };
    };
    return [
      { g: lathe(T, [[0, 0.002], [0.05, 0.002], [0.064, 0.026], [0.059, 0.027], [0.047, 0.01], [0, 0.01]], 6), c: 0x454b54, s: S.iron },
      lump(0.034, [-0.006, 0.042, 0.002], 0x121215), lump(0.022, [0.027, 0.028, 0.012], 0x151517), lump(0.02, [-0.01, 0.026, -0.028], 0x101012),
    ];
  },
  points(T) { // ground-frame lever leaning in a toothed quadrant, with counterweight
    return [
      { g: profile(T, [[-0.045, 0], [0.045, 0], [0.045, 0.012], [-0.045, 0.012]], 0.07, 0.004), c: 0x3a4048, s: S.darkIron },
      { g: sweep(T, [[-0.026, 0.012, 0], [-0.02, 0.05, 0], [0, 0.064, 0], [0.02, 0.05, 0], [0.026, 0.012, 0]], 0.006, { seg: 16, rad: 6 }), c: 0x5a626d, s: S.iron, p: [0, 0, 0.012] },
      { g: sweep(T, [[0, 0.014, 0], [0.04, 0.11, 0], [0.072, 0.182, 0]], [0.009, 0.0065, 0.006], { seg: 12, rad: 8 }), c: 0xc8d0d8, s: S.steel },
      { g: new T.CapsuleGeometry(0.011, 0.028, 4, 10), c: 0xd8382b, s: S.enamel, p: [0.076, 0.193, 0], r: [0, 0, -0.4] },
      { g: new T.CylinderGeometry(0.026, 0.026, 0.02, 18), c: 0xe4d8bd, s: S.enamel, p: [-0.038, 0.035, -0.012], r: [Math.PI / 2, 0, 0] },
      { g: sweep(T, [[0, 0.016, -0.012], [-0.038, 0.035, -0.012]], 0.0065, { seg: 2, rad: 6 }), c: 0x3a4048, s: S.iron },
      { g: new T.CylinderGeometry(0.01, 0.01, 0.042, 10), c: PAL.brass, s: S.brass, p: [0, 0.016, 0], r: [Math.PI / 2, 0, 0] },
    ];
  },
  badge(T) { // broad shield with raised winged wheel, on a wedge
    const shield = [[0, 0.02], [0.034, 0.036], [0.056, 0.07], [0.062, 0.138], [0.03, 0.13], [0, 0.146], [-0.03, 0.13], [-0.062, 0.138], [-0.056, 0.07], [-0.034, 0.036]];
    const face = (scale, width, c, s, z) => {
      const g = profile(T, shield.map(([a, b]) => [a * scale, 0.085 + (b - 0.085) * scale]), width, 0.004);
      g.rotateY(Math.PI / 2);
      return { g, c, s, p: [0, 0, z] };
    };
    const parts = [
      face(1, 0.014, PAL.brass, S.brass, 0),
      face(0.8, 0.006, 0x3c1616, S.enamel, 0.008),
      { g: new T.TorusGeometry(0.019, 0.0048, 8, 24), c: 0xd8b060, s: S.brass, p: [0, 0.086, 0.013] },
      { g: profile(T, [[-0.022, 0], [0.022, 0], [0.012, 0.024], [-0.012, 0.024]], 0.07, 0.004), c: 0x3a2418, s: S.wood },
    ];
    for (let i = 0; i < 3; i++) {
      parts.push({ g: new T.BoxGeometry(0.034, 0.003, 0.003), c: 0xd8b060, s: S.brass, p: [0, 0.086, 0.013], r: [0, 0, (i * Math.PI) / 3] });
      for (const x of [-1, 1]) parts.push({ g: new T.BoxGeometry(0.022 - i * 0.004, 0.0038, 0.004), c: 0xd8b060, s: S.brass, p: [x * 0.033, 0.098 - i * 0.009, 0.012], r: [0, 0, x * (0.4 - i * 0.15)] });
    }
    return parts;
  },
  whistle(T) { // round chamber and long mouthpiece lying flat, ring and lanyard
    return [
      { g: new T.CylinderGeometry(0.031, 0.031, 0.038, 24), c: PAL.brass, s: S.brass, p: [-0.02, 0.031, 0], r: [Math.PI / 2, 0, 0] },
      { g: new T.TorusGeometry(0.027, 0.0045, 6, 24), c: 0xdcb05e, s: S.brass, p: [-0.02, 0.031, 0.019] },
      { g: profile(T, [[-0.02, 0.038], [0.075, 0.045], [0.075, 0.061], [-0.02, 0.062]], 0.032, 0.004), c: PAL.brass, s: S.brass, r: [0, Math.PI / 2, 0] },
      { g: new T.BoxGeometry(0.016, 0.004, 0.025), c: 0x0c0d10, s: S.darkIron, p: [0.004, 0.063, 0] },
      { g: new T.TorusGeometry(0.012, 0.0035, 6, 16), c: 0xaab6c2, s: S.steel, p: [-0.056, 0.04, 0] },
      { g: sweep(T, [[-0.066, 0.038, 0], [-0.08, 0.008, 0.02], [-0.04, 0.005, 0.052], [0.03, 0.005, 0.045], [0.06, 0.005, 0.066]], 0.0042, { seg: 30, rad: 6 }), c: 0x8a2a22, s: S.cloth },
    ];
  },
};

// Lost-property tags: everything on the rack was handed in on the same night.
const TAG_IDS = ['fork', 'timetable', 'brake', 'thermos', 'coal', 'points', 'badge', 'whistle'];
const TAG_W = 0.04, TAG_H = 0.025;

function tagAtlas(THREE) {
  return once(cache(THREE).tex, 'tags', () => canvasTex(THREE, 512, 640, (g) => {
    TAG_IDS.forEach((id, i) => {
      const x = (i % 2) * 256, y = Math.floor(i / 2) * 160;
      g.fillStyle = '#d9c79c'; g.fillRect(x, y, 256, 160);
      g.fillStyle = 'rgba(94,60,25,.18)';
      for (let k = 0; k < 60; k++) g.fillRect(x + ((k * 71 + i * 37) % 250), y + ((k * 43 + i * 19) % 154), 2 + (k % 5), 2);
      g.strokeStyle = '#4a1c1c'; g.lineWidth = 5; g.strokeRect(x + 8, y + 8, 240, 144);
      g.fillStyle = '#8d7a55'; g.beginPath(); g.arc(x + 28, y + 80, 15, 0, 7); g.fill();
      g.fillStyle = '#1a120d'; g.beginPath(); g.arc(x + 28, y + 80, 8, 0, 7); g.fill();
      g.fillStyle = '#4a1c1c'; g.textAlign = 'center';
      g.font = 'bold 22px serif'; g.fillText('LOST PROPERTY', x + 146, y + 38);
      g.fillRect(x + 54, y + 48, 184, 3);
      g.fillStyle = '#1c2440'; g.font = 'italic bold 66px serif'; g.fillText('No 6', x + 146, y + 108);
      g.font = 'italic 22px serif'; g.fillText('one night only', x + 146, y + 140);
    });
  }));
}

function addTag(THREE, root, id, box) {
  const C = cache(THREE);
  const i = Math.max(0, TAG_IDS.indexOf(id));
  const geo = once(C.geo, 'tag:' + id, () => {
    const g = new THREE.PlaneGeometry(TAG_W, TAG_H, 4, 1);
    const P = g.attributes.position, uv = g.attributes.uv;
    for (let k = 0; k < P.count; k++) P.setZ(k, Math.sin((P.getX(k) / TAG_W) * 3) * 0.0012); // a little curl
    for (let k = 0; k < uv.count; k++) uv.setXY(k, ((i % 2) + uv.getX(k)) / 2, 1 - (Math.floor(i / 2) + 1 - uv.getY(k)) / 4);
    g.computeVertexNormals();
    return g;
  });
  const mat = once(C.geo, 'tagMat', () => {
    const map = tagAtlas(THREE);
    return new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.12, roughness: 0.9, side: THREE.DoubleSide });
  });
  // kept inside the item's own footprint, so sizes do not change
  const side = id === 'thermos' || id === 'whistle' ? -1 : 1;
  const cx = side * Math.min(0.024, box.max.x - TAG_W / 2 - 0.002);
  const z = box.max.z - 0.004;
  const tag = mesh(THREE, root, geo, mat, false);
  tag.position.set(Math.max(box.min.x + TAG_W / 2 + 0.002, cx), TAG_H / 2 + 0.002, z);
  tag.rotation.set(-0.16, side * 0.06, side * -0.07);
  const string = once(C.geo, 'string:' + id, () => {
    const hole = [tag.position.x - TAG_W * 0.38, tag.position.y, z + 0.001];
    const top = Math.min(box.max.y * 0.55, 0.07);
    return bake(THREE, [{ g: sweep(THREE, [hole, [hole[0] - 0.004, hole[1] + 0.012, z - 0.006], [hole[0] * 0.4, top * 0.8, z * 0.6], [0, top, 0]], 0.0008, { seg: 16, rad: 4 }), c: 0xcbb98e, s: S.cloth }]);
  });
  mesh(THREE, root, string, C.mat, false);
}

// Origin at the base, facing +Z. userData: {id, height}
export function createItem(THREE, id) {
  const C = cache(THREE);
  const g = new THREE.Group();
  const geo = once(C.geo, 'item:' + id, () => bake(THREE, (ITEM_BUILDERS[id] || ITEM_BUILDERS.badge)(THREE)));
  mesh(THREE, g, geo, C.mat);
  if (id === 'coal') {
    const veins = once(C.geo, 'veins', () => {
      const paths = [
        [[-0.035, 0.05, 0.018], [-0.014, 0.062, 0.028], [0.0, 0.052, 0.035], [0.016, 0.06, 0.024]],
        [[-0.02, 0.07, 0.0], [0.0, 0.074, 0.008], [0.012, 0.072, -0.012]],
        [[0.018, 0.038, 0.032], [0.034, 0.044, 0.028], [0.044, 0.032, 0.022]],
        [[-0.012, 0.042, 0.037], [-0.004, 0.028, 0.036]],
      ];
      return bake(THREE, paths.map((p) => ({ g: sweep(THREE, p, [0.001, 0.0038, 0.001], { seg: 10, rad: 5 }), c: 0xffffff })));
    });
    mesh(THREE, g, veins, once(C.geo, 'veinMat', () => new THREE.MeshBasicMaterial({ color: 0xff7a22, toneMapped: false })), false);
    const glow = glowSprite(THREE, 0xff5a14, 0.12, 0.45);
    glow.position.set(0, 0.072, 0.03);
    g.add(glow);
  }
  geo.computeBoundingBox();
  const box = geo.boundingBox;
  if (id === 'timetable') { // the printed face of the folded sheet
    const print = once(C.tex, 'timetable', () => canvasTex(THREE, 384, 320, (c) => {
      const w = 128;
      for (let i = 0; i < 3; i++) {
        c.save(); c.translate(i * w, 0);
        c.fillStyle = '#e4d8bd'; c.fillRect(0, 0, w, 320);
        c.fillStyle = '#4a1c1c'; c.fillRect(6, 8, w - 12, 50);
        c.fillStyle = '#e4d8bd'; c.textAlign = 'center'; c.font = 'bold 21px serif';
        c.fillText(['HOLLOW', 'LINE No 6', 'NIGHT'][i], w / 2, 42);
        c.fillStyle = '#20180f'; c.font = 'bold 18px serif';
        const rows = [['Ashby', 'Cold Fen', 'Marrow', 'Stile', 'The Cut', 'Tunnel', 'Terminus'], ['21.06', '21.48', '22.15', '22.59', '23.33', '00.00', '--.--'], ['Snow', 'Frost', 'Ice', 'Dark', 'Dark', 'Dark', 'No return']][i];
        rows.forEach((t, k) => { c.fillText(t, w / 2, 90 + k * 31); c.fillRect(10, 98 + k * 31, w - 20, 1.5); });
        c.fillStyle = 'rgba(80,50,20,.22)'; c.fillRect(0, 0, 4, 320);
        c.restore();
      }
    }));
    const mat = once(C.geo, 'timetableMat', () => new THREE.MeshStandardMaterial({ map: print, emissive: 0xffffff, emissiveMap: print, emissiveIntensity: 0.1, roughness: 0.9 }));
    const sheet = once(C.geo, 'timetableSheet', () => {
      const pos = [], uv = [], nor = [], idx = [];
      const w = 0.042, h = 0.115;
      for (let i = 0; i < 3; i++) {
        const ry = (i % 2 ? -1 : 1) * 0.5;
        const p = new THREE.PlaneGeometry(w * 0.97, h * 0.97);
        p.translate(0, 0, 0.0019); p.rotateY(ry); p.translate((i - 1) * w * 0.86, h / 2, 0);
        const uvs = p.attributes.uv;
        for (let k = 0; k < uvs.count; k++) uvs.setX(k, (i + uvs.getX(k)) / 3);
        const base = pos.length / 3;
        pos.push(...p.attributes.position.array); uv.push(...uvs.array); nor.push(...p.attributes.normal.array);
        for (const j of p.index.array) idx.push(base + j);
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      out.setIndex(idx);
      return out;
    });
    mesh(THREE, g, sheet, mat, false);
  }
  addTag(THREE, g, id, box);
  g.userData = { id, height: box.max.y };
  return g;
}

/* ------------------------------------------------------------------ tickets */

const TW = 0.052, TH = 0.084;

function ticketTexture(THREE) {
  return once(cache(THREE).tex, 'ticket', () => canvasTex(THREE, 256, 416, (g, w, h) => {
    g.fillStyle = '#e4d8bd'; g.fillRect(0, 0, w, h);
    let seed = 41;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(110,76,34,${rnd() * 0.14})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 4, 1 + rnd() * 2); }
    for (const [x, y, r] of [[40, 360, 60], [230, 60, 44]]) {
      const stain = g.createRadialGradient(x, y, 0, x, y, r);
      stain.addColorStop(0, 'rgba(120,80,30,.22)'); stain.addColorStop(0.8, 'rgba(120,80,30,.14)'); stain.addColorStop(1, 'rgba(120,80,30,0)');
      g.fillStyle = stain; g.fillRect(0, 0, w, h);
    }
    g.strokeStyle = '#4a1c1c'; g.lineWidth = 16; g.strokeRect(20, 20, w - 40, h - 40);
    g.lineWidth = 3; g.strokeRect(36, 36, w - 72, h - 72);
    g.fillStyle = '#4a1c1c'; g.fillRect(36, 78, w - 72, 54);
    g.fillStyle = '#e4d8bd'; g.textAlign = 'center'; g.font = 'bold 36px serif'; g.fillText('ONE WAY', w / 2, 118);
    g.fillStyle = '#4a1c1c'; g.font = 'bold 22px serif'; g.fillText('HOLLOW LINE', w / 2, 66);
    // a big punched disc so the count reads from across the table
    g.fillStyle = '#2a1210'; g.beginPath(); g.arc(w / 2, 240, 58, 0, 7); g.fill();
    g.strokeStyle = '#8a6a40'; g.lineWidth = 4; g.stroke();
    g.fillStyle = '#e4d8bd'; g.font = 'bold 74px serif'; g.fillText('6', w / 2, 266);
    g.fillStyle = '#4a1c1c'; g.font = 'bold 26px serif'; g.fillText('NIGHT SERVICE', w / 2, 334);
    g.font = '18px serif'; g.fillText('not transferable', w / 2, 362);
    g.fillStyle = 'rgba(74,28,28,.8)';
    for (let x = 12; x < w; x += 18) { g.beginPath(); g.arc(x, h * 0.22, 3, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(244,236,214,.75)'; g.lineWidth = 1.5;
    for (let i = 0; i < 40; i++) { const x = rnd() * w, y = rnd() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 40, y + (rnd() - 0.5) * 18); g.stroke(); }
  }));
}

// half = 'top' | 'bottom' | 'full'; ragged tear line shared by both halves
function ticketGeometry(THREE, half) {
  return once(cache(THREE).geo, 'ticket:' + half, () => {
    const tear = [];
    for (let i = 0; i <= 8; i++) tear.push([-TW / 2 + (TW * i) / 8, -TH * 0.22 + (i % 2 ? 0.0045 : -0.003)]);
    const top = half === 'top';
    const pts = half === 'full'
      ? [[-TW / 2, -TH], [TW / 2, -TH], [TW / 2, 0], [-TW / 2, 0]]
      : top ? [...tear, [TW / 2, 0], [-TW / 2, 0]] : [[-TW / 2, -TH], [TW / 2, -TH], ...[...tear].reverse()];
    const s = new THREE.Shape(pts.map((p) => new THREE.Vector2(...p)));
    const g = new THREE.ShapeGeometry(s);
    const P = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < P.count; i++) uv.setXY(i, P.getX(i) / TW + 0.5, 1 + P.getY(i) / TH);
    return g;
  });
}

// Origin at the base, centre of the line, facing +Z. userData.setLives(n, animate) -> Promise
export function createTickets(THREE, max = 3) {
  const C = cache(THREE);
  const root = new THREE.Group();
  const gap = 0.062, width = max * gap + 0.02, lineY = 0.118;
  const tex = ticketTexture(THREE);
  const paper = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.2, roughness: 0.9, side: THREE.DoubleSide });
  const stand = [];
  for (const x of [-width / 2, width / 2]) {
    stand.push({ g: lathe(THREE, [[0, 0], [0.017, 0], [0.015, 0.008], [0.0045, 0.014], [0.0045, lineY], [0.008, lineY + 0.006], [0, lineY + 0.013]], 10), c: PAL.brass, s: S.wornBrass, p: [x, 0, 0] });
  }
  stand.push({ g: sweep(THREE, [[-width / 2, lineY, 0], [0, lineY - 0.006, 0], [width / 2, lineY, 0]], 0.0016, { seg: 12, rad: 5 }), c: 0x8d8a80, s: S.cloth });
  mesh(THREE, root, bake(THREE, stand), C.mat);
  const pegGeo = once(C.geo, 'peg', () => bake(THREE, [{ g: profile(THREE, [[-0.005, -0.012], [0.005, -0.012], [0.004, 0.012], [-0.004, 0.012]], 0.009, 0.002), c: 0x8a5a2c, s: S.wood }]));

  const slots = Array.from({ length: max }, (_, i) => {
    const g = new THREE.Group();
    const x = (i - (max - 1) / 2) * gap;
    g.position.set(x, lineY - 0.006 * (1 - (2 * x / width) ** 2), 0.001);
    g.rotation.z = Math.sin(i * 12.9) * 0.05;
    root.add(g);
    const stub = mesh(THREE, g, ticketGeometry(THREE, 'top'), paper);
    const body = mesh(THREE, g, ticketGeometry(THREE, 'bottom'), paper);
    const peg = mesh(THREE, g, pegGeo, C.mat, false);
    peg.position.z = 0.004;
    return { g, stub, body, run: 0, alive: true };
  });
  const place = (s) => {
    s.body.position.set(0, 0, 0); s.body.rotation.set(0, 0, 0); s.body.scale.setScalar(1);
    s.body.visible = s.alive;
  };
  let lives = max;
  const setLives = (n, anim = false) => {
    lives = Math.max(0, Math.min(max, n));
    const jobs = [];
    let order = 0;
    for (let i = max - 1; i >= 0; i--) {
      const s = slots[i], alive = i < lives;
      if (alive === s.alive) continue;
      s.alive = alive;
      const id = ++s.run;
      if (!anim) { place(s); continue; }
      const delay = order++ * 0.16, dur = delay + 0.7;
      s.body.visible = true;
      jobs.push(animate(dur, (k) => {
        if (id !== s.run) return;
        const u = Math.max(0, (k * dur - delay) / 0.7);
        if (!alive) { // yank, then fall
          const tug = Math.min(1, u / 0.18), fall = Math.max(0, (u - 0.18) / 0.82);
          s.body.position.set(fall * 0.02 * (i % 2 ? 1 : -1), -tug * 0.008 - fall * fall * 0.1, tug * 0.01 + fall * 0.035);
          s.body.rotation.set(-fall * 1.5, fall * 0.7, tug * 0.12 + fall * 0.8);
          s.body.visible = u < 1;
        } else {
          s.body.position.set(0, (1 - smooth(u)) * 0.07, 0);
          s.body.rotation.set((1 - smooth(u)) * 1.2, 0, 0);
          s.body.visible = true;
          if (u >= 1) place(s);
        }
      }));
    }
    return Promise.all(jobs).then(() => {});
  };
  root.userData = { setLives, max, count: () => lives, width };
  return root;
}
