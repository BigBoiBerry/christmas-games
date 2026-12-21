// Lighthouse Signal — survival round off Homborsund fyr (Grimstad), winter dusk.
//
// Eight marked granite skerries in a cold sea, the lighthouse on its own rock at the back. Each
// cycle the keeper hoists a flag with ONE skerry's colour + symbol and the beam swings onto that
// skerry. A countdown floats over it; then every other skerry shudders and sinks. Anyone in the
// sea is out. The rocks come back up, a new signal goes. Countdowns shrink (6 s → 2.5 s), later
// cycles raise fewer rocks, the beam sometimes fakes out, and swells wash over the crowded safe
// rock. Shoving is allowed. 90 s cap: everyone still dry shares the win.
import * as THREE from 'three';
import type { PlayerHandle, RoundContext, RoundDefinition, RoundInstance, SpawnPoint } from '../types';
import { makeBots } from './bots';
import { Countdown, RimTimer } from './countdown';
import { SignalSchedule } from './cycle';
import { KILL_Y, LIGHTHOUSE, SKERRIES, spawnSpots, TIME_LIMIT, TOP, WATER_Y, WOBBLE } from './layout';
import { buildLighthouse, lighthouseProps } from './lighthouse';
import { rockGeometry } from './rock';
import { makeSea } from './sea';
import { buildSkerries } from './skerries';
import { makeWave } from './wave';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const SWELL_SPEED = 10; // m/s across the field
const SWELL_FROM = 19; // starts this far off-centre (off-screen side)
const SWELL_PUSH = 4.6; // sideways shove (m/s)

const CAMERA_POS = V(0, 12.5, 22);
const CAMERA_LOOK = V(0, 1.6, -2.5);

