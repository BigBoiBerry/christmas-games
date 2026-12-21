import * as THREE from 'three';
import type { CameraSetup, RoundContext, SpawnPoint } from '../types';

export const HALF_WIDTH = 6;
export const NEAR_END = -4.75;
export const FAR_END = 6.75;
export const ENTRY_Z = NEAR_END - 0.85;
export const EXIT_Z = FAR_END + 1.8;
export const WATER_Y = -1.26;
export const TROLL_X = -7.75;
export const TROLL_Z = -2.65;

export const camera: CameraSetup = {
  mode: 'fixed',
  position: new THREE.Vector3(0.3, 9.4, -12),
  lookAt: new THREE.Vector3(-1.05, 0.5, 0.75),
  fov: 45,
};

export function spawnPoints(count: number): SpawnPoint[] {
  const columns = Math.min(4, count);
  return Array.from({ length: count }, (_, index) => ({
    position: new THREE.Vector3((index % columns - (columns - 1) / 2) * 2.35, 0.05, 0.9 + Math.floor(index / columns) * 1.65),
    yaw: 0,
  }));
}

export function addFloor(ctx: RoundContext) {
  const length = FAR_END - NEAR_END;
  const center = (NEAR_END + FAR_END) / 2;
  ctx.physics.addStatic(ctx.RAPIER.ColliderDesc.cuboid(HALF_WIDTH, 0.23, length / 2), {
    position: new THREE.Vector3(0, -0.23, center),
  });
  const boards = 24;
  const plank = new THREE.InstancedMesh(
    new THREE.BoxGeometry(HALF_WIDTH * 2, 0.34, length / boards - 0.028),
    ctx.art.material('wood', { color: '#a67655' }),
    boards,
  );
  const matrix = new THREE.Matrix4();
  const tint = new THREE.Color();
  for (let i = 0; i < boards; i++) {
    matrix.makeTranslation(0, -0.17, NEAR_END + (i + 0.5) * length / boards);
    plank.setMatrixAt(i, matrix);
    const shade = 0.74 + ctx.rng() * 0.26;
    plank.setColorAt(i, tint.setRGB(shade, shade, shade));
  }
  plank.receiveShadow = true;
  ctx.root.add(plank);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(92, 92), ctx.art.material('water', { color: '#397485', tileSize: 5 }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_Y;
  ctx.root.add(water);
}
