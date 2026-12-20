// Procedural chibi character geometry. Everything except the head (which has its own face
// shader) is merged into ONE skinned geometry with rigid / rubber-hose skin weights, so the
// whole body + outfit + hat renders in a single draw call. Geometries are shared between all
// characters with the same hat type + quality (ref-counted).
//
// Bind space: metres, origin at the feet, facing +Z, character's LEFT = +X.
import * as THREE from 'three';

export const HEAD_R = 0.3;
export const HEAD_CENTER_Y = 1.1;
export const NECK_Y = 0.8;

/** Bone indices (fixed layout for every hat type). */
export const B = {
  root: 0,
  hips: 1,
  spine: 2,
  chest: 3,
  head: 4,
  hat: 5,
  hatMid: 6,
  hatTip: 7,
  shoulderL: 8,
  elbowL: 9,
  handL: 10,
  shoulderR: 11,
  elbowR: 12,
  handR: 13,
  hipL: 14,
  kneeL: 15,
  footL: 16,
  hipR: 17,
  kneeR: 18,
  footR: 19,
  scarfA1: 20,
  scarfA2: 21,
  scarfB1: 22,
  scarfB2: 23,
} as const;
export const BONE_COUNT = 24;
const PARENT: number[] = [-1, 0, 1, 2, 3, 4, 5, 6, 3, 8, 9, 3, 11, 12, 1, 14, 15, 1, 17, 18, 3, 20, 3, 22];

/** Shading modes, read by the body shader (see materials.ts). */
export const MODE = {
  PLAIN: 0, // vertex colour, felt-ish
  SWEATER: 1, // knitted torso with motif design
  SLEEVE: 2,
  SCARF: 3,
  MITTEN: 4,
  FUR: 5, // fluffy white trim (× vertex colour)
  BEANIE: 6, // knitted hat in hatA/hatB
  GOLD: 7,
  TEAM: 8, // armband: team colour (or a sleeve stripe when no team)
  HAT_A: 9, // plain felt in uniform hatA colour
  FUR_A: 10, // fluffy, tinted hatA
  STRIPE: 11, // candy stripes: vertex colour / cream
  SATIN: 12, // vertex colour, smoother (top hat)
} as const;

export const HAT_TYPES = ['santa', 'elf', 'antlers', 'beanie', 'earmuffs', 'tophat'] as const;
export type HatType = (typeof HAT_TYPES)[number];

export const SHOULDER = new THREE.Vector3(0.205, 0.665, 0);
export const ARM_UPPER = 0.15;
export const ARM_LOWER = 0.14;
export const HIP = new THREE.Vector3(0.11, 0.3, 0);
export const LEG_UPPER = 0.125;
export const LEG_LOWER = 0.105;

type Skin = number[]; // [bone, weight, bone, weight, ...] (≤ 4 influences)
type SkinFn = (p: THREE.Vector3) => Skin;
type KnitFn = (local: THREE.Vector3, uv: THREE.Vector2, world: THREE.Vector3) => [number, number];

interface PartOpts {
  matrix?: THREE.Matrix4;
  color?: THREE.ColorRepresentation;
  mode: number;
  skin: SkinFn;
  knit?: KnitFn;
  /** Mutate local positions before transforming (e.g. flatten a sole). */
  shape?: (p: THREE.Vector3, n: THREE.Vector3) => void;
  /** Per-vertex colour override (world/bind position). */
  colorAt?: (p: THREE.Vector3, base: THREE.Color) => THREE.Color;
}

