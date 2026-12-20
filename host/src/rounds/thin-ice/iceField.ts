// The ice field: a frozen lake broken into organic, irregular ice floes around the campfire
// island. Sites are scattered with a jittered seeded grid, Voronoi cells give each floe its own
// patch of lake, and a slightly irregular convex polygon (from a small library of shape families)
// is fitted inside each cell with a small water gap between neighbours.
//
// Rendering: one InstancedMesh per shape family (all sharing the art-kit ice material) plus one
// InstancedMesh for the crack decals. Physics: one static convex-hull collider per floe, built
// from its Voronoi patch (clipped to the lake and island moat) extruded to slab thickness, so
// thin visual water seams stay walkable; colliders are only toggled with setEnabled().
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsHelpers, PlayerHandle } from '../types';

export const LAKE_R = 15.0; // nominal lake radius (shore ring starts at LAKE_R + 1)
export const WATER_Y = -2.6;
export const TILE_TOP = 0;
export const TILE_THICK = 0.34;

const OUTER_R = 14.95; // floes stay inside this radius
const ISLAND_CLEAR = 2.85; // floes stay outside this radius (moat around the island)
const SITE_SPACING = 2.36; // jittered grid spacing for floe sites
const SITE_MIN_SEP = 1.8; // closest two sites get (keeps floes >= ~1.6 m across)
const SITE_DROP = 0.08; // remove a few sites so some cells stay open water leads
const MAX_R = 1.5; // max floe circumradius (3 m across)
const MIN_R = 0.76; // min floe circumradius (~1.5-1.6 m across)
const GAP_HALF = 0.065; // water margin kept on each side of a Voronoi cell boundary
const ADJ_GAP = 2.1; // floes whose outlines are within this distance are jump neighbours
const SHAPE_TRIALS = 4; // shape/yaw candidates tried per site; keeps the tightest fit

const SINK_TIME = 1.05; // seconds to drop under the water
const SINK_DEPTH = 3.1; // below the water plane, so it is hidden
const REFREEZE_DELAY = 12; // seconds sunk before it starts to freeze again
const REFREEZE_TIME = 1.35;
const MELT_TIME = 2.2; // melting floes go under more slowly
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
  /** Shape family index and instance slot inside that family's InstancedMesh. */
  readonly family: number;
  readonly instIdx: number;
  /** Instance scale on X and Z for the outline (shape family geometry is unit-sized). */
  readonly ax: number;
  readonly az: number;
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

