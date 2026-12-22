// The ice field: a big frozen lake broken into organic, irregular ice floes. TOUCH-TO-FALL: a
// floe a player stands on starts to give way and goes under FALL_DELAY seconds after first
// contact; it never refreezes, so the field only shrinks. Floe sites are blue-noise scattered (spacing drifts slowly across the lake so floe
// sizes vary ~1.5-3 m), each site's Voronoi cell is inset by a thin, uneven water seam and has
// its corners chamfered, and a few isolated sites are left out as open-water leads.
//
// Rendering: all floes live in ONE merged, dynamic mesh (vertex colours + per-frame CPU
// transforms for bob/wobble/sink) plus one InstancedMesh of crack decals: 2 draw calls.
// Physics: one static convex-hull collider per floe, built from the floe's full Voronoi patch
// (clipped to the lake and island foot) extruded to slab thickness, so the thin visual seams
// stay walkable; a sunk/melted floe just disables its collider with setEnabled().
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsHelpers, PlayerHandle } from '../types';

export const LAKE_R = 16; // nominal lake radius (shore ring starts at LAKE_R + 1)
export const WATER_Y = -2.6;
export const TILE_TOP = 0;
export const TILE_THICK = 0.34;

const OUTER_R = LAKE_R - 0.05; // floes stay inside this radius
const SEP_MIN = 0.86; // site separation range: small (tight) .. large (roomy) regions of the lake
const SEP_MAX = 1.3;
const SITE_DROP = 0.07; // sites removed so some cells stay open-water leads
const MIN_AREA = 0.55; // floes smaller than this (m^2) are left as open water
const MIN_INR = 0.26; // ...or narrower than this (inradius, m)
const ADJ_GAP = 2.1; // floes whose outlines are within this distance are jump neighbours

export const FALL_DELAY = 1.3; // default fuse (s) and base of the squeeze's fuse (was 1.1); the round passes the live fuse (2.4 -> 1.6 s) to contact()
const SINK_TIME = 0.9; // seconds to drop under the water
const SINK_DEPTH = 3.1; // below the water plane, so it is hidden
const STAGE2 = 0.5; // second warning stage (louder creak)
const PANIC_PER_BOT = 28; // bots start slipping more when fewer than this many free floes per player remain
const SLIP_BASE = 0.008; // chance per fresh floe that a bot dawdles one beat too long: 0.8%..3% depending on the bot
const SLIP_SPAN = 0.022;
const SLIP_FROM = 5; // bots start making mistakes this many seconds into the round...
const SLIP_RAMP = 8; // ...reaching full rate after this many more
const SLIP_PANIC = 5; // ...up to (1 + this) x the base slip chance when ice per player runs short

export type TileState = 'solid' | 'sinking' | 'gone';

export interface Tile {
  readonly i: number;
  readonly cx: number;
  readonly cz: number;
  /** Distance of the floe centre from the lake centre. */
  readonly dist: number;
  /** Per-tile decal / texture rotation (radians). */
  readonly yaw: number;
  /** Small per-floe random value for wobble phase and scoring jitter. */
  readonly seed: number;
  /** Vertex range of this floe inside the merged ice mesh (first vertex, vertex count). */
  readonly vStart: number;
  readonly vCount: number;
  /** Distance from centre to the closest outline edge (crack decal fits inside this). */
  readonly inradius: number;
  /** Furthest outline vertex from the centre. */
  readonly radius: number;
  /** Convex visible outline in world XZ: [x0,z0,x1,z1,...], CCW. */
  readonly poly: Float32Array;
  /** Walkable/support footprint (Voronoi patch clipped to lake & moat): [x0,z0,...], CCW. */
  readonly footprint: Float32Array;
  /** Indices of floes whose outlines are within ADJ_GAP (jump neighbours). */
  readonly neighbors: number[];
  state: TileState;
  /** 0 = untouched. Once touched it runs 0..1 over FALL_DELAY seconds, then the floe sinks. */
  damage: number;
  /** Has anybody touched it yet? (a touched floe is doomed) */
  touched: boolean;
  /** Seconds-to-fall multiplier chosen at first touch (>1 = a short start grace). */
  fallTime: number;
  /** State timer in seconds. */
  t: number;
  /** Vertices already rewritten in their final (sunk) pose. */
  settled: boolean;
  /** Visual vertical offset of the tile top face. */
  y: number;
  /** Players currently standing on it (refreshed every step). */
  occupants: number;
  /** Last announced crack stage, so sound/rumble fire once per stage. */
  stage: number;
}

export interface TileEvent {
  type: 'crack' | 'sink';
  tile: Tile;
}

export interface IceFieldDeps {
  RAPIER: typeof RAPIER;
  physics: PhysicsHelpers;
  root: THREE.Group;
  rng: () => number;
  /** Ice material from the art kit (tinted per instance). */
  iceMaterial: THREE.Material;
  crackTexture: THREE.Texture;
}

interface P {
  x: number;
  z: number;
}

const _c = new THREE.Color();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _e = new THREE.Euler();

