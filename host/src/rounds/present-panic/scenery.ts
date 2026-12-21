// Town square backdrop for Present Panic (Grimstad at Christmas): floor, border walls, lamp posts +
// fairy lights, rows of white Sørlandet houses with the old pharmacy on the corner, a big Christmas
// tree, pines, and the central snowman. Everything is merged or
// instanced (a handful of draw calls). Colliders live here too (floor, boundary, snowman).
import * as THREE from 'three';
import type { PropName } from '../../art/types';
import type { RoundContext } from '../types';
import { MeshBatch, bakeProps, instanced, matrix, V } from './util';

export const HX = 13.5; // playfield half extents (x, z)
export const HZ = 9;

export interface Scenery {
  update(dt: number, time: number): void;
  dispose(): void;
}

export async function buildScenery(ctx: RoundContext): Promise<Scenery> {
  const { art, root, physics } = ctx;
  const R = ctx.RAPIER;
  const owned: THREE.Material[] = [];
  const own = <T extends THREE.Material>(m: T): T => (owned.push(m), m);
  const rnd = ctx.rng;

  // ---- colliders -------------------------------------------------------------------------
  physics.addStatic(R.ColliderDesc.cuboid(HX + 3, 0.5, HZ + 3), { position: V(0, -0.5, 0) });
  const wallH = 4;
  physics.addStatic(R.ColliderDesc.cuboid(HX + 3, wallH, 0.5), { position: V(0, wallH, -HZ - 0.5) });
  physics.addStatic(R.ColliderDesc.cuboid(HX + 3, wallH, 0.5), { position: V(0, wallH, HZ + 0.5) });
  physics.addStatic(R.ColliderDesc.cuboid(0.5, wallH, HZ + 3), { position: V(-HX - 0.5, wallH, 0) });
  physics.addStatic(R.ColliderDesc.cuboid(0.5, wallH, HZ + 3), { position: V(HX + 0.5, wallH, 0) });
  // Snowman in the middle: a ball collider so presents roll off instead of resting on top.
  physics.addStatic(R.ColliderDesc.ball(0.95).setFriction(0.3), { position: V(0, 0.95, 0) });

  // ---- env framing: pin the art kit's play area + ground (pooled meshes far below the square
  // would otherwise drag the background town ~40 m down under the snow) --------------------
  const ud = ctx.scene.userData;
  const prevArea = ud.artPlayArea;
  const prevGround = ud.artGroundY;
  const playArea = new THREE.Box3(V(-HX - 13, -0.5, -HZ - 14), V(HX + 13, 6, HZ + 8));
  ud.artPlayArea = playArea;
  ud.artGroundY = -0.12;

  // ---- ground ----------------------------------------------------------------------------
  const snowMat = art.material('snow', { tileSize: 6 });
  const far = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), snowMat);
  far.rotation.x = -Math.PI / 2;
  far.position.set(0, -0.06, -30);
  far.receiveShadow = true;
  root.add(far);

  const floorMat = art.material('packed-snow', { tileSize: 3, color: '#b4c0da' });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(HX * 2 + 6, 0.5, HZ * 2 + 6), floorMat);
  floor.position.set(0, -0.25, 0);
  floor.receiveShadow = true;
  root.add(floor);

  // Cobble plaza: a big disc + a ring of gold-ish tiles pointing at the centre.
  const plazaMat = art.material('packed-snow', { color: '#c7b8dc', tileSize: 2 });
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 0.06, 48), plazaMat);
  plaza.position.set(0, 0.03, 0);
  plaza.receiveShadow = true;
  root.add(plaza);
  const ringMat = art.material('gold', { color: '#e8c872' });
  const plazaRing = new THREE.Mesh(new THREE.TorusGeometry(7, 0.07, 6, 64), ringMat);
  plazaRing.rotation.x = Math.PI / 2;
  plazaRing.position.y = 0.07;
  root.add(plazaRing);
  // Star spokes on the plaza.
  {
    const spokes = new MeshBatch();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      spokes.box(ringMat, [0.12, 0.02, 4.6], [Math.sin(a) * 4.1, 0.07, Math.cos(a) * 4.1], [0, a, 0]);
    }
    spokes.build(root, { receive: true });
  }

  // ---- low wall (visual) + boundary posts -------------------------------------------------
  const stoneMat = art.material('packed-snow', { color: '#9aa3b8', tileSize: 1 });
  const capMat = art.material('snow');
  const wallM: THREE.Matrix4[] = [];
  const capM: THREE.Matrix4[] = [];
  const seg = (x: number, z: number, yaw: number) => {
    wallM.push(matrix([x, 0.28, z], [0, yaw, 0]));
    capM.push(matrix([x, 0.62, z], [0, yaw, 0]));
  };
  for (let x = -HX + 1; x <= HX - 0.5; x += 2) {
    seg(x, HZ + 0.25, 0);
    seg(x, -HZ - 0.25, 0);
  }
  for (let z = -HZ + 1; z <= HZ - 0.5; z += 2) {
    seg(-HX - 0.25, z, Math.PI / 2);
    seg(HX + 0.25, z, Math.PI / 2);
  }
  instanced(root, new THREE.BoxGeometry(1.95, 0.56, 0.5), stoneMat, wallM, { receive: true });
  instanced(root, new THREE.BoxGeometry(2.0, 0.14, 0.62), capMat, capM, { receive: true });

  // ---- lamp posts + fairy lights ---------------------------------------------------------
  const lamps: [number, number][] = [];
  for (const z of [-7, -2.3, 2.3, 7]) lamps.push([-HX - 0.4, z], [HX + 0.4, z]);
  for (const x of [-9.5, -3.2, 3.2, 9.5]) lamps.push([x, -HZ - 0.4]);
  lamps.push([-HX - 0.4, HZ + 0.4], [HX + 0.4, HZ + 0.4]);
  const poleMat = art.material('dark-wood', { color: '#3a2f3f' });
  const lampMat = art.material('glow-warm');
  const poleM = lamps.map(([x, z]) => matrix([x, 1.6, z]));
  const lampM = lamps.map(([x, z]) => matrix([x, 3.35, z]));
  instanced(root, new THREE.CylinderGeometry(0.08, 0.12, 3.2, 8), poleMat, poleM, { cast: false });
  instanced(root, new THREE.SphereGeometry(0.32, 10, 8), lampMat, lampM);
  instanced(root, new THREE.ConeGeometry(0.42, 0.3, 8), poleMat, lamps.map(([x, z]) => matrix([x, 3.72, z])));

  // Fairy-light strings between neighbouring lamps (own unlit material so bulbs bloom).
  const bulbMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const bulbPalette = ['#ffcf5a', '#ff5a6a', '#6ad8ff', '#8dff7a', '#ffffff'];
  const bulbM: THREE.Matrix4[] = [];
  const bulbC: THREE.Color[] = [];
  const string = (a: [number, number], b: [number, number]) => {
    const n = 12;
    const sag = 0.5;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const x = a[0] + (b[0] - a[0]) * t;
      const z = a[1] + (b[1] - a[1]) * t;
      const y = 3.3 - Math.sin(t * Math.PI) * sag;
      bulbM.push(matrix([x, y, z]));
      bulbC.push(new THREE.Color(bulbPalette[Math.floor(rnd() * bulbPalette.length)]).multiplyScalar(1.5));
    }
  };
  const left = lamps.filter(([x]) => x < -HX).sort((p, q) => p[1] - q[1]);
  const right = lamps.filter(([x]) => x > HX).sort((p, q) => p[1] - q[1]);
  const back = lamps.filter(([, z]) => z < -HZ).sort((p, q) => p[0] - q[0]);
  // Alternate fairy-light strings and Norwegian flag garlands between the lamp posts.
  const flagM: THREE.Matrix4[] = [];
  const flagString = (a: [number, number], b: [number, number]) => {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    const n = Math.max(1, Math.round(len / 4));
    const sub = len / n;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      flagM.push(matrix([a[0] + dx * t, 3.2, a[1] + dz * t], [0, Math.atan2(-dz, dx), 0], [sub / 4, 1, 1]));
    }
  };
  const run = (pts: [number, number][]) => {
    for (let i = 0; i < pts.length - 1; i++) (i % 2 === 1 ? flagString : string)(pts[i], pts[i + 1]);
  };
  run(left);
  run(right);
  run(back);
  string(back[0], left[0]);
  string(back[back.length - 1], right[0]);
  const bulbs = instanced(root, new THREE.SphereGeometry(0.1, 6, 5), bulbMat, bulbM, { colors: bulbC });
  const bulbBase = bulbC.map((c) => c.clone());

  // ---- Grimstad town: white Sørlandet houses, a few red ones, the old pharmacy (instanced props) --
  const cabinM: THREE.Matrix4[] = [];
  const whiteM: THREE.Matrix4[] = [];
  const pharmacyM: THREE.Matrix4[] = [];
  const birchM: THREE.Matrix4[] = [];
  const lanternM: THREE.Matrix4[] = [];
  const julenekM: THREE.Matrix4[] = [];
  const nisseM: THREE.Matrix4[] = [];
  const hm = new THREE.Matrix4();
  const rotQ = new THREE.Quaternion();
  // White houses carry their own advent stars + candle arches in the windows.
  const building = (kind: 'white' | 'red' | 'pharmacy', x: number, z: number, yaw: number, s: number) => {
    hm.compose(V(x, 0, z), rotQ.setFromEuler(new THREE.Euler(0, yaw, 0)), V(s, s, s));
    (kind === 'white' ? whiteM : kind === 'red' ? cabinM : pharmacyM).push(hm.clone());
  };
  const kinds = ['white', 'white', 'red', 'white', 'white'] as const;
  // back row (fronts face the square, +Z); the old pharmacy stands on the corner left of the tree
  {
    let i = 0;
    for (let x = -30; x <= 30; x += 8.4) {
      if (Math.abs(x) < 5) continue;
      if (Math.abs(x + 13.2) < 0.5) {
        building('pharmacy', x, -HZ - 8.0, 0.08, 1.0);
        continue;
      }
      const k = kinds[i++ % kinds.length];
      building(k, x + (rnd() - 0.5) * 0.6, -HZ - 8.6 - rnd() * 0.8, (rnd() - 0.5) * 0.08, k === 'white' ? 0.82 + rnd() * 0.08 : 1.0 + rnd() * 0.1);
    }
  }
  // side rows (fronts face the square)
  for (const sgn of [-1, 1]) {
    let i = sgn < 0 ? 1 : 3;
    for (let z = -8.5; z <= 14; z += 8.4) {
      const k = kinds[i++ % kinds.length];
      building(k, sgn * (HX + 8.6 + rnd() * 0.8), z + (rnd() - 0.5) * 0.6, -sgn * (Math.PI / 2) + (rnd() - 0.5) * 0.08, k === 'white' ? 0.82 + rnd() * 0.08 : 1.0 + rnd() * 0.1);
    }
  }
  // birches filling the gaps
  const birch = (x: number, z: number, s: number) => birchM.push(matrix([x, 0, z], [0, rnd() * 6, 0], s));
  for (let x = -26; x <= 26; x += 7.3) if (Math.abs(x) > 5) birch(x + 3.65 + (rnd() - 0.5) * 1.5, -HZ - 6.2 - rnd() * 1.4, 0.9 + rnd() * 0.35);
  for (const sgn of [-1, 1]) for (let z = -5; z <= 12; z += 7.3) birch(sgn * (HX + 5.4 + rnd()), z + 3.4, 0.9 + rnd() * 0.35);
  // lanterns glowing along the low wall (back + sides), julenek and nisse just outside it
  for (let x = -HX + 3; x < HX - 1; x += 4) lanternM.push(matrix([x, 0.69, -HZ - 0.25], [0, rnd() * 6, 0], 1.25));
  for (const sgn of [-1, 1]) for (let z = -HZ + 2; z < HZ; z += 4.5) lanternM.push(matrix([sgn * (HX + 0.25), 0.69, z], [0, rnd() * 6, 0], 1.25));
  for (const sgn of [-1, 1]) {
    for (const z of [-4.65, 4.65]) julenekM.push(matrix([sgn * (HX + 1.9), 0, z], [0, rnd() * 6, 0], 1.15));
    julenekM.push(matrix([sgn * 6.35, 0, -HZ - 1.9], [0, rnd() * 6, 0], 1.15));
    nisseM.push(matrix([sgn * (HX + 1.7), 0, 0], [0, -sgn * (Math.PI / 2), 0], 1.7));
    nisseM.push(matrix([sgn * (HX + 1.7), 0, 8.2], [0, -sgn * (Math.PI / 2), 0], 1.7));
    nisseM.push(matrix([sgn * 11.5, 0, -HZ - 1.7], [0, rnd() * 0.5, 0], 1.7));
  }
  const propSets: [PropName, THREE.Matrix4[]][] = [
    ['red-cabin', cabinM], ['white-house', whiteM], ['pharmacy-house', pharmacyM], ['birch-tree', birchM],
    ['lantern', lanternM], ['julenek', julenekM], ['nisse', nisseM], ['flag-garland', flagM],
  ];
  const built = await Promise.all(propSets.filter(([, m]) => m.length).map(([n, m]) => art.propInstanced(n, m)));
  // 40 art-kit materials → ~12 draw calls: colours within 0.2 of each other share one material.
  bakeProps(root, built, { colorTol: 0.2 });

  // ---- big Christmas tree (behind the square) ---------------------------------------------
  const pineMat = art.material('pine', { color: '#1f6b43' });
  const tree = new MeshBatch();
  const trunkMat = art.material('dark-wood');
  tree.cyl(trunkMat, 0.55, 0.7, 1.6, [0, 0.8, 0]);
  const tiers: [number, number, number][] = [[3.9, 3.4, 2.6], [3.1, 3.0, 4.5], [2.3, 2.7, 6.3], [1.5, 2.3, 7.9]];
  for (const [r, h, y] of tiers) tree.add(new THREE.ConeGeometry(r, h, 16), pineMat, matrix([0, y, 0]));
  const snowTier = new MeshBatch();
  for (const [r, h, y] of tiers) snowTier.add(new THREE.ConeGeometry(r * 0.72, h * 0.55, 16), capMat, matrix([0, y + h * 0.26, 0]));
  const treeGroup = new THREE.Group();
  treeGroup.position.set(0, 0, -HZ - 4.2);
  root.add(treeGroup);
  tree.build(treeGroup, { cast: false });
  snowTier.build(treeGroup);
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), art.material('glow-warm'));
  star.scale.set(1, 1.3, 0.6);
  star.position.y = 9.6;
  treeGroup.add(star);
  // Ornaments on the cone surfaces.
  const ornM: THREE.Matrix4[] = [];
  const ornC: THREE.Color[] = [];
  const ornPal = ['#ff4d5e', '#ffd24a', '#5ad2ff', '#ff9ad5', '#9dff7a'];
  for (let i = 0; i < 70; i++) {
    const t = rnd();
    const tier = tiers[Math.floor(rnd() * tiers.length)];
    const [r, h, y] = tier;
    const yy = y - h / 2 + t * h * 0.85;
    const rr = r * (1 - t * 0.85) * 0.98;
    const a = rnd() * Math.PI * 2;
    ornM.push(matrix([Math.sin(a) * rr, yy, Math.cos(a) * rr], undefined, 0.8 + rnd() * 0.5));
    ornC.push(new THREE.Color(ornPal[Math.floor(rnd() * ornPal.length)]).multiplyScalar(1.4));
  }
  const orn = instanced(treeGroup, new THREE.SphereGeometry(0.18, 8, 6), bulbMat, ornM, { colors: ornC });

  // ---- pines ------------------------------------------------------------------------------
  const pineM: THREE.Matrix4[] = [];
  const pineSnowM: THREE.Matrix4[] = [];
  const trunkM: THREE.Matrix4[] = [];
  const addPine = (x: number, z: number, s: number) => {
    trunkM.push(matrix([x, 0.5 * s, z], undefined, [s, s, s]));
    for (let k = 0; k < 3; k++) {
      const r = (1.5 - k * 0.38) * s;
      pineM.push(matrix([x, (1.6 + k * 1.15) * s, z], undefined, [r, s, r]));
      pineSnowM.push(matrix([x, (1.9 + k * 1.15) * s, z], undefined, [r * 0.7, s * 0.6, r * 0.7]));
    }
  };
  for (let i = 0; i < 16; i++) {
    const side = i % 4;
    const s = 1.0 + rnd() * 0.9;
    if (side === 0) addPine(-24 - rnd() * 6, -14 + rnd() * 26, s);
    else if (side === 1) addPine(24 + rnd() * 6, -14 + rnd() * 26, s);
    else if (side === 2) addPine(-19 + rnd() * 38, -26 - rnd() * 5, s * 1.2);
    else addPine(-18 + rnd() * 36, 17 + rnd() * 6, s);
  }
  instanced(root, new THREE.CylinderGeometry(0.18, 0.25, 1, 6), trunkMat, trunkM);
  instanced(root, new THREE.ConeGeometry(1, 1.6, 9), pineMat, pineM, { cast: false });
  instanced(root, new THREE.ConeGeometry(1, 1.6, 9), capMat, pineSnowM);

  // ---- snowman (centre) ---------------------------------------------------------------------
  const sm = new MeshBatch();
  const white = art.material('snow', { color: '#ffffff' });
  sm.sphere(white, 0.95, [0, 0.95, 0], 1, 16);
  sm.sphere(white, 0.7, [0, 2.2, 0], 1, 16);
  sm.sphere(white, 0.5, [0, 3.15, 0], 1, 16);
  const coal = art.material('rubber', { color: '#1b1b22' });
  for (const [x, y] of [[-0.18, 3.25], [0.18, 3.25]]) sm.sphere(coal, 0.06, [x, y, 0.46], 1, 6);
  for (let i = 0; i < 4; i++) sm.sphere(coal, 0.055, [Math.sin((i - 1.5) * 0.28) * 0.3, 3.0 - Math.cos((i - 1.5) * 0.28) * 0.06, 0.46], 1, 6);
  for (const y of [1.85, 2.3]) sm.sphere(coal, 0.07, [0, y, 0.66], 1, 6);
  sm.add(new THREE.ConeGeometry(0.09, 0.55, 8), art.material('wood', { color: '#ff8a1f' }), matrix([0, 3.12, 0.68], [Math.PI / 2, 0, 0]));
  sm.cyl(coal, 0.3, 0.3, 0.5, [0, 3.55, 0]);
  sm.cyl(coal, 0.55, 0.55, 0.06, [0, 3.32, 0]);
  const scarf = art.material('felt-red', { color: '#d62839' });
  sm.add(new THREE.TorusGeometry(0.5, 0.11, 8, 16), scarf, matrix([0, 2.7, 0], [Math.PI / 2, 0, 0]));
  sm.box(scarf, [0.22, 0.7, 0.1], [0.28, 2.3, 0.55], [0, 0, 0.1]);
  sm.cyl(art.material('dark-wood'), 0.04, 0.04, 1.6, [-1.15, 2.45, 0], [0, 0, 0.9], 5);
  sm.cyl(art.material('dark-wood'), 0.04, 0.04, 1.6, [1.15, 2.45, 0], [0, 0, -0.9], 5);
  sm.build(root, { cast: true, receive: true });

  // ---- animation: twinkling bulbs ---------------------------------------------------------------
  const tmp = new THREE.Color();
  let twinkle = 0;
  return {
    update(dt, time) {
      twinkle += dt;
      if (twinkle < 0.12) return; // 8 Hz is plenty
      twinkle = 0;
      for (let i = 0; i < bulbBase.length; i++) {
        const k = 0.75 + 0.25 * Math.sin(time * 3.1 + i * 1.7);
        tmp.copy(bulbBase[i]).multiplyScalar(k);
        bulbs.setColorAt(i, tmp);
      }
      if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
      star.rotation.y = time * 0.8;
      void orn;
    },
    dispose() {
      for (const m of owned) m.dispose();
      if (ud.artPlayArea === playArea) {
        if (prevArea === undefined) delete ud.artPlayArea;
        else ud.artPlayArea = prevArea;
        if (prevGround === undefined) delete ud.artGroundY;
        else ud.artGroundY = prevGround;
      }
    },
  };
}
