// Real human figures (built by tools/humans from MakeHuman, CC0) driven by the same poses as the
// drawn ones: createRig says where the hands, head and body should be, this puts a skeleton there.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Vector3 } from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { gunzipSync } from 'three/addons/libs/fflate.module.js';

export const HUMANS = ['anselm', 'quill', 'tamsin', 'ode', 'vesper', 'rao', 'ilse', 'pell']; // by seat; 'conductor' is one too
const loaded = {};
const stains = {}; // name -> uniforms shared by every material of that figure
const failed = new Set();
const loading = {};

export const human = (name) => loaded[name] ?? null;
/** Still on its way: better an empty seat for a moment than the drawn figure, then a swap. */
export const awaited = (name) => !loaded[name] && !failed.has(name);

// The files are zipped by tools/humans/pack.mjs, because hosts do not compress models on their way out.
async function fetchFigure(name) {
  const res = await fetch(`models/${name}.glb.gz`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const file = await res.arrayBuffer();
  const bytes = new Uint8Array(file);
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return file; // some hosts unzip it on the way
  if (typeof DecompressionStream === 'function') return new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return gunzipSync(bytes).buffer; // Safari before 16.4
}

/** Fetches each figure once. Whatever fails is simply left out, and the drawn figure stays. */
export function loadHumans(onEach, names) {
  const loader = new GLTFLoader();
  return Promise.all(names.map((name) => {
    loading[name] ??= (async () => {
      try {
        const { scene } = await loader.parseAsync(await fetchFigure(name), 'models/');
        stains[name] = { uBlood: { value: 0 }, uWound: { value: new Vector3() } };
        loaded[name] = prepare(scene, stains[name]);
        onEach?.(name);
      } catch (err) {
        console.warn(`scene: could not load ${name}`, err);
        failed.add(name);
        onEach?.(name);
      }
    })();
    return loading[name];
  }));
}

const LIFT = { gloves: 0.5, conductor_coat: 2.4, quill_suit: 2.3, tamsin_suit: 2.4, cloche: 2.2, fedora: 2, ode_coat: 1.5, helmet: 1.2, vesper_suit: 2.2, rao_suit: 2, ilse_suit: 2, pell_jacket: 1.1, sweater: 1.5, anselm_trousers: 0.75 };

function prepare(scene, stain) {
  scene.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false; // the bounds are those of the standing pose
    const m = o.material;
    m.userData.shared = o.geometry.userData.shared = true; // outlives any one scene
    m.side = /_skin$|_eyes$|helmet/.test(m.name) ? 0 : 2;
    // the carriage is dark: faces and cloth are lifted to read in it
    const skin = /_skin$/.test(m.name);
    if (m.name === 'anselm_trousers') m.color.setRGB(1, 0.8, 0.5); // worn brown, not blue denim
    m.envMapIntensity = skin ? 2.4 : 2;
    m.color.multiplyScalar(LIFT[m.name] ?? (skin ? 1.25 : m.transparent ? 1 : 1.5));
    for (const t of [m.map, m.normalMap]) if (t) t.anisotropy = 4;
    if (m.transparent) { m.depthWrite = false; o.renderOrder = 1; }
    if (skin) softSkin(m);
    if (!m.transparent) stainable(m, stain);
  });
  return scene;
}

// Light bleeds a little past the shadow edge of skin, and reddens on the way.
function softSkin(m) {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
      void RE_Direct_Skin( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
        RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
        float nl = dot( geometryNormal, directLight.direction );
        vec3 wrap = max( vec3( 0.0 ), ( vec3( nl ) + vec3( 0.42, 0.16, 0.08 ) ) / vec3( 1.42, 1.16, 1.08 ) ) - max( 0.0, nl );
        reflectedLight.directDiffuse += max( vec3( 0.0 ), wrap ) * directLight.color * BRDF_Lambert( material.diffuseColor );
      }
      #undef RE_Direct
      #define RE_Direct RE_Direct_Skin`);
  };
  m.customProgramCacheKey = () => 'skin';
}