const hash = (s: string) => {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};
/** Well-mixed 0..1 value from a string and an index (deterministic per bot and floe). */
const mix01 = (s: string, n: number) => {
  let h = (hash(s) ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const easeIn = (t: number) => t * t;
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);

// ---- planar polygon helpers ------------------------------------------------------------------

function signedArea(poly: P[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p.x * q.z - q.x * p.z;
  }
  return a / 2;
}

/** Clip a convex polygon to the half-plane (x - mx)*dx + (z - mz)*dz <= 0. */
function clipHalfPlane(poly: P[], mx: number, mz: number, dx: number, dz: number): P[] {
  const out: P[] = [];
  const n = poly.length;
  if (!n) return out;
  let a = poly[n - 1];
  let da = (a.x - mx) * dx + (a.z - mz) * dz;
  for (let i = 0; i < n; i++) {
    const b = poly[i];
    const db = (b.x - mx) * dx + (b.z - mz) * dz;
    const inA = da <= 0;
    const inB = db <= 0;
    if (inA !== inB) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
    if (inB) out.push({ x: b.x, z: b.z });
    a = b;
    da = db;
  }
  return out;
}

/** Clip a convex polygon to the half-plane nx*x + nz*z <= lim. */
function clipAxis(poly: P[], nx: number, nz: number, lim: number): P[] {
  const out: P[] = [];
  const n = poly.length;
  if (!n) return out;
  let a = poly[n - 1];
  let da = nx * a.x + nz * a.z - lim;
  for (let i = 0; i < n; i++) {
    const b = poly[i];
    const db = nx * b.x + nz * b.z - lim;
    const inA = da <= 0;
    const inB = db <= 0;
    if (inA !== inB) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
    if (inB) out.push({ x: b.x, z: b.z });
    a = b;
    da = db;
  }
  return out;
}

/** Clip a convex cell to the circular lake rim and carve it away from the island moat. */
function clipFootprint(cell: P[], outerR: number, innerR: number): P[] {
  let p = cell;
  for (let k = 0; k < 24 && p.length >= 3; k++) {
    const a = (k / 24) * Math.PI * 2;
    p = clipAxis(p, Math.cos(a), Math.sin(a), outerR);
  }
  for (let iter = 0; iter < 4 && p.length >= 3; iter++) {
    // Closest edge point to the origin.
    let bestD = Infinity;
    let bx = 0;
    let bz = 0;
    for (let i = 0; i < p.length; i++) {
      const a = p[i];
      const b = p[(i + 1) % p.length];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const l2 = ex * ex + ez * ez || 1;
      let t = -(a.x * ex + a.z * ez) / l2;
      t = Math.max(0, Math.min(1, t));
      const qx = a.x + ex * t;
      const qz = a.z + ez * t;
      const d = Math.hypot(qx, qz);
      if (d < bestD) {
        bestD = d;
        bx = qx;
        bz = qz;
      }
    }
    if (bestD >= innerR - 1e-4) break;
    if (bestD < 1e-4) {
      p = cell;
      break;
    }
    const ux = bx / bestD;
    const uz = bz / bestD;
    // Keep the side away from the island: ux*x + uz*z >= innerR.
    p = clipAxis(p, -ux, -uz, -innerR);
  }
  return p;
}

/** Voronoi cell of site `idx`, as a convex CCW polygon. */
function voronoiCell(sites: P[], idx: number): P[] {
  const me = sites[idx];
  let cell: P[] = [
    { x: -50, z: -50 },
    { x: 50, z: -50 },
    { x: 50, z: 50 },
    { x: -50, z: 50 },
  ];
  for (let j = 0; j < sites.length; j++) {
    if (j === idx) continue;
    const o = sites[j];
    const dx = o.x - me.x;
    const dz = o.z - me.z;
    const mx = (me.x + o.x) / 2;
    const mz = (me.z + o.z) / 2;
    cell = clipHalfPlane(cell, mx, mz, dx, dz);
    if (cell.length < 3) break;
  }
  return cell;
}

function segSegDist2(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): number {
  const ptSeg = (px: number, pz: number, sx: number, sz: number, ex: number, ez: number) => {
    const ex1 = ex - sx;
    const ez1 = ez - sz;
    const l2 = ex1 * ex1 + ez1 * ez1;
    let t = l2 > 1e-12 ? ((px - sx) * ex1 + (pz - sz) * ez1) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const qx = sx + ex1 * t;
    const qz = sz + ez1 * t;
    const ddx = px - qx;
    const ddz = pz - qz;
    return ddx * ddx + ddz * ddz;
  };
  // Intersect check via orientation.
  const cross = (ox: number, oz: number, px: number, pz: number, qx: number, qz: number) =>
    (px - ox) * (qz - oz) - (pz - oz) * (qx - ox);
  const d1 = cross(ax, az, bx, bz, cx, cz);
  const d2 = cross(ax, az, bx, bz, dx, dz);
  const d3 = cross(cx, cz, dx, dz, ax, az);
  const d4 = cross(cx, cz, dx, dz, bx, bz);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(
    ptSeg(ax, az, cx, cz, dx, dz),
    ptSeg(bx, bz, cx, cz, dx, dz),
    ptSeg(cx, cz, ax, az, bx, bz),
    ptSeg(dx, dz, ax, az, bx, bz),
  );
}

function polyDistance(a: Float32Array, b: Float32Array): number {
  const na = a.length >> 1;
  const nb = b.length >> 1;
  let best = Infinity;
  for (let i = 0; i < na; i++) {
    const j = (i + 1) % na;
    const ax = a[i * 2];
    const az = a[i * 2 + 1];
    const bx = a[j * 2];
    const bz = a[j * 2 + 1];
    for (let k = 0; k < nb; k++) {
      const l = (k + 1) % nb;
      const d2 = segSegDist2(ax, az, bx, bz, b[k * 2], b[k * 2 + 1], b[l * 2], b[l * 2 + 1]);
      if (d2 < best) best = d2;
    }
  }
  return Math.sqrt(best);
}

/** Inset a convex CCW polygon edge by edge (gaps[i] is the inset of edge i -> i+1). */
function insetPoly(poly: P[], gaps: number[]): P[] {
  let p = poly;
  const n = poly.length;
  for (let i = 0; i < n && p.length >= 3; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const len = Math.hypot(ex, ez);
    if (len < 1e-5) continue;
    // Inward normal of a CCW edge (left side in x/z).
    const nx = -ez / len;
    const nz = ex / len;
    // Keep nx*x + nz*z >= nx*a.x + nz*a.z + gap  <=>  -n . x <= -(n . a + gap)
    p = clipAxis(p, -nx, -nz, -(nx * a.x + nz * a.z + gaps[i]));
  }
  return p;
}

/** Cut the corners of a convex polygon (keeps it convex). `rnd` drives the cut sizes. */
function chamfer(poly: P[], rnd: () => number): P[] {
  const n = poly.length;
  const out: P[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = poly[(i + n - 1) % n];
    const p1 = poly[i];
    const p2 = poly[(i + 1) % n];
    const l1 = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    const l2 = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    // Interior angle sharpness: a straight vertex needs no cut.
    const d1x = (p1.x - p0.x) / (l1 || 1);
    const d1z = (p1.z - p0.z) / (l1 || 1);
    const d2x = (p2.x - p1.x) / (l2 || 1);
    const d2z = (p2.z - p1.z) / (l2 || 1);
    const turn = d1x * d2x + d1z * d2z; // cos(turn angle): 1 = straight
    if (turn > 0.965 || rnd() < 0.22) {
      out.push(p1);
      continue;
    }
    const c = Math.min(0.12 + rnd() * 0.38, l1 * 0.42, l2 * 0.42);
    out.push({ x: p1.x - d1x * c, z: p1.z - d1z * c });
    out.push({ x: p1.x + d2x * c, z: p1.z + d2z * c });
  }
  return out;
}

function polyCentroid(poly: P[]): P {
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const w = p.x * q.z - q.x * p.z;
    a += w;
    cx += (p.x + q.x) * w;
    cz += (p.z + q.z) * w;
  }
  if (Math.abs(a) < 1e-6) return { x: poly[0].x, z: poly[0].z };
  return { x: cx / (3 * a), z: cz / (3 * a) };
}

