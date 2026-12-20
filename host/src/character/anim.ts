// Procedural character animation: pose channels, locomotion/state layers, emotes.
// Everything is computed fresh each frame from (time, physics sample); state changes are
// cross-faded by smoothed layer weights, and wobbly secondary motion (squash spring, head
// lag, hat / scarf chains) is layered on top in index.ts.
import type { CharacterEmote, MotorState } from './types';
import { clamp, lerp, ramp, smooth } from './util';

// ---------------------------------------------------------------------------
// Pose channels

export const CH = {
  rootX: 0,
  rootY: 1,
  rootZ: 2,
  rootPitch: 3,
  rootRoll: 4,
  rootYaw: 5,
  pivotY: 6,
  squash: 7,
  hipsPitch: 8,
  hipsRoll: 9,
  hipsYaw: 10,
  spinePitch: 11,
  spineRoll: 12,
  spineYaw: 13,
  headPitch: 14,
  headRoll: 15,
  headYaw: 16,
  armLSwing: 17,
  armLOut: 18,
  armLTwist: 19,
  armLElbow: 20,
  armLStretch: 21,
  armRSwing: 22,
  armROut: 23,
  armRTwist: 24,
  armRElbow: 25,
  armRStretch: 26,
  legLSwing: 27,
  legLOut: 28,
  legLKnee: 29,
  legLFoot: 30,
  legRSwing: 31,
  legROut: 32,
  legRKnee: 33,
  legRFoot: 34,
  hatScale: 35,
  /** elbow bend towards the body midline (rubber-hose curve, e.g. arms around a carried box) */
  armLIn: 36,
  armRIn: 37,
} as const;
export type Channel = keyof typeof CH;
export const NCH = 38;
export type Pose = Float32Array;

const NEUTRAL = new Float32Array(NCH);
NEUTRAL[CH.squash] = 1;
NEUTRAL[CH.armLStretch] = 1;
NEUTRAL[CH.armRStretch] = 1;
NEUTRAL[CH.armLOut] = 0.36;
NEUTRAL[CH.armROut] = 0.36;
NEUTRAL[CH.armLElbow] = 0.15;
NEUTRAL[CH.armRElbow] = 0.15;
NEUTRAL[CH.hatScale] = 1;

export const newPose = (): Pose => new Float32Array(NEUTRAL);
const reset = (p: Pose) => p.set(NEUTRAL);

const UPPER: number[] = [
  CH.spinePitch,
  CH.spineRoll,
  CH.spineYaw,
  CH.headPitch,
  CH.headRoll,
  CH.headYaw,
  CH.armLSwing,
  CH.armLOut,
  CH.armLTwist,
  CH.armLElbow,
  CH.armLStretch,
  CH.armRSwing,
  CH.armROut,
  CH.armRTwist,
  CH.armRElbow,
  CH.armRStretch,
  CH.hatScale,
  CH.armLIn,
  CH.armRIn,
];
const ALL: number[] = Array.from({ length: NCH }, (_, i) => i);

function mixInto(out: Pose, src: Pose, w: number, mask: number[] = ALL) {
  if (w <= 0) return;
  if (w >= 1) {
    for (const i of mask) out[i] = src[i];
    return;
  }
  for (const i of mask) out[i] += (src[i] - out[i]) * w;
}

/** Set symmetric arm/leg channels. */
function arms(p: Pose, swing: number, out: number, elbow: number, stretch = 1) {
  p[CH.armLSwing] = p[CH.armRSwing] = swing;
  p[CH.armLOut] = p[CH.armROut] = out;
  p[CH.armLElbow] = p[CH.armRElbow] = elbow;
  p[CH.armLStretch] = p[CH.armRStretch] = stretch;
}

// Keyframe helper: keys = [time, {channel: value}], missing channels stay at neutral.
type Key = [number, Partial<Record<Channel, number>>];
function keyframes(p: Pose, keys: Key[], t: number) {
  if (t <= keys[0][0]) return applyKey(p, keys[0][1], keys[0][1], 0);
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, k0] = keys[i];
    const [t1, k1] = keys[i + 1];
    if (t <= t1) return applyKey(p, k0, k1, smooth((t - t0) / (t1 - t0)));
  }
  const last = keys[keys.length - 1][1];
  applyKey(p, last, last, 0);
}
function applyKey(p: Pose, a: Key[1], b: Key[1], f: number) {
  const names = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<Channel>;
  for (const n of names) {
    const i = CH[n];
    const va = a[n] ?? NEUTRAL[i];
    const vb = b[n] ?? NEUTRAL[i];
    p[i] = lerp(va, vb, f);
  }
}

// ---------------------------------------------------------------------------

export const EMOTE_DURATION: Record<CharacterEmote, number> = {
  wave: 2.4,
  dance: 4.4,
  laugh: 2.6,
  cry: 2.8,
  celebrate: 2.5,
  sad: 3.0,
  taunt: 2.8,
};

