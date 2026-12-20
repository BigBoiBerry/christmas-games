// Cheap distant scenery: mountain ring (camera-following, pre-hazed), ground disc (grid-snapped so
// its texture stays world-fixed), and world-fixed instanced pines / houses scattered on a grid
// around the camera, never inside the play area. ~6 draw calls total, no shadows.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const rng = (seed: number) => {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
};
const hashCell = (x: number, z: number, salt: number) => {
  let h = Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ Math.imul(salt, 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function paint(g: THREE.BufferGeometry, c: THREE.ColorRepresentation, tint = 0): THREE.BufferGeometry {
  const col = new THREE.Color(c);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b, tint], i * 4);
  g.setAttribute('color', new THREE.BufferAttribute(a, 4));
  return g.index ? g.toNonIndexed() : g;
}
const strip = (g: THREE.BufferGeometry) => {
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
  return g;
};
function part(g: THREE.BufferGeometry, c: THREE.ColorRepresentation, m: THREE.Matrix4, tint = 0) {
  g.applyMatrix4(m);
  return paint(strip(g.index ? g.toNonIndexed() : g), c, tint);
}
const T = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

/** Stylised snowy pine, ~8 m tall, base at y=0. */
export function pineGeometry(snow = 1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [part(new THREE.CylinderGeometry(0.35, 0.5, 1.6, 6), '#5a3a22', T(0, 0.8, 0))];
  const tiers = [
    [3.0, 3.2, 1.3],
    [2.3, 2.8, 3.2],
    [1.5, 2.4, 5.0],
  ];
  tiers.forEach(([r, h, y], i) => {
    parts.push(part(new THREE.ConeGeometry(r, h, 7), i === 0 ? '#1d5a3a' : '#22684a', T(0, y + h / 2, 0), 1));
    if (snow > 0) parts.push(part(new THREE.ConeGeometry(r * 0.62, h * 0.42, 7), '#f3f7ff', T(0, y + h * 0.79, 0)));
  });
  return mergeGeometries(parts)!;
}

/** Cosy house, base at y=0, front (door/windows) toward +Z. Walls are tintable (color.a = 1). */
function houseGeometry(): { body: THREE.BufferGeometry; windows: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.BoxGeometry(6, 3.6, 5), '#ffffff', T(0, 1.8, 0), 1));
  // gable roof: a triangular prism made from a 3-sided cylinder
  const roof = new THREE.CylinderGeometry(3.6, 3.6, 6.6, 3, 1);
  roof.applyMatrix4(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
  roof.applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2 + Math.PI));
  roof.applyMatrix4(new THREE.Matrix4().makeScale(1, 0.62, 0.9));
  parts.push(part(roof, '#f6f9ff', T(0, 4.6, 0)));
  parts.push(part(new THREE.BoxGeometry(0.8, 2.2, 0.8), '#8a4b3a', T(1.6, 5.8, -0.6)));
  parts.push(part(new THREE.BoxGeometry(1.0, 0.25, 1.0), '#f6f9ff', T(1.6, 6.95, -0.6)));
  parts.push(part(new THREE.BoxGeometry(1.2, 2.1, 0.15), '#6b3b22', T(0, 1.05, 2.52)));
  const body = mergeGeometries(parts)!;
  const w: THREE.BufferGeometry[] = [];
  for (const x of [-1.9, 1.9]) w.push(part(new THREE.PlaneGeometry(1.1, 1.2), '#ffffff', T(x, 2.0, 2.52)));
  for (const z of [-1.2, 1.2]) {
    const g = new THREE.PlaneGeometry(1.0, 1.1);
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2));
    w.push(part(g, '#ffffff', T(3.02, 2.0, z)));
    const g2 = new THREE.PlaneGeometry(1.0, 1.1);
    g2.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
    w.push(part(g2, '#ffffff', T(-3.02, 2.0, z)));
  }
  return { body, windows: mergeGeometries(w)! };
}

/** Lambert with vertex colours; instanceColor only tints vertices whose colour alpha is 1. */
function scatterMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace(
      '#include <color_vertex>',
      `#if defined( USE_COLOR_ALPHA )
        vColor = color;
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb = mix(vColor.rgb, vColor.rgb * instanceColor.rgb, color.a);
        #endif
        vColor.a = 1.0;
      #else
        #include <color_vertex>
      #endif`,
    );
  };
  m.customProgramCacheKey = () => 'art-scatter';
  return m;
}

// ---- mountains ------------------------------------------------------------------------------

export interface MountainParams {
  near: THREE.ColorRepresentation;
  far: THREE.ColorRepresentation;
  snow: THREE.ColorRepresentation;
  haze: THREE.ColorRepresentation;
  height: number;
  seed: number;
}