export class IceField {
  readonly tiles: Tile[] = [];
  readonly cracks: THREE.InstancedMesh;
  /** All floes merged into one dynamic mesh (one draw call). */
  readonly ice: THREE.Mesh;
  private readonly basePos: Float32Array;
  private readonly iceGeo: THREE.BufferGeometry;
  private readonly iceMat: THREE.Material;
  private readonly colliders = new Map<number, RAPIER.Collider>();
  private readonly deps: IceFieldDeps;
  private squeezeBox: { cx: number; cz: number; rx: number; rz: number } | null = null;
  private readonly targetCache = new Map<string, { tile: number; until: number }>();
  private clock = 0;
  private frame = 0;
  private group = { x: 0, z: 0 };
  private elapsed = 0;
  private alive = 1;
  private aliveMax = 1;
  /** 0 = plenty of ice per player, 1 = hardly any (bots get sloppy). */
  private panic = 0;

  constructor(deps: IceFieldDeps) {
    this.deps = deps;
    const { rng } = deps;

    // ---- 1. Scatter floe sites (blue-noise dart throwing, size varies slowly over the lake) --
    const ph1 = rng() * 6.28;
    const ph2 = rng() * 6.28;
    const sepAt = (x: number, z: number) => {
      const n = 0.5 + 0.5 * Math.sin(x * 0.33 + ph1) * Math.cos(z * 0.29 + ph2);
      return SEP_MIN + (SEP_MAX - SEP_MIN) * n;
    };
    const accepted: P[] = [];
    const rMinSite = 0;
    const rMaxSite = OUTER_R - 0.15;
    for (let attempt = 0; attempt < 16000; attempt++) {
      const r = Math.sqrt(rMinSite * rMinSite + rng() * (rMaxSite * rMaxSite - rMinSite * rMinSite));
      const a = rng() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const s = sepAt(x, z);
      let ok = true;
      for (const q of accepted) {
        const sep = (s + sepAt(q.x, q.z)) * 0.5;
        const dx = x - q.x;
        const dz = z - q.z;
        if (dx * dx + dz * dz < sep * sep) {
          ok = false;
          break;
        }
      }
      if (ok) accepted.push({ x, z });
    }

    // ---- 2. Floe outline = inset Voronoi cell with chamfered corners -------------------------
    const R = deps.RAPIER;
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const emit = (
      a: [number, number, number], b: [number, number, number], c: [number, number, number],
      ex: number, ey: number, ez: number, uvs: [number, number][],
    ) => {
      let A = a;
      let B = b;
      let C = c;
      let U = uvs;
      let nx = (B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]);
      let ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
      let nz = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
      if (nx * ex + ny * ey + nz * ez < 0) {
        B = c;
        C = b;
        U = [uvs[0], uvs[2], uvs[1]];
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      for (const v of [A, B, C]) {
        pos.push(v[0], v[1], v[2]);
        nor.push(nx / l, ny / l, nz / l);
      }
      for (const t of U) uv.push(t[0], t[1]);
    };

    const BOTTOM = 0.93;
    // Open-water leads: drop a few sites, but never next to another hole so every lead stays
    // narrow enough to jump (a missing floe is ~2-3 m of water).
    const dropped: P[] = [];
    const isLead = accepted.map((p) => {
      if (rng() >= SITE_DROP) return false;
      for (const d of dropped) if (Math.hypot(d.x - p.x, d.z - p.z) < 5.2) return false;
      dropped.push(p);
      return true;
    });
    for (let si = 0; si < accepted.length; si++) {
      if (isLead[si]) continue;
      const cell = voronoiCell(accepted, si);
      if (cell.length < 3) continue;
      const foot = clipFootprint(cell, OUTER_R, 0);
      if (foot.length < 3 || Math.abs(signedArea(foot)) < MIN_AREA * 1.15) continue;
      if (signedArea(foot) < 0) foot.reverse();

      const gaps = foot.map(() => {
        const wide = rng() < 0.1;
        return wide ? 0.16 + rng() * 0.16 : 0.045 + rng() * 0.05;
      });
      let vis = insetPoly(foot, gaps);
      if (vis.length < 3) continue;
      vis = chamfer(vis, rng);
      const area = Math.abs(signedArea(vis));
      if (area < MIN_AREA) continue;
      const cen = polyCentroid(vis);
      const loc: P[] = vis.map((p) => ({ x: p.x - cen.x, z: p.z - cen.z }));
      let inradius = Infinity;
      let radius = 0;
      for (let i = 0; i < loc.length; i++) {
        const a = loc[i];
        const b = loc[(i + 1) % loc.length];
        const ex = b.x - a.x;
        const ez = b.z - a.z;
        const len = Math.hypot(ex, ez) || 1;
        inradius = Math.min(inradius, (ex * (0 - a.z) - ez * (0 - a.x)) / len);
        radius = Math.max(radius, Math.hypot(a.x, a.z));
      }
      if (inradius < MIN_INR) continue;

      // Mesh: top fan, bottom fan (narrower, to read as a chunk), sides.
      const vStart = pos.length / 3;
      const n = loc.length;
      const UVS = 1 / 3;
      const top = (p: P): [number, number, number] => [p.x, 0, p.z];
      const bot = (p: P): [number, number, number] => [p.x * BOTTOM, -TILE_THICK, p.z * BOTTOM];
      const uvT = (p: P): [number, number] => [(p.x + cen.x) * UVS, (p.z + cen.z) * UVS];
      for (let i = 1; i < n - 1; i++) {
        emit(top(loc[0]), top(loc[i]), top(loc[i + 1]), 0, 1, 0, [uvT(loc[0]), uvT(loc[i]), uvT(loc[i + 1])]);
        emit(bot(loc[0]), bot(loc[i]), bot(loc[i + 1]), 0, -1, 0, [uvT(loc[0]), uvT(loc[i]), uvT(loc[i + 1])]);
      }
      for (let i = 0; i < n; i++) {
        const p = loc[i];
        const q = loc[(i + 1) % n];
        const ex = q.x - p.x;
        const ez = q.z - p.z;
        const el = Math.hypot(ex, ez) || 1;
        const nx = ez / el;
        const nz = -ex / el;
        const u0 = (i / n) * 3;
        const u1 = ((i + 1) / n) * 3;
        emit(top(p), top(q), bot(q), nx, 0, nz, [[u0, 0], [u1, 0], [u1, 0.3]]);
        emit(top(p), bot(q), bot(p), nx, 0, nz, [[u0, 0], [u1, 0.3], [u0, 0.3]]);
      }
      const vCount = pos.length / 3 - vStart;

      const poly = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        poly[i * 2] = vis[i].x;
        poly[i * 2 + 1] = vis[i].z;
      }
      const footprint = new Float32Array(foot.length * 2);
      for (let i = 0; i < foot.length; i++) {
        footprint[i * 2] = foot[i].x;
        footprint[i * 2 + 1] = foot[i].z;
      }
      this.tiles.push({
        i: this.tiles.length,
        cx: cen.x,
        cz: cen.z,
        dist: Math.hypot(cen.x, cen.z),
        yaw: rng() * Math.PI * 2,
        seed: rng(),
        vStart,
        vCount,
        inradius,
        radius,
        poly,
        footprint,
        neighbors: [],
        state: 'solid',
        damage: 0,
        touched: false,
        fallTime: FALL_DELAY,
        t: 0,
        settled: false,
        y: 0,
        occupants: 0,
        stage: 0,
      });
    }

