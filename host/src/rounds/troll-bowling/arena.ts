import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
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

/** The far end of the pier after each shrink stage (index 0 = the full pier). */
export const PIER_EDGES = [FAR_END, 5.55, 4.35, 3.15] as const;
/** Elapsed seconds at which each shrink stage breaks off (after a WARN_SEC creaking warning). */
export const SHRINK_AT = [42, 54, 66] as const;
export const WARN_SEC = 1.8;

export interface Pier {
  /** Where the pier ends right now (the walkable edge). */
  readonly farEnd: number;
  /** Fixed-step: warns and breaks off the end by `time`. Returns the stage that just broke, or -1. */
  fixed(time: number): number;
  /** Render-step: shake, falling planks, flashing break line. */
  animate(dt: number, time: number): void;
}

export function addDock(ctx: RoundContext, kit: ModelKit, solidMaterial: THREE.Material, owned: { dispose(): void }[]): Pier {
  const length = FAR_END - NEAR_END;
  const center = (NEAR_END + FAR_END) / 2;
  const edges = PIER_EDGES;
  const chunkOf = (z: number) => (z > edges[1] ? 0 : z > edges[2] ? 1 : z > edges[3] ? 2 : 3);
  const dockCollider = ctx.physics.addStatic(ctx.RAPIER.ColliderDesc.cuboid(HALF_WIDTH, 0.23, length / 2), {
    position: new THREE.Vector3(0, -0.23, center),
  });
  // Chunk c = the part of the pier that breaks off at stage c + 1 (chunk 3 never breaks).
  const chunks = Array.from({ length: 4 }, () => ({
    group: new THREE.Group(),
    pivot: new THREE.Group(),
    parts: kit.parts(solidMaterial),
    colliders: [] as RAPIER.Collider[],
    brokeAt: -1,
  }));
  const rows = 27;
  const rowLength = length / rows;
  const texture = plankTexture();
  const plankMaterial = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.89 });
  owned.push(texture, plankMaterial);
  const rowsOf = chunks.map((_, c) => Array.from({ length: rows }, (_, row) => row)
    .filter((row) => chunkOf(NEAR_END + (row + 0.5) * rowLength) === c));
  const matrix = new THREE.Matrix4();
  const tint = new THREE.Color();
  const palette = [0xb7a798, 0xb4a194, 0xa5948a, 0xa69686, 0xc5b1a0, 0xbaac9a];
  chunks.forEach((chunk, c) => {
    const planks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), plankMaterial, rowsOf[c].length * 4);
    rowsOf[c].forEach((row, n) => {
      const offset = [0.1, 0.79, -0.51][row % 3];
      const cuts = [-HALF_WIDTH, -3 + offset, offset, 3 - offset, HALF_WIDTH];
      for (let col = 0; col < 4; col++) {
        const width = cuts[col + 1] - cuts[col];
        matrix.makeScale(width - 0.019, 0.32, rowLength - 0.021);
        matrix.setPosition(cuts[col] + width / 2, -0.16, NEAR_END + (row + 0.5) * rowLength);
        planks.setMatrixAt(n * 4 + col, matrix);
        planks.setColorAt(n * 4 + col, tint.set(palette[(row * 37 + col * 7 + row * col * 3) % palette.length]));
      }
    });
    planks.receiveShadow = true;
    chunk.group.add(planks);
  });

  const wood = '#654338';
  const painted = '#a55b4a';
  const snow = '#cadbea';
  /** Add a part to the chunk that owns its z. */
  const at = (z: number) => chunks[chunkOf(z)].parts;
  /** A long box along z, cut into one piece per chunk it crosses. */
  const beam = (color: string, x: number, y: number, z0: number, z1: number, sx: number, sy: number) => {
    const cuts = [z0, ...edges.filter((e) => e > z0 && e < z1).reverse().map((e) => e), z1].sort((m, n) => m - n);
    for (let i = 0; i < cuts.length - 1; i++) {
      const mid = (cuts[i] + cuts[i + 1]) / 2;
      at(mid).add('box', color, x, y, mid, sx, sy, cuts[i + 1] - cuts[i] + (i + 2 < cuts.length ? 0.01 : 0));
    }
  };
  beam(wood, 0, -0.26, NEAR_END - 0.025, FAR_END + 0.025, HALF_WIDTH * 2 - 0.05, 0.38);
  for (const side of [-1, 1]) {
    const x = side * (HALF_WIDTH - 0.22);
    beam(painted, x, -0.37, NEAR_END - 0.02, FAR_END + 0.02, 0.23, 0.27);
    for (const z of [-4.05, -1.25, 2.45, 6.2]) {
      at(z).add('box', wood, x, -0.96, z, 0.42, 1.94, 0.42, 0, Math.PI / 12);
      at(z).add('box', '#9c6a53', x, -0.49, z, 0.46, 0.112, 0.47, 0, Math.PI / 12);
    }
    for (const z of [-3.5, 0.5, 5.65]) {
      const distance = z === 0.5 ? 0.77 : 0.59;
      const owner = chunkOf(z);
      for (const end of [-1, 1]) {
        const postZ = z + distance * end;
        const parts = at(postZ);
        parts.add('box', wood, x, 0.193, postZ, 0.21, 0.54, 0.22, 0, 0.11);
        parts.add('small', snow, x, 0.474, postZ, 0.141, 0.046, 0.144);
        chunks[chunkOf(postZ)].colliders.push(ctx.physics.addStatic(ctx.RAPIER.ColliderDesc.cuboid(0.103, 0.24, 0.106), {
          position: new THREE.Vector3(x, 0.21, postZ),
        }));
      }
      chunks[owner].parts.add('box', painted, x, 0.22, z, 0.122, 0.144, distance * 2);
      chunks[owner].colliders.push(ctx.physics.addStatic(ctx.RAPIER.ColliderDesc.cuboid(0.062, 0.066, distance), {
        position: new THREE.Vector3(x, 0.22, z),
      }));
    }
    for (let i = 0; i < 12; i++) {
      const z = NEAR_END + 0.37 + 0.94 * i + Math.sin(i * 19.8) * 0.1;
      at(z).add('small', snow, x, 0.012, z, 0.15, 0.031, 0.26 + (i % 5) * 0.054, 0, Math.sin(i * 32.13) * 0.5);
    }
  }
  // An end beam under every possible edge, so the broken pier ends on a beam.
  at(NEAR_END).add('box', wood, 0, -0.19, NEAR_END, HALF_WIDTH * 2, 0.29, 0.17);
  for (const z of edges) at(z).add('box', wood, 0, -0.19, z, HALF_WIDTH * 2, 0.29, 0.17);
  // The troll stands on a detached rock out in the water beside the head of the pier.
  const rock = chunks[3].parts;
  rock.add('round', '#58626e', TROLL_X - 0.18, -0.73, TROLL_Z, 1.63, 1.02, 1.67, 0.10, -0.19, -0.11);
  rock.add('round', '#96abb0', TROLL_X - 0.24, 0.063, TROLL_Z, 1.52, 0.22, 1.45, 0, -0.25, -0.02);
  rock.add('round', snow, TROLL_X - 0.37, 0.17, TROLL_Z - 0.34, 1.16, 0.15, 1.09, 0, 0, 0.035);
  chunks.forEach((chunk, c) => {
    const frame = chunk.parts.mesh();
    frame.castShadow = frame.receiveShadow = true;
    chunk.group.add(frame);
    // Rotate about the break line: pivot at the hinge, content shifted back.
    const hinge = c < 3 ? edges[c + 1] : 0;
    chunk.pivot.position.set(0, 0, hinge);
    chunk.group.position.set(0, 0, -hinge);
    chunk.pivot.add(chunk.group);
    ctx.root.add(chunk.pivot);
  });

  // The line where the next piece will snap off, flashing during the warning.
  const lineMaterial = new THREE.MeshBasicMaterial({ color: 0xff7a3c, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const line = new THREE.Mesh(new THREE.BoxGeometry(HALF_WIDTH * 2 - 0.1, 0.02, 0.2), lineMaterial);
  line.visible = false;
  ctx.root.add(line);
  owned.push(lineMaterial, line.geometry);

  let stage = 0; // how many pieces have broken off
  let warning = -1; // stage being warned about (index into SHRINK_AT), or -1
  return {
    get farEnd() {
      return edges[stage];
    },
    fixed(time) {
      if (stage >= SHRINK_AT.length) return -1;
      if (time >= SHRINK_AT[stage] - WARN_SEC && warning !== stage) {
        warning = stage;
        ctx.fx.announce('The pier is cracking!', 2.2);
        ctx.audio.play('ice-creak', { volume: 0.8 });
        ctx.fx.shake(0.18, WARN_SEC);
      }
      if (time < SHRINK_AT[stage]) return -1;
      const broken = stage;
      stage++;
      const chunk = chunks[broken];
      chunk.brokeAt = time;
      for (const collider of chunk.colliders) ctx.world.removeCollider(collider, true);
      const newLength = edges[stage] - NEAR_END;
      dockCollider.setHalfExtents({ x: HALF_WIDTH, y: 0.23, z: newLength / 2 });
      dockCollider.setTranslation({ x: 0, y: -0.23, z: NEAR_END + newLength / 2 });
      ctx.audio.play('crack', { volume: 0.9 });
      ctx.fx.shake(0.5, 0.5);
      ctx.art.effects.puff(ctx.scene, new THREE.Vector3(0, 0.3, edges[stage]), { color: '#e8f4ff', size: 2.2 });
      return broken;
    },
    animate(dt, time) {
      const next = stage < SHRINK_AT.length ? SHRINK_AT[stage] : Infinity;
      const warn = next - time < WARN_SEC;
      line.visible = warn;
      if (warn) {
        line.position.set(0, 0.03, edges[stage + 1]);
        lineMaterial.opacity = 0.35 + 0.45 * Math.sin(time * 18) ** 2;
        const shake = Math.sin(time * 61) * 0.012 * (1 - (next - time) / WARN_SEC + 0.3);
        chunks[stage].pivot.position.y = shake;
        chunks[stage].pivot.rotation.x = shake * 0.4;
      }
      for (const chunk of chunks) {
        if (chunk.brokeAt < 0 || !chunk.pivot.visible) continue;
        const t = time - chunk.brokeAt;
        chunk.pivot.rotation.x = Math.min(1.3, 0.7 * t * t * 3);
        chunk.pivot.position.y = -3.2 * t * t - 0.02;
        if (t > 1.6) chunk.pivot.visible = false;
      }
    },
  };
}
