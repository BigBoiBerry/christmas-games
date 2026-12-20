// The ice field: a hex grid of floes over the lake, each with its own crack damage, sink and
// refreeze animation. One InstancedMesh for the ice, one for the crack decals, one static
// cylinder collider per tile that is simply enabled/disabled as the tile sinks and refreezes.
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsHelpers, PlayerHandle } from '../types';

export const HEX_R = 1.15; // circumradius of a hex tile
export const HEX_IN = HEX_R * 0.8660254; // inradius (flat side)
const SQ3 = Math.sqrt(3);
export const LAKE_R = 15.0; // tile centres stay inside this radius
export const WATER_Y = -2.6;
export const TILE_TOP = 0;
export const TILE_THICK = 0.34;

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
  /** Distance of the tile centre from the lake centre. */
  readonly dist: number;
  /** Per-tile decal rotation. */
  readonly yaw: number;
  /** Small per-tile colour/wobble variation. */
  readonly seed: number;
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

const _c = new THREE.Color();

const easeIn = (t: number) => t * t;
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);

export class IceField {
  readonly tiles: Tile[] = [];
  readonly mesh: THREE.InstancedMesh;
  readonly cracks: THREE.InstancedMesh;
  private readonly buckets = new Map<number, number[]>();
  private readonly colliders = new Map<number, RAPIER.Collider>();
  private readonly dummy = new THREE.Object3D();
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

    // ---- layout: pointy-top hex grid, clipped to the lake, with irregular missing floes.
    for (let q = -14; q <= 14; q++) {
      for (let r = -14; r <= 14; r++) {
        const cx = SQ3 * HEX_R * (q + r / 2);
        const cz = 1.5 * HEX_R * r;
        const dist = Math.hypot(cx, cz);
        if (dist > LAKE_R) continue;
        // Keep the island and its shoreline clear.
        if (dist < 3.05) continue;
        // Irregular gaps: a few floes simply are not there.
        const holeChance = dist < 4.2 ? 0.34 : dist > LAKE_R - 1.4 ? 0.22 : 0.07;
        if (rng() < holeChance) continue;
        // Thin out clumps so gaps read as floes, not a checkerboard.
        if (dist > 4.2 && rng() < 0.05) continue;
        this.tiles.push({
          i: this.tiles.length,
          cx,
          cz,
          dist,
          yaw: rng() * Math.PI * 2,
          seed: rng(),
          state: 'solid',
          damage: 0,
          t: 0,
          sunkFor: 0,
          y: 0,
          occupants: 0,
          stage: 0,
        });
      }
    }

    // Spatial buckets for O(1) "which tile is this point over" lookups.
    for (const t of this.tiles) {
      const key = this.bucketKey(t.cx, t.cz);
      const list = this.buckets.get(key);
      if (list) list.push(t.i);
      else this.buckets.set(key, [t.i]);
    }

    // ---- colliders: one cylinder per floe, toggled on and off.
    const R = deps.RAPIER;
    for (const t of this.tiles) {
      const col = deps.physics.addStatic(R.ColliderDesc.cylinder(TILE_THICK / 2, HEX_IN * 0.97), {
        position: new THREE.Vector3(t.cx, TILE_TOP - TILE_THICK / 2, t.cz),
      });
      col.setEnabled(true);
      this.colliders.set(t.i, col);
    }

    // ---- visuals
    const geo = new THREE.CylinderGeometry(HEX_R * 0.955, HEX_R * 0.93, TILE_THICK, 6, 1, false);
    geo.rotateY(Math.PI / 6);
    geo.translate(0, -TILE_THICK / 2, 0); // top face at y = 0
    this.mesh = new THREE.InstancedMesh(geo, deps.iceMaterial, this.tiles.length);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.frustumCulled = false;
    deps.root.add(this.mesh);

    const crackGeo = new THREE.PlaneGeometry(2.02, 2.02);
    crackGeo.rotateX(-Math.PI / 2);
    const crackMat = new THREE.MeshBasicMaterial({
      map: deps.crackTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.95,
      color: '#ffffff',
    });
    this.cracks = new THREE.InstancedMesh(crackGeo, crackMat, this.tiles.length);
    this.cracks.frustumCulled = false;
    this.cracks.renderOrder = 1;
    deps.root.add(this.cracks);

