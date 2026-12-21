// Procedural smooth Sørlandet granite ("svaberg"): a flat-topped whaleback with a rounded
// shoulder, pink-grey granite with darker wet rock at the waterline and snow in the hollows.
import * as THREE from 'three';

export interface RockOptions {
  /** Radius of the flat top. */
  r: number;
  /** Local Y of the flat top. */
  top: number;
  /** Local Y of the bottom ring (well under water). */
  bottom: number;
  seed: number;
  /** 0..1 how much snow (default 0.5). */
  snow?: number;
  segments?: number;
}

/** Hash-based value noise, cheap and deterministic. */
function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function rockProfile(r: number, top: number, bottom: number): [number, number][] {
  // [radius, y] from the centre of the top outward and down.
  return [
    [0, top + 0.05],
    [r * 0.35, top + 0.045],
    [r * 0.7, top + 0.03],
    [r * 0.93, top],
    [r + 0.14, top - 0.2],
    [r + 0.36, top - 0.55],
    [r + 0.6, top - 1.1],
    [r + 1.0, bottom],
  ];
}

/** Smooth 2D field (sum of sines) for snow drifts and lichen. */
function field(x: number, z: number, seed: number) {
  return (
    Math.sin(x * 1.3 + seed) * Math.cos(z * 1.1 - seed * 0.7) * 0.5 +
    Math.sin(x * 0.55 - z * 0.8 + seed * 2.3) * 0.35 +
    Math.sin(x * 2.9 + z * 2.3 + seed * 5.1) * 0.15
  );
}

/** Radial wobble of the outline at angle a (multiplier around 1). */
function outline(a: number, seed: number) {
  return 1 + 0.05 * Math.sin(3 * a + seed * 1.7) + 0.035 * Math.sin(5 * a + seed * 3.1) + 0.02 * Math.sin(8 * a + seed);
}

export function rockGeometry(o: RockOptions): THREE.BufferGeometry {
  const seg = o.segments ?? 36;
  const prof = rockProfile(o.r, o.top, o.bottom);
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const granite = new THREE.Color('#a0958f');
  const granite2 = new THREE.Color('#7d7576');
  const pink = new THREE.Color('#b8968a');
  const wet = new THREE.Color('#3f4549');
  const snow = new THREE.Color('#eef4fb');
  const c = new THREE.Color();
  const snowAmt = o.snow ?? 0.5;
  for (let ring = 0; ring < prof.length; ring++) {
    const [pr, py] = prof[ring];
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      const w = ring === 0 ? 1 : outline(a, o.seed);
      const jitter = ring >= 4 ? (hash(o.seed * 13 + ring * 7.3 + (s % seg) * 1.31) - 0.5) * 0.18 : 0;
      const rr = pr * w + jitter;
      const yj = ring >= 4 && ring < prof.length - 1 ? (hash(o.seed * 5 + ring * 3.7 + (s % seg) * 2.1) - 0.5) * 0.12 : 0;
      pos.push(Math.cos(a) * rr, py + yj, Math.sin(a) * rr);
      // Colour: granite with streaks, wet band at the waterline, snow on the shoulder.
      const x = Math.cos(a) * rr;
      const z = Math.sin(a) * rr;
      const n1 = 0.5 + 0.5 * field(x * 0.9, z * 0.9, o.seed * 1.9);
      const streak = 0.5 + 0.5 * Math.sin(a * 5 + o.seed + ring * 0.6 + field(x, z, o.seed) * 2);
      c.copy(granite).lerp(granite2, n1 * 0.6).lerp(pink, streak * 0.3);
      if (ring >= 5) c.lerp(wet, ring === 5 ? 0.35 : 0.8);
      // Snow lies in drifts on the shoulder and in a few hollows on the rim, never mid-top.
      const drift = field(x * 0.7 + 3, z * 0.7 - 2, o.seed * 3.3);
      const snowLine = ring === 4 ? 0.05 : ring === 3 ? 0.25 : ring === 5 ? 0.45 : 9;
      if (drift > snowLine - snowAmt * 0.5) c.lerp(snow, Math.min(1, (drift - snowLine + snowAmt * 0.5) * 4));
      col.push(c.r, c.g, c.b);
    }
  }
  const row = seg + 1;
  for (let ring = 0; ring < prof.length - 1; ring++) {
    for (let s = 0; s < seg; s++) {
      const a = ring * row + s;
      const b = a + row;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Convex-hull points matching the (un-wobbled) profile, for a Rapier convexHull collider. */
export function rockHullPoints(r: number, top: number, bottom: number, seg = 16): Float32Array {
  // Same shoulder as the visual rock, but straight down under the waterline: the sea is the kill
  // plane, and a sheer underwater wall lets bots' edge probes see the drop.
  const prof = rockProfile(r, top, bottom).slice(1, -1);
  prof.push([r + 0.62, bottom]);
  const out: number[] = [0, top + 0.03, 0];
  for (const [pr, py] of prof) {
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      out.push(Math.cos(a) * pr, py, Math.sin(a) * pr);
    }
  }
  return new Float32Array(out);
}
