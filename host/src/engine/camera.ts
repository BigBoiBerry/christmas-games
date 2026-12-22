// Camera director: rail / chase / arena / fixed framing of the active pack, zoom-to-fit, shake,
// intro flyovers and scripted shots, plus straggler detection for races.
import * as THREE from 'three';
import type { CameraSetup, ChaseSetup } from '../rounds/types';

export interface Framable {
  readonly id: string;
  readonly position: THREE.Vector3;
  readonly progress?: number;
}

type Mode = CameraSetup['mode'] | 'flyover' | 'shot' | 'spotlight';

// Vertical half-span at the focus for a 0.7 m head to cover 45 pixels at 1080p.
const READABLE_SPAN = 0.7 * 540 / 45;

const DEFAULT_OFFSET = new THREE.Vector3(0, 10, 13);
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _ndc = new THREE.Vector3();

export class Rail {
  readonly cum: number[] = [0];
  readonly total: number;
  constructor(readonly pts: THREE.Vector3[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    this.total = this.cum[this.cum.length - 1];
  }
  /** Closest point within an arc-length interval, including clipped end segments. */
  project(p: THREE.Vector3, from = 0, to = this.total): { s: number; dist: number } {
    let bestS = 0;
    let bestD = Infinity;
    for (let i = 0; i < this.pts.length - 1; i++) {
      if (this.cum[i + 1] < from) continue;
      if (this.cum[i] > to) break;
      const a = this.pts[i];
      const b = this.pts[i + 1];
      _v.subVectors(b, a);
      const length = this.cum[i + 1] - this.cum[i];
      const along = _v2.subVectors(p, a).dot(_v) / (length || 1);
      const s = THREE.MathUtils.clamp(this.cum[i] + along, Math.max(from, this.cum[i]), Math.min(to, this.cum[i + 1]));
      _v2.copy(a).addScaledVector(_v, (s - this.cum[i]) / (length || 1));
      const d = _v2.distanceToSquared(p);
      if (d < bestD) {
        bestD = d;
        bestS = s;
      }
    }
    if (this.pts.length === 1) return { s: 0, dist: p.distanceTo(this.pts[0]) };
    return { s: bestS, dist: Math.sqrt(bestD) };
  }
  at(s: number, out: THREE.Vector3): THREE.Vector3 {
    if (this.pts.length === 1) return out.copy(this.pts[0]);
    s = Math.max(0, Math.min(this.total, s));
    let i = 0;
    while (i < this.cum.length - 2 && this.cum[i + 1] < s) i++;
    const segLen = this.cum[i + 1] - this.cum[i] || 1;
    return out.lerpVectors(this.pts[i], this.pts[i + 1], (s - this.cum[i]) / segLen);
  }
  /** Yaw of the rail direction relative to -Z (0 = course runs toward -Z). */
  yawAt(s: number): number {
    if (this.pts.length < 2) return 0;
    const a = this.at(s - 4, new THREE.Vector3());
    const b = this.at(s + 4, new THREE.Vector3());
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    if (Math.hypot(dx, dz) < 0.5) return 0;
    return Math.atan2(-dx, -dz);
  }
}

/** Simulation clock for the catch line. Only the fixed step may advance it. */
export class Chase {
  progress = 0;
  constructor(readonly rail: Rail, readonly setup: ChaseSetup) {}

  get catchLine() {
    return this.progress - (this.setup.catchDistance ?? 8);
  }

  railPoint(distance: number, target = new THREE.Vector3()) {
    return this.rail.at(distance, target);
  }

  /** One 60 Hz step. Leave room for hits and dives without considering other turns of a spiral. */
  track(position: THREE.Vector3, previous: number) {
    // Search far enough to see across a corner cut by a running jump.
    // Limiting the search to one step traps the projection on the approach
    // segment. Limit the resulting motion instead, still well shy of a lap.
    const nearest = this.rail.project(position, previous - 6, previous + 6).s;
    return THREE.MathUtils.clamp(nearest, previous - 0.6, previous + 1);
  }

