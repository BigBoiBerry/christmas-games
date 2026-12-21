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

/** Norwegian wooden house, base at y=0, front (door/windows) toward +Z. Wall boards are tintable
 *  (color.a = 1: falu red / ochre / white per instance); trim, frames and snow stay white. */
function houseGeometry(): { body: THREE.BufferGeometry; windows: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [];
  const W = 7;
  const D = 5;
  const H = 3.4;
  parts.push(part(new THREE.BoxGeometry(W, 0.5, D + 0.2), '#77736e', T(0, 0.25, 0)));
  parts.push(part(new THREE.BoxGeometry(W, H, D), '#ffffff', T(0, 0.5 + H / 2, 0), 1));
  // vertical battens (reads as board cladding even from afar)
  for (let i = 1; i < 12; i++) {
    const x = -W / 2 + (i * W) / 12;
    for (const z of [D / 2 + 0.03, -D / 2 - 0.03]) parts.push(part(new THREE.BoxGeometry(0.1, H, 0.06), '#d8d8d8', T(x, 0.5 + H / 2, z), 1));
  }
  // white corner boards + eave boards
  for (const sx of [1, -1]) for (const sz of [1, -1]) parts.push(part(new THREE.BoxGeometry(0.28, H, 0.28), '#f4f1ea', T((sx * W) / 2, 0.5 + H / 2, (sz * D) / 2)));
  const top = 0.5 + H;
  // gable walls (tinted) + steep roof (dark eave edge, thick snow)
  const R = 2.3;
  const gab = new THREE.CylinderGeometry(1, 1, 1, 3, 1);
  gab.applyMatrix4(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
  gab.applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
  gab.applyMatrix4(new THREE.Matrix4().makeScale(W - 0.02, R / 1.5, D / Math.sqrt(3)));
  parts.push(part(gab, '#ffffff', T(0, top + R / 3, 0), 1));
  const a = Math.atan2(R, D / 2);
  const len = Math.hypot(D / 2, R) + 0.6;
  for (const s of [1, -1]) {
    const dir = new THREE.Vector3(0, -R, (s * D) / 2).normalize();
    const n = new THREE.Vector3(0, D / 2, s * R).normalize();
    const c = new THREE.Vector3(0, top + R / 2, (s * D) / 4).addScaledVector(dir, 0.3);
    const rot = new THREE.Matrix4().makeRotationX(s * a);
    const r1 = c.clone().addScaledVector(n, 0.1);
    parts.push(part(new THREE.BoxGeometry(W + 0.8, 0.2, len), '#3a2c26', new THREE.Matrix4().makeTranslation(r1.x, r1.y, r1.z).multiply(rot)));
    const r2 = c.clone().addScaledVector(n, 0.34).addScaledVector(dir, 0.05);
    parts.push(part(new THREE.BoxGeometry(W + 0.7, 0.3, len - 0.15), '#f3f7ff', new THREE.Matrix4().makeTranslation(r2.x, r2.y, r2.z).multiply(rot)));
  }
  parts.push(part(new THREE.BoxGeometry(0.8, 1.8, 0.8), '#eeeae2', T(1.9, top + R - 0.2, -0.6)));
  parts.push(part(new THREE.BoxGeometry(1.0, 0.25, 1.0), '#f3f7ff', T(1.9, top + R + 0.75, -0.6)));
  // door with white frame
  parts.push(part(new THREE.BoxGeometry(1.5, 2.4, 0.1), '#f4f1ea', T(0, 0.5 + 1.2, D / 2 + 0.06)));
  parts.push(part(new THREE.BoxGeometry(1.15, 2.15, 0.12), '#2f5649', T(0, 0.5 + 1.08, D / 2 + 0.08)));
  const w: THREE.BufferGeometry[] = [];
  const win = (x: number, y: number, z: number, ry: number, ww: number, wh: number) => {
    const m = new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(ry));
    const at = (g: THREE.BufferGeometry, ox: number, oy: number, oz: number) => g.applyMatrix4(new THREE.Matrix4().makeTranslation(ox, oy, oz)).applyMatrix4(m);
    parts.push(paint(strip(at(new THREE.BoxGeometry(ww + 0.3, wh + 0.3, 0.08), 0, 0, 0.0).toNonIndexed()), '#f4f1ea'));
    parts.push(paint(strip(at(new THREE.BoxGeometry(0.09, wh, 0.1), 0, 0, 0.08).toNonIndexed()), '#f4f1ea'));
    parts.push(paint(strip(at(new THREE.BoxGeometry(ww, 0.09, 0.1), 0, 0, 0.08).toNonIndexed()), '#f4f1ea'));
    w.push(paint(strip(at(new THREE.PlaneGeometry(ww, wh), 0, 0, 0.05)), '#ffffff'));
  };
  for (const x of [-2.3, 2.3]) win(x, 2.3, D / 2 + 0.02, 0, 1.1, 1.25);
  for (const x of [-1.9, 1.9]) win(x, 2.3, -D / 2 - 0.02, Math.PI, 1.0, 1.15);
  for (const sx of [1, -1]) {
    win((sx * W) / 2 + sx * 0.02, 2.3, 0, (sx * Math.PI) / 2, 1.0, 1.15);
    win((sx * W) / 2 + sx * 0.02, top + 0.8, 0, (sx * Math.PI) / 2, 0.7, 0.75);
  }
  return { body: mergeGeometries(parts)!, windows: mergeGeometries(w)! };
}

