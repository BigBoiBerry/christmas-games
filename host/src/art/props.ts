// Prop catalogue: Kenney Holiday Kit (CC0) GLBs re-materialed to the kit's look, plus procedural
// props for what the pack lacks (lamp post, cabin, sleigh, star, ornament, fairy lights).
// Every template is normalised: meshes merged per material, origin at base centre, real metres.
// prop() returns cheap clones (shared geometry + materials).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropName } from './types';
import { getMaterial, getGiftWrap } from './materials';
import { applyArtShader } from './shaders';
import * as N from './norsk-props';
import * as S from './sorland-props';

const K = {
  tree: new URL('../../../assets/art/kenney-holiday/tree.glb', import.meta.url).href,
  treeSnowA: new URL('../../../assets/art/kenney-holiday/tree-snow-a.glb', import.meta.url).href,
  treeDecorated: new URL('../../../assets/art/kenney-holiday/tree-decorated-snow.glb', import.meta.url).href,
  presentA: new URL('../../../assets/art/kenney-holiday/present-a-cube.glb', import.meta.url).href,
  presentB: new URL('../../../assets/art/kenney-holiday/present-b-cube.glb', import.meta.url).href,
  presentRect: new URL('../../../assets/art/kenney-holiday/present-a-rectangle.glb', import.meta.url).href,
  presentRound: new URL('../../../assets/art/kenney-holiday/present-b-round.glb', import.meta.url).href,
  caneRed: new URL('../../../assets/art/kenney-holiday/candy-cane-red.glb', import.meta.url).href,
  caneGreen: new URL('../../../assets/art/kenney-holiday/candy-cane-green.glb', import.meta.url).href,
  snowman: new URL('../../../assets/art/kenney-holiday/snowman.glb', import.meta.url).href,
  fence: new URL('../../../assets/art/kenney-holiday/cabin-fence.glb', import.meta.url).href,
  rocks: new URL('../../../assets/art/kenney-holiday/rocks-large.glb', import.meta.url).href,
  reindeer: new URL('../../../assets/art/kenney-holiday/reindeer.glb', import.meta.url).href,
  loco: new URL('../../../assets/art/kenney-holiday/train-locomotive.glb', import.meta.url).href,
  wagon: new URL('../../../assets/art/kenney-holiday/train-wagon.glb', import.meta.url).href,
  nutcracker: new URL('../../../assets/art/kenney-holiday/nutcracker.glb', import.meta.url).href,
  sock: new URL('../../../assets/art/kenney-holiday/sock-red-cane.glb', import.meta.url).href,
  gingerbread: new URL('../../../assets/art/kenney-holiday/gingerbread-man.glb', import.meta.url).href,
  wreath: new URL('../../../assets/art/kenney-holiday/wreath-decorated.glb', import.meta.url).href,
  snowPile: new URL('../../../assets/art/kenney-holiday/snow-pile.glb', import.meta.url).href,
  bench: new URL('../../../assets/art/kenney-holiday/bench.glb', import.meta.url).href,
};
const COLORMAP = new URL('../../../assets/art/kenney-holiday/Textures/colormap.png', import.meta.url).href;

/** `raw`: built in real metres around a meaningful origin — no rescale, no recentring. */
type Source = { glb: string; height: number; rotY?: number } | { build: () => THREE.Object3D; height: number; raw?: boolean } | { compose: () => Promise<THREE.Object3D>; height: number };