async function build(ctx: RoundContext): Promise<RoundInstance> {
  const { root, art, rng } = ctx;
  const owned: { dispose(): void }[] = [];
  const disposed = { value: false };

  const previousGround = ctx.scene.userData.artGroundY;
  const artGroundY = WATER_Y - 0.25;
  ctx.scene.userData.artGroundY = artGroundY;

  // ---- sea, skerries, lighthouse ------------------------------------------------------------
  const sea = makeSea({ x: LIGHTHOUSE.x, z: LIGHTHOUSE.z, r: LIGHTHOUSE.rockR * 1.1 });
  owned.push(sea.material, sea.mesh.geometry);
  root.add(sea.mesh);
  const skerries = buildSkerries(ctx, SKERRIES, owned);
  sea.rocks.forEach((v, i) => {
    const s = skerries[i];
    if (s) v.set(s.def.x, s.def.z, s.def.r, TOP);
  });
  const rig = await buildLighthouse(ctx, owned, disposed);

  // Distant, unreachable skerries for depth (one merged mesh, no colliders).
  {
    const far: [number, number, number, number][] = [
      [-30, -21, 3.0, 0.45], [-37, -6, 2.2, 0.35], [31, -23, 3.4, 0.5], [38, -8, 2.4, 0.3], [-22, -38, 4.0, 0.9], [24, -40, 3.4, 0.7],
      [-40, 10, 2.6, 0.3], [41, 9, 2.4, 0.35],
    ];
    const geos = far.map(([x, z, r, top], i) => rockGeometry({ r, top, bottom: -2, seed: 70 + i * 3.3, snow: 0.8, segments: 22 }).translate(x, 0, z));
    const { mergeGeometries } = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
    const merged = mergeGeometries(geos)!;
    for (const g of geos) g.dispose();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    owned.push(merged, mat);
    const m = new THREE.Mesh(merged, mat);
    m.receiveShadow = true;
    root.add(m);
  }

  const wave = makeWave();
  owned.push(wave);
  root.add(wave.mesh);

  const countdown = new Countdown();
  const rim = new RimTimer();
  owned.push(countdown, rim);
  root.add(countdown.sprite, rim.mesh);

  // ---- logic --------------------------------------------------------------------------------
  const sched = new SignalSchedule(rng, SKERRIES);
  const tops = SKERRIES.map(() => TOP);
  let now = 0;
  let started = false;
  let captionUntil = 0;
  let lastTick = -1;
  let swellX = 0;
  let swellOn = false;
  let swellDir: 1 | -1 = 1;
  let swellAt = 0;
  const swellHit = new Set<string>();
  const swellRock = new Set<number>();

  const say = (text: string, dur = 1.8, force = false) => {
    if (!force && now < captionUntil) return;
    ctx.fx.announce(text, dur);
    captionUntil = now + dur * 0.85;
  };
  const alive = () => ctx.players.filter((p) => p.status === 'playing');

  const botTarget = makeBots(sched, SKERRIES, () => tops, () => now, rng, () => ctx.players);

  const applyLevels = (time: number) => {
    skerries.forEach((s, i) => {
      const { y, shake } = started ? sched.level(i, time) : { y: TOP, shake: 0 };
      tops[i] = y;
      s.topY = y;
      s.shake = shake;
      const jig = shake > 0 ? Math.sin(time * 31 + i * 1.7) * 0.035 * shake : 0;
      s.group.position.y = y - TOP + jig;
      // The pennant pops up once its lower edge clears the sea (never lies flat on the water).
      s.pennant.visible = y + 1.93 > WATER_Y + 0.05;
      s.group.rotation.set(
        shake > 0 ? Math.sin(time * 23 + i) * 0.03 * shake : 0,
        0,
        shake > 0 ? Math.cos(time * 19 + i * 2.3) * 0.03 * shake : 0,
      );
    });
  };

  const instance: RoundInstance = {
    getSpawnPoints(count: number): SpawnPoint[] {
      return spawnSpots(count).map(({ x, z }) => ({ position: V(x, TOP + 0.08, z), yaw: Math.PI }));
    },
    camera: {
      mode: 'fixed',
      position: CAMERA_POS,
      lookAt: CAMERA_LOOK,
      fov: 40,
    },
    killY: KILL_Y,
    botTarget,
    introFlyover: [V(30, 27, 62), V(15, 20, 42), V(4, 15.5, 29), CAMERA_POS.clone()],
    start() {
      // Our own Homborsund fyr stands at the back; hide the preset's distant one.
      const far = ctx.scene.getObjectByName('art:far-lighthouse');
      if (far) far.visible = false;
      started = true;
      sched.begin(now);
      say('Watch the lighthouse!', 2.2, true);
    },
    onPlayerOut(p: PlayerHandle) {
      art.effects.puff(ctx.scene, p.position.clone().setY(WATER_Y + 0.15), { color: '#d7f0ff', size: 1.3 });
      ctx.audio.play('splash-big', { volume: 0.7, rate: 0.95 + rng() * 0.15 });
      ctx.fx.shake(0.15, 0.25);
      return 'eliminate';
    },
    fixedUpdate(dt: number, time: number) {
      now = time;
      if (!started) {
        applyLevels(time);
        return;
      }
      const live = alive();
      let cx = 0;
      let cz = 0;
      for (const p of live) {
        cx += p.position.x;
        cz += p.position.z;
      }
      const from = live.length ? { x: cx / live.length, z: cz / live.length } : { x: 0, z: 0 };
      const c0 = sched.cycle;
      for (const e of sched.step(time, from)) {
        const c = sched.cycle!;
        switch (e) {
          case 'signal':
            ctx.audio.play('whoosh', { volume: 0.55, rate: 0.7 });
            if (c.fake >= 0 && c.index === 3) say('Careful — the keeper is tricky now!', 2);
            break;
          case 'settle': {
            const m = skerries[c.safe].marking;
            say(`${m.name}!`, Math.min(2.2, c.countdown * 0.6), true);
            ctx.audio.play('jingle', { volume: 0.6 });
            for (const p of live) if (!p.isBot) ctx.fx.haptic(p, [60]);
            lastTick = Math.ceil(c.countdown);
            break;
          }
          case 'wobble':
            ctx.audio.play('ice-creak', { volume: 0.6, rate: 0.6 });
            ctx.fx.shake(0.12, WOBBLE);
            break;
          case 'sink':
            ctx.audio.play('crack', { volume: 0.55, rate: 0.55 });
            ctx.audio.play('splash', { volume: 0.6, rate: 0.7 });
            ctx.fx.shake(0.22, 0.6);
            for (let i = 0; i < skerries.length; i++) {
              if (i === c.safe || !c.up[i]) continue;
              const s = skerries[i];
              art.effects.puff(ctx.scene, V(s.def.x, WATER_Y + 0.3, s.def.z), { color: '#e4f4ff', size: 2.2 });
            }
            break;
          case 'down':
            if (c.index === 0) say('Only the signalled rock stays dry!', 1.8);
            break;
          case 'swell':
            if (c.swell) {
              swellOn = true;
              swellDir = c.swell.dir;
              swellAt = time;
              swellX = -swellDir * SWELL_FROM;
              swellHit.clear();
              swellRock.clear();
              say(swellDir > 0 ? 'BIG SWELL!  ➜' : '⬅  BIG SWELL!', 1.6, true);
              ctx.audio.play('whoosh', { volume: 0.8, rate: 0.5 });
            }
            break;
          case 'rise':
            ctx.audio.play('splash', { volume: 0.45, rate: 0.55 });
            break;
        }
      }
      void c0;

      // Countdown ticks.
      const c = sched.cycle;
      if (c && c.safe >= 0 && time >= c.settle && time < c.sink) {
        const n = Math.ceil(c.sink - time);
        if (n !== lastTick && n >= 1) {
          lastTick = n;
          ctx.audio.play('countdown-tick', { volume: n <= 2 ? 0.55 : 0.35, rate: n <= 2 ? 1.2 : 1 });
        }
      }

      applyLevels(time);

      // The swell: a crest sweeps across; whoever stands on a rock when it passes gets shoved.
      if (swellOn) {
        const prevX = swellX;
        swellX = -swellDir * SWELL_FROM + swellDir * SWELL_SPEED * (time - swellAt);
        for (const p of live) {
          const key = p.id as string;
          if (swellHit.has(key)) continue;
          const crossed = (prevX - p.position.x) * (swellX - p.position.x) <= 0;
          if (crossed && p.position.y > TOP - 0.4 && p.position.y < TOP + 1.2) {
            swellHit.add(key);
            ctx.physics.hit(p, V(swellDir * SWELL_PUSH, 1.6, (rng() - 0.5) * 0.8), 0);
            if (!p.isBot) ctx.fx.haptic(p, [30, 40, 60]);
          }
        }
        skerries.forEach((s, i) => {
          if (swellRock.has(i) || s.topY < 0.2) return;
          if ((prevX - s.def.x) * (swellX - s.def.x) <= 0) {
            swellRock.add(i);
            art.effects.puff(ctx.scene, V(s.def.x - swellDir * s.def.r, TOP + 0.3, s.def.z), { color: '#eaf6ff', size: 1.8 });
            ctx.audio.play('splash', { volume: 0.35, rate: 0.8 + rng() * 0.3 });
          }
        });
        if (Math.abs(swellX) > SWELL_FROM + 2) swellOn = false;
      }

      if (time > TIME_LIMIT - 10.5 && time < TIME_LIMIT - 9.5) say('10 seconds left — hang on!', 2, true);
    },
    update(dt: number, time: number) {
      // Beam aim.
      const c = sched.cycle;
      const b = started ? sched.beam(time) : null;
      const aim = _aim;
      if (!b) {
        // Idle sweep: the light scans the field and the sea.
        const a = time * 0.7;
        aim.set(Math.sin(a) * 15, WATER_Y, -4 + Math.cos(a * 0.8) * 7);
        _idle.copy(aim);
      } else {
        const pa = b.from >= 0 ? rockPoint(b.from, _a) : _a.copy(_idle);
        const pb = rockPoint(b.to, _b);
        aim.lerpVectors(pa, pb, b.k);
      }
      rig.aim(aim, 1);
      sea.material.uniforms.uBeam.value.set(aim.x, aim.z, 3.2, 1);
      sea.material.uniforms.uTime.value = time;
      const shakes = sea.material.uniforms.uShake.value as number[];
      skerries.forEach((s, i) => {
        sea.rocks[i].w = s.topY;
        shakes[i] = s.shake;
      });
      const sw = sea.material.uniforms.uSwell.value as THREE.Vector4;
      sw.set(swellX, swellDir, swellOn ? 1 : 0, 0);
      wave.set(swellX, swellDir, swellOn);

      // Flag hoist.
      if (c && c.safe >= 0) {
        const h = time < c.settle - 0.45 ? 0 : time < c.settle ? (time - (c.settle - 0.45)) / 0.45 : time < c.rise ? 1 : Math.max(0, 1 - (time - c.rise) / 0.8);
        rig.setFlag(h, c.safe);
      } else rig.setFlag(0, -1);
      rig.update(dt, time);

      // Countdown over the safe rock.
      if (c && c.safe >= 0 && time >= c.settle && time < c.sink) {
        const s = skerries[c.safe];
        const left = c.sink - time;
        countdown.sprite.visible = true;
        // Over the rock's far edge: clear of the crowd in the middle, still clearly on this rock.
        countdown.sprite.position.set(s.def.x, TOP + 1.9 + Math.sin(time * 3) * 0.05, s.def.z - s.def.r * 0.8);
        countdown.draw(s.marking, left, c.countdown);
        rim.mesh.visible = true;
        rim.mesh.position.set(s.def.x, TOP + 0.075, s.def.z);
        rim.set(s.def.r * 0.8, s.marking.color, left / c.countdown, left < 1.2 ? 0.8 * (0.5 + 0.5 * Math.sin(time * 18)) : 0);
      } else {
        countdown.sprite.visible = false;
        rim.mesh.visible = false;
      }

      skerries.forEach((s, i) => {
        s.pennant.rotation.y = Math.sin(time * 1.4 + i * 1.3) * 0.35 - 0.25;
      });
    },
    dispose() {
      disposed.value = true;
      rig.dispose();
      if (ctx.scene.userData.artGroundY === artGroundY) {
        if (previousGround === undefined) delete ctx.scene.userData.artGroundY;
        else ctx.scene.userData.artGroundY = previousGround;
      }
      for (const o of owned) o.dispose();
    },
  };

  // Debug handle for tools (probe/shot --eval): runtime.instance.__lighthouse.sched.
  Object.defineProperty(instance, '__lighthouse', { value: { sched, skerries }, enumerable: false });

  const _aim = new THREE.Vector3();
  const _idle = new THREE.Vector3();
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  function rockPoint(i: number, out: THREE.Vector3) {
    const s = skerries[i];
    return out.set(s.def.x, Math.max(WATER_Y, s.topY), s.def.z);
  }

  return instance;
}


const lighthouseSkerries: RoundDefinition = {
  id: 'lighthouse-skerries',
  title: 'Lighthouse Signal',
  kind: 'survival',
  place: 'Homborsund fyr',
  tagline: 'The keeper signals ONE skerry. Every other rock sinks into the sea.',
  howTo: 'Watch the flag and the beam: get onto the rock with that colour and symbol before the countdown ends! JUMP between rocks, shoving is allowed.',
  environment: 'skerry-coast',
  props: lighthouseProps,
  timeLimitSec: TIME_LIMIT,
  survivorsToWin: () => 1,
  create: (ctx) => build(ctx),
};

export default lighthouseSkerries;
