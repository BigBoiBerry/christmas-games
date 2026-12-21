import * as THREE from 'three';
import type { PlayerHandle, RoundContext } from '../types';
import { ENTRY_Z, EXIT_Z, FAR_END, HALF_WIDTH, NEAR_END } from './arena';

export const BOWLS = {
  snow: { radius: 1.17, halfWidth: 1.17, speed: 7.5, push: 8.2, color: 0xe3f5ff },
  flurry: { radius: 0.63, halfWidth: 0.63, speed: 13, push: 7.4, color: 0xe3f5ff },
  cheese: { radius: 1.48, halfWidth: 1.71, speed: 5.6, push: 9.7, color: 0xbe6a35 },
  bounce: { radius: 0.61, halfWidth: 0.82, speed: 9.5, push: 7.9, color: 0xf79849 },
} as const;
export type BowlKind = keyof typeof BOWLS;

export const WIND_UP = 1.05;
export const FLIGHT = 0.46;
const LANES = [-4.65, -2.33, 0, 2.33, 4.65];

export interface Shot {
  readonly kind: BowlKind;
  readonly lane: number;
  readonly sway: number;
  readonly speed: number;
  readonly force: number;
  readonly launch: number;
  readonly hit: Set<string>;
}

export function laneX(shot: Shot, z: number): number {
  return shot.lane + shot.sway * Math.sin((z - ENTRY_Z) * 0.49);
}

export function bowlHeight(shot: Shot, z: number): number {
  const radius = BOWLS[shot.kind].radius;
  if (shot.kind !== 'bounce') return radius + 0.035;
  return radius + 0.07 + 2.05 * Math.abs(Math.sin((z - ENTRY_Z) * 0.79));
}

/** Walkable width the volleys must cover (the pier is +-6 m, the capsule needs ~0.33 m of rail). */
const EDGE = 5.7;

export class BowlingWaves {
  readonly shots: Shot[] = [];
  private next = 2.4;
  private index = 0;
  private lastGap = 0;
  /** Set by the pier-shrink: the walkable half-width stays 6 m, but the far end retracts. */
  farEnd = FAR_END;

  advance(ctx: RoundContext, time: number): Shot[] | undefined {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const shot = this.shots[i];
      if (ENTRY_Z + (time - shot.launch) * shot.speed > EXIT_Z) this.shots.splice(i, 1);
    }
    if (time < this.next) return;

    const turn = ctx.rng() < 0.5 ? -1 : 1;
    // 0 = opening, 1 = full pressure. Reached after ~90 s so the round decides itself well inside 90 s.
    const d = THREE.MathUtils.smoothstep(time, 12, 95);
    const volley: Shot[] = [];
    const add = (kind: BowlKind, lane: number, delay = 0, sway = 0) => {
      const speed = BOWLS[kind].speed * (1 + d * 0.22);
      volley.push({ kind, lane: lane * turn, sway: sway * turn, speed, force: 1, launch: time + WIND_UP + FLIGHT + delay, hit: new Set() });
    };
    const players = ctx.players.filter((player) => player.status === 'playing');
    const victim = () => players[Math.floor(ctx.rng() * players.length)];
    const aimAt = () => THREE.MathUtils.clamp((victim()?.position.x ?? 0) * turn, -4.9, 4.9);
    /** A row of bowls across the pier with one open gap (centre in turn-space, width in metres). */
    const wall = (gap: number, width: number, kinds: BowlKind[], delay = 0) => {
      const sides: [number, number][] = [[gap - width / 2, -1], [gap + width / 2, 1]];
      sides.forEach(([edge, dir], i) => {
        const kind = kinds[i % kinds.length];
        const half = BOWLS[kind].halfWidth + 0.25;
        for (let x = edge + dir * half, n = 0; n < 6; x += dir * half * 2, n++) {
          add(kind, THREE.MathUtils.clamp(x, -EDGE + 0.4, EDGE - 0.4), delay + (i ? 0.1 : 0));
          if (dir * (x + dir * half) >= EDGE) break;
        }
      });
    };
    /** A gap centre that is well away from the previous one, so the whole pack has to travel. */
    const nextGap = (width: number) => {
      const room = EDGE - width / 2 - 0.6;
      let g = (ctx.rng() * 2 - 1) * room;
      if (Math.abs(g - this.lastGap) < 3) g = this.lastGap > 0 ? -room * (0.5 + ctx.rng() * 0.5) : room * (0.5 + ctx.rng() * 0.5);
      this.lastGap = g;
      return g;
    };
    const gapWidth = THREE.MathUtils.lerp(5.2, 3.6, d);

