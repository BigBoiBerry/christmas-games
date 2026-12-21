// Dev-only art gallery: /host/src/art/gallery.html?preset=<name>
//   preset=lobby|snowy-day|workshop|frozen-lake-dusk|village-night|starry-night
//   cam=front|wide|hero|props|sky     quality=low|medium|high     n=<characters>
//   t=<sec>  simulate this long at 60 Hz, render once, set window.__galleryReady (screenshots)
//   fx=1     fire puff/confetti/sparkle effects     hud=0  hide the overlay
// A sample course chunk uses EVERY material and prop, with real characters (test faces).
import * as THREE from 'three';
import { PLAYER_COLORS, type AvatarRef, type PlayerProfile } from '../../../shared/protocol';
import { createCharacterVisual } from '../character';
import type { CharacterVisual, LocomotionSample } from '../character/types';
import { createArtKit } from './index';
import { PROP_NAMES } from './props';
import { RECIPES } from './materials';
import type { EnvironmentPreset, MaterialName, PropName, Quality } from './types';

declare global {
  interface Window {
    __galleryReady?: boolean;
    __galleryStats?: unknown;
  }
}

const q = new URLSearchParams(location.search);
const PRESET = (q.get('preset') ?? 'snowy-day') as EnvironmentPreset;
const CAM = q.get('cam') ?? 'front';
const QUALITY = (q.get('quality') ?? 'medium') as Quality;
const N = Number(q.get('n') ?? 8);
const FIXED_T = q.has('t') ? Number(q.get('t')) : null;
const FX = q.get('fx') === '1';
const LINEUP = q.get('lineup') === '1' || CAM.startsWith('lineup') || CAM.startsWith('coast');
const PRESETS: EnvironmentPreset[] = ['lobby', 'snowy-day', 'workshop', 'frozen-lake-dusk', 'village-night', 'starry-night', 'fjord-dock', 'mountain-farm', 'skerry-coast', 'white-town'];
// Sørlandet coast props (?cam=coast | coast-close | coast-wide)
const COAST = CAM.startsWith('coast');
// Norwegian props, shown in a lineup (?cam=lineup | lineup-close | lineup-big)
const LINEUP_SMALL: PropName[] = ['lantern', 'paper-star', 'cheese-wheel', 'ring-cake', 'gingerbread-house', 'nisse', 'julebukk', 'kicksled', 'wooden-sign', 'rowboat', 'julenek'];
const LINEUP_BIG: PropName[] = ['birch-tree', 'troll', 'stabbur', 'red-cabin', 'flag-garland'];

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(QUALITY === 'low' ? 0.75 : 1);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.info.autoReset = false;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 600);
const kit = createArtKit({ quality: QUALITY });
kit.setQuality(QUALITY);
const post = kit.createPostFX(renderer, scene, camera);
post.setSize(innerWidth, innerHeight);

// ---- the course chunk -----------------------------------------------------------------------
const root = new THREE.Group();
root.name = 'round:gallery';
scene.add(root);

function box(mat: MaterialName, w: number, h: number, d: number, x: number, y: number, z: number, tile?: number, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), kit.material(mat, tile ? { tileSize: tile } : undefined));
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = m.receiveShadow = true;
  root.add(m);
  return m;
}
function cyl(mat: MaterialName, r: number, h: number, x: number, y: number, z: number, seg = 20, color?: string) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), kit.material(mat, color ? { color } : undefined));
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  root.add(m);
  return m;
}

