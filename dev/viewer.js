// Model viewer: /dev/?view=conductor|passengers|gun|items|shells|tickets  (&anim=aim&mood=angry&ui=0&manual=1)
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createConductor, ANIMS } from '../src/scene/conductor.js';
import { createPassenger } from '../src/scene/passenger.js';
import { createShotgun, createShell, createItem, createTickets } from '../src/scene/props.js';

const q = new URLSearchParams(location.search);
const view = q.get('view') || 'conductor';
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x07080b);
const camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.02, 30);

// lit like the dining car: one warm lamp over the table, cold window light, red emergency glow
const lamp = new THREE.SpotLight(0xffd29a, 9, 6, 0.95, 0.7, 1.6);
lamp.position.set(0.1, 2.35, 0.15);
lamp.target.position.set(0, 0.8, -0.45);
lamp.castShadow = true;
lamp.shadow.mapSize.set(1024, 1024);
lamp.shadow.bias = -0.0004;
scene.add(lamp, lamp.target, new THREE.HemisphereLight(0x39465a, 0x140c0a, 0.9));
const red = new THREE.PointLight(0xd8382b, 1.6, 5, 1.8); red.position.set(-1.5, 1.6, -1.2);
const cold = new THREE.DirectionalLight(0x8fb4d8, 0.7); cold.position.set(2, 1.6, -1);
scene.add(red, cold);

const add = (o, x, y, z, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; scene.add(o); return o; };
const slab = (w, h, d, color, x, y, z) => { const m = add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.75 })), x, y, z); m.receiveShadow = true; return m; };
slab(8, 4, 0.1, 0x1a1214, 0, 1.5, -1.9);

const actors = [];
let gun = null, cam = [0, 1.66, 1.58], look = [0, 0.96, -0.34];
const table = () => slab(1.2, 0.05, 1.05, 0x3a2418, 0, 0.735, 0.03);
if (view === 'conductor') {
  table();
  const c = createConductor(THREE, { standing: q.get("standing") === "1" }); add(c.group, 0, 0, -0.75); actors.push(c);
} else if (view === 'passengers') {
  table();
  const all = [0, 1, 2, 3].map((v) => createPassenger(THREE, { variant: v }));
  const only = q.get("v"); all.forEach((a, i) => { if (only === null) add(a.group, (i - 1.5) * 0.66, 0, -0.75, (1.5 - i) * 0.1); else if (i === +only) add(a.group, 0, 0, -0.72); });
  actors.push(...(only === null ? all : [all[+only]]));
} else if (view === 'gun') {
  gun = createShotgun(THREE); add(gun, -0.15, 1, 0, Math.PI / 2);
  cam = [0.05, 1.18, 0.85]; look = [0, 1.0, 0];
} else if (view === 'items') {
  slab(2, 0.05, 1, 0x3a2418, 0, 0.735, 0);
  ['fork', 'timetable', 'brake', 'thermos', 'coal', 'points', 'badge', 'whistle'].forEach((id, i) => add(createItem(THREE, id), (i % 4 - 1.5) * 0.22, 0.76, i < 4 ? -0.11 : 0.14));
  cam = [0, 1.33, 0.72]; look = [0, 0.8, 0];
} else {
  slab(2, 0.05, 1, 0x3a2418, 0, 0.735, 0);
  if (view === 'shells') {
    ['live', 'blank', 'hidden'].forEach((k, i) => {
      add(createShell(THREE, k), (i - 1) * 0.08, 0.76, 0);
      const flat = createShell(THREE, k); add(flat, (i - 1) * 0.11, 0.782, 0.09); flat.rotation.z = Math.PI / 2;
    });
    cam = [0, 1.01, 0.37]; look = [0, 0.78, 0.02];
  } else {
    const t = createTickets(THREE, 5); add(t, -0.2, 0.76, 0); t.userData.setLives(3);
    const u = createTickets(THREE, 3); add(u, 0.2, 0.76, 0);
    window.tickets = t;
    cam = [0, 1.0, 0.75]; look = [0, 0.8, 0];
  }
}
if (q.get('cam')) cam = q.get('cam').split(',').map(Number);
if (q.get('look')) look = q.get('look').split(',').map(Number);
camera.position.set(...cam);
camera.lookAt(...look);
camera.fov = Number(q.get('fov') || 46);
camera.updateProjectionMatrix();

const target = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, target);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.36, 0.5, 0.93));
composer.addPass(new OutputPass());

let time = 0, last = performance.now();
const manual = q.get('manual') === '1';
const step = (dt) => { time += dt; for (const a of actors) a.update(dt, time); };
function draw() { composer.render(); }
window.advance = (sec) => { for (let i = 0; i < Math.round(sec * 60); i++) step(1 / 60); draw(); };
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!manual) step(dt);
  draw();
}
requestAnimationFrame(frame);

window.play = (n) => actors.map((a) => a.play(n));
window.mood = (m) => actors.forEach((a) => a.setMood(m));
window.hold = () => {
  if (!actors.length) return;
  gun ??= createShotgun(THREE);
  actors[0].handAnchor.add(gun);
  gun.position.set(0, 0, 0); gun.rotation.set(0, 0, 0);
  return gun;
};
window.gun = () => gun;
window.actors = actors;
// renderer.info for one model alone (no shadow pass, no post)
window.stats = () => {
  const out = [];
  const roots = scene.children.filter((o) => o.isGroup);
  renderer.shadowMap.autoUpdate = false;
  for (const r of roots) {
    let tris = 0, calls = 0;
    r.traverseVisible((o) => { if (o.isMesh || o.isSprite) { calls++; const g = o.geometry; if (o.isMesh) tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
    out.push({ name: r.name || r.userData.id || r.userData.kind || 'group', tris: Math.round(tris), calls });
  }
  return out;
};
if (q.get('mood')) window.mood(q.get('mood'));
if (q.get('anim')) window.play(q.get('anim'));
if (q.get('ui') !== '0' && actors.length) {
  const ui = document.getElementById('ui');
  const button = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; ui.append(b); };
  ANIMS.forEach((n) => button(n, () => window.play(n)));
  ['calm', 'pleased', 'wary', 'angry'].forEach((m) => button(m, () => window.mood(m)));
  button('hold gun', () => window.hold());
  button('cycle', () => gun?.userData.cycle());
  button('flash', () => gun?.userData.flash());
}
window.ready = true;
