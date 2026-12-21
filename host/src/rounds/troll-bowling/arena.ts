import * as THREE from 'three';
import type { CameraSetup, RoundContext, SpawnPoint } from '../types';
import type { ModelKit } from './models';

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
  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / columns);
    const width = Math.min(columns, count - row * columns);
    const stagger = count > columns && width > 1 ? (row % 2 ? 0.69 : -0.69) : 0;
    return {
      position: new THREE.Vector3((index % columns - (width - 1) / 2) * 2.35 + stagger, 0.05, 0.9 + row * 1.65),
      yaw: 0,
    };
  });
}

function plankTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const pen = canvas.getContext('2d')!;
  const tint = pen.createLinearGradient(0, 0, 0, 64);
  tint.addColorStop(0, '#d8c3a7');
  tint.addColorStop(0.08, '#b39c80');
  tint.addColorStop(0.56, '#c6ae90');
  tint.addColorStop(0.94, '#bea485');
  tint.addColorStop(1, '#91755b');
  pen.fillStyle = tint;
  pen.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 44; i++) {
    const y = (i * 29.31) % 64;
    const x = (i * 47.27) % 245;
    pen.strokeStyle = i % 3 === 0 ? '#ede0ca5c' : '#78543d39';
    pen.lineWidth = i % 4 === 0 ? 1.2 : 0.55;
    pen.beginPath();
    pen.moveTo(x - 28, y);
    pen.bezierCurveTo(x + 23, y - 3, x + 79, y + 2.5, x + 135, y - 1);
    pen.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function addDock(ctx: RoundContext, kit: ModelKit, solidMaterial: THREE.Material, owned: { dispose(): void }[]) {
  const length = FAR_END - NEAR_END;
  const center = (NEAR_END + FAR_END) / 2;
  ctx.physics.addStatic(ctx.RAPIER.ColliderDesc.cuboid(HALF_WIDTH, 0.23, length / 2), {
    position: new THREE.Vector3(0, -0.23, center),
  });
  const rows = 27;
  const texture = plankTexture();
  const plankMaterial = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.89 });
  owned.push(texture, plankMaterial);
  const planks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), plankMaterial, rows * 4);
  const matrix = new THREE.Matrix4();
  const tint = new THREE.Color();
  const palette = [0xb7a798, 0xb4a194, 0xa5948a, 0xa69686, 0xc5b1a0, 0xbaac9a];
  for (let row = 0; row < rows; row++) {
    const offset = [0.1, 0.79, -0.51][row % 3];
    const cuts = [-HALF_WIDTH, -3 + offset, offset, 3 - offset, HALF_WIDTH];
    for (let col = 0; col < 4; col++) {
      const width = cuts[col + 1] - cuts[col];
      matrix.makeScale(width - 0.019, 0.32, length / rows - 0.021);
      matrix.setPosition(cuts[col] + width / 2, -0.16, NEAR_END + (row + 0.5) * length / rows);
      planks.setMatrixAt(row * 4 + col, matrix);
      planks.setColorAt(row * 4 + col, tint.set(palette[(row * 37 + col * 7 + row * col * 3) % palette.length]));
    }
  }
  planks.receiveShadow = true;
  ctx.root.add(planks);

  const beams = kit.parts(solidMaterial);
  const wood = '#654338';
  const painted = '#a55b4a';
  const snow = '#cadbea';
  beams.add('box', wood, 0, -0.26, center, HALF_WIDTH * 2 - 0.05, 0.38, length - 0.05);
  for (const side of [-1, 1]) {
    const x = side * (HALF_WIDTH - 0.22);
    beams.add('box', painted, x, -0.37, center, 0.23, 0.27, length + 0.04);
    for (const z of [-4.05, -1.25, 2.45, 6.2]) {
      beams.add('box', wood, x, -0.96, z, 0.42, 1.94, 0.42, 0, Math.PI / 12);
      beams.add('box', '#9c6a53', x, -0.49, z, 0.46, 0.112, 0.47, 0, Math.PI / 12);
    }
    for (const z of [-3.5, 0.5, 5.65]) {
      const distance = z === 0.5 ? 0.77 : 0.59;
      for (const end of [-1, 1]) {
        const postZ = z + distance * end;
        beams.add('box', wood, x, 0.193, postZ, 0.21, 0.54, 0.22, 0, 0.11);
        beams.add('small', snow, x, 0.474, postZ, 0.141, 0.046, 0.144);
        ctx.physics.addStatic(ctx.RAPIER.ColliderDesc.cuboid(0.103, 0.24, 0.106), {
          position: new THREE.Vector3(x, 0.21, postZ),
        });
      }
      beams.add('box', painted, x, 0.22, z, 0.122, 0.144, distance * 2);
      ctx.physics.addStatic(ctx.RAPIER.ColliderDesc.cuboid(0.062, 0.066, distance), {
        position: new THREE.Vector3(x, 0.22, z),
      });
    }
    for (let i = 0; i < 12; i++) {
      const z = NEAR_END + 0.37 + 0.94 * i + Math.sin(i * 19.8) * 0.1;
      beams.add('small', snow, x, 0.012, z, 0.15, 0.031, 0.26 + (i % 5) * 0.054, 0, Math.sin(i * 32.13) * 0.5);
    }
  }
  for (const z of [NEAR_END, FAR_END]) {
    beams.add('box', wood, 0, -0.19, z, HALF_WIDTH * 2, 0.29, 0.17);
  }
  // The troll stands on a detached rock out in the water beside the head of the pier.
  beams.add('round', '#58626e', TROLL_X - 0.18, -0.73, TROLL_Z, 1.63, 1.02, 1.67, 0.10, -0.19, -0.11);
  beams.add('round', '#96abb0', TROLL_X - 0.24, 0.063, TROLL_Z, 1.52, 0.22, 1.45, 0, -0.25, -0.02);
  beams.add('round', snow, TROLL_X - 0.37, 0.17, TROLL_Z - 0.34, 1.16, 0.15, 1.09, 0, 0, 0.035);
  const frame = beams.mesh();
  frame.castShadow = frame.receiveShadow = true;
  ctx.root.add(frame);
}