// Course runs toward -Z; the camera sits at -Z looking back (+Z) at the faces.
if (COAST) {
  box('snow', 70, 2, 34, 0, -1, 21, 4); // shore (top at y=0, from z=4 back)
  box('water', 70, 0.1, 40, 0, -0.65, -16, 8); // sea in front
} else box('snow', LINEUP ? 40 : 26, 2, LINEUP ? 44 : 30, 0, -1, 4, 4); // main snowy platform, top at y=0
if (!LINEUP) buildCourse();
function buildCourse() {
box('packed-snow', 5, 0.06, 30, 0, 0.03, 4, 3); // the trodden path
box('ice', 5, 0.08, 5, 8, 0.04, -3, 3); // slippery ice patch
// water pool (sunken) with an icing rim
box('water', 5, 0.1, 4, -8, -0.2, -4, 6);
for (const [w, d, x, z] of [[5.6, 0.3, -8, -6.15], [5.6, 0.3, -8, -1.85], [0.3, 4, -10.65, -4], [0.3, 4, -5.35, -4]] as const) box('icing', w, 0.35, d, x, 0.1, z, 1.2);
// gingerbread stairs + icing ramp
box('gingerbread', 3, 0.6, 2, 8, 0.3, 6, 1.5);
box('gingerbread', 3, 1.2, 2, 8, 0.6, 8, 1.5);
box('gingerbread', 3, 1.8, 2, 8, 0.9, 10, 1.5);
{
  const ramp = new THREE.Mesh(new THREE.BoxGeometry(3, 0.3, 5), kit.material('icing', { tileSize: 2 }));
  ramp.position.set(-8, 0.9, 9);
  ramp.rotation.x = -0.35;
  ramp.castShadow = ramp.receiveShadow = true;
  root.add(ramp);
}
// wood platform on dark-wood posts
box('wood', 5, 0.3, 3, 0, 1.6, 14, 1.6);
for (const [x, z] of [[-2.2, 12.8], [2.2, 12.8], [-2.2, 15.2], [2.2, 15.2]]) box('dark-wood', 0.3, 1.6, 0.3, x, 0.8, z, 1);
// conveyor: metal frame + rubber belt
box('metal', 0.25, 0.5, 6, -3.4, 0.25, 4, 1);
box('metal', 0.25, 0.5, 6, -5.6, 0.25, 4, 1);
box('rubber', 2, 0.1, 6, -4.5, 0.45, 4, 1.2);
// candy-stripe arch (start gate) + felt banner + gold bar
cyl('candy-stripe', 0.18, 4, -3, 2, 6, 20);
cyl('candy-stripe', 0.18, 4, 3, 2, 6, 20);
box('felt-red', 6.4, 0.7, 0.2, 0, 3.7, 6, 0.6);
box('gold', 6.6, 0.12, 0.25, 0, 3.3, 6, 0.6);
box('felt-green', 1.6, 1.0, 0.15, 6, 0.5, 13, 0.6);
// plastic bumpers
cyl('red-plastic', 0.55, 1.0, 4.5, 0.5, 1, 24);
cyl('green-plastic', 0.55, 1.0, -4.5, 0.5, -1, 24);
// pine hedge
for (let i = 0; i < 3; i++) {
  const c = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.8, 10), kit.material('pine'));
  c.position.set(11, 0.9, 2 + i * 2);
  c.castShadow = c.receiveShadow = true;
  root.add(c);
}
// gold coins
for (let i = 0; i < 5; i++) {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 24), kit.material('gold'));
  c.position.set(-1 + i * 0.5, 1.2 + Math.sin(i) * 0.15, -4);
  c.rotation.x = Math.PI / 2;
  c.rotation.z = i * 0.4;
  c.castShadow = true;
  root.add(c);
}
// glowing bulbs along the gate
for (let i = 0; i < 9; i++) {
  const b = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), kit.material(i % 2 ? 'glow-warm' : 'glow-cold'));
  b.position.set(-2.6 + i * 0.65, 3.25 - Math.sin((i / 8) * Math.PI) * 0.25, 5.8);
  root.add(b);
}
// gift boxes
const GIFTS: [string, string][] = [['#d62839', '#f2c14e'], ['#2a9d5a', '#ffffff'], ['#3a86ff', '#ff4d6d'], ['#ffd23f', '#d62839'], ['#9b5de5', '#f2c14e'], ['#ffffff', '#d62839']];
GIFTS.forEach(([c, r], i) => {
  const s = 0.45 + (i % 3) * 0.15;
  const m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), kit.giftWrap(c, r));
  m.position.set(-3.5 + i * 1.3, s / 2, -2.2 + (i % 2) * 0.5);
  m.rotation.y = i * 0.5;
  m.castShadow = m.receiveShadow = true;
  root.add(m);
});
}

// props: an arc behind the characters, plus a few framing the course
async function placeCoast() {
  await kit.preload(['lighthouse', 'white-house', 'boathouse', 'stone-church', 'pharmacy-house', 'skerry', 'sailboat', 'signal-flag']);
  const put = async (name: PropName, x: number, y: number, z: number, ry = Math.PI, s = 1) => {
    const o = await kit.prop(name);
    o.position.set(x, y, z);
    o.rotation.y = ry;
    o.scale.setScalar(s);
    root.add(o);
    return o;
  };
  // front row: skerries with a signal flag + sailboat; back row: the buildings
  await put('skerry', -9, -0.6, -2, 0.4);
  await put('skerry', -2.5, -0.6, -3, 2.0);
  (await put('signal-flag', -2.5, 0.45, -3, Math.PI * 0.75)).getObjectByName('cloth');
  const flag2 = await put('signal-flag', -9, 0.45, -2, Math.PI);
  ((flag2.getObjectByName('cloth') as THREE.Mesh).material as THREE.MeshStandardMaterial).color.set('#2e7bd6');
  await put('sailboat', 4, 0, -3.5, Math.PI * 0.6);
  await put('boathouse', 11, 0, 0, Math.PI * 0.85);
  await put('white-house', -12, 0, 9, Math.PI);
  await put('pharmacy-house', -1, 0, 10, Math.PI * 1.15);
  await put('lighthouse', 9, 0, 14, Math.PI * 1.1);
  await put('stone-church', -22, 0, 30, Math.PI * 0.85);
}

