import * as THREE from 'three';

export const TIER_COUNT = 17;
export const TIER_LENGTH = 16;
export const TIER_RISE = 3.8;
export const PATH_WIDTH = 4.6;
export const SUMMIT_Y = TIER_COUNT * TIER_RISE + 2.4;
export const START_ANGLE = -0.45;
export const TREE_RADIUS = 11.4;

const START_RADIUS = 15;
const TAPER = 0.0409;
// Leave room around the trunk for a continuous turn into the summit.
const TOP_RADIUS = 8;
const TAPER_END = (START_RADIUS - TOP_RADIUS) / TAPER;

export function pathAngle(distance: number) {
  const tapered = Math.min(distance, TAPER_END);
  return START_ANGLE - Math.log(1 - tapered * TAPER / START_RADIUS) / TAPER + (distance - tapered) / TOP_RADIUS;
}

export function polar(angle: number, radius: number, y: number) {
  return new THREE.Vector3(Math.cos(angle) * radius, y, -Math.sin(angle) * radius);
}

export function pathPoint(distance: number, height: number, radialOffset = 0) {
  return polar(pathAngle(distance), Math.max(TOP_RADIUS, START_RADIUS - distance * TAPER) + radialOffset, height);
}

export function yawBetween(from: THREE.Vector3, to: THREE.Vector3) {
  return Math.atan2(from.x - to.x, from.z - to.z);
}

export function pathYaw(distance: number) {
  return yawBetween(pathPoint(distance, 0), pathPoint(distance + 0.5, 0));
}

/** Face height above the floor: the chase rail runs here so zoom-to-fit frames faces, not feet. */
export const RAIL_LIFT = 0.9;
export const climbView = {
  offset: new THREE.Vector3(0, 10.5, 16), fov: 42, lead: 2.4, minZoom: 0.7, maxZoom: 2.4,
};

export function courseRail(summit: THREE.Vector3[], lift = RAIL_LIFT) {
  const end = TIER_COUNT * TIER_LENGTH;
  const points = [pathPoint(-2.8, lift)];
  for (let i = 0; i <= end; i += 2) {
    points.push(pathPoint(i, i * TIER_RISE / TIER_LENGTH + lift));
  }
  let previous = points[points.length - 1];
  for (const target of summit) {
    const to = target.clone().setY(target.y + lift);
    const steps = Math.max(1, Math.ceil(previous.distanceTo(to) / 1.5));
    for (let i = 1; i <= steps; i++) points.push(previous.clone().lerp(to, i / steps));
    previous = to;
  }
  return points;
}

/** Arc-length lookup on the rail, the same way core measures a runner's progress. */
export class RailMap {
  private readonly cum = [0];
  readonly total: number;
  constructor(private readonly pts: THREE.Vector3[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    this.total = this.cum[this.cum.length - 1];
  }
  /** Rail distance of the closest rail point to `p`. */
  project(p: THREE.Vector3) {
    let best = Infinity;
    let bestS = 0;
    const ab = new THREE.Vector3();
    const ap = new THREE.Vector3();
    const q = new THREE.Vector3();
    for (let i = 0; i < this.pts.length - 1; i++) {
      ab.subVectors(this.pts[i + 1], this.pts[i]);
      const len2 = ab.lengthSq() || 1;
      const t = Math.max(0, Math.min(1, ap.subVectors(p, this.pts[i]).dot(ab) / len2));
      const d = q.copy(this.pts[i]).addScaledVector(ab, t).distanceToSquared(p);
      if (d < best) {
        best = d;
        bestS = this.cum[i] + t * Math.sqrt(len2);
      }
    }
    return bestS;
  }
}

/**
 * The ornament gauntlet: launch ramp to P1, a gap to the small P2 island, then a
 * final jump across the star platform's rim. Returned points are the bot/rail route
 * after the last checkpoint (P1, P2, landing spot on the summit disc, centre).
 */
export function summitPath() {
  const length = TIER_COUNT * TIER_LENGTH;
  const angle = pathAngle(length);
  const baseY = TIER_COUNT * TIER_RISE;
  // Keep turning the same way as the climb. The old backwards leg sent
  // the camera through a hairpin before runners even reached the ramp.
  const p1 = polar(angle + 0.62, TOP_RADIUS, baseY + 0.75);
  const p2 = polar(angle + 1.08, 5.5, baseY + 1.55);
  const rim = polar(angle + 1.08, 1.75, SUMMIT_Y);
  const center = new THREE.Vector3(0, SUMMIT_Y, 0);
  return [p1, p2, rim, center];
}

export function flyover() {
  return [
    polar(0.30, 82, 5),
    polar(0.25, 67, 13),
    polar(0.16, 52, 23),
    polar(0.06, 38, 35),
    polar(-0.03, 26, 47),
    polar(-0.11, 16, SUMMIT_Y + 2),
    polar(-0.15, 9.5, SUMMIT_Y + 3.2),
  ];
}
