// Small helpers shared by the character modules: hashing, colour picks, springs.
import * as THREE from 'three';

/** FNV-1a 32-bit hash; deterministic per player id. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic pick in [0, n) for a player id + salt. */
export function pick(id: string, salt: string, n: number): number {
  return hash32(`${salt}:${id}`) % n;
}

/** Deterministic float in [0, 1). */
export function rand01(id: string, salt: string): number {
  return (hash32(`${salt}:${id}`) % 100000) / 100000;
}

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
/** 0 → 1 over [a, b], smoothstep. */
export const ramp = (t: number, a: number, b: number) => smooth((t - a) / (b - a));
/** Frame-rate independent exponential approach factor. */
export const approach = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
export const wrapAngle = (a: number) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};

/** Critically-tunable damped scalar spring (semi-implicit Euler, sub-stepped). */
export class Spring {
  x: number;
  v = 0;
  constructor(
    x0: number,
    public k: number,
    public zeta: number,
  ) {
    this.x = x0;
  }
  step(target: number, dt: number): number {
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    const c = 2 * this.zeta * Math.sqrt(this.k);
    for (let i = 0; i < n; i++) {
      this.v += (this.k * (target - this.x) - c * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
  reset(x: number) {
    this.x = x;
    this.v = 0;
  }
}

// ---------------------------------------------------------------------------
// Colour helpers (all inputs CSS hex / THREE colour representation)

const _hsl = { h: 0, s: 0, l: 0 };

export function luminance(c: THREE.Color): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; // linear
}

export interface OutfitColors {
  sweater: THREE.Color;
  accent1: THREE.Color; // motif colour 1 (usually cream)
  accent2: THREE.Color; // motif colour 2 (festive contrast)
  scarfA: THREE.Color;
  scarfB: THREE.Color;
  mitten: THREE.Color;
  hatA: THREE.Color; // beanie / earmuff band etc.
  hatB: THREE.Color;
}

const RED = '#d62839';
const GREEN = '#2b8a3e';
const CREAM = '#fbf3e4';
const GOLD = '#f2b632';
const NAVY = '#24345c';

/** Derive a festive outfit palette from the player's colour (+ a little per-id variety). */
export function outfitColors(playerColor: string, id: string): OutfitColors {
  const sweater = new THREE.Color(playerColor);
  sweater.getHSL(_hsl);
  const hue = _hsl.h * 360;
  const light = luminance(sweater) > 0.42;
  // festive contrast: warm sweaters get green, cool/green ones get red
  const warm = hue < 55 || hue >= 320;
  const contrast = warm ? GREEN : RED;
  const accent1 = new THREE.Color(light ? RED : CREAM);
  const accent2 = new THREE.Color(light ? GREEN : contrast);
  if (light && !warm) accent2.set(NAVY);
  const scarfStyles: [string, string][] = [
    [CREAM, contrast],
    [contrast, CREAM],
    [warm ? RED : GREEN, GOLD],
  ];
  const [sa, sb] = scarfStyles[pick(id, 'scarf', scarfStyles.length)];
  const mittens = [contrast, CREAM, RED, playerColor];
  const mitten = new THREE.Color(mittens[pick(id, 'mitten', mittens.length)]);
  // hats that use uniform colours (beanie, earmuffs): contrast + cream stripes
  const hatAOptions = [contrast, RED, '#3d6fd8', '#f07ac0', GOLD];
  let hatA = new THREE.Color(hatAOptions[pick(id, 'hatA', hatAOptions.length)]);
  if (Math.abs(hatA.getHSL(_hsl).h * 360 - hue) < 25) hatA = new THREE.Color(contrast);
  return {
    sweater,
    accent1,
    accent2,
    scarfA: new THREE.Color(sa),
    scarfB: new THREE.Color(sb),
    mitten,
    hatA,
    hatB: new THREE.Color(CREAM),
  };
}

export const SKIN_TONES = ['#f8d9c2', '#f1c3a1', '#e0a77f', '#c68a5f', '#9b6440', '#6e4428'];
export const HAIR_COLORS = ['#3a2419', '#6b4226', '#d8a645', '#b4532a', '#1d1b1f', '#a7a3a0', '#8a5a33'];
