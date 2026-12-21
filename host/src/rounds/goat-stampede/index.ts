import * as THREE from 'three';
import type { PlayerHandle, RoundContext, RoundDefinition, RoundInstance, SpawnPoint } from '../types';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bakeProps } from './util';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const HALF = 9;
const MAX_GOATS = 24;
type Goat = { x: number; z: number; dx: number; dz: number; lane: number; big: boolean; delay: number; size: number; hit: Set<string> };
type Wave = { goats: Goat[]; axis: 'x' | 'z'; gap: number; start: number; zigzag: boolean; charged: boolean };

async function build(ctx: RoundContext): Promise<RoundInstance> {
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
  // Rim slabs: invisible kinematic dummies carry the physics; two InstancedMeshes draw them.
  const slabs: { object: THREE.Object3D; x: number; z: number; at: number; yaw: number; capS: number; moved: boolean }[] = [];
  for (let x = -8; x <= 8; x += 2) for (let z = -8; z <= 8; z += 2) {
    if (Math.abs(x) < 8 && Math.abs(z) < 8) continue;
    const g = new THREE.Object3D(); g.position.set(x, -2.2, z); root.add(g);
    physics.addKinematic(g, [R.ColliderDesc.cuboid(1, 2.2, 1)]);
    slabs.push({ object: g, x, z, at: 30 + ctx.rng() * 25, yaw: ctx.rng() * 3, capS: 1.38 + ctx.rng() * 0.2, moved: true });
  }
  const slabBase = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.43, 1.17, 4.4, 7), cliff, slabs.length);
  const slabCap = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 9, 6), snow, slabs.length);
  for (const m of [slabBase, slabCap]) { m.receiveShadow = true; m.frustumCulled = false; root.add(m); }
  const slabTone = new THREE.Color();
  slabs.forEach((sl, i) => slabBase.setColorAt(i, slabTone.setHSL(0.56 + ctx.rng() * 0.04, 0.12, 0.7 + ctx.rng() * 0.3)));
  const slabMat = new THREE.Matrix4();
  const slabTmp = new THREE.Object3D();
  const writeSlabs = () => {
    slabs.forEach((sl, i) => {
      if (!sl.moved) return;
      sl.moved = false;
      sl.object.updateMatrix();
      slabTmp.position.set(0, 0, 0); slabTmp.rotation.set(0, sl.yaw, 0); slabTmp.scale.set(1, 1, 1); slabTmp.updateMatrix();
      slabMat.multiplyMatrices(sl.object.matrix, slabTmp.matrix); slabBase.setMatrixAt(i, slabMat);
      slabTmp.position.set(0, 2.2, 0); slabTmp.rotation.set(0, 0, 0); slabTmp.scale.set(sl.capS, 0.19, sl.capS); slabTmp.updateMatrix();
      slabMat.multiplyMatrices(sl.object.matrix, slabTmp.matrix); slabCap.setMatrixAt(i, slabMat);
    });
    slabBase.instanceMatrix.needsUpdate = true; slabCap.instanceMatrix.needsUpdate = true;
    if (slabBase.instanceColor) slabBase.instanceColor.needsUpdate = true;
  };
  writeSlabs();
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
  // One art-kit julebukk per goat: a single InstancedMesh per material (3-4 draws for the whole herd).
  const hide = new THREE.Matrix4().makeScale(0, 0, 0);
  const goatProp = await art.propInstanced('julebukk', Array.from({ length: MAX_GOATS }, () => hide.clone()));
  const goatMeshes: THREE.InstancedMesh[] = [];
  goatProp.traverse(o => { const m = o as THREE.InstancedMesh; if (m.isInstancedMesh) { m.frustumCulled = false; m.castShadow = false; goatMeshes.push(m); } });
  root.add(goatProp);
  const dust = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), snow, MAX_GOATS * 2);
  dust.frustumCulled = false; root.add(dust);
  const temp = new THREE.Object3D();
  const MARKERS = 14;
  const markerGeo = (() => {
    const line = new THREE.PlaneGeometry(15, 0.32).rotateX(-Math.PI / 2);
    const arrow = new THREE.ConeGeometry(0.6, 1.1, 3).rotateZ(-Math.PI / 2).translate(5.5, 0, 0);
    const merged = mergeGeometries([line.toNonIndexed(), arrow.toNonIndexed()])!;
    line.dispose(); arrow.dispose();
    return merged;
  })();
  const markerMesh = new THREE.InstancedMesh(markerGeo, warning, MARKERS);
  markerMesh.frustumCulled = false; root.add(markerMesh);
  for (let i = 0; i < MARKERS; i++) markerMesh.setMatrixAt(i, hide);
  // Backdrop props baked into a few meshes (near-identical colours share a material).
  const place = (x: number, y: number, z: number, scale: number, yaw = 0) => new THREE.Matrix4().compose(v(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), v(scale, scale, scale));
  // Coastal farm near Homborsund: snowy fields on two granite terraces either side of a cove.
  // Between them, far below the plateau, the sea with the lighthouse on its skerry.
  const SEA_Y = -14.85;
  const granite = material('#ffffff');
  const fields: THREE.BufferGeometry[] = [];
  const rocks: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    for (const [x0, x1, z0, z1] of [[8.5, 46, -8.5, -26], [12, 46, -26, -44], [17, 46, -44, -70]]) {
      const cx = side * (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z0 - z1;
      const rock = new THREE.BoxGeometry(w, 15, d).translate(cx, -1.25 - 7.5, cz).toNonIndexed();
      if (z0 === -8.5) {
        // The face toward the camera leans out as a bare granite slab, svaberg style.
        const pos = rock.attributes.position;
        for (let i = 0; i < pos.count; i++) if (pos.getY(i) < -16 && pos.getZ(i) > z0 - 0.1) pos.setZ(i, z0 + 11);
        rock.computeVertexNormals();
      }
      rocks.push(rock);
      fields.push(new THREE.BoxGeometry(w + 0.5, 0.5, d + 0.5).translate(cx, -1.2, cz));
    }
  }
  // Rounded granite boulders soften the terrace edges facing the cove.
  for (let i = 0; i < 10; i++) {
    const side = i % 2 ? 1 : -1, z = -12 - i * 5.5;
    const x0 = z > -26 ? 8.5 : z > -44 ? 12 : 17;
    const r = 2.4 + (i % 3) * 0.8;
    rocks.push(new THREE.DodecahedronGeometry(1, 1).scale(r, r * 1.6, r).translate(side * (x0 + r * 0.3), -6 - (i % 3), z));
  }
  // Only the cove is open water; the env's own coast line lies further out.
  // Snow lies on every upward-facing rock face; the steep faces stay bare granite.
  const snowTint = new THREE.Color('#eef1f6'), rockTint = new THREE.Color('#85807f');
  for (const g of rocks) {
    g.computeVertexNormals();
    const n = g.attributes.normal, col = new Float32Array(n.count * 3), c = new THREE.Color();
    for (let i = 0; i < n.count; i++) {
      c.copy(rockTint).lerp(snowTint, THREE.MathUtils.smoothstep(n.getY(i), 0.45, 0.6)).toArray(col, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  granite.vertexColors = true;
  const seaGeo = new THREE.PlaneGeometry(36, 72).rotateX(-Math.PI / 2).translate(0, SEA_Y, -42);
  const terrain = [
    mesh(mergeGeometries(rocks)!, granite, v(0, 0, 0)),
    // Plain Lambert: the terraces cover much of the screen and need none of the snow sparkle.
    mesh(mergeGeometries(fields)!, (() => { const m = new THREE.MeshLambertMaterial({ color: '#f2f3f7' }); owned.push(m); return m; })(), v(0, 0, 0)),
    mesh(seaGeo, art.material('water'), v(0, 0, 0)),
  ];
  for (const g of [...rocks, ...fields]) g.dispose();
  const ud = ctx.scene.userData as { artGroundY?: number };
  const prevGroundY = ud.artGroundY;
  // The terrace rock reaches below the sea; keep the art ground where it was, just under the water.
  ud.artGroundY = SEA_Y - 0.25;
  const scenery = await Promise.all([
    art.propInstanced('stabbur', [place(-23, -1, -16, 1.15, 0.5)]),
    art.propInstanced('white-house', [place(25, -1, -16, 0.72, -0.6 + Math.PI / 2)]),
    art.propInstanced('birch-tree', [place(-11, -1, -10, 0.8), place(14.5, -1, -24, 0.9)]),
    art.propInstanced('pine-tree-snowy', [place(11, -1, -11, 0.8), place(-15, -1, -27, 1.1)]),
    art.propInstanced('rock-snowy', [place(-10, -1.6, -9.6, 1), place(10, -1.6, -9.6, 1)]),
    art.propInstanced('fence', [place(-10.8, -1, -12.5, 0.7, Math.PI / 2), place(10.8, -1, -12.5, 0.7, Math.PI / 2)]),
    art.propInstanced('skerry', [place(-4.6, SEA_Y, -39, 1.35, 0.4), place(4, SEA_Y, -50, 0.8, 1.9)]),
    art.propInstanced('lighthouse', [place(-5.6, SEA_Y + 1.3, -39, 0.32, 0.2)]),
    art.propInstanced('sailboat', [place(6, SEA_Y, -31, 0.9, -0.9)]),
  ]);
  bakeProps(root, scenery, { colorTol: 0.2 });
  const flagger = new THREE.Group(); flagger.position.set(0, 0, -10.3); root.add(flagger);
  bakeProps(flagger, [await art.propInstanced('nisse', [place(0, 0.65, 0, 1.25)])], { colorTol: 0.2 });
  const flag = new THREE.Group(); flag.position.set(0.45, 1.3, 0); flagger.add(flag);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.8, 5), darkStraw); pole.position.y = 0.7; flag.add(pole);
  const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.42, 0.04), red); cloth.position.set(0.32, 1.35, 0); flag.add(cloth);
  let waves: Wave[] = [];
  let nextWave = 7;
  let number = 0;
  let now = 0;
  let started = false;
  let slideAnnounced = false;
  let nextBleat = 4;
  const createWave = (axis: 'x' | 'z', start: number, zigzag: boolean, big: boolean): Wave => {
    const dir = ctx.rng() < 0.5 ? 1 : -1;
    const gap = [-5, -2.5, 0, 2.5, 5][Math.floor(ctx.rng() * 5)];
    const goats: Goat[] = [];
    for (let lane = -7.5; lane <= 7.5; lane += 2.5) {
      if (Math.abs(lane - gap) < 1.5) continue;
      goats.push({ x: axis === 'x' ? -dir * 12 : lane, z: axis === 'z' ? -dir * 12 : lane, dx: axis === 'x' ? dir : 0, dz: axis === 'z' ? dir : 0, lane: lane + (ctx.rng() - 0.5) * 0.55, big: big && goats.length === 0, delay: ctx.rng() * 0.65, size: 0.85 + ctx.rng() * 0.3, hit: new Set() });
    }
    return { goats, axis, gap, start, zigzag, charged: false };
  };
  const launch = (time: number) => {
    number++;
    const axis = number % 2 ? 'x' : 'z';
    waves.push(createWave(axis, time + 1.15, time >= 35, time >= 47 && number % 3 === 0));
    if (time >= 35 && number % 2 === 0) waves.push(createWave(axis === 'x' ? 'z' : 'x', time + 1.8, time >= 35, false));
    ctx.audio.play('goat-bells', { volume: 0.75 });
    ctx.fx.announce(time < 10 ? 'WATCH THE HERD — FIND THE GAP!' : 'INCOMING HERD!', 1.3);
    nextWave = time + (time < 25 ? 8 : time < 50 ? 7.5 : 7);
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
    for (let i = 0; i < MAX_GOATS; i++) {
      const g = goats[i];
      if (!g) { for (const m of goatMeshes) m.setMatrixAt(i, hide); continue; }
      const s = (g.big ? 1.6 : 1) * g.size * 1.5;
      const gallop = time * 14 + g.delay * 12 + i;
      temp.position.set(g.x, Math.abs(Math.sin(gallop)) * 0.22, g.z);
      temp.rotation.set(Math.sin(gallop) * 0.12, Math.atan2(g.dx, g.dz), Math.sin(gallop * 0.5) * 0.05, 'YXZ');
      temp.scale.setScalar(s); temp.updateMatrix();
      for (const m of goatMeshes) m.setMatrixAt(i, temp.matrix);
    }
    for (const m of goatMeshes) m.instanceMatrix.needsUpdate = true;
  }
  renderGoats(0);
  return {
    camera: { mode: 'fixed', position: v(0, 15, 18.5), lookAt: v(0, 0, 0.3), fov: 38 },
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
        slab.moved = true;
      }
      for (const w of waves) {
        if (time < w.start) continue;
        if (!w.charged) {
          w.charged = true;
          ctx.audio.play('stampede', { volume: Math.min(1, 0.35 + w.goats.length * 0.08), rate: w.goats.some(g => g.big) ? 0.85 : 1 });
          if (w.goats.some(g => g.big)) ctx.audio.play('goat-bleat', { volume: 0.8, rate: 0.65 });
        }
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
              physics.hit(p, v(g.dx * 8 + outward.x * 3, 3.5, g.dz * 8 + outward.z * 3), 0.8);
              ctx.audio.play('bonk', { volume: 0.35 }); ctx.fx.haptic(p, [50, 30, 70]);
            }
          }
        }
      }
      waves = waves.filter(w => time < w.start + 3.2);
      const upcoming = waves.filter(w => time < w.start).slice(0, 2);
      for (let i = 0; i < MARKERS; i++) {
        const w = upcoming[Math.floor(i / 7)]; const g = w?.goats[i % 7];
        if (!w || !g) { markerMesh.setMatrixAt(i, hide); continue; }
        temp.position.set(w.axis === 'z' ? g.lane : 0, 0.18, w.axis === 'x' ? g.lane : 0);
        temp.rotation.set(0, Math.atan2(-g.dz, g.dx), 0); temp.scale.set(1, 1, 1); temp.updateMatrix();
        markerMesh.setMatrixAt(i, temp.matrix);
      }
      markerMesh.instanceMatrix.needsUpdate = true;
      // Occasional bleat while goats are on the field.
      if (time >= nextBleat && waves.some(w => w.start <= time)) {
        nextBleat = time + 2.2 + ctx.rng() * 3;
        ctx.audio.play('goat-bleat', { volume: 0.35 + ctx.rng() * 0.25, rate: 0.85 + ctx.rng() * 0.4 });
      }
      flag.rotation.z = upcoming.length ? Math.sin(time * 17) * 0.65 : 0.2;
      if (upcoming[0]) flagger.rotation.y = Math.atan2(-upcoming[0].goats[0].dx, -upcoming[0].goats[0].dz);
    },
    update(_dt, time) { renderGoats(time); writeSlabs(); },
    dispose() {
      markerGeo.dispose(); for (const m of owned) m.dispose();
      for (const m of terrain) m.geometry.dispose();
      ud.artGroundY = prevGroundY;
    },
  };
}

const round: RoundDefinition = {
  id: 'goat-stampede', title: 'Julebukk Stampede', kind: 'survival',
  place: 'Homborsund',
  tagline: 'Straw goats are charging across the coastal farm at Homborsund!',
  howTo: 'Find the gaps in the herds, dodge the goats and stay on the snowy plateau!',
  environment: 'mountain-farm', props: ['stabbur', 'white-house', 'birch-tree', 'pine-tree-snowy', 'rock-snowy', 'fence', 'nisse', 'julebukk', 'skerry', 'lighthouse', 'sailboat'],
  timeLimitSec: 90, survivorsToWin: () => 1, create: build,
};
export default round;
