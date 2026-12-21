// Dev-only character showcase: /host/src/character/showcase.html
//
// URL params:
//   anim=idle|walk|run|circle|jump|fall|dive|tumble|getup|grab|carry|finished|eliminated|cycle
//   emote=wave|dance|laugh|cry|celebrate|sad|taunt   (all characters, repeating)
//   n=12            number of characters
//   cam=front|three|side|back|top|close|hero   camera preset   (orbit=<deg> to rotate)
//   faces=mixed|test|fallback|glb|neck (neck: an AI-style crop with neck+shoulders vs the clean one)
//   t=<sec>         simulate this many seconds at 60 Hz, render once and pause (screenshots)
//   deco=crown|team|ghost   decorations on some characters
//   quality=high|low  env=lobby|snowy-day|...  hud=0  layout=rows|ring|line
import * as THREE from 'three';
import { PLAYER_COLORS, type AvatarRef, type PlayerProfile } from '../../../shared/protocol';
import { createArtKit } from '../art';
import type { EnvironmentPreset } from '../art/types';
import { HAT_TYPES, createCharacterVisualDev, EMOTE_DURATION } from './index';
import type { CharacterEmote, CharacterVisual, LocomotionSample, MotorState } from './types';

const q = new URLSearchParams(location.search);
const ANIM = q.get('anim') ?? 'cycle';
const EMOTE = q.get('emote') as CharacterEmote | null;
const N = Number(q.get('n') ?? 12);
const CAM = q.get('cam') ?? 'three';
const ORBIT = Number(q.get('orbit') ?? 0);
const FACES = q.get('faces') ?? 'mixed';
const FIXED_T = q.has('t') ? Number(q.get('t')) : null;
const DECO = q.get('deco');
const QUALITY = (q.get('quality') ?? 'high') as 'high' | 'low';
const ENV = (q.get('env') ?? 'snowy-day') as EnvironmentPreset;
const LAYOUT = q.get('layout') ?? (N <= 4 ? 'line' : 'rows');
const YAW = THREE.MathUtils.degToRad(Number(q.get('yaw') ?? 0));
const SWAP_AT = q.has('swap') ? Number(q.get('swap')) : null;

const TEST_FACES = ['mia', 'grandpa', 'leo', 'dad'].map((n) => `/assets/characters/test-faces/${n}.png`);
const NAMES = ['Mia', 'Olav', 'Leo', 'Dad', 'Ingrid', 'Sam', 'Nora', 'Jonas', 'Ella', 'Aksel', 'Frida', 'Grandma'];

// ---------------------------------------------------------------------------
// renderer / scene

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.1, 300);
const kit = createArtKit();
const env = kit.applyEnvironment(scene, ENV);
// showcase-only: keep the kit's sun but make its shadow cover the lineup nicely
scene.traverse((o) => {
  const l = o as THREE.DirectionalLight;
  if (l.isDirectionalLight && l.castShadow) {
    l.shadow.mapSize.set(2048, 2048);
    const c = l.shadow.camera;
    c.left = c.bottom = -9;
    c.right = c.top = 9;
    c.near = 1;
    c.far = 60;
    l.shadow.bias = -0.0005;
    l.shadow.normalBias = 0.02;
    c.updateProjectionMatrix();
  }
});
// soft warm rim from behind so silhouettes pop (art kit will own this in-game)
const rim = new THREE.DirectionalLight('#ffd9b0', 0.8);
rim.position.set(-6, 5, -8);
scene.add(rim);
const post = kit.createPostFX(renderer, scene, camera);

const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 64), kit.material('snow'));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// a few simple showcase pines (not game art)
{
  const pineMat = new THREE.MeshStandardMaterial({ color: '#1f5d3c', roughness: 0.9 });
  const snowMat = new THREE.MeshStandardMaterial({ color: '#f5f9ff', roughness: 0.9 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b4426', roughness: 0.9 });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.3;
    const r = 20 + (i % 3) * 4;
    const g = new THREE.Group();
    const s = 1 + (i % 4) * 0.25;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.8), trunkMat);
    trunk.position.y = 0.4;
    g.add(trunk);
    for (let k = 0; k < 3; k++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.3 - k * 0.32, 1.4, 12), k === 2 ? snowMat : pineMat);
      cone.position.y = 1.2 + k * 0.75;
      cone.castShadow = true;
      g.add(cone);
    }
    g.scale.setScalar(s);
    g.position.set(Math.cos(a) * r, 0, Math.sin(a) * r - 4);
    scene.add(g);
  }
}