/** Target heights in metres (characters are ~1.4 m). */
const CATALOGUE: Record<PropName, Source> = {
  'pine-tree': { glb: K.tree, height: 3.2 },
  'pine-tree-snowy': { glb: K.treeSnowA, height: 3.3 },
  'tree-decorated': { glb: K.treeDecorated, height: 3.4 },
  present: { glb: K.presentA, height: 0.55 },
  'present-tall': { glb: K.presentRect, height: 0.8 },
  'present-round': { glb: K.presentRound, height: 0.6 },
  'present-stack': { compose: composeStack, height: 1.15 },
  'candy-cane': { glb: K.caneRed, height: 1.5 },
  'candy-cane-green': { glb: K.caneGreen, height: 1.5 },
  snowman: { glb: K.snowman, height: 1.6 },
  'lamp-post': { build: buildLampPost, height: 3.0 },
  fence: { glb: K.fence, height: 1.0 },
  'rock-snowy': { glb: K.rocks, height: 1.3 },
  cabin: { build: buildCabin, height: 4.6 },
  sleigh: { build: buildSleigh, height: 1.35 },
  reindeer: { glb: K.reindeer, height: 1.7 },
  'toy-train': { glb: K.loco, height: 1.3, rotY: -Math.PI / 2 },
  'train-wagon': { glb: K.wagon, height: 1.1, rotY: -Math.PI / 2 },
  nutcracker: { glb: K.nutcracker, height: 2.0 },
  ornament: { build: buildOrnament, height: 0.5 },
  star: { build: buildStar, height: 1.0 },
  stocking: { glb: K.sock, height: 0.7 },
  'gingerbread-man': { glb: K.gingerbread, height: 1.0 },
  wreath: { glb: K.wreath, height: 0.9 },
  'fairy-lights': { build: buildFairyLights, height: 0 },
  'snow-pile': { glb: K.snowPile, height: 0.6 },
  bench: { glb: K.bench, height: 0.9 },
  // Norwegian Christmas re-theme (procedural, norsk-props.ts)
  'red-cabin': { build: N.buildRedCabin, height: 5 },
  stabbur: { build: N.buildStabbur, height: 4 },
  julenek: { build: N.buildJulenek, height: 2.2 },
  julebukk: { build: N.buildJulebukk, height: 1.2 },
  nisse: { build: N.buildNisse, height: 1.0 },
  troll: { build: N.buildTroll, height: 3 },
  'birch-tree': { build: N.buildBirch, height: 4.5 },
  lantern: { build: N.buildLantern, height: 0.5 },
  'flag-garland': { build: N.buildFlagGarland, height: 0 },
  kicksled: { build: N.buildKicksled, height: 1.0 },
  'cheese-wheel': { build: N.buildCheeseWheel, height: 0.4 },
  'gingerbread-house': { build: N.buildGingerbreadHouse, height: 1.2 },
  'ring-cake': { build: N.buildRingCake, height: 0.9 },
  'stave-church': { build: N.buildStaveChurch, height: 14 },
  rowboat: { build: N.buildRowboat, height: 0.9 },
  'paper-star': { build: N.buildPaperStar, height: 0.6 },
  'wooden-sign': { build: N.buildWoodenSign, height: 1.6 },
  // Sørlandet coast (procedural, sorland-props.ts)
  lighthouse: { build: S.buildLighthouse, height: 21, raw: true }, // tower axis at the origin
  'white-house': { build: S.buildWhiteHouse, height: 9.2 },
  boathouse: { build: S.buildBoathouse, height: 5.3 },
  'stone-church': { build: S.buildStoneChurch, height: 12 },
  'pharmacy-house': { build: S.buildPharmacyHouse, height: 8 },
  skerry: { build: S.buildSkerry, height: 3, raw: true }, // origin = waterline centre, top at y≈1
  sailboat: { build: S.buildSailboat, height: 0 }, // real metres (keel at 0, mast ~4.6 m)
  'signal-flag': { build: S.buildSignalFlag, height: 3.2 },
};

// ---- Kenney material ---------------------------------------------------------------------------

let kenneyMat: Promise<THREE.MeshStandardMaterial> | null = null;
function kenneyMaterial(): Promise<THREE.MeshStandardMaterial> {
  kenneyMat ??= makeKenneyMaterial();
  return kenneyMat;
}
async function makeKenneyMaterial(): Promise<THREE.MeshStandardMaterial> {
  const tex = await new THREE.TextureLoader().loadAsync(COLORMAP);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0, envMapIntensity: 0.9 });
  m.name = 'art:kenney';
  // slightly richer palette + snow glints on near-white texels
  applyArtShader(m, { sparkle: 0.8, sparkleWhiteOnly: true, rim: 1.0 });
  return m;
}

const manager = new THREE.LoadingManager();
manager.setURLModifier((url) => (url.endsWith('colormap.png') ? COLORMAP : url));
const loader = new GLTFLoader(manager);

