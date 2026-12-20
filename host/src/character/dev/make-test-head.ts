// Writes a tiny procedural test head (.glb: origin at neck base, facing +Z, ~1 unit tall)
// to exercise the optional AvatarRef.headModelUrl path.
//   npx tsx host/src/character/dev/make-test-head.ts
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const parts: [THREE.BufferGeometry, string][] = [];
const add = (g: THREE.BufferGeometry, color: string, m: THREE.Matrix4) => {
  g = g.toNonIndexed();
  g.deleteAttribute('uv');
  g.applyMatrix4(m);
  parts.push([g, color]);
};
const at = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz));
add(new THREE.SphereGeometry(0.48, 32, 24), '#f2c4a4', at(0, 0.5, 0, 1, 1.02, 0.97));
add(new THREE.SphereGeometry(0.5, 32, 16, 0, Math.PI * 2, 0, 1.3), '#5a3a22', at(0, 0.52, -0.03, 1.03, 1.03, 1.03));
for (const s of [-1, 1]) {
  add(new THREE.SphereGeometry(0.075, 16, 12), '#ffffff', at(s * 0.17, 0.5, 0.42, 1, 1.15, 0.6));
  add(new THREE.SphereGeometry(0.045, 12, 10), '#1b1410', at(s * 0.17, 0.49, 0.46, 1, 1.1, 0.5));
  add(new THREE.SphereGeometry(0.09, 12, 10), '#eab08f', at(s * 0.48, 0.48, 0, 0.5, 1, 1));
}
add(new THREE.SphereGeometry(0.06, 12, 10), '#e79a82', at(0, 0.38, 0.47));
add(new THREE.TorusGeometry(0.11, 0.025, 8, 20, Math.PI), '#7a2030', at(0, 0.27, 0.41).multiply(new THREE.Matrix4().makeRotationZ(Math.PI)));

for (const [g, c] of parts) {
  const col = new THREE.Color(c);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([col.r, col.g, col.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}
const geo = mergeGeometries(parts.map((p) => p[0]))!;
const pos = geo.getAttribute('position').array as Float32Array;
const nrm = geo.getAttribute('normal').array as Float32Array;
const col = geo.getAttribute('color').array as Float32Array;
geo.computeBoundingBox();
const bb = geo.boundingBox!;
const bin = Buffer.concat([Buffer.from(pos.buffer), Buffer.from(nrm.buffer), Buffer.from(col.buffer)]);
const count = pos.length / 3;
const json = {
  asset: { version: '2.0', generator: 'christmas-games test head' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, name: 'head' }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, material: 0 }] }],
  materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.7 } }],
  buffers: [{ byteLength: bin.length }],
  bufferViews: [0, 1, 2].map((i) => ({ buffer: 0, byteOffset: i * count * 12, byteLength: count * 12, target: 34962 })),
  accessors: [
    { bufferView: 0, componentType: 5126, count, type: 'VEC3', min: bb.min.toArray(), max: bb.max.toArray() },
    { bufferView: 1, componentType: 5126, count, type: 'VEC3' },
    { bufferView: 2, componentType: 5126, count, type: 'VEC3' },
  ],
};
const pad = (b: Buffer, fill: number) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
const jb = pad(Buffer.from(JSON.stringify(json)), 0x20);
const bb2 = pad(bin, 0);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jb.length + 8 + bb2.length, 8);
const ch = (len: number, type: number) => {
  const b = Buffer.alloc(8);
  b.writeUInt32LE(len, 0);
  b.writeUInt32LE(type, 4);
  return b;
};
const out = resolve(import.meta.dirname, '../../../../assets/characters/test-faces/test-head.glb');
writeFileSync(out, Buffer.concat([header, ch(jb.length, 0x4e4f534a), jb, ch(bb2.length, 0x004e4942), bb2]));
console.log('wrote', out, (12 + 16 + jb.length + bb2.length) / 1024, 'KiB');
