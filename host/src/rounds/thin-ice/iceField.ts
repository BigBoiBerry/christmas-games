// The ice field: a frozen lake broken into organic, irregular ice floes around the campfire
// island. Floe sites are blue-noise scattered (spacing drifts slowly across the lake so floe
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

export const LAKE_R = 9.2; // nominal lake radius (shore ring starts at LAKE_R + 1)
export const WATER_Y = -2.6;
export const TILE_TOP = 0;
export const TILE_THICK = 0.34;

const OUTER_R = LAKE_R - 0.05; // floes stay inside this radius
const ISLAND_CLEAR = 2.36; // floes stay outside this radius (they tuck against the island's foot)
const SEP_MIN = 1.5; // site separation range: small (tight) .. large (roomy) regions of the lake
const SEP_MAX = 2.3;
const SITE_DROP = 0.07; // sites removed so some cells stay open-water leads
const MIN_AREA = 1.5; // floes smaller than this (m^2) are left as open water
const MIN_INR = 0.5; // ...or narrower than this (inradius, m)
const ADJ_GAP = 2.1; // floes whose outlines are within this distance are jump neighbours

const SINK_TIME = 1.05; // seconds to drop under the water
const SINK_DEPTH = 3.1; // below the water plane, so it is hidden
const REFREEZE_DELAY = 10; // seconds sunk before it starts to freeze again
const REFREEZE_TIME = 1.35;
const MELT_TIME = 2.2; // melting floes go under more slowly
const HEAL_RATE = 0.065; // damage a floe recovers per second while nobody stands on it
const STAGE1 = 0.3;
const STAGE2 = 0.68;

export type TileState = 'solid' | 'sinking' | 'gone' | 'refreezing' | 'melting';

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
  /** 0..1 accumulated contact damage. */
  damage: number;
  /** State timer in seconds. */
  t: number;
  /** Seconds since it went under (refreeze countdown). */
  sunkFor: number;
  /** Visual vertical offset of the tile top face. */
  y: number;
  /** Players currently standing on it (refreshed every step). */
  occupants: number;
  /** Last announced crack stage, so sound/rumble fire once per stage. */
  stage: number;
}

export interface TileEvent {
  type: 'crack' | 'sink' | 'refreeze' | 'melt';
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
  /** Seconds of total contact needed to sink a tile. */
  crackSeconds: number;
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
  private readonly crackSeconds: number;
  /** Melt radius (tiles outside are going under for good). Infinity = no melting yet. */
  private meltRadius = Infinity;
  private readonly targetCache = new Map<string, { x: number; z: number; until: number }>();
  private clock = 0;

