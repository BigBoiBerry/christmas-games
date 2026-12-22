// The stepping stones: identical snowy granite slabs. Real ones light up warm when stepped on
// and stay lit; fake ones crack, sink with a splash and come back up dark and marked.
// Visuals are 4 InstancedMeshes (body, snow cap, glow ring, hint glimmer) = a handful of draw
// calls for the whole grid. Each stone has one static cylinder collider that a sinking fake
// disables.
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { RoundContext } from '../types';
import { COLS, ROWS, STONE_R, STONE_TOP, WATER_Y, colX, key, rowZ } from './layout';

export type StoneState = 'hidden' | 'revealed' | 'cracking' | 'sunk' | 'rising' | 'bad';

export interface Stone {
  r: number;
  c: number;
  index: number;
  real: boolean;
  state: StoneState;
  /** Seconds in the current state. */
  t: number;
  collider: RAPIER.Collider;
  centre: THREE.Vector3;
  yaw: number;
  scale: number;
  /** Visual sink offset (m) and tilt (rad), eased toward the state's target. */
  sink: number;
  tilt: number;
  tiltAxis: THREE.Vector3;
  /** 0..1 warm reveal glow (eases in), 0..1 hint glimmer. */
  glow: number;
  hint: number;
  /** Little pop when revealed. */
  pop: number;
}

export const CRACK_FUSE = 0.4; // was 0.32: a moment longer to hop back off a fake
const SINK_TIME = 3.4; // under water before it comes back
const RISE_TIME = 0.8;
const SLAB_H = 0.75;

const BODY_UNKNOWN = new THREE.Color('#77697a');
const BODY_REAL = new THREE.Color('#b0896a');
const BODY_BAD = new THREE.Color('#29252b');
const CAP_UNKNOWN = new THREE.Color('#ffffff');
const CAP_REAL = new THREE.Color('#ffbf62');
const CAP_BAD = new THREE.Color('#3b3034');
const RING_REAL = new THREE.Color(1.7, 0.85, 0.22);
const RING_BAD = new THREE.Color(0.9, 0.1, 0.06);

function rockGeometry(rng: () => number): THREE.BufferGeometry {
  // A low, chunky, slightly irregular granite slab (flat-shaded facets), top at y = 0.
  const g = new THREE.CylinderGeometry(STONE_R, STONE_R * 1.12, SLAB_H, 11, 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const bumps = Array.from({ length: 11 }, () => 0.93 + rng() * 0.12);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const k = bumps[Math.round(((a + Math.PI) / (Math.PI * 2)) * 11) % 11];
    // Round the top rim off a little.
    const rim = y > SLAB_H / 2 - 0.01 ? 0.96 : 1;
    pos.setXYZ(i, x * k * rim, y, z * k * rim);
  }
  g.translate(0, -SLAB_H / 2, 0);
  const flat = g.toNonIndexed();
  g.dispose();
  flat.computeVertexNormals();
  return flat;
}