function convexHull(points: P[]): P[] {
  const s = [...points].sort((a, b) => a.x - b.x || a.z - b.z);
  const cross = (o: P, a: P, b: P) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lower: P[] = [];
  for (const p of s) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-9) lower.pop();
    lower.push(p);
  }
  const upper: P[] = [];
  for (let i = s.length - 1; i >= 0; i--) {
    const p = s[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-9) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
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

/** Outward miter offset of a convex CCW polygon. */
function offsetPoly(poly: P[], t: number): P[] {
  const n = poly.length;
  const out: P[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = poly[(i + n - 1) % n];
    const p1 = poly[i];
    const p2 = poly[(i + 1) % n];
    const d1x = p1.x - p0.x;
    const d1z = p1.z - p0.z;
    const l1 = Math.hypot(d1x, d1z) || 1;
    const d2x = p2.x - p1.x;
    const d2z = p2.z - p1.z;
    const l2 = Math.hypot(d2x, d2z) || 1;
    // Outward normals of incoming and outgoing edges (CCW: right side is outside).
    const n1x = d1z / l1;
    const n1z = -d1x / l1;
    const n2x = d2z / l2;
    const n2z = -d2x / l2;
    let bx = n1x + n2x;
    let bz = n1z + n2z;
    const bl = Math.hypot(bx, bz);
    if (bl < 1e-4) {
      bx = n1x;
      bz = n1z;
    } else {
      bx /= bl;
      bz /= bl;
    }
    const cosHalf = Math.max(0.35, bx * n1x + bz * n1z);
    const len = t / cosHalf;
    out.push({ x: p1.x + bx * len, z: p1.z + bz * len });
  }
  return out;
}

/** Unit convex shapes (max vertex radius 1) shared by all floes in a family. */
function makeShapes(rng: () => number): P[][] {
  // Chunky, rounded-off broken-ice polygons: enough sides to fill their patch of lake.
  const counts = [6, 7, 7, 8, 8, 9, 9, 10];
  const shapes: P[][] = [];
  for (let f = 0; f < counts.length; f++) {
    const n = counts[f];
    const pts: P[] = [];
    const off = rng() * Math.PI * 2;
    const step = (Math.PI * 2) / n;
    for (let i = 0; i < n; i++) {
      const ang = off + i * step + (rng() - 0.5) * step * 0.62;
      const rad = 0.86 + rng() * 0.14;
      pts.push({ x: Math.cos(ang) * rad, z: Math.sin(ang) * rad });
    }
    let hull = convexHull(pts);
    if (hull.length < 3) hull = pts;
    let cx = 0;
    let cz = 0;
    for (const p of hull) {
      cx += p.x;
      cz += p.z;
    }
    cx /= hull.length;
    cz /= hull.length;
    let mr = 0;
    for (const p of hull) {
      p.x -= cx;
      p.z -= cz;
      mr = Math.max(mr, Math.hypot(p.x, p.z));
    }
    for (const p of hull) {
      p.x /= mr;
      p.z /= mr;
    }
    if (signedArea(hull) < 0) hull.reverse();
    shapes.push(hull);
  }
  return shapes;
}

/** Extruded prism for one unit shape: top at y = 0, bottom at y = -TILE_THICK. */
function buildFloeGeometry(verts: P[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    pos.push(x, y, z);
    nor.push(nx, ny, nz);
  };
  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    ex: number, ey: number, ez: number,
  ) => {
    let ux = bx - ax;
    let uy = by - ay;
    let uz = bz - az;
    let vx = cx - ax;
    let vy = cy - ay;
    let vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    if (nx * ex + ny * ey + nz * ez < 0) {
      // Swap winding so the face points along the expected outward direction.
      const t = [bx, by, bz];
      bx = cx; by = cy; bz = cz;
      cx = t[0]; cy = t[1]; cz = t[2];
      ux = bx - ax; uy = by - ay; uz = bz - az;
      vx = cx - ax; vy = cy - ay; vz = cz - az;
      nx = uy * vz - uz * vy;
      ny = uz * vx - ux * vz;
      nz = ux * vy - uy * vx;
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    push(ax, ay, az, nx, ny, nz);
    push(bx, by, bz, nx, ny, nz);
    push(cx, cy, cz, nx, ny, nz);
  };

  const n = verts.length;
  const bottomScale = 0.94;
  // Top face (+Y)
  for (let i = 1; i < n - 1; i++) {
    const a = verts[0];
    const b = verts[i];
    const c = verts[i + 1];
    pushTri(a.x, 0, a.z, b.x, 0, b.z, c.x, 0, c.z, 0, 1, 0);
  }
  // Bottom face (-Y)
  for (let i = 1; i < n - 1; i++) {
    const a = verts[0];
    const b = verts[i];
    const c = verts[i + 1];
    pushTri(
      a.x * bottomScale, -TILE_THICK, a.z * bottomScale,
      b.x * bottomScale, -TILE_THICK, b.z * bottomScale,
      c.x * bottomScale, -TILE_THICK, c.z * bottomScale,
      0, -1, 0,
    );
  }
  // Sides
  for (let i = 0; i < n; i++) {
    const p = verts[i];
    const q = verts[(i + 1) % n];
    const ex = q.x - p.x;
    const ez = q.z - p.z;
    const el = Math.hypot(ex, ez) || 1;
    const nx = ez / el;
    const nz = -ex / el;
    const p2x = p.x * bottomScale;
    const p2z = p.z * bottomScale;
    const q2x = q.x * bottomScale;
    const q2z = q.z * bottomScale;
    pushTri(p.x, 0, p.z, q.x, 0, q.z, q2x, -TILE_THICK, q2z, nx, 0, nz);
    pushTri(p.x, 0, p.z, q2x, -TILE_THICK, q2z, p2x, -TILE_THICK, p2z, nx, 0, nz);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return geo;
}

interface Family {
  verts: P[];
  geometry: THREE.BufferGeometry;
  mesh: THREE.InstancedMesh | null;
  tiles: number[];
}

export class IceField {
  readonly tiles: Tile[] = [];
  readonly cracks: THREE.InstancedMesh;
  private readonly families: Family[] = [];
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

    const shapes = makeShapes(rng);
    this.families = shapes.map((verts) => ({
      verts,
      geometry: buildFloeGeometry(verts),
      mesh: null,
      tiles: [],
    }));

    // ---- 1. Scatter floe sites on a jittered, randomly rotated grid -------------------------
    const spacing = SITE_SPACING;
    const rot = rng() * Math.PI * 2;
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const gridR = Math.ceil((OUTER_R + 2) / (spacing * 0.866));
    const cand: P[] = [];
    const siteMin = ISLAND_CLEAR + 1.0;
    const siteMax = OUTER_R - 1.0;
    for (let row = -gridR; row <= gridR; row++) {
      for (let col = -gridR; col <= gridR; col++) {
        const gx = (col + (row & 1 ? 0.5 : 0)) * spacing;
        const gz = row * spacing * 0.8660254;
        // Rotate grid, then jitter each point independently.
        let x = gx * cr - gz * sr + (rng() - 0.5) * spacing * 0.62;
        let z = gx * sr + gz * cr + (rng() - 0.5) * spacing * 0.62;
        const d = Math.hypot(x, z);
        if (d < siteMin || d > siteMax) continue;
        cand.push({ x, z });
      }
    }
    // Fisher-Yates shuffle so greedy min-separation is unbiased.
    for (let i = cand.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = cand[i];
      cand[i] = cand[j];
      cand[j] = t;
    }
    const accepted: P[] = [];
    const minSep2 = SITE_MIN_SEP * SITE_MIN_SEP;
    for (const p of cand) {
      let ok = true;
      for (const q of accepted) {
        const dx = p.x - q.x;
        const dz = p.z - q.z;
        if (dx * dx + dz * dz < minSep2) {
          ok = false;
          break;
        }
      }
      if (ok) accepted.push(p);
    }
    // Thin out a few sites so some cells stay open water (leads) and neighbours grow larger.
    // Cells are still computed from every site, so a dropped cell is a real hole, not borrowed.
    const keptSite = accepted.map(() => rng() >= SITE_DROP);
    const kept: number[] = [];
    accepted.forEach((_, i) => {
      if (keptSite[i]) kept.push(i);
    });
    let skippedFit = 0;
    let skippedFoot = 0;


    // ---- 2. Fit an irregular floe into each Voronoi cell ------------------------------------
    const R = deps.RAPIER;
    const siteCells = accepted.map((_, i) => voronoiCell(accepted, i));
    for (const si of kept) {
      const site = accepted[si];
      const cell = siteCells[si];
      if (cell.length < 3) continue;
      const dist = Math.hypot(site.x, site.z);

      // Cell edges relative to the site, as inward half-planes.
      const cellRel: P[] = cell.map((p) => ({ x: p.x - site.x, z: p.z - site.z }));
      const edges: { nx: number; nz: number; d0: number }[] = [];
      for (let i = 0; i < cellRel.length; i++) {
        const a = cellRel[i];
        const b = cellRel[(i + 1) % cellRel.length];
        const ex = b.x - a.x;
        const ez = b.z - a.z;
        const len = Math.hypot(ex, ez);
        if (len < 1e-5) continue;
        const nx = -ez / len;
        const nz = ex / len;
        const d0 = -(a.x * nx + a.z * nz);
        edges.push({ nx, nz, d0 });
      }
      if (!edges.length) continue;

      const rOut = OUTER_R - GAP_HALF;
      const rIn = ISLAND_CLEAR + GAP_HALF;
      const cOut = dist * dist - rOut * rOut;
      const cIn = dist * dist - rIn * rIn;

      // Try a few shape / yaw / stretch combinations and keep the one that fills the cell best.
      let bestFamilyId = 0;
      let bestYaw = 0;
      let bestAz = 1;
      let bestQ: P[] | null = null;
      let bestTmax = -1;
      let bestMaxNormQ = 1;
      for (let trial = 0; trial < SHAPE_TRIALS; trial++) {
        const familyId = Math.floor(rng() * this.families.length);
        const family = this.families[familyId];
        const yaw = rng() * Math.PI * 2;
        const cs = Math.cos(yaw);
        const sn = Math.sin(yaw);
        const az = 0.86 + rng() * 0.14;
        const q: P[] = family.verts.map((v) => {
          const lx = v.x;
          const lz = v.z * az;
          return { x: lx * cs + lz * sn, z: -lx * sn + lz * cs };
        });
        let maxNormQ = 0;
        for (const p of q) maxNormQ = Math.max(maxNormQ, Math.hypot(p.x, p.z));
        if (maxNormQ < 1e-4) continue;
        let tMax = MAX_R / maxNormQ;
        for (const p of q) {
          // Cell boundaries (inset by GAP_HALF).
          for (const e of edges) {
            const dot = p.x * e.nx + p.z * e.nz;
            if (dot < -1e-6) {
              const lim = (e.d0 - GAP_HALF) / -dot;
              if (lim < tMax) tMax = lim;
            }
          }
          // Outer lake boundary.
          {
            const a2 = p.x * p.x + p.z * p.z;
            const b2 = 2 * (site.x * p.x + site.z * p.z);
            const disc = b2 * b2 - 4 * a2 * cOut;
            if (disc > 0) {
              const lim = (-b2 + Math.sqrt(disc)) / (2 * a2);
              if (lim > 0 && lim < tMax) tMax = lim;
            }
          }
          // Island moat.
          if (cIn > 0) {
            const a2 = p.x * p.x + p.z * p.z;
            const b2 = 2 * (site.x * p.x + site.z * p.z);
            if (b2 < 0) {
              const disc = b2 * b2 - 4 * a2 * cIn;
              if (disc > 0) {
                const lim = (-b2 - Math.sqrt(disc)) / (2 * a2);
                if (lim > 0 && lim < tMax) tMax = lim;
              }
            }
          }
        }
        if (tMax > bestTmax) {
          bestTmax = tMax;
          bestFamilyId = familyId;
          bestYaw = yaw;
          bestAz = az;
          bestQ = q;
          bestMaxNormQ = maxNormQ;
        }
      }
      if (!bestQ || bestTmax <= 0.05) {
        skippedFit++;
        continue;
      }
      const familyId = bestFamilyId;
      const family = this.families[familyId];
      const yaw = bestYaw;
      const az = bestAz;
      const ax = 1;
      const q = bestQ;
      const tMax = bestTmax;
      const maxNormQ = bestMaxNormQ;
      const scale = tMax * (0.965 + rng() * 0.035);
      const rMax = scale * maxNormQ;
      if (rMax < MIN_R) {
        skippedFit++;
        continue;
      }

      const polyPts: P[] = q.map((p) => ({ x: site.x + p.x * scale, z: site.z + p.z * scale }));
      if (signedArea(polyPts) < 0) polyPts.reverse();
      const poly = new Float32Array(polyPts.length * 2);
      let inradius = rMax;
      for (let i = 0; i < polyPts.length; i++) {
        poly[i * 2] = polyPts[i].x;
        poly[i * 2 + 1] = polyPts[i].z;
        const a = polyPts[i];
        const b = polyPts[(i + 1) % polyPts.length];
        const ex = b.x - a.x;
        const ez = b.z - a.z;
        const len = Math.hypot(ex, ez) || 1;
        // Signed distance from floe centre to this edge (inside = positive).
        const inDist = (ex * (site.z - a.z) - ez * (site.x - a.x)) / len;
        if (inDist < inradius) inradius = inDist;
      }
      inradius = Math.max(0.35, inradius);

      // Support / collider footprint: this floe's Voronoi patch clipped to the lake.
      let footPts = clipFootprint(cell, OUTER_R, ISLAND_CLEAR);
      let footArea = Math.abs(signedArea(footPts));
      if (footPts.length < 3 || footArea < 0.2) {
        skippedFoot++;
        // Fallback: visible outline expanded a little.
        footPts = offsetPoly(polyPts, 0.16);
      }
      const footprint = new Float32Array(footPts.length * 2);
      for (let i = 0; i < footPts.length; i++) {
        footprint[i * 2] = footPts[i].x;
        footprint[i * 2 + 1] = footPts[i].z;
      }

      const tile: Tile = {
        i: this.tiles.length,
        cx: site.x,
        cz: site.z,
        dist,
        yaw,
        seed: rng(),
        family: familyId,
        instIdx: family.tiles.length,
        ax: scale * ax,
        az: scale * az,
        inradius,
        radius: rMax,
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
      };
      this.tiles.push(tile);
      family.tiles.push(tile.i);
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

    // ---- 4. Colliders: one convex hull per floe footprint -----------------------------------
    const yc = TILE_TOP - TILE_THICK / 2;
    for (const t of this.tiles) {
      const pts: P[] = [];
      for (let i = 0; i < t.footprint.length; i += 2) pts.push({ x: t.footprint[i] - t.cx, z: t.footprint[i + 1] - t.cz });
      let verts = new Float32Array(pts.length * 6);
      for (let i = 0; i < pts.length; i++) {
        const x = pts[i].x;
        const z = pts[i].z;
        verts[i * 6] = x;
        verts[i * 6 + 1] = TILE_THICK / 2;
        verts[i * 6 + 2] = z;
        verts[i * 6 + 3] = x;
        verts[i * 6 + 4] = -TILE_THICK / 2;
        verts[i * 6 + 5] = z;
      }
      let desc = R.ColliderDesc.convexHull(verts);
      if (!desc) {
        const vis: P[] = [];
        for (let i = 0; i < t.poly.length; i += 2) vis.push({ x: t.poly[i] - t.cx, z: t.poly[i + 1] - t.cz });
        const grown = offsetPoly(vis, 0.16);
        verts = new Float32Array(grown.length * 6);
        for (let i = 0; i < grown.length; i++) {
          verts[i * 6] = grown[i].x;
          verts[i * 6 + 1] = TILE_THICK / 2;
          verts[i * 6 + 2] = grown[i].z;
          verts[i * 6 + 3] = grown[i].x;
          verts[i * 6 + 4] = -TILE_THICK / 2;
          verts[i * 6 + 5] = grown[i].z;
        }
        desc = R.ColliderDesc.convexHull(verts) ?? R.ColliderDesc.cylinder(TILE_THICK / 2, Math.max(0.6, t.inradius));
      }
      const col = deps.physics.addStatic(desc, { position: new THREE.Vector3(t.cx, yc, t.cz) });
      col.setEnabled(true);
      this.colliders.set(t.i, col);
    }

    // ---- 5. Visuals: one InstancedMesh per shape family + one crack decal mesh --------------
    for (const f of this.families) {
      const count = Math.max(1, f.tiles.length);
      const mesh = new THREE.InstancedMesh(f.geometry, deps.iceMaterial, count);
      mesh.count = f.tiles.length;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.frustumCulled = false;
      if (mesh.instanceMatrix) mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      f.mesh = mesh;
      if (f.tiles.length) deps.root.add(mesh);
      for (let k = 0; k < f.tiles.length; k++) mesh.setColorAt(k, _c.set('#ffffff'));
      if (mesh.instanceColor) {
        mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
        mesh.instanceColor.needsUpdate = true;
      }
    }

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
    if (this.cracks.instanceColor) {
      this.cracks.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.cracks.instanceColor.needsUpdate = true;
    }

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

  /** Rewrite instance matrices + colours. Cheap enough to run every frame (~150 floes). */
  sync() {
    const t0 = this.clock;
    for (const t of this.tiles) {
      const family = this.families[t.family];
      const mesh = family.mesh;
      if (!mesh) continue;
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
      _e.set(tiltX, t.yaw, tiltZ);
      _q.setFromEuler(_e);
      _s.set(t.ax * shrink, shrink, t.az * shrink);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(t.instIdx, _m);

      // Colour: pristine bright ice → dull grey-blue as it cracks → dark as it goes under.
      // A small per-floe tint keeps the field from looking stamped out.
      const dmg = Math.min(1, t.damage);
      const tint = 0.93 + t.seed * 0.12;
      if (t.state === 'melting') {
        _c.setRGB(0.45, 0.62, 0.76);
      } else if (sunk) {
        _c.setRGB(0.32, 0.46, 0.58);
      } else if (t.state === 'refreezing') {
        _c.setRGB(0.78, 0.93, 1.0);
      } else if (t.damage > 0.02) {
        _c.setRGB((0.92 - dmg * 0.24) * tint, (0.97 - dmg * 0.2) * tint, (1.0 - dmg * 0.1) * tint);
      } else {
        _c.setRGB(0.92 * tint, 0.97 * tint, 1.0 * tint);
      }
      mesh.setColorAt(t.instIdx, _c);

      // Crack decal: invisible until the first hairline, then grows to the full web.
      const visible = (t.state === 'solid' || t.state === 'sinking') && dmg > 0.02;
      let decalScale = 0;
      if (visible) {
        const grow = dmg < STAGE2 ? 0.36 + (dmg / STAGE2) * 0.3 : 0.66 + Math.min(0.28, (dmg - STAGE2) * 1.6);
        decalScale = t.inradius * 0.95 * grow;
      }
      _p.set(t.cx + wobX, y + 0.02, t.cz + wobZ);
      _e.set(tiltX, t.yaw + t.seed * 3, tiltZ);
      _q.setFromEuler(_e);
      _s.set(decalScale, 1, decalScale);
      _m.compose(_p, _q, _s);
      this.cracks.setMatrixAt(t.i, _m);
      const shade = dmg < STAGE2 ? 0.62 : 1.0;
      this.cracks.setColorAt(t.i, _c.setRGB(shade, shade, shade));
    }

    for (const f of this.families) {
      if (!f.mesh) continue;
      f.mesh.instanceMatrix.needsUpdate = true;
      if (f.mesh.instanceColor) f.mesh.instanceColor.needsUpdate = true;
    }
    this.cracks.instanceMatrix.needsUpdate = true;
    if (this.cracks.instanceColor) this.cracks.instanceColor.needsUpdate = true;
  }

  /** Spawn ring: pick distinct solid floes near an even spread of angles. */
  spawnPoints(count: number): { position: THREE.Vector3; yaw: number }[] {
    const out: { position: THREE.Vector3; yaw: number }[] = [];
    const used = new Set<number>();
    const ring = 7.4;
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
    for (const f of this.families) {
      f.geometry.dispose();
      f.mesh?.dispose();
    }
  }
}