// ---------------------------------------------------------------------------
// characters

interface Actor {
  visual: CharacterVisual;
  home: THREE.Vector3;
  baseYaw: number;
  idx: number;
  sim: Sim;
}

interface Sim {
  y: number;
  vy: number;
  grounded: boolean;
  pos: THREE.Vector3;
  yaw: number;
  emoteT: number;
  gift?: THREE.Object3D;
}

// faces=urls&urls=/presets/a/1/face.png,/presets/b/1/face.png — real face PNGs (e.g. presets via the dev proxy)
const URLS = (q.get('urls') ?? '').split(',').filter(Boolean);

function avatarFor(i: number): AvatarRef {
  if (FACES === 'urls' && URLS.length) return { status: 'ready', faceUrl: URLS[i % URLS.length] };
  if (FACES === 'neck') return { status: 'ready', faceUrl: i % 2 ? '/assets/characters/test-faces/leo-neck.png' : TEST_FACES[2] };
  if (FACES === 'glb') return { status: 'ready', faceUrl: TEST_FACES[i % TEST_FACES.length], headModelUrl: '/assets/characters/test-faces/test-head.glb' };
  const fallback = FACES === 'fallback' || (FACES === 'mixed' && i % 3 === 2);
  if (fallback) return { status: i % 2 ? 'pending' : 'none' };
  return { status: 'ready', faceUrl: TEST_FACES[i % TEST_FACES.length] };
}

function layoutPos(i: number): { p: THREE.Vector3; yaw: number } {
  if (LAYOUT === 'ring') {
    const a = (i / N) * Math.PI * 2;
    return { p: new THREE.Vector3(Math.sin(a) * 3.2, 0, Math.cos(a) * 3.2), yaw: a };
  }
  if (LAYOUT === 'line' || N <= 6) {
    const sp = 1.35;
    return { p: new THREE.Vector3((i - (N - 1) / 2) * sp, 0, 0), yaw: 0 };
  }
  const perRow = Math.ceil(N / 2);
  const row = Math.floor(i / perRow);
  const col = i % perRow;
  const sp = 1.4;
  return {
    p: new THREE.Vector3((col - (perRow - 1) / 2) * sp + row * 0.7, 0, -row * 1.9),
    yaw: 0,
  };
}

const actors: Actor[] = [];
const giftMat = kit.giftWrap('#d62839', '#f2c14e');
const giftGeo = new THREE.BoxGeometry(0.5, 0.42, 0.5);

async function build() {
  for (let i = 0; i < N; i++) {
    const profile: PlayerProfile = {
      id: `showcase-${i}`,
      name: NAMES[i % NAMES.length],
      color: PLAYER_COLORS[i % PLAYER_COLORS.length],
      colorIndex: i % PLAYER_COLORS.length,
      avatar: avatarFor(i),
      connected: true,
    };
    const hat = q.get('hat') ? (q.get('hat') as (typeof HAT_TYPES)[number]) : HAT_TYPES[i % HAT_TYPES.length];
    const visual = await createCharacterVisualDev({ profile, quality: QUALITY }, { hat, design: i % 4 });
    const { p, yaw } = layoutPos(i);
    visual.object.position.copy(p);
    visual.object.rotation.y = yaw;
    scene.add(visual.object);
    const sim: Sim = { y: 0, vy: 0, grounded: true, pos: p.clone(), yaw: yaw + YAW, emoteT: -i * 0.15 };
    if (DECO === 'crown' && i === 0) visual.setDecoration({ crown: true });
    if (DECO === 'team') visual.setDecoration({ teamColor: i % 2 ? '#e63946' : '#3a86ff' });
    if (DECO === 'ghost' && i % 3 === 1) visual.setDecoration({ ghost: true });
    if (DECO === 'all') {
      if (i === 0) visual.setDecoration({ crown: true });
      if (i % 4 === 1) visual.setDecoration({ teamColor: i % 2 ? '#e63946' : '#3a86ff' });
      if (i === 5) visual.setDecoration({ ghost: true });
    }
    actors.push({ visual, home: p, baseYaw: yaw, idx: i, sim });
  }
}

// ---------------------------------------------------------------------------
// motion drivers → LocomotionSample

const G = 18;

function sample(): LocomotionSample {
  return { velocity: new THREE.Vector3(), grounded: true, state: 'ground', jumped: false, landed: false, carrying: false };
}

