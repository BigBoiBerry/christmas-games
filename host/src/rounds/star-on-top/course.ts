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

export function pathAngle(distance: number) {
  return START_ANGLE - Math.log(1 - distance * TAPER / START_RADIUS) / TAPER;
}

export function polar(angle: number, radius: number, y: number) {
  return new THREE.Vector3(Math.cos(angle) * radius, y, -Math.sin(angle) * radius);
}

export function pathPoint(distance: number, height: number, radialOffset = 0) {
  return polar(pathAngle(distance), START_RADIUS - distance * TAPER + radialOffset, height);
}

export function yawBetween(from: THREE.Vector3, to: THREE.Vector3) {
  return Math.atan2(from.x - to.x, from.z - to.z);
}

export function pathYaw(distance: number) {
  return yawBetween(pathPoint(distance, 0), pathPoint(distance + 0.5, 0));
}

export function courseRail(summit: THREE.Vector3[]) {
  const points = [pathPoint(-2.8, 0)];
  for (let i = 0; i <= TIER_COUNT * TIER_LENGTH; i += 2) {
    points.push(pathPoint(i, i * TIER_RISE / TIER_LENGTH));
  }
  let previous = points[points.length - 1];
  for (const target of summit) {
    const steps = Math.max(1, Math.ceil(previous.distanceTo(target) / 1.5));
    for (let i = 1; i <= steps; i++) points.push(previous.clone().lerp(target, i / steps));
    previous = target;
  }
  return points;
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
  const p1 = polar(angle - 0.55, 5.35, baseY + 0.65);
  const p2 = polar(angle - 1.35, 5.95, baseY + 1.35);
  const rim = polar(angle - 1.35, 1.75, SUMMIT_Y);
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
