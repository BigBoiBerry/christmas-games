// Long, open practice track. Two jumps, exposed sides and regular recovery lines.
import * as THREE from 'three';
import type { MaterialName } from '../../art/types';
import type { RoundContext, RoundDefinition, RoundInstance } from '../types';

const finish = 150;
const half = 6;
const at = (s: number, y = 0, x = 0) => new THREE.Vector3(x, y, -s);

async function build(ctx: RoundContext): Promise<RoundInstance> {
  const { art, physics, root, RAPIER: R } = ctx;
  const box = (w: number, h: number, d: number, pos: THREE.Vector3, mat: MaterialName) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), art.material(mat));
    mesh.position.copy(pos);
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };

  for (const [a, b] of [[-3, 33], [35.4, 86], [88.4, finish + 6]]) {
    const pos = at((a + b) / 2, -0.6);
    box(half * 2, 1.2, b - a, pos, 'packed-snow');
    physics.addStatic(R.ColliderDesc.cuboid(half, 0.6, (b - a) / 2), { position: pos });
    for (const x of [-half, half]) box(0.22, 0.16, b - a, at((a + b) / 2, 0, x), 'candy-stripe');
    if (b < finish) box(half * 2, 0.04, 0.5, at(b - 0.25), 'gold');
  }
  box(220, 1, 260, at(75, -9), 'snow');
  const trees: THREE.Matrix4[] = [];
  for (let s = -12; s < finish + 18; s += 5) {
    for (const side of [-1, 1]) {
      const size = 1.7 + ctx.rng();
      trees.push(new THREE.Matrix4().makeScale(size, size, size)
        .setPosition(at(s + ctx.rng() * 3, -6, side * (10 + 7 * ctx.rng()))));
    }
  }
  root.add(await art.propInstanced('pine-tree-snowy', trees));

  for (let s = 10; s < finish; s += 10) {
    box(half * 2, 0.025, 0.25, at(s), 'felt-green');
    physics.addSensor(R.ColliderDesc.cuboid(half, 2, 0.2), at(s, 2), {
      onEnter: p => p.setCheckpoint(at(s, 0.04, THREE.MathUtils.clamp(p.position.x, -4, 4))),
    });
  }
  box(half * 2, 0.04, 1, at(finish), 'gold');
  for (const x of [-half, half]) box(0.4, 4, 0.4, at(finish, 2, x), 'candy-stripe');
  physics.addSensor(R.ColliderDesc.cuboid(half, 2, 0.4), at(finish, 2), { onEnter: p => ctx.finish(p) });

  // The red leading edge is exactly on the live catch line. The snow rolls behind it.
  const wall = new THREE.Group();
  root.add(wall);
  wall.add(box(13, 0.2, 0.35, at(-0.175, 0.1), 'red-plastic'));
  wall.add(box(13, 0.32, 0.3, at(-0.22, 1.1), 'candy-stripe'));
  const bank = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), art.material('snow'), 18);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < bank.count; i++) {
    const r = 1.2 + ctx.rng() * 0.9;
    bank.setMatrixAt(i, matrix.makeScale(r, r, r).setPosition(at(-r - 0.25, 0.45, i - 8.5)));
  }
  wall.add(bank);
  return {
    camera: {
      mode: 'chase', rail: [at(0, 0.9), at(finish + 3, 0.9)],
      offset: new THREE.Vector3(0, 6, 9), fov: 45, lead: 4, minZoom: 0.8, maxZoom: 2.2, // BEHIND camera
      chase: { speed: t => Math.min(6, 4.5 + t * 0.06) },
    },
    killY: -4,
    botPath: [at(finish + 2)],
    getSpawnPoints: n => Array.from({ length: n }, (_, i) => ({
      position: at(4 - 1.6 * Math.floor(i / 4), 0.03, (i % 4 - 1.5) * 2.4), yaw: 0,
    })),
    fixedUpdate() {},
    update() {
      const chase = ctx.chase!;
      chase.railPoint(chase.catchLine, wall.position).y -= 0.9;
    },
    dispose() {},
  };
}

export const chaseSandbox: RoundDefinition = {
  id: 'sandbox', title: 'Snowbank Sprint', kind: 'race', environment: 'snowy-day',
  tagline: 'Stay ahead of the rolling snow!',
  howTo: 'Hold DOWN, jump both gaps and stay ahead of the red line. Green stripes save your progress.',
  props: ['pine-tree-snowy'], timeLimitSec: 45, create: build,
};