class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  knit: number[] = [];
  mode: number[] = [];
  si: number[] = [];
  sw: number[] = [];
  idx: number[] = [];

  add(g: THREE.BufferGeometry, o: PartOpts) {
    const base = this.pos.length / 3;
    const P = g.getAttribute('position') as THREE.BufferAttribute;
    const N = g.getAttribute('normal') as THREE.BufferAttribute;
    const U = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const m = o.matrix ?? new THREE.Matrix4();
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const color = new THREE.Color(o.color ?? '#ffffff');
    const lp = new THREE.Vector3();
    const wp = new THREE.Vector3();
    const n = new THREE.Vector3();
    const uv = new THREE.Vector2();
    for (let i = 0; i < P.count; i++) {
      lp.fromBufferAttribute(P, i);
      n.fromBufferAttribute(N, i);
      if (o.shape) o.shape(lp, n);
      if (U) uv.fromBufferAttribute(U, i);
      else uv.set(0, 0);
      wp.copy(lp).applyMatrix4(m);
      n.applyMatrix3(nm).normalize();
      this.pos.push(wp.x, wp.y, wp.z);
      this.nrm.push(n.x, n.y, n.z);
      const c = o.colorAt ? o.colorAt(wp, color) : color;
      this.col.push(c.r, c.g, c.b);
      const k = o.knit ? o.knit(lp, uv, wp) : [0, 0];
      this.knit.push(k[0], k[1]);
      this.mode.push(o.mode);
      const s = o.skin(wp);
      let tot = 0;
      for (let j = 1; j < s.length; j += 2) tot += s[j];
      for (let j = 0; j < 4; j++) {
        this.si.push(j * 2 < s.length ? s[j * 2] : 0);
        this.sw.push(j * 2 < s.length ? s[j * 2 + 1] / tot : 0);
      }
    }
    if (g.index) {
      const I = g.index;
      for (let i = 0; i < I.count; i++) this.idx.push(base + I.getX(i));
    } else {
      for (let i = 0; i < P.count; i++) this.idx.push(base + i);
    }
    g.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aKnit', new THREE.Float32BufferAttribute(this.knit, 2));
    g.setAttribute('aMode', new THREE.Float32BufferAttribute(this.mode, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    const vcount = this.pos.length / 3;
    g.setIndex(vcount > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// ---------------------------------------------------------------------------
// Shape helpers

const V2 = (x: number, y: number) => new THREE.Vector2(x, y);

/** Smooth a coarse (r, y) profile with a Catmull-Rom spline. */
function spline(pts: [number, number][], n: number): THREE.Vector2[] {
  const curve = new THREE.SplineCurve(pts.map(([r, y]) => V2(r, y)));
  return curve.getSpacedPoints(n).map((p) => V2(Math.max(0, p.x), p.y));
}

/** Capsule-ish profile along +Y from 0..len with bottom radius r0 and top radius r1. */
function capsuleProfile(r0: number, r1: number, len: number, capSegs: number, midSegs = 4): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i <= capSegs; i++) {
    const a = -Math.PI / 2 + (i / capSegs) * (Math.PI / 2);
    out.push(V2(r0 * Math.cos(a), r0 + r0 * Math.sin(a)));
  }
  for (let i = 1; i < midSegs; i++) {
    const t = i / midSegs;
    out.push(V2(THREE.MathUtils.lerp(r0, r1, t), THREE.MathUtils.lerp(r0, len - r1, t)));
  }
  for (let i = 0; i <= capSegs; i++) {
    const a = (i / capSegs) * (Math.PI / 2);
    out.push(V2(r1 * Math.cos(a), len - r1 + r1 * Math.sin(a)));
  }
  out[0].x = 0;
  out[out.length - 1].x = 0;
  return out;
}

function lathe(profile: THREE.Vector2[], segs: number) {
  // phiStart = PI puts u = 0.5 at +Z (front) and the seam at the back.
  return new THREE.LatheGeometry(profile, segs, Math.PI, Math.PI * 2);
}

/** Matrix that maps +Y onto `dir` and translates to `at`. */
function alongDir(at: THREE.Vector3, dir: THREE.Vector3, scale?: THREE.Vector3) {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return new THREE.Matrix4().compose(at, q, scale ?? new THREE.Vector3(1, 1, 1));
}

function trs(at: THREE.Vector3, euler?: THREE.Euler, scale?: THREE.Vector3) {
  return new THREE.Matrix4().compose(
    at,
    new THREE.Quaternion().setFromEuler(euler ?? new THREE.Euler()),
    scale ?? new THREE.Vector3(1, 1, 1),
  );
}

const rigid =
  (b: number): SkinFn =>
  () => [b, 1];

/** Linear blend between bones along a parameter t (0 → a, 1 → b). */
const blend2 = (a: number, b: number, t: number): Skin => {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x <= 0.001 ? [a, 1] : x >= 0.999 ? [b, 1] : [a, 1 - x, b, x];
};

/** Projected distance of p along the segment from→to, normalised to 0..1. */
function along(p: THREE.Vector3, from: THREE.Vector3, to: THREE.Vector3) {
  const d = _t1.subVectors(to, from);
  return _t2.subVectors(p, from).dot(d) / d.lengthSq();
}
const _t1 = new THREE.Vector3();
const _t2 = new THREE.Vector3();

// ---------------------------------------------------------------------------

export interface CharacterGeometry {
  body: THREE.BufferGeometry;
  /** Bind-space (world at bind) position of every bone. */
  bonePos: THREE.Vector3[];
  parent: number[];
  hat: HatType;
  /** Rest rotations (Euler XYZ) for hat-chain bones (droop / curl), indexed by bone. */
  hatRest: { mid: THREE.Euler; tip: THREE.Euler; spring: number };
}

export function buildCharacterGeometry(hat: HatType, quality: 'low' | 'high'): CharacterGeometry {
  const hi = quality === 'high';
  const S = hi ? 32 : 18; // radial segments for big parts
  const s = hi ? 14 : 9; // radial segments for limbs
  const b = new Builder();
  const bonePos: THREE.Vector3[] = new Array(BONE_COUNT).fill(null).map(() => new THREE.Vector3());
  const C = new THREE.Vector3(0, HEAD_CENTER_Y, 0);

  bonePos[B.root].set(0, 0, 0);
  bonePos[B.hips].set(0, 0.3, 0);
  bonePos[B.spine].set(0, 0.44, 0);
  bonePos[B.chest].set(0, 0.6, 0);
  bonePos[B.head].set(0, NECK_Y, 0);
  bonePos[B.hat].copy(C);

  // ---------------- torso (knitted sweater)
  const torsoProfile = spline(
    [
      [0, 0.25],
      [0.13, 0.254],
      [0.205, 0.264],
      [0.244, 0.285],
      [0.254, 0.31],
      [0.251, 0.335],
      [0.258, 0.37],
      [0.263, 0.42],
      [0.26, 0.475],
      [0.25, 0.53],
      [0.234, 0.59],
      [0.21, 0.645],
      [0.178, 0.695],
      [0.142, 0.745],
      [0.1, 0.788],
      [0.05, 0.815],
      [0, 0.823],
    ],
    hi ? 24 : 14,
  );
  b.add(lathe(torsoProfile, S), {
    matrix: trs(new THREE.Vector3(), undefined, new THREE.Vector3(1, 1, 0.94)),
    mode: MODE.SWEATER,
    skin: (p) => {
      if (p.y < 0.36) return [B.hips, 1];
      if (p.y < 0.5) return blend2(B.hips, B.spine, (p.y - 0.36) / 0.14);
      if (p.y < 0.64) return blend2(B.spine, B.chest, (p.y - 0.5) / 0.14);
      return [B.chest, 1];
    },
    knit: (lp, uv) => [uv.x * 64, (lp.y - 0.25) / 0.0205],
  });

  // ---------------- legs + boots
  for (const side of [1, -1]) {
    const hip = side > 0 ? B.hipL : B.hipR;
    const knee = side > 0 ? B.kneeL : B.kneeR;
    const foot = side > 0 ? B.footL : B.footR;
    const x = HIP.x * side;
    bonePos[hip].set(x, HIP.y, 0);
    bonePos[knee].set(x, HIP.y - LEG_UPPER, 0);
    bonePos[foot].set(x, HIP.y - LEG_UPPER - LEG_LOWER, 0);
    // leg tube
    b.add(lathe(capsuleProfile(0.07, 0.078, 0.3, 3, 5), s), {
      matrix: trs(new THREE.Vector3(x, 0.06, 0)),
      color: '#2c3446',
      mode: MODE.PLAIN,
      skin: (p) => {
        if (p.y > HIP.y - 0.02) return [hip, 1];
        if (p.y > HIP.y - LEG_UPPER) return blend2(knee, hip, (p.y - (HIP.y - LEG_UPPER)) / (LEG_UPPER - 0.02));
        return blend2(foot, knee, (p.y - 0.1) / (HIP.y - LEG_UPPER - 0.1));
      },
    });
    // boot foot (flattened sole)
    b.add(new THREE.SphereGeometry(1, s + 2, hi ? 10 : 7), {
      matrix: trs(new THREE.Vector3(x + side * 0.004, 0.058, 0.035), undefined, new THREE.Vector3(0.09, 0.066, 0.128)),
      color: '#7b4a2c',
      mode: MODE.PLAIN,
      skin: rigid(foot),
      shape: (p, n) => {
        if (p.y < -0.82) {
          p.y = -0.82;
          n.set(0, -1, 0);
        }
      },
      colorAt: (p, c) => (p.y < 0.012 ? _sole : c),
    });
    // boot shaft
    b.add(lathe(capsuleProfile(0.08, 0.077, 0.12, 3, 2), s), {
      matrix: trs(new THREE.Vector3(x, 0.03, 0)),
      color: '#7b4a2c',
      mode: MODE.PLAIN,
      skin: rigid(foot),
    });
    // fluffy cuff
    b.add(new THREE.TorusGeometry(0.081, 0.031, hi ? 8 : 5, s + 2), {
      matrix: trs(new THREE.Vector3(x, 0.14, 0), new THREE.Euler(Math.PI / 2, 0, 0)),
      color: '#fbf6ee',
      mode: MODE.FUR,
      skin: rigid(foot),
      knit: (_lp, uv) => [uv.x * 24, uv.y * 6],
    });
  }

  // ---------------- arms: knitted sleeves (rubber-hose weights) + mittens
  for (const side of [1, -1]) {
    const sh = side > 0 ? B.shoulderL : B.shoulderR;
    const el = side > 0 ? B.elbowL : B.elbowR;
    const ha = side > 0 ? B.handL : B.handR;
    const x = SHOULDER.x * side;
    const top = SHOULDER.y + 0.04;
    const wrist = SHOULDER.y - ARM_UPPER - ARM_LOWER;
    bonePos[sh].set(x, SHOULDER.y, 0);
    bonePos[el].set(x, SHOULDER.y - ARM_UPPER, 0);
    bonePos[ha].set(x, wrist, 0);
    const armSkin: SkinFn = (p) => {
      if (p.y >= SHOULDER.y) return [sh, 1];
      if (p.y >= SHOULDER.y - ARM_UPPER) return blend2(sh, el, (SHOULDER.y - p.y) / ARM_UPPER);
      return blend2(el, ha, (SHOULDER.y - ARM_UPPER - p.y) / ARM_LOWER);
    };
    const len = top - (wrist - 0.012);
    b.add(
      lathe(
        spline(
          [
            [0, 0],
            [0.05, 0.003],
            [0.064, 0.02],
            [0.062, 0.045],
            [0.06, 0.07],
            [0.061, 0.15],
            [0.066, 0.24],
            [0.069, 0.29],
            [0.06, len - 0.01],
            [0, len],
          ],
          hi ? 16 : 10,
        ),
        s,
      ),
      {
        matrix: trs(new THREE.Vector3(x, wrist - 0.012, 0)),
        mode: MODE.SLEEVE,
        skin: armSkin,
        knit: (lp, uv) => [uv.x * 20, lp.y / 0.021],
      },
    );
    // team armband (left arm only)
    if (side > 0) {
      b.add(new THREE.TorusGeometry(0.068, 0.017, hi ? 6 : 4, s), {
        matrix: trs(new THREE.Vector3(x, SHOULDER.y - 0.115, 0), new THREE.Euler(Math.PI / 2, 0, 0)),
        mode: MODE.TEAM,
        skin: armSkin,
        knit: (_lp, uv) => [uv.x * 20, uv.y * 3],
      });
    }
    // mitten
    const mc = new THREE.Vector3(x, wrist - 0.06, 0.006);
    b.add(new THREE.SphereGeometry(1, s, hi ? 10 : 7), {
      matrix: trs(mc, new THREE.Euler(0.05, 0, side * 0.08), new THREE.Vector3(0.066, 0.078, 0.058)),
      mode: MODE.MITTEN,
      skin: rigid(ha),
      knit: (lp, uv) => [uv.x * 18, (lp.y + 1) * 3.2],
    });
    b.add(new THREE.SphereGeometry(1, hi ? 8 : 6, hi ? 6 : 4), {
      matrix: trs(
        new THREE.Vector3(x - side * 0.03, wrist - 0.03, 0.045),
        new THREE.Euler(-0.6, 0, side * 0.5),
        new THREE.Vector3(0.025, 0.04, 0.025),
      ),
      mode: MODE.MITTEN,
      skin: rigid(ha),
      knit: (lp, uv) => [uv.x * 6, (lp.y + 1) * 1.5],
    });
    b.add(new THREE.TorusGeometry(0.058, 0.02, hi ? 6 : 4, s), {
      matrix: trs(new THREE.Vector3(x, wrist - 0.006, 0), new THREE.Euler(Math.PI / 2, 0, 0)),
      mode: MODE.MITTEN,
      skin: rigid(ha),
      knit: (_lp, uv) => [uv.x * 18, -2 + uv.y * 0.01],
    });
  }

  // ---------------- scarf: ring + knot + two tails with wobble bones
  b.add(new THREE.TorusGeometry(0.152, 0.068, hi ? 10 : 7, hi ? 28 : 18), {
    matrix: trs(new THREE.Vector3(0, 0.79, 0.01), new THREE.Euler(Math.PI / 2 + 0.16, 0, 0), new THREE.Vector3(1, 1, 0.95)),
    mode: MODE.SCARF,
    skin: rigid(B.chest),
    knit: (_lp, uv) => [uv.y * 12, uv.x * 44],
  });
  b.add(new THREE.SphereGeometry(1, hi ? 12 : 8, hi ? 8 : 6), {
    matrix: trs(new THREE.Vector3(0.105, 0.75, 0.155), new THREE.Euler(0, 0.5, 0.4), new THREE.Vector3(0.058, 0.05, 0.045)),
    mode: MODE.SCARF,
    skin: rigid(B.chest),
    knit: (_lp, uv) => [uv.x * 10, uv.y * 6],
  });
  const tail = (top: THREE.Vector3, bottom: THREE.Vector3, b1: number, b2: number, width: number) => {
    const dir = bottom.clone().sub(top);
    const len = dir.length();
    bonePos[b1].copy(top);
    bonePos[b2].copy(top).addScaledVector(dir, 0.5);
    const profile = capsuleProfile(0.04, 0.04, len + 0.04, 2, 5);
    // lathe along +Y → flatten → hang along -Y → turn flat side outward → tilt onto `dir`
    const dn = dir.clone().normalize();
    const m = new THREE.Matrix4().compose(
      top.clone().addScaledVector(dn, -0.02),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dn),
      new THREE.Vector3(1, 1, 1),
    );
    const flat = new THREE.Matrix4().makeScale(width / 0.08, 1, 0.38);
    const hang = new THREE.Matrix4().makeRotationX(Math.PI);
    const yaw = new THREE.Matrix4().makeRotationY(Math.atan2(top.x, top.z));
    const full = m.clone().multiply(yaw).multiply(hang).multiply(flat);
    b.add(lathe(profile, hi ? 10 : 7), {
      matrix: full,
      mode: MODE.SCARF,
      skin: (p) => {
        const t = along(p, top, bottom);
        return t < 0.5 ? blend2(B.chest, b1, t / 0.5) : blend2(b1, b2, (t - 0.5) / 0.5);
      },
      knit: (lp, uv) => [uv.x * 12, 2 + lp.y * 40],
    });
  };
  tail(new THREE.Vector3(-0.07, 0.77, -0.15), new THREE.Vector3(-0.1, 0.5, -0.27), B.scarfA1, B.scarfA2, 0.105);
  tail(new THREE.Vector3(0.125, 0.735, 0.165), new THREE.Vector3(0.175, 0.565, 0.245), B.scarfB1, B.scarfB2, 0.085);

  // ---------------- headwear
  const hatRest = buildHat(b, hat, C, bonePos, hi);

  const body = b.build();
  return { body, bonePos, parent: PARENT, hat, hatRest };
}

const _sole = new THREE.Color('#3b2418');

function tiltAxis(back: number, side = 0) {
  return new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(-back, 0, -side, 'XYZ')).normalize();
}

