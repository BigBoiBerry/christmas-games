// Procedural models for Present Panic: wrapped present, sleigh with reindeer, team sack.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ArtKit } from '../../art/types';
import { MeshBatch, matrix } from './util';

/** Unit-cube present: geometry group 0 = wrapping, group 1 = ribbon + bow. */
export function makePresentGeometry(): THREE.BufferGeometry {
  const body = new THREE.BoxGeometry(1, 1, 1);
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, m: THREE.Matrix4) => {
    g.applyMatrix4(m);
    parts.push(g);
  };
  add(new THREE.BoxGeometry(0.2, 1.03, 1.03), matrix([0, 0, 0]));
  add(new THREE.BoxGeometry(1.03, 1.03, 0.2), matrix([0, 0, 0]));
  // Bow: two loops + knot on top.
  add(new THREE.SphereGeometry(0.16, 8, 6), matrix([-0.17, 0.58, 0], [0, 0, 0.5], [1.4, 0.8, 0.7]));
  add(new THREE.SphereGeometry(0.16, 8, 6), matrix([0.17, 0.58, 0], [0, 0, -0.5], [1.4, 0.8, 0.7]));
  add(new THREE.SphereGeometry(0.1, 8, 6), matrix([0, 0.55, 0]));
  const ribbon = mergeGeometries(parts, false)!;
  parts.forEach((g) => g.dispose());
  const merged = mergeGeometries([body, ribbon], true)!;
  body.dispose();
  ribbon.dispose();
  return merged;
}

export interface SleighModel {
  group: THREE.Group;
}

/** Sleigh + 2 reindeer pairs, local +X = forward. About 8 m long before scaling. */
export function makeSleigh(art: ArtKit, wraps: THREE.Material[]): SleighModel {
  const red = art.material('felt-red', { color: '#d62839' });
  const gold = art.material('gold');
  const brown = art.material('wood', { color: '#8a5a34' });
  const dark = art.material('dark-wood');
  const nose = art.material('glow-warm', { color: '#ff3b3b' });
  const green = art.material('felt-green');
  const b = new MeshBatch();
  // sleigh body
  b.box(red, [2.6, 0.7, 1.2], [0, 0.65, 0]);
  b.box(red, [0.35, 1.0, 1.2], [-1.2, 1.1, 0]);
  b.add(new THREE.CylinderGeometry(0.6, 0.6, 1.2, 12, 1, false, 0, Math.PI), red, matrix([1.3, 1.0, 0], [Math.PI / 2, 0, Math.PI / 2], [1, 1, 1]));
  b.box(gold, [2.9, 0.08, 1.26], [0, 0.99, 0]);
  for (const z of [-0.62, 0.62]) {
    b.box(gold, [3.2, 0.12, 0.12], [0, 0.1, z]);
    b.cyl(gold, 0.09, 0.09, 0.6, [1.75, 0.38, z], [0, 0, 0.9], 6);
    for (const x of [-0.8, 0.8]) b.box(gold, [0.1, 0.5, 0.1], [x, 0.38, z]);
  }
  b.sphere(green, 0.8, [-0.5, 1.5, 0], [1.1, 0.9, 1], 12);
  b.sphere(gold, 0.18, [-0.5, 2.25, 0], 1, 8);
  // reindeer
  const deer = (x: number, z: number) => {
    b.box(brown, [1.1, 0.5, 0.45], [x, 1.1, z]);
    b.box(brown, [0.28, 0.55, 0.28], [x + 0.65, 1.45, z], [0, 0, -0.5]);
    b.box(brown, [0.5, 0.3, 0.3], [x + 0.95, 1.65, z]);
    b.sphere(nose, 0.11, [x + 1.24, 1.66, z], 1, 8);
    for (const dz of [-0.14, 0.14]) {
      b.cyl(dark, 0.025, 0.04, 0.55, [x + 0.8, 2.0, z + dz * 2], [dz * 3, 0, 0.3], 5);
      b.cyl(dark, 0.02, 0.03, 0.3, [x + 0.95, 2.2, z + dz * 3], [dz * 4, 0, -0.6], 5);
    }
    for (const lx of [-0.4, 0.4])
      for (const lz of [-0.15, 0.15]) b.cyl(brown, 0.05, 0.05, 0.55, [x + lx, 0.75, z + lz], [0, 0, lx > 0 ? -0.7 : 0.7], 5);
  };
  for (const [x, z] of [[3.2, -0.45], [3.2, 0.45], [5.0, -0.45], [5.0, 0.45]]) deer(x, z);
  b.box(dark, [3.6, 0.04, 0.04], [3.4, 1.05, 0.0]);
  // gifts in the back
  const group = new THREE.Group();
  b.build(group, { cast: true });
  const giftGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  [[-1.0, 1.2, 0.45], [-0.55, 1.25, -0.5], [-0.15, 1.15, 0.4]].forEach(([x, y, z], i) => {
    const m = new THREE.Mesh(giftGeo, wraps[i % wraps.length]);
    m.position.set(x, y + 0.2, z);
    m.rotation.y = i;
    group.add(m);
  });
  // lantern at the back
  const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), art.material('glow-warm'));
  lantern.position.set(-1.45, 1.75, 0);
  group.add(lantern);
  return { group };
}

export interface SackModel {
  group: THREE.Group;
  /** Squash-and-stretch pivot (scaled on delivery). */
  body: THREE.Group;
}

/** Giant gift sack in the team colour, gold-tied, with a dark open mouth on top. */
export function makeSack(art: ArtKit, color: string): SackModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const cloth = art.material('felt-red', { color });
  const darker = art.material('felt-red', { color: new THREE.Color(color).multiplyScalar(0.45) });
  const gold = art.material('gold');
  const b = new MeshBatch();
  // Lathe profile: wide belly, tapering neck, flared lip.
  const prof = [
    [0.0, 0.0], [0.85, 0.02], [1.12, 0.45], [1.15, 0.95], [0.98, 1.45], [0.72, 1.78], [0.6, 1.95], [0.78, 2.15], [0.72, 2.2], [0.5, 2.0],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  b.add(new THREE.LatheGeometry(prof, 20), cloth);
  b.add(new THREE.TorusGeometry(0.62, 0.09, 8, 20), gold, matrix([0, 1.82, 0], [Math.PI / 2, 0, 0]));
  b.add(new THREE.CylinderGeometry(0.62, 0.55, 0.05, 16), darker, matrix([0, 2.0, 0]));
  // little star patch
  b.add(new THREE.OctahedronGeometry(0.3, 0), gold, matrix([0, 0.95, 1.1], undefined, [1, 1, 0.2]));
  b.build(body, { cast: true, receive: true });
  return { group, body };
}