  constructor(deps: IceFieldDeps) {
    this.deps = deps;
    this.crackSeconds = Math.max(0.35, deps.crackSeconds);
    const { rng } = deps;

    // ---- 1. Scatter floe sites (blue-noise dart throwing, size varies slowly over the lake) --
    const ph1 = rng() * 6.28;
    const ph2 = rng() * 6.28;
    const sepAt = (x: number, z: number) => {
      const n = 0.5 + 0.5 * Math.sin(x * 0.33 + ph1) * Math.cos(z * 0.29 + ph2);
      return SEP_MIN + (SEP_MAX - SEP_MIN) * n;
    };
    const accepted: P[] = [];
    const rMinSite = ISLAND_CLEAR + 0.35;
    const rMaxSite = OUTER_R - 0.15;
    for (let attempt = 0; attempt < 7000; attempt++) {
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
      const foot = clipFootprint(cell, OUTER_R, ISLAND_CLEAR);
      if (foot.length < 3 || Math.abs(signedArea(foot)) < MIN_AREA * 1.1) continue;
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
        t: 0,
        sunkFor: 0,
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

  /** Add a player's weight to the visible floe they stand on (cracking at most one floe). */
  contact(p: PlayerHandle, dt: number): Tile | null {
    if (!p.grounded) return null;
    const pos = p.position;
    if (pos.y > TILE_TOP + 0.55 || pos.y < TILE_TOP - 0.8) return null;
    const t = this.floeAt(pos.x, pos.z, 0.16);
    if (!t || t.state !== 'solid') return null;
    t.occupants++;
    t.damage += dt / this.crackSeconds;
    return t;
  }

  clearOccupancy() {
    for (const t of this.tiles) t.occupants = 0;
  }

  /** Advance crack/sink/refreeze/melt animations. Returns the events that fired this step. */
  step(dt: number, _time: number): TileEvent[] {
    this.clock += dt;
    const events: TileEvent[] = [];
    const melt = this.meltRadius;
    for (const t of this.tiles) {
      switch (t.state) {
        case 'solid': {
          if (t.dist > melt) {
            t.state = 'melting';
            t.t = 0;
            this.setCollider(t, false);
            events.push({ type: 'melt', tile: t });
            break;
          }
          if (t.occupants === 0 && t.damage > 0) {
            // Unused floes slowly knit back together, so only lingering is punished.
            t.damage = Math.max(0, t.damage - dt * HEAL_RATE);
            if (t.damage < STAGE1 * 0.6) t.stage = 0;
            else if (t.damage < STAGE2 * 0.7) t.stage = Math.min(t.stage, 1);
          }
          const stage = t.damage >= STAGE2 ? 2 : t.damage >= STAGE1 ? 1 : 0;
          if (stage > t.stage) {
            t.stage = stage;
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
          if (k >= 1) {
            t.state = 'gone';
            t.t = 0;
            t.sunkFor = 0;
          }
          break;
        }
        case 'gone': {
          t.sunkFor += dt;
          if (t.sunkFor >= REFREEZE_DELAY) {
            t.state = 'refreezing';
            t.t = 0;
          }
          break;
        }
        case 'refreezing': {
          t.t += dt;
          const k = Math.min(1, t.t / REFREEZE_TIME);
          t.y = -SINK_DEPTH * (1 - easeOut(k));
          if (k > 0.86) this.setCollider(t, true);
          if (k >= 1) {
            t.state = 'solid';
            t.damage = 0;
            t.stage = 0;
            t.y = 0;
            events.push({ type: 'refreeze', tile: t });
          }
          break;
        }
        case 'melting': {
          t.t += dt;
          const k = Math.min(1, t.t / MELT_TIME);
          t.y = -SINK_DEPTH * easeIn(k);
          break;
        }
      }
    }
    return events;
  }

  private setCollider(t: Tile, on: boolean) {
    const c = this.colliders.get(t.i);
    if (c) c.setEnabled(on);
  }

  /** Start melting everything outside `radius`. */
  meltTo(radius: number) {
    this.meltRadius = radius;
  }

  get melting() {
    return this.meltRadius !== Infinity;
  }

  /** Solid, uncracked floe here? Used by bots and the snowball AI. */
  isSafe(x: number, z: number, minHealth = 0.25): boolean {
    const t = this.floeAt(x, z, 0.05);
    return !!t && t.state === 'solid' && 1 - t.damage > minHealth;
  }

  /** Rewrite floe vertices, colours and crack decals. Cheap enough to run every frame. */
  sync() {
    const t0 = this.clock;
    const posArr = (this.iceGeo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const colArr = (this.iceGeo.getAttribute('color') as THREE.BufferAttribute).array as Float32Array;
    const base = this.basePos;
    const me = _m.elements;
    for (const t of this.tiles) {
      const sunk = t.state === 'sinking' || t.state === 'gone' || t.state === 'melting';
      const shrink = t.state === 'melting' ? 1 - Math.min(0.35, t.t * 0.16) : 1;

      // Gentle buoyancy; floes bob and rock more the more cracked they are.
      let bob = Math.sin(t0 * 1.15 + t.seed * 6.283) * 0.012;
      let tiltX = 0;
      let tiltZ = 0;
      let wobX = 0;
      let wobZ = 0;
      if (t.state === 'solid' && t.damage > 0.02) {
        const k = Math.min(1, t.damage);
        const ramp = Math.min(1, t.damage / 0.22);
        const ph = t.seed * 47;
        bob += Math.sin(t0 * (5.2 + t.seed * 2.1) + ph) * (0.01 + 0.03 * k) * ramp;
        tiltX = Math.sin(t0 * (4.1 + t.seed * 1.3) + ph * 0.7) * 0.024 * k * ramp;
        tiltZ = Math.cos(t0 * (3.4 + t.seed * 1.7) + ph * 1.3) * 0.02 * k * ramp;
        wobX = Math.sin(t0 * (3.7 + t.seed) + ph) * 0.016 * k * ramp;
        wobZ = Math.cos(t0 * (3.1 + t.seed * 0.8) + ph) * 0.014 * k * ramp;
      }
      if (t.state === 'sinking' || t.state === 'melting') {
        const k = Math.min(1, t.t / (t.state === 'sinking' ? SINK_TIME : MELT_TIME));
        tiltX = Math.sin(t.seed * 41) * 0.07 * k;
        tiltZ = Math.cos(t.seed * 37) * 0.06 * k;
      }

      const y = t.y + bob;
      _p.set(t.cx + wobX, y, t.cz + wobZ);
      _e.set(tiltX, 0, tiltZ);
      _q.setFromEuler(_e);
      _s.set(shrink, shrink, shrink);
      _m.compose(_p, _q, _s);

      // Colour: pristine bright ice -> dull grey-blue as it cracks -> dark as it goes under.
      // A small per-floe tint keeps the field from looking stamped out.
      const dmg = Math.min(1, t.damage);
      const tint = 0.9 + t.seed * 0.16;
      let cr: number;
      let cg: number;
      let cb: number;
      if (t.state === 'melting') {
        cr = 0.3; cg = 0.46; cb = 0.64;
      } else if (sunk) {
        cr = 0.2; cg = 0.34; cb = 0.5;
      } else if (t.state === 'refreezing') {
        cr = 0.55; cg = 0.8; cb = 1.0;
      } else if (t.damage > 0.02) {
        cr = (0.4 - dmg * 0.1) * tint; cg = (0.68 - dmg * 0.12) * tint; cb = (1.0 - dmg * 0.08) * tint;
      } else {
        cr = 0.4 * tint; cg = 0.68 * tint; cb = 1.0 * tint;
      }

      const end = (t.vStart + t.vCount) * 3;
      for (let k = t.vStart * 3; k < end; k += 3) {
        const x = base[k];
        const yy = base[k + 1];
        const z = base[k + 2];
        posArr[k] = me[0] * x + me[4] * yy + me[8] * z + me[12];
        posArr[k + 1] = me[1] * x + me[5] * yy + me[9] * z + me[13];
        posArr[k + 2] = me[2] * x + me[6] * yy + me[10] * z + me[14];
        colArr[k] = cr;
        colArr[k + 1] = cg;
        colArr[k + 2] = cb;
      }

      // Crack decal: invisible until the first hairline, then grows to the full web.
      const visible = (t.state === 'solid' || t.state === 'sinking') && dmg > 0.02;
      let decalScale = 0;
      if (visible) {
        const grow = dmg < STAGE2 ? 0.36 + (dmg / STAGE2) * 0.3 : 0.66 + Math.min(0.28, (dmg - STAGE2) * 1.6);
        decalScale = t.inradius * 0.95 * grow;
      }
      _p.set(t.cx + wobX, y + 0.02, t.cz + wobZ);
      _e.set(tiltX, t.yaw, tiltZ);
      _q.setFromEuler(_e);
      _s.set(decalScale, 1, decalScale);
      _m.compose(_p, _q, _s);
      this.cracks.setMatrixAt(t.i, _m);
      const shade = dmg < STAGE2 ? 0.62 : 1.0;
      this.cracks.setColorAt(t.i, _c.setRGB(shade, shade, shade));
    }

    (this.iceGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.iceGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    this.cracks.instanceMatrix.needsUpdate = true;
    if (this.cracks.instanceColor) this.cracks.instanceColor.needsUpdate = true;
  }

  /** Spawn ring: pick distinct solid floes near an even spread of angles. */
  spawnPoints(count: number): { position: THREE.Vector3; yaw: number }[] {
    const out: { position: THREE.Vector3; yaw: number }[] = [];
    const used = new Set<number>();
    const ring = LAKE_R * 0.52;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.35;
      const tx = Math.cos(a) * ring;
      const tz = Math.sin(a) * ring;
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
      if (!best) {
        for (const t of this.tiles) {
          if (t.state !== 'solid') continue;
          const d = (t.cx - tx) ** 2 + (t.cz - tz) ** 2;
          if (d < bestD) {
            bestD = d;
            best = t;
          }
        }
      }
      if (best) used.add(best.i);
      const p = best ? new THREE.Vector3(best.cx, TILE_TOP + 0.03, best.cz) : new THREE.Vector3(tx, TILE_TOP + 0.03, tz);
      // Faces point at the TV (+Z), so everyone can see everyone.
      out.push({ position: p, yaw: Math.PI });
    }
    return out;
  }

  /** Floes reachable from `from` by walking/jumping across jump neighbours, within `budget` m. */
  private reachableFrom(from: Tile, budget: number): Map<number, number> {
    const dist = new Map<number, number>();
    dist.set(from.i, 0);
    let frontier = [from.i];
    for (let hop = 0; hop < 3 && frontier.length; hop++) {
      const next: number[] = [];
      for (const id of frontier) {
        const base = dist.get(id)!;
        for (const nb of this.tiles[id].neighbors) {
          if (dist.has(nb)) continue;
          const a = this.tiles[id];
          const b = this.tiles[nb];
          const d = base + Math.hypot(a.cx - b.cx, a.cz - b.cz);
          if (d > budget) continue;
          dist.set(nb, d);
          next.push(nb);
        }
      }
      frontier = next;
    }
    return dist;
  }

  /**
   * Bot steering: pick a reachable solid floe that is close, barely cracked, not crowded, inside
   * the melting ring. Bots keep their pick for a moment so they do not dither.
   */
  botTarget(p: PlayerHandle): THREE.Vector3 | null {
    const pos = p.position;
    if (pos.y < TILE_TOP - 1.5) return null;
    const now = this.clock;

    const from = this.floeAt(pos.x, pos.z, 0.3);
    if (!from || from.state !== 'solid') {
      // In a seam / mid-air over a gap: steer for the nearest solid floe.
      let best: Tile | null = null;
      let bestD = 36;
      for (const t of this.tiles) {
        if (t.state !== 'solid') continue;
        const d = (t.cx - pos.x) ** 2 + (t.cz - pos.z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
      return best ? new THREE.Vector3(best.cx, TILE_TOP + 0.03, best.cz) : null;
    }

    const cached = this.targetCache.get(p.id);
    if (cached && now < cached.until) {
      const t = this.floeAt(cached.x, cached.z, 0);
      const dx = cached.x - pos.x;
      const dz = cached.z - pos.z;
      if (t && t.state === 'solid' && 1 - t.damage > 0.22 && dx * dx + dz * dz > 0.36) {
        return new THREE.Vector3(t.cx, TILE_TOP + 0.03, t.cz);
      }
    }

    const reach = this.reachableFrom(from, 8.5);
    const hx = cached ? cached.x - pos.x : 0;
    const hz = cached ? cached.z - pos.z : 0;
    const hl = Math.hypot(hx, hz) || 1;
    const cands: { t: Tile; s: number }[] = [];
    let fallback: Tile | null = null;
    let fallbackHealth = -1;
    for (const t of this.tiles) {
      if (t.state !== 'solid' || t.i === from.i) continue;
      if (!reach.has(t.i)) continue;
      const health = 1 - t.damage;
      if (health > fallbackHealth) {
        fallbackHealth = health;
        fallback = t;
      }
      if (health <= 0.2) continue;
      const dx = t.cx - pos.x;
      const dz = t.cz - pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.45 || d > 7.2) continue;
      let score = health * 5.4 - d * 0.45 - t.occupants * 2.4;
      // The island is always safe: fine as a last resort, boring as a home.
      if (t.dist < 3.4) score -= 2.8;
      // Do not get stranded outside the melting ring.
      if (t.dist > this.meltRadius - 1.2) score -= 20;
      // Keep heading roughly the same way so bots do not zig-zag.
      score += ((dx / d) * hx + (dz / d) * hz) / hl * 0.6;
      score += t.seed * 0.3;
      cands.push({ t, s: score });
    }
    let chosen: Tile | null = null;
    if (cands.length) {
      cands.sort((a, b) => b.s - a.s);
      chosen = cands[0].t;
    } else if (fallback) {
      chosen = fallback;
    }
    if (!chosen) {
      // Nowhere safe to go: hold still rather than run blind into open water.
      this.targetCache.set(p.id, { x: pos.x, z: pos.z, until: now + 0.3 });
      return pos.clone();
    }
    this.targetCache.set(p.id, { x: chosen.cx, z: chosen.cz, until: now + 0.5 });
    return new THREE.Vector3(chosen.cx, TILE_TOP + 0.03, chosen.cz);
  }

  /** Debug/telemetry: how much ice is left. */
  stats() {
    let solid = 0;
    let damaged = 0;
    let sunk = 0;
    for (const t of this.tiles) {
      if (t.state === 'solid') {
        solid++;
        if (t.damage > STAGE1) damaged++;
      } else sunk++;
    }
    return { total: this.tiles.length, solid, damaged, sunk };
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
