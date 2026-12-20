// Rapier world wrapper + the PhysicsHelpers implementation handed to rounds.
// One PhysicsWorld per round (fresh Rapier world), disposed with the round.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Grabbable, KinematicBody, PhysicsHelpers, PlayerHandle, Surface } from '../rounds/types';
import { FIXED_DT, GRAVITY } from '../player/tuning';

/** What the physics layer needs from a player controller. */
export interface PhysPlayer extends PlayerHandle {
  readonly collider: RAPIER.Collider | null;
  applyHit(deltaV: THREE.Vector3, tumbleSec?: number): void;
}

interface SensorEntry {
  collider: RAPIER.Collider;
  cb: { onEnter?(p: PlayerHandle): void; onExit?(p: PlayerHandle): void };
  inside: Set<PhysPlayer>;
}

interface ContactEntry {
  cb: (p: PlayerHandle, n: THREE.Vector3) => void;
  last: Map<string, number>;
}

export interface KinematicEntry {
  body: RAPIER.RigidBody;
  object: THREE.Object3D;
  // World transforms: `cur` = where the body is now, `next` = target for this step.
  curPos: THREE.Vector3;
  curQuat: THREE.Quaternion;
  nextPos: THREE.Vector3;
  nextQuat: THREE.Quaternion;
  // Local transforms of `object` for render interpolation.
  simLocalPos: THREE.Vector3;
  simLocalQuat: THREE.Quaternion;
  prevLocalPos: THREE.Vector3;
  prevLocalQuat: THREE.Quaternion;
}

interface DynamicEntry {
  body: RAPIER.RigidBody;
  object: THREE.Object3D;
  prevPos: THREE.Vector3;
  prevQuat: THREE.Quaternion;
  curPos: THREE.Vector3;
  curQuat: THREE.Quaternion;
}

const _m = new THREE.Matrix4();
const _pinv = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _s = new THREE.Vector3();