  advance(dt: number, elapsed: number, leader: number) {
    const moving = Math.min(dt, elapsed - (this.setup.graceSec ?? 3));
    if (moving <= 0) return;
    // Keep counting past the end so the line can sweep the last metres of track.
    this.progress = Math.max(this.progress + moving * Math.max(0, this.setup.speed(elapsed)),
      leader - (this.setup.maxLead ?? 9));
  }
}

const CHASE_OFFSET = new THREE.Vector3(0, 6.5, 11.5);

export class CameraDirector {
  readonly camera: THREE.PerspectiveCamera;
  /** Ground-plane camera basis for camera-relative controls. */
  readonly forward = new THREE.Vector3(0, 0, -1);
  readonly right = new THREE.Vector3(1, 0, 0);
  mode: Mode = 'shot';
  private setup: CameraSetup | null = null;
  private rail: Rail | null = null;
  chase: Chase | null = null;
  private chaseAim = 0;
  private readonly offset = DEFAULT_OFFSET.clone();
  private readonly focus = new THREE.Vector3();
  private readonly pos = new THREE.Vector3(0, 8, 14);
  private readonly look = new THREE.Vector3();
  private readonly tgtPos = new THREE.Vector3();
  private readonly tgtLook = new THREE.Vector3();
  private zoom = 1;
  private yaw = 0;
  private railS = 0;
  private blendRate = 8;
  private snapNext = true;
  private shakeI = 0;
  private shakeT = 0;
  private shakeDur = 1;
  private shakeClock = 0;
  private fly: { curve: THREE.CatmullRomCurve3; t: number; dur: number; done?: () => void } | null = null;
  private shotPos = new THREE.Vector3();
  private shotLook = new THREE.Vector3();
  private orbit = 0;
  private offscreen = new Map<string, number>();
  private baseFov = 50;
  private readonly back = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly base = new THREE.Vector3();
  private readonly lateral = new THREE.Vector3();
  private readonly railOffset = new THREE.Vector3();
  private trailingEdge = 0;
  private fitSpan = 8;
  private lift = 0;
  private spot: {
    target: Framable; offset: THREE.Vector3; height: number;
    move?: { from: THREE.Vector3; look: THREE.Vector3; elapsed: number; duration: number };
  } | null = null;
  private spotYaw = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(50, aspect, 0.1, 600);
    this.camera.position.copy(this.pos);
  }

  /** Current rail focus arc length (rail mode). */
  get focusS() {
    return this.chase?.progress ?? this.railS;
  }

  /** Where the framed action is (for the shadow camera). False during flyovers and shots. */
  shadowFocus(out: THREE.Vector3): boolean {
    switch (this.mode) {
      case 'rail':
      case 'chase':
      case 'arena':
        out.copy(this.focus);
        return true;
      case 'fixed':
        out.copy(this.setup?.lookAt ?? this.look);
        return true;
      case 'spotlight':
        out.copy(this.look);
        return true;
      default:
        return false;
    }
  }

  setRound(setup: CameraSetup, snap = true) {
    this.spot = null;
    this.setup = setup;
    this.mode = setup.mode;
    this.rail = setup.rail && setup.rail.length ? new Rail(setup.rail) : null;
    if (this.mode === 'rail' && !this.rail) this.mode = 'arena';
    this.chase = null;
    this.chaseAim = 0;
    if (this.mode === 'chase') {
      if (!setup.chase || !this.rail?.total) throw new Error('Chase camera needs chase settings and a non-empty rail');
      this.chase = new Chase(this.rail, setup.chase);
    }
    this.offset.copy(setup.offset ?? (this.chase ? CHASE_OFFSET : DEFAULT_OFFSET));
    this.railOffset.copy(this.offset);
    this.baseFov = setup.fov ?? 50;
    // A narrower lens reduces perspective shrinkage across deep arenas. Keep
    // the round's camera distance limits, and leave close fixed views alone.
    // Fixed views allow another 10% depth for players behind the centre.
    const distance = this.mode === 'arena' ? this.offset.length() * (setup.maxZoom ?? 2.2)
      : this.mode === 'fixed' && setup.position && setup.lookAt ? setup.position.distanceTo(setup.lookAt) * 1.1 : 0;
    if (distance > 0) {
      const readableFov = THREE.MathUtils.radToDeg(2 * Math.atan(READABLE_SPAN / distance));
      this.baseFov = Math.min(this.baseFov, Math.max(29, readableFov));
    }
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.zoom = 1;
    this.railS = 0;
    this.lift = 0;
    this.offscreen.clear();
    this.fly = null;
    if (snap) this.snapNext = true;
    else this.blendRate = 1.5;
  }

