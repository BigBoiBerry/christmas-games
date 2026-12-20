// Small geometry helpers for Present Panic: merge many primitives into one mesh per material,
// and build InstancedMeshes from matrix lists. Keeps draw calls low.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function matrix(pos: [number, number, number], rot?: [number, number, number], scale?: number | [number, number, number]): THREE.Matrix4 {
  _e.set(rot?.[0] ?? 0, rot?.[1] ?? 0, rot?.[2] ?? 0);
  _q.setFromEuler(_e);
  if (typeof scale === 'number') _s.set(scale, scale, scale);
  else if (scale) _s.set(scale[0], scale[1], scale[2]);
  else _s.set(1, 1, 1);
  _v.set(pos[0], pos[1], pos[2]);
  return new THREE.Matrix4().compose(_v, _q, _s);
}

/** Collects primitives per material and merges them into one Mesh per material. */
export class MeshBatch {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4 = _m.identity()): this {
    let g = geo.clone();
    if (g.index) {
      const ni = g.toNonIndexed();
      g.dispose();
      g = ni;
    }
    g.applyMatrix4(m);
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
    return this;
  }

  box(mat: THREE.Material, size: [number, number, number], pos: [number, number, number], rot?: [number, number, number]) {
    return this.add(new THREE.BoxGeometry(size[0], size[1], size[2]), mat, matrix(pos, rot));
  }
  cyl(mat: THREE.Material, rTop: number, rBot: number, h: number, pos: [number, number, number], rot?: [number, number, number], seg = 10) {
    return this.add(new THREE.CylinderGeometry(rTop, rBot, h, seg), mat, matrix(pos, rot));
  }
  sphere(mat: THREE.Material, r: number, pos: [number, number, number], scale?: number | [number, number, number], seg = 12) {
    return this.add(new THREE.SphereGeometry(r, seg, Math.max(6, seg - 4)), mat, matrix(pos, undefined, scale));
  }

  build(parent: THREE.Object3D, opts: { cast?: boolean; receive?: boolean } = {}): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [mat, list] of this.parts) {
      const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !!opts.cast;
      mesh.receiveShadow = !!opts.receive;
      parent.add(mesh);
      out.push(mesh);
      if (list.length > 1) for (const g of list) g.dispose();
    }
    this.parts.clear();
    return out;
  }
}

export function instanced(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  matrices: THREE.Matrix4[],
  opts: { colors?: THREE.ColorRepresentation[]; cast?: boolean; receive?: boolean } = {},
): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, matrices.length));
  im.count = matrices.length;
  const c = new THREE.Color();
  matrices.forEach((m, i) => {
    im.setMatrixAt(i, m);
    if (opts.colors) im.setColorAt(i, c.set(opts.colors[i % opts.colors.length]));
  });
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.castShadow = !!opts.cast;
  im.receiveShadow = !!opts.receive;
  im.frustumCulled = false;
  parent.add(im);
  return im;
}

/** Cheap deterministic hash → 0..1 from a string. */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}