    for (const t of this.tiles) {
      this.mesh.setColorAt(t.i, _c.set('#ffffff'));
      this.cracks.setColorAt(t.i, _c.set('#ffffff'));
    }
    this.sync();
  }

  private bucketKey(x: number, z: number) {
    const bx = Math.floor(x / (HEX_R * 2));
    const bz = Math.floor(z / (HEX_R * 2));
    return bx * 1024 + (bz + 512);
  }

  /** Tile under a point (ignoring state), or null over open water. */
  tileAt(x: number, z: number, radius = HEX_IN * 0.92): Tile | null {
    const bx = Math.floor(x / (HEX_R * 2));
    const bz = Math.floor(z / (HEX_R * 2));
    let best: Tile | null = null;
    let bestD = radius * radius;
    for (let ix = bx - 1; ix <= bx + 1; ix++) {
      for (let iz = bz - 1; iz <= bz + 1; iz++) {
        const list = this.buckets.get(ix * 1024 + (iz + 512));
        if (!list) continue;
        for (const i of list) {
          const t = this.tiles[i];
          const d = (t.cx - x) ** 2 + (t.cz - z) ** 2;
          if (d < bestD) {
            bestD = d;
            best = t;
          }
        }
      }
    }
    return best;
  }

  /** Add a player's weight to whatever floe they stand on. */
  contact(p: PlayerHandle, dt: number): Tile | null {
    if (!p.grounded) return null;
    const pos = p.position;
    if (pos.y > TILE_TOP + 0.55 || pos.y < TILE_TOP - 0.8) return null;
    const t = this.tileAt(pos.x, pos.z);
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

  /** Solid, uncracked ground here? Used by bots and the snowball AI. */
  isSafe(x: number, z: number, minHealth = 0.25): boolean {
    const t = this.tileAt(x, z);
    return !!t && t.state === 'solid' && 1 - t.damage > minHealth;
  }

  /** Rewrite instance matrices + colours. Cheap enough to run every frame (≈200 tiles). */
  sync() {
    const d = this.dummy;
    for (const t of this.tiles) {
      const sunk = t.state === 'sinking' || t.state === 'gone' || t.state === 'melting';
      const shrink = t.state === 'melting' ? 1 - Math.min(0.35, t.t * 0.16) : 1;
      // Wobble when badly cracked: the floe is barely holding.
      let tilt = 0;
      let wobble = 0;
      if (t.state === 'solid' && t.damage > STAGE2) {
        const k = (t.damage - STAGE2) / (1 - STAGE2);
        wobble = Math.sin(this.clock * 9 + t.seed * 40) * 0.012 * k;
        tilt = Math.sin(this.clock * 6.5 + t.seed * 25) * 0.016 * k;
      }
      d.position.set(t.cx + wobble, t.y, t.cz + wobble * 0.6);
      d.rotation.set(tilt * 0.6, t.yaw * 0.02, tilt);
      d.scale.setScalar(shrink);
      d.updateMatrix();
      this.mesh.setMatrixAt(t.i, d.matrix);

      // Colour: pristine bright ice → dull grey-blue as it cracks → dark as it goes under.
      const dmg = Math.min(1, t.damage);
      if (t.state === 'melting') {
        _c.setRGB(0.45, 0.62, 0.76);
      } else if (sunk) {
        _c.setRGB(0.32, 0.46, 0.58);
      } else if (t.state === 'refreezing') {
        _c.setRGB(0.78, 0.93, 1.0);
      } else {
        _c.setRGB(0.92 - dmg * 0.24, 0.97 - dmg * 0.2, 1.0 - dmg * 0.1);
      }
      this.mesh.setColorAt(t.i, _c);

      // Crack decal: invisible until the first crack, then a small hairline, then the full web.
      const visible = !sunk && t.state !== 'refreezing' && dmg > 0.02;
      const scale = !visible ? 0 : dmg < STAGE2 ? 0.34 + (dmg / STAGE2) * 0.36 : 0.72 + Math.min(0.28, (dmg - STAGE2) * 1.6);
      d.position.set(t.cx, t.y + 0.012, t.cz);
      d.rotation.set(0, t.yaw, 0);
      d.scale.set(scale, 1, scale);
      d.updateMatrix();
      this.cracks.setMatrixAt(t.i, d.matrix);
      const shade = dmg < STAGE2 ? 0.62 : 1.0;
      this.cracks.setColorAt(t.i, _c.setRGB(shade, shade, shade));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.cracks.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    if (this.cracks.instanceColor) this.cracks.instanceColor.needsUpdate = true;
  }

  /** Spawn ring: pick evenly spread solid floes at a comfortable radius. */
  spawnPoints(count: number): { position: THREE.Vector3; yaw: number }[] {
    const out: { position: THREE.Vector3; yaw: number }[] = [];
    const ring = 7.4;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.35;
      const tx = Math.cos(a) * ring;
      const tz = Math.sin(a) * ring;
      let best: Tile | null = null;
      let bestD = Infinity;
      for (const t of this.tiles) {
        if (t.state !== 'solid') continue;
        const d = (t.cx - tx) ** 2 + (t.cz - tz) ** 2;
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
      const p = best ? new THREE.Vector3(best.cx, TILE_TOP + 0.03, best.cz) : new THREE.Vector3(tx, TILE_TOP + 0.03, tz);
      // Faces point at the TV (+Z), so everyone can see everyone.
      out.push({ position: p, yaw: Math.PI });
    }
    return out;
  }

  private reachable(pos: THREE.Vector3, t: Tile): boolean {
    const dx = t.cx - pos.x;
    const dz = t.cz - pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.01) return true;
    const ux = dx / d;
    const uz = dz / d;
    // Find the first gap on the way.
    let gap = -1;
    for (let s = 0.55; s < d - 0.3; s += 0.25) {
      const tt = this.tileAt(pos.x + ux * s, pos.z + uz * s);
      if (!tt || tt.state !== 'solid' || 1 - tt.damage < 0.14) {
        gap = s;
        break;
      }
    }
    if (gap < 0) return true; // solid walk all the way
    // The bot leaps when the ground 0.9 m ahead is missing; a full jump carries ~4.9 m, so it
    // touches down about 4.0 m past the gap's near edge. Aim the target at that landing spot.
    const landD = gap + 4.0;
    if (Math.abs(landD - d) > 1.7) return false;
    const land = this.tileAt(pos.x + ux * landD, pos.z + uz * landD, HEX_IN * 0.74);
    return !!land && land.state === 'solid' && 1 - land.damage > 0.42;
  }

  /**
   * Bot steering: pick a solid floe that is close, barely cracked, not crowded, inside the
   * melting ring and actually reachable. Bots keep their pick for a moment so they do not dither.
   */
  botTarget(p: PlayerHandle): THREE.Vector3 | null {
    const pos = p.position;
    if (pos.y < TILE_TOP - 1.5) return null;
    const now = this.clock;
    const cached = this.targetCache.get(p.id);
    if (cached && now < cached.until) {
      const t = this.tileAt(cached.x, cached.z);
      if (t && t.state === 'solid' && 1 - t.damage > 0.18) return new THREE.Vector3(t.cx, TILE_TOP + 0.03, t.cz);
    }

    const cands: { t: Tile; s: number }[] = [];
    const hx = cached ? cached.x - pos.x : 0;
    const hz = cached ? cached.z - pos.z : 0;
    const hl = Math.hypot(hx, hz) || 1;
    for (const t of this.tiles) {
      if (t.state !== 'solid') continue;
      const dx = t.cx - pos.x;
      const dz = t.cz - pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.5 || d > 6.2) continue;
      const health = 1 - t.damage;
      let score = health * 4.6 - d * 0.42 - t.occupants * 1.2;
      // The island is always safe: fine as a last resort, boring as a home.
      if (t.dist < 3.2) score -= 2.8;
      // Do not get stranded outside the melting ring.
      if (t.dist > this.meltRadius - 1.2) score -= 14;
      // Keep heading roughly the same way so bots do not zig-zag.
      score += ((dx / d) * hx + (dz / d) * hz) / hl * 0.7;
      score += t.seed * 0.3;
      cands.push({ t, s: score });
    }
    cands.sort((a, b) => b.s - a.s);
    let chosen: Tile | null = null;
    const limit = Math.min(cands.length, 18);
    for (let i = 0; i < limit; i++) {
      if (this.reachable(pos, cands[i].t)) {
        chosen = cands[i].t;
        break;
      }
    }
    if (!chosen) {
      // Nowhere safe to go: hold still rather than run blind into open water.
      this.targetCache.set(p.id, { x: pos.x, z: pos.z, until: now + 0.3 });
      return pos.clone();
    }
    this.targetCache.set(p.id, { x: chosen.cx, z: chosen.cz, until: now + 0.6 });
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
    this.mesh.dispose();
    this.cracks.dispose();
  }
}
