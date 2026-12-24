// Test bots: follow the round's botPath (races) or botTarget (survival/team), jump when blocked
// or at gaps, wait for moving platforms, occasionally dive, grab/carry when a target asks for it.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { NEUTRAL_INPUT, type InputState } from '../../../shared/protocol';
import type { RoundInstance } from '../rounds/types';
import type { PhysicsWorld } from '../engine/physics';
import type { Rng } from '../engine/rng';
import type { InputSource } from './input';
import type { PlayerController } from './controller';
import { RUN_SPEED } from './tuning';

export interface BotEnv {
  readonly physics: PhysicsWorld;
  readonly instance: RoundInstance | null;
  readonly controlEnabled: boolean;
  readonly time: number;
  readonly players: readonly PlayerController[];
  readonly camForward: THREE.Vector3;
  readonly camRight: THREE.Vector3;
  /** Lobby / arena wander centre. */
  readonly wanderCenter: THREE.Vector3;
  readonly wanderRadius: number;
}

const _to = new THREE.Vector3();
const _p = new THREE.Vector3();

export class BotBrain implements InputSource {
  readonly kind = 'bot' as const;
  readonly worldMove = new THREE.Vector2();
  private state: InputState = { ...NEUTRAL_INPUT };
  private wp = 0;
  private lastPos = new THREE.Vector3();
  private stuckT = 0;
  private jumpHold = 0;
  private jumpCd = 0;
  private diveIn = -1;
  private waitT = 0;
  private wanderTarget: THREE.Vector3 | null = null;
  private wanderT = 0;
  private grabbing = false;
  private grabReleaseT = 0;
  private readonly skill: number;
  private readonly phase: number;
  private readonly wobble: number;
  private readonly aggro: number;
  /** Sideways offset from the racing line so bots don't run single file. */
  private readonly lane: number;
  private readonly laneTarget = new THREE.Vector3();

  constructor(private rng: Rng) {
    // Slowed 2026-12-22 (user: bots too fast): humans should usually beat them.
    this.skill = 0.74 + rng() * 0.14;
    this.phase = rng() * 100;
    this.wobble = 0.08 + rng() * 0.16;
    this.aggro = rng();
    this.lane = (rng() - 0.5) * 1.8;
  }

  read(): InputState {
    return this.state;
  }

  reset() {
    this.wp = 0;
    this.stuckT = 0;
    this.jumpHold = 0;
    this.diveIn = -1;
    this.waitT = 0;
    this.wanderTarget = null;
    this.grabbing = false;
    this.state = { ...NEUTRAL_INPUT };
    this.worldMove.set(0, 0);
  }