const CYCLE: { anim: string; dur: number; emote?: CharacterEmote }[] = [
  { anim: 'idle', dur: 2.5 },
  { anim: 'run', dur: 3 },
  { anim: 'jump', dur: 2.6 },
  { anim: 'dive', dur: 2.4 },
  { anim: 'tumble', dur: 3.2 },
  { anim: 'grab', dur: 1.8 },
  { anim: 'carry', dur: 2.6 },
  { anim: 'emote', dur: 3, emote: 'wave' },
  { anim: 'emote', dur: 4.6, emote: 'dance' },
  { anim: 'emote', dur: 3, emote: 'laugh' },
  { anim: 'emote', dur: 3, emote: 'cry' },
  { anim: 'emote', dur: 3, emote: 'celebrate' },
  { anim: 'emote', dur: 3.2, emote: 'sad' },
  { anim: 'emote', dur: 3, emote: 'taunt' },
  { anim: 'finished', dur: 2.5 },
  { anim: 'eliminated', dur: 3 },
];
const CYCLE_LEN = CYCLE.reduce((a, c) => a + c.dur, 0);

let simTime = 0;

function drive(a: Actor, t: number, dt: number): LocomotionSample {
  const s = sample();
  const sim = a.sim;
  let anim = ANIM;
  let local = t + a.idx * 0.13;
  let emote: CharacterEmote | null = EMOTE;
  if (anim === 'cycle') {
    let tt = t % CYCLE_LEN;
    let seg = 0;
    while (tt > CYCLE[seg].dur) {
      tt -= CYCLE[seg].dur;
      seg++;
    }
    anim = CYCLE[seg].anim;
    local = tt;
    if (CYCLE[seg].emote) {
      emote = CYCLE[seg].emote!;
      if (tt < dt * 1.5) a.visual.emote(emote);
      emote = null;
    } else if (tt < dt * 1.5) a.visual.stopEmote();
  }
  if (emote) {
    sim.emoteT -= dt;
    if (sim.emoteT <= 0) {
      a.visual.emote(emote);
      sim.emoteT = EMOTE_DURATION[emote] + 0.6;
    }
  }
  const fwd = new THREE.Vector3(Math.sin(sim.yaw), 0, Math.cos(sim.yaw));
  let carrying = false;
  switch (anim) {
    case 'walk':
      s.velocity.copy(fwd).multiplyScalar(1.8);
      break;
    case 'run':
      s.velocity.copy(fwd).multiplyScalar(6);
      break;
    case 'circle': {
      const w = 1.6;
      const ang = local * w + a.idx;
      const r = 3.8;
      sim.pos.set(Math.cos(ang) * r, 0, Math.sin(ang) * r);
      const vel = new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang)).multiplyScalar(r * w);
      s.velocity.copy(vel);
      sim.yaw = Math.atan2(vel.x, vel.z);
      break;
    }
    case 'jump': {
      const period = 1.3;
      const ph = local % period;
      if (sim.grounded && ph < dt * 1.5) {
        sim.vy = 7.2;
        sim.grounded = false;
        s.jumped = true;
      }
      if (!sim.grounded) {
        sim.vy -= G * dt;
        sim.y += sim.vy * dt;
        if (sim.y <= 0) {
          sim.y = 0;
          s.landed = true;
          sim.grounded = true;
          sim.vy = 0;
        }
      }
      s.velocity.set(0, sim.vy, 0);
      s.grounded = sim.grounded;
      s.state = sim.grounded ? 'ground' : 'air';
      break;
    }
    case 'fall':
      s.velocity.set(0, -6, 0);
      s.grounded = false;
      s.state = 'air';
      break;
    case 'dive': {
      const ph = local % 2.4;
      let st: MotorState = 'ground';
      if (ph < 0.12) {
        st = 'ground';
        s.velocity.copy(fwd).multiplyScalar(4);
      } else if (ph < 1.15) {
        st = 'diving';
        const k = ph - 0.12;
        s.velocity.copy(fwd).multiplyScalar(Math.max(0, 8 - k * 7));
        s.grounded = k > 0.35;
        if (k > 0.35 && k - dt <= 0.35) s.landed = true;
        sim.y = k < 0.35 ? Math.sin((k / 0.35) * Math.PI) * 0.25 : 0;
        s.velocity.y = k < 0.35 ? Math.cos((k / 0.35) * Math.PI) * 2 : 0;
      } else if (ph < 1.8) st = 'getting-up';
      s.state = st;
      if (st !== 'diving') sim.y = 0;
      break;
    }
    case 'tumble': {
      const ph = local % 3.2;
      s.state = ph < 1.3 ? 'tumbling' : ph < 2.2 ? 'getting-up' : 'ground';
      if (ph < 1.3) s.velocity.set(-fwd.x * 3 * (1.3 - ph), 0, -fwd.z * 3 * (1.3 - ph));
      break;
    }
    case 'getup':
      s.state = local % 1.6 < 1.3 ? 'getting-up' : 'ground';
      break;
    case 'grab':
      s.state = 'grabbing';
      s.velocity.copy(fwd).multiplyScalar(1.2);
      break;
    case 'carry':
      carrying = true;
      s.velocity.copy(fwd).multiplyScalar(Math.max(0, Math.sin(local * 0.9)) * 3);
      break;
    case 'finished':
      s.state = 'finished';
      break;
    case 'eliminated':
      s.state = 'eliminated';
      break;
    default:
      break;
  }
  s.carrying = carrying;
  if (carrying && !sim.gift) {
    const gift = new THREE.Mesh(giftGeo, giftMat);
    gift.position.y = 0.21;
    gift.castShadow = true;
    const holder = new THREE.Group();
    holder.add(gift);
    a.visual.carrySocket.add(holder);
    sim.gift = holder;
  }
  if (sim.gift) sim.gift.visible = carrying;
  if (anim !== 'jump' && anim !== 'dive') {
    sim.y = 0;
    sim.grounded = true;
  }
  a.visual.object.position.set(sim.pos.x, sim.y, sim.pos.z);
  a.visual.object.rotation.set(0, sim.yaw, 0);
  return s;
}

