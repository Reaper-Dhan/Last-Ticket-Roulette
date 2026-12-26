// Makes the figures small for the way to the browser: node tools/humans/pack.mjs <folder>
// Every <name>.glb becomes <name>.glb.gz: normals, texture coordinates and weights in fewer bits, positions rounded
// to 1/16 mm (still floats: the blood shader measures in them), equal corners welded, and the whole file gzipped.
// human.js unzips it. Everything used is plain glTF or KHR_mesh_quantization, which three.js reads without a decoder.
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const folder = process.argv[2];
const FLOAT = 5126, SHORT_U = 5123, INT_U = 5125, BYTE = 5120, BYTE_U = 5121;
const ARRAYS = { [FLOAT]: Float32Array, [SHORT_U]: Uint16Array, [INT_U]: Uint32Array, [BYTE]: Int8Array, [BYTE_U]: Uint8Array };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const snap = (v, grid) => Math.round(v * grid) / grid || 0;

function pack(file) {
  const glb = readFileSync(file);
  const size = glb.readUInt32LE(12);
  const doc = JSON.parse(glb.subarray(20, 20 + size));
  const bin = glb.subarray(28 + size);
  const chunks = [], views = [];
  let length = 0;
  const addView = (bytes, extra = {}) => {
    const pad = (4 - (length % 4)) % 4;
    chunks.push(Buffer.alloc(pad), bytes);
    views.push({ buffer: 0, byteOffset: length + pad, byteLength: bytes.length, ...extra });
    length += pad + bytes.length;
    return views.length - 1;
  };
  const viewBytes = (i) => bin.subarray(doc.bufferViews[i].byteOffset ?? 0, (doc.bufferViews[i].byteOffset ?? 0) + doc.bufferViews[i].byteLength);
  const read = (i) => {
    const a = doc.accessors[i], Type = ARRAYS[a.componentType], n = a.count * WIDTH[a.type];
    const out = new Type(n);
    if (a.bufferView !== undefined) {
      if (doc.bufferViews[a.bufferView].byteStride) throw new Error('interleaved input is not expected');
      const from = viewBytes(a.bufferView).subarray(a.byteOffset ?? 0);
      out.set(new Type(from.buffer.slice(from.byteOffset, from.byteOffset + n * Type.BYTES_PER_ELEMENT)));
    }
    if (a.sparse) {
      const { count, indices, values } = a.sparse, At = ARRAYS[indices.componentType], w = WIDTH[a.type];
      const cut = (part, T, m) => { const b = viewBytes(part.bufferView).subarray(part.byteOffset ?? 0); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + m * T.BYTES_PER_ELEMENT)); };
      const at = cut(indices, At, count), v = cut(values, Type, count * w);
      for (let k = 0; k < count; k++) for (let c = 0; c < w; c++) out[at[k] * w + c] = v[k * w + c];
    }
    return out;
  };

  const accessors = [];
  const put = (array, type, extra = {}, view = {}) => {
    const componentType = Number(Object.keys(ARRAYS).find((k) => array instanceof ARRAYS[k]));
    const bufferView = addView(Buffer.from(array.buffer, array.byteOffset, array.byteLength), view);
    accessors.push({ bufferView, componentType, count: array.length / (view.byteStride ? view.byteStride / array.BYTES_PER_ELEMENT : WIDTH[type]), type, ...extra });
    return accessors.length - 1;
  };
  const encode = {
    POSITION: (a) => ({ data: a.map((v) => snap(v, 16384)), type: 'VEC3' }),
    NORMAL(a) {
      const data = new Int8Array(a.length / 3 * 4); // the fourth byte only keeps the rows on 4-byte steps
      for (let i = 0; i < a.length / 3; i++) for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(Math.max(-1, Math.min(1, a[i * 3 + c])) * 127);
      return { data, type: 'VEC3', stride: 4, normalized: true };
    },
    TEXCOORD_0(a) {
      if (a.some((v) => v < 0 || v > 1)) return { data: a.map((v) => snap(v, 16384)), type: 'VEC2' };
      return { data: Uint16Array.from(a, (v) => Math.round(v * 65535)), type: 'VEC2', normalized: true };
    },
    JOINTS_0: (a) => ({ data: a, type: 'VEC4' }),
    WEIGHTS_0(a) {
      const data = new Uint8Array(a.length);
      for (let i = 0; i < a.length; i += 4) {
        const w = [0, 1, 2, 3].map((c) => a[i + c]), sum = w[0] + w[1] + w[2] + w[3] || 1;
        const b = w.map((v) => Math.round((v / sum) * 255));
        b[b.indexOf(Math.max(...b))] += 255 - (b[0] + b[1] + b[2] + b[3]);
        data.set(b, i);
      }
      return { data, type: 'VEC4', normalized: true };
    },
  };

  for (const { primitives } of doc.meshes) for (const p of primitives) {
    const parts = Object.entries(p.attributes).map(([name, i]) => ({ name, ...encode[name](read(i)) }));
    const morphs = (p.targets ?? []).map((t) => {
      if (Object.keys(t).join() !== 'POSITION') throw new Error('only position morphs are expected');
      return encode.POSITION(read(t.POSITION));
    });
    const all = [...parts, ...morphs];
    const rows = all.map((x) => { const w = (x.stride ?? WIDTH[x.type] * x.data.BYTES_PER_ELEMENT); return { w, b: Buffer.from(x.data.buffer, x.data.byteOffset, x.data.byteLength) }; });
    // weld what is now equal, and lay the corners out in the order they are used
    const known = new Map(), order = [], index = [];
    for (const i of read(p.indices)) {
      const key = rows.map(({ w, b }) => b.toString('latin1', i * w, (i + 1) * w)).join('');
      let at = known.get(key);
      if (at === undefined) { known.set(key, at = order.length); order.push(i); }
      index.push(at);
    }
    const again = (x) => {
      const w = x.data.length / (rows[all.indexOf(x)].b.length / rows[all.indexOf(x)].w);
      const data = new x.data.constructor(order.length * w);
      order.forEach((from, to) => { for (let c = 0; c < w; c++) data[to * w + c] = x.data[from * w + c]; });
      return data;
    };
    const range = (d) => ({ min: [0, 1, 2].map((c) => d.reduce((m, v, i) => (i % 3 === c ? Math.min(m, v) : m), Infinity)), max: [0, 1, 2].map((c) => d.reduce((m, v, i) => (i % 3 === c ? Math.max(m, v) : m), -Infinity)) });
    for (const x of parts) {
      const data = again(x);
      p.attributes[x.name] = put(data, x.type, { ...(x.normalized ? { normalized: true } : {}), ...(x.name === 'POSITION' ? range(data) : {}) }, { target: 34962, ...(x.stride ? { byteStride: x.stride } : {}) });
    }
    if (morphs.length) p.targets = morphs.map((x) => { const data = again(x); return { POSITION: put(data, 'VEC3', range(data)) }; });
    p.indices = put(order.length > 65535 ? Uint32Array.from(index) : Uint16Array.from(index), 'SCALAR', {}, { target: 34963 });
  }
  for (const s of doc.skins ?? []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = put(read(s.inverseBindMatrices), 'MAT4');
  if (doc.animations?.length) throw new Error('animations are not expected');
  for (const i of doc.images ?? []) i.bufferView = addView(viewBytes(i.bufferView));

  Object.assign(doc, { accessors, bufferViews: views, buffers: [{ byteLength: length + ((4 - (length % 4)) % 4) }] });
  for (const k of ['extensionsUsed', 'extensionsRequired']) doc[k] = [...new Set([...(doc[k] ?? []), 'KHR_mesh_quantization'])];
  const json = Buffer.from(JSON.stringify(doc)), body = Buffer.concat(chunks);
  const padded = (b, fill) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const j = padded(json, 0x20), b = padded(body, 0), head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + j.length + b.length, 8); head.writeUInt32LE(j.length, 12); head.write('JSON', 16);
  mid.writeUInt32LE(b.length, 0); mid.write('BIN\0', 4);
  const zipped = gzipSync(Buffer.concat([head, j, mid, b]), { level: 9 });
  writeFileSync(`${file}.gz`, zipped);
  rmSync(file);
  console.log(`${path.basename(file)}: ${(glb.length / 1024).toFixed(0)} kB to ${(zipped.length / 1024).toFixed(0)} kB`);
}

for (const f of readdirSync(folder)) if (f.endsWith('.glb')) pack(path.join(folder, f));
