// Blindleia test/filler bots: explore the grid like a cautious person would. They only use what
// everyone on the TV can see (lit stones, marked fakes, late hint glimmers) — never the hidden
// route — prefer lit stones, avoid marked ones, try unknown neighbours, and pause a beat before
// risking an unknown stone.
import * as THREE from 'three';
import type { PlayerHandle } from '../types';
import { COLS, ROWS, FINISH_EDGE_Z, FINISH_Z, START_EDGE_Z, STONE_TOP, cellAt, colX, neighbours, rowZ } from './layout';
import type { Stone, StoneField } from './stones';

type Brain = {
  target: Stone | null;
  waitUntil: number;
  visited: Set<number>;
  /** Preferred column for the first hop (spreads bots along the shore). */
  lane: number;
  caution: number;
  pondered: boolean;
  /** Hopping from the last row to the far shore. */
  shore: boolean;
};

export class BotPlanner {
  private brains = new Map<PlayerHandle, Brain>();
  private out = new THREE.Vector3();

  constructor(private field: StoneField, private rng: () => number, private now: () => number, private hinted: (s: Stone) => boolean) {}

  private brain(p: PlayerHandle): Brain {
    let b = this.brains.get(p);
    if (!b) {
      b = { target: null, waitUntil: 0, visited: new Set(), lane: Math.floor(this.rng() * COLS), caution: 0.9 + this.rng() * 0.9, pondered: false, shore: false };
      this.brains.set(p, b);
    }
    return b;
  }

  /** What everyone can see about a stone. */
  private known(s: Stone): 'good' | 'bad' | 'unknown' | 'gone' {
    if (s.state === 'revealed') return 'good';
    if (s.state === 'bad') return 'bad';
    if (s.state === 'sunk' || s.state === 'rising' || s.state === 'cracking') return 'gone';
    return this.hinted(s) ? 'good' : 'unknown';
  }

  target(p: PlayerHandle): THREE.Vector3 | null {
    const b = this.brain(p);
    const pos = p.position;
    const t = this.now();
    // Across: walk on to the crown.
    if (pos.z < FINISH_EDGE_Z + 0.2) return this.out.set(pos.x * 0.5, STONE_TOP, FINISH_Z - 2.5);

    const onShore = pos.z > START_EDGE_Z - 0.2 && pos.y > STONE_TOP - 0.5;
    const cell = pos.y > STONE_TOP - 0.45 ? cellAt(pos.x, pos.z) : null;
    const here = cell ? this.field.at(cell.r, cell.c) : null;

    // Back on the start shore after a swim: forget the old plan.
    if (onShore && ((b.target && b.target.r > 0) || b.shore)) {
      b.target = null;
      b.shore = false;
      b.visited.clear();
    }
    if (!p.grounded) {
      if (b.target) return this.approach(p, b.target);
      if (b.shore) return this.out.set(pos.x, STONE_TOP, FINISH_Z - 2.5);
      // No plan mid-air: keep the momentum (never let core's wander steer us back into the water).
      return this.out.set(pos.x + p.velocity.x * 0.1, STONE_TOP, pos.z + p.velocity.z * 0.1);
    }

    if (b.target && here === b.target) {
      b.visited.add(here.index);
      b.target = null;
      // Catch your breath on a lit stone; hesitate longer when the next step is a gamble.
      b.waitUntil = t + 0.3 + this.rng() * 0.45;
    }
    // Last row: the far shore is the next hop.
    if (here && here.r === ROWS - 1 && !b.target) {
      b.shore = true;
      return this.out.set(colX(here.c), STONE_TOP, FINISH_Z - 2.5);
    }
    if (here) b.shore = false;
    if (b.target) {
      const k = this.known(b.target);
      if (k === 'bad' || k === 'gone') b.target = null;
      else return this.approach(p, b.target);
    }
    if (t < b.waitUntil) return here ? this.centre(here) : this.out.copy(pos);

    // Pick the next stone.
    let options: Stone[];
    let fromRow = -1;
    if (here) {
      fromRow = here.r;
      options = neighbours(here.r, here.c).map((c) => this.field.at(c.r, c.c));
    } else if (onShore) {
      options = Array.from({ length: COLS }, (_, c) => this.field.at(0, c));
    } else {
      return null; // in the air / in the water: core handles it
    }
    const ahead = options.filter((s) => s.r > fromRow);
    const side = options.filter((s) => s.r === fromRow && !b.visited.has(s.index));
    const good = (list: Stone[]) => list.filter((s) => this.known(s) === 'good');
    const unknown = (list: Stone[]) => list.filter((s) => this.known(s) === 'unknown');
    const pick = (list: Stone[]) => {
      if (!here) {
        // From the shore: the stone nearest my lane.
        return list.reduce((best, s) => (Math.abs(s.c - b.lane) + this.rng() * 1.5 < Math.abs(best.c - b.lane) + this.rng() * 1.5 ? s : best));
      }
      return list[Math.floor(this.rng() * list.length)];
    };
    let next: Stone | null = null;
    let gamble = false;
    const gAhead = good(ahead);
    const gSide = good(side);
    const uAhead = unknown(ahead);
    const uSide = unknown(side);
    if (gAhead.length) next = pick(gAhead);
    else if (gSide.length) next = pick(gSide);
    else if (uAhead.length) {
      next = pick(uAhead);
      gamble = true;
    } else if (uSide.length) {
      next = pick(uSide);
      gamble = true;
    }
    if (!next) {
      // Boxed in by marked stones: wait for things to change (and for the late hints).
      b.waitUntil = t + 0.6;
      return here ? this.centre(here) : this.out.copy(pos);
    }
    if (gamble && !b.pondered) {
      // Think about it for a moment before stepping into the unknown.
      b.pondered = true;
      b.waitUntil = t + b.caution * (0.5 + this.rng());
      return here ? this.centre(here) : this.out.copy(pos);
    }
    b.pondered = false;
    b.target = next;
    return this.approach(p, next);
  }

  /** On the ground, chase a "carrot" just ahead instead of the stone itself: core's bot then
   *  runs at ~60% speed, so its (always full) jump lands on the next stone rather than two
   *  rows on. In the air it steers for the stone's centre. */
  private approach(p: PlayerHandle, s: Stone) {
    const pos = p.position;
    const c = this.centre(s);
    const dx = c.x - pos.x;
    const dz = c.z - pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return c;
    if (!p.grounded) {
      // Airborne: ask for just the horizontal speed that lands on the centre (the bot's input
      // scales with distance under 0.7 m, so a near point means a slow, exact target speed).
      const g = 26;
      const h = Math.max(0, pos.y - STONE_TOP);
      const vy = p.velocity.y;
      const tLand = Math.max(0.12, (vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * h))) / g);
      const f = Math.min(1, d / tLand / 7);
      return this.out.set(pos.x + (dx / d) * 0.7 * f, STONE_TOP, pos.z + (dz / d) * 0.7 * f);
    }
    if (d < 1.6) return c;
    return this.out.set(pos.x + (dx / d) * 0.5, STONE_TOP, pos.z + (dz / d) * 0.5);
  }

  private centre(s: Stone) {
    return this.out.set(colX(s.c), STONE_TOP, rowZ(s.r));
  }

  forget(p: PlayerHandle) {
    this.brains.delete(p);
  }
}