let swapped = false;
let swapPromise: Promise<unknown> | null = null;
let updMs = 0;
function step(dt: number) {
  simTime += dt;
  const t0 = performance.now();
  if (SWAP_AT !== null && !swapped && simTime >= SWAP_AT) {
    swapped = true;
    swapPromise = Promise.all(actors.map((a, i) => a.visual.setAvatar({ status: 'ready', faceUrl: TEST_FACES[(i + 1) % TEST_FACES.length] })));
  }
  for (const a of actors) a.visual.update(dt, drive(a, simTime, dt));
  updMs += (performance.now() - t0 - updMs) * 0.05;
  env.update(dt, camera);
  kit.effects.update(dt);
}

// ---------------------------------------------------------------------------
// camera presets

function placeCamera() {
  const presets: Record<string, [number, number, number, number, number, number]> = {
    front: [0, 1.6, 11, 0, 0.75, -0.4],
    three: [4.4, 2.7, 7.8, 0, 0.7, -0.6],
    side: [11, 1.6, 0, 0, 0.75, -0.6],
    back: [0, 2.2, -11, 0, 0.75, -0.6],
    top: [0, 13, 8, 0, 0, -0.6],
    close: [0.6, 1.35, 4.2, 0, 0.95, 0],
    hero: [1.2, 1.1, 2.6, 0, 0.95, 0],
    tv: [0, 7, 14, 0, 0.5, -0.6],
  };
  const [x, y, z, tx, ty, tz] = presets[CAM] ?? presets.three;
  const v = new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(ORBIT));
  camera.position.copy(v);
  camera.lookAt(tx, ty, tz);
}

// ---------------------------------------------------------------------------
// HUD

const hud = document.getElementById('hud')!;
const stats = document.createElement('div');
stats.id = 'stats';
function buildHud() {
  if (q.get('hud') === '0') {
    hud.style.display = 'none';
    return;
  }
  const link = (params: Record<string, string | null>) => {
    const u = new URLSearchParams(location.search);
    for (const [k, v] of Object.entries(params)) {
      if (v === null) u.delete(k);
      else u.set(k, v);
    }
    return `?${u.toString()}`;
  };
  const row = (label: string, items: string[], key: string, cur: string | null, extra: Record<string, string | null> = {}) => {
    const div = document.createElement('div');
    div.className = 'row';
    div.append(Object.assign(document.createElement('span'), { textContent: label + ' ' }));
    for (const it of items) {
      const b = document.createElement('button');
      b.textContent = it;
      if (cur === it) b.className = 'on';
      b.onclick = () => (location.search = link({ [key]: it, ...extra }));
      div.append(b);
    }
    return div;
  };
  hud.innerHTML = '<h1>🎄 Character showcase</h1>';
  hud.append(
    row('anim', ['cycle', 'idle', 'walk', 'run', 'circle', 'jump', 'fall', 'dive', 'tumble', 'getup', 'grab', 'carry', 'finished', 'eliminated'], 'anim', EMOTE ? null : ANIM, { emote: null }),
    row('emote', Object.keys(EMOTE_DURATION), 'emote', EMOTE, { anim: 'idle' }),
    row('cam', ['three', 'front', 'side', 'back', 'top', 'close', 'hero', 'tv'], 'cam', CAM),
    row('faces', ['mixed', 'test', 'fallback', 'glb', 'neck'], 'faces', FACES),
    row('deco', ['none', 'crown', 'team', 'ghost', 'all'], 'deco', DECO ?? 'none'),
    row('n', ['1', '3', '6', '12'], 'n', String(N)),
  );
  const swap = document.createElement('button');
  swap.textContent = 'swap faces → test (pop)';
  swap.onclick = () => {
    actors.forEach((a, i) => a.visual.setAvatar({ status: 'ready', faceUrl: TEST_FACES[(i + 1) % TEST_FACES.length] }));
  };
  const crown = document.createElement('button');
  crown.textContent = 'crown #1';
  let crowned = false;
  crown.onclick = () => actors[0]?.visual.setDecoration({ crown: (crowned = !crowned) });
  const r = document.createElement('div');
  r.className = 'row';
  r.append(swap, crown);
  hud.append(r, stats);
}