/** Bare winter birch, ~8 m (like the pines), white trunk with dark marks, snow on branches. */
export function birchGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.CylinderGeometry(0.16, 0.36, 7.2, 6), '#f1eee6', T(0, 3.6, 0)));
  for (const [y, s] of [
    [1.0, 0.36],
    [2.1, 0.31],
    [3.4, 0.27],
    [4.6, 0.22],
  ] as const)
    parts.push(part(new THREE.CylinderGeometry(s, s, 0.22, 6), '#2e2826', T(0, y, 0)));
  // thin upward branches; fine twigs at the tips give the purple-brown winter crown
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4;
    const y = 2.8 + i * 0.42;
    const L = 3.0 - i * 0.16;
    const g = new THREE.CylinderGeometry(0.03, 0.1, L, 4);
    g.translate(0, L / 2, 0);
    const m = new THREE.Matrix4().makeTranslation(0, y, 0).multiply(new THREE.Matrix4().makeRotationY(a)).multiply(new THREE.Matrix4().makeRotationZ(-0.55 + (i % 3) * 0.08));
    parts.push(part(g, i % 3 === 0 ? '#e9e4da' : '#5e4448', m));
    for (const [t, side] of [
      [0.55, 1],
      [0.8, -1],
    ] as const) {
      const tw = new THREE.CylinderGeometry(0.015, 0.04, L * 0.45, 3);
      tw.translate(0, L * 0.225, 0);
      const tm = m.clone().multiply(new THREE.Matrix4().makeTranslation(0, L * t, 0)).multiply(new THREE.Matrix4().makeRotationX(side * 0.6));
      parts.push(part(tw, '#6e5052', tm));
    }
    if (i % 2 === 0) {
      const sn = new THREE.BoxGeometry(0.2, L * 0.45, 0.1);
      sn.translate(0, L * 0.4, 0.07);
      parts.push(part(sn, '#f3f7ff', m.clone()));
    }
  }
  return mergeGeometries(parts)!;
}