function buildHat(
  b: Builder,
  hat: HatType,
  C: THREE.Vector3,
  bonePos: THREE.Vector3[],
  hi: boolean,
): CharacterGeometry['hatRest'] {
  const S = hi ? 28 : 16;
  const R = HEAD_R;
  const rest = { mid: new THREE.Euler(), tip: new THREE.Euler(), spring: 1 };
  const chain = (base: THREE.Vector3, a: THREE.Vector3, h0: number, h1: number, h2: number): SkinFn => {
    return (p) => {
      const h = _t1.subVectors(p, base).dot(a);
      if (h < h0) return [B.hat, 1];
      if (h < h1) return blend2(B.hat, B.hatMid, (h - h0) / (h1 - h0));
      if (h < h2) return blend2(B.hatMid, B.hatTip, (h - h1) / (h2 - h1));
      return [B.hatTip, 1];
    };
  };

  if (hat === 'santa' || hat === 'elf') {
    const santa = hat === 'santa';
    const a = tiltAxis(santa ? 0.42 : 0.3, santa ? 0.0 : 0.05);
    const brimH = santa ? 0.19 : 0.2;
    const B0 = C.clone().addScaledVector(a, brimH);
    const brimR = Math.sqrt(R * R - brimH * brimH) + 0.018;
    const L = santa ? 0.44 : 0.56;
    const rb = santa ? 0.24 : 0.225;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), a);
    const m = new THREE.Matrix4().compose(B0, q, new THREE.Vector3(1, 1, 1));
    const profile = santa
      ? spline(
          [
            [0, -0.02],
            [rb, -0.02],
            [rb * 0.93, 0.08],
            [rb * 0.7, 0.18],
            [rb * 0.42, 0.29],
            [rb * 0.18, 0.38],
            [0.03, L],
            [0, L + 0.02],
          ],
          hi ? 16 : 10,
        )
      : spline(
          [
            [0, -0.02],
            [rb, -0.02],
            [rb * 0.86, 0.08],
            [rb * 0.55, 0.2],
            [rb * 0.3, 0.33],
            [rb * 0.13, 0.45],
            [0.02, L],
            [0, L + 0.015],
          ],
          hi ? 18 : 10,
        );
    bonePos[B.hatMid].copy(B0).addScaledVector(a, L * 0.36);
    bonePos[B.hatTip].copy(B0).addScaledVector(a, L * 0.7);
    b.add(lathe(profile, S), {
      matrix: m,
      color: santa ? '#d0202e' : '#2f9e44',
      mode: MODE.PLAIN,
      skin: chain(B0, a, 0.05, L * 0.36, L * 0.7),
    });
    // brim
    b.add(new THREE.TorusGeometry(brimR, santa ? 0.058 : 0.045, hi ? 9 : 6, S), {
      matrix: m.clone().multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)),
      color: santa ? '#ffffff' : '#d62839',
      mode: santa ? MODE.FUR : MODE.STRIPE,
      skin: rigid(B.hat),
      knit: (_lp, uv) => [uv.x * 40, uv.y * 8],
    });
    // pompom / bell at the tip
    const tip = B0.clone().addScaledVector(a, L + 0.01);
    if (santa) {
      b.add(new THREE.SphereGeometry(0.072, hi ? 12 : 8, hi ? 8 : 6), {
        matrix: trs(tip),
        color: '#ffffff',
        mode: MODE.FUR,
        skin: rigid(B.hatTip),
        knit: (_lp, uv) => [uv.x * 20, uv.y * 10],
      });
      rest.mid.set(-0.25, 0, 0.42);
      rest.tip.set(-0.2, 0, 0.85);
    } else {
      b.add(new THREE.SphereGeometry(0.048, hi ? 14 : 8, hi ? 10 : 6), {
        matrix: trs(tip),
        color: '#f2c14e',
        mode: MODE.GOLD,
        skin: rigid(B.hatTip),
      });
      b.add(new THREE.TorusGeometry(0.022, 0.008, 6, 10), {
        matrix: trs(tip.clone().addScaledVector(a, -0.045)),
        color: '#f2c14e',
        mode: MODE.GOLD,
        skin: rigid(B.hatTip),
      });
      rest.mid.set(-0.45, 0, -0.12);
      rest.tip.set(-0.85, 0, -0.1);
    }
    rest.spring = santa ? 1 : 1.2;
  } else if (hat === 'antlers') {
    const back = 0.28;
    const band = new THREE.Matrix4().compose(
      C,
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-back, 0, 0)),
      new THREE.Vector3(1, 1, 1),
    );
    b.add(new THREE.TorusGeometry(R + 0.012, 0.024, hi ? 8 : 5, S, Math.PI), {
      matrix: band,
      color: '#c8202e',
      mode: MODE.PLAIN,
      skin: rigid(B.hat),
    });
    bonePos[B.hatMid].copy(C).add(new THREE.Vector3(0, R, 0).applyEuler(new THREE.Euler(-back, 0, 0)));
    bonePos[B.hatTip].copy(bonePos[B.hatMid]).add(new THREE.Vector3(0, 0.2, 0));
    for (const side of [1, -1]) {
      const ang = 0.62;
      const p0 = new THREE.Vector3(side * (R + 0.01) * Math.sin(ang), (R + 0.01) * Math.cos(ang), 0)
        .applyEuler(new THREE.Euler(-back, 0, 0))
        .add(C);
      const d0 = new THREE.Vector3(side * 0.62, 1, -0.12).normalize();
      const color = '#a06a3c';
      const beam = (from: THREE.Vector3, d: THREE.Vector3, len: number, r0: number, r1: number) =>
        b.add(lathe(capsuleProfile(r0, r1, len, 3, 4), hi ? 12 : 7), {
          matrix: alongDir(from, d),
          color,
          mode: MODE.PLAIN,
          skin: rigid(B.hatMid),
        });
      beam(p0.clone().addScaledVector(d0, -0.03), d0, 0.27, 0.034, 0.024);
      const p1 = p0.clone().addScaledVector(d0, 0.09);
      beam(p1, new THREE.Vector3(side * 0.05, 0.75, 0.66).normalize(), 0.12, 0.024, 0.02);
      const p2 = p0.clone().addScaledVector(d0, 0.17);
      beam(p2, new THREE.Vector3(side * 0.95, 0.55, -0.1).normalize(), 0.1, 0.022, 0.018);
      const p3 = p0.clone().addScaledVector(d0, 0.2);
      beam(p3, new THREE.Vector3(side * 0.1, 0.8, 0.5).normalize(), 0.08, 0.02, 0.016);
    }
    rest.spring = 0.6;
  } else if (hat === 'beanie') {
    const a = tiltAxis(0.32);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), a);
    const m = new THREE.Matrix4().compose(C, q, new THREE.Vector3(1, 1, 1));
    const dome = 0.322;
    b.add(new THREE.SphereGeometry(dome, S, hi ? 10 : 7, 0, Math.PI * 2, 0, 1.02), {
      matrix: m,
      mode: MODE.BEANIE,
      skin: rigid(B.hat),
      knit: (lp, uv) => [uv.x * 48, (1.02 - Math.acos(THREE.MathUtils.clamp(lp.y / dome, -1, 1))) * dome / 0.02 + 4],
    });
    // folded cuff
    const cuffProfile = spline(
      [
        [0.262, 0.112],
        [0.284, 0.118],
        [0.296, 0.14],
        [0.296, 0.17],
        [0.287, 0.198],
        [0.262, 0.208],
      ],
      hi ? 14 : 8,
    );
    b.add(lathe(cuffProfile, S), {
      matrix: m,
      mode: MODE.BEANIE,
      skin: rigid(B.hat),
      knit: (_lp, uv) => [uv.x * 48, -3 + uv.y * 0.01],
    });
    bonePos[B.hatMid].copy(C).addScaledVector(a, dome - 0.01);
    bonePos[B.hatTip].copy(C).addScaledVector(a, dome + 0.08);
    b.add(new THREE.SphereGeometry(0.092, hi ? 12 : 8, hi ? 9 : 6), {
      matrix: trs(C.clone().addScaledVector(a, dome + 0.07)),
      color: '#fbf6ee',
      mode: MODE.FUR,
      skin: rigid(B.hatMid),
      knit: (_lp, uv) => [uv.x * 22, uv.y * 11],
    });
    rest.spring = 1.4;
  } else if (hat === 'earmuffs') {
    const back = 0.12;
    b.add(new THREE.TorusGeometry(R + 0.018, 0.024, hi ? 8 : 5, S, Math.PI), {
      matrix: new THREE.Matrix4().compose(
        C.clone().add(new THREE.Vector3(0, -0.01, 0)),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(-back, 0, 0)),
        new THREE.Vector3(1.02, 1, 1),
      ),
      mode: MODE.HAT_A,
      skin: rigid(B.hat),
    });
    for (const side of [1, -1]) {
      b.add(new THREE.SphereGeometry(1, hi ? 14 : 9, hi ? 10 : 7), {
        matrix: trs(
          C.clone().add(new THREE.Vector3(side * (R + 0.02), -0.035, -0.035)),
          new THREE.Euler(0, 0, 0),
          new THREE.Vector3(0.065, 0.108, 0.108),
        ),
        mode: MODE.FUR_A,
        skin: rigid(B.hat),
        knit: (_lp, uv) => [uv.x * 20, uv.y * 12],
      });
    }
    bonePos[B.hatMid].copy(C).add(new THREE.Vector3(0, R + 0.02, 0));
    bonePos[B.hatTip].copy(C).add(new THREE.Vector3(0, R + 0.2, 0));
    rest.spring = 0;
  } else {
    // tiny top hat with holly, jauntily tilted
    const a = tiltAxis(0.16, 0.3);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), a);
    const P = C.clone().addScaledVector(a, R - 0.012);
    const m = new THREE.Matrix4().compose(P, q, new THREE.Vector3(1, 1, 1));
    bonePos[B.hatMid].copy(P);
    bonePos[B.hatTip].copy(P).addScaledVector(a, 0.2);
    const black = '#25222e';
    b.add(
      lathe(
        [V2(0, 0.0), V2(0.16, 0.0), V2(0.178, 0.008), V2(0.18, 0.016), V2(0.168, 0.02), V2(0.0, 0.018)].map((v) => v),
        S,
      ),
      { matrix: m, color: black, mode: MODE.SATIN, skin: rigid(B.hatMid) },
    );
    b.add(
      lathe(
        spline(
          [
            [0, 0.2],
            [0.1, 0.2],
            [0.118, 0.193],
            [0.12, 0.18],
            [0.112, 0.1],
            [0.104, 0.03],
            [0.103, 0.0],
          ],
          hi ? 14 : 8,
        ).reverse(),
        S,
      ),
      { matrix: m, color: black, mode: MODE.SATIN, skin: rigid(B.hatMid) },
    );
    b.add(lathe([V2(0.109, 0.018), V2(0.111, 0.022), V2(0.112, 0.055), V2(0.108, 0.06)], S), {
      matrix: m,
      color: '#c8202e',
      mode: MODE.PLAIN,
      skin: rigid(B.hatMid),
    });
    const leaf = (ang: number, tilt: number) =>
      b.add(new THREE.SphereGeometry(1, 10, 6), {
        matrix: m
          .clone()
          .multiply(
            trs(
              new THREE.Vector3(Math.sin(0.55) * 0.118, 0.045, Math.cos(0.55) * 0.118),
              new THREE.Euler(0, 0.55, ang, 'YXZ'),
              new THREE.Vector3(0.05, 0.022, 0.01),
            ),
          )
          .multiply(new THREE.Matrix4().makeTranslation(0.8 * Math.sign(tilt), 0, 0)),
        color: '#2f8f3a',
        mode: MODE.SATIN,
        skin: rigid(B.hatMid),
      });
    leaf(0.5, 1);
    leaf(-0.5, -1);
    for (const [dx, dy] of [
      [0, 0.06],
      [0.022, 0.048],
      [-0.02, 0.046],
    ]) {
      const ang = 0.55 + dx * 3;
      b.add(new THREE.SphereGeometry(0.018, 8, 6), {
        matrix: m.clone().multiply(trs(new THREE.Vector3(Math.sin(ang) * 0.128, dy, Math.cos(ang) * 0.128))),
        color: '#e3132b',
        mode: MODE.SATIN,
        skin: rigid(B.hatMid),
      });
    }
    rest.spring = 0.5;
  }
  return rest;
}