/** Inputs for one frame, derived by the visual from the LocomotionSample. */
export interface AnimInput {
  dt: number;
  state: MotorState;
  grounded: boolean;
  carrying: boolean;
  /** velocity in character-local space (x left, z forward), m/s */
  vx: number;
  vy: number;
  vz: number;
  /** local horizontal acceleration (smoothed), m/s² */
  ax: number;
  az: number;
  /** yaw rate of the root, rad/s (positive = turning left) */
  yawRate: number;
  jumped: boolean;
  landed: boolean;
  /** is the core rotating the root (e.g. physics tumble)? */
  rootTilted: boolean;
  /** direction to camera in local space: yaw (0 = in front), pitch (+ = camera above). null if unknown */
  camYaw: number | null;
  camPitch: number;
}

/** One-shot events for FX / springs, produced by the animator each frame. */
export interface AnimEvents {
  jumped: boolean;
  landed: number; // impact strength 0..1 (0 = none)
  tumbleStart: boolean;
  hop: boolean; // finished-hop touchdown
  emoteFx: { kind: CharacterEmote; t: number } | null;
}

type Layer = 'air' | 'dive' | 'tumble' | 'getup' | 'finished' | 'ghost' | 'land';

export class Animator {
  readonly pose = newPose();
  private tmp = newPose();
  private time = 0;
  private seed: number;
  private state: MotorState = 'ground';
  private stateT = 0;
  private phase = 0;
  private runW = 0;
  private w: Record<Layer, number> = { air: 0, dive: 0, tumble: 0, getup: 0, finished: 0, ghost: 0, land: 0 };
  private grabW = 0;
  private carryW = 0;
  private landT = 9;
  private landAmt = 0;
  private lastVy = 0;
  private spin = 0;
  private spinRate = 0;
  private ownSpinW = 0;
  private blinkT = 0;
  private nextBlink = 2;
  private lookYaw = 0;
  private lookPitch = 0;
  private emoteName: CharacterEmote | null = null;
  private emoteT = 0;
  private emoteW = 0;
  private emoteStopping = false;
  private emoteYaw = 0;
  private hopPrev = 0;
  readonly events: AnimEvents = { jumped: false, landed: 0, tumbleStart: false, hop: false, emoteFx: null };
  /** Exposed for FX: 0..1 */
  dizzy = 0;
  sad = 0;
  ghost = 0;

  constructor(seed: number) {
    this.seed = seed;
    this.time = seed * 13.7;
    this.nextBlink = 1 + (seed % 3);
  }

  get currentEmote() {
    return this.emoteW > 0.01 ? this.emoteName : null;
  }
  get blinking() {
    return this.blinkT < 0.13;
  }

  emote(e: CharacterEmote) {
    this.emoteName = e;
    this.emoteT = 0;
    this.emoteStopping = false;
  }
  stopEmote() {
    this.emoteStopping = true;
  }

