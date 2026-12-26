// The still parts of the carriage as a grid of triangles, so a flying drop finds its wall without
// asking every triangle in the car.
import * as THREE from 'three';

const CELL = 0.2;

/** `box`: only what lies inside it (world space) is kept. Returns cast(from, dir, far, out) -> distance or 0. */
export function createSolid(group, box) {
  const tris = [], cells = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), one = new THREE.Matrix4(), m = new THREE.Matrix4();
  const key = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + z + 512;
  const cell = (v) => Math.floor(v / CELL);
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    if (!o.isMesh || !o.geometry.attributes.position || [].concat(o.material).some((x) => x.transparent)) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : pos.count;
    for (let k = 0; k < (o.isInstancedMesh ? o.count : 1); k++) {
      m.copy(o.matrixWorld);
      if (o.isInstancedMesh) { o.getMatrixAt(k, one); m.multiply(one); }
      for (let i = 0; i + 2 < n; i += 3) {
        [a, b, c].forEach((v, j) => v.fromBufferAttribute(pos, idx ? idx.getX(i + j) : i + j).applyMatrix4(m));
        const x0 = Math.max(box.min.x, Math.min(a.x, b.x, c.x)), x1 = Math.min(box.max.x, Math.max(a.x, b.x, c.x));
        const y0 = Math.max(box.min.y, Math.min(a.y, b.y, c.y)), y1 = Math.min(box.max.y, Math.max(a.y, b.y, c.y));
        const z0 = Math.max(box.min.z, Math.min(a.z, b.z, c.z)), z1 = Math.min(box.max.z, Math.max(a.z, b.z, c.z));
        if (x0 > x1 || y0 > y1 || z0 > z1) continue;
        const at = tris.length;
        tris.push(a.x, a.y, a.z, b.x - a.x, b.y - a.y, b.z - a.z, c.x - a.x, c.y - a.y, c.z - a.z);
        for (let x = cell(x0); x <= cell(x1); x++) for (let y = cell(y0); y <= cell(y1); y++) for (let z = cell(z0); z <= cell(z1); z++) {
          const q = key(x, y, z), list = cells.get(q);
          if (list) list.push(at); else cells.set(q, [at]);
        }
      }
    }
  });
  const T = new Float32Array(tris);
  tris.length = 0;

  // front faces only, as they are drawn
  function meet(i, o, d) {
    const e1x = T[i + 3], e1y = T[i + 4], e1z = T[i + 5], e2x = T[i + 6], e2y = T[i + 7], e2z = T[i + 8];
    const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det < 1e-9) return 0;
    const tx = o.x - T[i], ty = o.y - T[i + 1], tz = o.z - T[i + 2];
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) return 0;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (d.x * qx + d.y * qy + d.z * qz) / det;
    if (v < 0 || u + v > 1) return 0;
    return (e2x * qx + e2y * qy + e2z * qz) / det;
  }

  return {
    size: T.length / 9,
    cast(from, dir, near, far, normal) {
      let best = far, hit = -1;
      // half-cell steps with every cell the step touches would be exact; quarter steps are close enough for a splash
      let last = NaN;
      for (let s = near; s < Math.min(far, best + CELL); s += CELL / 4) {
        const q = key(cell(from.x + dir.x * s), cell(from.y + dir.y * s), cell(from.z + dir.z * s));
        if (q === last) continue;
        last = q;
        for (const i of cells.get(q) ?? []) {
          const t = meet(i, from, dir);
          if (t > near && t < best) { best = t; hit = i; }
        }
      }
      if (hit < 0) return 0;
      normal.set(T[hit + 4] * T[hit + 8] - T[hit + 5] * T[hit + 7], T[hit + 5] * T[hit + 6] - T[hit + 3] * T[hit + 8], T[hit + 3] * T[hit + 7] - T[hit + 4] * T[hit + 6]).normalize();
      return best;
    },
  };
}
