// Sandbox: a short test race that exercises every physics helper. Not in the show order —
// open tv.html?round=sandbox&bots=8&offline=1. Also stands in for missing show rounds.
//
// Course (runs toward -Z):
//   start pad → ramp up (hull collider) → deck with deep snow (sticky) → 3 m gap → spinning
//   candy bar (kinematic + hit) → checkpoint → ice rink with bumpers (bouncy walls) →
//   moving platform over a pit → conveyor pushing back → bounce pad over a wall → finish arch.
import * as THREE from 'three';
import { chaseSandbox } from './chase';
import type { MaterialName } from '../../art/types';
import type { PlayerHandle, RoundContext, RoundDefinition, RoundInstance, SpawnPoint } from '../types';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function build(ctx: RoundContext, kind: RoundDefinition['kind']): RoundInstance {
  const R = ctx.RAPIER;
  const { physics, art, root } = ctx;

  /** Box with its TOP face at `top`, centred on x/z. Adds a static collider. */
  const deck = (w: number, d: number, x: number, z: number, top: number, mat: MaterialName, h = 1, tile = 2) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), art.material(mat, { tileSize: tile }));
    m.position.set(x, top - h / 2, z);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
    const c = physics.addStatic(R.ColliderDesc.cuboid(w / 2, h / 2, d / 2), { position: m.position });
    return { mesh: m, collider: c };
  };
  /** Candy-cane side rail along z. */
  const rail = (x: number, z0: number, z1: number, top: number) => {
    const len = Math.abs(z1 - z0);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, len, 10), art.material('candy-stripe'));
    m.rotation.x = Math.PI / 2;
    m.position.set(x, top + 0.55, (z0 + z1) / 2);
    m.castShadow = true;
    root.add(m);
    physics.addStatic(R.ColliderDesc.cuboid(0.15, 0.6, len / 2), { position: V(x, top + 0.3, (z0 + z1) / 2) });
  };

  // ---- start pad -----------------------------------------------------------------------
  deck(14, 14, 0, -3, 0, 'packed-snow', 1.2, 3);
  rail(-7, 4, -10, 0);
  rail(7, 4, -10, 0);
  physics.addStatic(R.ColliderDesc.cuboid(7, 1, 0.2), { position: V(0, 0.8, 4.1) }); // back wall (invisible)

  // ---- ramp (hull collider from mesh) -------------------------------------------------------
  const rampLen = Math.hypot(6, 2);
  const ramp = new THREE.Mesh(new THREE.BoxGeometry(10, 0.6, rampLen), art.material('icing', { tileSize: 2 }));
  ramp.rotation.x = Math.atan2(2, 6);
  ramp.position.set(0, 1 - 0.3 * Math.cos(ramp.rotation.x), -13);
  ramp.castShadow = ramp.receiveShadow = true;
  root.add(ramp);
  physics.addStaticFromMesh(ramp, 'hull');

  // ---- deck A with deep snow (sticky) ------------------------------------------------------------
  deck(10, 5, 0, -18.5, 2, 'wood', 1, 2);
  const snowPatch = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.25, 4.6), art.material('snow', { tileSize: 2 }));
  snowPatch.position.set(-2.6, 2.05, -18.5);
  snowPatch.receiveShadow = true;
  root.add(snowPatch);
  const sticky = physics.addStatic(R.ColliderDesc.cuboid(2.3, 0.125, 2.3), { position: snowPatch.position });
  physics.setSurface(sticky, { type: 'sticky' });

  // ---- 3 m gap, then deck B with the spinning bar ------------------------------------------------
  deck(12, 11, 0, -29.5, 2, 'gingerbread', 1, 2);
  rail(-6, -24, -35, 2);
  rail(6, -24, -35, 2);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, 1.1, 16), art.material('gold'));
  hub.position.set(0, 2.55, -29.5);
  hub.castShadow = true;
  root.add(hub);
  physics.addStatic(R.ColliderDesc.cylinder(0.55, 0.5), { position: hub.position });
  const spinner = new THREE.Group();
  spinner.position.set(0, 2.5, -29.5);
  root.add(spinner);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 10.6, 14), art.material('candy-stripe'));
  bar.rotation.z = Math.PI / 2;
  bar.castShadow = true;
  spinner.add(bar);
  const spin = physics.addKinematic(spinner, [R.ColliderDesc.cuboid(5.3, 0.2, 0.2)]);
  const SPIN = 1.7; // rad/s
  physics.onPlayerContact(spin.body.collider(0), (p) => {
    const rx = p.position.x - spinner.position.x;
    const rz = p.position.z - spinner.position.z;
    const t = V(SPIN * rz, 0, -SPIN * rx).normalize().multiplyScalar(8);
    t.y = 5;
    physics.hit(p, t, 1.0);
    ctx.fx.shake(0.25, 0.25);
    ctx.audio.play('whoosh', { volume: 0.7 });
  });

  // ---- checkpoint -------------------------------------------------------------------------------
  const cpZ = -34;
  const reached = new Set<PlayerHandle>();
  physics.addSensor(R.ColliderDesc.cuboid(6, 1.5, 0.4), V(0, 3.5, cpZ), {
    onEnter(p) {
      p.setCheckpoint(V(THREE.MathUtils.clamp(p.position.x, -4, 4), 2.05, cpZ - 1), 0);
      if (reached.has(p)) return;
      reached.add(p);
      ctx.audio.play('checkpoint', { volume: 0.6 });
      ctx.fx.floatText(p, 'Checkpoint!', '#7cf');
    },
  });
  const flag = new THREE.Mesh(new THREE.BoxGeometry(12, 0.15, 0.4), art.material('glow-cold'));
  flag.position.set(0, 2.08, cpZ);
  root.add(flag);

  // ---- ice rink with bumpers --------------------------------------------------------------------
  deck(10, 8, 0, -39, 2, 'packed-snow', 1, 2);
  const ice = new THREE.Mesh(new THREE.BoxGeometry(9, 0.1, 6.6), art.material('ice', { tileSize: 3 }));
  ice.position.set(0, 2.03, -39);
  ice.receiveShadow = true;
  root.add(ice);
  const iceC = physics.addStatic(R.ColliderDesc.cuboid(4.5, 0.05, 3.3), { position: ice.position });
  physics.setSurface(iceC, { type: 'ice' });
  rail(-5, -35, -43, 2);
  rail(5, -35, -43, 2);
  for (const x of [-2.4, 2.4]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 1.0, 20), art.material('red-plastic'));
    b.position.set(x, 2.55, x < 0 ? -38 : -40.5);
    b.castShadow = true;
    root.add(b);
    const c = physics.addStatic(R.ColliderDesc.cylinder(0.5, 0.58), { position: b.position });
    physics.setSurface(c, { type: 'bouncy', strength: 9 });
  }

  // ---- moving platform over a 7 m pit ---------------------------------------------------------------
  const plat = new THREE.Mesh(new THREE.BoxGeometry(6, 0.5, 3.5), art.material('wood', { tileSize: 1.5 }));
  plat.castShadow = plat.receiveShadow = true;
  plat.position.set(0, 1.75, -46.5);
  root.add(plat);
  physics.addKinematic(plat, [R.ColliderDesc.cuboid(3, 0.25, 1.75)]);

  // ---- conveyor deck (pushes back toward the start) -------------------------------------------------
  deck(8, 12, 0, -56, 2, 'wood', 1, 2);
  const belt = new THREE.Mesh(new THREE.BoxGeometry(7, 0.12, 8), art.material('rubber'));
  belt.position.set(0, 2.06, -55);
  belt.receiveShadow = true;
  root.add(belt);
  const beltC = physics.addStatic(R.ColliderDesc.cuboid(3.5, 0.06, 4), { position: belt.position });
  physics.setSurface(beltC, { type: 'conveyor', velocity: V(0, 0, 3) });
  const SLATS = 14;
  const slats = new THREE.InstancedMesh(new THREE.BoxGeometry(6.8, 0.05, 0.18), art.material('metal'), SLATS);
  slats.receiveShadow = true;
  root.add(slats);
  rail(-4, -50, -62, 2);
  rail(4, -50, -62, 2);

  // ---- bounce pad + wall + upper deck with the finish ---------------------------------------------
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.3, 0.16, 24), art.material('red-plastic'));
  pad.position.set(0, 2.04, -60.6);
  root.add(pad);
  const padC = physics.addStatic(R.ColliderDesc.cylinder(0.08, 1.2), { position: pad.position });
  physics.setSurface(padC, { type: 'bouncy', strength: 13 });
  deck(10, 11, 0, -67.5, 5, 'gingerbread', 4, 2);

  const finishZ = -70.5;
  for (const x of [-4.2, 4.2]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 4, 12), art.material('candy-stripe'));
    post.position.set(x, 7, finishZ);
    post.castShadow = true;
    root.add(post);
    physics.addStatic(R.ColliderDesc.cylinder(2, 0.22), { position: post.position });
  }
  const banner = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.8, 0.2), art.material('felt-red'));
  banner.position.set(0, 9, finishZ);
  banner.castShadow = true;
  root.add(banner);
  const goalLine = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.05, 0.6), art.material('gold'));
  goalLine.position.set(0, 5.03, finishZ);
  root.add(goalLine);
  physics.addSensor(R.ColliderDesc.cuboid(4.2, 2, 0.5), V(0, 6.5, finishZ - 0.4), {
    onEnter: (p) => {
      // When the show has no installed rounds, this test track exercises all
      // four plugin kinds. On the survival course reaching safety ends play.
      if (kind === 'survival') ctx.endRound();
      else {
        if (p.team && p.status === 'playing') {
          ctx.addScore(p.team, 1);
          ctx.addScore(p, 1);
        }
        ctx.finish(p);
      }
      art.effects.confetti(ctx.scene, p.position.clone().setY(p.position.y + 1.5));
    },
  });

  // ---- grabbable presents on the start pad ------------------------------------------------------------
  const colors = ['#d7263d', '#2a9d8f', '#ffcf4a'];
  colors.forEach((c, i) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), art.giftWrap(c, '#fff'));
    box.castShadow = true;
    box.position.set(i % 2 ? 5.6 : -5.6, 0.6 + i * 0.6, -1 - i);
    root.add(box);
    const body = physics.addDynamic(box, [R.ColliderDesc.cuboid(0.25, 0.25, 0.25).setFriction(0.8)], { mass: 3 });
    physics.addGrabbable({ object: box, body, radius: 1.3 });
  });

  // ---- scenery (props) -------------------------------------------------------------------------------
  const scenery: [Parameters<typeof art.prop>[0], number, number, number, number][] = [
    ['pine-tree-snowy', -9.5, -2, 0, 1.6],
    ['pine-tree-snowy', 9.5, -6, 0, 1.4],
    ['pine-tree', -9, -9, 0, 1.2],
    ['lamp-post', -6.4, 3.2, 0, 1],
    ['lamp-post', 6.4, 3.2, 0, 1],
    ['present-stack', 5.5, 2.6, 0, 1],
    ['snowman', -8.2, 3.8, 0, 1],
    ['candy-cane', -4.6, -20.3, 2, 1],
    ['candy-cane', 4.6, -20.3, 2, 1],
    ['pine-tree-snowy', -8, -30, -1, 1.5],
    ['pine-tree-snowy', 8.5, -44, -1, 1.7],
    ['nutcracker', 4.2, -65, 5, 1],
    ['nutcracker', -4.2, -65, 5, 1],
  ];
  for (const [name, x, z, y, s] of scenery) {
    art
      .prop(name)
      .then((o) => {
        o.position.set(x, y, z);
        o.scale.setScalar(s);
        o.traverse((m) => {
          if ((m as THREE.Mesh).isMesh) m.castShadow = true;
        });
        root.add(o);
      })
      .catch(() => {});
  }
  // Far-below snowfield so falls read as falls.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), art.material('snow', { tileSize: 6 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -12, -40);
  floor.receiveShadow = true;
  root.add(floor);

  const slatM = new THREE.Matrix4();
  const updateSlats = (t: number) => {
    for (let i = 0; i < SLATS; i++) {
      const z = -59 + ((((i / SLATS) * 8 + t * 3) % 8) + 8) % 8;
      slatM.makeTranslation(0, 2.13, z);
      slats.setMatrixAt(i, slatM);
    }
    slats.instanceMatrix.needsUpdate = true;
  };
  updateSlats(0);

  return {
    getSpawnPoints(count: number): SpawnPoint[] {
      const pts: SpawnPoint[] = [];
      for (let i = 0; i < count; i++) {
        const row = Math.floor(i / 4);
        const col = i % 4;
        pts.push({ position: V(-3.6 + col * 2.4 + (row % 2) * 0.6, 0.02, 0.5 + row * 1.6), yaw: 0 });
      }
      return pts;
    },
    camera: {
      mode: 'rail',
      rail: [V(0, 0.5, 3), V(0, 0.5, -8), V(0, 2.5, -18), V(0, 2.5, -45), V(0, 2.5, -58), V(0, 5.5, -64), V(0, 5.5, -72)],
      offset: V(0, 8, -12),
      lead: 3.5,
    },
    killY: -6,
    botPath: [
      V(0, 0, -5),
      V(0, 0, -9.5),
      V(1, 2, -17),
      V(1.5, 2, -20.6),
      V(1.5, 2, -25.5),
      V(3.2, 2, -28),
      V(3, 2, -33),
      V(0.5, 2, -36),
      V(0, 2, -42.6),
      V(0, 2, -46.5),
      V(0, 2, -50.8),
      V(0, 2, -59),
      V(0, 2.1, -60.6),
      V(0, 5, -64.5),
      V(0, 5, -71.5),
    ],
    introFlyover: [V(14, 16, -80), V(-10, 11, -55), V(9, 8, -30), V(-4, 8, -18), V(0, 7, -11)],
    fixedUpdate(dt, time) {
      spinner.rotation.y += SPIN * dt;
      plat.position.z = -46.5 + Math.sin(time * 1.1) * 1.4;
    },
    update(_dt, time) {
      updateSlats(time);
    },
    dispose() {},
  };
}

const sandbox: RoundDefinition = {
  id: 'sandbox',
  title: 'Sandbox Sprint',
  kind: 'race',
  tagline: 'A tiny test course with a bit of everything.',
  howTo: 'Pull DOWN to race toward the TV! JUMP the spinning bar, slide across the ice, ride the platform and hit the bounce pad.',
  environment: 'snowy-day',
  timeLimitSec: 90,
  create(ctx) { return build(ctx, this.kind); },
};

const chase = new URLSearchParams(globalThis.location?.search).get('chase');
export default chase === '1' ? chaseSandbox : chase === 'final' ? { ...chaseSandbox, kind: 'final' as const } : sandbox;