  /** Static (optionally slowly orbiting) shot. */
  setShot(position: THREE.Vector3, lookAt: THREE.Vector3, opts?: { fov?: number; snap?: boolean; orbit?: number }) {
    this.mode = 'shot';
    this.fly = null;
    this.shotPos.copy(position);
    this.shotLook.copy(lookAt);
    this.orbit = opts?.orbit ?? 0;
    this.camera.fov = opts?.fov ?? 50;
    this.camera.updateProjectionMatrix();
    if (opts?.snap ?? true) this.snapNext = true;
    else this.blendRate = 1.5;
  }

  /**
   * Close-up on one player. Offset is rail-local on courses, world-space on fixed stages.
   * Use travelSec for a timed ease between portraits. In a chase, stay in front
   * so the catch wall behind the winner cannot occlude their celebration.
   */
  spotlight(target: Framable, opts?: { offset?: THREE.Vector3; height?: number; fov?: number; travelSec?: number }) {
    this.mode = 'spotlight';
    this.fly = null;
    this.spot = {
      target,
      offset: (opts?.offset ?? new THREE.Vector3(1.0, 1.5, this.chase ? -4.4 : 4.4)).clone(),
      height: opts?.height ?? 1.25,
      move: opts?.travelSec ? {
        from: this.pos.clone(), look: this.look.clone(), elapsed: 0, duration: opts.travelSec,
      } : undefined,
    };
    const s = this.chase ? target.progress : undefined;
    this.spotYaw = this.rail ? this.rail.yawAt(s ?? this.rail.project(target.position).s) : 0;
    this.camera.fov = opts?.fov ?? 42;
    this.camera.updateProjectionMatrix();
    this.blendRate = 1.2;
  }