  think(p: PlayerController, env: BotEnv, dt: number) {
    if (!p.active || !env.controlEnabled || p.motor === 'tumbling') {
      this.state = { ...NEUTRAL_INPUT };
      this.worldMove.set(0, 0);
      this.lastPos.copy(p.position);
      return;
    }
    const rng = this.rng;
    const pos = p.position;
    // Teleported (respawn)? Re-sync the waypoint.
    const teleported = this.lastPos.distanceToSquared(pos) > 9;
    this.lastPos.copy(pos);

    let target: THREE.Vector3 | null = null;
    let wantGrab = false;
    const path = env.instance?.botPath;
    const usingPath = !!path && path.length > 0;
    if (usingPath) {
      if (teleported) this.wp = this.nearestWaypoint(path, pos);
      while (this.wp < path.length - 1 && this.passed(path, this.wp, pos)) this.wp++;
      target = this.withLane(path, this.wp);
    } else if (env.instance?.botTarget) {
      target = env.instance.botTarget(p);
      if (target) wantGrab = true;
    }
    if (!target) target = this.wander(pos, env, dt);

    _to.subVectors(target, pos);
    const dy = _to.y;
    _to.y = 0;
    const dist = _to.length();
    let speed = this.skill * (env.instance?.botSpeed ?? 1) * (dist < 0.7 ? dist / 0.7 : 1);
    if (dist > 1e-3) _to.divideScalar(dist);
    // Organic wobble.
    const wob = Math.sin(env.time * 1.7 + this.phase) * this.wobble;
    const c = Math.cos(wob);
    const s = Math.sin(wob);
    const dx = _to.x * c - _to.z * s;
    const dz = _to.x * s + _to.z * c;
    _to.set(dx, 0, dz);

    let jump = false;
    let dive = false;
    this.jumpCd -= dt;
    if (this.jumpHold > 0) {
      this.jumpHold -= dt;
      jump = true;
    }
    if (this.diveIn > 0) {
      this.diveIn -= dt;
      if (this.diveIn <= 0) dive = true;
    }

    if (p.grounded && this.jumpHold <= 0 && this.jumpCd <= 0 && speed > 0.3) {
      const hs = Math.hypot(p.velocity.x, p.velocity.z);
      this.stuckT = hs < 1.2 ? this.stuckT + dt : 0;
      let doJump = this.stuckT > 0.2;
      const below = this.groundBelow(env.physics, p, pos, _to, 0.9, dy < -1 ? 8 : 2.5);
      const drop = env.instance?.botEdgeDrop;
      const edgeAhead = below === null || (drop !== undefined && dy > -drop && below - 0.6 > drop);
      if (edgeAhead && dy > -1) {
        // Look for somewhere to land.
        let land = -1;
        for (const d of [1.6, 2.4, 3.2, 4.0, 4.8, 5.6]) {
          const h = this.groundBelow(env.physics, p, pos, _to, d, 3);
          if (h !== null && (drop === undefined || h - 0.6 <= drop)) {
            land = d;
            break;
          }
        }
        if (land < 0) {
          // Nothing to land on (moving platform away?): wait at the edge for a bit.
          this.waitT += dt;
          if (this.waitT < 3.5) speed = 0;
          else doJump = true;
        } else {
          this.waitT = 0;
          doJump = true;
          if (land > 4.2) this.diveIn = 0.3;
        }
      } else {
        this.waitT = 0;
      }
      if (dy > 0.6 && dist < 3.2) doJump = true;
      // A flourish near a precise target can carry us right over a small floe.
      if (rng() < 0.0025 && (!env.instance?.botTarget || dist > 2)) doJump = true;
      if (doJump) {
        this.jumpHold = 0.3;
        this.jumpCd = 0.35;
        this.stuckT = 0;
        jump = true;
      } else if (usingPath && dist > 6 && rng() < 0.0012 + this.aggro * 0.0015) {
        dive = true;
      }
    }

    // Tackle-happy bots dive at nearby carriers in team rounds.
    if (!usingPath && p.grounded && !p.carrying) {
      for (const o of env.players) {
        if (o === p || !o.carrying || !o.active) continue;
        if (o.team && p.team && o.team === p.team) continue;
        _p.subVectors(o.position, pos).setY(0);
        if (_p.length() < 2.2 && rng() < 0.05) {
          _to.copy(_p.normalize());
          dive = true;
        }
      }
    }

    // Grab logic: hold grab while carrying; release near the target.
    let grab = false;
    if (wantGrab) {
      if (p.carrying) {
        grab = dist > 1.4;
      } else if (this.grabReleaseT > 0) {
        this.grabReleaseT -= dt;
      } else {
        const near = env.physics.grabbables.some((g) => {
          g.object.getWorldPosition(_p);
          return _p.distanceTo(pos) < (g.radius ?? 1.2) + 0.8;
        });
        if (near) {
          grab = true;
          if (this.grabbing && !p.carrying) {
            // Pressed but got nothing: let go and retry.
            this.grabReleaseT = 0.25;
            grab = false;
          }
        }
      }
    }
    this.grabbing = grab;

    this.worldMove.set(_to.x * speed, _to.z * speed);
    const mx = _to.x * env.camRight.x + _to.z * env.camRight.z;
    const my = _to.x * env.camForward.x + _to.z * env.camForward.z;
    this.state = { moveX: mx * speed, moveY: my * speed, jump, dive, grab };
  }

  private withLane(path: THREE.Vector3[], i: number): THREE.Vector3 {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(path.length - 1, i + (i === 0 ? 1 : 0))];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    this.laneTarget.copy(path[i]);
    if (len > 0.5) {
      this.laneTarget.x += (-dz / len) * this.lane;
      this.laneTarget.z += (dx / len) * this.lane;
    }
    return this.laneTarget;
  }

  private passed(path: THREE.Vector3[], i: number, pos: THREE.Vector3) {
    const a = path[i];
    const dx = pos.x - a.x;
    const dz = pos.z - a.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < 1.4 * 1.4 && Math.abs(pos.y - a.y) < 1.6) return true;
    const b = path[i + 1];
    const sx = b.x - a.x;
    const sz = b.z - a.z;
    const sl = Math.hypot(sx, sz) || 1;
    // Beyond the waypoint along the next segment, close enough, and not below it.
    return (dx * sx + dz * sz) / sl > 0.2 && d2 < 36 && pos.y > a.y - 0.8;
  }

  private nearestWaypoint(path: THREE.Vector3[], pos: THREE.Vector3) {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < path.length; i++) {
      const d = path[i].distanceToSquared(pos);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  private groundBelow(ph: PhysicsWorld, p: PlayerController, pos: THREE.Vector3, dir: THREE.Vector3, ahead: number, depth: number): number | null {
    const ray = new RAPIER.Ray({ x: pos.x + dir.x * ahead, y: pos.y + 0.6, z: pos.z + dir.z * ahead }, { x: 0, y: -1, z: 0 });
    const hit = ph.world.castRay(ray, depth + 0.6, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, p.body, (c) => !ph.playerFromCollider(c));
    return hit ? hit.timeOfImpact : null;
  }

  private wander(pos: THREE.Vector3, env: BotEnv, dt: number): THREE.Vector3 {
    this.wanderT -= dt;
    if (!this.wanderTarget || this.wanderT <= 0 || this.wanderTarget.distanceTo(pos) < 1) {
      const a = this.rng() * Math.PI * 2;
      const r = Math.sqrt(this.rng()) * env.wanderRadius;
      this.wanderTarget = new THREE.Vector3(env.wanderCenter.x + Math.cos(a) * r, env.wanderCenter.y, env.wanderCenter.z + Math.sin(a) * r);
      this.wanderT = 2 + this.rng() * 4;
    }
    return this.wanderTarget;
  }
}

export const BOT_SPEED_HINT = RUN_SPEED;
