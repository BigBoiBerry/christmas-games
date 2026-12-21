// Thin Ice — survival round.
//
// A big frozen lake at dusk, broken into organic ice floes. TOUCH-TO-FALL: any floe a player
// stands on starts to give way and drops into the water ~1 s after first contact (cracks spread,
// the floe shivers, it flushes warm and the lake creaks). Gone floes never come back, so the field
// shrinks until one player is left dry. Late in the round the rim melts inward as a safety net so
// the round always ends. A Norwegian shore (red cabins, storehouses on stilts, birches, lanterns)
// frames the lake; the camera is a low arena shot from the +Z side so faces read.
import * as THREE from 'three';
import type { PlayerHandle, RoundContext, RoundDefinition, RoundInstance, SpawnPoint } from '../types';
import { IceField, LAKE_R, TILE_TOP, WATER_Y } from './iceField';
import { makeCrackTexture, makeWaterTexture } from './textures';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const SHORE_Y = 0.9;
const BANK_R = LAKE_R + 1.0;
const GRACE_SECS = 30; // early on the fuse is longer (up to +65%), easing to the full ~1.1 s by here
const SQUEEZE_START = 16;
const SQUEEZE_R0 = 19; // half-width (m) of the ice kept around the pack at SQUEEZE_START...
const SQUEEZE_RATE = 0.26; // ...shrinking by this many m/s...
const SQUEEZE_MIN = 7; // ...down to this + 0.25 m per survivor