async function loadKenney(url: string): Promise<THREE.Object3D> {
  const [gltf, mat] = await Promise.all([loader.loadAsync(url), kenneyMaterial()]);
  const root = gltf.scene;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const old = m.material as THREE.MeshStandardMaterial;
    old.map?.dispose();
    old.dispose();
    m.material = mat;
  });
  return root;
}

// ---- normalisation -------------------------------------------------------------------------------

/** Bake transforms, merge meshes per material, scale to `height`, origin at base centre. */
function finalize(src: THREE.Object3D, height: number, raw = false): THREE.Group {
  src.updateMatrixWorld(true);
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  src.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    let g = m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.morphAttributes = {};
    const mat = m.material as THREE.Material;
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat)!.push(g);
  });
  const out = new THREE.Group();
  const box = new THREE.Box3();
  const merged: [THREE.BufferGeometry, THREE.Material][] = [];
  for (const [mat, gs] of byMat) {
    const g = gs.length === 1 ? gs[0] : mergeGeometries(gs)!;
    g.computeBoundingBox();
    box.union(g.boundingBox!);
    merged.push([g, mat]);
  }
  const size = box.getSize(new THREE.Vector3());
  const s = !raw && height > 0 && size.y > 0 ? height / size.y : 1;
  const c = raw ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
  const m4 = new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-c.x, raw ? 0 : -box.min.y, -c.z));
  for (const [g, mat] of merged) {
    g.applyMatrix4(m4);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    if (mat === S.signalClothTemplate()) mesh.name = 'cloth';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}

// ---- procedural props ----------------------------------------------------------------------------

const M = (name: Parameters<typeof getMaterial>[0], color?: THREE.ColorRepresentation, tileSize?: number) =>
  getMaterial(name, color !== undefined || tileSize !== undefined ? { color, tileSize } : undefined);
function mesh(g: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}

function buildLampPost(): THREE.Object3D {
  const g = new THREE.Group();
  const iron = M('metal', '#2f4a40');
  g.add(mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.35, 12), iron, 0, 0.175));
  g.add(mesh(new THREE.CylinderGeometry(0.075, 0.1, 2.35, 10), iron, 0, 1.5));
  g.add(mesh(new THREE.SphereGeometry(0.11, 10, 8), iron, 0, 0.45));
  g.add(mesh(new THREE.CylinderGeometry(0.16, 0.1, 0.12, 10), iron, 0, 2.62));
  // lantern
  g.add(mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.42, 6), M('glow-warm'), 0, 2.9));
  g.add(mesh(new THREE.ConeGeometry(0.3, 0.22, 6), iron, 0, 3.22));
  g.add(mesh(new THREE.SphereGeometry(0.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M('snow'), 0, 3.24));
  // candy-stripe ribbon around the post + a red bow
  g.add(mesh(new THREE.TorusGeometry(0.1, 0.035, 6, 14), M('felt-red'), 0, 2.3, 0, Math.PI / 2));
  g.add(mesh(new THREE.SphereGeometry(0.09, 8, 6), M('felt-red'), 0.1, 2.3, 0.05));
  g.add(mesh(new THREE.SphereGeometry(0.09, 8, 6), M('felt-red'), -0.1, 2.3, 0.05));
  return g;
}

