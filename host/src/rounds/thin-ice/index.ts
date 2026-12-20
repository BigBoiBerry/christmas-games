// Thin Ice — survival round.
//
// A dusk-lit frozen lake of organic, irregular ice floes around a small campfire island. Every
// floe cracks in three visible stages under a player's weight and then goes under; floes refreeze
// after ~12 s so the lake keeps recycling. At 30 s the outer ring starts melting inward, at 60 s
// snowmen on the shore start lobbing snowballs. Last player still on the ice wins.
//
// The camera is a low-ish arena shot from the +Z side, so players spawn facing the TV and faces read.
import * as THREE from 'three';
import type { PlayerHandle, RoundContext, RoundDefinition, RoundInstance, SpawnPoint } from '../types';
import { IceField, LAKE_R, TILE_TOP, WATER_Y } from './iceField';
import { Snowballers, type Snowman } from './snowballs';
import { makeCrackTexture, makeWaterTexture } from './textures';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const ISLAND_R = 2.25;
const ISLAND_TOP = 0.18;
const SHORE_Y = 0.9;
const BANK_R = LAKE_R + 1.0;

const GRACE_MIN = 0.35; // floe wear multiplier at the start of the round
const GRACE_START = 4;
const GRACE_END = 45; // ...ramping to full wear by here
const MELT_START = 30;
const MELT_RATE = 0.085; // metres of ice lost per second, inward from the shore
const SNOWBALL_START = 60;