async function placeLineup() {
  if (COAST) return placeCoast();
  await kit.preload([...LINEUP_SMALL, ...LINEUP_BIG, 'stave-church']);
  const put = async (name: PropName, x: number, y: number, z: number, ry = Math.PI) => {
    const o = await kit.prop(name);
    o.position.set(x, y, z);
    o.rotation.y = ry;
    root.add(o);
    return o;
  };
  await Promise.all(LINEUP_SMALL.map((n, i) => put(n, (i - (LINEUP_SMALL.length - 1) / 2) * 1.45, n === 'paper-star' ? 0.9 : 0, -4 + (i % 2) * 0.6, n === 'julebukk' || n === 'kicksled' || n === 'rowboat' ? Math.PI * 0.75 : Math.PI)));
  await put('birch-tree', -10, 0, 5);
  await put('troll', -5.5, 0, 4);
  await put('stabbur', 0, 0, 6);
  await put('red-cabin', 7.5, 0, 6);
  await put('flag-garland', -1, 2.6, 2.4, 0);
  await put('stave-church', -4, 0, 26, Math.PI * 0.85);
  await put('birch-tree', 12, 0, 8);
}

async function placeProps() {
  if (LINEUP) return placeLineup();
  await kit.preload(PROP_NAMES);
  const n = PROP_NAMES.length;
  await Promise.all(
    PROP_NAMES.map(async (name: PropName, i) => {
      const o = await kit.prop(name);
      const sz = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
      ((window as unknown as { __propSizes: Record<string, string> }).__propSizes ??= {})[name] = `${sz.x.toFixed(2)} x ${sz.y.toFixed(2)} x ${sz.z.toFixed(2)}`;
      const a = ((i + 0.5) / n - 0.5) * Math.PI * 0.9;
      const r = name === 'stave-church' ? 34 : name === 'cabin' || name === 'red-cabin' || name === 'stabbur' ? 16 : name.includes('tree') || name === 'troll' ? 12.5 : 9.5;
      o.position.set(Math.sin(a) * r, 0, 4 + Math.cos(a) * r);
      if (name === 'flag-garland') o.position.y = 2.2;
      if (name === 'fairy-lights') o.position.y = 2.2;
      o.rotation.y = a + Math.PI;
      root.add(o);
    }),
  );
  // instanced props: one draw call for a row of trees
  const mats: THREE.Matrix4[] = [];
  for (let i = 0; i < 10; i++) mats.push(new THREE.Matrix4().compose(new THREE.Vector3(-12 + (i % 2) * 1.5, 0, -8 + i * 2.6), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), i), new THREE.Vector3(1, 1, 1).multiplyScalar(0.8 + (i % 3) * 0.15)));
  root.add(await kit.propInstanced('pine-tree-snowy', mats));
}

// ---- characters -----------------------------------------------------------------------------------
const NAMES = ['Mia', 'Olav', 'Leo', 'Dad', 'Ingrid', 'Sam', 'Nora', 'Jonas', 'Ella', 'Aksel', 'Frida', 'Grandma'];
const FACES = ['mia', 'grandpa', 'leo', 'dad'].map((n) => `/assets/characters/test-faces/${n}.png`);
const chars: CharacterVisual[] = [];
async function placeCharacters() {
  if (LINEUP) return;
  for (let i = 0; i < N; i++) {
    const avatar: AvatarRef = i % 4 === 3 && i > 4 ? { status: 'none' } : { status: 'ready', faceUrl: FACES[i % FACES.length] };
    const profile: PlayerProfile = { id: `g${i}`, name: NAMES[i % NAMES.length], color: PLAYER_COLORS[i % PLAYER_COLORS.length], colorIndex: i % PLAYER_COLORS.length, avatar, connected: true };
    const v = await createCharacterVisual({ profile, quality: QUALITY === 'low' ? 'low' : 'high' });
    const row = i < 6 ? 0 : 1;
    const col = row === 0 ? i : i - 6;
    const inRow = row === 0 ? Math.min(6, N) : N - 6;
    v.object.position.set((col - (inRow - 1) / 2) * 1.35 + row * 0.6, 0, 1 + row * 1.6);
    v.object.rotation.y = Math.PI; // face -Z (toward the front camera)
    scene.add(v.object);
    chars.push(v);
  }
}