function buildCabin(): THREE.Object3D {
  const g = new THREE.Group();
  const W = 5;
  const D = 4;
  const H = 2.6;
  const logR = 0.18;
  const wood = M('wood', '#e0a878', 1.4);
  // log walls: horizontal cylinders on all four sides
  const logs: THREE.BufferGeometry[] = [];
  const n = Math.round(H / (logR * 2));
  for (let i = 0; i < n; i++) {
    const y = logR + i * logR * 2;
    for (const [len, x, z, ry] of [
      [W + 0.5, 0, D / 2, 0],
      [W + 0.5, 0, -D / 2, 0],
      [D + 0.5, W / 2, 0, Math.PI / 2],
      [D + 0.5, -W / 2, 0, Math.PI / 2],
    ] as const) {
      const c = new THREE.CylinderGeometry(logR, logR, len, 8);
      c.applyMatrix4(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
      c.applyMatrix4(new THREE.Matrix4().makeRotationY(ry));
      c.applyMatrix4(new THREE.Matrix4().makeTranslation(x, y, z));
      logs.push(c.toNonIndexed());
    }
  }
  // fill (so you can't see through between logs)
  g.add(mesh(mergeGeometries(logs)!, wood));
  g.add(mesh(new THREE.BoxGeometry(W - 0.1, H, D - 0.1), M('dark-wood'), 0, H / 2));
  // gable triangles
  const tri = new THREE.Shape();
  tri.moveTo(-D / 2 - 0.1, 0);
  tri.lineTo(D / 2 + 0.1, 0);
  tri.lineTo(0, 1.7);
  tri.lineTo(-D / 2 - 0.1, 0);
  for (const x of [W / 2 - 0.15, -W / 2 + 0.15]) {
    const gg = new THREE.ExtrudeGeometry(tri, { depth: 0.3, bevelEnabled: false });
    gg.translate(0, 0, -0.15);
    g.add(mesh(gg, wood, x, H, 0, 0, Math.PI / 2));
  }
  // roof slabs + thick snow
  const pitch = Math.atan2(1.7, D / 2);
  const slabLen = Math.hypot(1.7, D / 2) + 0.55;
  for (const side of [1, -1]) {
    const cz = (side * (D / 2 + 0.05)) / 2;
    const roof = mesh(new THREE.BoxGeometry(W + 1.0, 0.16, slabLen), M('felt-red'), 0, H + 0.9, cz * 1.04, side * pitch, 0, 0);
    g.add(roof);
    const snow = mesh(new THREE.BoxGeometry(W + 1.1, 0.26, slabLen + 0.05, 1, 1, 1), M('snow'), 0, H + 1.1, cz * 1.04 - side * 0.02, side * pitch, 0, 0);
    snow.geometry.translate(0, 0.0, 0);
    g.add(snow);
  }
  // chimney
  g.add(mesh(new THREE.BoxGeometry(0.55, 1.4, 0.55), M('gingerbread', '#d8a080', 0.8), 1.4, H + 1.5, -0.7));
  g.add(mesh(new THREE.BoxGeometry(0.7, 0.18, 0.7), M('snow'), 1.4, H + 2.27, -0.7));
  // door + windows (front = +Z)
  g.add(mesh(new THREE.BoxGeometry(0.95, 1.75, 0.12), M('felt-green'), 0, 0.88, D / 2 + 0.17));
  g.add(mesh(new THREE.SphereGeometry(0.05, 8, 6), M('gold'), 0.3, 0.9, D / 2 + 0.25));
  g.add(mesh(new THREE.TorusGeometry(0.22, 0.07, 8, 16), M('pine'), 0, 1.35, D / 2 + 0.26));
  for (const x of [-1.6, 1.6]) {
    g.add(mesh(new THREE.BoxGeometry(0.95, 0.85, 0.08), M('glow-warm'), x, 1.35, D / 2 + 0.19));
    g.add(mesh(new THREE.BoxGeometry(1.15, 0.1, 0.2), M('snow'), x, 0.88, D / 2 + 0.22));
    g.add(mesh(new THREE.BoxGeometry(0.08, 0.85, 0.1), M('dark-wood'), x, 1.35, D / 2 + 0.24));
    g.add(mesh(new THREE.BoxGeometry(0.95, 0.08, 0.1), M('dark-wood'), x, 1.35, D / 2 + 0.24));
  }
  for (const x of [W / 2 + 0.19, -W / 2 - 0.19]) g.add(mesh(new THREE.BoxGeometry(0.08, 0.85, 0.95), M('glow-warm'), x, 1.35, 0));
  return g;
}

function buildSleigh(): THREE.Object3D {
  const g = new THREE.Group();
  // side profile (z = forward), extruded across x
  const s = new THREE.Shape();
  s.moveTo(-1.1, 0.35);
  s.lineTo(0.75, 0.35);
  s.quadraticCurveTo(1.25, 0.4, 1.2, 0.95);
  s.quadraticCurveTo(1.15, 1.2, 0.95, 1.05);
  s.quadraticCurveTo(0.85, 0.75, 0.55, 0.72);
  s.lineTo(-0.5, 0.72);
  s.quadraticCurveTo(-0.85, 0.75, -0.95, 1.3);
  s.quadraticCurveTo(-1.2, 1.35, -1.2, 1.0);
  s.lineTo(-1.1, 0.35);
  const body = new THREE.ExtrudeGeometry(s, { depth: 1.1, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 3, curveSegments: 10 });
  body.translate(0, 0, -0.55);
  body.rotateY(Math.PI / 2);
  g.add(mesh(body, M('red-plastic')));
  // seat cushion + gold trim
  g.add(mesh(new THREE.BoxGeometry(1.0, 0.16, 0.9), M('felt-green'), 0, 0.8, -0.35));
  g.add(mesh(new THREE.BoxGeometry(1.24, 0.06, 1.9), M('gold'), 0, 0.72, -0.05));
  // runners
  for (const x of [-0.5, 0.5]) {
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, 0.32, -1.0),
      new THREE.Vector3(x, 0.06, -0.8),
      new THREE.Vector3(x, 0.05, 0.6),
      new THREE.Vector3(x, 0.15, 1.2),
      new THREE.Vector3(x, 0.45, 1.35),
      new THREE.Vector3(x, 0.55, 1.15),
    ]);
    g.add(mesh(new THREE.TubeGeometry(path, 24, 0.045, 6), M('gold')));
    for (const z of [-0.6, 0.6]) g.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.32, 6), M('gold'), x, 0.21, z));
  }
  // a sack of presents in the back
  g.add(mesh(new THREE.SphereGeometry(0.42, 12, 10), M('felt-red', '#8a5a3a'), 0, 1.05, -0.65));
  g.add(mesh(new THREE.BoxGeometry(0.35, 0.35, 0.35), getGiftWrap('#2e7bd6', '#ffd54a'), 0.25, 1.35, -0.6, 0, 0.4));
  return g;
}

