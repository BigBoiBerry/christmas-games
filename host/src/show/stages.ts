// Built-in stages run through the same RoundRuntime as real rounds: the lobby village square
// (free roam while people join) and the final podium.
import * as THREE from 'three';
import type { PropName } from '../art/types';
import type { RoundContext, RoundDefinition, RoundInstance, SpawnPoint } from '../rounds/types';

const FACE_CAMERA = Math.PI; // yaw: facing +Z (toward the default camera)

async function place(ctx: RoundContext, name: PropName, x: number, z: number, opts: { rotY?: number; scale?: number; y?: number } = {}) {
  const o = await ctx.art.prop(name);
  o.position.set(x, opts.y ?? 0, z);
  o.rotation.y = opts.rotY ?? 0;
  if (opts.scale) o.scale.setScalar(opts.scale);
  o.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  ctx.root.add(o);
  return o;
}

/** Cosy village square shared by lobby and podium. */
async function buildSquare(ctx: RoundContext) {
  const R = ctx.RAPIER;
  const radius = 12;
  await ctx.art.preload([
    'pine-tree-snowy', 'pine-tree', 'lamp-post', 'red-cabin', 'present-stack', 'snowman', 'star', 'present',
    'julenek', 'flag-garland', 'paper-star', 'kicksled', 'lantern',
  ]);
  const placements = new Map<PropName, THREE.Matrix4[]>();
  function batch(name: PropName, x: number, z: number, yaw = 0, scale = 1, y = 0.04) {
    const transforms = placements.get(name) ?? [];
    transforms.push(new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(scale, scale, scale)).setPosition(x, y, z));
    placements.set(name, transforms);
  }

  // Ground: a big snowy disc with a packed-snow plaza in the middle.
  const ground = new THREE.Mesh(new THREE.CylinderGeometry(60, 60, 1, 48), ctx.art.material('snow', { tileSize: 4 }));
  ground.position.y = -0.5;
  ground.receiveShadow = true;
  ctx.root.add(ground);
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.5, radius + 0.5, 0.08, 48), ctx.art.material('packed-snow', { tileSize: 3 }));
  plaza.position.y = 0.0;
  plaza.receiveShadow = true;
  ctx.root.add(plaza);
  ctx.physics.addStatic(R.ColliderDesc.cuboid(60, 0.5, 60), { position: new THREE.Vector3(0, -0.46, 0) });

  // Invisible ring wall.
  const n = 24;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a);
    ctx.physics.addStatic(R.ColliderDesc.cuboid(0.3, 3, (Math.PI * (radius + 0.5)) / n + 0.1), {
      position: new THREE.Vector3(Math.cos(a) * (radius + 0.8), 2.5, Math.sin(a) * (radius + 0.8)),
      quaternion: q,
    });
  }

  // Big tree in the middle back.
  const tree = await place(ctx, 'pine-tree-snowy', 0, -7.5, { scale: 2.6 });
  tree.name = 'square-tree';
  ctx.physics.addStatic(R.ColliderDesc.cylinder(2, 1.4), { position: new THREE.Vector3(0, 2, -7.5) });
  const star = await place(ctx, 'star', 0, -7.5, { y: 8.6, scale: 2 });
  star.name = 'square-star';

  for (const side of [-1, 1]) {
    batch('red-cabin', side * 11, -11, -side * 0.55, 1.12, 0);
    batch('present-stack', side * 2.35, -5.9, -side * 0.45);
    batch('lantern', side * 3.2, -5.35, -side * 0.3, 1.45);
    batch('julenek', side * 7.7, -3, -side * 0.45, 1.2);
    batch('lamp-post', side * 6.5, -3.5, 0, 1.4);
    batch('lamp-post', side * 10, 3.5);
    // Run two strings from the tall lamps into the boughs, with a paper star at each dip.
    batch('flag-garland', side * 3.65, -4.5, -side * 0.34, 1.51, 2.75);
    batch('paper-star', side * 3.65, -4.5, -side * 0.2, 1.45, 2.11);
    for (const [x, z] of [[6.5, -3.5], [10, 3.5], [7.7, -3]]) {
      ctx.physics.addStatic(R.ColliderDesc.cylinder(1.5, 0.15), { position: new THREE.Vector3(side * x, 1.5, z) });
    }
  }
  await Promise.all([
    place(ctx, 'present', 1.2, -5.2, { rotY: 0.4 }),
    place(ctx, 'snowman', 8.8, -2.5, { rotY: -0.5 }),
    place(ctx, 'kicksled', -8.3, -0.2, { rotY: 1.08, scale: 1.4, y: 0.04 }),
  ]);
  ctx.physics.addStatic(R.ColliderDesc.cylinder(0.8, 0.6), { position: new THREE.Vector3(8.8, 0.8, -2.5) });
  ctx.physics.addStatic(R.ColliderDesc.cuboid(0.4, 0.55, 1.15), {
    position: new THREE.Vector3(-8.3, 0.55, -0.2),
    quaternion: new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, 1.08),
  });

  // Forest ring outside the square.
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + Math.sin(i * 7.1) * 0.08;
    if (Math.sin(a) > 0.55) continue; // keep the front (camera side) open
    const r = 17 + ((i * 37) % 7);
    batch(i % 3 ? 'pine-tree-snowy' : 'pine-tree', Math.cos(a) * r, Math.sin(a) * r, i, 1.4 + ((i * 13) % 5) * 0.15, 0);
  }
  const batches = await Promise.all([...placements].map(async ([name, transforms]) => {
    const group = await ctx.art.propInstanced(name, transforms);
    // Distant backdrops and hanging decorations don't need a second pass.
    if (name !== 'lamp-post' && name !== 'present-stack' && name !== 'julenek') {
      group.traverse(o => { o.castShadow = false; });
    }
    return group;
  }));
  ctx.root.add(...batches);
  return () => {
    for (const group of batches) group.traverse(o => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
  };
}