/** Stave-church silhouette for the backdrop, ~16 m, front +Z. Dark tarred wood, snowy roofs. */
function churchGeometry(): { body: THREE.BufferGeometry; windows: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [];
  const wood = '#4a3022';
  const roof = '#2c1d14';
  const snow = '#f3f7ff';
  const prism = (w: number, d: number, r: number, c: string, m: THREE.Matrix4) => {
    const g = new THREE.CylinderGeometry(1, 1, 1, 3, 1);
    g.applyMatrix4(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
    g.applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
    g.applyMatrix4(new THREE.Matrix4().makeScale(w, r / 1.5, d / Math.sqrt(3)));
    g.translate(0, r / 3, 0);
    parts.push(part(g, c, m));
  };
  parts.push(part(new THREE.BoxGeometry(11, 2, 8), wood, T(0, 1, 0)));
  prism(11.6, 9.4, 1.2, snow, T(0, 2, 0));
  parts.push(part(new THREE.BoxGeometry(9, 4.5, 5.6), wood, T(0, 2.25, 0)));
  prism(9.8, 6.6, 4, roof, T(0, 4.5, 0));
  prism(9.6, 5.4, 3.4, snow, T(0, 5.3, 0));
  const tr = new THREE.Matrix4().makeTranslation(0, 4.5, 0).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2));
  parts.push(part(new THREE.BoxGeometry(6.6, 1.2, 4), wood, new THREE.Matrix4().makeTranslation(0, 3.9, 0).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2))));
  prism(6.8, 5, 3.2, roof, tr);
  let y = 8.6;
  for (const [sz, h] of [
    [3.0, 1.6],
    [2.2, 1.3],
  ] as const) {
    parts.push(part(new THREE.BoxGeometry(sz, h, sz), wood, T(0, y + h / 2, 0)));
    const c = new THREE.ConeGeometry(sz * 0.95, 1.1, 4, 1);
    c.rotateY(Math.PI / 4);
    parts.push(part(c, snow, T(0, y + h + 0.45, 0)));
    y += h + 0.6;
  }
  const sp = new THREE.ConeGeometry(1.1, 4.2, 4, 1);
  sp.rotateY(Math.PI / 4);
  parts.push(part(sp, roof, T(0, y + 2.1, 0)));
  // dragon heads at the nave gable ends
  for (const s of [1, -1]) {
    const d = new THREE.CylinderGeometry(0.08, 0.2, 2.2, 4);
    d.applyMatrix4(new THREE.Matrix4().makeRotationZ(-s * 0.6));
    parts.push(part(d, roof, T(s * 5.2, 9.2, 0)));
  }
  const w: THREE.BufferGeometry[] = [];
  for (const x of [-3, 0, 3]) w.push(paint(strip(new THREE.PlaneGeometry(0.7, 1.1).translate(x, 2.9, 2.82)), '#ffffff'));
  for (const x of [-0.5, 0.5]) w.push(paint(strip(new THREE.PlaneGeometry(0.35, 0.7).translate(x, 9.4, 1.11)), '#ffffff'));
  return { body: mergeGeometries(parts)!, windows: mergeGeometries(w)! };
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
  /** width/height factor (default 1). <1 = steep fjord walls */
  steep?: number;
  /** ring radius factor (default 1) */
  radiusScale?: number;
}