  /** Return to the round's framing mode (after a flyover or shot). */
  resume(snap = false) {
    this.spot = null;
    if (this.setup) {
      const m = this.setup.mode;
      this.mode = m === 'rail' && !this.rail ? 'arena' : m;
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
    this.fly = null;
    if (snap) this.snapNext = true;
    else this.blendRate = 1.2;
  }

  flyover(points: THREE.Vector3[], durationSec: number, done?: () => void) {
    if (points.length < 2) {
      done?.();
      return;
    }
    this.mode = 'flyover';
    this.fly = { curve: new THREE.CatmullRomCurve3(points, false, 'centripetal'), t: 0, dur: durationSec, done };
    this.snapNext = true;
  }

  shake(intensity: number, durationSec: number) {
    if (intensity * 1 >= this.shakeI * (this.shakeT / this.shakeDur)) {
      this.shakeI = Math.min(1, intensity);
      this.shakeDur = Math.max(0.05, durationSec);
      this.shakeT = this.shakeDur;
    }
  }

  railProgress(p: THREE.Vector3): number {
    return this.rail ? this.rail.project(p).s : 0;
  }

  setAspect(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, players: readonly Framable[]) {
    const smooth = (rate: number) => 1 - Math.exp(-rate * dt);
    switch (this.mode) {
      case 'flyover': {
        const f = this.fly!;
        f.t = Math.min(1, f.t + dt / f.dur);
        const e = f.t < 0.5 ? 2 * f.t * f.t : 1 - Math.pow(-2 * f.t + 2, 2) / 2;
        f.curve.getPointAt(e, this.tgtPos);
        f.curve.getPointAt(Math.min(1, e + 0.08), this.tgtLook);
        if (e > 0.92) {
          // Look a bit further along the final direction.
          _v.subVectors(this.tgtLook, this.tgtPos);
          if (_v.lengthSq() < 0.01) f.curve.getTangentAt(1, _v);
          this.tgtLook.copy(this.tgtPos).add(_v.normalize().multiplyScalar(5));
        }
        this.tgtLook.y -= 1.5;
        if (f.t >= 1) {
          const done = f.done;
          this.fly = null;
          this.resume(false);
          done?.();
        }
        break;
      }
      case 'shot': {
        this.tgtLook.copy(this.shotLook);
        if (this.orbit) {
          _v.subVectors(this.shotPos, this.shotLook).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.orbit * dt);
          this.shotPos.copy(this.shotLook).add(_v);
        }
        this.tgtPos.copy(this.shotPos);
        break;
      }
      case 'spotlight': {
        const sp = this.spot!;
        this.tgtLook.copy(sp.target.position).y += sp.height;
        _v.copy(sp.offset).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.spotYaw);
        this.tgtPos.copy(sp.target.position).add(_v);
        break;
      }
      case 'fixed': {
        this.tgtPos.copy(this.setup?.position ?? DEFAULT_OFFSET);
        this.tgtLook.copy(this.setup?.lookAt ?? new THREE.Vector3());
        break;
      }
      case 'chase':
        this.updateChase(dt, players, smooth);
        break;
      case 'rail':
        this.updateRail(dt, players, smooth);
        break;
      case 'arena':
        this.updateArena(dt, players, smooth);
        break;
    }

    const move = this.mode === 'spotlight' && this.spot?.move;
    if (this.snapNext) {
      this.pos.copy(this.tgtPos);
      this.look.copy(this.tgtLook);
      this.snapNext = false;
      this.blendRate = 8;
    } else if (move) {
      move.elapsed += dt;
      const t = THREE.MathUtils.smoothstep(move.elapsed, 0, move.duration);
      this.pos.lerpVectors(move.from, this.tgtPos, t);
      this.look.lerpVectors(move.look, this.tgtLook, t);
      // Pull back on long pans so the camera doesn't skim past intervening faces.
      const arc = Math.max(0, move.look.distanceTo(this.tgtLook) - 2) * t * (1 - t);
      this.pos.addScaledVector(_v.subVectors(this.pos, this.look).normalize(), arc);
      if (t === 1) this.spot!.move = undefined;
    } else {
      const fast = this.mode === 'flyover' ? 30 : 8;
      this.blendRate = Math.min(fast, this.blendRate + dt * 4);
      const k = smooth(this.blendRate);
      this.pos.lerp(this.tgtPos, k);
      this.look.lerp(this.tgtLook, k);
    }