function rowSpawns(count: number, z0: number, spacing = 1.5, perRow = 6): SpawnPoint[] {
  const out: SpawnPoint[] = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / perRow);
    // Stable centre-out slots: live joins get the same positions as a room snapshot.
    const col = i % perRow;
    const x = (Math.floor(col / 2) + 0.5) * (col % 2 ? 1 : -1) * spacing;
    out.push({ position: new THREE.Vector3(x - 1.25 + row * 0.65, 0.05, z0 - row * 2.8), yaw: FACE_CAMERA });
  }
  return out;
}

export const PODIUM_CAMERA = { position: new THREE.Vector3(0, 3.25, 10.8), lookAt: new THREE.Vector3(1.25, 1.6, -1.2) };
export const LOBBY_CAMERA = { position: new THREE.Vector3(0, 5.3, 12.8), lookAt: new THREE.Vector3(0, 1.1, -1) };

export const lobbyStage: RoundDefinition = {
  id: 'lobby',
  title: 'Lobby',
  kind: 'race',
  tagline: '',
  howTo: '',
  environment: 'lobby',
  timeLimitSec: 1e9,
  async create(ctx): Promise<RoundInstance> {
    const dispose = await buildSquare(ctx);
    const star = ctx.root.getObjectByName('square-star');
    return {
      getSpawnPoints: (count) => rowSpawns(count, 1.4, 1.8),
      camera: { mode: 'fixed', position: LOBBY_CAMERA.position, lookAt: LOBBY_CAMERA.lookAt, fov: 50 },
      killY: -10,
      botTarget: () => null,
      fixedUpdate() {},
      update(_dt, t) {
        if (star) star.rotation.y = t * 0.6;
      },
      dispose,
    };
  },
};

/** Podium: players must be passed in ranked order (1st, 2nd, 3rd, rest…). */
export function podiumStage(): RoundDefinition {
  return {
    id: 'podium',
    title: 'Podium',
    kind: 'race',
    tagline: '',
    howTo: '',
    environment: 'lobby',
    timeLimitSec: 1e9,
    async create(ctx): Promise<RoundInstance> {
      const dispose = await buildSquare(ctx);
      const R = ctx.RAPIER;
      const blocks: { x: number; h: number; mat: 'gold' | 'metal' | 'gingerbread'; label: string }[] = [
        { x: 0, h: 1.3, mat: 'gold', label: '1' },
        { x: -2.3, h: 0.9, mat: 'metal', label: '2' },
        { x: 2.3, h: 0.55, mat: 'gingerbread', label: '3' },
      ];
      const z = -1.2;
      for (const b of blocks) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(2.1, b.h, 2), ctx.art.material(b.mat));
        m.position.set(b.x, b.h / 2, z);
        m.castShadow = m.receiveShadow = true;
        ctx.root.add(m);
        ctx.physics.addStatic(R.ColliderDesc.cuboid(1.05, b.h / 2, 1), { position: m.position.clone() });
        // Number plate.
        const c = document.createElement('canvas');
        c.width = c.height = 128;
        const g = c.getContext('2d')!;
        g.fillStyle = '#fff8ee';
        g.beginPath();
        g.arc(64, 64, 58, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#b3261e';
        g.font = 'bold 84px Fredoka Variable, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(b.label, 64, 70);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        const plate = new THREE.Mesh(new THREE.CircleGeometry(0.42, 32), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
        plate.position.set(b.x, b.h / 2, z + 1.01);
        if (b.h < 0.9) plate.scale.setScalar(b.h / 0.9);
        ctx.root.add(plate);
      }
      const spots: SpawnPoint[] = blocks.map((b) => ({ position: new THREE.Vector3(b.x, b.h + 0.02, z), yaw: FACE_CAMERA }));
      // Leave the rightmost 39vh for the results column even at a full table.
      const extra = Math.max(0, ctx.players.length - 8);
      const position = PODIUM_CAMERA.position.clone();
      const lookAt = PODIUM_CAMERA.lookAt.clone();
      position.z += extra * 0.8;
      lookAt.x += extra * 0.16;
      return {
        getSpawnPoints(count) {
          // Visit consecutive neighbours on each side, crossing the stage only once
          // before the medals. Leave the extra slot on the left, clear of the score list.
          const rest: SpawnPoint[] = [];
          const rightCount = Math.floor((count - 3) / 2);
          for (let i = 0; i < count - 3; i++) {
            const side = i < rightCount ? 1 : -1;
            const k = i < rightCount ? rightCount - 1 - i : i - rightCount;
            const x = side * (4 + k * 1.02);
            rest.push({ position: new THREE.Vector3(x, 0.05, -0.6 - k * 0.45), yaw: FACE_CAMERA - side * 0.35 });
          }
          return [...spots, ...rest].slice(0, count);
        },
        camera: { mode: 'fixed', position, lookAt, fov: 45 },
        killY: -10,
        fixedUpdate() {},
        dispose,
      };
    },
  };
}