    // ---- 3. Jump-neighbour graph from outline distances -------------------------------------
    for (let i = 0; i < this.tiles.length; i++) {
      const a = this.tiles[i];
      for (let j = i + 1; j < this.tiles.length; j++) {
        const b = this.tiles[j];
        const dc = Math.hypot(a.cx - b.cx, a.cz - b.cz);
        if (dc > a.radius + b.radius + ADJ_GAP) continue;
        if (polyDistance(a.poly, b.poly) <= ADJ_GAP) {
          a.neighbors.push(j);
          b.neighbors.push(i);
        }
      }
    }

    // ---- 4. Colliders: one convex hull per floe footprint (walkable across the thin seams) ---
    const yc = TILE_TOP - TILE_THICK / 2;
    for (const t of this.tiles) {
      const verts = new Float32Array((t.footprint.length >> 1) * 6);
      for (let i = 0, k = 0; i < t.footprint.length; i += 2, k += 6) {
        const x = t.footprint[i] - t.cx;
        const z = t.footprint[i + 1] - t.cz;
        verts[k] = x;
        verts[k + 1] = TILE_THICK / 2;
        verts[k + 2] = z;
        verts[k + 3] = x;
        verts[k + 4] = -TILE_THICK / 2;
        verts[k + 5] = z;
      }
      const desc = R.ColliderDesc.convexHull(verts) ?? R.ColliderDesc.cylinder(TILE_THICK / 2, Math.max(0.6, t.inradius));
      const col = deps.physics.addStatic(desc, { position: new THREE.Vector3(t.cx, yc, t.cz) });
      this.colliders.set(t.i, col);
    }