// ---------------------------------------------------------------------------

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  post.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);

function measureDrawCalls() {
  renderer.info.autoReset = false;
  const count = () => {
    renderer.info.reset();
    post.render(0);
    return renderer.info.render.calls;
  };
  actors.forEach((a) => (a.visual.object.visible = false));
  const base = count();
  actors.forEach((a) => (a.visual.object.visible = true));
  const all = count();
  renderer.info.autoReset = true;
  return { base, all, perCharacter: actors.length ? (all - base) / actors.length : 0 };
}

async function leakTest(w: Record<string, unknown>) {
  // create → render → dispose a few times; GPU resource counts must return to baseline
  post.render(0);
  const before = { ...renderer.info.memory };
  for (let k = 0; k < 3; k++) {
    await build();
    for (let i = 0; i < 30; i++) step(1 / 60);
    actors.forEach((a) => a.visual.setDecoration({ crown: true, ghost: true }));
    for (let i = 0; i < 10; i++) step(1 / 60);
    post.render(0);
    actors.forEach((a) => a.visual.dispose());
    actors.length = 0;
    post.render(0);
  }
  await new Promise((r) => setTimeout(r, 50));
  post.render(0);
  const after = { ...renderer.info.memory };
  w.__stats = { before, after, leak: after.geometries !== before.geometries || after.textures !== before.textures };
  stats.textContent = `leak test: before ${JSON.stringify(before)} after ${JSON.stringify(after)}`;
  w.__ready = true;
}

async function main() {
  buildHud();
  placeCamera();
  const w0 = window as unknown as Record<string, unknown>;
  if (q.get('leaktest')) return leakTest(w0);
  await build();
  const w = window as unknown as Record<string, unknown>;
  if (FIXED_T !== null) {
    const dt = 1 / 60;
    if (FACES === 'glb') await new Promise((r) => setTimeout(r, 1500)); // let the async .glb heads arrive
    // render a few frames first so onBeforeRender learns the camera
    post.render(dt);
    for (let t = 0; t < FIXED_T; t += dt) {
      step(dt);
      if (swapPromise) {
        await swapPromise;
        swapPromise = null;
      }
    }
    post.render(dt);
    const dc = measureDrawCalls();
    w.__stats = { ...dc, triangles: renderer.info.render.triangles, updateMs: +updMs.toFixed(3) };
    stats.textContent = `draw calls: ${dc.all} (scene ${dc.base}, ${dc.perCharacter.toFixed(2)}/character incl. shadows)`;
    post.render(dt);
    w.__ready = true;
    return;
  }
  const timer = new THREE.Timer();
  let frames = 0;
  let acc = 0;
  let measured = { perCharacter: 0, all: 0 };
  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.1);
    step(dt);
    post.render(dt);
    frames++;
    acc += dt;
    if (acc > 1) {
      if (frames % 4 === 0 || measured.all === 0) measured = measureDrawCalls();
      stats.textContent = `${(frames / acc).toFixed(0)} fps · update ${updMs.toFixed(2)} ms (all chars + drivers) · draw calls ${renderer.info.render.calls} · ${measured.perCharacter.toFixed(2)}/character (incl. shadow pass) · tris ${renderer.info.render.triangles}`;
      frames = 0;
      acc = 0;
    }
  });
  w.__ready = true;
}

main();