// ---------------------------------------------------------------------------
// Head + crown geometry (separate meshes)

export function buildHeadGeometry(quality: 'low' | 'high') {
  const hi = quality === 'high';
  return new THREE.SphereGeometry(HEAD_R, hi ? 44 : 28, hi ? 30 : 18);
}

export function buildCrownGeometry() {
  const b = new Builder();
  const points = 5;
  const segs = points * 8;
  const r = 0.13;
  // band with pointed top edge
  const pos: number[] = [];
  const idx: number[] = [];
  const rows = 6;
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const ang = u * Math.PI * 2;
      const tri = Math.abs(((u * points) % 1) - 0.5) * 2; // 1 at valleys, 0 at points
      const top = 0.06 + (1 - tri) * 0.075;
      const y = (j / rows) * top;
      const rr = r + (j / rows) * 0.025;
      pos.push(Math.sin(ang) * rr, y, Math.cos(ang) * rr);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * (segs + 1) + i;
      const c = a + segs + 1;
      idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  const band = new THREE.BufferGeometry();
  band.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  band.setIndex(idx);
  band.computeVertexNormals();
  // make it double sided by adding a reversed copy (inner face)
  const inner = band.clone();
  const ii = inner.index!.array as Uint16Array | Uint32Array;
  for (let i = 0; i < ii.length; i += 3) [ii[i + 1], ii[i + 2]] = [ii[i + 2], ii[i + 1]];
  const n = inner.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  const gold = '#f5c242';
  b.add(band, { color: gold, mode: MODE.GOLD, skin: rigid(0) });
  b.add(inner, { matrix: new THREE.Matrix4().makeScale(0.985, 1, 0.985), color: '#c98f1c', mode: MODE.GOLD, skin: rigid(0) });
  b.add(new THREE.TorusGeometry(r + 0.004, 0.012, 6, 40), {
    matrix: trs(new THREE.Vector3(0, 0.006, 0), new THREE.Euler(Math.PI / 2, 0, 0)),
    color: gold,
    mode: MODE.GOLD,
    skin: rigid(0),
  });
  for (let i = 0; i < points; i++) {
    const ang = ((i + 0.5) / points) * Math.PI * 2;
    const rr = r + 0.025;
    b.add(new THREE.SphereGeometry(0.017, 10, 8), {
      matrix: trs(new THREE.Vector3(Math.sin(ang) * rr, 0.138, Math.cos(ang) * rr)),
      color: '#fff4c4',
      mode: MODE.GOLD,
      skin: rigid(0),
    });
    const gang = (i / points) * Math.PI * 2;
    b.add(new THREE.SphereGeometry(0.02, 10, 8), {
      matrix: trs(new THREE.Vector3(Math.sin(gang) * (r + 0.012), 0.04, Math.cos(gang) * (r + 0.012)), undefined, new THREE.Vector3(1, 1, 0.6)),
      color: i % 2 ? '#1f9e5a' : '#e0203a',
      mode: MODE.SATIN,
      skin: rigid(0),
    });
  }
  return b.build();
}

// ---------------------------------------------------------------------------
// Shared, ref-counted cache

const cache = new Map<string, { value: CharacterGeometry; refs: number }>();

export function acquireCharacterGeometry(hat: HatType, quality: 'low' | 'high'): CharacterGeometry {
  const key = `${hat}|${quality}`;
  let e = cache.get(key);
  if (!e) {
    e = { value: buildCharacterGeometry(hat, quality), refs: 0 };
    cache.set(key, e);
  }
  e.refs++;
  return e.value;
}

export function releaseCharacterGeometry(g: CharacterGeometry, quality: 'low' | 'high') {
  const key = `${g.hat}|${quality}`;
  const e = cache.get(key);
  if (!e) return;
  if (--e.refs <= 0) {
    e.value.body.dispose();
    cache.delete(key);
  }
}

/** Generic ref-counted shared resource helper. */
export function shared<T extends { dispose(): void }>(make: () => T) {
  let value: T | null = null;
  let refs = 0;
  return {
    acquire(): T {
      if (!value) value = make();
      refs++;
      return value;
    },
    release() {
      if (--refs <= 0 && value) {
        value.dispose();
        value = null;
        refs = 0;
      }
    },
  };
}