function buildOrnament(): THREE.Object3D {
  const g = new THREE.Group();
  g.add(mesh(new THREE.SphereGeometry(0.22, 24, 16), M('red-plastic'), 0, 0.22));
  g.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.07, 12), M('gold'), 0, 0.46));
  g.add(mesh(new THREE.TorusGeometry(0.035, 0.01, 6, 12), M('gold'), 0, 0.52));
  return g;
}

let starMat: THREE.MeshStandardMaterial | null = null;
function buildStar(): THREE.Object3D {
  const s = new THREE.Shape();
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? 0.5 : 0.22;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.05, bevelSegments: 3 });
  geo.translate(0, 0, -0.05);
  if (!starMat) {
    starMat = new THREE.MeshStandardMaterial({ color: '#ffd24a', metalness: 0.85, roughness: 0.25, emissive: '#ffb020', emissiveIntensity: 1.6 });
    starMat.name = 'art:star';
    applyArtShader(starMat, { rim: 1.2 });
  }
  const g = new THREE.Group();
  g.add(mesh(geo, starMat));
  return g;
}

const FAIRY_COLORS = ['#ff4a4a', '#ffd24a', '#4ad16a', '#4aa8ff', '#ff7ad9'];
let fairyMats: THREE.MeshBasicMaterial[] | null = null;
function buildFairyLights(): THREE.Object3D {
  const g = new THREE.Group();
  const L = 4;
  const sag = 0.45;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    pts.push(new THREE.Vector3(t * L - L / 2, -sag * 4 * t * (1 - t), 0));
  }
  g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.012, 4), M('rubber', '#1d3b26')));
  fairyMats ??= FAIRY_COLORS.map((c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(4) }));
  const bulbs = fairyMats.map(() => [] as THREE.BufferGeometry[]);
  const N = 14;
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) / N;
    const b = new THREE.SphereGeometry(0.045, 8, 6);
    b.scale(1, 1.35, 1);
    b.translate(t * L - L / 2, -sag * 4 * t * (1 - t) - 0.05, 0);
    bulbs[i % bulbs.length].push(b);
  }
  bulbs.forEach((gs, i) => g.add(mesh(mergeGeometries(gs)!, fairyMats![i])));
  return g;
}

