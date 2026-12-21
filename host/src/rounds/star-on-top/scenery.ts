import * as THREE from 'three';
import type { PropName } from '../../art/types';
import type { RoundContext } from '../types';
import { polar, SUMMIT_Y, TREE_RADIUS } from './course';
import type { CourseVisuals } from './visuals';
import { v } from './visuals';

const UP = v(0, 1, 0);
type Placement = { at: THREE.Vector3; yaw: number; scale: THREE.Vector3 | number };

async function instances(ctx: RoundContext, name: PropName, placements: Placement[]) {
  if (!placements.length) return;
  const matrices = placements.map(({ at, yaw, scale }) => new THREE.Matrix4().compose(
    at,
    new THREE.Quaternion().setFromAxisAngle(UP, yaw),
    typeof scale === 'number' ? v(scale, scale, scale) : scale,
  ));
  ctx.root.add(await ctx.art.propInstanced(name, matrices));
}

/** Yaw that turns a prop's +Z (front) to look along `forward`, a unit XZ vector. */
export function facing(forward: THREE.Vector3) {
  return Math.atan2(forward.x, forward.z);
}

function canopy(y: number) {
  return TREE_RADIUS * Math.pow(Math.max(0, 1 - (y + 0.4) / SUMMIT_Y), 0.83);
}

/** Paper stars and flag garlands hung on the outside of the tree. */
export async function dressTree(ctx: RoundContext) {
  const stars: Placement[] = [];
  const garlands: Placement[] = [];
  const count = Math.round(SUMMIT_Y * 0.55);
  for (let i = 0; i < count; i++) {
    const y = 3 + (i / count) * (SUMMIT_Y - 9);
    const angle = i * 2.39996 + 1.1 + (ctx.rng() - 0.5) * 0.5;
    const radius = canopy(y) * 1.02;
    const out = v(Math.cos(angle), 0, -Math.sin(angle));
    stars.push({ at: polar(angle, radius, y), yaw: facing(out), scale: 1.5 + ctx.rng() * 0.7 });
  }
  // Garlands run along the tree, drooping between the tiers.
  const rings = Math.round(SUMMIT_Y / 3.2);
  for (let i = 0; i < rings; i++) {
    const y = 4.3 + i * 3.2;
    const reach = canopy(y);
    if (reach < 1.8 || y > SUMMIT_Y - 6) continue;
    const spans = Math.max(2, Math.round(reach / 2.4));
    for (let j = 0; j < spans; j++) {
      const angle = (j / spans) * Math.PI * 2 + i * 0.8 + ctx.rng() * 0.3;
      const tangent = v(-Math.sin(angle), 0, -Math.cos(angle));
      garlands.push({ at: polar(angle, reach * 1.01, y), yaw: Math.atan2(-tangent.z, tangent.x), scale: Math.min(1.35, 0.7 + reach * 0.06) });
    }
  }
  await Promise.all([instances(ctx, 'paper-star', stars), instances(ctx, 'flag-garland', garlands)]);
}

/** Nisser at the stations, flag garlands across them and oat sheaves around the base. */
export async function dressStations(
  ctx: RoundContext, stations: { at: THREE.Vector3; yaw: number }[], start: THREE.Vector3, startYaw: number,
) {
  const nisser: Placement[] = [];
  const garlands: Placement[] = [];
  const sheaves: Placement[] = [];
  for (const { at, yaw } of stations) {
    const right = v(Math.cos(yaw), 0, -Math.sin(yaw));
    const back = v(Math.sin(yaw), 0, Math.cos(yaw));
    for (const side of [-1, 1]) {
      nisser.push({
        at: at.clone().addScaledVector(right, side * 2.52).addScaledVector(back, 1.5).add(v(0, 0.02, 0)),
        yaw: facing(back.clone().addScaledVector(right, -side * 0.35).normalize()),
        scale: 1.05 + (side > 0 ? 0.1 : 0),
      });
    }
    // The garland spans the two posts; the prop is 4 m long.
    garlands.push({ at: at.clone().add(v(0, 2.42, 0)), yaw: Math.atan2(-right.z, right.x), scale: v(5.08 / 4, 1, 1) });
  }
  const right = v(Math.cos(startYaw), 0, -Math.sin(startYaw));
  const back = v(Math.sin(startYaw), 0, Math.cos(startYaw));
  for (const side of [-1, 1]) {
    for (const along of [-3.35, 0, 3.0]) {
      sheaves.push({
        at: start.clone().addScaledVector(right, side * 3.85).addScaledVector(back, -along).add(v(0, 0.02, 0)),
        yaw: ctx.rng() * 6.28,
        scale: 1.25 + ctx.rng() * 0.3,
      });
    }
    nisser.push({
      at: start.clone().addScaledVector(right, side * 3.0).addScaledVector(back, 3.1).add(v(0, 0.02, 0)),
      yaw: facing(back), scale: 1.1,
    });
  }
  await Promise.all([instances(ctx, 'nisse', nisser), instances(ctx, 'flag-garland', garlands), instances(ctx, 'julenek', sheaves)]);
}

/** Far snowy peaks with a stave church on top: silhouettes for the backdrop, above the cloud sea. */
export async function addBackdrop(ctx: RoundContext, visuals: CourseVisuals) {
  const peaks: Placement[] = [];
  const rock = visuals.material('pine');
  const snow = visuals.material('snow');
  const hill = new THREE.CylinderGeometry(7, 52, 80, 14, 1);
  const cap = new THREE.CylinderGeometry(3.4, 6.8, 7, 14, 1);
  for (let i = 0; i < 5; i++) {
    const angle = 0.5 + i * 1.27 + ctx.rng() * 0.2;
    const radius = 125 + ctx.rng() * 18;
    const base = polar(angle, radius, -6);
    const mound = new THREE.Mesh(hill, rock);
    mound.position.copy(base).add(v(0, 40, 0));
    const top = new THREE.Mesh(cap, snow);
    top.position.copy(base).add(v(0, 80 - 3.5, 0));
    ctx.root.add(mound, top);
    const toTree = v(-Math.cos(angle), 0, Math.sin(angle));
    peaks.push({ at: base.clone().add(v(0, 74, 0)), yaw: facing(toTree), scale: 1.25 });
  }
  await instances(ctx, 'stave-church', peaks);
}
