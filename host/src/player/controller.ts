// Physics player controller: Rapier dynamic capsule driven by velocity, with jump (coyote +
// buffer + variable height), dive, grab/carry, tumble/get-up, surfaces and moving-platform carry.
// One controller per player for the whole show; attach()/detach() per round world.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { NEUTRAL_INPUT, type InputState, type PlayerProfile, type PlayerRoundStatus } from '../../../shared/protocol';
import type { CharacterVisual, LocomotionSample, MotorState } from '../character/types';
import type { SfxName } from '../audio/types';
import type { Grabbable, SpawnPoint, Surface, Team } from '../rounds/types';
import type { PhysicsWorld, PhysPlayer } from '../engine/physics';
import type { InputSource } from './input';
import * as T from './tuning';

/** What the controller needs from the running round. */
export interface PlayerWorld {
  readonly physics: PhysicsWorld;
  /** Camera basis on the ground plane (unit vectors) for camera-relative sticks. */
  readonly camForward: THREE.Vector3;
  readonly camRight: THREE.Vector3;
  /** False during intro/countdown/results: players stand still. */
  readonly controlEnabled: boolean;
  readonly players: readonly PlayerController[];
  readonly killY: number;
  playerOut(p: PlayerController): void;
  findFreeSpot(around: THREE.Vector3, self: PlayerController): THREE.Vector3;
  sfx(name: SfxName, opts?: { volume?: number; rate?: number }): void;
  puff(at: THREE.Vector3, opts?: { color?: THREE.ColorRepresentation; size?: number }): void;
  haptic(p: PlayerController, pattern: number[]): void;
}

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();

function moveTowards2(x: number, z: number, tx: number, tz: number, maxDelta: number, out: THREE.Vector3) {
  const dx = tx - x;
  const dz = tz - z;
  const d = Math.hypot(dx, dz);
  if (d <= maxDelta || d < 1e-6) return out.set(tx, 0, tz);
  return out.set(x + (dx / d) * maxDelta, 0, z + (dz / d) * maxDelta);
}

