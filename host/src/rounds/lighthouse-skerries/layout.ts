// Field layout + timing constants for Lighthouse Signal. Pure data (no scene), shared by the
// visuals, the cycle logic, the bots and the unit test.
//
// World: Y up, water surface at y = 0. The lighthouse stands on its own rock at the BACK (-Z),
// the camera looks at it from +Z, so players face the camera when they look at the signal.

export const WATER_Y = 0;
/** Skerry top (standing surface) when risen. */
export const TOP = 0.8;
/** Skerry top when fully sunk (well below the kill plane). */
export const SUNK = -3.4; // deep enough that the sea-mark pole and pennant vanish too
/** Feet below this = in the sea = out. Half a metre under the surface: fair, and quick. */
export const KILL_Y = -0.5;

export interface SkerryDef {
  x: number;
  z: number;
  /** Radius of the flat standing top (m). */
  r: number;
}

// Eight granite skerries in a trapezoid that matches the camera's perspective: 3 at the back,
// 3 in the middle, 2 in front. Neighbour gaps 1.0–1.8 m: an easy running jump, never a walk
// (pulled ~5% closer with slightly bigger tops on Dec 24 to make hopping easier; was 1.4–2.3 m).
export const SKERRIES: SkerryDef[] = [
  { x: -6.27, z: -6.27, r: 2.45 },
  { x: 0.19, z: -6.55, r: 2.6 },
  { x: 6.46, z: -6.17, r: 2.4 },
  { x: -6.65, z: -0.38, r: 2.45 },
  { x: 0.0, z: -0.28, r: 2.65 },
  { x: 6.65, z: -0.19, r: 2.5 },
  { x: -3.32, z: 5.13, r: 2.5 },
  { x: 3.42, z: 5.22, r: 2.45 },
];

/** Lighthouse rock: far enough back (>10 m of open water) that nobody can jump onto it. */
export const LIGHTHOUSE = { x: 0, z: -25, rockR: 7.5 };

// ---- cycle timing (seconds) -------------------------------------------------------------------
export const FIRST_SIGNAL = 1.2; // after start()
export const SWING = 0.7; // beam travel to the chosen skerry (the rock lights up at once)
export const FAKE_HOLD = 0.75; // a fake-out: the beam lingers on the wrong rock this long
export const WOBBLE = 0.75; // doomed skerries shudder before they go
export const SINK = 1.0;
export const HOLD = 1.6; // everybody crammed on the safe rock (swells hit here)
export const RISE = 1.4;
export const BREATHER = 0.5; // after the rise, before the next signal starts

export const TIME_LIMIT = 90;

/** Countdown after the signal settles, by cycle index: 6 s → 3 s (eased after the Dec 22 playtest;
 *  was 6 s → 2.5 s in steps of 0.58 s). */
export function countdownFor(cycle: number): number {
  return Math.max(3, 6 - 0.5 * cycle);
}

/** How many skerries rise for this cycle (all early, fewer later; each step one cycle later than
 *  before the Dec 22 playtest). */
export function upCountFor(cycle: number, total = SKERRIES.length): number {
  if (cycle < 4) return total;
  if (cycle < 6) return Math.min(total, 7);
  if (cycle < 8) return Math.min(total, 6);
  return Math.min(total, 5);
}

export function dist(a: { x: number; z: number }, b: { x: number; z: number }) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Edge-to-edge gap between two skerries. */
export function gap(a: SkerryDef, b: SkerryDef) {
  return dist(a, b) - a.r - b.r;
}

/** Spawn spots: players spread round-robin over the skerries, in small rings on each top. */
export function spawnSpots(count: number): { x: number; z: number }[] {
  const per = Math.ceil(count / SKERRIES.length);
  const out: { x: number; z: number }[] = [];
  // Fill the front/middle rocks first so the opening shot shows faces up close.
  const order = [4, 6, 7, 3, 5, 1, 0, 2];
  for (let i = 0; i < count; i++) {
    const s = SKERRIES[order[i % order.length]];
    const k = Math.floor(i / order.length);
    if (per <= 1) {
      out.push({ x: s.x, z: s.z + 0.3 });
    } else {
      const a = (k / per) * Math.PI * 2 + 0.6;
      out.push({ x: s.x + Math.cos(a) * 1.1, z: s.z + Math.sin(a) * 1.1 });
    }
  }
  return out;
}
