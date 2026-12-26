import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSolid } from '../src/scene/solid.js';

test('the triangle grid finds the same walls a full raycast does', () => {
  let a = 7;
  const rnd = () => ((a = (a * 16807) % 2147483647) / 2147483647);
  const group = new THREE.Group();
  for (let i = 0; i < 40; i++) {
    const m = new THREE.Mesh(i % 2 ? new THREE.BoxGeometry(0.4, 0.5, 0.3) : new THREE.SphereGeometry(0.3, 14, 10), new THREE.MeshBasicMaterial());
    m.position.set(rnd() * 4 - 2, rnd() * 2.4, rnd() * 4 - 2);
    m.rotation.set(rnd() * 3, rnd() * 3, 0);
    group.add(m);
  }
  const box = new THREE.Box3(new THREE.Vector3(-3, -1, -3), new THREE.Vector3(3, 4, 3));
  const solid = createSolid(group, box), ray = new THREE.Raycaster(), n = new THREE.Vector3();
  let same = 0, hits = 0;
  for (let i = 0; i < 1500; i++) {
    const from = new THREE.Vector3(rnd() - 0.5, 1 + rnd() * 0.4, rnd() - 0.5), dir = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
    ray.set(from, dir); ray.near = 0.1; ray.far = 2;
    const full = ray.intersectObject(group, true)[0], got = solid.cast(from, dir, 0.1, 2, n);
    if (full) hits++;
    if (full ? Math.abs(full.distance - got) < 1e-3 : got === 0) same++;
  }
  assert.ok(hits > 300, `only ${hits} rays hit anything`);
  assert.ok(same / 1500 > 0.98, `agreed on ${same} of 1500`);
});