    switch (this.index) {
      case 0:
        add('snow', 0);
        add('snow', -4.65);
        break;
      case 1:
        add('cheese', 3.8);
        add('snow', 0);
        add('flurry', -4.65, 0.3);
        break;
      case 2:
        wall(nextGap(gapWidth), gapWidth, ['snow', 'snow']);
        break;
      case 3:
        wall(nextGap(gapWidth), gapWidth, ['cheese', 'snow']);
        add('bounce', aimAt(), 0.45);
        break;
      default:
        switch (d < 0.3 ? this.index % 3 : this.index % 6) {
          case 0: { // wall of snow with a bouncer thrown into the gap
            const g = nextGap(gapWidth);
            wall(g, gapWidth, ['snow', 'cheese']);
            add('bounce', d > 0.45 ? g : aimAt(), 0.5);
            break;
          }
          case 1: // sweepers crossing each other + a cheese on a player
            add('snow', -2.2, 0, 2.6);
            add('snow', 2.2, 0, -2.6);
            add('cheese', aimAt(), 0.35);
            if (d > 0.5) add('flurry', aimAt(), 0.7);
            break;
          case 2: { // hop wall: flurries everywhere but one gap, then a wheel behind it
            const g = nextGap(gapWidth);
            LANES.forEach((lane, i) => {
              if (Math.abs(lane - g) > gapWidth / 2 - 0.3) add('flurry', lane, i % 2 * 0.24);
            });
            add('flurry', Math.max(-EDGE, Math.min(EDGE, g + (g > 0 ? -3.2 : 3.2))), 0.5);
            add('cheese', aimAt(), 0.55);
            break;
          }
          case 3: { // two lanes + a bouncer
            const g = nextGap(gapWidth + 0.4);
            wall(g, gapWidth + 0.4, ['cheese', 'snow']);
            add('bounce', aimAt(), 0.3);
            add('bounce', g, 0.75);
            break;
          }
          case 4: { // wall, then a second wall with a far-off gap
            const g = nextGap(gapWidth);
            wall(g, gapWidth, ['snow', 'snow']);
            wall(g + (g > 0 ? -2.3 : 2.3), gapWidth, ['cheese', 'snow'], 0.95);
            break;
          }
          case 5: // crossfire: cheese + bouncer on players, sweeper through the middle
            add('cheese', aimAt());
            add('bounce', aimAt(), 0.25);
            add('snow', 0, 0.55, 2.2);
            add('flurry', aimAt() > 0 ? -4.6 : 4.6, 0.9);
            break;
        }
    }

    if (this.index > 1) this.keepGap(volley, THREE.MathUtils.lerp(3.2, 2.3, d));
    this.index++;
    this.next = time + THREE.MathUtils.lerp(5.2, 2.6, d);
    this.shots.push(...volley);
    return volley;
  }

  /** Drop the most recently added bowls until the pack still has an open gap of `need` metres at its depth.
   *  Small flurries do not count: they can be hopped. */
  private keepGap(volley: Shot[], need: number) {
    const free = () => {
      let best = 0;
      for (const z of [0.6, 2.0, 3.4]) {
        const blocked = volley.filter((v) => v.kind !== 'flurry').map((v) => {
          const x = laneX(v, z);
          const half = BOWLS[v.kind].halfWidth + 0.4;
          return [x - half, x + half] as const;
        }).sort((a, b) => a[0] - b[0]);
        let edge = -EDGE - 0.3;
        let widest = 0;
        for (const [lo, hi] of blocked) {
          widest = Math.max(widest, lo - edge);
          edge = Math.max(edge, hi);
        }
        widest = Math.max(widest, EDGE + 0.3 - edge);
        best = best === 0 ? widest : Math.min(best, widest);
      }
      return best;
    };
    while (volley.length > 2 && free() < need) volley.pop();
  }
}