// ---- camera -------------------------------------------------------------------------------------
function setCam() {
  const shots: Record<string, [THREE.Vector3, THREE.Vector3, number]> = {
    front: [new THREE.Vector3(0, 7.5, -11), new THREE.Vector3(0, 1.0, 3), 50],
    wide: [new THREE.Vector3(6, 14, -22), new THREE.Vector3(0, 0, 6), 50],
    hero: [new THREE.Vector3(1.2, 2.4, -4.2), new THREE.Vector3(0, 1.0, 1.5), 40],
    props: [new THREE.Vector3(0, 6, -6), new THREE.Vector3(0, 1.5, 10), 60],
    sky: [new THREE.Vector3(0, 3, -12), new THREE.Vector3(0, 9, 30), 60],
    lineup: [new THREE.Vector3(0, 5, -16), new THREE.Vector3(0, 2.2, 4), 55],
    'lineup-close': [new THREE.Vector3(0, 1.6, -9.5), new THREE.Vector3(0, 0.6, -3.5), 62],
    'lineup-big': [new THREE.Vector3(-1, 3.5, -7), new THREE.Vector3(-1, 2.6, 5), 70],
    coast: [new THREE.Vector3(0, 9, -24), new THREE.Vector3(0, 4.5, 8), 55],
    'coast-close': [new THREE.Vector3(-2, 3, -13), new THREE.Vector3(-2, 0.8, -2), 55],
    'coast-wide': [new THREE.Vector3(10, 16, -42), new THREE.Vector3(0, 4, 20), 55],
  };
  const [p, l, fov] = shots[CAM] ?? shots.front;
  camera.position.copy(p);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.lookAt(l);
}
setCam();

const env = kit.applyEnvironment(scene, PRESET);

// ---- HUD --------------------------------------------------------------------------------------------
const hud = document.getElementById('hud')!;
if (q.get('hud') === '0') hud.classList.add('hide');
const link = (k: string, v: string) => {
  const u = new URLSearchParams(location.search);
  u.set(k, v);
  u.delete('t');
  return `?${u.toString()}`;
};
hud.innerHTML =
  `<div>${PRESETS.map((p) => `<a href="${link('preset', p)}">${p === PRESET ? `<b>${p}</b>` : p}</a>`).join('')}</div>` +
  `<div>${['front', 'wide', 'hero', 'props', 'sky', 'lineup', 'lineup-close', 'lineup-big', 'coast', 'coast-close', 'coast-wide'].map((c) => `<a href="${link('cam', c)}">${c}</a>`).join('')} · ${['low', 'medium', 'high'].map((c) => `<a href="${link('quality', c)}">${c}</a>`).join('')} · <a href="${link('fx', FX ? '0' : '1')}">fx</a></div>` +
  `<div id="stats"></div><div style="opacity:.6">materials: ${Object.keys(RECIPES).length} · props: ${PROP_NAMES.length}</div>`;
const statsEl = document.getElementById('stats')!;

// ---- loop -----------------------------------------------------------------------------------------
const idle: LocomotionSample = { velocity: new THREE.Vector3(), grounded: true, state: 'ground', jumped: false, landed: false, carrying: false };
let fxT = 0;
function step(dt: number) {
  for (const c of chars) c.update(dt, idle);
  env.update(dt, camera);
  if (FX) {
    fxT -= dt;
    if (fxT <= 0) {
      fxT = 1.2;
      kit.effects.puff(scene, new THREE.Vector3(-2, 0, 0));
      kit.effects.sparkle(scene, new THREE.Vector3(2, 1.4, 0));
      kit.effects.confetti(scene, new THREE.Vector3(0, 2.5, 2));
    }
  }
  kit.effects.update(dt);
}
let frames = 0;
let acc = 0;
function render(dt: number) {
  renderer.info.reset();
  post.render(dt);
  const calls = renderer.info.render.calls;
  frames++;
  acc += dt;
  if (acc > 0.5) {
    statsEl.textContent = `${PRESET} · ${(frames / acc).toFixed(0)} fps · ${calls} draw calls · ${renderer.info.render.triangles} tris · ${renderer.info.programs?.length ?? 0} programs`;
    frames = 0;
    acc = 0;
  }
  window.__galleryStats = { calls, triangles: renderer.info.render.triangles, programs: renderer.info.programs?.length ?? 0, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries };
}

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  post.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

async function main() {
  await Promise.all([placeProps(), placeCharacters()]);
  if (FIXED_T !== null) {
    const dt = 1 / 60;
    for (let t = 0; t < FIXED_T; t += dt) step(dt);
    render(dt);
    render(dt);
    window.__galleryReady = true;
    return;
  }
  let last = performance.now();
  const loop = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    step(dt);
    render(dt);
    requestAnimationFrame(loop);
  };
  loop();
}
main();