function capGeometry(): THREE.BufferGeometry {
  // A soft snow pad on top of each stone.
  const g = new THREE.CylinderGeometry(STONE_R * 0.78, STONE_R * 0.86, 0.08, 18, 1);
  g.translate(0, 0.03, 0);
  return g;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

export type StoneEvent =
  | { type: 'reveal'; stone: Stone }
  | { type: 'crack'; stone: Stone }
  | { type: 'sink'; stone: Stone }
  | { type: 'resurface'; stone: Stone };

export class StoneField {
  readonly stones: Stone[] = [];
  private body: THREE.InstancedMesh;
  private cap: THREE.InstancedMesh;
  private ring: THREE.InstancedMesh;
  private glimmer: THREE.InstancedMesh;
  private foam: THREE.InstancedMesh;
  private owned: { dispose(): void }[] = [];

  constructor(private ctx: RoundContext, real: Set<number>) {
    const { RAPIER: R, physics, root, rng } = ctx;
    const n = ROWS * COLS;
    const bodyGeo = rockGeometry(rng);
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.86, metalness: 0, flatShading: true });
    this.body = new THREE.InstancedMesh(bodyGeo, bodyMat, n);
    this.body.name = 'Blindleia stones';
    this.body.castShadow = true;
    this.body.receiveShadow = true;

    const capGeo = capGeometry();
    this.cap = new THREE.InstancedMesh(capGeo, ctx.art.material('snow'), n);
    this.cap.name = 'Stone snow caps';
    this.cap.receiveShadow = true;

    const ringGeo = new THREE.RingGeometry(STONE_R * 0.62, STONE_R * 0.9, 28, 1).rotateX(-Math.PI / 2).translate(0, 0.085, 0);
    const ringMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.ring = new THREE.InstancedMesh(ringGeo, ringMat, n);
    this.ring.name = 'Stone glow rings';

    const glimGeo = new THREE.CircleGeometry(STONE_R * 0.55, 20).rotateX(-Math.PI / 2).translate(0, 0.09, 0);
    const glimMat = new THREE.MeshBasicMaterial({ color: '#9fdcff', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.glimmer = new THREE.InstancedMesh(glimGeo, glimMat, n);
    this.glimmer.name = 'Stone hint glimmer';

    // A pale ring of lapping water around each stone seats it in the channel.
    const foamGeo = new THREE.RingGeometry(STONE_R * 1.02, STONE_R * 1.45, 28, 1).rotateX(-Math.PI / 2);
    const foamMat = new THREE.MeshBasicMaterial({ color: '#9fbfd6', transparent: true, opacity: 0.22, depthWrite: false });
    this.foam = new THREE.InstancedMesh(foamGeo, foamMat, n);
    this.foam.name = 'Stone foam';

    this.owned.push(bodyGeo, bodyMat, capGeo, ringGeo, ringMat, glimGeo, glimMat, foamGeo, foamMat);
    for (const m of this.meshes()) {
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      root.add(m);
    }

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const index = key(r, c);
        const centre = new THREE.Vector3(colX(c) + (rng() - 0.5) * 0.12, STONE_TOP, rowZ(r) + (rng() - 0.5) * 0.12);
        const collider = physics.addStatic(
          R.ColliderDesc.cylinder(SLAB_H / 2, STONE_R * 0.98).setFriction(0.9),
          { position: centre.clone().setY(STONE_TOP - SLAB_H / 2) },
        );
        const tiltAxis = new THREE.Vector3(rng() - 0.5, 0, rng() - 0.5).normalize();
        this.stones.push({
          r, c, index, real: real.has(index), state: 'hidden', t: 0, collider, centre,
          // Yaw and size are random but identical in distribution for real and fake stones.
          yaw: rng() * Math.PI * 2, scale: 0.97 + rng() * 0.06,
          sink: 0, tilt: 0, tiltAxis, glow: 0, hint: 0, pop: 0,
        });
      }
    }
    this.sync(0);
  }

  private meshes() {
    return [this.body, this.cap, this.ring, this.glimmer, this.foam];
  }

  at(r: number, c: number): Stone {
    return this.stones[key(r, c)];
  }

  /** A player is standing on this stone right now. */
  step(stone: Stone): StoneEvent | null {
    if (stone.real) {
      if (stone.state !== 'hidden') return null;
      stone.state = 'revealed';
      stone.t = 0;
      stone.pop = 1;
      return { type: 'reveal', stone };
    }
    if (stone.state === 'hidden' || stone.state === 'bad') {
      stone.state = 'cracking';
      stone.t = 0;
      return { type: 'crack', stone };
    }
    return null;
  }

  /** Is this stone solid right now (for bots: something to land on)? */
  solid(stone: Stone) {
    return stone.state === 'hidden' || stone.state === 'revealed' || stone.state === 'bad';
  }

  /** Fixed-step state machine. Returns sink / resurface events. */
  update(dt: number, out: StoneEvent[]) {
    for (const s of this.stones) {
      s.t += dt;
      if (s.state === 'cracking' && s.t >= CRACK_FUSE) {
        s.state = 'sunk';
        s.t = 0;
        s.collider.setEnabled(false);
        out.push({ type: 'sink', stone: s });
      } else if (s.state === 'sunk' && s.t >= SINK_TIME) {
        s.state = 'rising';
        s.t = 0;
      } else if (s.state === 'rising' && s.t >= RISE_TIME) {
        s.state = 'bad';
        s.t = 0;
        s.collider.setEnabled(true);
        out.push({ type: 'resurface', stone: s });
      }
    }
  }

  /** Hint glimmer target per stone (0..1), set by the round. */
  setHint(stone: Stone, on: boolean) {
    stone.hint = on ? 1 : 0;
  }

  /** Per render frame: ease visuals and write instance data. */
  sync(dt: number, time = 0) {
    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    for (const s of this.stones) {
      let sinkTarget = 0;
      let tiltTarget = 0;
      let jitter = 0;
      switch (s.state) {
        case 'cracking':
          jitter = 0.05 * Math.min(1, s.t / CRACK_FUSE);
          sinkTarget = 0.06;
          tiltTarget = 0.06;
          break;
        case 'sunk':
          sinkTarget = 2.2;
          tiltTarget = 0.55;
          break;
        case 'rising':
          sinkTarget = 0;
          tiltTarget = 0;
          break;
        default:
          break;
      }
      if (s.state === 'sunk') {
        s.sink += (sinkTarget - s.sink) * k(5);
        s.tilt += (tiltTarget - s.tilt) * k(6);
      } else if (s.state === 'rising') {
        // Bob back up with a little overshoot.
        const u = Math.min(1, s.t / RISE_TIME);
        const target = 2.2 * (1 - u) - Math.sin(u * Math.PI) * 0.12;
        s.sink += (target - s.sink) * k(14);
        s.tilt += (0 - s.tilt) * k(5);
      } else {
        s.sink += (sinkTarget - s.sink) * k(18);
        s.tilt += (tiltTarget - s.tilt) * k(10);
      }
      const lit = s.state === 'revealed' ? 1 : 0;
      s.glow += (lit - s.glow) * k(4);
      s.pop = Math.max(0, s.pop - dt * 2.2);
      // A real stone floats steadily; every stone bobs a hair so the field feels afloat.
      const bob = Math.sin(time * 1.3 + s.index * 1.7) * 0.025;

      _p.copy(s.centre);
      _p.y += bob - s.sink + Math.sin(s.pop * Math.PI) * 0.12;
      if (jitter) {
        _p.x += Math.sin(time * 61 + s.index) * jitter;
        _p.z += Math.cos(time * 53 + s.index) * jitter;
      }
      _q.setFromAxisAngle(UP, s.yaw);
      _q2.setFromAxisAngle(s.tiltAxis, s.tilt);
      _q.premultiply(_q2);
      _s.setScalar(s.scale);
      _m.compose(_p, _q, _s);
      this.body.setMatrixAt(s.index, _m);
      this.cap.setMatrixAt(s.index, _m);

      const bad = s.state === 'bad' || s.state === 'rising' || s.state === 'sunk';
      this.body.setColorAt(s.index, bad ? BODY_BAD : s.glow > 0.01 ? _c.copy(BODY_UNKNOWN).lerp(BODY_REAL, s.glow) : BODY_UNKNOWN);
      this.cap.setColorAt(s.index, bad ? CAP_BAD : s.glow > 0.01 ? _c.copy(CAP_UNKNOWN).lerp(CAP_REAL, s.glow) : CAP_UNKNOWN);

      // Glow ring: warm on revealed stones, a dull ember red on marked fakes.
      let ring = 0;
      if (s.glow > 0.01) {
        ring = s.glow * (0.85 + 0.15 * Math.sin(time * 2.4 + s.index)) + s.pop * 0.8;
        _c.copy(RING_REAL).multiplyScalar(ring);
      } else if (s.state === 'bad' || s.state === 'rising') {
        ring = 0.75 + 0.25 * Math.sin(time * 3 + s.index);
        _c.copy(RING_BAD).multiplyScalar(ring);
      }
      _s.setScalar(ring > 0.01 ? s.scale * (1 + s.pop * 0.25) : 0);
      _m.compose(_p, _q, _s);
      this.ring.setMatrixAt(s.index, _m);
      this.ring.setColorAt(s.index, ring > 0.01 ? _c : _c.setRGB(0, 0, 0));

      // Hint glimmer: a slow cold pulse on route stones nobody has found yet.
      const glim = s.hint > 0 && s.state === 'hidden' ? 0.35 + 0.65 * Math.max(0, Math.sin(time * 2.6 + s.r * 0.9)) : 0;
      _s.setScalar(glim > 0.01 ? s.scale * (0.75 + glim * 0.35) : 0);
      _m.compose(_p, _q, _s);
      this.glimmer.setMatrixAt(s.index, _m);
      this.glimmer.setColorAt(s.index, _c.setRGB(0.35 * glim, 0.75 * glim, 1.25 * glim));

      // Foam at the waterline (gone while the stone is under).
      const afloat = Math.max(0, 1 - s.sink / 0.8);
      _p.set(s.centre.x, WATER_Y + 0.02, s.centre.z);
      _q.setFromAxisAngle(UP, s.yaw + time * 0.1);
      _s.setScalar(afloat > 0.02 ? s.scale * (0.96 + 0.05 * Math.sin(time * 1.8 + s.index)) * (0.6 + 0.4 * afloat) : 0);
      _m.compose(_p, _q, _s);
      this.foam.setMatrixAt(s.index, _m);
    }
    for (const m of this.meshes()) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  /** Water surface point at a stone (for splashes). */
  splashPoint(s: Stone) {
    return s.centre.clone().setY(WATER_Y + 0.15);
  }

  dispose() {
    for (const m of this.meshes()) m.dispose();
    for (const o of this.owned) o.dispose();
  }
}
