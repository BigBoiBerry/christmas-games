// Thin Ice — survival round.
//
// A big frozen lake at dusk, broken into organic ice floes. TOUCH-TO-FALL: any floe a player
// stands on starts to give way and drops into the water a moment after first contact (cracks
// spread, the floe shivers, it flushes warm and the lake creaks). The fuse is ~2.4 s at the start
// and tightens to ~1.6 s by ~65 s in (eased after the Dec 22 playtest; was 2.0 -> 1.3 s by 60 s). Gone floes never come back, so the field shrinks until
// one player is left dry. From 34 s a slow squeeze ellipse closes in around the pack as a safety
// net so the round always ends (~45-75 s with 5-12 bots). A Norwegian shore (red cabins, storehouses on stilts, birches, lanterns)
// frames the lake; the camera is a low arena shot from the +Z side so faces read.
import * as THREE from 'three';
import type { PlayerHandle, RoundContext, RoundDefinition, RoundInstance, SpawnPoint } from '../types';
import { IceField, LAKE_R, TILE_TOP, WATER_Y } from './iceField';
import { makeCrackTexture, makeWaterTexture } from './textures';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const SHORE_Y = 0.9;
const BANK_R = LAKE_R + 1.0;
const FUSE_START = 2.4; // fuse (s) of a floe touched at the start of the round...
const FUSE_END = 1.6; // ...tightening to this (the user's "a second or so")...
const FUSE_RAMP = 65; // ...by this many seconds in
const SQUEEZE_START = 34;
const SQUEEZE_R0 = 32; // half-width (m) of the ice kept around the pack at SQUEEZE_START (32 = the whole lake, whatever the pack's offset)...
const SQUEEZE_RATE = 0.4; // ...shrinking by this many m/s...
const SQUEEZE_MIN = 7; // ...down to this + 0.3 m per survivor
const SQUEEZE_MAX_STEP = 0.9; // the ellipse never closes faster than this (m/s), even when the pack gets small
const SQUEEZE_CENTRE_LAG = 0.6; // 1/s: how fast the ellipse centre follows the pack's centre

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

  // ---- Lillesand shore (scenery only) ------------------------------------------------------
  // Granite rim where the snowy shore ends, and the open (frozen-over) bay beyond it at the
  // art kit's water level, dotted with skerries.
  const rimMat = art.material('packed-snow', { color: '#8f8580', tileSize: 3 }).clone();
  rimMat.side = THREE.DoubleSide;
  owned.push(rimMat);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(46, 47.6, 4.2, 96, 1, true), rimMat);
  rim.position.y = SHORE_Y - 2.1;
  root.add(rim);
  owned.push(rim.geometry);
  const ud = ctx.scene.userData;
  const prevGround = ud.artGroundY;
  const envGround = WATER_Y + 1.2;
  ud.artGroundY = envGround;
  owned.push({
    dispose() {
      if (ud.artGroundY !== envGround) return;
      if (prevGround === undefined) delete ud.artGroundY;
      else ud.artGroundY = prevGround;
    },
  });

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

  // Lillesand across the bay (what the camera sees behind the action): white houses up the shore,
  // red sea sheds at the waterline, a sailboat frozen in, and a small Saltholmen-style lighthouse
  // on the right flank.
  place('white-house', BACK - 0.55, 7.0, 0.8);
  place('white-house', BACK + 0.2, 7.5, 0.86);
  place('white-house', BACK + 0.95, 7.0, 0.8);
  place('white-house', BACK - 1.35, 6.5, 0.76);
  place('boathouse', BACK - 0.9, 1.6, 0.85);
  place('boathouse', BACK + 0.58, 1.6, 0.85);
  {
    const [x, z] = polar(BACK + 1.0, BANK_R + 0.9);
    batch('sailboat', x, SHORE_Y - 0.45, z, 0.9, false);
  }
  {
    // lighthouse: tower toward the lake, keeper's house trailing off to the right
    const [x, z] = polar(BACK + 1.75, BANK_R + 6.5);
    const yaw = -(BACK + 1.75);
    batches.set('lighthouse', [new THREE.Matrix4().compose(V(x, SHORE_Y, z), _q.setFromAxisAngle(_up, yaw), V(0.55, 0.55, 0.55))]);
  }
  // Lanterns along the shore. (Props are batched one InstancedMesh per material and prop type, and
  // every type costs draw calls in both the main and shadow pass; the far shore casts no shadows.)
  const lamps = [BACK - 1.1, BACK - 0.25, BACK + 0.6, BACK + 1.45, Math.PI / 2 - 0.95, Math.PI / 2 + 0.95, 0.2, Math.PI - 0.2];
  for (const a of lamps) place('lantern', a, 0.4, 2.0, false);
  for (const [name, transforms] of batches) {
    art
      .propInstanced(name, transforms)
      .then((o) => {
        if (disposed.value) return;
        if (name !== 'lantern') o.traverse((m) => (m.castShadow = false));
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
  let sqD = 0;
  let sqX = 0;
  let sqZ = 0;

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
      offset: V(0, 5.6, 12.8),
      fov: 44,
      minZoom: 0.55,
      maxZoom: 2.3,
    },
    killY: WATER_Y + 0.3,
    botTarget: (p: PlayerHandle) => field.botTarget(p),
    // The flyover looks a few metres ahead along its path, so aim it steeply down at the lake:
    // descend from high above the front-right shore and settle on the arena pose.
    introFlyover: [V(18, 30, 44), V(9, 22, 33), V(3, 14, 22), V(0, 6.0, 14)],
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
        const fuse = FUSE_END + (FUSE_START - FUSE_END) * THREE.MathUtils.clamp(1 - time / FUSE_RAMP, 0, 1);
        for (const p of ctx.players) {
          if (p.status !== 'playing') continue;
          const t = field.contact(p, fuse);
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
        if (n) field.setGroup(cx / n, cz / n, n);
        // The lake closes in around the survivors' centre (wider than deep: it is a TV). The
        // ellipse only ever shrinks, at a capped speed, and its centre follows the pack smoothly,
        // so a death or a lone runner never makes a whole swathe of ice go at once.
        if (n && time > SQUEEZE_START) {
          let d = Math.max(SQUEEZE_MIN + 0.3 * n, SQUEEZE_R0 - (time - SQUEEZE_START) * SQUEEZE_RATE);
          if (n <= 4) d = Math.min(d, 6 + 1.8 * n); // few left: pull them together so faces fill the screen
          if (sqD === 0) {
            sqD = SQUEEZE_R0;
            sqX = cx / n;
            sqZ = cz / n;
          }
          sqD = Math.max(d, sqD - SQUEEZE_MAX_STEP * dt);
          const k = Math.min(1, SQUEEZE_CENTRE_LAG * dt);
          sqX += (cx / n - sqX) * k;
          sqZ += (cz / n - sqZ) * k;
          field.squeeze(sqX, sqZ, sqD, sqD * 0.62);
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
  place: 'Off Lillesand',
  tagline: 'Every floe you touch drops in a second. Be the last one dry!',
  howTo: 'KEEP HOPPING! Any ice you touch cracks and falls a moment later. Jump to fresh floes and outlast everyone.',
  environment: 'frozen-lake-dusk',
  props: ['white-house', 'boathouse', 'sailboat', 'lighthouse', 'lantern'],
  timeLimitSec: 100,
  survivorsToWin: () => 1,
  create: (ctx) => build(ctx),
};

export default thinIce;
