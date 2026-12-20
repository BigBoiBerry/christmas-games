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
    parts.push(part(new THREE.ConeGeometry(r, h, 7), i === 0 ? '#1d5a3a' : '#22684a', T(0, y + h / 2, 0)));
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
  const layers = [
    { radius: 470, h: p.height * 1.25, col: p.far, haze: 0.55, seg: 140 },
    { radius: 380, h: p.height, col: p.near, haze: 0.3, seg: 120 },
  ];
  const pos: number[] = [];
  const col: number[] = [];
  const haze = new THREE.Color(p.haze);
  const snow = new THREE.Color(p.snow);
  for (const L of layers) {
    const base = new THREE.Color(L.col);
    const peaks: number[] = [];
    const ph = [r() * 10, r() * 10, r() * 10];
    for (let i = 0; i <= L.seg; i++) {
      const a = (i / L.seg) * Math.PI * 2;
      let h = 0.45 + 0.3 * Math.sin(a * 3 + ph[0]) + 0.2 * Math.sin(a * 7 + ph[1]) + 0.12 * Math.sin(a * 17 + ph[2]);
      h += (r() - 0.5) * 0.18;
      peaks.push(Math.max(0.12, h) * L.h);
    }
    for (let i = 0; i < L.seg; i++) {
      const a0 = (i / L.seg) * Math.PI * 2;
      const a1 = ((i + 1) / L.seg) * Math.PI * 2;
      const x0 = Math.cos(a0) * L.radius;
      const z0 = Math.sin(a0) * L.radius;
      const x1 = Math.cos(a1) * L.radius;
      const z1 = Math.sin(a1) * L.radius;
      const h0 = peaks[i];
      const h1 = peaks[i + 1];
      const bot = -60;
      // two triangles base->ridge, plus a "snow line" split for colour
      const snowLine = L.h * 0.55;
      const c = (y: number) => {
        const k = THREE.MathUtils.smoothstep(y, snowLine - 8, snowLine + 6);
        const cc = base.clone().lerp(snow, k * 0.85);
        const fade = THREE.MathUtils.clamp(1 - (y - bot) / (L.h - bot), 0, 1); // haze near the foot
        return cc.lerp(haze, L.haze + fade * 0.35);
      };
      // lit / shadow side of each slope (fake key light from the left)
      const shade = 1 + THREE.MathUtils.clamp((h1 - h0) / 6, -1, 1) * 0.16;
      const push = (x: number, y: number, z: number) => {
        pos.push(x, y, z);
        const cc = c(y).multiplyScalar(shade);
        col.push(cc.r, cc.g, cc.b);
      };
      const m0 = Math.min(h0, snowLine);
      const m1 = Math.min(h1, snowLine);
      push(x0, bot, z0); push(x1, bot, z1); push(x1, m1, z1);
      push(x0, bot, z0); push(x1, m1, z1); push(x0, m0, z0);
      push(x0, m0, z0); push(x1, m1, z1); push(x1, h1, z1);
      push(x0, m0, z0); push(x1, h1, z1); push(x0, h0, z0);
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
    this.pines = new THREE.InstancedMesh(pineGeometry(p.snowyPines), mat, Math.ceil(maxCells * Math.max(0.05, p.pines)) + 8);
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
          this.pines.setMatrixAt(np++, m);
        }
      }
    this.pines.count = np;
    this.pines.instanceMatrix.needsUpdate = true;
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