export function applyHits(ctx: RoundContext, shot: Shot, z: number) {
  const spec = BOWLS[shot.kind];
  const x = laneX(shot, z);
  const y = bowlHeight(shot, z);
  for (const player of ctx.players) {
    if (player.status !== 'playing' || shot.hit.has(player.id)) continue;
    const p = player.position;
    if (p.y < -0.52) continue;
    const half = player.motor === 'diving' ? 0.35 : 0.7;
    const capsuleRadius = 0.33;
    const dy = Math.max(0, Math.abs(p.y + half - y) - (half - capsuleRadius));
    const dx = p.x - x;
    const dz = p.z - z;
    const wheel = shot.kind === 'cheese' || shot.kind === 'bounce';
    const hits = wheel
      ? Math.abs(dx) < spec.halfWidth + capsuleRadius && Math.hypot(dy, dz) < spec.radius + capsuleRadius
      : Math.hypot(dx, dy, dz) < spec.radius + capsuleRadius;
    if (!hits) continue;

    shot.hit.add(player.id);
    // A glancing blow sends the player toward an edge. A central hit goes down the dock.
    const side = THREE.MathUtils.clamp(dx / (spec.halfWidth * 0.68), -1, 1);
    const tangent = (laneX(shot, z + 0.1) - x) * 10;
    // ...but even a head-on hit shoves toward the nearest edge, so a clipped player is usually a lost one.
    const outward = THREE.MathUtils.clamp(p.x * 0.5, -0.5, 0.5);
    const impulse = new THREE.Vector3(side * 1.7 + outward + tangent * 0.55, 0, 0.62).normalize().multiplyScalar(spec.push * 1.18 * shot.force);
    impulse.y = 3.6;
    ctx.physics.hit(player, impulse, 0.65);
    ctx.art.effects.puff(ctx.scene, p.clone().setY(p.y + 0.56), {
      color: shot.kind === 'snow' || shot.kind === 'flurry' ? '#edf8ff' : '#ffc475',
      size: 0.65,
    });
  }
}

interface Tactics {
  home: THREE.Vector3;
  target: THREE.Vector3;
  reaction: number;
}

export function makeDodgeBots(ctx: RoundContext, waves: BowlingWaves) {
  const tactics = new Map<string, Tactics>();
  const homes = [-4.65, 4.65, -2.8, 2.8, -0.9, 0.9, -3.75, 3.75, -1.8, 1.8, -0.2, 0.2];
  ctx.players.forEach((player, i) => {
    tactics.set(player.id, {
      home: new THREE.Vector3(homes[i], 0, 0.65 + (i % 3) * 1.65 + ctx.rng() * 0.7),
      target: new THREE.Vector3(),
      reaction: 0.32 + ctx.rng() * 0.47,
    });
  });

  return (player: PlayerHandle): THREE.Vector3 | null => {
    const bot = tactics.get(player.id);
    if (!bot) return null;
    const p = player.position;
    const target = bot.target.copy(bot.home);
    const z = THREE.MathUtils.clamp(p.z, NEAR_END + 0.85, waves.farEnd - 0.9);
    const threats: { x: number; width: number; eta: number; jump: boolean }[] = [];
    for (const shot of waves.shots) {
      const eta = shot.launch + (z - ENTRY_Z) / shot.speed - ctx.elapsed;
      if (eta < -0.14 || eta > bot.reaction + 0.22) continue;
      const spec = BOWLS[shot.kind];
      const bottom = bowlHeight(shot, z) - spec.radius;
      if (bottom > 1.78) continue;
      threats.push({
        x: laneX(shot, z),
        width: spec.halfWidth + 0.49,
        eta,
        jump: shot.kind === 'flurry' || (shot.kind === 'bounce' && bottom < 0.38),
      });
    }
    if (!threats.length) return target;

    // Compare gaps at the bot's depth. Penalize paths that cross a lane too late.
    target.set(p.x, 0, z);
    let best = Infinity;
    for (let x = -HALF_WIDTH + 0.65; x <= HALF_WIDTH - 0.55; x += 0.4) {
      let cost = Math.abs(x - p.x) * 0.59 + Math.abs(x - bot.home.x) * 0.17;
      for (const threat of threats) {
        const reach = Math.max(0, threat.eta - 0.13) * 5.8;
        const atImpact = p.x + THREE.MathUtils.clamp(x - p.x, -reach, reach);
        cost += Math.max(0, threat.width - Math.abs(atImpact - threat.x)) * 8;
        cost += Math.max(0, threat.width - Math.abs(x - threat.x)) * 3;
      }
      if (cost < best) {
        best = cost;
        target.x = x;
      }
    }
    if (threats.some(({ x, width, eta, jump }) => jump && eta > 0.11 && eta < 0.34 && Math.abs(x - p.x) < width)) {
      // Core interprets an elevated target as a jump request. Aim slightly through it.
      target.y = 1.2;
      target.z = Math.max(NEAR_END + 0.85, z - 0.48);
    }
    return target;
  };
}