    // ---- 5. Visuals: one merged dynamic mesh + one instanced crack-decal mesh ----------------
    this.basePos = new Float32Array(pos);
    this.iceGeo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(new Float32Array(pos), 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const colAttr = new THREE.BufferAttribute(new Float32Array(pos.length).fill(1), 3);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    this.iceGeo.setAttribute('position', posAttr);
    this.iceGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    this.iceGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    this.iceGeo.setAttribute('color', colAttr);
    // Clone so enabling vertex colours never mutates the art kit's shared ice material.
    const mat = (deps.iceMaterial as THREE.MeshStandardMaterial).clone();
    mat.vertexColors = true;
    this.iceMat = mat;
    this.ice = new THREE.Mesh(this.iceGeo, mat);
    this.ice.receiveShadow = true;
    this.ice.castShadow = false;
    this.ice.frustumCulled = false;
    deps.root.add(this.ice);

    const crackGeo = new THREE.PlaneGeometry(2, 2);
    crackGeo.rotateX(-Math.PI / 2);
    const crackMat = new THREE.MeshBasicMaterial({
      map: deps.crackTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.95,
      color: '#ffffff',
    });
    this.cracks = new THREE.InstancedMesh(crackGeo, crackMat, Math.max(1, this.tiles.length));
    this.cracks.count = this.tiles.length;
    this.cracks.frustumCulled = false;
    this.cracks.renderOrder = 1;
    this.cracks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    deps.root.add(this.cracks);
    for (let i = 0; i < this.tiles.length; i++) this.cracks.setColorAt(i, _c.set('#ffffff'));
    if (this.cracks.instanceColor) this.cracks.instanceColor.setUsage(THREE.DynamicDrawUsage);

    this.sync();
  }

  /** Floe whose visible outline is under a point, optionally expanded by `margin`. */
  floeAt(x: number, z: number, margin = 0): Tile | null {
    return this.pick(x, z, margin, false);
  }

  /** Walkable patch (Voronoi footprint) under a point, optionally expanded by `margin`. */
  tileAt(x: number, z: number, margin = 0): Tile | null {
    return this.pick(x, z, margin, true);
  }