async function composeStack(): Promise<THREE.Object3D> {
  const [a, b, c] = await Promise.all([loadKenney(K.presentRect), loadKenney(K.presentB), loadKenney(K.presentRound)]);
  const g = new THREE.Group();
  const fa = finalize(a, 0.6);
  const fb = finalize(b, 0.45);
  const fc = finalize(c, 0.38);
  fa.scale.set(1.25, 1, 1.25);
  fb.position.set(0.05, 0.6, 0.02);
  fb.rotation.y = 0.5;
  fc.position.set(0.55, 0, 0.35);
  fc.rotation.y = -0.3;
  g.add(fa, fb, fc);
  return g;
}

// ---- fallbacks ---------------------------------------------------------------------------------------

function fallback(name: PropName): THREE.Object3D {
  const g = new THREE.Group();
  if (name.includes('tree')) {
    g.add(mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.6, 8), M('dark-wood'), 0, 0.3));
    for (let i = 0; i < 3; i++) g.add(mesh(new THREE.ConeGeometry(1.1 - i * 0.28, 1.2, 10), M('pine'), 0, 0.9 + i * 0.7));
  } else if (name.includes('present')) {
    g.add(mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), getGiftWrap('#d62828', '#ffd54a'), 0, 0.25));
  } else if (name === 'snowman' || name === 'snow-pile' || name === 'rock-snowy') {
    g.add(mesh(new THREE.SphereGeometry(0.5, 16, 12), M('snow'), 0, 0.45));
    if (name === 'snowman') g.add(mesh(new THREE.SphereGeometry(0.35, 16, 12), M('snow'), 0, 1.1));
  } else if (name.startsWith('candy-cane')) {
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 10), M('candy-stripe'), 0, 0.6));
  } else {
    g.add(mesh(new THREE.CapsuleGeometry(0.25, 0.6, 4, 10), M('red-plastic'), 0, 0.55));
  }
  return g;
}

// ---- public -----------------------------------------------------------------------------------------

const templates = new Map<PropName, Promise<THREE.Group>>();

export function loadTemplate(name: PropName): Promise<THREE.Group> {
  let p = templates.get(name);
  if (!p) {
    const src = CATALOGUE[name];
    const make = async (): Promise<THREE.Group> => {
      if (!src) return finalize(fallback(name), 1);
      try {
        if ('glb' in src) {
          const o = await loadKenney(src.glb);
          if (src.rotY) o.rotation.y = src.rotY;
          return finalize(o, src.height);
        }
        if ('compose' in src) return finalize(await src.compose(), src.height);
        const t = finalize(src.build(), src.height, 'raw' in src && src.raw);
        if (name === 'lighthouse') t.userData.beamOrigin = S.LIGHTHOUSE_BEAM_ORIGIN.toArray();
        return t;
      } catch (e) {
        console.warn(`[art] prop ${name} failed, using fallback`, e);
        return finalize(fallback(name), 'height' in src ? src.height || 1 : 1);
      }
    };
    p = make();
    templates.set(name, p);
  }
  return p;
}

export async function prop(name: PropName): Promise<THREE.Object3D> {
  const t = await loadTemplate(name);
  const c = t.clone();
  c.name = `prop:${name}`;
  // signal-flag: every clone gets its own cloth material, so rounds can recolour it freely
  const cloth = c.getObjectByName('cloth') as THREE.Mesh | undefined;
  if (cloth) cloth.material = S.signalClothMaterial();
  return c;
}

export async function propInstanced(name: PropName, transforms: THREE.Matrix4[]): Promise<THREE.Object3D> {
  const t = await loadTemplate(name);
  const g = new THREE.Group();
  g.name = `props:${name}`;
  g.userData = { ...t.userData };
  for (const child of t.children) {
    const m = child as THREE.Mesh;
    const im = new THREE.InstancedMesh(m.geometry, m.name === 'cloth' ? S.signalClothMaterial() : m.material, Math.max(1, transforms.length));
    im.name = m.name;
    transforms.forEach((tr, i) => im.setMatrixAt(i, tr));
    im.count = transforms.length;
    im.castShadow = true;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    g.add(im);
  }
  return g;
}

export const PROP_NAMES = Object.keys(CATALOGUE) as PropName[];