export class PhysicsWorld implements PhysicsHelpers {
  readonly world: RAPIER.World;
  readonly RAPIER = RAPIER;
  readonly grabbables: Grabbable[] = [];
  readonly surfaces = new Map<number, Surface>();
  readonly contacts = new Map<number, ContactEntry>();
  readonly kinematicByBody = new Map<number, KinematicEntry>();
  private sensors: SensorEntry[] = [];
  private kinematics: KinematicEntry[] = [];
  private dynamics: DynamicEntry[] = [];
  private playersByCollider = new Map<number, PhysPlayer>();
  /** Sim time, used to rate-limit contact callbacks. */
  time = 0;

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
    this.world.timestep = FIXED_DT;
  }

  // ---- player registry (core only) ------------------------------------------
  registerPlayer(p: PhysPlayer, collider: RAPIER.Collider) {
    this.playersByCollider.set(collider.handle, p);
  }
  unregisterPlayer(collider: RAPIER.Collider) {
    this.playersByCollider.delete(collider.handle);
  }

  // ---- PhysicsHelpers -------------------------------------------------------
  addStatic(desc: RAPIER.ColliderDesc, transform?: { position?: THREE.Vector3; quaternion?: THREE.Quaternion }): RAPIER.Collider {
    if (transform?.position) desc.setTranslation(transform.position.x, transform.position.y, transform.position.z);
    if (transform?.quaternion) desc.setRotation(transform.quaternion);
    return this.world.createCollider(desc);
  }

  addStaticFromMesh(mesh: THREE.Mesh, shape: 'trimesh' | 'hull' = 'trimesh'): RAPIER.Collider {
    mesh.updateWorldMatrix(true, false);
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position');
    const verts = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      verts[i * 3] = _v.x;
      verts[i * 3 + 1] = _v.y;
      verts[i * 3 + 2] = _v.z;
    }
    let desc: RAPIER.ColliderDesc | null;
    if (shape === 'hull') {
      desc = RAPIER.ColliderDesc.convexHull(verts);
    } else {
      let idx: Uint32Array;
      if (geo.index) idx = new Uint32Array(geo.index.array);
      else idx = Uint32Array.from({ length: pos.count }, (_, i) => i);
      desc = RAPIER.ColliderDesc.trimesh(verts, idx);
    }
    if (!desc) throw new Error('addStaticFromMesh: could not build collider');
    return this.world.createCollider(desc);
  }

  addKinematic(object: THREE.Object3D, colliders: RAPIER.ColliderDesc[]): KinematicBody {
    object.updateWorldMatrix(true, false);
    object.matrixWorld.decompose(_v, _q, _s);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(_v.x, _v.y, _v.z).setRotation(_q),
    );
    for (const c of colliders) this.world.createCollider(c, body);
    const e: KinematicEntry = {
      body,
      object,
      curPos: _v.clone(),
      curQuat: _q.clone(),
      nextPos: _v.clone(),
      nextQuat: _q.clone(),
      simLocalPos: object.position.clone(),
      simLocalQuat: object.quaternion.clone(),
      prevLocalPos: object.position.clone(),
      prevLocalQuat: object.quaternion.clone(),
    };
    this.kinematics.push(e);
    this.kinematicByBody.set(body.handle, e);
    return { body, object };
  }

  addDynamic(
    object: THREE.Object3D,
    colliders: RAPIER.ColliderDesc[],
    opts?: { mass?: number; linearDamping?: number; angularDamping?: number; ccd?: boolean },
  ): RAPIER.RigidBody {
    object.updateWorldMatrix(true, false);
    object.matrixWorld.decompose(_v, _q, _s);
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(_v.x, _v.y, _v.z)
      .setRotation(_q)
      .setLinearDamping(opts?.linearDamping ?? 0.05)
      .setAngularDamping(opts?.angularDamping ?? 0.2)
      .setCcdEnabled(opts?.ccd ?? false);
    const body = this.world.createRigidBody(desc);
    for (const c of colliders) {
      if (opts?.mass !== undefined) c.setMass(opts.mass / colliders.length);
      this.world.createCollider(c, body);
    }
    this.dynamics.push({ body, object, prevPos: _v.clone(), prevQuat: _q.clone(), curPos: _v.clone(), curQuat: _q.clone() });
    return body;
  }

  removeBody(body: RAPIER.RigidBody): void {
    for (let i = 0; i < body.numColliders(); i++) this.forgetCollider(body.collider(i));
    this.kinematics = this.kinematics.filter((k) => k.body !== body);
    this.kinematicByBody.delete(body.handle);
    this.dynamics = this.dynamics.filter((d) => d.body !== body);
    for (const g of this.grabbables) if (g.body === body) g.body = undefined;
    this.world.removeRigidBody(body);
  }

  addSensor(
    desc: RAPIER.ColliderDesc,
    position: THREE.Vector3,
    cb: { onEnter?(p: PlayerHandle): void; onExit?(p: PlayerHandle): void },
  ): RAPIER.Collider {
    desc.setSensor(true).setTranslation(position.x, position.y, position.z);
    desc.setActiveCollisionTypes(RAPIER.ActiveCollisionTypes.DEFAULT | RAPIER.ActiveCollisionTypes.KINEMATIC_FIXED);
    const collider = this.world.createCollider(desc);
    this.sensors.push({ collider, cb, inside: new Set() });
    return collider;
  }

  setSurface(collider: RAPIER.Collider, surface: Surface): void {
    if (surface.type === 'normal') this.surfaces.delete(collider.handle);
    else this.surfaces.set(collider.handle, surface);
  }

  hit(player: PlayerHandle, deltaV: THREE.Vector3, tumbleSec?: number): void {
    (player as PhysPlayer).applyHit(deltaV, tumbleSec);
  }

  onPlayerContact(collider: RAPIER.Collider, cb: (p: PlayerHandle, contactNormal: THREE.Vector3) => void): void {
    this.contacts.set(collider.handle, { cb, last: new Map() });
  }

  playerFromCollider(c: RAPIER.Collider): PlayerHandle | null {
    return this.playersByCollider.get(c.handle) ?? null;
  }

  addGrabbable(g: Grabbable): void {
    if (!this.grabbables.includes(g)) this.grabbables.push(g);
  }

  removeGrabbable(g: Grabbable): void {
    const i = this.grabbables.indexOf(g);
    if (i >= 0) this.grabbables.splice(i, 1);
    for (const p of this.playersByCollider.values()) if (p.carrying === g) p.drop();
  }

  // ---- stepping (core only) -------------------------------------------------
  /** Put kinematic objects back to their simulated transform (undo render interpolation). */
  restoreKinematics() {
    for (const k of this.kinematics) {
      k.object.position.copy(k.simLocalPos);
      k.object.quaternion.copy(k.simLocalQuat);
    }
  }

  /** After the round's fixedUpdate: read object transforms and set kinematic targets. */
  prepareKinematics() {
    for (const k of this.kinematics) {
      k.prevLocalPos.copy(k.simLocalPos);
      k.prevLocalQuat.copy(k.simLocalQuat);
      k.simLocalPos.copy(k.object.position);
      k.simLocalQuat.copy(k.object.quaternion);
      k.object.updateWorldMatrix(true, false);
      k.object.matrixWorld.decompose(k.nextPos, k.nextQuat, _s);
      const t = k.body.translation();
      const r = k.body.rotation();
      k.curPos.set(t.x, t.y, t.z);
      k.curQuat.set(r.x, r.y, r.z, r.w);
      k.body.setNextKinematicTranslation(k.nextPos);
      k.body.setNextKinematicRotation(k.nextQuat);
    }
  }

  /** Velocity (m/s) of a world point attached to a kinematic body during the current step. */
  kinematicPointVelocity(body: RAPIER.RigidBody | null, point: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.set(0, 0, 0);
    if (!body) return out;
    const k = this.kinematicByBody.get(body.handle);
    if (!k) return out;
    // p' = next * cur^-1 * p
    _q2.copy(k.curQuat).invert();
    _v2.copy(point).sub(k.curPos).applyQuaternion(_q2).applyQuaternion(k.nextQuat).add(k.nextPos);
    return out.copy(_v2).sub(point).divideScalar(FIXED_DT);
  }

  /** Yaw rate (rad/s) of a kinematic body this step (for turning players standing on it). */
  kinematicYawRate(body: RAPIER.RigidBody | null): number {
    if (!body) return 0;
    const k = this.kinematicByBody.get(body.handle);
    if (!k) return 0;
    _q2.copy(k.curQuat).invert().premultiply(k.nextQuat);
    _v.set(1, 0, 0).applyQuaternion(_q2);
    return Math.atan2(-_v.z, _v.x) / FIXED_DT;
  }

  step() {
    this.world.step();
    this.time += FIXED_DT;
    // Dynamic bodies: record transforms for interpolation.
    for (const d of this.dynamics) {
      if (!d.body.isEnabled()) continue;
      d.prevPos.copy(d.curPos);
      d.prevQuat.copy(d.curQuat);
      const t = d.body.translation();
      const r = d.body.rotation();
      d.curPos.set(t.x, t.y, t.z);
      d.curQuat.set(r.x, r.y, r.z, r.w);
    }
    this.updateSensors();
  }

  private updateSensors() {
    for (const s of this.sensors) {
      const now = new Set<PhysPlayer>();
      this.world.intersectionPairsWith(s.collider, (other) => {
        const p = this.playersByCollider.get(other.handle);
        if (p) now.add(p);
      });
      for (const p of now) if (!s.inside.has(p)) s.cb.onEnter?.(p);
      for (const p of s.inside) if (!now.has(p)) s.cb.onExit?.(p);
      s.inside = now;
    }
  }

  /** Called by players from their post-step contact scan. Rate-limited per player (0.3 s). */
  fireContact(collider: RAPIER.Collider, p: PhysPlayer, normal: THREE.Vector3) {
    const c = this.contacts.get(collider.handle);
    if (!c) return;
    const last = c.last.get(p.id) ?? -1e9;
    if (this.time - last < 0.3) return;
    c.last.set(p.id, this.time);
    c.cb(p, normal.clone());
  }

  /** Re-enable a carried body at a new world position (used by grab/drop). */
  placeBody(body: RAPIER.RigidBody, pos: THREE.Vector3, quat: THREE.Quaternion, vel: THREE.Vector3) {
    body.setTranslation(pos, true);
    body.setRotation(quat, true);
    body.setLinvel(vel, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    body.setEnabled(true);
    const d = this.dynamics.find((e) => e.body === body);
    if (d) {
      d.prevPos.copy(pos);
      d.curPos.copy(pos);
      d.prevQuat.copy(quat);
      d.curQuat.copy(quat);
    }
  }

  /** Render interpolation for kinematic + dynamic objects. */
  interpolate(alpha: number) {
    for (const k of this.kinematics) {
      k.object.position.lerpVectors(k.prevLocalPos, k.simLocalPos, alpha);
      k.object.quaternion.slerpQuaternions(k.prevLocalQuat, k.simLocalQuat, alpha);
    }
    for (const d of this.dynamics) {
      if (!d.body.isEnabled()) continue;
      const o = d.object;
      _v.lerpVectors(d.prevPos, d.curPos, alpha);
      _q.slerpQuaternions(d.prevQuat, d.curQuat, alpha);
      if (o.parent) {
        o.parent.updateWorldMatrix(true, false);
        _pinv.copy(o.parent.matrixWorld).invert();
        _m.compose(_v, _q, o.scale).premultiply(_pinv);
        _m.decompose(o.position, o.quaternion, _s);
      } else {
        o.position.copy(_v);
        o.quaternion.copy(_q);
      }
    }
  }

  private forgetCollider(c: RAPIER.Collider) {
    this.surfaces.delete(c.handle);
    this.contacts.delete(c.handle);
    this.sensors = this.sensors.filter((s) => s.collider !== c);
  }

  dispose() {
    this.sensors = [];
    this.kinematics = [];
    this.dynamics = [];
    this.playersByCollider.clear();
    this.world.free();
  }
}
