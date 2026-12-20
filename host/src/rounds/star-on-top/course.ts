import * as THREE from 'three';

export const TIER_COUNT = 7;
export const TIER_LENGTH = 16;
export const TIER_RISE = 3.8;
export const PATH_WIDTH = 4.6;
export const SUMMIT_Y = 29;
export const START_ANGLE = -0.45;

const START_RADIUS = 13;
const TAPER = 0.056;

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
  return points.concat(summit);
}

export function summitPath() {
  const length = TIER_COUNT * TIER_LENGTH;
  const start = pathPoint(length, TIER_COUNT * TIER_RISE);
  const tangent = pathPoint(length + 3.5, start.y);
  const end = new THREE.Vector3(0, SUMMIT_Y, 0);
  const incoming = tangent.clone().setY(0).normalize().multiplyScalar(3.2);
  incoming.y = SUMMIT_Y - 0.3;
  // Bend around the last branch before peeling in toward the topper.
  const turn = new THREE.CubicBezierCurve3(start, tangent, incoming, end);
  return turn.getSpacedPoints(5).slice(1);
}

export function flyover() {
  return [
    polar(0.30, 64, 4.5),
    polar(0.25, 52, 9.5),
    polar(0.16, 40, 15),
    polar(0.05, 29, 21),
    polar(-0.05, 19, 26.7),
    polar(-0.13, 11, 31),
    polar(-0.16, 6.5, 31.6),
  ];
}
