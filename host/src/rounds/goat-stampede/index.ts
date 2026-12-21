import * as THREE from 'three';
import type { PlayerHandle, RoundContext, RoundDefinition, RoundInstance, SpawnPoint } from '../types';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const HALF = 9;
const MAX_GOATS = 24;
type Goat = { x: number; z: number; dx: number; dz: number; lane: number; big: boolean; delay: number; size: number; hit: Set<string> };
type Wave = { goats: Goat[]; axis: 'x' | 'z'; gap: number; start: number; zigzag: boolean };

function build(ctx: RoundContext): RoundInstance {
  const { root, physics, RAPIER: R, art } = ctx;
  const owned: THREE.Material[] = [];
  const material = (color: string, emissive = '#000000') => {
    const m = new THREE.MeshStandardMaterial({ color, emissive, roughness: 0.85 });
    owned.push(m); return m;
  };
  const snow = art.material('snow');
  const packedSnow = art.material('packed-snow');
  const cliff = material('#657784');
  const straw = material('#dfb75d');
  const darkStraw = material('#ac813c');
  const red = material('#b32432');
  const gold = material('#f7cc63', '#63410a');
  const warning = new THREE.MeshBasicMaterial({ color: '#ffb64f', transparent: true, opacity: 0.55, depthWrite: false });
  owned.push(warning);
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, position: THREE.Vector3) => {
    const m = new THREE.Mesh(geo, mat); m.position.copy(position); m.receiveShadow = true; root.add(m); return m;
  };
  // The collision floor stays level while overlapping snow caps soften the broken rim.
  mesh(new THREE.BoxGeometry(14, 4.4, 14), cliff, v(0, -2.2, 0));
  mesh(new THREE.BoxGeometry(14.15, 0.14, 14.15), snow, v(0, 0.03, 0));
  const crags = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), cliff, 28);
  const crag = new THREE.Object3D();
  for (let i = 0; i < 28; i++) {
    const side = Math.floor(i / 7), along = (i % 7 - 3) * 2;
    crag.position.set(side < 2 ? (side ? 7 : -7) : along, -2.3, side < 2 ? along : (side === 2 ? -7 : 7));
    crag.rotation.set(ctx.rng(), ctx.rng() * 3, ctx.rng()); crag.scale.set(1.15, 2.5, 1.15);
    crag.updateMatrix(); crags.setMatrixAt(i, crag.matrix);
  }
  root.add(crags);
  physics.addStatic(R.ColliderDesc.cuboid(7, 2.2, 7), { position: v(0, -2.2, 0) });
  const slabs: { object: THREE.Object3D; x: number; z: number; at: number }[] = [];
  const rockGeo = new THREE.CylinderGeometry(1.43, 1.17, 4.4, 7);
  const capGeo = new THREE.SphereGeometry(1, 9, 6);
  for (let x = -8; x <= 8; x += 2) for (let z = -8; z <= 8; z += 2) {
    if (Math.abs(x) < 8 && Math.abs(z) < 8) continue;
    const g = new THREE.Group(); g.position.set(x, -2.2, z);
    const base = new THREE.Mesh(rockGeo, cliff); base.rotation.y = ctx.rng(); base.receiveShadow = true; g.add(base);
    const cap = new THREE.Mesh(capGeo, snow); cap.position.y = 2.2; cap.scale.set(1.48, 0.19, 1.48); cap.receiveShadow = true; g.add(cap);
    root.add(g); physics.addKinematic(g, [R.ColliderDesc.cuboid(1, 2.2, 1)]);
    slabs.push({ object: g, x, z, at: 30 + ctx.rng() * 25 });
  }
  // Low-contrast wind-scoured patches avoid a featureless white playing surface.
  const patches = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 10), packedSnow, 20);
  const patch = new THREE.Object3D();
  for (let i = 0; i < 20; i++) {
    patch.position.set((ctx.rng() - 0.5) * 13, 0.11, (ctx.rng() - 0.5) * 13);
    patch.rotation.set(-Math.PI / 2, 0, ctx.rng() * Math.PI);
    patch.scale.set(0.35 + ctx.rng() * 1.1, 0.15 + ctx.rng() * 0.45, 1);
    patch.updateMatrix(); patches.setMatrixAt(i, patch.matrix);
  }
  root.add(patches);
  // A single instance per goat part keeps the herd affordable even during crossing waves.
  const parts: { inst: THREE.InstancedMesh; pos: THREE.Vector3; scale: THREE.Vector3; leg?: number }[] = [];
  const part = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: THREE.Vector3, scale: THREE.Vector3, leg?: number) => {
    const inst = new THREE.InstancedMesh(geo, mat, MAX_GOATS); inst.frustumCulled = false; inst.castShadow = false; root.add(inst);
    parts.push({ inst, pos, scale, leg });
  };
  part(new THREE.SphereGeometry(1, 8, 6), straw, v(0, 0.85, 0), v(0.78, 0.47, 0.38));
  part(new THREE.SphereGeometry(1, 8, 6), straw, v(0.69, 1.1, 0), v(0.35, 0.34, 0.3));
  part(new THREE.BoxGeometry(1, 1, 1), red, v(0, 0.86, 0), v(0.16, 0.88, 0.79));
  part(new THREE.SphereGeometry(1, 6, 5), gold, v(0.55, 0.71, 0), v(0.13, 0.13, 0.13));
  for (const x of [-0.46, 0.46]) for (const z of [-0.25, 0.25])
    part(new THREE.CylinderGeometry(0.09, 0.075, 1, 5), darkStraw, v(x, 0.35, z), v(1, 0.65, 1), (x + z) * 4);
  for (const z of [-0.19, 0.19]) part(new THREE.ConeGeometry(0.1, 0.55, 6), darkStraw, v(0.7, 1.52, z), v(1, 1, 1));
  const dust = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), snow, MAX_GOATS * 2);
  dust.frustumCulled = false; root.add(dust);
  const temp = new THREE.Object3D();
  const hide = new THREE.Matrix4().makeScale(0, 0, 0);
  const markers: THREE.Group[] = [];
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Group();
    const line = new THREE.Mesh(new THREE.PlaneGeometry(15, 0.32), warning); line.rotation.x = -Math.PI / 2; m.add(line);
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.1, 3), warning);
    arrow.rotation.z = -Math.PI / 2; arrow.position.x = 5.5; m.add(arrow);
    m.position.y = 0.18; m.visible = false; root.add(m); markers.push(m);
  }
  let disposed = false;
  const prop = (name: Parameters<typeof art.prop>[0], x: number, z: number, scale = 1, y = 0) => {
    void art.prop(name).then(o => { if (disposed) return; o.position.set(x, y, z); o.scale.setScalar(scale); root.add(o); }).catch(() => {});
  };
  prop('stabbur', -27, -20, 1.15, -2); prop('red-cabin', 27, -20, 1.1, -2);
  prop('birch-tree', -11, -10, 0.8, -1); prop('pine-tree-snowy', 11, -11, 0.8, -1);
  prop('rock-snowy', -10, -7, 1, -2); prop('rock-snowy', 10, -7, 1, -2);
  prop('fence', -7, -10, 0.7, -0.8); prop('fence', 7, -10, 0.7, -0.8);
  const flagger = new THREE.Group(); flagger.position.set(0, 0, -10.3); root.add(flagger);
  void art.prop('nisse').then(o => { if (!disposed) { o.position.y = 0.65; flagger.add(o); } }).catch(() => {});
  const flag = new THREE.Group(); flag.position.set(0.45, 1.3, 0); flagger.add(flag);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.8, 5), darkStraw); pole.position.y = 0.7; flag.add(pole);
  const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.42, 0.04), red); cloth.position.set(0.32, 1.35, 0); flag.add(cloth);
  let waves: Wave[] = [];
  let nextWave = 4.5;
  let number = 0;
  let now = 0;
  let started = false;
  let slideAnnounced = false;
  const createWave = (axis: 'x' | 'z', start: number, zigzag: boolean, big: boolean): Wave => {
    const dir = ctx.rng() < 0.5 ? 1 : -1;
    const gap = [-5, -2.5, 0, 2.5, 5][Math.floor(ctx.rng() * 5)];
    const goats: Goat[] = [];
    for (let lane = -7.5; lane <= 7.5; lane += 2.5) {
      if (Math.abs(lane - gap) < 1.5) continue;
      goats.push({ x: axis === 'x' ? -dir * 12 : lane, z: axis === 'z' ? -dir * 12 : lane, dx: axis === 'x' ? dir : 0, dz: axis === 'z' ? dir : 0, lane: lane + (ctx.rng() - 0.5) * 0.55, big: big && goats.length === 0, delay: ctx.rng() * 0.65, size: 0.85 + ctx.rng() * 0.3, hit: new Set() });
    }
    return { goats, axis, gap, start, zigzag };
  };
  const launch = (time: number) => {
    number++;
    const axis = number % 2 ? 'x' : 'z';
    waves.push(createWave(axis, time + 1.15, time >= 35, time >= 47 && number % 3 === 0));
    if (time >= 18 && number % 2 === 0) waves.push(createWave(axis === 'x' ? 'z' : 'x', time + 1.8, time >= 35, false));
    ctx.audio.play('jingle', { volume: 0.7, rate: 1.25 });
    ctx.fx.announce(time < 10 ? 'WATCH THE HERD — FIND THE GAP!' : 'INCOMING HERD!', 1.3);
    nextWave = time + (time < 20 ? 5 : time < 45 ? 4.5 : 4);
  };
  function renderGoats(time: number) {
    const goats = waves.flatMap(w => w.start <= time ? w.goats : []).slice(0, MAX_GOATS);
    for (let i = 0; i < MAX_GOATS * 2; i++) {
      const g = goats[Math.floor(i / 2)];
      if (!g) { dust.setMatrixAt(i, hide); continue; }
      const behind = 0.9 + (i % 2) * 0.7;
      temp.position.set(g.x - g.dx * behind, 0.18 + (i % 2) * 0.13, g.z - g.dz * behind);
      temp.rotation.set(0, 0, 0); temp.scale.setScalar(0.23 + (i % 2) * 0.16);
      temp.updateMatrix(); dust.setMatrixAt(i, temp.matrix);
    }
    dust.instanceMatrix.needsUpdate = true;
    for (const p of parts) {
      for (let i = 0; i < MAX_GOATS; i++) {
        const g = goats[i]; if (!g) { p.inst.setMatrixAt(i, hide); continue; }
        const s = (g.big ? 1.6 : 1) * g.size;
        const angle = Math.atan2(-g.dz, g.dx);
        const local = p.pos.clone();
        if (p.leg !== undefined) local.x += Math.sin(time * 16 + p.leg + g.delay * 12) * 0.13;
        local.multiplyScalar(s).applyAxisAngle(v(0, 1, 0), angle);
        temp.position.set(g.x + local.x, local.y + Math.abs(Math.sin(time * 10 + i)) * 0.12, g.z + local.z);
        temp.rotation.set(0, angle, p.leg === undefined ? Math.sin(time * 10 + i) * (p.pos.x > 0.6 ? 0.2 : 0.06) : Math.sin(time * 16 + p.leg + g.delay * 12) * 0.35);
        temp.scale.copy(p.scale).multiplyScalar(s); temp.updateMatrix(); p.inst.setMatrixAt(i, temp.matrix);
      }
      p.inst.instanceMatrix.needsUpdate = true;
    }
  }
  renderGoats(0);
  return {
    camera: { mode: 'fixed', position: v(0, 19, 25), lookAt: v(0, 0, 0), fov: 38 },
    killY: -5,
    getSpawnPoints(count: number): SpawnPoint[] { return Array.from({ length: count }, (_, i) => ({ position: v((i % 4 - 1.5) * 2, 0.2, (Math.floor(i / 4) - 1) * 2), yaw: Math.PI })); },
    botTarget(p: PlayerHandle) {
      // Give each bot its own roaming position; reacting to the exact gap made
      // the entire herd of bots stack in a single perfectly safe spot.
      const index = Math.max(0, ctx.players.indexOf(p));
      const angle = index * Math.PI * 2 / Math.max(1, ctx.players.length) + Math.floor(now / 8) * 0.7;
      const home = v(Math.cos(angle) * 4.2, 0, Math.sin(angle) * 4.2);
      const imminent = waves.find(w => now < w.start && w.start - now < 0.8);
      if (!imminent || index % 3 === 0) return home;
      const gap = THREE.MathUtils.clamp(imminent.gap + (index % 3 - 1) * 0.85, -6, 6);
      return imminent.axis === 'x' ? v(home.x, 0, gap) : v(gap, 0, home.z);
    },
    start() { started = true; },
    fixedUpdate(_dt, time) {
      now = time; if (!started) return;
      if (time >= nextWave) launch(time);
      if (time >= 30 && !slideAnnounced) { slideAnnounced = true; ctx.fx.announce('SNOW SLIDES! THE EDGE IS FALLING!', 2.5); ctx.audio.play('crack', { volume: 0.6 }); }
      for (const slab of slabs) if (time > slab.at) {
        const t = Math.min(1, (time - slab.at) / 2.5);
        slab.object.position.set(slab.x + Math.sign(slab.x) * t * 2, -2.2 - t * 6, slab.z + Math.sign(slab.z) * t * 2);
      }
      for (const w of waves) {
        if (time < w.start) continue;
        for (const g of w.goats) {
          const travel = Math.max(0, time - w.start - g.delay) * 10;
          const sideways = w.zigzag ? Math.sin((time - w.start) * 2.1 + g.lane * 0.35) * 0.55 : 0;
          g.x = w.axis === 'x' ? g.dx * (-12 + travel) : g.lane + sideways;
          g.z = w.axis === 'z' ? g.dz * (-12 + travel) : g.lane + sideways;
          for (const p of ctx.players) {
            if (p.status !== 'playing' || g.hit.has(p.id) || p.position.y > (g.big ? 1.35 : 0.9) || (g.big && p.motor === 'diving')) continue;
            const radius = g.big ? 1.45 : 0.95;
            if (Math.hypot(p.position.x - g.x, p.position.z - g.z) < radius) {
              g.hit.add(p.id); const outward = v(p.position.x, 0, p.position.z).normalize();
              physics.hit(p, v(g.dx * 11 + outward.x * 5, 4.5, g.dz * 11 + outward.z * 5), 1.1);
              ctx.audio.play('bonk', { volume: 0.35 }); ctx.fx.haptic(p, [50, 30, 70]);
            }
          }
        }
      }
      waves = waves.filter(w => time < w.start + 3.2);
      const upcoming = waves.filter(w => time < w.start).slice(0, 2);
      markers.forEach((m, i) => {
        const w = upcoming[Math.floor(i / 7)]; const g = w?.goats[i % 7]; m.visible = !!g;
        if (w && g) { m.position.x = w.axis === 'z' ? g.lane : 0; m.position.z = w.axis === 'x' ? g.lane : 0; m.rotation.y = Math.atan2(-g.dz, g.dx); }
      });
      flag.rotation.z = upcoming.length ? Math.sin(time * 17) * 0.65 : 0.2;
      if (upcoming[0]) flagger.rotation.y = Math.atan2(-upcoming[0].goats[0].dx, -upcoming[0].goats[0].dz);
    },
    update(_dt, time) { renderGoats(time); },
    dispose() { disposed = true; for (const m of owned) m.dispose(); },
  };
}

const round: RoundDefinition = {
  id: 'goat-stampede', title: 'Julebukk Stampede', kind: 'survival',
  tagline: 'Straw goats are charging across the mountain farm!',
  howTo: 'Find the gaps in the herds, dodge the goats and stay on the snowy plateau!',
  environment: 'mountain-farm', props: ['stabbur', 'red-cabin', 'birch-tree', 'pine-tree-snowy', 'rock-snowy', 'fence', 'nisse'],
  timeLimitSec: 90, survivorsToWin: () => 1, create: build,
};
export default round;
