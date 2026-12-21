import { InstancedMesh, Matrix4, Vector3 } from 'three';
import type { PropName } from '../../art/types';
import type { RoundContext } from '../types';
import { at, finish, gates, type Put } from './mountain';

export const villageProps = [
  'red-cabin', 'white-house', 'stone-church', 'stabbur', 'julenek', 'birch-tree', 'lantern', 'flag-garland', 'kicksled', 'wooden-sign',
] as const satisfies readonly PropName[];

export const farms = [29, 69, 119, 163, 203, 249, 283, 359, 385];

export async function village(ctx: RoundContext, put: Put) {
  // Batch nearby props together so the camera can cull the rest of the mountain.
  const placements = new Map<string, { name: PropName; transforms: Matrix4[] }>();
  function place(name: typeof villageProps[number], x: number, s: number, y: number, yaw = 0, scale = 1, band = 32) {
    const key = (s > finish + 20 ? 'town:' : '') + name + Math.floor(s / band);
    const batch = placements.get(key) ?? { name, transforms: [] };
    batch.transforms.push(new Matrix4().makeRotationY(yaw).scale(new Vector3(scale, scale, scale))
      .setPosition(at(x, s, y)));
    placements.set(key, batch);
  }
  place('red-cabin', 0, -26, -0.1, Math.PI);
  place('red-cabin', 0, finish + 10, -0.08);
  // Heath farms on the way down: white Sørlandet houses mixed with red cabins and a stabbur.
  // White houses batch in wide bands; they carry more materials than the cabins.
  for (const [i, s] of farms.entries()) {
    const side = i % 2 ? 1 : -1;
    // A level shelf at each farm keeps the stilts and sled runners out of the snowbanks.
    put('box', 'snow', side * 11, s, -0.3, 8, 3.5, 8);
    if (i % 3 === 1) place('stabbur', side * 11.6, s, 1.35, -side * 0.65);
    else if (i % 3 === 2) place('white-house', side * 12, s, 1.35, -side * 0.65 + Math.PI / 2, 0.58, 200);
    else place('red-cabin', side * 11.6, s, 1.35, -side * 0.65);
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
  // Grimstad below the finish: white houses in rows on the snowy valley floor and the grey
  // stone church on its knoll, all seen ahead of the runners on the last stretch.
  put('box', 'snow', 0, finish + 70, -0.75, 120, 1.2, 100);
  for (const [x, s, yaw] of [
    [-11, 432, 0.1], [11.5, 434, -0.12], [-21, 446, 0.18], [21, 444, -0.2], [-8, 458, 0.02],
    [8.5, 460, -0.05], [-29, 462, 0.25], [28, 466, -0.3], [16, 478, 0], [-17, 480, 0.08],
  ] as const) place('white-house', x, s, -0.15, yaw, 0.72, 200);
  for (const [x, s] of [[-3.5, 470], [4.5, 486], [-24, 492]] as const) place('red-cabin', x, s, -0.15, 0.3, 1, 200);
  put('orb', 'packed-snow', 0, 500, -2.2, 16, 4.6, 14);
  place('stone-church', 0, 500, 1.9, Math.PI / 2, 1, 200);
  for (const [x, s] of [[-14, 440], [14, 452], [-6, 474], [24, 482], [-30, 476]] as const) {
    place('birch-tree', x, s, -0.15, 0, 1, 200);
  }
  const keys = [...placements.keys()];
  const batches = await Promise.all([...placements.values()].map(({ name, transforms }) =>
    ctx.art.propInstanced(name, transforms)));
  // The town lies beyond the fog for most of the race; draw it only for the final stretch.
  const town = batches.filter((_, i) => keys[i].startsWith('town:'));
  for (const b of town) b.visible = false;
  // Keep the shared shadow pass for the runners. Each detailed farm has many materials.
  for (const batch of batches) batch.traverse(o => { o.castShadow = false; });
  ctx.root.add(...batches);
  return {
    /** `lead` is the furthest distance downhill reached by the leader or the camera. */
    update(lead: number) {
      const show = lead > finish - 220;
      if (town[0]?.visible !== show) for (const b of town) b.visible = show;
    },
    dispose() {
      for (const batch of batches) batch.traverse(o => {
        if (o instanceof InstancedMesh) o.dispose();
      });
    },
  };
}
