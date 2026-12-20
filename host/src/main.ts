// TV host entry: renderer, physics init, art/audio kits, networking, roster, show director, loop.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createArtKit } from './art';
import { createAudioKit } from './audio';
import { readParams } from './engine/params';
import { CameraDirector } from './engine/camera';
import { GameLoop } from './engine/loop';
import { HostNet } from './engine/net';
import { Stats } from './engine/stats';
import { initKeyboard } from './player/input';
import { ShowDirector } from './show/director';
import { pointsFormat } from './show/format';
import { Roster } from './show/roster';
import { TagLayer } from './ui/tags';
import { TvUi } from './ui/ui';
import icon from '../../phone/src/pip.svg';

document.head.append(Object.assign(document.createElement('link'), { rel: 'icon', href: icon }));

declare global {
  interface Window {
    __game?: unknown;
  }
}

async function main() {
  const params = readParams();
  const app = document.getElementById('app')!;
  await RAPIER.init();

  // ---- renderer -------------------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
  const ratio = params.quality === 'low' ? 0.75 : params.quality === 'high' ? Math.min(window.devicePixelRatio, 1.5) : 1;
  renderer.setPixelRatio(ratio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoftShadowMap was removed in three r187
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = false;
  app.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const art = createArtKit();
  art.setQuality(params.quality);
  const audio = createAudioKit();
  const camera = new CameraDirector(window.innerWidth / window.innerHeight);
  const postfx = art.createPostFX(renderer, scene, camera.camera);
  postfx.setSize(window.innerWidth, window.innerHeight);

  const tags = new TagLayer(app);
  const ui = new TvUi(app);
  const roster = new Roster(scene, params.quality === 'high' ? 'high' : 'low', params.seed);

  let net: HostNet | null = null;
  const director: ShowDirector = new ShowDirector({ scene, art, audio, camera, ui, tags, net: null, roster, params, format: pointsFormat });
  if (!params.offline) {
    net = new HostNet({ message: (m) => director.onNet(m), state: (s) => director.onNetState(s) });
    director.attachNet(net);
    net.connect();
  } else director.onNetState('offline');

  // ---- local players ------------------------------------------------------------------------
  initKeyboard();
  if (params.keyboard && (params.offline || params.round)) roster.addKeyboard(1);
  roster.addBots(params.bots);

  const stats = new Stats(params.stats ? app : null, () => {
    const rt = director.runtime;
    return `phase ${director.phase}  players ${roster.players.length}  bodies ${rt ? rt.world.bodies.len() : 0}\nquality ${params.quality}  ${renderer.domElement.width}×${renderer.domElement.height}`;
  });

  const onResize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    postfx.setSize(window.innerWidth, window.innerHeight);
    camera.setAspect(window.innerWidth / window.innerHeight);
  };
  window.addEventListener('resize', onResize);
  const unlock = () => audio.unlock().catch(() => {});
  window.addEventListener('pointerdown', unlock);

  let lastDraw = performance.now();
  const loop = new GameLoop({
    fixed: (dt) => {
      const t0 = performance.now();
      director.fixedStep(dt);
      stats.physicsMs += performance.now() - t0;
    },
    update: (dt, alpha) => {
      director.render(dt, alpha);
      art.effects.update(dt);
    },
    draw: () => {
      const now = performance.now();
      postfx.render(Math.min(0.1, (now - lastDraw) / 1000));
      stats.frame((now - lastDraw) / 1000, renderer);
      lastDraw = now;
    },
    pending: () => director.busy,
  });

  await director.init();
  document.getElementById('loading')?.classList.add('hide');
  window.setTimeout(() => document.getElementById('loading')?.remove(), 700);

  const api = {
    ready: true,
    params,
    director,
    roster,
    camera,
    renderer,
    phase: () => director.phase,
    /** ?shot=1: step the simulation `sec` seconds and render one frame. */
    advance: (sec: number, draw = true) => loop.advance(sec, draw),
    simTime: () => loop.simTime,
    stats: () => stats.sample(),
    startBench: () => stats.startBench(),
    endBench: () => stats.endBench(),
    start: () => director.requestStart(),
    info: () => ({ calls: stats.sample().calls, programs: renderer.info.programs?.length ?? 0, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
  };
  window.__game = api;
  if (!params.shot) loop.start();
  else await loop.advance(0);
}

main().catch((e) => {
  console.error(e);
  const el = document.getElementById('loading');
  if (el) el.textContent = `Failed to start: ${String(e?.message ?? e)}`;
});