    this.camera.position.copy(this.pos);
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      this.shakeClock += dt;
      const a = this.shakeI * 0.45 * Math.max(0, this.shakeT / this.shakeDur);
      const c = this.shakeClock * 40;
      this.camera.position.x += Math.sin(c * 1.1) * a;
      this.camera.position.y += Math.sin(c * 1.7 + 1) * a * 0.7;
      this.camera.position.z += Math.sin(c * 1.3 + 2) * a * 0.5;
    }
    this.camera.lookAt(this.look);
    this.camera.updateMatrixWorld();

    // Ground-plane basis for controls.
    this.camera.getWorldDirection(_v);
    _v.y = 0;
    if (_v.lengthSq() < 0.01) _v.set(0, 1, 0).applyQuaternion(this.camera.quaternion).setY(0);
    if (_v.lengthSq() > 1e-4) {
      this.forward.copy(_v.normalize());
      this.right.set(-this.forward.z, 0, this.forward.x);
    }
  }

  /** Solve the frustum inequalities directly. Moving along the viewing axis changes
   * depth only, so one pass fits feet and name tags, even on the near side of the pack. */
  private fitZoom(focus: THREE.Vector3, offset: THREE.Vector3, players: readonly Framable[], min: number, max: number, preview = 0) {
    if (!players.length) return this.zoom;
    const length = offset.length() || 1;
    const back = this.back.copy(offset).divideScalar(length);
    const right = this.side.crossVectors(THREE.Object3D.DEFAULT_UP, back).normalize();
    if (!right.lengthSq()) right.set(1, 0, 0);
    const up = this.up.crossVectors(back, right);
    const tan = Math.tan(this.camera.fov * Math.PI / 360);
    const sideX = Math.cos(this.yaw), sideZ = -Math.sin(this.yaw);
    let distance = min * length;
    let top = -Infinity, bottom = Infinity;
    let left = Infinity, rightEdge = -Infinity;
    const arena = this.mode === 'arena';
    const rearChase = this.mode === 'chase' && this.offset.z > 0;
    const topSlope = tan * (arena ? 0.8 : 0.74), bottomSlope = tan * 0.86;
    const sideSlope = tan * this.camera.aspect * (arena ? 0.9 : 0.86);
    for (const p of players) {
      const local = _ndc.subVectors(p.position, focus);
      for (let i = 0; i < (preview ? 3 : 2); i++) {
        local.y = p.position.y - focus.y + (i === 1 ? 2 : 0);
        if (i === 2) {
          local.x += preview * sideZ;
          local.z -= preview * sideX;
        }
        const y = local.dot(up);
        const x = Math.abs(local.dot(right)) + 0.4;
        if (rearChase || arena) {
          // Shift the aim vertically before backing away. On climbs the path itself
          // can occupy most of the frame, with very little spare room below the feet.
          const z = local.dot(back);
          top = Math.max(top, y + z * topSlope);
          bottom = Math.min(bottom, y - z * bottomSlope);
          if (arena) {
            // Leave at least six metres of the field visible at the near player
            // so a shrinking group can still see adjacent ice or incoming hazards.
            distance = Math.max(distance, z + 3 / tan);
            const side = local.dot(right);
            left = Math.min(left, side - 0.4 - z * sideSlope);
            rightEdge = Math.max(rightEdge, side + 0.4 + z * sideSlope);
          } else distance = Math.max(distance, z + x / sideSlope);
          continue;
        }
        const depth = Math.max(x / (0.82 * this.camera.aspect), Math.abs(y) / (y > 0 ? 0.68 : 0.78)) / tan;
        distance = Math.max(distance, depth + local.dot(back));
      }
    }
    if (arena) distance = Math.max(distance, (rightEdge - left) / (2 * sideSlope));
    if (rearChase || arena) {
      distance = Math.max(distance, (top - bottom) / (topSlope + bottomSlope));
      if (arena) focus.addScaledVector(right, THREE.MathUtils.clamp(0, rightEdge - distance * sideSlope, left + distance * sideSlope));
      focus.addScaledVector(up, THREE.MathUtils.clamp(0, top - distance * topSlope, bottom + distance * bottomSlope));
    }
    return Math.min(max, distance / length);
  }

  private smoothZoom(target: number, dt: number) {
    if (this.snapNext) {
      this.zoom = target;
      return;
    }
    // Zoom out quickly (don't lose anyone), zoom in gently.
    const rate = target > this.zoom ? 8 : 1.2;
    this.zoom += (target - this.zoom) * (1 - Math.exp(-rate * dt));
  }

  private updateChase(dt: number, players: readonly Framable[], smooth: (r: number) => number) {
    const chase = this.chase!;
    const setup = this.setup!;
    const rail = chase.rail;
    let tail = Infinity, front = 0;
    for (const p of players) {
      const s = p.progress ?? rail.project(p.position).s;
      tail = Math.min(tail, s);
      front = Math.max(front, s);
    }
    // On a straight descent the threat is a wall across the track. Anchor the
    // shot to its visible edge, even before it starts moving. On the spiral
    // the rising sea fills the background so follow the last live runner.
    const lead = setup.lead ?? 3.5;
    const downhill = rail.pts.length === 2 && rail.pts[1].y < rail.pts[0].y;
    const spread = players.length && rail.pts.length > 2 ? Math.max(0, front - tail - 6) : 0;
    if (downhill) {
      this.chaseAim = Math.max(chase.progress, chase.setup.catchDistance ?? 8) + lead;
    } else if (players.length) {
      // As runners spread around a bend, aim nearer the middle of their
      // arc. Otherwise the trunk and the next tier can hide the leaders.
      const aim = Math.min(rail.total, tail + lead + spread * 0.5);
      // Cut with a teleport rather than leaving the respawn off screen while easing.
      if (this.chaseAim - aim > 2) this.snapNext = true;
      this.chaseAim = aim;
    }
    rail.at(this.chaseAim, this.focus);
    // Anticipate bends so the camera stays outside the spiral as the shot eases in.
    const heading = rail.yawAt(Math.min(rail.total, this.chaseAim + lead + spread * 0.15));
    this.yaw += wrap(heading - this.yaw) * (this.snapNext ? 1 : smooth(5));
    const offset = this.railOffset.copy(this.offset).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.yaw);
    const min = setup.minZoom ?? 0.8, max = setup.maxZoom ?? 2.3;
    this.smoothZoom(this.fitZoom(this.focus, offset, players, min, max, 1.4), dt);
    this.tgtPos.copy(this.focus).addScaledVector(offset, this.zoom);
    this.tgtLook.copy(this.focus);
  }

  private updateRail(dt: number, players: readonly Framable[], smooth: (r: number) => number) {
    const rail = this.rail!;
    const front = this.offset.z < 0;
    // Zoom-to-fit only keeps `fitWindow` metres behind the leader in frame, so the leading pack
    // stays big enough to read faces. Runners further back may sit off the top of the screen;
    // they are only sent back to the pack beyond `windowLength`.
    const windowLength = front ? 15 : 18;
    const fitWindow = Math.min(windowLength, this.setup?.window ?? (front ? 11 : 18));
    if (players.length) {
      let maxS = -Infinity;
      let minS = Infinity;
      const ss: number[] = [];
      for (const p of players) {
        const s = rail.project(p.position).s;
        ss.push(s);
        maxS = Math.max(maxS, s);
        minS = Math.min(minS, s);
      }
      this.trailingEdge = maxS - windowLength;
      // Leaders first, but never leave most of the room off-screen: widen the fit (up to +4 m)
      // until at least half of the runners are in frame.
      let fit = fitWindow;
      if (ss.length > 2) {
        const sorted = [...ss].sort((a, b) => b - a);
        const median = maxS - sorted[Math.ceil(ss.length / 2) - 1];
        fit = Math.min(windowLength, fitWindow + 4, Math.max(fitWindow, median + 0.5));
      }
      this.fitSpan += (fit - this.fitSpan) * (this.snapNext ? 1 : smooth(1.2));
      const lo = Math.max(minS, maxS - this.fitSpan);
      const lead = this.setup?.lead ?? (front ? 3.5 : 1);
      const centerS = Math.min(rail.total, (lo + maxS) / 2 + lead);
      const base = rail.at(centerS, this.base);
      // Lateral/vertical offset of the framed players from the rail.
      const lat = this.lateral.set(0, 0, 0);
      const framed: Framable[] = [];
      players.forEach((p, i) => {
        if (ss[i] < lo - 0.5) return;
        rail.at(ss[i], _v);
        lat.add(_v2.subVectors(p.position, _v));
        framed.push(p);
      });
      if (framed.length) lat.divideScalar(framed.length);
      lat.y = THREE.MathUtils.clamp(lat.y * 0.35, -0.5, 0.6) + (front ? 0.55 : 0);
      if (lat.length() > 6) lat.setLength(6);
      const target = base.add(lat);
      const firstFrame = this.snapNext;
      const k = firstFrame ? 1 : smooth(front ? 6 : 3.2);
      this.railS += (centerS - this.railS) * k;
      this.focus.lerp(target, k);
      if (firstFrame) this.focus.copy(target);
      const yawT = rail.yawAt(this.railS);
      this.yaw += wrap(yawT - this.yaw) * (firstFrame ? 1 : smooth(1.5));
      // Peek over an upcoming climb without steepening the shot on flat ground.
      const rise = front ? rail.at(maxS + 6, _v).y - rail.at(maxS, _v2).y : 0;
      this.lift += (THREE.MathUtils.clamp(rise * 1.6, 0, 5) - this.lift) * k;
      const offVec = this.railOffset.copy(this.offset).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.yaw);
      offVec.y += this.lift;
      const minZoom = this.setup?.minZoom ?? (front ? 0.72 : 0.8);
      this.smoothZoom(this.fitZoom(this.focus, offVec, framed, minZoom, this.setup?.maxZoom ?? 2.3, front ? 3.6 : 0), dt);
    }
    _v.copy(this.railOffset).multiplyScalar(this.zoom);
    this.tgtPos.copy(this.focus).add(_v);
    this.tgtLook.copy(this.focus);
  }

  private updateArena(dt: number, players: readonly Framable[], smooth: (r: number) => number) {
    const center = this.setup?.center ?? new THREE.Vector3();
    const target = new THREE.Vector3();
    if (players.length) {
      for (const p of players) target.add(p.position);
      target.divideScalar(players.length);
      target.lerp(center, 0.3);
    } else target.copy(center);
    const min = this.setup?.minZoom ?? 0.7;
    const max = this.setup?.maxZoom ?? 2.2;
    const readable = READABLE_SPAN / (this.offset.length() * Math.tan(this.baseFov * Math.PI / 360));
    const zoom = this.fitZoom(target, this.offset, players, min, THREE.MathUtils.clamp(readable, min, max));
    if (this.snapNext) this.focus.copy(target);
    else this.focus.lerp(target, smooth(6));
    this.smoothZoom(zoom, dt);
    this.tgtPos.copy(this.focus).addScaledVector(this.offset, this.zoom);
    this.tgtLook.copy(this.focus);
  }

  /** Rail mode: players behind the camera window and off-screen for > `limit` seconds. */
  stragglers<T extends Framable>(dt: number, players: readonly T[], limit = 2): T[] {
    if (this.mode !== 'rail' || !this.rail) {
      this.offscreen.clear();
      return [];
    }
    const out: T[] = [];
    for (const p of players) {
      _ndc.copy(p.position).setY(p.position.y + 0.7).project(this.camera);
      const off = _ndc.z > 1 || Math.abs(_ndc.x) > 1.08 || Math.abs(_ndc.y) > 1.12;
      // Facing backwards, distant runners may technically project inside the
      // frustum long after they disappear behind the course or the HUD.
      const s = this.rail.project(p.position).s;
      const behind = s < this.trailingEdge;
      const lost = off || (this.offset.z < 0 && (_ndc.y > 0.8 || s < this.trailingEdge - 5));
      const t = lost && behind ? (this.offscreen.get(p.id) ?? 0) + dt : 0;
      if (t > limit) {
        out.push(p);
        this.offscreen.set(p.id, 0);
      } else this.offscreen.set(p.id, t);
    }
    return out;
  }

  /** Is a world point inside the current view (with margin)? */
  isVisible(p: THREE.Vector3, margin = 0.9): boolean {
    _ndc.copy(p).project(this.camera);
    return _ndc.z < 1 && Math.abs(_ndc.x) < margin && Math.abs(_ndc.y) < margin;
  }
}

function wrap(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
