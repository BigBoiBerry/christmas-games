import * as THREE from 'three';
import type { MaterialName } from '../../art/types';
import type { RoundContext } from '../types';

// s is horizontal distance downhill. Local meshes use the inclined piste as their XZ plane.
export const grade = -0.06;
export const pitch = Math.atan(grade);
export const stretch = Math.hypot(1, grade);
export const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch);
export const at = (x: number, s: number, h = 0) => new THREE.Vector3(x, h, -s * stretch).applyQuaternion(tilt);
export const finish = 400;
export const half = 6.5;
export const gaps = [292, 313, 334];
export const span = 11;
export const bridgeLane = (i: number) => i % 2 ? -2.8 : 2.8;
export const gates = [74, 143, 212, 281, 355];
export const ice = [151, 166, 181, 196];
export const cannons = ice.map(s => s + 6);

type Shape = 'box' | 'orb' | 'cone' | 'rod' | 'ball' | 'disc';
type Paint = MaterialName | 'wrap' | 'frost';
type Batch = { mesh: THREE.InstancedMesh; count: number };

/** Shared primitives. One draw per shape/paint, including animated decorations. */
export function scenery(ctx: RoundContext) {
  const group = new THREE.Group();
  group.quaternion.copy(tilt);
  // Populate depth with the slope before the much larger environment ground.
  group.renderOrder = -1;
  ctx.root.add(group);
  const geometries = {
    box: new THREE.BoxGeometry(),
    orb: new THREE.SphereGeometry(1, 9, 6),
    cone: new THREE.ConeGeometry(1, 1, 9),
    rod: new THREE.CylinderGeometry(1, 1, 1, 12),
    ball: new THREE.SphereGeometry(1, 24, 16),
    disc: new THREE.CircleGeometry(1, 20),
  };
  // No triplanar bump or sparkle on the overlapping banks, spray and distant forest.
  const powder = new THREE.MeshLambertMaterial({ color: '#f0f9ff' });
  const needles = new THREE.MeshLambertMaterial({ color: '#227761' });
  // Granite domes and knobs are big on screen: plain Lambert, tinted per instance.
  const rock = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  const paints = new Map<Paint, THREE.Material>();
  const batches = new Map<string, Batch>();
  const stamp = new THREE.Object3D();
  const tint = new THREE.Color();
  function put(shape: Shape, paint: Paint, x: number, s: number, h: number,
    w: number, y: number, d: number, color = '#ffffff', rx = 0, ry = 0, rz = 0) {
    const key = shape + paint;
    let batch = batches.get(key);
    if (!batch) {
      let material = paints.get(paint);
      if (!material) {
        material = paint === 'wrap' ? ctx.art.giftWrap('#ed3652', '#ffdb60')
          : paint === 'frost' ? ctx.art.material('icing', { color: '#ffffff' })
          : ctx.art.material(paint, { tileSize: 2 });
        paints.set(paint, material);
      }
      // Boxes carry the course markings and hazard warnings. Cones carry the forest.
      const capacity = shape === 'box' ? 768 : shape === 'ball' || shape === 'disc' ? 24 : 512;
      if (shape === 'cone' && paint === 'pine') material = needles;
      if (paint === 'snow' && (shape === 'orb' || shape === 'cone')) material = powder;
      if (paint === 'packed-snow' && shape === 'orb') material = rock;
      const mesh = new THREE.InstancedMesh(geometries[shape], material, capacity);
      mesh.receiveShadow = material !== powder && material !== needles && material !== rock;
      // Draw the distant ground and ice cliff faces after the banks and track.
      if (key === 'boxfrost') mesh.renderOrder = 2;
      mesh.frustumCulled = false;
      group.add(mesh);
      batch = { mesh, count: 0 };
      batches.set(key, batch);
    }
    const { mesh } = batch;
    if (batch.count >= mesh.instanceMatrix.count) throw new Error('Snowball Slope instance limit for ' + key);
    stamp.position.set(x, h, -s * stretch);
    stamp.rotation.set(rx, ry, rz);
    stamp.scale.set(w, y, d);
    stamp.updateMatrix();
    mesh.setMatrixAt(batch.count, stamp.matrix);
    mesh.setColorAt(batch.count++, tint.set(color));
  }

  // Static slots are written once. Each frame appends the moving hazards to those same buffers.
  const offsets = new Map<Batch, number>();
  function seal() {
    for (const batch of batches.values()) {
      batch.mesh.count = batch.count;
      offsets.set(batch, batch.count);
    }
  }
  function flush() {
    for (const batch of batches.values()) {
      const { mesh, count } = batch;
      const start = offsets.get(batch) ?? 0;
      if (count !== start || mesh.count !== start) {
        mesh.count = count;
        if (count > start) {
          mesh.instanceMatrix.clearUpdateRanges();
          mesh.instanceMatrix.addUpdateRange(start * 16, (count - start) * 16);
          mesh.instanceMatrix.needsUpdate = true;
          mesh.instanceColor!.needsUpdate = true;
        }
      }
      batch.count = start;
    }
  }
  function dispose() {
    powder.dispose();
    needles.dispose();
    rock.dispose();
    for (const { mesh } of batches.values()) mesh.dispose();
  }
  return { put, seal, flush, dispose };
}
export type Put = ReturnType<typeof scenery>['put'];