// Blood spreads from a point on the figure at rest, so it stays on the cloth as the body moves.
function stainable(m, stain) {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    before?.call(m, s, r);
    Object.assign(s.uniforms, stain);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uBlood; uniform vec3 uWound; varying vec3 vRest;
      float bh( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
      float bn( vec3 p ) {
        vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f );
        return mix( mix( mix( bh( i ), bh( i + vec3( 1, 0, 0 ) ), f.x ), mix( bh( i + vec3( 0, 1, 0 ) ), bh( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
          mix( mix( bh( i + vec3( 0, 0, 1 ) ), bh( i + vec3( 1, 0, 1 ) ), f.x ), mix( bh( i + vec3( 0, 1, 1 ) ), bh( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
      }
      float bloodAt() {
        if ( uBlood <= 0. ) return 0.;
        vec3 q = vRest - uWound;
        q.y *= q.y < 0. ? .5 : 1.75; // it runs down
        float d = length( q ), n = bn( vRest * 10. ) * .5 + bn( vRest * 27. ) * .3 + bn( vRest * 72. ) * .2;
        float soak = smoothstep( 0., .018, uBlood * .185 + ( n - .5 ) * .36 * uBlood - d );
        float specks = smoothstep( .69, .75, bn( vRest * 105. ) ) * smoothstep( .75, .12, d ) * min( 1., uBlood * 1.5 );
        return max( soak * ( .72 + .28 * smoothstep( .3, .6, n ) ), specks );
      }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float bloodK = bloodAt();
      diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( .19, .004, .005 ), vec3( .07, .002, .003 ), smoothstep( .16, .03, distance( vRest, uWound ) ) ), bloodK * .95 );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix( roughnessFactor, .46, bloodK );`);
  };
  m.customProgramCacheKey = () => `${key}|blood`;
}

const SPINE = [['spine_01', 0.35], ['spine_02', 0.7], ['spine_03', 1]];
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const FACE = { scared: 'fear', aim: 'stern', aimSelf: 'fear', flinch: 'wince', hurt: 'wince', fall: 'blink', laugh: 'smile', win: 'smile', greet: 'smile', heal: 'smile' };
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/**
 * A figure on a chair (`seat`: height of the hips) or standing (`seat` null).
 * apply(pose, taps, t, dt, clip) moves it. Everything is in the space of `group`.
 */
export function createBody(THREE, name, { seat = 0.5, z = 0, headDown = 0 } = {}) {
  const source = human(name);
  if (!source) return null;
  const V = (x, y, zz) => new THREE.Vector3(x, y, zz), Q = () => new THREE.Quaternion();
  const group = new THREE.Group();
  const model = cloneSkinned(source);
  group.add(model);
  model.updateMatrixWorld(true);

  const bones = {}, faces = [];
  model.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
    if (o.isMesh && o.morphTargetDictionary) { o.morphTargetInfluences.fill(0); faces.push(o); }
  });
  // rest pose, and the posed one worked out alongside it
  const rest = {}, now = {};
  for (const [n, b] of Object.entries(bones)) {
    rest[n] = { p: b.getWorldPosition(V()), q: b.getWorldQuaternion(Q()), at: b.position.clone(), up: b.parent?.isBone ? b.parent.name : null };
    now[n] = { p: rest[n].p.clone(), q: rest[n].q.clone() };
  }
  const at = V(0, seat === null ? -0.16 : seat - rest.pelvis.p.y, z - rest.pelvis.p.z);

  const tq = Q(), ti = Q();
  // turn a bone by `turn` away from its rest pose, in body space
  function set(n, turn) {
    const b = bones[n], r = rest[n], me = now[n], up = now[r.up];
    if (!b) return;
    me.q.copy(turn).multiply(r.q);
    if (up) {
      me.p.copy(r.at).applyQuaternion(up.q).add(up.p);
      b.quaternion.copy(ti.copy(up.q).invert()).multiply(me.q);
    } else b.quaternion.copy(me.q);
  }

  const X = V(), Y = V(), Zv = V(), M = new THREE.Matrix4();
  function basis(out, forward, up) {
    Zv.copy(forward).normalize();
    X.crossVectors(up, Zv).normalize();
    Y.crossVectors(Zv, X);
    return out.setFromRotationMatrix(M.makeBasis(X, Y, Zv));
  }

  const arms = {};
  for (const [s, side] of [['l', 1], ['r', -1]]) {
    const S = rest['upperarm_' + s].p, E = rest['lowerarm_' + s].p, W = rest['hand_' + s].p;
    const f0 = rest['middle_01_' + s].p.clone().sub(W).normalize();
    const across = rest['index_01_' + s].p.clone().sub(rest['pinky_01_' + s].p);
    const u0 = V().crossVectors(f0, across).normalize();
    if (u0.x * side + u0.y < 0) u0.negate();
    const back = V(0, 0, -1);
    // at rest the fingers are spread wide: bring them most of the way together
    const close = FINGERS.map((name) => {
      const dir = rest[`${name}_02_${s}`].p.clone().sub(rest[`${name}_01_${s}`].p);
      dir.addScaledVector(u0, -dir.dot(u0)).normalize();
      return Math.atan2(V().crossVectors(dir, f0).dot(u0), dir.dot(f0)) * 0.7;
    });
    arms[s] = {
      close, u0,
      s, side, L1: E.distanceTo(S), L2: W.distanceTo(E), f0,
      upInv: basis(Q(), E.clone().sub(S), back).invert(), foreInv: basis(Q(), W.clone().sub(E), back).invert(), handInv: basis(Q(), f0, u0).invert(),
      hinge: V().crossVectors(u0, f0).normalize(), hand: Q(), grip: V(), turn: Q(),
    };
  }
  const HAND = V(0, -0.018, 0.085); // from the wrist to the middle of the grip

  // How the hands sit on the shotgun, in its own space (barrel +Z, up +Y, right hand on -X).
  // `at`: the point on the gun; `palm`: the point of the hand that touches it.
  const HOLD = {
    r: { at: V(0, 0.012, -0.066), palm: V(0, -0.036, 0.072), q: basis(Q(), V(0.34, -0.42, 0.84), V(-0.86, 0.42, 0.3)) },
    l: { at: V(0, 0.02, 0.27), palm: V(0, -0.036, 0.07), q: basis(Q(), V(-0.62, 0.3, 0.72), V(0.3, -0.92, 0.25)) },
  };
  const gun = { position: V(), quaternion: Q(), kick: 0, reach: 0 }; // reach: how much further up the barrel the left hand holds
  const gq = Q(), gp = V(), ga = V(), up3 = V(0, 1, 0);
  let grab = 0; // 0..1: hands locked to the gun

  const body = Q(), headQ = Q(), part = Q(), one = Q(), e = new THREE.Euler();
  const T = V(), S = V(), E = V(), W = V(), n = V(), pole = V(), f = V(), u = V(), d = V();
  const qu = Q(), qf = Q(), tw = Q();

  function arm(A, a, fwd, up, curl, taps, shrug, hold = 0) {
    const { s, side } = A;
    set('clavicle_' + s, part.setFromAxisAngle(d.set(0, 0, 1), side * shrug * 2.6).premultiply(body));
    set('upperarm_' + s, body); // for its position
    S.copy(now['upperarm_' + s].p);
    basis(A.hand, f.set(...fwd), u.set(...up));
    T.set(...a).sub(at).sub(W.copy(HAND).applyQuaternion(A.hand));
    if (hold > 0) {
      const h = HOLD[s];
      tq.copy(gq).multiply(h.q);
      ga.copy(h.at);
      if (s === 'l') { ga.z += gun.reach; // slides back along the forend when the arm is short
        for (let i = 0; i < 6; i++) {
          W.copy(ga).applyQuaternion(gq).add(gp).sub(d.copy(h.palm).applyQuaternion(tq));
          if (W.distanceTo(S) < A.L1 + A.L2 - 0.012) break;
          ga.z -= 0.022;
        }
      } else W.copy(ga).applyQuaternion(gq).add(gp).sub(d.copy(h.palm).applyQuaternion(tq));
      T.lerp(W, hold);
      A.hand.slerp(tq, hold);
    }
    n.subVectors(T, S);
    const dist = Math.max(0.12, Math.min(A.L1 + A.L2 - 0.003, n.length()));
    n.normalize();
    const along = (A.L1 ** 2 - A.L2 ** 2 + dist * dist) / (2 * dist);
    if (seat === null) pole.set(side * 0.25, 0, -1); else pole.set(side * 0.75, -0.8, -0.35);
    if (hold > 0) pole.lerp(d.set(side * (s === 'l' ? 0.25 : 0.8), -1, -0.2), hold); // elbows down, the right one out
    pole.addScaledVector(n, -pole.dot(n)).normalize();
    E.copy(S).addScaledVector(n, along).addScaledVector(pole, Math.sqrt(Math.max(0, A.L1 ** 2 - along * along)));
    W.copy(S).addScaledVector(n, dist);
    basis(qu, d.subVectors(E, S), pole).multiply(A.upInv);
    set('upperarm_' + s, qu);
    d.subVectors(W, E).normalize();
    basis(qf, d, pole).multiply(A.foreInv);
    A.turn.copy(A.hand).multiply(A.handInv);
    // the forearm takes half of the wrist's twist, as real ones do
    tw.copy(A.turn).multiply(tq.copy(qf).invert());
    const k = tw.x * d.x + tw.y * d.y + tw.z * d.z;
    tw.set(d.x * k, d.y * k, d.z * k, tw.w).normalize();
    set('lowerarm_' + s, qf.premultiply(one.identity().slerp(tw, 0.5)));
    set('hand_' + s, A.turn);
    A.grip.copy(HAND).applyQuaternion(A.hand).add(now['hand_' + s].p).add(at);
    FINGERS.forEach((name, i) => {
      const base = curl * (0.95 + i * 0.05) - (curl < 0.3 ? 0.1 : 0) - (taps?.[i] ?? 0) * 0.8;
      let sum = 0;
      [base, curl * 1.15, curl * 0.7].forEach((v, j) => {
        sum += v;
        set(`${name}_0${j + 1}_${s}`, part.setFromAxisAngle(A.hinge, sum).multiply(tq.setFromAxisAngle(A.u0, A.close[i])).premultiply(A.turn));
      });
    });
    for (let j = 1; j <= 3; j++) {
      part.setFromAxisAngle(A.f0, side * -curl * 0.55).multiply(tq.setFromAxisAngle(A.hinge, curl * 0.32 * (j - 1))).premultiply(A.turn);
      set(`thumb_0${j}_${s}`, part);
    }
  }

  const face = { blink: 0, wince: 0, fear: 0, smile: 0, stern: 0 };
  let nextBlink = 1 + Math.random() * 3;
  function mimic(clip, dt, t, dead) {
    const want = FACE[clip];
    for (const k in face) face[k] += ((k === want ? (k === 'smile' ? 0.7 : 1) : 0) - face[k]) * Math.min(1, dt * (k === 'wince' ? 16 : 6));
    if (t > nextBlink + 0.16) nextBlink = t + 1.6 + Math.random() * 4;
    if (nextBlink - t > 9) nextBlink = t + 2;
    const lid = t > nextBlink ? Math.sin(clamp01((t - nextBlink) / 0.16) * Math.PI) : 0;
    for (const m of faces) for (const k in face) {
      const i = m.morphTargetDictionary[k];
      if (i !== undefined) m.morphTargetInfluences[i] = k === 'blink' ? Math.max(dead ? 1 : 0, face.blink, lid * (1 - face.wince)) : face[k] * (dead ? 0.2 : 1);
    }
  }

  const head = new THREE.Object3D(), chin = V();
  let sight = 0; // 0..1: looking along the barrel
  group.add(head);

  // k: 0 clean .. 1 soaked, more for the dead. `throat`: the shot came from under the chin.
  const stain = stains[name];
  let soaked = 0, underChin = false;
  function setBlood(k, throat = false) {
    if (k > 0 && stain.uBlood.value < 0.01) {
      underChin = throat;
      const chest = rest.spine_03.p.y, neck = rest.neck_01.p.y;
      stain.uWound.value.set(throat ? 0.01 : 0.035, throat ? neck + 0.06 : chest + (neck - chest) * 0.72, 0.13);
    }
    if (underChin) k *= 0.6; // the face stays a face
    soaked = k;
    stain.uBlood.value = k ? Math.max(stain.uBlood.value, k * 0.45) : 0;
  }

  function apply(p, taps, t, dt, clip) {
    if (stain.uBlood.value < soaked) stain.uBlood.value = Math.min(soaked, stain.uBlood.value + dt * 0.24);
    sight += ((clip === 'aim' ? 1 : 0) - sight) * Math.min(1, dt * 7);
    grab += ((clip === 'aim' || clip === 'aimSelf' ? 1 : 0) - grab) * Math.min(1, dt * 9);
    if (grab < 0.004) grab = 0;
    // recoil goes through the whole upper body
    const kick = gun.kick;
    const breath = Math.sin(t * 1.25) * (1 - p.sag);
    model.position.copy(at);
    model.position.y += p.bob;
    body.setFromEuler(e.set(p.lean + p.sag * 0.42 - kick * 0.13, p.twist - kick * 0.1, p.tilt, 'XYZ'));
    now.Root && set('Root', one.identity());
    set('pelvis', one.identity());
    if (seat !== null) for (const [s, side] of [['l', 1], ['r', -1]]) {
      set('thigh_' + s, part.setFromEuler(e.set(-1.42, side * 0.16, 0, 'YXZ')));
      set('calf_' + s, part.setFromEuler(e.set(0.08, side * 0.1, 0, 'YXZ')));
      set('foot_' + s, part.setFromEuler(e.set(0, side * 0.2, 0, 'YXZ')));
      set('ball_' + s, part);
    }
    for (const [name, k] of SPINE) {
      part.identity().slerp(body, k);
      if (name !== 'spine_01') part.multiply(tq.setFromAxisAngle(d.set(1, 0, 0), -breath * 0.012 * k));
      set(name, part);
    }
    // the head keeps its own level: most of the lean is cancelled
    headQ.copy(body).multiply(part.copy(body).invert().slerp(one.identity(), 0.35)).multiply(tq.setFromEuler(e.set((p.headP + headDown) * (1 - sight) - 0.06 * sight - kick * 0.12, p.headY, p.headR, 'YXZ')));
    set('neck_01', part.copy(body).slerp(headQ, 0.5));
    set('head', headQ);
    head.quaternion.copy(headQ);
    head.position.copy(now.head.p).add(at);
    head.position.y += p.bob;
    chin.set(0, -0.045, 0.085).applyQuaternion(headQ).add(head.position);
    // where the gun is: the pose places it, recoil shoves it back and up
    basis(gq, f.set(...p.fR), u.set(...p.uR));
    gun.position.set(...p.aR);
    if (kick > 0) {
      gun.position.addScaledVector(d.copy(f).normalize(), -0.075 * kick).addScaledVector(up3, 0.018 * kick);
      gq.multiply(tq.setFromAxisAngle(d.set(1, 0, 0), -0.15 * kick));
    }
    gun.quaternion.copy(gq);
    gp.copy(gun.position).sub(at);
    arm(arms.l, p.aL, p.fL, p.uL, p.curlL, taps?.l, p.shrug + breath * 0.004, grab);
    arm(arms.r, p.aR, p.fR, p.uR, p.curlR, taps?.r, p.shrug + breath * 0.004, grab);
    mimic(clip, dt, t, p.sag > 0.6);
  }

  return {
    group, apply, setBlood, head, chin, arms, faces, bones, gun, muzzleAt: null,
    // fix a solid thing, modelled in the space of `group` at rest, to a bone
    attach(name, object) {
      const holder = new THREE.Group(), m = new THREE.Matrix4().compose(rest[name].p, rest[name].q, V(1, 1, 1)).invert();
      m.multiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
      m.decompose(holder.position, holder.quaternion, holder.scale);
      holder.add(object);
      bones[name].add(holder);
    },
    // where a ray meets the clothes at rest (same space)
    surface(from, dir, meshName) {
      const ray = new THREE.Raycaster(V(...from).sub(at), V(...dir).normalize());
      const hits = [];
      source.updateMatrixWorld(true);
      source.traverse((o) => {
        if (!o.isSkinnedMesh || !o.material.name.includes(meshName)) return;
        const plain = new THREE.Mesh(o.geometry, new THREE.MeshBasicMaterial({ side: 2 }));
        plain.matrixWorld.copy(o.matrixWorld);
        plain.raycast(ray, hits);
      });
      hits.sort((a, b) => a.distance - b.distance);
      return hits[0] ? hits[0].point.add(at).toArray() : null;
    },
    // where the body is at rest, for createRig
    size: {
      L1: arms.l.L1, L2: arms.l.L2,
      shoulder: rest.upperarm_l.p.clone().add(at).toArray(), neck: rest.neck_01.p.clone().add(at).toArray(),
      waist: rest.spine_01.p.y + at.y, head: rest.head.p.clone().add(at).toArray(),
    },
  };
}

// What createRig moves when there is a real body instead of drawn parts.
export function ghostParts(THREE, group) {
  const O = () => new THREE.Object3D();
  const arm = () => {
    const a = { sleeve: { set() {} }, fore: O(), wrist: O(), glove: O(), curl: 0.2, taps: [0, 0, 0, 0] };
    a.hand = { set(_, taps) { for (let i = 0; i < 4; i++) a.taps[i] = taps[i]; } };
    return a;
  };
  return { group, torso: O(), chest: O(), head: O(), armL: arm(), armR: arm() };
}
