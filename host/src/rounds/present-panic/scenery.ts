// Village square backdrop for Present Panic: floor, border walls, lamp posts + fairy lights,
// houses, a big Christmas tree, pines, and the central snowman. Everything is merged or
// instanced (a handful of draw calls). Colliders live here too (floor, boundary, snowman).
import * as THREE from 'three';
import type { RoundContext } from '../types';
import { MeshBatch, instanced, matrix, V } from './util';

export const HX = 13.5; // playfield half extents (x, z)
export const HZ = 9;

export interface Scenery {
  update(dt: number, time: number): void;
  dispose(): void;
}

export function buildScenery(ctx: RoundContext): Scenery {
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
  for (let x = -HX + 1; x <= HX - 0.5; x += 2) seg(x, HZ + 0.25, 0);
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
  instanced(root, new THREE.CylinderGeometry(0.08, 0.12, 3.2, 8), poleMat, poleM, { cast: true });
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
  for (let i = 0; i < left.length - 1; i++) string(left[i], left[i + 1]);
  for (let i = 0; i < right.length - 1; i++) string(right[i], right[i + 1]);
  for (let i = 0; i < back.length - 1; i++) string(back[i], back[i + 1]);
  string(back[0], left[0]);
  string(back[back.length - 1], right[0]);
  const bulbs = instanced(root, new THREE.SphereGeometry(0.1, 6, 5), bulbMat, bulbM, { colors: bulbC });
  const bulbBase = bulbC.map((c) => c.clone());

  // ---- houses ----------------------------------------------------------------------------
  interface House { x: number; z: number; yaw: number; w: number; d: number; h: number; wall: string; roof: string }
  const wallCols = ['#e8d3a8', '#c98f6a', '#a7c4d9', '#d9a3b0', '#bcd3a0', '#e0c27a'];
  const roofCols = ['#b3261e', '#3b5b8c', '#2f6f4f', '#7b3f2a', '#8a3b6b'];
  const houses: House[] = [];
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  let hx = -30;
  while (hx < 30) {
    const w = 5 + rnd() * 2.5;
    if (Math.abs(hx + w / 2) > 3.8) houses.push({ x: hx + w / 2, z: -HZ - 7 - rnd() * 2, yaw: 0, w, d: 5, h: 3.4 + rnd() * 2.4, wall: pick(wallCols), roof: pick(roofCols) });
    hx += w + 0.8;
  }
  for (const sgn of [-1, 1]) {
    let hz = -HZ - 1;
    while (hz < HZ + 1) {
      const w = 5 + rnd() * 2;
      houses.push({ x: sgn * (HX + 7.5 + rnd() * 1.5), z: hz + w / 2, yaw: -sgn * (Math.PI / 2), w, d: 5, h: 3.2 + rnd() * 2.2, wall: pick(wallCols), roof: pick(roofCols) });
      hz += w + 0.8;
    }
  }
  const hBody: THREE.Matrix4[] = [];
  const hBodyC: string[] = [];
  const hRoof: THREE.Matrix4[] = [];
  const hRoofC: string[] = [];
  const hSnow: THREE.Matrix4[] = [];
  const hWin: THREE.Matrix4[] = [];
  const hChim: THREE.Matrix4[] = [];
  const houseM = new THREE.Matrix4();
  const local = (h: House, lx: number, ly: number, lz: number, sx = 1, sy = 1, sz = 1, ry = 0) => {
    houseM.compose(V(h.x, 0, h.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, h.yaw, 0)), V(1, 1, 1));
    return houseM.clone().multiply(matrix([lx, ly, lz], [0, ry, 0], [sx, sy, sz]));
  };
  for (const h of houses) {
    hBody.push(local(h, 0, h.h / 2, 0, h.w, h.h, h.d));
    hBodyC.push(h.wall);
    const roofH = 2.2 + h.w * 0.12;
    hRoof.push(local(h, 0, h.h + roofH / 2, 0, (h.w * 0.78) / 1, roofH, (h.d * 0.78) / 1, Math.PI / 4));
    hRoofC.push(h.roof);
    hSnow.push(local(h, 0, h.h + roofH - roofH * 0.25 + 0.12, 0, h.w * 0.78 * 0.62, roofH * 0.5, h.d * 0.78 * 0.62, Math.PI / 4));
    hChim.push(local(h, h.w * 0.22, h.h + roofH * 0.45, h.d * 0.1, 0.7, 1.9, 0.7));
    const cols = Math.max(2, Math.floor(h.w / 2.2));
    for (let i = 0; i < cols; i++) {
      const lx = (i - (cols - 1) / 2) * (h.w / cols);
      hWin.push(local(h, lx, h.h * 0.55, h.d / 2 + 0.03, 0.9, 1.2, 1));
      if (h.h > 4.4) hWin.push(local(h, lx, h.h * 0.88 - 0.2, h.d / 2 + 0.03, 0.9, 1.0, 1));
    }
  }
  const wallMat2 = art.material('gingerbread', { color: '#ffffff' });
  instanced(root, new THREE.BoxGeometry(1, 1, 1), wallMat2, hBody, { colors: hBodyC });
  // Pyramid roof: 4-sided cone, base diagonal radius sqrt(2)/2·side → unit square when scaled by √2/… handled by scale.
  const roofGeo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
  instanced(root, roofGeo, art.material('felt-red', { color: '#ffffff' }), hRoof, { colors: hRoofC });
  instanced(root, roofGeo, capMat, hSnow);
  instanced(root, new THREE.BoxGeometry(1, 1, 1), art.material('gingerbread', { color: '#7a4a3a' }), hChim);
  const winMat = art.material('glow-warm');
  instanced(root, new THREE.PlaneGeometry(1, 1), winMat, hWin);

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
  tree.build(treeGroup, { cast: true });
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
    },
  };
}
