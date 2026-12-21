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

export class BowlingWaves {
  readonly shots: Shot[] = [];
  private next = 2.4;
  private index = 0;

  advance(ctx: RoundContext, time: number): Shot[] | undefined {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const shot = this.shots[i];
      if (ENTRY_Z + (time - shot.launch) * shot.speed > EXIT_Z) this.shots.splice(i, 1);
    }
    if (time < this.next) return;

    const turn = ctx.rng() < 0.5 ? -1 : 1;
    const ramp = THREE.MathUtils.smoothstep(time, 15, 87);
    const volley: Shot[] = [];
    // After the opening edge shots, give players room to recover while the paths get busier.
    const force = time < 16 ? 1 : THREE.MathUtils.lerp(0.74, 1, THREE.MathUtils.smoothstep(time, 24, 68));
    const add = (kind: BowlKind, lane: number, delay = 0, sway = 0) => {
      const speed = BOWLS[kind].speed * (0.95 + ramp * 0.18);
      volley.push({ kind, lane: lane * turn, sway: sway * turn, speed, force, launch: time + WIND_UP + FLIGHT + delay, hit: new Set() });
    };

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
        add('flurry', -4.65);
        add('flurry', 2.33);
        add('flurry', -2.33, 0.28);
        break;
      case 3:
        add('bounce', 0);
        add('snow', 3.6, 0.22);
        break;
      default: {
        const players = ctx.players.filter((player) => player.status === 'playing');
        const target = players[Math.floor(ctx.rng() * players.length)];
        const aim = THREE.MathUtils.clamp((target?.position.x ?? 0) * turn, -4.95, 4.95);
        switch (this.index % 4) {
          case 0:
            add('snow', -1.6, 0, 2.1);
            add('snow', 3.85, 0, -1.25);
            if (time > 47) add('flurry', -4.85, 0.46);
            break;
          case 1:
            add('cheese', aim);
            add('flurry', aim > 0 ? -2.45 : 2.45, 0.44);
            if (time > 52) add('flurry', aim > 0 ? -4.7 : 4.7, 0.62);
            break;
          case 2: {
            const gap = Math.floor(ctx.rng() * LANES.length);
            LANES.forEach((lane, i) => {
              if (i !== gap) add('flurry', lane, i % 2 * 0.24);
            });
            break;
          }
          case 3:
            add('bounce', aim);
            add('cheese', aim > 0 ? -3.65 : 3.65, 0.22);
            if (time > 58) add('snow', 0, 0.53);
            break;
        }
      }
    }

    this.index++;
    this.next = time + THREE.MathUtils.lerp(5.5, 2.65, ramp);
    this.shots.push(...volley);
    return volley;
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
    const impulse = new THREE.Vector3(side * 1.18 + tangent * 0.55, 0, 0.83).normalize().multiplyScalar(spec.push * shot.force);
    impulse.y = 3 + shot.force;
    ctx.physics.hit(player, impulse, 0.54);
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
    const z = THREE.MathUtils.clamp(p.z, NEAR_END + 0.85, FAR_END - 0.9);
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