function build(ctx: RoundContext): RoundInstance {
  const R = ctx.RAPIER;
  const { physics, art, root, rng } = ctx;
  const owned: { dispose(): void }[] = [];

  const crackTex = makeCrackTexture(11);
  const waterTex = makeWaterTexture(5);
  owned.push(crackTex, waterTex);

  const field = new IceField({
    RAPIER: R,
    physics,
    root,
    rng,
    iceMaterial: art.material('ice'),
    crackTexture: crackTex,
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
  const water = new THREE.Mesh(new THREE.CircleGeometry(BANK_R + 0.2, 96), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_Y;
  water.receiveShadow = false;
  root.add(water);

  // ---- shore bank + boundary ---------------------------------------------------------------
  const shore = new THREE.Mesh(new THREE.RingGeometry(BANK_R - 0.05, 46, 96), art.material('snow', { tileSize: 5, color: '#c3d3e3' }));
  shore.rotation.x = -Math.PI / 2;
  shore.position.y = SHORE_Y;
  shore.receiveShadow = true;
  root.add(shore);

  // Clone so setting DoubleSide never mutates a material shared by the art kit.
  const bankMat = art.material('packed-snow', { color: '#5d7085' }).clone();
  bankMat.side = THREE.DoubleSide;
  owned.push(bankMat);
  const bank = new THREE.Mesh(new THREE.CylinderGeometry(BANK_R, BANK_R - 0.55, SHORE_Y - WATER_Y + 0.4, 96, 1, true), bankMat);
  bank.position.y = (SHORE_Y + WATER_Y) / 2 - 0.2;
  root.add(bank);

  // Invisible wall so nobody can hop onto the safe shore and camp.
  const SEGS = 40;
  const segHalf = Math.PI * BANK_R / SEGS + 0.25;
  for (let i = 0; i < SEGS; i++) {
    const a = (i / SEGS) * Math.PI * 2;
    // Long axis of each cuboid lies along the tangent of the lake rim.
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -(a + Math.PI / 2), 0));
    physics.addStatic(R.ColliderDesc.cuboid(segHalf, 1.3, 0.4), {
      position: V(Math.cos(a) * BANK_R, 1.2, Math.sin(a) * BANK_R),
      quaternion: q,
    });
  }

  // ---- Norwegian shore ---------------------------------------------------------------------
  const disposed = { value: false };
  type Prop = Parameters<typeof art.prop>[0];
  // Repeated props are batched into one InstancedMesh per prop type (draw-call budget).
  const batches = new Map<Prop, THREE.Matrix4[]>();
  const _q = new THREE.Quaternion();
  const _up = new THREE.Vector3(0, 1, 0);
  const batch = (name: Prop, x: number, y: number, z: number, s: number, faceCentre: boolean) => {
    const yaw = faceCentre ? Math.atan2(-x, -z) : 0;
    const m = new THREE.Matrix4().compose(V(x, y, z), _q.setFromAxisAngle(_up, yaw), V(s, s, s));
    const list = batches.get(name) ?? [];
    list.push(m);
    batches.set(name, list);
  };
  const addSingle = (name: Prop, x: number, y: number, z: number, s: number, yaw = 0) => {
    art
      .prop(name)
      .then((o) => {
        if (disposed.value) return;
        o.position.set(x, y, z);
        o.scale.setScalar(s);
        o.rotation.y = yaw;
        root.add(o);
      })
      .catch(() => {});
  };
  // Polar placement around the lake: angle measured from +X towards +Z, so the BACK of the lake
  // (behind the arena camera's view) is around -PI/2 and the camera side around +PI/2.
  const polar = (a: number, r: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];
  const place = (name: Prop, a: number, r: number, s = 1, face = true) => {
    const [x, z] = polar(a, BANK_R + r);
    batch(name, x, SHORE_Y, z, s, face);
  };
  const BACK = -Math.PI / 2;

  // The village across the lake (what the camera sees behind the action).
  place('red-cabin', BACK - 0.55, 5.5, 1.25);
  place('stabbur', BACK + 0.2, 4.2, 1.15);
  place('red-cabin', BACK + 0.95, 6.5, 1.15);
  place('stabbur', BACK - 1.35, 5.2, 1.1);
  place('red-cabin', BACK + 1.75, 7.0, 1.0); // right flank
  // Birches and pines break up the skyline and soften the flanks.
  const trees: [string, number, number, number][] = [
    ['birch-tree', BACK - 0.05, 5.0, 1.1],
    ['birch-tree', BACK - 0.95, 3.8, 1.0],
    ['birch-tree', BACK + 0.65, 3.4, 1.15],
    ['pine-tree-snowy', BACK - 1.9, 4.0, 1.7],
    ['pine-tree-snowy', BACK - 2.35, 6.5, 1.9],
    ['pine-tree-snowy', BACK + 2.3, 4.5, 1.7],
    ['pine-tree-snowy', BACK + 2.75, 7.0, 1.9],
    ['pine-tree-snowy', BACK + 1.35, 8.5, 1.8],
    ['birch-tree', BACK - 2.7, 3.2, 1.0],
    ['birch-tree', BACK + 3.0, 3.0, 1.05],
    ['pine-tree-snowy', BACK - 3.2, 5.8, 1.7],
    ['pine-tree-snowy', BACK + 3.4, 6.2, 1.7],
  ];
  for (const [n, a, r, s] of trees) place(n as Prop, a, r, s);
  // Julenek (oat sheaves for the birds), lanterns, nisser and a kick-sled along the shore.
  place('julenek', BACK - 0.2, 1.8, 1.0);
  place('julenek', BACK + 0.55, 1.6, 0.95);
  place('nisse', BACK + 0.12, 1.5, 1.7);
  place('nisse', BACK - 0.85, 1.4, 1.6);
  place('kicksled', BACK + 1.35, 1.2, 1.5, false);
  place('rock-snowy', BACK - 1.7, 1.8, 1.2, false);
  place('rock-snowy', BACK + 2.2, 1.6, 1.1, false);
  const lamps = [BACK - 1.1, BACK - 0.25, BACK + 0.6, BACK + 1.45, Math.PI / 2 - 0.95, Math.PI / 2 + 0.95, 0.2, Math.PI - 0.2];
  for (const a of lamps) place('lantern', a, 0.4, 2.0, false);
  // Flag garlands strung between lamp posts on the far shore.
  for (const a of [BACK - 0.7, BACK + 1.0]) {
    const [cx, cz] = polar(a, BANK_R + 0.9);
    batch('lamp-post', cx - 2.2, SHORE_Y, cz, 1, false);
    batch('lamp-post', cx + 2.2, SHORE_Y, cz, 1, false);
    addSingle('flag-garland', cx, SHORE_Y + 3.3, cz, 1);
  }
  for (const [name, transforms] of batches) {
    art
      .propInstanced(name, transforms)
      .then((o) => {
        if (disposed.value) return;
        root.add(o);
      })
      .catch(() => {});
  }

  // ---- captions + state --------------------------------------------------------------------
  let now = 0;
  let captionUntil = 0;
  let started = false;
  const phases = new Set<string>();
  let lastCrack = -9;
  let lastSink = -9;
  let lastCreak = -9;
  const rumbleAt = new Map<string, number>();
  let aliveAtStart = ctx.players.length;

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
      aliveAtStart = count;
      return field.spawnPoints(count);
    },
    camera: {
      mode: 'arena',
      center: V(0, 0, 0.8),
      // Low, front-ish arena shot from the side the players face: faces read at the start, and
      // zoom-to-fit pushes in as the field (and the player count) shrinks.
      offset: V(0, 7.6, 11.6),
      fov: 44,
      minZoom: 0.55,
      maxZoom: 2.3,
    },
    killY: WATER_Y + 0.3,
    botTarget: (p: PlayerHandle) => field.botTarget(p),
    // The flyover looks a few metres ahead along its path, so aim it steeply down at the lake:
    // descend from high above the front-right shore and settle on the arena pose.
    introFlyover: [V(18, 30, 44), V(9, 22, 33), V(3, 14, 22), V(0, 6.6, 13.5)],
    start() {
      started = true;
      say('Every floe you touch falls! Keep moving!', 3, true);
    },
    onPlayerOut(p: PlayerHandle) {
      art.effects.puff(ctx.scene, p.position.clone().setY(WATER_Y + 0.2), { color: '#bfe6ff', size: 1.4 });
      ctx.fx.shake(0.28, 0.35);
      ctx.audio.play('splash-big', { volume: 0.7 });
      say(`${p.profile.name} is in the lake!`, 1.9);
      return 'eliminate';
    },
    fixedUpdate(dt: number, time: number) {
      now = time;
      if (started) {
        field.clearOccupancy();
        const grace = 1 + 0.65 * THREE.MathUtils.clamp(1 - time / GRACE_SECS, 0, 1);
        for (const p of ctx.players) {
          if (p.status !== 'playing') continue;
          const t = field.contact(p, grace);
          if (!t) continue;
          // Little buzz on the phone while you stand on a floe that is already going.
          if (t.touched && t.damage < 0.8) {
            const key = p.id as string;
            if (time - (rumbleAt.get(key) ?? -9) > 0.7) {
              rumbleAt.set(key, time);
              ctx.fx.haptic(p, [14, 30, 20]);
            }
          }
        }
      }

      for (const e of field.step(dt, time)) {
        if (e.type === 'sink') {
          if (time - lastSink > 0.1) {
            lastSink = time;
            ctx.audio.play('crack', { volume: 0.5, rate: 0.78 + rng() * 0.2 });
          }
        } else if (e.type === 'crack') {
          // Stage 1 (the touch): the lake groans. Stage 2 (halfway through the fuse): a sharp crack.
          if (e.tile.stage === 1) {
            if (time - lastCreak > 0.12) {
              lastCreak = time;
              ctx.audio.play('ice-creak', { volume: 0.4, rate: 0.9 + rng() * 0.3 });
            }
          } else if (time - lastCrack > 0.1) {
            lastCrack = time;
            ctx.audio.play('crack', { volume: 0.22, rate: 1.2 + rng() * 0.3 });
          }
        }
      }

      {
        let n = 0;
        let cx = 0;
        let cz = 0;
        for (const p of ctx.players) {
          if (p.status !== 'playing') continue;
          n++;
          cx += p.position.x;
          cz += p.position.z;
        }
        if (n) field.setGroup(cx / n, cz / n);
        // The lake closes in around the survivors' centre (wider than deep: it is a TV).
        if (n && time > SQUEEZE_START) {
          let d = Math.max(SQUEEZE_MIN + 0.3 * n, SQUEEZE_R0 - (time - SQUEEZE_START) * SQUEEZE_RATE);
          if (n <= 5) d = Math.min(d, 6 + 1.5 * n); // few left: pull them together so faces fill the screen
          const flat = 0.74; // wider than deep: it is a TV
          field.squeeze(cx / n, cz / n, d, d * flat);
        }
      }

      once('melt', SQUEEZE_START + 8, 'THE ICE FAR FROM YOU IS CRACKING!', 2.4);
      if (aliveAtStart > 1) once('late', 75, 'Last chance — keep hopping!', 2.2);
    },
    update(_dt: number, time: number) {
      field.sync();
      waterTex.offset.x = time * 0.006;
      waterTex.offset.y = time * 0.004;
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
  tagline: 'Every floe you touch drops in a second. Be the last one dry!',
  howTo: 'KEEP HOPPING! Any ice you touch cracks and falls a moment later. Jump to fresh floes and outlast everyone.',
  environment: 'frozen-lake-dusk',
  props: [
    'red-cabin',
    'stabbur',
    'julenek',
    'nisse',
    'kicksled',
    'birch-tree',
    'pine-tree-snowy',
    'lantern',
    'flag-garland',
    'lamp-post',
    'rock-snowy',
  ],
  timeLimitSec: 100,
  survivorsToWin: () => 1,
  create: (ctx) => build(ctx),
};

export default thinIce;