  private pick(x: number, z: number, margin: number, footprint: boolean): Tile | null {
    let best: Tile | null = null;
    let bestIn = -Infinity;
    for (const t of this.tiles) {
      const poly = footprint ? t.footprint : t.poly;
      const n = poly.length >> 1;
      let minIn = Infinity;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = poly[i * 2];
        const az = poly[i * 2 + 1];
        const bx = poly[j * 2];
        const bz = poly[j * 2 + 1];
        const ex = bx - ax;
        const ez = bz - az;
        const len = Math.hypot(ex, ez) || 1;
        const d = (ex * (z - az) - ez * (x - ax)) / len;
        if (d < minIn) {
          minIn = d;
          if (minIn < -margin) break;
        }
      }
      if (minIn >= -margin && minIn > bestIn) {
        bestIn = minIn;
        best = t;
      }
    }
    return best;
  }

  /**
   * Touch-to-fall: every untouched floe under a grounded player's feet (or within a hair of its
   * edge, since the capsule is round) is doomed with a fuse of `fuse` seconds (longer early in the
   * round). A floe that is already doomed is never touched again: its fuse never restarts.
   * Returns the floe the player stands on, or null.
   */
  contact(p: PlayerHandle, fuse = FALL_DELAY): Tile | null {
    if (!p.grounded) return null;
    const pos = p.position;
    if (pos.y > TILE_TOP + 0.55 || pos.y < TILE_TOP - 0.8) return null;
    let main: Tile | null = null;
    const hit = this.pickAll(pos.x, pos.z, 0.08);
    for (const t of hit) {
      if (t.state !== 'solid') continue;
      t.occupants++;
      main ??= t;
      if (!t.touched) {
        t.touched = true;
        t.fallTime = fuse;
      }
    }
    return main;
  }

  /** All floes whose walkable footprint contains the point (expanded by margin). */
  private pickAll(x: number, z: number, margin: number): Tile[] {
    const out: Tile[] = [];
    for (const t of this.tiles) {
      if (t.state !== 'solid') continue;
      if (Math.abs(t.cx - x) > t.radius + 1.6 || Math.abs(t.cz - z) > t.radius + 1.6) continue;
      const poly = t.footprint;
      const n = poly.length >> 1;
      let minIn = Infinity;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = poly[i * 2];
        const az = poly[i * 2 + 1];
        const ex = poly[j * 2] - ax;
        const ez = poly[j * 2 + 1] - az;
        const d = (ex * (z - az) - ez * (x - ax)) / (Math.hypot(ex, ez) || 1);
        if (d < minIn) {
          minIn = d;
          if (minIn < -margin) break;
        }
      }
      if (minIn >= -margin) out.push(t);
    }
    return out;
  }

  clearOccupancy() {
    for (const t of this.tiles) t.occupants = 0;
  }

  /** Advance fuse/sink/melt animations. Returns the events that fired this step. */
  step(dt: number, time: number): TileEvent[] {
    this.clock += dt;
    this.elapsed = time;
    const events: TileEvent[] = [];
    const melt = 0;
    let free = 0;
    for (const t of this.tiles) {
      switch (t.state) {
        case 'solid': {
          if (!t.touched && !this.outside(t, melt)) free++;
          if (!t.touched && this.outside(t, melt)) {
            // The melting rim cracks under the same warning as a touched floe.
            t.touched = true;
            t.fallTime = FALL_DELAY * (1.3 + t.seed * 0.6);
          }
          if (!t.touched) break;
          const before = t.damage;
          t.damage = Math.min(1, t.damage + dt / t.fallTime);
          if (before === 0) {
            t.stage = 1;
            events.push({ type: 'crack', tile: t }); // first creak at the moment of touch
          } else if (t.stage < 2 && t.damage >= STAGE2) {
            t.stage = 2;
            events.push({ type: 'crack', tile: t });
          }
          if (t.damage >= 1) {
            t.state = 'sinking';
            t.t = 0;
            this.setCollider(t, false);
            events.push({ type: 'sink', tile: t });
          }
          break;
        }
        case 'sinking': {
          t.t += dt;
          const k = Math.min(1, t.t / SINK_TIME);
          t.y = -SINK_DEPTH * easeIn(k);
          if (k >= 1) t.state = 'gone';
          break;
        }
        case 'gone':
          break;
      }
    }
    this.panic = Math.min(1, Math.max(0, (PANIC_PER_BOT - free / this.alive) / PANIC_PER_BOT));
    return events;
  }

  private setCollider(t: Tile, on: boolean) {
    const c = this.colliders.get(t.i);
    if (c) c.setEnabled(on);
  }

  /**
   * Squeeze the lake around the pack: untouched floes outside an ellipse (half-width `rx`, half-depth
   * `rz`) centred on (cx, cz) start to crack like touched ones. Keeps the survivors together so
   * the TV camera can keep zooming in on their faces.
   */
  squeeze(cx: number, cz: number, rx: number, rz: number) {
    this.squeezeBox = { cx, cz, rx, rz };
  }

  /** Where the living players are centred (bots stay near it so the camera keeps faces big). */
  setGroup(x: number, z: number, alive = 1) {
    this.group.x = x;
    this.group.z = z;
    this.alive = Math.max(1, alive);
    this.aliveMax = Math.max(this.aliveMax, this.alive);
  }

  private outside(t: Tile, _melt: number): boolean {
    const b = this.squeezeBox;
    if (!b) return false;
    const dx = (t.cx - b.cx) / b.rx;
    const dz = (t.cz - b.cz) / b.rz;
    return dx * dx + dz * dz > 1;
  }

  /** Rewrite floe vertices, colours and crack decals. Cheap enough to run every frame. */
  sync() {
    const t0 = this.clock;
    const posArr = (this.iceGeo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const colArr = (this.iceGeo.getAttribute('color') as THREE.BufferAttribute).array as Float32Array;
    const base = this.basePos;
    const me = _m.elements;
    this.frame++;
    for (const t of this.tiles) {
      if (t.settled) continue; // gone for good: pose already written, decal hidden
      // Untouched floes only bob a hair: refresh them every few frames to keep the sync cheap.
      if (!t.touched && t.state === 'solid' && (this.frame + t.i) % 4 !== 0 && this.frame > 4) continue;
      const sunk = t.state === 'sinking' || t.state === 'gone';
      const shrink = 1;
      const k = Math.min(1, t.damage);

      // Gentle buoyancy. A doomed floe shudders harder and harder, then lurches just before it
      // goes (a clear read on the TV that this one is about to drop).
      let bob = Math.sin(t0 * 1.15 + t.seed * 6.283) * 0.012;
      let tiltX = 0;
      let tiltZ = 0;
      let wobX = 0;
      let wobZ = 0;
      if (t.state === 'solid' && t.touched) {
        const ph = t.seed * 47;
        const f = 9 + k * 14; // shiver frequency rises with the fuse
        const a = 0.35 + 0.65 * k;
        bob += Math.sin(t0 * f + ph) * (0.018 + 0.05 * k) - 0.09 * k * k;
        tiltX = Math.sin(t0 * (f * 0.8) + ph * 0.7) * 0.05 * a;
        tiltZ = Math.cos(t0 * (f * 0.7) + ph * 1.3) * 0.045 * a;
        wobX = Math.sin(t0 * (f * 1.1) + ph) * 0.03 * a;
        wobZ = Math.cos(t0 * (f * 0.9) + ph) * 0.028 * a;
      }
      if (t.state === 'sinking') {
        const kk = Math.min(1, t.t / SINK_TIME);
        tiltX = Math.sin(t.seed * 41) * 0.12 * kk;
        tiltZ = Math.cos(t.seed * 37) * 0.1 * kk;
      }

      const y = t.y + bob;
      _p.set(t.cx + wobX, y, t.cz + wobZ);
      _e.set(tiltX, 0, tiltZ);
      _q.setFromEuler(_e);
      _s.set(shrink, shrink, shrink);
      _m.compose(_p, _q, _s);

      // Colour: pristine bright ice -> touched: milky white, then an urgent warm flush that
      // pulses faster as the fuse runs out -> dark water-blue once it is under.
      const tint = 0.9 + t.seed * 0.16;
      let cr: number;
      let cg: number;
      let cb: number;
      if (sunk) {
        cr = 0.2; cg = 0.34; cb = 0.5;
      } else if (t.touched) {
        const warm = Math.min(1, k * 1.25);
        const pulse = k > 0.35 ? 0.5 + 0.5 * Math.sin(t0 * (14 + k * 30)) : 0;
        cr = (0.62 + 0.55 * warm + 0.18 * pulse) * 0.92;
        cg = (0.82 - 0.34 * warm + 0.1 * pulse) * 0.92;
        cb = (1.0 - 0.52 * warm) * 0.92;
      } else {
        cr = 0.4 * tint; cg = 0.68 * tint; cb = 1.0 * tint;
      }

      const end = (t.vStart + t.vCount) * 3;
      for (let q = t.vStart * 3; q < end; q += 3) {
        const x = base[q];
        const yy = base[q + 1];
        const z = base[q + 2];
        posArr[q] = me[0] * x + me[4] * yy + me[8] * z + me[12];
        posArr[q + 1] = me[1] * x + me[5] * yy + me[9] * z + me[13];
        posArr[q + 2] = me[2] * x + me[6] * yy + me[10] * z + me[14];
        colArr[q] = cr;
        colArr[q + 1] = cg;
        colArr[q + 2] = cb;
      }

      // Crack decal: a hairline at the moment of touch, spreading to the full web by the end.
      const visible = (t.state === 'solid' || t.state === 'sinking') && t.touched;
      let decalScale = 0;
      if (visible) decalScale = t.inradius * 0.95 * (0.3 + 0.7 * Math.min(1, k * 1.15));
      _p.set(t.cx + wobX, y + 0.02, t.cz + wobZ);
      _e.set(tiltX, t.yaw, tiltZ);
      _q.setFromEuler(_e);
      _s.set(decalScale, 1, decalScale);
      _m.compose(_p, _q, _s);
      this.cracks.setMatrixAt(t.i, _m);
      const shade = k < STAGE2 ? 0.7 : 1.0;
      this.cracks.setColorAt(t.i, _c.setRGB(shade, shade, shade));

      if (t.state === 'gone') t.settled = true;
    }

    (this.iceGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.iceGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    this.cracks.instanceMatrix.needsUpdate = true;
    if (this.cracks.instanceColor) this.cracks.instanceColor.needsUpdate = true;
  }

  /**
   * Spawn spread: two staggered rows facing the TV, wide rather than deep, so the camera can sit
   * close enough for every face to read. Each point snaps to a distinct floe.
   */
  spawnPoints(count: number): { position: THREE.Vector3; yaw: number }[] {
    const out: { position: THREE.Vector3; yaw: number }[] = [];
    const used = new Set<number>();
    const rows = count > 4 ? 2 : 1;
    const front = Math.ceil(count / rows);
    const spacing = count > 8 ? 3.15 : 3.4;
    for (let i = 0; i < count; i++) {
      const row = rows === 1 ? 0 : i % 2;
      const idx = rows === 1 ? i : Math.floor(i / 2);
      const m = row === 0 ? front : count - front;
      const stagger = row === 1 ? 0.5 * spacing * 0.5 : 0;
      const tx = (idx - (m - 1) / 2) * spacing + stagger * (m < front ? 0 : 0);
      const tz = rows === 1 ? 0.5 : row === 0 ? 2.3 : -1.6;
      let best: Tile | null = null;
      let bestD = Infinity;
      for (const t of this.tiles) {
        if (t.state !== 'solid' || used.has(t.i)) continue;
        const d = (t.cx - tx) ** 2 + (t.cz - tz) ** 2;
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
      if (best) used.add(best.i);
      const p = best ? new THREE.Vector3(best.cx, TILE_TOP + 0.03, best.cz) : new THREE.Vector3(tx, TILE_TOP + 0.03, tz);
      out.push({ position: p, yaw: Math.PI }); // faces point at the TV (+Z)
    }
    return out;
  }

  /** Untouched solid floes reachable from `from` within `depth` neighbour steps (capped), excluding it. */
  private room(from: Tile, depth: number, cap: number): number {
    const seen = new Set<number>([from.i]);
    let frontier = [from.i];
    let n = 0;
    for (let k = 0; k < depth && frontier.length && n < cap; k++) {
      const next: number[] = [];
      for (const i of frontier) {
        for (const nb of this.tiles[i].neighbors) {
          if (seen.has(nb)) continue;
          seen.add(nb);
          const t = this.tiles[nb];
          if (t.state !== 'solid' || t.touched) continue;
          if (this.squeezeBox && this.outside(t, 0)) continue;
          n++;
          next.push(nb);
        }
      }
      frontier = next;
    }
    return n;
  }

  /** Gap (m) between two floes' outlines. */
  private gapBetween(a: Tile, b: Tile): number {
    return polyDistance(a.poly, b.poly);
  }

  /**
   * Bot steering for touch-to-fall: get off the floe you are on NOW and head for an untouched
   * floe that is a jumpable gap away, near, not crowded, and with more untouched ice around it
   * (so we do not walk into a dead end). Picks are kept briefly so bots do not dither, and
   * claimed so two bots rarely fight over the same floe.
   */
  botTarget(p: PlayerHandle): THREE.Vector3 | null {
    const pos = p.position;
    if (pos.y < TILE_TOP - 1.5) return null;
    const now = this.clock;
    const mk = (t: Tile) => new THREE.Vector3(t.cx, TILE_TOP + 0.03, t.cz);

    const from = this.tileAt(pos.x, pos.z, 0.3);
    // Careful-human dwell: stand on a fresh floe for a beat, hop on while the fuse still has room
    // (not as early as possible: that burns ice faster than any human would).
    if (from && from.state === 'solid' && p.grounded) {
      const h = hash(p.id as string);
      const dwell = 0.6 + (h % 100) / 100 * 0.25; // fraction of the fuse spent before moving on
      const left = (1 - from.damage) * from.fallTime;
      // Everybody makes a mistake now and then (a bot's skill is fixed by its id): it stays put a
      // beat too long and goes in with the floe. Spreads the eliminations out.
      // Pressure (little ice per player left) makes everybody sloppier.
      const slipP = (SLIP_BASE + mix01(p.id as string, -7) * SLIP_SPAN) * (1 + SLIP_PANIC * this.panic) * Math.min(1.25, Math.max(0.6, 8 / this.aliveMax)) * Math.min(1, Math.max(0, (this.elapsed - SLIP_FROM) / SLIP_RAMP));
      const slip = from.touched && mix01(p.id as string, from.i) < slipP;
      if (slip) return mk(from);
      if (from.touched && !slip && from.damage < dwell && left > 0.5) {
        const c = this.targetCache.get(p.id as string);
        if (!c || c.tile === from.i || now >= c.until) return mk(from);
      }
    }
    const cached = this.targetCache.get(p.id as string);
    if (cached && now < cached.until) {
      const t = this.tiles[cached.tile];
      const dx = t.cx - pos.x;
      const dz = t.cz - pos.z;
      // Keep going while it is still solid and (if untouched, or has fuse left) not yet reached.
      if (t.state === 'solid' && (!t.touched || t.touched && 1 - t.damage > 0.35) && (dx * dx + dz * dz > 0.5 || !t.touched)) {
        if (!(from && from.i === t.i && t.touched)) return mk(t);
      }
    }

    // Candidate floes: near, untouched, jumpable from where we stand.
    const cands: { t: Tile; s: number }[] = [];
    let spare: Tile | null = null; // touched but with fuse left (last resort)
    let spareLeft = 0;
    for (const t of this.tiles) {
      if (t.state !== 'solid') continue;
      if (from && t.i === from.i) continue;
      const dx = t.cx - pos.x;
      const dz = t.cz - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 8) continue;
      if (t.touched) {
        const left = (1 - t.damage) * t.fallTime;
        if (left > 0.45 && left > spareLeft && d < 4) {
          spareLeft = left;
          spare = t;
        }
        continue;
      }
      if (d < 0.4) continue;
      if (from && this.gapBetween(from, t) > 3.1) continue; // not jumpable
      let open = 0;
      for (const nb of t.neighbors) if (this.tiles[nb].state === 'solid' && !this.tiles[nb].touched) open++;
      const room = this.room(t, 4, 36);
      let score = -d * 0.55 + Math.min(open, 5) * 0.5 + Math.min(room, 36) * 0.16 - (room < 4 ? 6 : 0) - t.occupants * 3 + t.seed * 0.5;
      // Work the middle of the lake first and keep off the rim: the pack stays together (faces
      // in frame) and nobody digs themselves into a corner.
      score -= Math.max(0, Math.hypot(t.cx - this.group.x, t.cz - this.group.z) - 3.5) * 0.3;
      if (this.squeezeBox && this.outside(t, 0)) score -= 20;
      for (const [id, c] of this.targetCache) if (id !== p.id && c.tile === t.i && now < c.until) score -= 3.5;
      cands.push({ t, s: score });
    }
    let chosen: Tile | null = null;
    if (cands.length) {
      cands.sort((a, b) => b.s - a.s);
      chosen = cands[0].t;
    } else if (spare) chosen = spare;
    if (!chosen) {
      // Nothing reachable: run for the closest solid floe, even a doomed one.
      let bestD = Infinity;
      for (const t of this.tiles) {
        if (t.state !== 'solid' || (from && t.i === from.i)) continue;
        const d = (t.cx - pos.x) ** 2 + (t.cz - pos.z) ** 2;
        if (d < bestD) {
          bestD = d;
          chosen = t;
        }
      }
    }
    if (!chosen) return null;
    this.targetCache.set(p.id as string, { tile: chosen.i, until: now + 0.9 });
    return mk(chosen);
  }

  /** Telemetry: how much ice is left. */
  stats() {
    let solid = 0;
    let doomed = 0;
    let sunk = 0;
    for (const t of this.tiles) {
      if (t.state === 'solid') {
        solid++;
        if (t.touched) doomed++;
      } else sunk++;
    }
    return { total: this.tiles.length, solid, doomed, sunk };
  }

  dispose() {
    const m = this.cracks.material as THREE.Material;
    m.dispose();
    this.cracks.geometry.dispose();
    this.cracks.dispose();
    this.iceGeo.dispose();
    this.iceMat.dispose();
  }
}