function build(ctx: RoundContext): RoundInstance {
  const R = ctx.RAPIER;
  const { physics, art, root, rng } = ctx;
  const owned: { dispose(): void }[] = [];

  const crackTex = makeCrackTexture(11);
  const waterTex = makeWaterTexture(5);
  owned.push(crackTex, waterTex);

  // More players crack the lake faster in total, so give each floe a little more stamina.
  const crackSeconds = 2.6 * THREE.MathUtils.clamp(ctx.players.length / 8, 0.8, 1.5);

  const iceMaterial = art.material('ice');
  const field = new IceField({
    RAPIER: R,
    physics,
    root,
    rng,
    iceMaterial,
    crackTexture: crackTex,
    crackSeconds,
  });

  // ---- water -------------------------------------------------------------------------------
  const waterMat = new THREE.MeshStandardMaterial({
    map: waterTex,
    color: '#ffffff',
    roughness: 0.3,
    metalness: 0.05,
    emissive: '#0b2a44',
    emissiveIntensity: 0.55,
  });
  owned.push(waterMat);
  const water = new THREE.Mesh(new THREE.CircleGeometry(BANK_R + 0.2, 80), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_Y;
  water.receiveShadow = false;
  root.add(water);

  // ---- shore bank + boundary ---------------------------------------------------------------
  const shore = new THREE.Mesh(new THREE.RingGeometry(BANK_R - 0.05, 28, 80), art.material('snow', { tileSize: 5, color: '#c3d3e3' }));
  shore.rotation.x = -Math.PI / 2;
  shore.position.y = SHORE_Y;
  shore.receiveShadow = true;
  root.add(shore);

  // Clone so setting DoubleSide never mutates a material shared by the art kit.
  const bankMat = art.material('packed-snow', { color: '#5d7085' }).clone();
  bankMat.side = THREE.DoubleSide;
  owned.push(bankMat);
  const bank = new THREE.Mesh(new THREE.CylinderGeometry(BANK_R, BANK_R - 0.55, SHORE_Y - WATER_Y + 0.4, 80, 1, true), bankMat);
  bank.position.y = (SHORE_Y + WATER_Y) / 2 - 0.2;
  root.add(bank);

  // Invisible wall so nobody can hop onto the safe shore and camp.
  const SEGS = 26;
  for (let i = 0; i < SEGS; i++) {
    const a = (i / SEGS) * Math.PI * 2;
    // Long axis of each cuboid lies along the tangent of the lake rim.
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -(a + Math.PI / 2), 0));
    physics.addStatic(R.ColliderDesc.cuboid(2.3, 1.3, 0.4), {
      position: V(Math.cos(a) * BANK_R, 1.2, Math.sin(a) * BANK_R),
      quaternion: q,
    });
  }

  // ---- campfire island ---------------------------------------------------------------------
  const island = new THREE.Mesh(
    new THREE.CylinderGeometry(ISLAND_R, ISLAND_R + 0.35, 0.6, 24),
    art.material('packed-snow', { color: '#7f93a6' }),
  );
  island.position.y = ISLAND_TOP - 0.3;
  island.castShadow = true;
  island.receiveShadow = true;
  root.add(island);
  physics.addStatic(R.ColliderDesc.cylinder(0.3, ISLAND_R), { position: V(0, ISLAND_TOP - 0.3, 0) });

  const snowCap = new THREE.Mesh(new THREE.CylinderGeometry(ISLAND_R * 0.96, ISLAND_R * 0.96, 0.08, 24), art.material('snow', { tileSize: 3, color: '#d7e5f2' }));
  snowCap.position.y = ISLAND_TOP + 0.02;
  snowCap.receiveShadow = true;
  root.add(snowCap);

  // Fire pit: ring of stones, logs, flames (stones and logs are one InstancedMesh each).
  const stoneMat = art.material('packed-snow', { color: '#59636f' });
  const stoneGeo = new THREE.CylinderGeometry(0.26, 0.3, 0.24, 7);
  const stones = new THREE.InstancedMesh(stoneGeo, stoneMat, 9);
  const mat4 = new THREE.Matrix4();
  const qq = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    mat4.compose(V(Math.cos(a) * 0.72, ISLAND_TOP + 0.12, Math.sin(a) * 0.72), qq.setFromAxisAngle(up, a), V(1, 1, 1));
    stones.setMatrixAt(i, mat4);
  }
  stones.castShadow = true;
  root.add(stones);
  owned.push(stoneGeo);
  const logGeo = new THREE.CylinderGeometry(0.1, 0.1, 1.1, 7);
  const logs = new THREE.InstancedMesh(logGeo, art.material('dark-wood'), 4);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI;
    mat4.compose(V(0, ISLAND_TOP + 0.1, 0), qq.setFromEuler(new THREE.Euler(Math.PI / 2 - 0.25, 0, a + 0.1)), V(1, 1, 1));
    logs.setMatrixAt(i, mat4);
  }
  logs.castShadow = true;
  root.add(logs);
  owned.push(logGeo);
  physics.addStatic(R.ColliderDesc.cylinder(0.55, 0.62), { position: V(0, ISLAND_TOP + 0.55, 0) });

  const flameMat = art.material('glow-warm', { color: '#ffb545' });
  const flames: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.34 - i * 0.07, 0.9 + i * 0.35, 7), flameMat);
    f.position.set((i - 1) * 0.16, ISLAND_TOP + 0.55 + i * 0.1, (i % 2 ? 0.1 : -0.1));
    root.add(f);
    flames.push(f);
  }
  const fireLight = new THREE.PointLight('#ff9a44', 26, 16, 2);
  fireLight.position.set(0, ISLAND_TOP + 1.1, 0);
  root.add(fireLight);
  owned.push(fireLight);

  // ---- snowmen on the shore ----------------------------------------------------------------
  const snowballers = new Snowballers({
    RAPIER: R,
    physics,
    root,
    rng,
    snowMaterial: art.material('snow'),
    hit: (p, dv, tumble) => physics.hit(p, dv, tumble),
    onLaunch: (from) => {
      art.effects.puff(ctx.scene, from.clone(), { color: '#ffffff', size: 0.8 });
      ctx.audio.play('whoosh', { volume: 0.35, rate: 1.25 });
    },
    onImpact: (at) => {
      art.effects.puff(ctx.scene, at.clone(), { color: '#ffffff', size: 0.7 });
      ctx.audio.play('bonk', { volume: 0.45, rate: 1.35 });
    },
  });
  owned.push(snowballers);

  // ---- scenery -----------------------------------------------------------------------------
  const disposed = { value: false };
  const addProp = (name: Parameters<typeof art.prop>[0], x: number, y: number, z: number, s: number, faceCentre = false, shadow = true) => {
    art
      .prop(name)
      .then((o) => {
        if (disposed.value) return;
        o.position.set(x, y, z);
        o.scale.setScalar(s);
        if (faceCentre) o.rotation.y = Math.atan2(-x, -z);
        o.traverse((m) => {
          if ((m as THREE.Mesh).isMesh) {
            m.castShadow = shadow;
            m.receiveShadow = true;
          }
        });
        root.add(o);
      })
      .catch(() => {});
  };

  // Snowmen ring the lake but keep clear of the camera side (+Z) so none blocks the view.
  const SNOWMEN = 6;
  for (let i = 0; i < SNOWMEN; i++) {
    const a = -Math.PI * 0.95 + (i / (SNOWMEN - 1)) * Math.PI * 0.9 - 0.15; // back half, behind the lake
    const side = i % 2 === 0 ? 1 : -1;
    const aa = i < 4 ? a : Math.PI * 0.5 + side * 1.05; // two on the flanks of the camera side
    const x = Math.cos(aa) * (BANK_R + 1.8);
    const z = Math.sin(aa) * (BANK_R + 1.8);
    addProp('snowman', x, SHORE_Y, z, 1.25, true);
    snowballers.addSnowman(x, SHORE_Y, z, new THREE.Object3D());
  }

  const trees: [number, number, number][] = [
    [0.2, 5.2, 1.5],
    [0.9, 4.3, 1.25],
    [1.7, 6.4, 1.7],
    [2.9, 5.0, 1.4],
    [3.9, 6.8, 1.6],
    [5.1, 4.6, 1.35],
    [4.5, 7.5, 1.8],
    [2.3, 8.0, 1.8],
  ];
  for (const [a, r, s] of trees) {
    addProp('pine-tree-snowy', Math.cos(a) * (BANK_R + r), SHORE_Y, Math.sin(a) * (BANK_R + r), s, true);
  }
  addProp('cabin', -(BANK_R + 6), SHORE_Y, -4, 1.1, true, false);
  addProp('rock-snowy', BANK_R + 3.5, SHORE_Y, 4, 1.1, false, false);
  addProp('lamp-post', BANK_R + 1.6, SHORE_Y, 7.5, 1, false, false);
  addProp('lamp-post', -(BANK_R + 0.8), SHORE_Y, 8.5, 1, false, false);

  // ---- captions + phases -------------------------------------------------------------------
  let now = 0;
  let captionUntil = 0;
  let started = false;
  const phases = new Set<string>();
  let lastCrack = -9;
  let lastPuff = -9;
  const rumbleAt = new Map<string, number>();

  const say = (text: string, dur = 2, force = false) => {
    if (!force && now < captionUntil) return;
    ctx.fx.announce(text, dur);
    captionUntil = now + dur * 0.85;
  };
  const once = (key: string, at: number, text: string, dur = 2.4) => {
    if (now < at || phases.has(key)) return;
    phases.add(key);
    say(text, dur, true);
  };

  const instance: RoundInstance = {
    getSpawnPoints(count: number): SpawnPoint[] {
      return field.spawnPoints(count);
    },
    camera: {
      mode: 'arena',
      center: V(0, 0, 0.5),
      // Low, front-ish arena shot: faces read, the lake still frames as a whole.
      offset: V(0, 6.4, 12.6),
      fov: 44,
      window: 8,
      minZoom: 0.6,
      maxZoom: 1.9,
    },
    killY: WATER_Y + 0.3,
    botTarget: (p: PlayerHandle) => field.botTarget(p),
    // The flyover looks a few metres ahead along its path, so aim it steeply down at the lake:
    // descend from high above the front-right shore and settle exactly on the arena pose.
    introFlyover: [V(11, 24, 34), V(6, 19, 27), V(2, 14, 20), V(0, 6.6, 13.2)],
    start() {
      started = true;
      say('Keep moving — every step cracks the ice!', 3, true);
    },
    onPlayerOut(p: PlayerHandle) {
      art.effects.puff(ctx.scene, p.position.clone().setY(WATER_Y + 0.2), { color: '#bfe6ff', size: 1.4 });
      ctx.fx.shake(0.28, 0.35);
      say(`${p.profile.name} is in the lake!`, 1.9);
      return 'eliminate';
    },
    fixedUpdate(dt: number, time: number) {
      now = time;
      if (started) {
        field.clearOccupancy();
        // Early grace: floes are tough at first, then wear down as the round heats up.
        const grace = GRACE_MIN + (1 - GRACE_MIN) * THREE.MathUtils.smoothstep(time, GRACE_START, GRACE_END);
        for (const p of ctx.players) {
          if (p.status !== 'playing') continue;
          const t = field.contact(p, dt * grace);
          if (!t) continue;
          if (t.stage >= 2) {
            const key = p.id as string;
            if (time - (rumbleAt.get(key) ?? -9) > 1.6) {
              rumbleAt.set(key, time);
              ctx.fx.haptic(p, [18, 40, 26]);
              if (time - lastCrack > 0.1) {
                lastCrack = time;
                ctx.audio.play('crack', { volume: 0.32, rate: 1.15 });
              }
            }
          }
        }
      }

      for (const e of field.step(dt, time)) {
        if (e.type === 'sink') {
          if (time - lastCrack > 0.12) {
            lastCrack = time;
            ctx.audio.play('crack', { volume: 0.5, rate: 0.82 + rng() * 0.2 });
          }
        } else if (e.type === 'crack') {
          if (time - lastCrack > 0.16) {
            lastCrack = time;
            ctx.audio.play('crack', { volume: 0.24, rate: 1.05 + rng() * 0.25 });
          }
        } else if (e.type === 'refreeze') {
          if (time - lastPuff > 0.3) {
            lastPuff = time;
            art.effects.puff(ctx.scene, V(e.tile.cx, TILE_TOP + 0.15, e.tile.cz), { color: '#dff4ff', size: 0.7 });
          }
        }
      }

      if (time > MELT_START) field.meltTo(Math.max(5.0, LAKE_R - (time - MELT_START) * MELT_RATE));
      if (time > SNOWBALL_START) snowballers.update(dt, time, ctx.players);

      once('melt', MELT_START, 'THE OUTER ICE IS MELTING!', 2.6);
      once('snow', SNOWBALL_START, 'SNOWBALLS! KEEP MOVING!', 2.6);
      once('late', 90, '30 seconds left!', 2.2);
      once('last', 114, 'LAST FEW SECONDS!', 2.2);
    },
    update(_dt: number, time: number) {
      field.sync();
      waterTex.offset.x = time * 0.006;
      waterTex.offset.y = time * 0.004;
      const flick = 0.85 + Math.sin(time * 11.3) * 0.08 + Math.sin(time * 23.7) * 0.05;
      fireLight.intensity = 26 * flick;
      for (let i = 0; i < flames.length; i++) {
        const f = flames[i];
        f.scale.set(1 + Math.sin(time * 9 + i) * 0.09, flick * (1 + Math.sin(time * 13 + i * 2) * 0.16), 1);
        f.rotation.y = time * (1.2 + i * 0.4);
      }
    },
    dispose() {
      disposed.value = true;
      field.dispose();
      for (const o of owned) o.dispose();
    },
  };
  return instance;
}

const thinIce: RoundDefinition = {
  id: 'thin-ice',
  title: 'Thin Ice',
  kind: 'survival',
  tagline: 'The lake is cracking. Be the last one still dry!',
  howTo: 'KEEP MOVING! Every floe cracks under you and then goes under. Hop between the ice, dodge the snowballs and outlast everyone.',
  environment: 'frozen-lake-dusk',
  props: ['snowman', 'pine-tree-snowy', 'cabin', 'rock-snowy', 'lamp-post'],
  timeLimitSec: 120,
  survivorsToWin: () => 1,
  create: (ctx) => build(ctx),
};

export default thinIce;
export type { Snowman };