function wrapAngle(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function turnTowards(cur: number, target: number, maxStep: number) {
  const d = wrapAngle(target - cur);
  if (Math.abs(d) <= maxStep) return target;
  return cur + Math.sign(d) * maxStep;
}

interface PendingContact {
  other: RAPIER.Collider;
  normal: THREE.Vector3;
}

export class PlayerController implements PhysPlayer {
  readonly id: string;
  profile: PlayerProfile;
  readonly isBot: boolean;
  source: InputSource;
  visual: CharacterVisual | null = null;

  body!: RAPIER.RigidBody;
  collider: RAPIER.Collider | null = null;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  grounded = false;
  motor: MotorState = 'ground';
  status: PlayerRoundStatus = 'waiting';
  team: Team | null = null;
  input: InputState = { ...NEUTRAL_INPUT };
  carrying: Grabbable | null = null;

  /** Visual yaw (rotation about +Y applied to the +Z-facing character). */
  facing = Math.PI;
  speedMult = 1;
  checkpoint = { position: new THREE.Vector3(), yaw: 0 };
  /** Set by core for UI: was this player hidden after finishing/elimination? */
  hidden = false;
  /** Max progress along the course (rail arc length), maintained by the runtime. */
  progress = 0;

  private w: PlayerWorld | null = null;
  private readonly prevFeet = new THREE.Vector3();
  private readonly curFeet = new THREE.Vector3();
  private readonly prevBodyQuat = new THREE.Quaternion();
  private readonly bodyQuat = new THREE.Quaternion();
  private readonly tilt = new THREE.Quaternion();
  private readonly vSet = new THREE.Vector3();
  private readonly moveDir = new THREE.Vector3();
  private readonly groundNormal = new THREE.Vector3(0, 1, 0);
  private readonly platVel = new THREE.Vector3();
  private groundCollider: RAPIER.Collider | null = null;
  private contactGround = false;
  private prevInput: InputState = { ...NEUTRAL_INPUT };
  private jumpBuffer = 0;
  private coyote = 0;
  private jumpCut = false;
  private groundSuppress = 0;
  private airTime = 0;
  private airDiveUsed = false;
  private diveCooldown = 0;
  private diveT = 0;
  private diveSlide = 0;
  private diveShape = false;
  private tumbleT = 0;
  private tumbleElapsed = 0;
  private getUpT = 0;
  private stunT = 0;
  private invulnT = 0;
  private idleT = 0;
  tumbles = 0;
  falls = 0;
  private prevVy = 0;
  private grabCooldown = 0;
  private holdT = 0;
  holding: PlayerController | null = null;
  heldBy: PlayerController | null = null;
  private grabPose = false;
  private flagJumped = false;
  private flagLanded = false;
  private tackleLast = new Map<string, number>();
  private lastBounce = -1;
  private carryParent = new Map<Grabbable, THREE.Object3D | null>();
  private deco: { crown: boolean; teamColor: string | null; ghost: boolean } = { crown: false, teamColor: null, ghost: false };
  private probe = new RAPIER.Ball(0.3);
  private readonly sample: LocomotionSample = {
    velocity: new THREE.Vector3(),
    grounded: true,
    state: 'ground',
    jumped: false,
    landed: false,
    carrying: false,
  };
  private pending: PendingContact[] = [];

  constructor(profile: PlayerProfile, source: InputSource, isBot: boolean) {
    this.id = profile.id;
    this.profile = profile;
    this.source = source;
    this.isBot = isBot;
  }

  get attached() {
    return this.w !== null && this.collider !== null;
  }

  /** Active = in the world and still competing. */
  get active() {
    return this.attached && this.status !== 'finished' && this.status !== 'eliminated' && this.status !== 'spectating';
  }

  // ---- lifecycle --------------------------------------------------------------
  attach(w: PlayerWorld, spawn: SpawnPoint) {
    this.w = w;
    const R = w.physics.RAPIER;
    const p = spawn.position;
    this.body = w.physics.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y + T.CENTER_HEIGHT, p.z)
        .lockRotations()
        .setCcdEnabled(true)
        .setCanSleep(false)
        .setAngularDamping(1.5),
    );
    this.collider = w.physics.world.createCollider(
      R.ColliderDesc.capsule(T.CAPSULE_HALF, T.CAPSULE_RADIUS)
        .setFriction(0)
        .setFrictionCombineRule(R.CoefficientCombineRule.Min)
        .setRestitution(0)
        .setRestitutionCombineRule(R.CoefficientCombineRule.Min)
        .setMass(T.PLAYER_MASS),
      this.body,
    );
    w.physics.registerPlayer(this, this.collider);
    this.motor = 'ground';
    this.diveShape = false;
    this.tumbleT = this.getUpT = this.stunT = this.invulnT = 0;
    this.speedMult = 1;
    this.carrying = null;
    this.holding = this.heldBy = null;
    this.hidden = false;
    this.progress = 0;
    this.idleT = this.tumbles = this.falls = 0;
    this.visual?.stopEmote();
    this.tilt.identity();
    this.teleport(p, spawn.yaw);
    this.setCheckpoint(p, spawn.yaw);
    if (this.visual) this.visual.object.visible = true;
    this.setDeco({ ghost: false });
  }

  detach() {
    if (this.collider && this.w) this.w.physics.unregisterPlayer(this.collider);
    this.carrying = null;
    this.carryParent.clear();
    this.holding = this.heldBy = null;
    this.collider = null;
    this.groundCollider = null;
    this.w = null;
    this.motor = 'ground';
    this.tilt.identity();
  }

  // ---- PlayerHandle -------------------------------------------------------------
  teleport(position: THREE.Vector3, yaw?: number) {
    if (!this.collider) return;
    const b = this.body;
    if (this.motor === 'tumbling' || this.motor === 'getting-up' || this.motor === 'diving') {
      this.motor = 'air';
      this.setDiveShape(false);
    }
    b.lockRotations(true, true);
    b.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    b.setTranslation({ x: position.x, y: position.y + T.CENTER_HEIGHT, z: position.z }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.vSet.set(0, 0, 0);
    this.prevFeet.copy(position);
    this.curFeet.copy(position);
    this.position.copy(position);
    this.velocity.set(0, 0, 0);
    this.bodyQuat.identity();
    this.prevBodyQuat.identity();
    this.tilt.identity();
    if (yaw !== undefined) this.facing = yaw + Math.PI;
    this.grounded = false;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.groundSuppress = 0;
  }

  setCheckpoint(position: THREE.Vector3, yaw?: number) {
    this.checkpoint.position.copy(position);
    if (yaw !== undefined) this.checkpoint.yaw = yaw;
  }

  drop() {
    const g = this.carrying;
    if (!g) return;
    this.carrying = null;
    const parent = this.carryParent.get(g) ?? null;
    this.carryParent.delete(g);
    const obj = g.object;
    // World transform where it was carried, nudged forward.
    obj.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    obj.matrixWorld.decompose(pos, quat, _v);
    const fwd = this.facingDir(_v2);
    pos.addScaledVector(fwd, 0.35);
    if (parent) parent.attach(obj);
    else obj.removeFromParent();
    if (obj.parent) {
      obj.parent.updateWorldMatrix(true, false);
      obj.position.copy(pos);
      obj.parent.worldToLocal(obj.position);
    }
    if (g.body && this.w) {
      const vel = this.velocity.clone().setY(Math.max(0, this.velocity.y)).addScaledVector(fwd, 2.5);
      vel.y += 2.5;
      this.w.physics.placeBody(g.body, pos, quat, vel);
    }
    g.onDrop?.(this);
  }

  setSpeedMultiplier(m: number) {
    this.speedMult = Math.max(0, m);
  }

  applyHit(deltaV: THREE.Vector3, tumbleSec?: number) {
    if (!this.collider || !this.active || !this.body.isEnabled()) return;
    if (this.invulnT > 0 && !(tumbleSec && tumbleSec > 0)) return;
    const lv = this.body.linvel();
    this.body.setLinvel({ x: lv.x + deltaV.x, y: lv.y + deltaV.y, z: lv.z + deltaV.z }, true);
    this.vSet.add(deltaV);
    if (deltaV.y > 0.5) {
      this.groundSuppress = 0.12;
      this.grounded = false;
    }
    if (tumbleSec && tumbleSec > 0) this.startTumble(tumbleSec, deltaV);
    else this.stunT = Math.max(this.stunT, 0.12 + deltaV.length() * 0.025);
  }

  // ---- decorations / show helpers ----------------------------------------------
  setDeco(d: Partial<{ crown: boolean; teamColor: string | null; ghost: boolean }>) {
    Object.assign(this.deco, d);
    this.visual?.setDecoration({ ...this.deco });
  }

  /** Freeze in place (finished / eliminated). Body stops colliding. */
  freeze(motor: MotorState) {
    this.drop();
    this.releaseHold();
    if (this.heldBy) this.heldBy.releaseHold();
    this.motor = motor;
    this.tilt.identity();
    if (this.collider) {
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      this.body.setEnabled(false);
    }
    this.velocity.set(0, 0, 0);
    this.prevFeet.copy(this.curFeet);
  }

  // ---- stepping ---------------------------------------------------------------------
  facingDir(out: THREE.Vector3) {
    return out.set(Math.sin(this.facing), 0, Math.cos(this.facing));
  }

  /** Feet position + 0.7: the capsule centre. */
  center(out: THREE.Vector3) {
    return out.copy(this.position).setY(this.position.y + T.CENTER_HEIGHT);
  }

  private computeMove(inp: InputState) {
    const wm = this.source.worldMove;
    if (wm) {
      this.moveDir.set(wm.x, 0, wm.y);
    } else {
      const w = this.w!;
      this.moveDir.set(0, 0, 0).addScaledVector(w.camRight, inp.moveX).addScaledVector(w.camForward, inp.moveY);
    }
    const len = this.moveDir.length();
    if (len > 1) this.moveDir.divideScalar(len);
    if (len < 0.12) this.moveDir.set(0, 0, 0);
  }

  preStep(dt: number) {
    const w = this.w;
    if (!w || !this.collider || !this.body.isEnabled()) return;
    const canMove = w.controlEnabled && this.active;
    const inp = canMove ? this.source.read() : NEUTRAL_INPUT;
    this.input = inp;
    const jumpPressed = inp.jump && !this.prevInput.jump;
    const divePressed = inp.dive && !this.prevInput.dive;
    const grabPressed = inp.grab && !this.prevInput.grab;
    this.prevInput = { ...inp };

    this.jumpBuffer = jumpPressed ? T.JUMP_BUFFER : this.jumpBuffer - dt;
    this.coyote -= dt;
    this.diveCooldown -= dt;
    this.groundSuppress -= dt;
    this.stunT -= dt;
    this.grabCooldown -= dt;
    if (this.invulnT > 0) {
      this.invulnT -= dt;
      if (this.invulnT <= 0) this.setDeco({ ghost: false });
    }

    this.computeMove(inp);
    const hasInput = this.moveDir.lengthSq() > 0.01;
    const lv = this.body.linvel();
    const v = _v.set(lv.x, lv.y, lv.z);

    // Ground platform / conveyor velocity.
    this.platVel.set(0, 0, 0);
    let surf: Surface | null = null;
    if (this.grounded && this.groundCollider) {
      w.physics.kinematicPointVelocity(this.groundCollider.parent(), this.position, this.platVel);
      surf = w.physics.surfaces.get(this.groundCollider.handle) ?? null;
      if (surf?.type === 'conveyor') this.platVel.add(surf.velocity);
      this.facing += w.physics.kinematicYawRate(this.groundCollider.parent()) * dt;
    }
    const sm = surf?.type === 'ice' ? T.SURFACE.ice : surf?.type === 'sticky' ? T.SURFACE.sticky : T.SURFACE.normal;

    switch (this.motor) {
      case 'tumbling':
        this.stepTumble(dt, v);
        break;
      case 'getting-up':
        this.getUpT -= dt;
        this.stepGroundBrake(dt, v, T.GROUND_DECEL * 0.6 * sm.decel);
        this.applyAirGravity(dt, v, false);
        if (this.getUpT <= 0) this.motor = this.grounded ? 'ground' : 'air';
        break;
      case 'diving':
        this.stepDive(dt, v, sm.decel);
        break;
      case 'finished':
      case 'eliminated':
        v.x = v.z = 0;
        break;
      default:
        this.stepNormal(dt, v, hasInput, sm, jumpPressed);
        if (divePressed && canMove) this.tryDive(v, hasInput);
    }

    if (canMove) this.stepGrab(dt, inp, grabPressed);
    else if (this.holding) this.releaseHold();
    if (this.heldBy) {
      // Being held: get tugged toward the holder.
      _v2.subVectors(this.heldBy.position, this.position).setY(0);
      const d = _v2.length();
      if (d > 1.0) v.addScaledVector(_v2.divideScalar(d), Math.min(6, (d - 1.0) * 8));
    }

    this.prevVy = v.y;
    this.body.setLinvel(v, true);
    this.vSet.copy(v);
  }

  private stepNormal(dt: number, v: THREE.Vector3, hasInput: boolean, sm: (typeof T.SURFACE)[keyof typeof T.SURFACE], jumpPressed: boolean) {
    const w = this.w!;
    let mult = this.speedMult;
    if (this.holding) mult *= T.GRAB_HOLDER_SPEED;
    if (this.heldBy) mult *= T.GRAB_VICTIM_SPEED;
    const md = this.moveDir;
    if (this.grounded) {
      const speed = T.RUN_SPEED * mult * sm.speed;
      const rx = v.x - this.platVel.x;
      const rz = v.z - this.platVel.z;
      let accel = hasInput ? T.GROUND_ACCEL * sm.accel : T.GROUND_DECEL * sm.decel;
      if (hasInput && rx * md.x + rz * md.z < 0) accel *= T.TURN_BOOST;
      if (this.stunT > 0) accel *= 0.2;
      moveTowards2(rx, rz, md.x * speed, md.z * speed, accel * dt, _v2);
      v.x = _v2.x + this.platVel.x;
      v.z = _v2.z + this.platVel.z;
      // Follow the ground plane (slopes) and the platform's vertical motion.
      const n = this.groundNormal;
      v.y = this.platVel.y - (n.x * _v2.x + n.z * _v2.z) / Math.max(0.5, n.y);
      this.motor = 'ground';
    } else {
      const speed = T.RUN_SPEED * mult;
      const accel = hasInput ? T.AIR_ACCEL : T.AIR_DECEL;
      moveTowards2(v.x, v.z, md.x * speed, md.z * speed, accel * dt * (this.stunT > 0 ? 0.3 : 1), _v2);
      v.x = _v2.x;
      v.z = _v2.z;
      this.motor = 'air';
    }

    if (this.jumpBuffer > 0 && (this.grounded || this.coyote > 0)) {
      v.y = T.JUMP_VEL * sm.jump + Math.max(0, this.platVel.y);
      this.jumpBuffer = 0;
      this.coyote = 0;
      this.grounded = false;
      this.groundSuppress = 0.1;
      this.jumpCut = true;
      this.flagJumped = true;
      this.motor = 'air';
      w.sfx('jump', { volume: 0.5, rate: 0.95 + Math.random() * 0.1 });
    } else if (jumpPressed && !this.grounded) {
      // keep buffer
    }
    this.applyAirGravity(dt, v, true);

    // Facing: toward movement; idle players slowly turn to face the camera.
    if (hasInput) {
      this.idleT = 0;
      this.facing = turnTowards(this.facing, Math.atan2(md.x, md.z), T.TURN_RATE * dt);
    } else if (this.grounded) {
      this.idleT += dt;
      if (this.idleT > 1.4) this.facing = turnTowards(this.facing, Math.atan2(-w.camForward.x, -w.camForward.z), 2.5 * dt);
    }
  }

  private applyAirGravity(dt: number, v: THREE.Vector3, allowCut: boolean) {
    if (this.grounded) return;
    if (v.y > 0 && allowCut && this.jumpCut && !this.input.jump) v.y += T.GRAVITY * (T.JUMP_CUT_GRAVITY - 1) * dt;
    else if (v.y < 0) v.y += T.GRAVITY * (T.FALL_GRAVITY - 1) * dt;
    if (v.y < -T.MAX_FALL) v.y = -T.MAX_FALL;
  }

  private stepGroundBrake(dt: number, v: THREE.Vector3, decel: number) {
    if (!this.grounded) return;
    moveTowards2(v.x - this.platVel.x, v.z - this.platVel.z, 0, 0, decel * dt, _v2);
    v.x = _v2.x + this.platVel.x;
    v.z = _v2.z + this.platVel.z;
  }

  private tryDive(v: THREE.Vector3, hasInput: boolean) {
    if (this.diveCooldown > 0 || this.carrying) return;
    if (!this.grounded && this.airDiveUsed) return;
    const dir = hasInput ? _v2.copy(this.moveDir).normalize() : this.facingDir(_v2);
    const along = Math.min(11, Math.max(T.DIVE_SPEED, (v.x - this.platVel.x) * dir.x + (v.z - this.platVel.z) * dir.z + 1.5));
    const fromGround = this.grounded;
    v.x = dir.x * along + (fromGround ? this.platVel.x : 0);
    v.z = dir.z * along + (fromGround ? this.platVel.z : 0);
    v.y = fromGround ? T.DIVE_HOP + Math.max(0, this.platVel.y) : Math.max(v.y, T.DIVE_AIR_HOP);
    this.airDiveUsed = !fromGround;
    this.facing = Math.atan2(dir.x, dir.z);
    this.motor = 'diving';
    this.diveT = 0;
    this.diveSlide = 0;
    this.grounded = false;
    this.groundSuppress = 0.08;
    this.jumpBuffer = 0;
    this.releaseHold();
    this.setDiveShape(true);
    this.w!.sfx('dive', { volume: 0.6 });
  }

  private stepDive(dt: number, v: THREE.Vector3, slideMult: number) {
    this.diveT += dt;
    if (this.grounded && this.diveT > 0.06) {
      this.diveSlide += dt;
      const rx = v.x - this.platVel.x;
      const rz = v.z - this.platVel.z;
      moveTowards2(rx, rz, 0, 0, T.DIVE_SLIDE_DECEL * Math.max(0.12, slideMult) * dt, _v2);
      const n = this.groundNormal;
      v.x = _v2.x + this.platVel.x;
      v.z = _v2.z + this.platVel.z;
      v.y = this.platVel.y - (n.x * _v2.x + n.z * _v2.z) / Math.max(0.5, n.y);
      const slow = Math.hypot(_v2.x, _v2.z) < 3.5;
      if ((this.diveSlide >= T.DIVE_SLIDE_TIME && slow) || this.diveSlide > 0.9) {
        if (this.canStand()) {
          this.setDiveShape(false);
          this.motor = 'getting-up';
          this.getUpT = T.DIVE_RECOVER;
          this.diveCooldown = T.DIVE_COOLDOWN;
        } else if (this.moveDir.lengthSq() > 0.01) {
          // Crawl out from under something low.
          v.x = this.moveDir.x * 2 + this.platVel.x;
          v.z = this.moveDir.z * 2 + this.platVel.z;
        }
      }
    } else {
      // Tiny steering while flying.
      if (this.moveDir.lengthSq() > 0.01) {
        const sp = Math.hypot(v.x, v.z);
        moveTowards2(v.x, v.z, this.moveDir.x * sp, this.moveDir.z * sp, 3 * dt, _v2);
        v.x = _v2.x;
        v.z = _v2.z;
      }
      this.applyAirGravity(dt, v, false);
    }
  }

  private setDiveShape(on: boolean) {
    if (!this.collider || this.diveShape === on) return;
    this.diveShape = on;
    const h = T.DIVE_HEIGHT / 2;
    if (on) {
      this.collider.setShape(new RAPIER.Ball(h));
      this.collider.setTranslationWrtParent({ x: 0, y: -T.CENTER_HEIGHT + h, z: 0 });
    } else {
      this.collider.setShape(new RAPIER.Capsule(T.CAPSULE_HALF, T.CAPSULE_RADIUS));
      this.collider.setTranslationWrtParent({ x: 0, y: 0, z: 0 });
    }
    this.collider.setMass(T.PLAYER_MASS);
  }

  private canStand(): boolean {
    const w = this.w!;
    const c = this.center(_v2);
    c.y += 0.04;
    const shape = new RAPIER.Capsule(T.CAPSULE_HALF - 0.02, T.CAPSULE_RADIUS - 0.05);
    const hit = w.physics.world.intersectionWithShape(
      c,
      { x: 0, y: 0, z: 0, w: 1 },
      shape,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS | RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC,
      undefined,
      this.collider!,
      this.body,
    );
    return hit === null;
  }

  private startTumble(sec: number, dir?: THREE.Vector3) {
    if (!this.collider || !this.active) return;
    if (this.motor === 'tumbling') {
      this.tumbleT = Math.max(this.tumbleT, sec);
      return;
    }
    this.drop();
    this.releaseHold();
    if (this.heldBy) this.heldBy.releaseHold();
    this.setDiveShape(false);
    this.motor = 'tumbling';
    if (this.w!.controlEnabled) this.tumbles++;
    this.tumbleT = sec;
    this.tumbleElapsed = 0;
    this.grounded = false;
    this.flagJumped = false;
    this.body.lockRotations(false, true);
    const lv = this.body.linvel();
    const h = dir ? _v2.set(dir.x, 0, dir.z) : _v2.set(lv.x, 0, lv.z);
    if (h.lengthSq() < 0.01) this.facingDir(h);
    h.normalize();
    // Fall over "forward" along the push, plus a bit of random spin.
    const axis = new THREE.Vector3().crossVectors(UP, h).normalize();
    const spin = 7 + Math.random() * 4;
    this.body.setAngvel({ x: axis.x * spin, y: (Math.random() - 0.5) * 6, z: axis.z * spin }, true);
    this.w!.sfx('bonk', { volume: 0.8, rate: 0.9 + Math.random() * 0.25 });
    this.w!.haptic(this, [80, 40, 120]);
  }

  private stepTumble(dt: number, v: THREE.Vector3) {
    this.tumbleT -= dt;
    this.tumbleElapsed += dt;
    if (this.contactGround) {
      const k = Math.max(0, 1 - 4 * dt);
      v.x *= k;
      v.z *= k;
    }
    if (v.y < 0) v.y += T.GRAVITY * (T.FALL_GRAVITY - 1) * dt;
    if (this.tumbleT <= 0 && (this.contactGround || this.tumbleElapsed > 3)) this.getUp(v);
  }

  private getUp(v: THREE.Vector3) {
    const b = this.body;
    const t = b.translation();
    const r = b.rotation();
    _q.set(r.x, r.y, r.z, r.w);
    const upY = Math.abs(_v2.set(0, 1, 0).applyQuaternion(_q).y);
    const lowest = t.y - (upY * T.CAPSULE_HALF + T.CAPSULE_RADIUS);
    b.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    b.lockRotations(true, true);
    b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    b.setTranslation({ x: t.x, y: lowest + T.CENTER_HEIGHT + 0.02, z: t.z }, true);
    this.curFeet.set(t.x, lowest + 0.02, t.z);
    // Turn the tumble orientation into a visual tilt that eases back upright.
    this.tilt.copy(_q);
    this.bodyQuat.identity();
    this.prevBodyQuat.identity();
    v.x *= 0.3;
    v.z *= 0.3;
    this.motor = 'getting-up';
    this.getUpT = T.GETUP_TIME;
  }

  // ---- grab ----------------------------------------------------------------------------
  private stepGrab(dt: number, inp: InputState, pressed: boolean) {
    const busy = this.motor === 'tumbling' || this.motor === 'diving' || this.motor === 'getting-up';
    if (busy) {
      if (this.holding) this.releaseHold();
      this.grabPose = false;
      return;
    }
    if (pressed && !this.carrying && !this.holding && this.grabCooldown <= 0) this.tryGrab();
    if (!inp.grab) {
      if (this.carrying) this.drop();
      if (this.holding) this.releaseHold();
    }
    if (this.holding) {
      this.holdT += dt;
      const d = this.holding.position.distanceTo(this.position);
      if (this.holdT > T.GRAB_HOLD_MAX || d > 2.4 || !this.holding.active || this.holding.motor === 'tumbling') this.releaseHold();
    }
    this.grabPose = inp.grab && !this.carrying;
  }

  private tryGrab() {
    const w = this.w!;
    const c = this.center(new THREE.Vector3());
    const fwd = this.facingDir(new THREE.Vector3());
    // 1) Grabbables in reach.
    let best: Grabbable | null = null;
    let bestD = Infinity;
    const op = new THREE.Vector3();
    for (const g of w.physics.grabbables) {
      if (w.players.some((p) => p.carrying === g)) continue;
      g.object.getWorldPosition(op);
      const to = op.sub(c);
      const d = to.length();
      const reach = (g.radius ?? T.GRAB_RANGE) + 0.15;
      if (d > reach) continue;
      const facingBonus = d > 0.01 ? (to.x * fwd.x + to.z * fwd.z) / d : 1;
      const score = d - facingBonus * 0.4;
      if (score < bestD) {
        bestD = score;
        best = g;
      }
    }
    if (best) {
      this.pickup(best);
      return;
    }
    // 2) Players in front.
    let victim: PlayerController | null = null;
    let vd = Infinity;
    for (const o of w.players) {
      if (o === this || !o.active || !o.attached || o.motor === 'tumbling') continue;
      _v2.subVectors(o.position, this.position);
      if (Math.abs(_v2.y) > 1.2) continue;
      _v2.y = 0;
      const d = _v2.length();
      if (d > 1.35 || d < 1e-3) continue;
      if ((_v2.x * fwd.x + _v2.z * fwd.z) / d < 0.15) continue;
      if (d < vd) {
        vd = d;
        victim = o;
      }
    }
    if (!victim) return;
    if (victim.carrying) {
      // Steal!
      const g = victim.carrying;
      victim.drop();
      this.pickup(g);
      w.haptic(victim, [40, 30, 40]);
      return;
    }
    if (victim.heldBy) return;
    this.holding = victim;
    victim.heldBy = this;
    this.holdT = 0;
    w.sfx('pop', { volume: 0.5, rate: 0.8 });
    w.haptic(victim, [30, 20, 30, 20, 30]);
  }

  private pickup(g: Grabbable) {
    this.carrying = g;
    this.carryParent.set(g, g.object.parent);
    if (g.body) g.body.setEnabled(false);
    const socket = this.visual?.carrySocket;
    if (socket) {
      socket.add(g.object);
      g.object.position.set(0, 0, 0);
      g.object.quaternion.identity();
    }
    g.onPickup?.(this);
    this.w?.sfx('pop', { volume: 0.7 });
  }

  releaseHold() {
    if (!this.holding) return;
    this.holding.heldBy = null;
    this.holding = null;
    this.grabCooldown = 0.5;
  }

  // ---- post step -------------------------------------------------------------------------
  postStep(dt: number) {
    const w = this.w;
    if (!w || !this.collider || !this.body.isEnabled()) return;
    const b = this.body;
    const t = b.translation();
    const r = b.rotation();
    this.prevFeet.copy(this.curFeet);
    this.prevBodyQuat.copy(this.bodyQuat);
    this.bodyQuat.set(r.x, r.y, r.z, r.w);
    if (this.motor === 'tumbling') {
      _v2.set(0, -T.CENTER_HEIGHT, 0).applyQuaternion(this.bodyQuat);
      this.curFeet.set(t.x + _v2.x, t.y + _v2.y, t.z + _v2.z);
    } else {
      this.curFeet.set(t.x, t.y - T.CENTER_HEIGHT, t.z);
    }
    this.position.copy(this.curFeet);
    const lv = b.linvel();
    this.velocity.set(lv.x, lv.y, lv.z);

    // Unexpected big horizontal velocity change = we got whacked by something.
    if (this.motor !== 'tumbling' && this.invulnT <= 0) {
      const dv = Math.hypot(lv.x - this.vSet.x, lv.z - this.vSet.z);
      if (dv > T.TUMBLE_IMPACT_DV) {
        this.startTumble(Math.min(1.4, 0.5 + dv * 0.05), _v2.set(lv.x - this.vSet.x, 0, lv.z - this.vSet.z));
      }
    }

    const wasGrounded = this.grounded;
    this.groundCheck();
    this.scanContacts();

    if (this.grounded) {
      if (!wasGrounded) {
        if (this.airTime > 0.12) this.flagLanded = true;
        if (this.prevVy < -7) {
          w.sfx('land', { volume: Math.min(1, -this.prevVy / 18) * 0.6 });
          w.puff(this.position, { size: Math.min(1.4, -this.prevVy / 12) });
        }
      }
      this.coyote = T.COYOTE_TIME;
      this.airTime = 0;
      this.airDiveUsed = false;
      // Bouncy floor.
      const s = this.groundCollider ? w.physics.surfaces.get(this.groundCollider.handle) : undefined;
      if (s?.type === 'bouncy') this.bounce(s.strength);
    } else {
      this.airTime += dt;
    }

    if (this.position.y < w.killY && this.active) w.playerOut(this);
  }

  private groundCheck() {
    const w = this.w!;
    this.groundCollider = null;
    if (this.motor === 'tumbling' || this.groundSuppress > 0) {
      this.grounded = false;
      return;
    }
    const t = this.body.translation();
    const probeY = t.y - T.CAPSULE_HALF + 0.05; // probe centre: 0.4 above the feet
    const hit = w.physics.world.castShape(
      { x: t.x, y: probeY, z: t.z },
      { x: 0, y: 0, z: 0, w: 1 },
      { x: 0, y: -1, z: 0 },
      this.probe,
      0,
      0.3,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      this.collider!,
      this.body,
      (c) => !this.isCarriedCollider(c),
    );
    // Probe bottom sits 0.1 above the feet: toi ≈ 0.1 when standing on flat ground.
    if (hit && hit.time_of_impact <= 0.19 && hit.normal1.y >= 0.55) {
      this.grounded = true;
      this.groundCollider = hit.collider;
      this.groundNormal.set(hit.normal1.x, hit.normal1.y, hit.normal1.z);
    } else {
      this.grounded = false;
      this.groundNormal.set(0, 1, 0);
    }
  }

  /** Trampoline launch. */
  private bounce(strength: number) {
    const w = this.w!;
    if (w.physics.time - this.lastBounce < 0.15) return;
    this.lastBounce = w.physics.time;
    const lv = this.body.linvel();
    this.body.setLinvel({ x: lv.x, y: strength, z: lv.z }, true);
    this.velocity.y = strength;
    this.vSet.set(lv.x, strength, lv.z);
    this.grounded = false;
    this.groundSuppress = 0.15;
    this.jumpCut = false;
    this.flagJumped = true;
    this.airDiveUsed = false;
    if (this.motor === 'ground' || this.motor === 'getting-up') this.motor = 'air';
    w.sfx('jump', { volume: 0.7, rate: 1.4 });
    w.puff(this.position, { size: 0.8 });
  }

  private isCarriedCollider(c: RAPIER.Collider) {
    const p = c.parent();
    return !!p && !p.isEnabled();
  }

  private scanContacts() {
    const w = this.w!;
    const world = w.physics.world;
    const me = this.collider!;
    this.contactGround = false;
    this.pending.length = 0;
    world.contactPairsWith(me, (other) => {
      world.contactPair(me, other, (m, flipped) => {
        let touching = false;
        for (let i = 0; i < m.numContacts(); i++) if (m.contactDist(i) < 0.04) touching = true;
        if (!touching) return;
        const n = m.normal();
        // Normal pointing from the other collider toward this player.
        const s = flipped ? 1 : -1;
        this.pending.push({ other, normal: new THREE.Vector3(n.x * s, n.y * s, n.z * s) });
      });
    });
    for (const c of this.pending) {
      if (c.normal.y > 0.5) this.contactGround = true;
      const surf = w.physics.surfaces.get(c.other.handle);
      if (surf?.type === 'bouncy' && this.motor !== 'tumbling' && w.physics.time - this.lastBounce > 0.15) {
        if (c.normal.y >= 0.35) {
          this.bounce(surf.strength);
        } else if (Math.abs(c.normal.y) < 0.35) {
          // Hit the side of a bouncy object: bumper, pushed away horizontally.
          const vn = this.velocity.x * c.normal.x + this.velocity.z * c.normal.z;
          const push = Math.min(12, surf.strength) - Math.min(0, vn);
          const imp = new THREE.Vector3(c.normal.x, 0, c.normal.z).normalize().multiplyScalar(push);
          imp.y = 2.5;
          this.lastBounce = w.physics.time;
          this.applyHit(imp);
          this.stunT = 0.3;
          w.sfx('jump', { volume: 0.6, rate: 1.6 });
        }
      }
      w.physics.fireContact(c.other, this, c.normal);
      const op = w.physics.playerFromCollider(c.other) as PlayerController | null;
      if (op && this.motor === 'diving' && op.active && op.motor !== 'tumbling') this.tackle(op);
    }
  }

  private tackle(o: PlayerController) {
    const w = this.w!;
    const now = w.physics.time;
    if (now - (this.tackleLast.get(o.id) ?? -9) < 0.6) return;
    this.tackleLast.set(o.id, now);
    const dir = this.facingDir(new THREE.Vector3());
    o.applyHit(dir.multiplyScalar(5).setY(3), 0.8);
  }

  // ---- render ----------------------------------------------------------------------------
  render(dt: number, alpha: number) {
    const vis = this.visual;
    if (!vis) return;
    const o = vis.object;
    if (!this.attached) return;
    o.position.lerpVectors(this.prevFeet, this.curFeet, alpha);
    _q.setFromAxisAngle(UP, this.facing);
    if (this.motor === 'tumbling') {
      this.tilt.slerpQuaternions(this.prevBodyQuat, this.bodyQuat, alpha);
    } else if (this.tilt.w < 0.99999) {
      this.tilt.slerp(new THREE.Quaternion(), Math.min(1, dt * 12));
    }
    o.quaternion.copy(this.tilt).multiply(_q);
    const s = this.sample;
    s.velocity.copy(this.velocity);
    s.grounded = this.grounded;
    s.state = this.grabPose && (this.motor === 'ground' || this.motor === 'air') ? 'grabbing' : this.motor;
    s.jumped = this.flagJumped;
    s.landed = this.flagLanded;
    s.carrying = !!this.carrying;
    this.flagJumped = this.flagLanded = false;
    vis.update(dt, s);
  }

  /** Visual-only update when not in a physics world (e.g. between rounds). */
  renderIdle(dt: number) {
    if (!this.visual) return;
    const s = this.sample;
    s.velocity.set(0, 0, 0);
    s.grounded = true;
    s.state = this.motor === 'finished' || this.motor === 'eliminated' ? this.motor : 'ground';
    s.jumped = s.landed = false;
    s.carrying = false;
    this.visual.update(dt, s);
  }

  /** After a respawn: brief invulnerability, shown with the ghost decoration. */
  respawnAt(pos: THREE.Vector3, yaw: number) {
    this.drop();
    this.releaseHold();
    if (this.heldBy) this.heldBy.releaseHold();
    this.teleport(pos, yaw);
    this.motor = 'air';
    this.invulnT = 1.2;
    this.setDeco({ ghost: true });
  }
}