export function buildCourse(ctx: RoundContext, put: Put) {
  const { physics, RAPIER: R } = ctx;
  function block(x: number, s: number, h: number, w: number, height: number, len: number) {
    return physics.addStatic(R.ColliderDesc.cuboid(w / 2, height / 2, len * stretch / 2), {
      position: at(x, s, h), quaternion: tilt,
    });
  }
  function piste(start: number, end: number, width = 2 * half, frozen = false) {
    const s = (start + end) / 2;
    const len = end - start;
    put('box', frozen ? 'ice' : 'packed-snow', 0, s, -0.6, width, 1.2, len * stretch, frozen ? '#87e5ff' : '#ffffff');
    const floor = block(0, s, -0.6, width, 1.2, len);
    if (frozen) {
      physics.setSurface(floor, { type: 'ice' });
      for (let i = 0; i < 15; i++) {
        put('box', 'frost', (ctx.rng() - 0.5) * 11, start + 1 + ctx.rng() * (len - 2), 0.01,
          0.035 + ctx.rng() * 0.09, 0.01, 0.45 + ctx.rng() * 1.8, '#b1f9ff', 0, -0.74);
      }
    }
  }
  function fence(start: number, end: number, edge = half) {
    const s = (start + end) / 2;
    const len = end - start;
    for (const side of [-1, 1]) {
      const x = side * edge;
      block(x, s, 0.38, 0.32, 1.22, len);
      put('box', 'pine', x, s, 0.45, 0.22, 0.28, len * stretch);
      put('box', 'snow', x, s, 0.62, 0.27, 0.1, len * stretch);
      const n = Math.ceil(len / 4);
      for (let i = 0; i <= n; i++) {
        const u = start + i * len / n;
        put('rod', 'candy-stripe', x, u, 0.5, 0.13, 1.18, 0.13);
        put('orb', 'glow-warm', x, u, 1.12, 0.16, 0.16, 0.16);
      }
    }
  }
  piste(-7, 7, 16);
  fence(-7, 2, 8);
  block(0, -7, 0.4, 16, 2, 0.4);
  for (const side of [-1, 1]) {
    // Guide the two outside starting lanes inward, with no square end to run into.
    const angle = side * Math.atan2(1.5, 5 * stretch);
    const len = Math.hypot(1.5, 5 * stretch);
    const quaternion = tilt.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle));
    physics.addStatic(R.ColliderDesc.cuboid(0.16, 0.61, len / 2), { position: at(7.25 * side, 4.5, 0.38), quaternion });
    put('box', 'pine', 7.25 * side, 4.5, 0.45, 0.22, 0.28, len, '#ffffff', 0, angle);
    put('box', 'snow', 7.25 * side, 4.5, 0.62, 0.27, 0.1, len, '#ffffff', 0, angle);
  }
  let from = 7;
  for (const s of ice) {
    piste(from, s);
    piste(s, s + 11, half * 2, true);
    from = s + 11;
  }
  piste(from, gaps[0]);
  fence(7, gaps[0]);
  gaps.forEach((s, i) => {
    const x = bridgeLane(i);
    // Faceted blue ice beneath each snow shelf makes the depth of the drop visible.
    for (const edge of [s - 1.2, s + span + 1.2]) {
      put('box', 'frost', 0, edge, -5.1, 12.95, 8, 2.4, '#5e91c7');
      for (let j = -6; j <= 6; j++) {
        const depth = 2.5 + ctx.rng() * 4;
        put('cone', 'frost', j, edge + (edge < s ? 1.18 : -1.18), -depth / 2 - 0.8,
          0.54, depth, 0.59, j % 2 ? '#a9e5fe' : '#84cee9', Math.PI);
      }
    }
    for (const side of [-1, 1]) {
      put('box', 'frost', x + side * 2, s - 2.1, 0.02, 0.15, 0.02, 4.2, '#d4925c');
    }
    // A continuous wide raft, or jump the gap to catch the express strip.
    block(x, s + span / 2, -0.34, 4.2, 0.68, span);
    for (let j = -3; j <= 3; j++) {
      put('rod', 'wood', x + j * 0.6, s + span / 2, -0.31, 0.33, span * stretch, 0.33,
        j % 2 ? '#ffe3ad' : '#ffffff', Math.PI / 2);
    }
    for (const end of [s + 0.4, s + span - 0.4]) {
      put('box', 'gold', x, end, 0.02, 4.3, 0.07, 0.23);
    }
    const shortcut = s + 2.6;
    const len = span - 2.6;
    const strip = block(-x, shortcut + len / 2, -0.35, 2.45, 0.7, len);
    physics.setSurface(strip, { type: 'conveyor', velocity: new THREE.Vector3(0, 0, -4) });
    put('box', 'felt-green', -x, shortcut + len / 2, -0.35, 2.45, 0.7, len * stretch);
    for (let j = 0; j < 5; j++) {
      for (const side of [-1, 1]) {
        put('box', 'gold', -x + side * 0.42, shortcut + 0.9 + j * 1.6, 0.02, 1.06, 0.03, 0.27, '#ffffff', 0, -side * 0.5);
      }
    }
    const islandEnd = gaps[i + 1] ?? finish + 24;
    piste(s + span, islandEnd);
    fence(s + span, islandEnd);
  });

  // Finish ribbon and checkered snow. Keep the centre of the arch clear at eye level.
  for (let i = 0; i < 20; i++) {
    put('box', 'frost', (i - 9.5) * 0.64, finish + (i % 2 ? 0.32 : -0.32), 0.023, 0.64, 0.04, 0.64, '#243558');
  }
  for (const side of [-1, 1]) {
    const x = side * 6;
    put('rod', 'candy-stripe', x, finish, 2.15, 0.32, 4.4, 0.32);
    put('orb', 'gold', x, finish, 4.6, 0.62, 0.62, 0.62);
  }
  physics.addSensor(R.ColliderDesc.cuboid(6.7, 3, 0.4), at(0, finish + 0.35, 2), {
    onEnter(p) {
      ctx.finish(p);
      ctx.art.effects.confetti(ctx.scene, p.position.clone().setY(p.position.y + 1.7));
    },
  });

  // The garland parts like a curtain before it would cross the camera's line of sight.
  let openAt = Infinity;
  return function drawArch(time: number) {
    if (openAt === Infinity && ctx.players.some(p => -p.position.z > finish - 6)) openAt = time;
    const open = THREE.MathUtils.smoothstep(time - openAt, 0, 1.25);
    for (const side of [-1, 1]) {
      for (let i = 0; i <= 11; i++) {
        const a = open * 1.41;
        const x = side * (6 - i * 0.52 * Math.cos(a));
        const h = 4.5 + 0.013 * i * i * (1 - open) + i * 0.46 * Math.sin(a);
        put('orb', 'pine', x, finish, h, 0.48, 0.42, 0.42);
        put('orb', i % 2 ? 'red-plastic' : 'glow-warm', x, finish + 0.36, h - 0.12, 0.18, 0.18, 0.18);
      }
    }
  };
}