export function mountainRing(p: MountainParams): THREE.Mesh {
  const r = rng(p.seed);
  const haze = new THREE.Color(p.haze);
  const snow = new THREE.Color(p.snow);
  const L = new THREE.Vector3(-0.55, 0.6, 0.35).normalize(); // fake key light for facets
  const pos: number[] = [];
  const col: number[] = [];
  const layers = [
    { radius: 480, count: 46, h: p.height * 1.15, col: new THREE.Color(p.far), haze: 0.36 },
    { radius: 380, count: 38, h: p.height * 0.8, col: new THREE.Color(p.near), haze: 0.12 },
  ];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  for (const Ly of layers) {
    for (let i = 0; i < Ly.count; i++) {
      const ang = ((i + r() * 0.6) / Ly.count) * Math.PI * 2;
      const rad = Ly.radius + (r() - 0.5) * 50;
      const cx = Math.cos(ang) * rad;
      const cz = Math.sin(ang) * rad;
      const h = Ly.h * (0.35 + r() * 0.6);
      const w = h * (0.95 + r() * 0.6);
      const sides = 6 + Math.floor(r() * 3);
      const base = -40;
      // ring of base points + a jittered shoulder ring + apex
      const ring: THREE.Vector3[] = [];
      const shoulder: THREE.Vector3[] = [];
      const rot = r() * 6;
      for (let k = 0; k < sides; k++) {
        const t = rot + (k / sides) * Math.PI * 2;
        const rr = w * (0.8 + r() * 0.4);
        ring.push(new THREE.Vector3(cx + Math.cos(t) * rr, base, cz + Math.sin(t) * rr));
        const sr = rr * (0.42 + r() * 0.12);
        shoulder.push(new THREE.Vector3(cx + Math.cos(t + 0.2) * sr, h * (0.5 + r() * 0.12), cz + Math.sin(t + 0.2) * sr));
      }
      const apex = new THREE.Vector3(cx + (r() - 0.5) * w * 0.2, h, cz + (r() - 0.5) * w * 0.2);
      const tri = (p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3) => {
        a.copy(p0);
        b.copy(p1);
        c.copy(p2);
        n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
        if (n.dot(e1.set((a.x + b.x + c.x) / 3 - cx, 0, (a.z + b.z + c.z) / 3 - cz)) < 0) {
          // keep outward winding
          const t = b.clone();
          b.copy(c);
          c.copy(t);
          n.negate();
        }
        const lit = 0.62 + 0.38 * Math.max(0, n.dot(L));
        for (const v of [a, b, c]) {
          pos.push(v.x, v.y, v.z);
          const k = THREE.MathUtils.smoothstep(v.y, h * 0.56, h * 0.74);
          const cc = Ly.col.clone().lerp(snow, k).multiplyScalar(lit);
          const fade = THREE.MathUtils.clamp(1 - (v.y - base) / (h - base), 0, 1);
          cc.lerp(haze, Math.min(0.9, Ly.haze + fade * 0.3));
          col.push(cc.r, cc.g, cc.b);
        }
      };
      for (let k = 0; k < sides; k++) {
        const k2 = (k + 1) % sides;
        tri(ring[k], ring[k2], shoulder[k2]);
        tri(ring[k], shoulder[k2], shoulder[k]);
        tri(shoulder[k], shoulder[k2], apex);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'art:mountains';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1e5;
  return mesh;
}

// ---- scatter (pines / houses) -------------------------------------------------------------------

export interface ScatterParams {
  pines: number; // density 0..1 per cell
  houses: number;
  snowyPines: number;
  windowColor: THREE.ColorRepresentation;
  windowGlow: number;
  wallTints: THREE.ColorRepresentation[];
  radius: number;
  cell: number;
}

export class Scatter {
  readonly group = new THREE.Group();
  private pines: THREE.InstancedMesh;
  private houses: THREE.InstancedMesh | null = null;
  private windows: THREE.InstancedMesh | null = null;
  private lastCx = Infinity;
  private lastCz = Infinity;
  private exclude = new THREE.Box2(new THREE.Vector2(-1e-3, -1e-3), new THREE.Vector2(1e-3, 1e-3));
  private groundY = 0;
  private mats: THREE.Material[] = [];
  private density = 1;

  constructor(private p: ScatterParams) {
    const maxCells = Math.ceil(((Math.PI * p.radius * p.radius) / (p.cell * p.cell)) * 1.05);
    const mat = scatterMaterial();
    this.mats.push(mat);
    const np = Math.ceil(maxCells * Math.max(0.05, p.pines)) + 8;
    this.pines = new THREE.InstancedMesh(pineGeometry(p.snowyPines), mat, np);
    this.pines.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(np * 3).fill(1), 3);
    this.pines.name = 'art:forest';
    this.pines.frustumCulled = false;
    this.pines.count = 0;
    this.group.add(this.pines);
    if (p.houses > 0) {
      const { body, windows } = houseGeometry();
      const n = Math.ceil(maxCells * p.houses) + 8;
      this.houses = new THREE.InstancedMesh(body, mat, n);
      this.houses.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
      const wm = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.windowColor).multiplyScalar(p.windowGlow), vertexColors: false });
      this.mats.push(wm);
      this.windows = new THREE.InstancedMesh(windows, wm, n);
      for (const im of [this.houses, this.windows]) {
        im.frustumCulled = false;
        im.count = 0;
        this.group.add(im);
      }
      this.houses.name = 'art:houses';
      this.windows.name = 'art:windows';
    }
  }

  setDensity(d: number) {
    this.density = d;
    this.lastCx = Infinity;
  }

  setExclusion(box: THREE.Box2, groundY: number) {
    this.exclude.copy(box);
    this.groundY = groundY;
    this.lastCx = Infinity;
  }

  update(camera: THREE.Camera) {
    const c = this.p.cell;
    const cx = Math.round(camera.position.x / c);
    const cz = Math.round(camera.position.z / c);
    if (cx === this.lastCx && cz === this.lastCz) return;
    this.lastCx = cx;
    this.lastCz = cz;
    const R = Math.ceil(this.p.radius / c);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const v = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const tint = new THREE.Color();
    let np = 0;
    let nh = 0;
    const pt = new THREE.Vector2();
    for (let j = -R; j <= R; j++)
      for (let i = -R; i <= R; i++) {
        if (i * i + j * j > R * R) continue;
        const gx = cx + i;
        const gz = cz + j;
        const h0 = hashCell(gx, gz, 1);
        const x = (gx + (hashCell(gx, gz, 2) - 0.5) * 0.8) * c;
        const z = (gz + (hashCell(gx, gz, 3) - 0.5) * 0.8) * c;
        pt.set(x, z);
        if (this.exclude.distanceToPoint(pt) < 9) continue;
        const isHouse = this.houses && h0 < this.p.houses * this.density;
        if (isHouse) {
          if (nh >= this.houses!.instanceMatrix.count) continue;
          if (this.exclude.distanceToPoint(pt) < 12) continue;
          // face roughly toward the play area
          const ctr = this.exclude.getCenter(new THREE.Vector2());
          const yaw = Math.atan2(ctr.x - x, ctr.y - z) + (hashCell(gx, gz, 4) - 0.5) * 0.8;
          q.setFromAxisAngle(up, yaw);
          const sc = 0.85 + hashCell(gx, gz, 5) * 0.4;
          s.set(sc, sc * (0.9 + hashCell(gx, gz, 6) * 0.3), sc);
          m.compose(v.set(x, this.groundY, z), q, s);
          this.houses!.setMatrixAt(nh, m);
          this.windows!.setMatrixAt(nh, m);
          tint.set(this.p.wallTints[Math.floor(hashCell(gx, gz, 7) * this.p.wallTints.length)]);
          this.houses!.setColorAt(nh, tint);
          nh++;
        } else if (h0 < (this.p.houses + this.p.pines) * this.density || (this.p.houses === 0 && h0 < this.p.pines * this.density)) {
          if (np >= this.pines.instanceMatrix.count) continue;
          q.setFromAxisAngle(up, hashCell(gx, gz, 8) * 6.28);
          const sc = 0.6 + hashCell(gx, gz, 9) * 0.7;
          s.set(sc, sc * (0.85 + hashCell(gx, gz, 10) * 0.4), sc);
          m.compose(v.set(x, this.groundY, z), q, s);
          tint.setRGB(0.85 + hashCell(gx, gz, 11) * 0.3, 0.9 + hashCell(gx, gz, 12) * 0.2, 0.85 + hashCell(gx, gz, 13) * 0.3);
          this.pines.setColorAt(np, tint);
          this.pines.setMatrixAt(np++, m);
        }
      }
    this.pines.count = np;
    this.pines.instanceMatrix.needsUpdate = true;
    if (this.pines.instanceColor) this.pines.instanceColor.needsUpdate = true;
    if (this.houses && this.windows) {
      this.houses.count = this.windows.count = nh;
      this.houses.instanceMatrix.needsUpdate = true;
      this.windows.instanceMatrix.needsUpdate = true;
      if (this.houses.instanceColor) this.houses.instanceColor.needsUpdate = true;
    }
  }

  setWindowGlow(color: THREE.ColorRepresentation, glow: number) {
    const wm = this.mats[1] as THREE.MeshBasicMaterial | undefined;
    if (wm) wm.color.set(color).multiplyScalar(glow);
  }

  dispose() {
    this.pines.geometry.dispose();
    this.houses?.geometry.dispose();
    this.windows?.geometry.dispose();
    for (const m of this.mats) m.dispose();
    this.pines.dispose();
    this.houses?.dispose();
    this.windows?.dispose();
  }
}
