// Blindleia scenery: dark channel water, the two snowy rock shores (with their colliders),
// smooth granite skerries hemming the channel in, drifting fog banks, lanterns, the red sea-shed
// on the near shore and the white house + Christmas tree + crown on the far shore.
// Rocks are procedural (merged, vertex-coloured: one draw call); repeated props are instanced.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropName } from '../../art/types';
import type { RoundContext } from '../types';
import {
  COLS, FINISH_EDGE_Z, FINISH_SHORE_DEPTH, SHORE_HALF_W, SPACING, START_EDGE_Z, START_SHORE_DEPTH, STONE_TOP, WATER_Y,
} from './layout';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const GRID_HALF_W = ((COLS - 1) / 2) * SPACING + 1.2;

export const CROWN_AT = V(0, 2.25, FINISH_EDGE_Z - 2.6);

type Rock = { x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number; snow?: number };

// Sørlandet granite: warm pink-grey, darker where it is wet.
const GRANITE = [new THREE.Color('#8a6f6c'), new THREE.Color('#9c7f78'), new THREE.Color('#76656b'), new THREE.Color('#957a6e')];
const SNOW = new THREE.Color('#eef4fb');
const WET = new THREE.Color('#3b3a44');

function noise3(x: number, y: number, z: number) {
  return Math.sin(x * 1.9 + y * 0.7) * 0.5 + Math.sin(z * 2.3 - x * 1.1) * 0.35 + Math.sin(y * 3.1 + z * 1.7) * 0.25;
}

/** Smooth, rounded granite humps with snow on top, merged into one vertex-coloured mesh. */
function rockMesh(rocks: Rock[], material: THREE.Material, seed: number): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.IcosahedronGeometry(1, 2);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const n = new THREE.Vector3();
  const c = new THREE.Color();
  rocks.forEach((rock, ri) => {
    const g = base.clone();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const o = seed + ri * 7.31;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      let y = pos.getY(i);
      const z = pos.getZ(i);
      const k = 1 + noise3(x + o, y + o * 0.3, z - o) * 0.09;
      // Flat bottom, softly domed top (glacier-polished granite).
      y = Math.max(y, -0.15);
      pos.setXYZ(i, x * k, y * k * (y > 0 ? 0.9 : 1), z * k);
    }
    g.computeVertexNormals();
    m.compose(V(rock.x, rock.y, rock.z), q.setFromAxisAngle(V(0, 1, 0), rock.yaw), V(rock.sx, rock.sy, rock.sz));
    g.applyMatrix4(m);
    g.computeVertexNormals();
    const nrm = g.attributes.normal as THREE.BufferAttribute;
    const p = g.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(p.count * 3);
    const tint = GRANITE[ri % GRANITE.length];
    const snowLine = rock.snow ?? 0.8;
    for (let i = 0; i < p.count; i++) {
      n.fromBufferAttribute(nrm, i);
      const h = p.getY(i);
      const streak = 0.92 + 0.12 * Math.sin(p.getX(i) * 3.1 + p.getZ(i) * 2.3);
      if (h < WATER_Y + 0.25) c.copy(WET);
      else if (n.y > snowLine && h > WATER_Y + 0.5 && noise3(p.getX(i) * 0.45, h * 2, p.getZ(i) * 0.45) > -0.1) c.copy(SNOW);
      else c.copy(tint).multiplyScalar(streak);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g.toNonIndexed());
    g.dispose();
  });
  base.dispose();
  const merged = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  const mesh = new THREE.Mesh(merged, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/** Soft fog-bank texture (radial gradient on a canvas). */
function mistTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.28)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A gold crown: band, seven points with little bulbs, merged into one mesh. */
function crownMesh(ctx: RoundContext): THREE.Group {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(new THREE.CylinderGeometry(0.62, 0.55, 0.42, 28, 1, true));
  parts.push(new THREE.TorusGeometry(0.58, 0.05, 6, 28).rotateX(Math.PI / 2).translate(0, -0.2, 0));
  parts.push(new THREE.TorusGeometry(0.62, 0.05, 6, 28).rotateX(Math.PI / 2).translate(0, 0.2, 0));
  const points = 7;
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const x = Math.cos(a) * 0.6;
    const z = Math.sin(a) * 0.6;
    parts.push(new THREE.ConeGeometry(0.14, 0.5, 6).translate(x, 0.45, z));
    parts.push(new THREE.SphereGeometry(0.07, 8, 6).translate(x * 1.02, 0.72, z * 1.02));
  }
  const geo = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
  for (const p of parts) p.dispose();
  const group = new THREE.Group();
  group.name = 'Crown';
  const gold = new THREE.Mesh(geo, ctx.art.material('gold'));
  gold.castShadow = true;
  group.add(gold);
  // Jewels: red gems around the band (one small instanced draw).
  const gemGeo = new THREE.OctahedronGeometry(0.085, 0);
  const gems = new THREE.InstancedMesh(gemGeo, ctx.art.material('red-plastic'), points);
  const mm = new THREE.Matrix4();
  for (let i = 0; i < points; i++) {
    const a = ((i + 0.5) / points) * Math.PI * 2;
    mm.makeTranslation(Math.cos(a) * 0.61, 0, Math.sin(a) * 0.61);
    gems.setMatrixAt(i, mm);
  }
  group.add(gems);
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.15, 40),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.6, 0.6), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
  );
  halo.name = 'Crown halo';
  group.add(halo);
  group.userData.halo = halo;
  return group;
}

