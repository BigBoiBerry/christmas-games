import { InstancedMesh, Matrix4 } from 'three';
import type { PropName } from '../../art/types';
import type { RoundContext } from '../types';
import { at, finish, gates, type Put } from './mountain';

export const villageProps = [
  'red-cabin', 'stabbur', 'julenek', 'birch-tree', 'lantern', 'flag-garland', 'kicksled', 'wooden-sign',
] as const satisfies readonly PropName[];

export const farms = [29, 69, 119, 163, 203, 249, 283, 359, 385];

export async function village(ctx: RoundContext, put: Put) {
  // Batch nearby props together so the camera can cull the rest of the mountain.
  const placements = new Map<string, { name: PropName; transforms: Matrix4[] }>();
  function place(name: typeof villageProps[number], x: number, s: number, y: number, yaw = 0) {
    const key = name + Math.floor(s / 32);
    const batch = placements.get(key) ?? { name, transforms: [] };
    batch.transforms.push(new Matrix4().makeRotationY(yaw).setPosition(at(x, s, y)));
    placements.set(key, batch);
  }
  place('red-cabin', 0, -26, -0.1, Math.PI);
  place('red-cabin', 0, finish + 10, -0.08);
  for (const [i, s] of farms.entries()) {
    const side = i % 2 ? 1 : -1;
    // A level shelf at each farm keeps the stilts and sled runners out of the snowbanks.
    put('box', 'snow', side * 11, s, -0.3, 8, 3.5, 8);
    place(i % 3 === 1 ? 'stabbur' : 'red-cabin', side * 11.6, s, 1.35, -side * 0.65);
    place(i % 2 ? 'kicksled' : 'julenek', side * 8.1, s - 2, 1.46, -side * 0.55);
    place('birch-tree', side * 13, s - 3.4, 1.45);
  }
  for (const side of [-1, 1]) {
    place('wooden-sign', side * 7.3, 8, 0.2, -side * 0.4);
    for (const s of [12, ...gates, finish]) {
      // Hang bunting lengthwise beside the track, clear of the rear camera.
      for (const end of [-2, 2]) {
        put('rod', 'wood', side * 6.85, s + end, 1.1, 0.075, 2.2, 0.075);
        place('lantern', side * 6.85, s + end, 2.2);
      }
      place('flag-garland', side * 6.85, s, 1.73, Math.PI / 2);
    }
    // Norwegian cross flags at the start and the valley finish.
    for (const s of [1.5, finish - 1]) {
      const x = side * 7.4;
      put('rod', 'gold', x, s, 1.8, 0.065, 3.6, 0.065);
      put('orb', 'gold', x, s, 3.6, 0.13, 0.13, 0.13);
      put('box', 'felt-red', x + side * 0.88, s, 2.84, 1.76, 1.28, 0.05);
      for (const [depth, width, tint] of [[0.04, 0.32, '#ffffff'], [0.07, 0.16, '#143268']] as const) {
        put('box', 'frost', x + side * 0.64, s - depth, 2.84, width, 1.28, 0.02, tint);
        put('box', 'frost', x + side * 0.88, s - depth, 2.84, 1.76, width, 0.02, tint);
      }
    }
  }
  const batches = await Promise.all([...placements.values()].map(({ name, transforms }) =>
    ctx.art.propInstanced(name, transforms)));
  // Keep the shared shadow pass for the runners. Each detailed farm has many materials.
  for (const batch of batches) batch.traverse(o => { o.castShadow = false; });
  ctx.root.add(...batches);
  return function dispose() {
    for (const batch of batches) batch.traverse(o => {
      if (o instanceof InstancedMesh) o.dispose();
    });
  };
}
