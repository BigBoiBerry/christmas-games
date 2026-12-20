import * as THREE from 'three';
import type { RoundContext } from '../types';

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const sides = [-1, 1];
export const ink = 0x233044, spruce = 0x116165, cherry = 0xd32f49, cream = 0xffefc4;
export const gold = 0xffb63b, brass = 0xbf6732, berry = 0x8a2848, mint = 0x42ebbb;
export const halfPi = Math.PI / 2;

const cube = new THREE.BoxGeometry();
const peg = new THREE.CylinderGeometry(1, 1, 1, 16);
const ball = new THREE.SphereGeometry(1, 10, 7);
const local = new THREE.Object3D();
const vec = new THREE.Vector3();
const normal = new THREE.Matrix3();
const tint = new THREE.Color();

// Bake coloured components into one draw per moving toy or scenery bay. All geometry
// is built once, so there are no thousands of Object3D transforms to update per frame.
export class Parts {
  private positions: number[] = [];
  private normals: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];

  box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, ry = 0, rz = 0) {
    this.add(cube, color, x, y, z, w, h, d, 0, ry, rz);
  }

  drum(color: number, x: number, y: number, z: number, r: number, length: number, axis: 'x' | 'y' | 'z' = 'y') {
    this.add(peg, color, x, y, z, r, length, r, axis === 'z' ? halfPi : 0, 0, axis === 'x' ? halfPi : 0);
  }

  bead(color: number, x: number, y: number, z: number, r: number) {
    this.add(ball, color, x, y, z, r, r, r, 0, 0, 0);
  }

  private add(geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number,
    w: number, h: number, d: number, rx: number, ry: number, rz: number) {
    local.position.set(x, y, z);
    local.rotation.set(rx, ry, rz);
    local.scale.set(w, h, d);
    local.updateMatrix();
    normal.getNormalMatrix(local.matrix);
    tint.setHex(color);
    const start = this.positions.length / 3;
    const { position, normal: normals } = geo.attributes;
    for (let i = 0; i < position.count; i++) {
      vec.fromBufferAttribute(position, i).applyMatrix4(local.matrix);
      this.positions.push(vec.x, vec.y, vec.z);
      vec.fromBufferAttribute(normals, i).applyNormalMatrix(normal);
      this.normals.push(vec.x, vec.y, vec.z);
      this.colors.push(tint.r, tint.g, tint.b);
    }
    for (const i of geo.index!.array) this.indices.push(start + i);
  }

  mesh(material: THREE.Material, parent: THREE.Object3D) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setIndex(this.indices);
    const m = new THREE.Mesh(geo, material);
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }
}

export function present(p: Parts, x: number, y: number, z: number, size: number, color: number, ribbon: number) {
  p.box(color, x, y + size * 0.45, z, size, size * 0.9, size);
  p.box(color, x, y + size * 0.86, z, size * 1.05, size * 0.16, size * 1.05);
  p.box(ribbon, x, y + size * 0.48, z, size * 0.17, size * 0.96, size * 1.06);
  p.box(ribbon, x, y + size * 0.48, z, size * 1.06, size * 0.96, size * 0.17);
  for (const s of sides) p.box(ribbon, x + s * size * 0.12, y + size, z, size * 0.28, size * 0.12, size * 0.2, 0, s * 0.42);
}

export function factory(ctx: RoundContext) {
  const paint = ctx.art.material('red-plastic', { color: 0xffffff }).clone();
  paint.vertexColors = true;
  const lacquer = ctx.art.material('gold', { color: 0xffffff }).clone();
  lacquer.vertexColors = true;
  const bays = new Map<number, Parts>();
  const bay = (z: number) => {
    const n = Math.floor(-z / 32);
    if (!bays.has(n)) bays.set(n, new Parts());
    return bays.get(n)!;
  };
  const mesh = (parts: Parts, x: number, y: number, z: number, mat: THREE.Material = paint) => {
    const m = parts.mesh(mat, ctx.root);
    m.position.set(x, y, z);
    return m;
  };
  const stone = ctx.RAPIER.ColliderDesc;
  function deck(from: number, to: number, top = 0, width = 12, x = 0) {
    const z = -(from + to) / 2;
    const p = bay(z);
    p.box(0x6c3440, x, top - 0.63, z, width, 1.2, to - from);
    const count = Math.ceil((to - from) / 1.35);
    const step = (to - from) / count;
    const maple = [0xe3a265, 0xe9ac72, 0xf1b87d, 0xe9a369];
    for (let j = 0; j < count; j++) {
      const mid = -from - (j + 0.5) * step;
      p.box(maple[j % maple.length], x, top - 0.05, mid, width, 0.1, step - 0.021);
      for (const s of sides) p.drum(brass, x + s * (width / 2 - 0.43), top, mid, 0.06, 0.012);
    }
    for (const s of sides) {
      p.box(gold, x + s * (width / 2 - 0.15), top - 0.09, z, 0.3, 0.21, to - from);
      p.box(spruce, x + s * (width / 2 - 0.12), top - 0.4, z, 0.32, 0.56, to - from);
    }
    return ctx.physics.addStatic(stone.cuboid(width / 2, 0.6, (to - from) / 2), { position: V(x, top - 0.6, z) });
  }
  function rail(from: number, to: number, top = 0) {
    for (const s of sides) {
      const x = s * 6.08, z = -(from + to) / 2;
      const p = bay(z);
      p.drum(cherry, x, top + 0.54, z, 0.102, to - from, 'z');
      p.drum(cream, x, top + 0.23, z, 0.07, to - from, 'z');
      for (let i = from; i <= to; i += 3) {
        p.drum(spruce, x, top + 0.19, -i, 0.154, 0.91);
        p.drum(gold, x, top + 0.61, -i, 0.18, 0.12);
        p.bead(cream, x, top + 0.71, -i, 0.13);
      }
      ctx.physics.addStatic(stone.cuboid(0.12, 0.45, (to - from) / 2), { position: V(x, top + 0.2, z) });
    }
  }
  return {
    bay, deck, rail, mesh, paint, lacquer,
    bake() {
      for (const p of bays.values()) p.mesh(paint, ctx.root);
      bays.clear();
    },
    dispose() { paint.dispose(); lacquer.dispose(); },
  };
}

export type Factory = ReturnType<typeof factory>;