  update(i: AnimInput): Pose {
    const dt = i.dt;
    this.time += dt;
    const t = this.time;
    const ev = this.events;
    ev.jumped = i.jumped;
    ev.landed = 0;
    ev.tumbleStart = false;
    ev.hop = false;
    ev.emoteFx = null;

    if (i.state !== this.state) {
      if (i.state === 'tumbling') {
        ev.tumbleStart = true;
        this.spin = 0;
        this.spinRate = 12;
      }
      if (this.state === 'tumbling') this.spin = ((this.spin % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
      this.state = i.state;
      this.stateT = 0;
    } else this.stateT += dt;

    if (!i.grounded) this.lastVy = Math.min(this.lastVy, i.vy);
    if (i.landed) {
      this.landT = 0;
      this.landAmt = clamp((-this.lastVy - 1) / 9, 0.15, 1);
      ev.landed = this.landAmt;
      this.lastVy = 0;
    }
    if (i.grounded && !i.landed) this.lastVy = 0;
    this.landT += dt;

    const hSpeed = Math.hypot(i.vx, i.vz);
    const st = this.state;

    // ---- layer weights
    const target: Record<Layer, number> = {
      air: st === 'air' || (st === 'ground' && !i.grounded) ? 1 : 0,
      dive: st === 'diving' ? 1 : 0,
      tumble: st === 'tumbling' ? 1 : 0,
      getup: st === 'getting-up' ? 1 : 0,
      finished: st === 'finished' ? 1 : 0,
      ghost: st === 'eliminated' ? 1 : 0,
      land: st === 'ground' || st === 'grabbing' ? 1 - ramp(this.landT, 0.06, 0.32) : 0,
    };
    const rate: Record<Layer, number> = { air: 12, dive: 16, tumble: 18, getup: 14, finished: 6, ghost: 3, land: 30 };
    for (const k of Object.keys(this.w) as Layer[]) {
      this.w[k] += (target[k] - this.w[k]) * (1 - Math.exp(-rate[k] * dt));
    }
    if (i.landed) this.w.land = 1;
    this.grabW += ((st === 'grabbing' ? 1 : 0) - this.grabW) * (1 - Math.exp(-14 * dt));
    this.carryW += ((i.carrying && st !== 'tumbling' && st !== 'diving' ? 1 : 0) - this.carryW) * (1 - Math.exp(-9 * dt));

    // ---- base locomotion: idle ↔ run
    const runTarget = st === 'eliminated' ? 0 : ramp(hSpeed, 0.25, 1.4);
    this.runW += (runTarget - this.runW) * (1 - Math.exp(-10 * dt));
    const freq = clamp(1.25 + hSpeed * 0.42, 1.25, 4.2);
    this.phase += Math.PI * 2 * freq * dt * (0.25 + 0.75 * this.runW);

    const p = this.pose;
    this.idle(p, t, i, dt);
    if (this.runW > 0.01) {
      this.run(this.tmp, hSpeed, i);
      mixInto(p, this.tmp, this.runW);
    }

    // ---- state layers
    if (this.w.land > 0.01) {
      reset(this.tmp);
      const a = this.landAmt;
      this.tmp.set(p);
      this.tmp[CH.rootY] = p[CH.rootY] - 0.07 * a;
      this.tmp[CH.legLKnee] = this.tmp[CH.legRKnee] = 0.7 * a + 0.2;
      this.tmp[CH.legLSwing] = this.tmp[CH.legRSwing] = 0.35 * a;
      this.tmp[CH.legLOut] = this.tmp[CH.legROut] = 0.15 * a;
      this.tmp[CH.armLOut] = this.tmp[CH.armROut] = 0.5 + 0.6 * a;
      this.tmp[CH.spinePitch] = 0.18 * a;
      this.tmp[CH.headPitch] = 0.12 * a;
      mixInto(p, this.tmp, this.w.land * (1 - this.w.air));
    }
    if (this.w.air > 0.01) {
      this.air(this.tmp, t, i);
      mixInto(p, this.tmp, this.w.air);
    }
    if (this.w.dive > 0.01) {
      this.dive(this.tmp, t, i);
      mixInto(p, this.tmp, this.w.dive);
    }
    // tumble spin (own spin only when the core isn't already rotating the body)
    this.ownSpinW += ((i.rootTilted ? 0 : 1) - this.ownSpinW) * (1 - Math.exp(-10 * dt));
    if (st === 'tumbling') {
      this.spinRate = Math.max(4, this.spinRate - 9 * dt);
      this.spin += this.spinRate * dt;
    }
    if (this.w.tumble > 0.01) {
      this.tumble(this.tmp, t);
      mixInto(p, this.tmp, this.w.tumble);
    }
    if (this.w.getup > 0.01) {
      this.getup(this.tmp, this.stateT);
      mixInto(p, this.tmp, this.w.getup);
    }
    if (this.w.finished > 0.01) {
      this.finished(this.tmp, t);
      mixInto(p, this.tmp, this.w.finished);
    }
    if (this.w.ghost > 0.01) {
      this.ghostPose(this.tmp, t);
      mixInto(p, this.tmp, this.w.ghost);
    }
    // upper-body overrides
    if (this.grabW > 0.01) {
      this.tmp.set(p);
      arms(this.tmp, 1.5, 0.1, 0.12, 1.25);
      this.tmp[CH.armLSwing] += Math.sin(t * 17) * 0.12;
      this.tmp[CH.armRSwing] += Math.sin(t * 17 + 2) * 0.12;
      this.tmp[CH.armLOut] = this.tmp[CH.armROut] = 0.08 + Math.sin(t * 9) * 0.05;
      this.tmp[CH.spinePitch] = 0.16;
      this.tmp[CH.headPitch] = -0.12;
      mixInto(p, this.tmp, this.grabW, UPPER);
    }
    if (this.carryW > 0.01) {
      this.tmp.set(p);
      // rubber-hose noodle arms arcing round the big head up to the present on top
      arms(this.tmp, 3.0, 0.82, 0.05, 3.1);
      this.tmp[CH.armLIn] = this.tmp[CH.armRIn] = 1.45;
      this.tmp[CH.armLSwing] += Math.sin(t * 7) * 0.05;
      this.tmp[CH.armRSwing] += Math.sin(t * 7 + 1.5) * 0.05;
      this.tmp[CH.armLOut] += Math.sin(t * 5) * 0.04;
      this.tmp[CH.armROut] -= Math.sin(t * 5) * 0.04;
      this.tmp[CH.spinePitch] = -0.05;
      this.tmp[CH.headPitch] = 0.08;
      this.tmp[CH.headYaw] *= 0.3;
      this.tmp[CH.hatScale] = 0.4;
      mixInto(p, this.tmp, this.carryW, UPPER);
      p[CH.squash] *= 1 - 0.04 * this.carryW;
    }

    // ---- emote
    this.updateEmote(p, i, hSpeed, dt);

    // ---- look at the camera when idle-ish (face visible!)
    const lookable = (st === 'ground' || st === 'finished') && this.emoteW < 0.5;
    const idleness = (1 - this.runW) * (1 - this.grabW) * (lookable ? 1 : 0);
    let ly = 0;
    let lp = 0;
    if (i.camYaw !== null && Math.abs(i.camYaw) < 2.5 && idleness > 0.01) {
      ly = clamp(i.camYaw, -1.75, 1.75);
      lp = clamp(-i.camPitch * 0.6, -0.35, 0.25);
    }
    this.lookYaw += (ly * idleness - this.lookYaw) * (1 - Math.exp(-3.5 * dt));
    this.lookPitch += (lp * idleness - this.lookPitch) * (1 - Math.exp(-3.5 * dt));
    p[CH.rootYaw] += this.lookYaw * 0.2;
    p[CH.spineYaw] += this.lookYaw * 0.22;
    p[CH.headYaw] += this.lookYaw * 0.58;
    p[CH.headPitch] += this.lookPitch;

    // ---- exposed amounts for FX
    const dizzyTarget = st === 'tumbling' ? 1 : st === 'getting-up' ? 1 - ramp(this.stateT, 0.6, 1.1) : 0;
    this.dizzy += (dizzyTarget - this.dizzy) * (1 - Math.exp(-6 * dt));
    this.ghost += ((st === 'eliminated' ? 1 : 0) - this.ghost) * (1 - Math.exp(-2.2 * dt));
    return p;
  }

  // -------------------------------------------------------------------------
  // Layer poses

  private idle(p: Pose, t: number, i: AnimInput, dt: number) {
    reset(p);
    const br = Math.sin(t * 2.3);
    p[CH.squash] = 1 + br * 0.014;
    p[CH.spinePitch] = br * 0.025 - 0.02;
    p[CH.armLOut] = 0.36 + br * 0.03;
    p[CH.armROut] = 0.36 + br * 0.03;
    p[CH.armLSwing] = Math.sin(t * 0.9 + 1) * 0.05;
    p[CH.armRSwing] = Math.sin(t * 0.9 + 2.2) * 0.05;
    p[CH.armLElbow] = p[CH.armRElbow] = 0.18;
    p[CH.rootRoll] = Math.sin(t * 0.6) * 0.03;
    p[CH.hipsRoll] = -p[CH.rootRoll] * 0.6;
    p[CH.headRoll] = Math.sin(t * 0.6 + 0.8) * 0.07;
    p[CH.headPitch] = -0.03 + Math.sin(t * 1.1) * 0.02;
    p[CH.headYaw] = Math.sin(t * 0.31 + this.seed) * 0.2 * (i.camYaw === null ? 1.5 : 0.5);
    p[CH.legLKnee] = p[CH.legRKnee] = 0.06;
    // blink-bob: a quick little dip every few seconds
    this.blinkT += dt;
    if (this.blinkT > this.nextBlink) {
      this.blinkT = 0;
      this.nextBlink = 2.2 + ((this.seed * 7919 + Math.floor(t * 10)) % 37) / 10;
    }
    const b = this.blinkT < 0.22 ? Math.sin((this.blinkT / 0.22) * Math.PI) : 0;
    p[CH.squash] -= b * 0.035;
    p[CH.headPitch] += b * 0.06;
  }

  private run(p: Pose, speed: number, i: AnimInput) {
    reset(p);
    const amp = clamp(speed / 5.5, 0.22, 1.15);
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    p[CH.legLSwing] = s * (0.42 + 0.5 * amp);
    p[CH.legRSwing] = -p[CH.legLSwing];
    p[CH.legLKnee] = Math.max(0, c) * (0.45 + 0.95 * amp) + 0.12;
    p[CH.legRKnee] = Math.max(0, -c) * (0.45 + 0.95 * amp) + 0.12;
    p[CH.legLFoot] = -Math.max(0, c) * 0.35 * amp + 0.1 * s;
    p[CH.legRFoot] = -Math.max(0, -c) * 0.35 * amp - 0.1 * s;
    p[CH.armLSwing] = -s * (0.45 + 0.75 * amp);
    p[CH.armRSwing] = s * (0.45 + 0.75 * amp);
    p[CH.armLElbow] = p[CH.armRElbow] = 0.45 + 0.55 * amp;
    p[CH.armLOut] = p[CH.armROut] = 0.28 + 0.12 * amp;
    p[CH.rootY] = Math.abs(c) * 0.06 * amp;
    p[CH.squash] = 1 + (Math.abs(c) - 0.5) * 0.09 * amp;
    // lean into speed + acceleration, bank into turns
    p[CH.rootPitch] = 0.08 + 0.14 * amp + clamp(i.az * 0.018, -0.2, 0.25);
    p[CH.rootRoll] = s * 0.045 * amp + clamp(-i.yawRate * speed * 0.035, -0.38, 0.38) + clamp(-i.ax * 0.015, -0.15, 0.15);
    p[CH.spinePitch] = 0.06 * amp;
    p[CH.hipsYaw] = s * 0.18 * amp;
    p[CH.spineYaw] = -s * 0.24 * amp;
    p[CH.headPitch] = -0.12 * amp + Math.abs(c) * 0.05;
    p[CH.headRoll] = -s * 0.05 * amp;
  }

  private air(p: Pose, t: number, i: AnimInput) {
    reset(p);
    const rise = ramp(i.vy, 0.3, 3.2);
    const fall = ramp(-i.vy, 0.6, 4.5);
    const apex = clamp(1 - rise - fall, 0, 1);
    // rising: one knee tucked, arms flung up
    const up = this.tmp2;
    reset(up);
    arms(up, 0.55, 1.6, 0.3);
    up[CH.legLSwing] = 0.9;
    up[CH.legLKnee] = 1.3;
    up[CH.legRSwing] = -0.35;
    up[CH.legRKnee] = 0.45;
    up[CH.spinePitch] = -0.1;
    up[CH.headPitch] = -0.2;
    // apex: tuck
    const ap = this.tmp3;
    reset(ap);
    arms(ap, 0.3, 1.25, 0.5);
    ap[CH.legLSwing] = ap[CH.legRSwing] = 0.75;
    ap[CH.legLKnee] = ap[CH.legRKnee] = 1.35;
    ap[CH.legLOut] = ap[CH.legROut] = 0.15;
    ap[CH.spinePitch] = 0.1;
    // falling: flail!
    reset(p);
    p[CH.armLSwing] = Math.sin(t * 15) * 1.15 + 0.7;
    p[CH.armRSwing] = Math.sin(t * 15 + 2.1) * 1.15 + 0.7;
    p[CH.armLOut] = 1.55 + Math.sin(t * 11) * 0.35;
    p[CH.armROut] = 1.55 + Math.sin(t * 11 + 1) * 0.35;
    p[CH.armLElbow] = p[CH.armRElbow] = 0.35;
    p[CH.legLSwing] = Math.sin(t * 13) * 0.65 + 0.2;
    p[CH.legRSwing] = Math.sin(t * 13 + Math.PI) * 0.65 + 0.2;
    p[CH.legLKnee] = 0.6 + Math.cos(t * 13) * 0.45;
    p[CH.legRKnee] = 0.6 - Math.cos(t * 13) * 0.45;
    p[CH.headPitch] = 0.2;
    p[CH.rootPitch] = -0.08;
    p[CH.squash] = 1.04;
    // blend
    for (let k = 0; k < NCH; k++) p[k] = p[k] * fall + up[k] * rise + ap[k] * apex;
  }
  private tmp2 = newPose();
  private tmp3 = newPose();

  private dive(p: Pose, t: number, i: AnimInput) {
    reset(p);
    const ground = i.grounded ? 1 : 0;
    p[CH.pivotY] = 0.6;
    p[CH.rootPitch] = 1.38;
    p[CH.rootY] = lerp(-0.12, -0.27, ground);
    p[CH.squash] = 1.08;
    arms(p, 2.95, 0.38, 0.08, 1.15);
    p[CH.armLSwing] += Math.sin(t * 9) * 0.08;
    p[CH.armRSwing] += Math.sin(t * 9 + 1) * 0.08;
    const k = ground ? 18 : 10;
    p[CH.legLSwing] = -0.2 + Math.sin(t * k) * 0.18;
    p[CH.legRSwing] = -0.2 - Math.sin(t * k) * 0.18;
    p[CH.legLKnee] = 0.55 + Math.sin(t * k) * 0.35;
    p[CH.legRKnee] = 0.55 - Math.sin(t * k) * 0.35;
    p[CH.headPitch] = -0.95;
    p[CH.rootRoll] = ground * Math.sin(t * 21) * 0.04;
    p[CH.hatScale] = 1;
  }

  private tumble(p: Pose, t: number) {
    reset(p);
    p[CH.pivotY] = 0.62;
    const w = this.ownSpinW;
    p[CH.rootPitch] = this.spin * w;
    p[CH.rootRoll] = Math.sin(this.spin * 0.5) * 0.45 * w;
    // keep the rolling body resting on the ground: capsule from feet-ball (-0.32) to
    // head-ball (+0.48) around the pivot, radius ~0.3
    const c = Math.cos(this.spin);
    const rest = Math.max(0.32 * c, -0.48 * c) + 0.3;
    p[CH.rootY] = (rest - 0.62 + 0.04 + Math.abs(Math.sin(this.spin * 2)) * 0.07) * w;
    p[CH.armLSwing] = Math.sin(t * 17) * 1.4;
    p[CH.armRSwing] = Math.sin(t * 17 + 2.4) * 1.4;
    p[CH.armLOut] = 1.3 + Math.sin(t * 13) * 0.6;
    p[CH.armROut] = 1.3 + Math.sin(t * 13 + 1.3) * 0.6;
    p[CH.armLElbow] = 0.4 + Math.sin(t * 9) * 0.4;
    p[CH.armRElbow] = 0.4 + Math.sin(t * 9 + 2) * 0.4;
    p[CH.legLSwing] = Math.sin(t * 15 + 1) * 1.0;
    p[CH.legRSwing] = Math.sin(t * 15 + 2.7) * 1.0;
    p[CH.legLOut] = 0.3 + Math.sin(t * 11) * 0.25;
    p[CH.legROut] = 0.3 + Math.sin(t * 11 + 2) * 0.25;
    p[CH.legLKnee] = 0.6 + Math.sin(t * 12) * 0.5;
    p[CH.legRKnee] = 0.6 + Math.sin(t * 12 + 1.7) * 0.5;
    p[CH.headRoll] = Math.sin(t * 9) * 0.4;
    p[CH.headPitch] = Math.sin(t * 7) * 0.3;
    p[CH.squash] = 1 + Math.sin(t * 14) * 0.07;
  }

  private getup(p: Pose, tau: number) {
    reset(p);
    keyframes(
      p,
      [
        [0, { pivotY: 0.6, rootPitch: -1.42, rootY: -0.32, armLOut: 1.3, armROut: 1.3, legLSwing: 0.5, legRSwing: 0.7, legLOut: 0.3, legROut: 0.3, headPitch: -0.2 }],
        [0.2, { pivotY: 0.6, rootPitch: -1.35, rootY: -0.32, armLOut: 1.1, armROut: 1.1, armLSwing: -0.3, armRSwing: -0.3, legLSwing: 0.9, legRSwing: 0.9, legLKnee: 0.4, legRKnee: 0.4, headPitch: 0.3, squash: 0.95 }],
        [0.38, { pivotY: 0.6, rootPitch: -0.5, rootY: -0.34, armLSwing: -0.7, armRSwing: -0.7, armLOut: 0.5, armROut: 0.5, legLSwing: 1.4, legRSwing: 1.4, legLKnee: 0.5, legRKnee: 0.5, spinePitch: 0.2, headPitch: 0.15 }],
        [0.56, { pivotY: 0.4, rootPitch: 0.3, rootY: -0.14, armLSwing: 0.8, armRSwing: 0.8, armLOut: 0.4, armROut: 0.4, legLSwing: 1.0, legRSwing: 1.0, legLKnee: 1.6, legRKnee: 1.6, spinePitch: 0.3, squash: 0.88 }],
        [0.72, { rootY: 0.06, squash: 1.12, armLSwing: 0.4, armRSwing: 0.4, armLOut: 1.1, armROut: 1.1, headPitch: -0.15 }],
        [0.9, { squash: 0.97, armLOut: 0.35, armROut: 0.35 }],
        [1.05, {}],
      ],
      tau,
    );
    // dizzy head shake after standing up
    const shake = ramp(tau, 0.72, 0.8) * (1 - ramp(tau, 0.9, 1.4));
    p[CH.headYaw] += Math.sin(tau * 32) * 0.35 * shake;
    p[CH.headRoll] += Math.sin(tau * 21) * 0.15 * shake;
  }

  private finished(p: Pose, t: number) {
    reset(p);
    const ph = t * 4.6;
    const sv = Math.sin(ph);
    const hop = Math.abs(sv);
    if (sv * this.hopPrev < 0) this.events.hop = true;
    this.hopPrev = sv;
    p[CH.rootY] = hop * 0.24;
    p[CH.squash] = hop < 0.2 ? 0.86 + hop * 0.7 : 1 + (hop - 0.2) * 0.1;
    arms(p, 2.7 + Math.sin(ph * 2) * 0.15, 0.7, 0.25);
    p[CH.legLKnee] = p[CH.legRKnee] = 0.25 + 0.55 * hop;
    p[CH.legLSwing] = p[CH.legRSwing] = 0.25 * hop;
    p[CH.headRoll] = Math.sin(ph * 0.5) * 0.18;
    p[CH.headPitch] = -0.18;
    p[CH.rootYaw] = Math.sin(t * 1.3) * 0.25;
  }

  private ghostPose(p: Pose, t: number) {
    reset(p);
    p[CH.rootY] = 0.38 + Math.sin(t * 2.2) * 0.08;
    p[CH.rootRoll] = Math.sin(t * 1.3) * 0.12;
    p[CH.rootPitch] = 0.1;
    arms(p, 1.2 + Math.sin(t * 2.2 + 1) * 0.15, 0.55, 0.5);
    p[CH.armLOut] += Math.sin(t * 3) * 0.1;
    p[CH.armROut] += Math.sin(t * 3 + 1) * 0.1;
    p[CH.legLSwing] = p[CH.legRSwing] = -0.3 + Math.sin(t * 2.2 + 2) * 0.1;
    p[CH.legLKnee] = p[CH.legRKnee] = 0.4;
    p[CH.legLOut] = p[CH.legROut] = -0.05;
    p[CH.headPitch] = 0.15;
    p[CH.headRoll] = 0.18 + Math.sin(t * 1.3) * 0.08;
    p[CH.squash] = 1.05;
  }

  // -------------------------------------------------------------------------
  // Emotes

  private updateEmote(p: Pose, i: AnimInput, hSpeed: number, dt: number) {
    const name = this.emoteName;
    if (name) {
      this.emoteT += dt;
      const dur = EMOTE_DURATION[name];
      const st = this.state;
      if (st === 'tumbling' || st === 'diving' || st === 'getting-up' || st === 'eliminated') this.emoteStopping = true;
      const end = this.emoteStopping || this.emoteT > dur - 0.25;
      this.emoteW += ((end ? 0 : 1) - this.emoteW) * (1 - Math.exp(-(end ? 9 : 12) * dt));
      if ((end && this.emoteW < 0.01) || this.emoteT > dur + 0.5) {
        this.emoteName = null;
        this.emoteW = 0;
        return;
      }
    } else {
      this.emoteW = 0;
      return;
    }
    // turn towards the camera for the show
    const camYaw = i.camYaw ?? 0;
    const wantYaw = name === 'taunt' ? wrapPI(camYaw + Math.PI) : clamp(camYaw, -2.6, 2.6);
    this.emoteYaw += (wantYaw - this.emoteYaw) * (1 - Math.exp(-7 * dt));
    const e = this.tmp;
    e.set(p);
    this.emotePose(e, name, this.emoteT);
    const still = hSpeed < 0.8 && this.state === 'ground';
    if (still) e[CH.rootYaw] += this.emoteYaw * (name === 'taunt' ? ramp(this.emoteT, 0, 0.3) * (1 - ramp(this.emoteT, 2.4, 2.7)) : 0.85);
    mixInto(p, e, this.emoteW, still ? ALL : UPPER);
    this.events.emoteFx = { kind: name, t: this.emoteT };
  }

  private emotePose(p: Pose, name: CharacterEmote, t: number) {
    const keep = (ch: number[]) => ch.forEach((c) => (p[c] = this.pose[c]));
    reset(p);
    keep([CH.squash]);
    switch (name) {
      case 'wave': {
        const w = Math.sin(t * 11);
        p[CH.armROut] = 2.45 + w * 0.3;
        p[CH.armRElbow] = 0.35 + Math.sin(t * 11 + 1.2) * 0.25;
        p[CH.armRSwing] = 0.3;
        p[CH.armLOut] = 0.25;
        p[CH.armLSwing] = 0.05;
        p[CH.headRoll] = 0.14 + w * 0.03;
        p[CH.rootRoll] = -0.06;
        p[CH.spineRoll] = 0.05;
        p[CH.rootY] = Math.abs(Math.sin(t * 5.5)) * 0.03;
        break;
      }
      case 'dance': {
        const b = t * 2.3; // beats
        const ph = b * Math.PI;
        const s = Math.sin(ph);
        const side = smooth(Math.sin(b * Math.PI * 0.5) * 2 + 0.5);
        p[CH.rootX] = s * 0.07;
        p[CH.rootY] = Math.abs(s) * 0.08;
        p[CH.hipsRoll] = s * 0.22;
        p[CH.rootRoll] = -s * 0.08;
        p[CH.spineRoll] = -s * 0.1;
        p[CH.squash] = 1 + (Math.abs(s) - 0.5) * 0.08;
        // disco point: one arm up, the other down across, swapping every 2 beats
        p[CH.armLSwing] = lerp(0.35, 2.75, side);
        p[CH.armLOut] = lerp(-0.25, 0.55, side);
        p[CH.armLElbow] = lerp(0.5, 0.1, side);
        p[CH.armRSwing] = lerp(2.75, 0.35, side);
        p[CH.armROut] = lerp(0.55, -0.25, side);
        p[CH.armRElbow] = lerp(0.1, 0.5, side);
        p[CH.legLKnee] = 0.2 + Math.max(0, s) * 0.5;
        p[CH.legRKnee] = 0.2 + Math.max(0, -s) * 0.5;
        p[CH.legLOut] = 0.1 + Math.max(0, s) * 0.15;
        p[CH.legROut] = 0.1 + Math.max(0, -s) * 0.15;
        p[CH.headRoll] = s * 0.16;
        p[CH.headPitch] = -Math.abs(s) * 0.1;
        p[CH.rootYaw] = Math.sin(b * Math.PI * 0.25) * 0.3;
        break;
      }
      case 'laugh': {
        const fwd = ramp(t, 1.2, 1.45);
        const shake = Math.sin(t * 24);
        p[CH.spinePitch] = lerp(-0.3, 0.38, fwd);
        p[CH.headPitch] = lerp(-0.42, 0.25, fwd) + shake * 0.04;
        arms(p, lerp(0.65, 0.35, fwd), lerp(-0.05, 0.1, fwd), lerp(1.5, 0.6, fwd), 1.1);
        p[CH.armRSwing] += fwd * Math.max(0, Math.sin(t * 9)) * 0.5; // knee slap
        p[CH.rootY] = Math.abs(shake) * 0.035;
        p[CH.squash] = 1 + shake * 0.035;
        p[CH.headRoll] = Math.sin(t * 12) * 0.07;
        p[CH.legLKnee] = p[CH.legRKnee] = 0.15 + fwd * 0.25;
        break;
      }
      case 'cry': {
        const sob = Math.sin(t * 19);
        arms(p, 1.25, -0.1, 1.75, 1.3);
        p[CH.armLSwing] += Math.sin(t * 8) * 0.12;
        p[CH.armRSwing] += Math.sin(t * 8 + 1) * 0.12;
        p[CH.headPitch] = -0.28 + Math.sin(t * 2.5) * 0.05;
        p[CH.spineRoll] = sob * 0.04;
        p[CH.spinePitch] = -0.08;
        p[CH.rootY] = Math.max(0, sob) * 0.012;
        p[CH.legLOut] = p[CH.legROut] = -0.06;
        p[CH.legLKnee] = p[CH.legRKnee] = 0.18;
        p[CH.squash] = 0.97 + Math.max(0, sob) * 0.02;
        break;
      }
      case 'celebrate': {
        const crouch = ramp(t, 0, 0.35) * (1 - ramp(t, 0.42, 0.52));
        const jt = clamp((t - 0.48) / 0.7, 0, 1);
        const jump = jt > 0 && jt < 1 ? Math.sin(jt * Math.PI) : 0;
        const land = t > 1.18 ? 1 - ramp(t, 1.18, 1.5) : 0;
        p[CH.rootY] = jump * 0.55 - crouch * 0.1 - land * 0.07;
        p[CH.rootYaw] = smooth(jt) * Math.PI * 2;
        p[CH.squash] = 1 - crouch * 0.14 + jump * 0.1 - land * 0.12;
        p[CH.legLKnee] = p[CH.legRKnee] = crouch * 1.1 + jump * 0.9 + land * 0.6;
        p[CH.legLSwing] = p[CH.legRSwing] = crouch * 0.5 + jump * 0.5 + land * 0.3;
        const pump = t > 1.3 ? Math.sin((t - 1.3) * 13) : 0;
        arms(p, lerp(0.4, 2.75, ramp(t, 0.35, 0.55)) + pump * 0.22, lerp(0.3, 0.65, ramp(t, 0.35, 0.55)), 0.2 + Math.max(0, pump) * 0.5);
        p[CH.headPitch] = -0.25 * ramp(t, 0.4, 0.6);
        p[CH.spinePitch] = crouch * 0.3 - jump * 0.1;
        break;
      }
      case 'sad': {
        p[CH.spinePitch] = 0.42;
        p[CH.headPitch] = 0.48 + Math.sin(t * 1.4) * 0.04;
        p[CH.headRoll] = 0.12;
        arms(p, 0.1, 0.04, 0.05);
        p[CH.rootRoll] = Math.sin(t * 1.3) * 0.05;
        p[CH.squash] = 0.92;
        p[CH.legLSwing] = Math.max(0, Math.sin(t * 3.2)) * 0.25 * ramp(t, 1.0, 1.3);
        p[CH.legLKnee] = Math.max(0, Math.sin(t * 3.2)) * 0.2 * ramp(t, 1.0, 1.3);
        p[CH.hatScale] = 1;
        break;
      }
      case 'taunt': {
        const wig = Math.sin(t * 15);
        const on = ramp(t, 0.25, 0.45) * (1 - ramp(t, 2.3, 2.55));
        p[CH.spinePitch] = 0.6 * on;
        p[CH.rootPitch] = 0.15 * on;
        p[CH.hipsRoll] = wig * 0.3 * on;
        p[CH.rootRoll] = wig * 0.1 * on;
        p[CH.rootX] = wig * 0.035 * on;
        p[CH.headYaw] = 1.25 * on;
        p[CH.headPitch] = -0.55 * on;
        p[CH.headRoll] = 0.25 * on;
        p[CH.armRSwing] = lerp(0, -1.0 + Math.max(0, Math.sin(t * 7.5)) * 0.4, on);
        p[CH.armROut] = 0.3;
        p[CH.armRElbow] = 0.7 * on;
        p[CH.armLSwing] = 0.9 * on;
        p[CH.armLOut] = 0.15;
        p[CH.armLElbow] = 0.6 * on;
        p[CH.legLKnee] = p[CH.legRKnee] = 0.3 * on;
        p[CH.legLOut] = p[CH.legROut] = 0.12 * on;
        break;
      }
    }
  }
}

function wrapPI(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