export function mountainRing(p: MountainParams): THREE.Mesh {
  const r = rng(p.seed);
  const haze = new THREE.Color(p.haze);
  const snow = new THREE.Color(p.snow);
  const L = new THREE.Vector3(-0.55, 0.6, 0.35).normalize(); // fake key light for facets
  const pos: number[] = [];
  const col: number[] = [];
  const layers = [
    { radius: 480 * (p.radiusScale ?? 1), count: Math.round(46 / Math.sqrt(p.steep ?? 1)), h: p.height * 1.15, col: new THREE.Color(p.far), haze: 0.36 },
    { radius: 380 * (p.radiusScale ?? 1), count: Math.round(38 / Math.sqrt(p.steep ?? 1)), h: p.height * 0.8, col: new THREE.Color(p.near), haze: 0.12 },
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
      const w = h * (0.95 + r() * 0.6) * (p.steep ?? 1);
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
  /** share of trees that are birches (0..1) */
  birches?: number;
  /** stave-church silhouettes around the play area, one per this many metres of perimeter (0 = none) */
  churchEvery?: number;
  /** fjord: open water out to `radius` m from the play-area centre, then a snowy shore `height` m
   *  above the env ground with `boathouses` red boathouses along it */
  shore?: { radius: number; height: number; boathouses: number; color?: THREE.ColorRepresentation };
}

interface Fixed {
  m: THREE.Matrix4;
  c: THREE.Color;
}

export class Scatter {
  readonly group = new THREE.Group();
  private pines: THREE.InstancedMesh;
  private birches: THREE.InstancedMesh | null = null;
  private houses: THREE.InstancedMesh | null = null;
  private windows: THREE.InstancedMesh | null = null;
  private churches: THREE.InstancedMesh | null = null;
  private churchWindows: THREE.InstancedMesh | null = null;
  private shore: THREE.Mesh | null = null;
  private fixedHouses: Fixed[] = [];
  private landmarks: THREE.Vector2[] = [];
  private lastCx = Infinity;
  private lastCz = Infinity;
  private exclude = new THREE.Box2(new THREE.Vector2(-1e-3, -1e-3), new THREE.Vector2(1e-3, 1e-3));
  private center = new THREE.Vector2();
  private groundY = 0;
  private mats: THREE.Material[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private density = 1;

  constructor(private p: ScatterParams) {
    const maxCells = Math.ceil(((Math.PI * p.radius * p.radius) / (p.cell * p.cell)) * 1.05);
    const mat = scatterMaterial();
    this.mats.push(mat);
    const wm = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.windowColor).multiplyScalar(p.windowGlow), vertexColors: false });
    this.mats.push(wm);
    const inst = (geo: THREE.BufferGeometry, m: THREE.Material, n: number, name: string, tint: boolean) => {
      const im = new THREE.InstancedMesh(geo, m, n);
      if (tint) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
      im.name = name;
      im.frustumCulled = false;
      im.count = 0;
      this.group.add(im);
      this.geos.push(geo);
      return im;
    };
    const np = Math.ceil(maxCells * Math.max(0.05, p.pines)) + 8;
    this.pines = inst(pineGeometry(p.snowyPines), mat, np, 'art:forest', true);
    if (p.birches) this.birches = inst(birchGeometry(), mat, Math.ceil(np * Math.min(1, p.birches * 1.3)) + 8, 'art:birches', true);
    if (p.houses > 0 || p.shore) {
      const { body, windows } = houseGeometry();
      const n = Math.ceil(maxCells * p.houses) + 8 + (p.shore?.boathouses ?? 0);
      this.houses = inst(body, mat, n, 'art:houses', true);
      this.windows = inst(windows, wm, n, 'art:windows', false);
    }
    if (p.churchEvery) {
      const { body, windows } = churchGeometry();
      this.churches = inst(body, mat, 8, 'art:churches', false);
      this.churchWindows = inst(windows, wm, 8, 'art:church-windows', false);
    }
  }

  setDensity(d: number) {
    this.density = d;
    this.lastCx = Infinity;
  }

  setExclusion(box: THREE.Box2, groundY: number) {
    this.exclude.copy(box);
    box.getCenter(this.center);
    this.groundY = groundY;
    this.lastCx = Infinity;
    this.placeFixed();
  }

  /** World-fixed set pieces around the play area: stave churches, fjord shore + boathouses. */
  private placeFixed() {
    const ctr = this.center;
    const half = this.exclude.getSize(new THREE.Vector2()).multiplyScalar(0.5);
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    const m = new THREE.Matrix4();
    const shore = this.p.shore;
    const baseY = this.groundY + (shore?.height ?? 0);
    this.landmarks = [];
    // churches: spaced along the perimeter of the play area grown by a margin
    if (this.churches && this.churchWindows && this.p.churchEvery) {
      const margin = shore ? Math.max(shore.radius - Math.hypot(half.x, half.y), 0) + 30 : 42;
      const hx = half.x + margin;
      const hz = half.y + margin;
      const per = 4 * (hx + hz);
      const n = Math.min(8, Math.max(2, Math.round(per / this.p.churchEvery)));
      let k = 0;
      for (let i = 0; i < n; i++) {
        // walk the rectangle perimeter
        let d = ((i + 0.37) / n) * per;
        let x = 0;
        let z = 0;
        if ((d -= 2 * hx) < 0) [x, z] = [hx + d, -hz];
        else if ((d -= 2 * hz) < 0) [x, z] = [hx, hz + d];
        else if ((d -= 2 * hx) < 0) [x, z] = [-hx - d, hz];
        else [x, z] = [-hx, -hz - (d - 2 * hz)];
        const wx = ctr.x + x;
        const wz = ctr.y + z;
        q.setFromAxisAngle(up, Math.atan2(ctr.x - wx, ctr.y - wz) + 0.5);
        const sc = 1.05 + hashCell(i, 3, 41) * 0.3;
        m.compose(new THREE.Vector3(wx, shore ? baseY : this.groundY, wz), q, new THREE.Vector3(sc, sc, sc));
        this.churches.setMatrixAt(k, m);
        this.churchWindows.setMatrixAt(k, m);
        this.landmarks.push(new THREE.Vector2(wx, wz));
        k++;
      }
      this.churches.count = this.churchWindows.count = k;
      this.churches.instanceMatrix.needsUpdate = true;
      this.churchWindows.instanceMatrix.needsUpdate = true;
    }
    // fjord shore ring + boathouses on it
    this.fixedHouses = [];
    if (shore) {
      if (!this.shore) {
        const R = shore.radius;
        const h = shore.height;
        const prof = [new THREE.Vector2(R - 9, -2), new THREE.Vector2(R - 5, h * 0.35), new THREE.Vector2(R - 2, h * 0.85), new THREE.Vector2(R, h), new THREE.Vector2(R + 40, h + 2), new THREE.Vector2(900, h + 30)];
        const geo = new THREE.LatheGeometry(prof, 72);
        const col = new THREE.Color(shore.color ?? '#eef3fb');
        const n = geo.attributes.position.count;
        const ca = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
          const y = geo.attributes.position.getY(i);
          // dark wet rocks at the waterline, snow above
          const c = y < h * 0.5 ? new THREE.Color('#3d4656').lerp(col, Math.max(0, y / (h * 0.5))) : col;
          ca.set([c.r, c.g, c.b, 0], i * 4);
        }
        geo.setAttribute('color', new THREE.BufferAttribute(ca, 4));
        geo.deleteAttribute('uv');
        const sm = scatterMaterial();
        sm.side = THREE.DoubleSide;
        this.mats.push(sm);
        this.shore = new THREE.Mesh(geo, sm);
        this.shore.name = 'art:shore';
        this.shore.receiveShadow = false;
        this.shore.frustumCulled = false;
        this.group.add(this.shore);
        this.geos.push(geo);
      }
      this.shore.position.set(ctr.x, this.groundY, ctr.y);
      const tints = ['#a3261c', '#a3261c', '#b8452a', '#8f2a1f', '#e8e2d4'];
      for (let i = 0; i < shore.boathouses; i++) {
        const a = (i / shore.boathouses) * Math.PI * 2 + hashCell(i, 7, 51) * 0.9;
        const r = shore.radius + 4 + hashCell(i, 9, 53) * 3;
        const wx = ctr.x + Math.cos(a) * r;
        const wz = ctr.y + Math.sin(a) * r;
        // gable end toward the water
        q.setFromAxisAngle(up, Math.atan2(ctr.x - wx, ctr.y - wz) + Math.PI / 2);
        const sc = 0.75 + hashCell(i, 11, 57) * 0.25;
        this.fixedHouses.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(wx, baseY, wz), q.clone(), new THREE.Vector3(sc * 1.15, sc, sc * 0.85)), c: new THREE.Color(tints[i % tints.length]) });
        this.landmarks.push(new THREE.Vector2(wx, wz));
      }
    }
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
    const shore = this.p.shore;
    const y0 = this.groundY + (shore?.height ?? 0);
    const birchShare = this.p.birches ?? 0;
    let np = 0;
    let nb = 0;
    let nh = 0;
    const pt = new THREE.Vector2();
    const ctr = this.exclude.getCenter(new THREE.Vector2());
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
        if (shore && pt.distanceTo(this.center) < shore.radius + 8) continue;
        let nearLandmark = false;
        for (const l of this.landmarks) if (l.distanceToSquared(pt) < 13 * 13) nearLandmark = true;
        if (nearLandmark) continue;
        const isHouse = this.houses && h0 < this.p.houses * this.density;
        if (isHouse) {
          if (nh >= this.houses!.instanceMatrix.count - this.fixedHouses.length) continue;
          if (this.exclude.distanceToPoint(pt) < 12) continue;
          // face roughly toward the play area
          const yaw = Math.atan2(ctr.x - x, ctr.y - z) + (hashCell(gx, gz, 4) - 0.5) * 0.8;
          q.setFromAxisAngle(up, yaw);
          const sc = 0.8 + hashCell(gx, gz, 5) * 0.35;
          s.set(sc * (0.85 + hashCell(gx, gz, 14) * 0.5), sc * (0.9 + hashCell(gx, gz, 6) * 0.25), sc);
          m.compose(v.set(x, y0, z), q, s);
          this.houses!.setMatrixAt(nh, m);
          this.windows!.setMatrixAt(nh, m);
          tint.set(this.p.wallTints[Math.floor(hashCell(gx, gz, 7) * this.p.wallTints.length)]);
          this.houses!.setColorAt(nh, tint);
          nh++;
        } else if (h0 < (this.p.houses + this.p.pines) * this.density || (this.p.houses === 0 && h0 < this.p.pines * this.density)) {
          const birch = this.birches && hashCell(gx, gz, 15) < birchShare;
          const im = birch ? this.birches! : this.pines;
          const n = birch ? nb : np;
          if (n >= im.instanceMatrix.count) continue;
          q.setFromAxisAngle(up, hashCell(gx, gz, 8) * 6.28);
          const sc = birch ? 0.75 + hashCell(gx, gz, 9) * 0.5 : 0.6 + hashCell(gx, gz, 9) * 0.7;
          s.set(sc, sc * (0.85 + hashCell(gx, gz, 10) * 0.4), sc);
          m.compose(v.set(x, y0, z), q, s);
          tint.setRGB(0.85 + hashCell(gx, gz, 11) * 0.3, 0.9 + hashCell(gx, gz, 12) * 0.2, 0.85 + hashCell(gx, gz, 13) * 0.3);
          im.setColorAt(n, tint);
          im.setMatrixAt(n, m);
          if (birch) nb++;
          else np++;
        }
      }
    if (this.houses && this.windows)
      for (const f of this.fixedHouses) {
        this.houses.setMatrixAt(nh, f.m);
        this.windows.setMatrixAt(nh, f.m);
        this.houses.setColorAt(nh, f.c);
        nh++;
      }
    for (const [im, n] of [
      [this.pines, np],
      [this.birches, nb],
      [this.houses, nh],
      [this.windows, nh],
    ] as const) {
      if (!im) continue;
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  setWindowGlow(color: THREE.ColorRepresentation, glow: number) {
    const wm = this.mats[1] as THREE.MeshBasicMaterial | undefined;
    if (wm) wm.color.set(color).multiplyScalar(glow);
  }

  dispose() {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    for (const o of this.group.children) (o as THREE.InstancedMesh).dispose?.();
  }
}