export interface Scenery {
  update(dt: number, time: number): void;
  dispose(): void;
}

export function buildScenery(ctx: RoundContext, camPos: THREE.Vector3): Scenery {
  const { root, physics, RAPIER: R, art } = ctx;
  const owned: { dispose(): void }[] = [];
  let disposed = false;

  // ---- water -------------------------------------------------------------------------------
  const waterMat = (art.material('water', { color: '#123247' }) as THREE.MeshStandardMaterial).clone();
  waterMat.roughness = 0.12;
  waterMat.emissive = new THREE.Color('#06141f');
  owned.push(waterMat);
  const waterGeo = new THREE.PlaneGeometry(320, 320).rotateX(-Math.PI / 2);
  owned.push(waterGeo);
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.y = WATER_Y;
  water.name = 'Blindleia water';
  root.add(water);

  // ---- shores (colliders: flat top at STONE_TOP) -------------------------------------------
  const shoreTop = STONE_TOP;
  const startZ0 = START_EDGE_Z;
  const startZ1 = START_EDGE_Z + START_SHORE_DEPTH;
  const finZ0 = FINISH_EDGE_Z;
  const finZ1 = FINISH_EDGE_Z - FINISH_SHORE_DEPTH;
  const slab = (z0: number, z1: number) => {
    const depth = Math.abs(z1 - z0);
    const cz = (z0 + z1) / 2;
    physics.addStatic(R.ColliderDesc.cuboid(SHORE_HALF_W, 1.5, depth / 2).setFriction(0.9), { position: V(0, shoreTop - 1.5, cz) });
    // Granite body + snow top.
    const bodyGeo = new THREE.BoxGeometry(SHORE_HALF_W * 2, 1.6, depth);
    const body = new THREE.Mesh(bodyGeo, art.material('packed-snow', { color: '#8a7f88' }));
    body.position.set(0, shoreTop - 0.82, cz);
    body.receiveShadow = true;
    const topGeo = new THREE.BoxGeometry(SHORE_HALF_W * 2 - 0.1, 0.12, depth - 0.12);
    const top = new THREE.Mesh(topGeo, art.material('snow', { tileSize: 4 }));
    top.position.set(0, shoreTop - 0.05, cz);
    top.receiveShadow = true;
    owned.push(bodyGeo, topGeo);
    root.add(body, top);
  };
  slab(startZ0, startZ1);
  slab(finZ1, finZ0);
  // Invisible walls: keep the near shore a starting pen (back + sides) and the far shore closed.
  const wall = (x: number, z: number, hx: number, hz: number) =>
    physics.addStatic(R.ColliderDesc.cuboid(hx, 2, hz), { position: V(x, shoreTop + 1.5, z) });
  wall(0, startZ1 + 0.3, SHORE_HALF_W + 0.6, 0.3);
  wall(-SHORE_HALF_W - 0.3, (startZ0 + startZ1) / 2, 0.3, START_SHORE_DEPTH / 2 + 0.6);
  wall(SHORE_HALF_W + 0.3, (startZ0 + startZ1) / 2, 0.3, START_SHORE_DEPTH / 2 + 0.6);
  wall(0, finZ1 - 0.3, SHORE_HALF_W + 0.6, 0.3);
  wall(-SHORE_HALF_W - 0.3, (finZ0 + finZ1) / 2, 0.3, FINISH_SHORE_DEPTH / 2 + 0.6);
  wall(SHORE_HALF_W + 0.3, (finZ0 + finZ1) / 2, 0.3, FINISH_SHORE_DEPTH / 2 + 0.6);

  // Finish line: a glowing strip along the far shore's edge.
  const lineGeo = new THREE.BoxGeometry(SHORE_HALF_W * 2 - 1, 0.05, 0.22);
  owned.push(lineGeo);
  const line = new THREE.Mesh(lineGeo, art.material('glow-warm'));
  line.position.set(0, shoreTop + 0.02, finZ0 - 0.45);
  root.add(line);
  // Start line on the near shore (where the water begins).
  const startLine = new THREE.Mesh(lineGeo, art.material('glow-cold'));
  startLine.position.set(0, shoreTop + 0.02, startZ0 + 0.2);
  root.add(startLine);

  // ---- rocks: shore boulders + skerries hemming the channel in ------------------------------
  const rng = ctx.rng;
  const rocks: Rock[] = [];
  // Boulders on the shore corners, clear of the stepping area.
  for (const side of [-1, 1]) {
    for (const [z0, z1] of [[startZ0, startZ1], [finZ1, finZ0]] as const) {
      for (let i = 0; i < 3; i++) {
        const x = side * (GRID_HALF_W + 1.6 + i * 1.3 + rng() * 0.6);
        const z = z0 + (z1 - z0) * (0.12 + rng() * 0.25);
        const s = 0.9 + rng() * 0.6;
        rocks.push({ x, y: shoreTop - 0.15, z, sx: s * 1.2, sy: s * 0.75, sz: s, yaw: rng() * 6 });
      }
    }
  }
  // Skerries along both sides of the channel, staying >= ~6 m from any stone or shore.
  for (const side of [-1, 1]) {
    let z = startZ1 + 6;
    while (z > finZ1 - 14) {
      const big = 2.6 + rng() * 3.2;
      const x = side * (GRID_HALF_W + 7.5 + big * 0.9 + rng() * 5);
      rocks.push({ x, y: WATER_Y - 0.2, z, sx: big * 1.5, sy: big * 0.42, sz: big, yaw: rng() * 6, snow: 0.82 });
      z -= big * 1.6 + 1 + rng() * 2.5;
    }
    // Far outer ring: bigger, lower humps fading into the fog.
    for (let i = 0; i < 4; i++) {
      const big = 6 + rng() * 5;
      rocks.push({ x: side * (36 + rng() * 14), y: WATER_Y - 0.4, z: 8 - i * 16 - rng() * 6, sx: big * 1.6, sy: big * 0.35, sz: big, yaw: rng() * 6, snow: 0.8 });
    }
  }
  // Low islets beyond the far shore.
  for (let i = 0; i < 4; i++) {
    const big = 3 + rng() * 3;
    rocks.push({ x: (i - 1.5) * 14 + rng() * 4, y: WATER_Y - 0.3, z: finZ1 - 12 - rng() * 12, sx: big * 1.6, sy: big * 0.4, sz: big, yaw: rng() * 6, snow: 0.8 });
  }
  // Stone footing under the sea-shed on the near shore's left.
  rocks.push({ x: -SHORE_HALF_W - 4.2, y: WATER_Y - 0.1, z: START_EDGE_Z - 1.5, sx: 4.4, sy: 1.0, sz: 3.8, yaw: 0.3, snow: 0.85 });
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, flatShading: true });
  owned.push(rockMat);
  const rockObj = rockMesh(rocks, rockMat, 3.7);
  rockObj.name = 'Granite skerries';
  owned.push(rockObj.geometry);
  root.add(rockObj);

  // ---- mist banks (one instanced draw, faced at the fixed camera) ---------------------------
  const mistTex = mistTexture();
  const mistGeo = new THREE.PlaneGeometry(1, 1);
  const mistMat = new THREE.MeshBasicMaterial({ map: mistTex, color: '#c9d6ea', transparent: true, opacity: 0.3, depthWrite: false, fog: true });
  owned.push(mistTex, mistGeo, mistMat);
  type Bank = { base: THREE.Vector3; w: number; h: number; drift: number; phase: number };
  const banks: Bank[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      banks.push({
        base: V(side * (GRID_HALF_W + 4 + rng() * 10), WATER_Y + 0.9 + rng() * 0.8, startZ1 - 4 - i * 7 - rng() * 4),
        w: 12 + rng() * 10, h: 3 + rng() * 2, drift: 0.25 + rng() * 0.3, phase: rng() * 10,
      });
    }
  }
  for (let i = 0; i < 6; i++) {
    banks.push({ base: V((i - 2.5) * 11 + rng() * 4, 1.6 + rng() * 1.5, finZ1 - 6 - rng() * 10), w: 18 + rng() * 10, h: 4 + rng() * 2, drift: 0.2 + rng() * 0.2, phase: rng() * 10 });
  }
  const mist = new THREE.InstancedMesh(mistGeo, mistMat, banks.length);
  mist.name = 'Fog banks';
  mist.frustumCulled = false;
  mist.renderOrder = 2;
  root.add(mist);
  const mm = new THREE.Matrix4();
  const mq = new THREE.Quaternion();
  const mp = new THREE.Vector3();
  const ms = new THREE.Vector3();
  const look = new THREE.Object3D();
  const placeMist = (time: number) => {
    banks.forEach((b, i) => {
      mp.copy(b.base);
      mp.x += Math.sin(time * 0.05 * b.drift + b.phase) * 3;
      mp.y += Math.sin(time * 0.3 + b.phase) * 0.15;
      look.position.copy(mp);
      look.lookAt(camPos.x, mp.y, camPos.z);
      mq.copy(look.quaternion);
      ms.set(b.w, b.h, 1);
      mm.compose(mp, mq, ms);
      mist.setMatrixAt(i, mm);
    });
    mist.instanceMatrix.needsUpdate = true;
  };
  placeMist(0);

  // ---- crown over the far shore ------------------------------------------------------------
  const crown = crownMesh(ctx);
  crown.position.copy(CROWN_AT);
  root.add(crown);
  const crownHalo = crown.userData.halo as THREE.Mesh;
  owned.push(crownHalo.geometry, crownHalo.material as THREE.Material);
  const plinthGeo = new THREE.CylinderGeometry(0.5, 0.7, 1.2, 10);
  owned.push(plinthGeo);
  const plinth = new THREE.Mesh(plinthGeo, art.material('packed-snow', { color: '#9a8d94' }));
  plinth.position.set(CROWN_AT.x, shoreTop + 0.6, CROWN_AT.z);
  plinth.castShadow = true;
  root.add(plinth);
  physics.addStatic(R.ColliderDesc.cylinder(0.6, 0.62), { position: plinth.position.clone() });

  // ---- props ------------------------------------------------------------------------------
  const add = (name: PropName, x: number, y: number, z: number, s: number, yaw: number) => {
    art.prop(name).then((o) => {
      if (disposed) return;
      o.position.set(x, y, z);
      o.scale.setScalar(s);
      o.rotation.y = yaw;
      o.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) c.castShadow = false;
      });
      root.add(o);
    }).catch(() => {});
  };
  const batch = (name: PropName, list: [number, number, number, number, number][]) => {
    const transforms = list.map(([x, y, z, s, yaw]) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw), V(s, s, s)));
    art.propInstanced(name, transforms).then((o) => {
      if (disposed) return;
      o.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) c.castShadow = false;
      });
      root.add(o);
    }).catch(() => {});
  };
  // Near shore: the red sea-shed on its own stone footing, left of the start, gable to the channel.
  add('boathouse', -SHORE_HALF_W - 4.2, WATER_Y + 0.5, startZ0 - 1.5, 1, Math.PI / 2);
  add('rowboat', -SHORE_HALF_W - 0.6, WATER_Y + 0.05, startZ0 - 3.2, 1.3, 0.5);
  // Far shore: white house behind the crown, Christmas tree beside it.
  add('white-house', 4.8, shoreTop, finZ1 + 2.6, 1, 0);
  add('tree-decorated', -4.6, shoreTop, finZ0 - 4.4, 1.25, 0.3);
  add('flag-garland', -2, shoreTop + 2.4, finZ0 - 1.4, 1, 0);
  // Lanterns on the rocks (one instanced batch for both shores).
  const lanterns: [number, number, number, number, number][] = [];
  for (const side of [-1, 1]) {
    lanterns.push([side * (GRID_HALF_W + 0.9), shoreTop, startZ0 + 0.7, 2.5, 0]);
    lanterns.push([side * (SHORE_HALF_W - 0.8), shoreTop, startZ1 - 0.8, 2.5, 0]);
    lanterns.push([side * (GRID_HALF_W + 0.9), shoreTop, finZ0 - 0.9, 2.5, 0]);
    lanterns.push([side * 2.6, shoreTop, finZ0 - 1.4, 2.2, 0]);
  }
  batch('lantern', lanterns);
  // A few snowy pines on the shore corners and the big skerries.
  const pines: [number, number, number, number, number][] = [];
  for (const side of [-1, 1]) {
    pines.push([side * (SHORE_HALF_W - 1.4), shoreTop, finZ1 + 1.6, 1.3 + rng() * 0.3, rng() * 6]);
    pines.push([side * (SHORE_HALF_W - 3.2), shoreTop, finZ1 + 1.1, 1.0 + rng() * 0.3, rng() * 6]);
  }
  for (const r of rocks) {
    if (r.sx > 7 && Math.abs(r.x) < 40 && rng() < 0.6) pines.push([r.x + (rng() - 0.5) * 2, r.y + r.sy * 0.85, r.z + (rng() - 0.5) * 2, 1 + rng() * 0.5, rng() * 6]);
  }
  batch('pine-tree-snowy', pines);

  return {
    update(_dt, time) {
      crown.rotation.y = time * 0.7;
      crown.position.y = CROWN_AT.y + Math.sin(time * 1.6) * 0.12;
      crownHalo.lookAt(camPos);
      crownHalo.scale.setScalar(1 + Math.sin(time * 2.2) * 0.06);
      placeMist(time);
    },
    dispose() {
      disposed = true;
      mist.dispose();
      for (const o of owned) o.dispose();
    },
  };
}
