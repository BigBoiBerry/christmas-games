import * as THREE from 'three';
import { ENTRY_Z, FAR_END, HALF_WIDTH, NEAR_END } from './arena';
import type { ModelKit } from './models';
import { BOWLS, bowlHeight, FLIGHT, laneX, type BowlKind, type Shot } from './waves';

export function makeBowlModels(kit: ModelKit, material: THREE.Material) {
  const models = {} as Record<BowlKind, THREE.Mesh>;
  for (const kind of Object.keys(BOWLS) as BowlKind[]) {
    const { radius, halfWidth, color } = BOWLS[kind];
    const parts = kit.parts(material);
    if (kind === 'cheese' || kind === 'bounce') {
      parts.add('drum', '#8b4430', 0, 0, 0, halfWidth * 1.96, radius, radius);
      parts.add('drum', color, 0, 0, 0, halfWidth * 2, radius * 0.91, radius * 0.91);
      parts.add('drum', kind === 'cheese' ? '#b66436' : '#e28e4d', 0, 0, 0, halfWidth * 0.56, radius * 1.007, radius * 1.007);
      for (const side of [-1, 1]) {
        parts.add('ring', '#aa5232', side * halfWidth * 0.74, 0, 0, radius, radius * 0.969, radius * 0.969);
        parts.add('ring', '#f4b876', side * halfWidth * 0.99, 0, 0, radius * 0.86, radius * 0.78, radius * 0.78);
        parts.add('ring', '#7d3c26', side * halfWidth, 0, 0, radius * 0.62, radius * 0.24, radius * 0.24);
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          parts.add('small', '#f2c089', side * halfWidth, Math.cos(a) * radius * 0.54, Math.sin(a) * radius * 0.54,
            radius * 0.022, radius * 0.1, radius * 0.062, a);
        }
      }
    } else {
      parts.add('round', color, 0, 0, 0, radius, radius, radius);
      for (let i = 0; i < 19; i++) {
        const a = i * 2.399963;
        const y = 1 - (i + 0.5) * 2 / 19;
        const ring = Math.sqrt(1 - y * y);
        const size = 0.19 + i % 4 * 0.038;
        parts.add('small', i % 3 ? '#f1fbff' : '#c8e2ed',
          Math.cos(a) * ring * radius * 0.78, y * radius * 0.79, Math.sin(a) * ring * radius * 0.79,
          size * radius, (size + 0.015) * radius, (size + 0.03) * radius);
      }
    }
    const model = parts.mesh();
    model.castShadow = true;
    models[kind] = model;
  }
  return models;
}

export function makeWarning(shots: readonly Shot[], material: THREE.Material) {
  const positions: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();

  function vertex(x: number, z: number, alpha: number) {
    positions.push(THREE.MathUtils.clamp(x, -HALF_WIDTH, HALF_WIDTH), 0.022, z);
    colors.push(color.r, color.g, color.b, alpha);
  }

  for (const shot of shots) {
    const pale = shot.kind === 'snow' || shot.kind === 'flurry';
    color.set(pale ? '#7cdaff' : '#ffc05f');
    const width = BOWLS[shot.kind].halfWidth + 0.15;
    for (let z = NEAR_END + 0.04; z < FAR_END - 0.2; z += 0.39) {
      const end = Math.min(z + 0.39, FAR_END - 0.04);
      const a = laneX(shot, z);
      const b = laneX(shot, end);
      vertex(a - width, z, 0.2);
      vertex(b + width, end, 0.2);
      vertex(a + width, z, 0.2);
      vertex(a - width, z, 0.2);
      vertex(b - width, end, 0.2);
      vertex(b + width, end, 0.2);
    }
    for (let z = NEAR_END + 0.35; z < FAR_END - 0.68; z += 1.33) {
      const x = laneX(shot, z);
      const arrow = Math.min(0.48, width * 0.69);
      for (const side of [-1, 1]) {
        vertex(x + side * arrow, z, 0.75);
        vertex(x, z + 0.39, 0.82);
        vertex(x + side * arrow, z + 0.16, 0.75);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  return new THREE.Mesh(geometry, material);
}

export function poseBowl(mesh: THREE.Mesh, shot: Shot, time: number, from: THREE.Vector3) {
  const age = time - shot.launch;
  const z = ENTRY_Z + Math.max(0, age) * shot.speed;
  mesh.position.set(laneX(shot, z), bowlHeight(shot, z), z);
  mesh.rotation.set(Math.max(0, age) * shot.speed / BOWLS[shot.kind].radius, 0, 0);
  if (age < 0) {
    const fraction = 1 + age / FLIGHT;
    mesh.position.lerp(from, 1 - fraction);
    mesh.position.y += Math.sin(fraction * Math.PI) * 0.72;
    mesh.rotation.x = fraction * 1.4;
  }
}
