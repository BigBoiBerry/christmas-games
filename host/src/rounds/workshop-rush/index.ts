import * as THREE from 'three';
import type { PlayerHandle, RoundContext, RoundDefinition, RoundInstance } from '../types';
import { factory, V, sides, cherry, mint, cream, ink, gold, spruce, berry } from './factory';
import { machines } from './machines';
import { dress } from './scenery';

async function build(ctx: RoundContext): Promise<RoundInstance> {
  const f = factory(ctx);
  const line = machines(ctx, f);
  const R = ctx.RAPIER.ColliderDesc;
  const path: THREE.Vector3[] = [];
  const waypoint = (d: number, x = 0, y = 0) => path.push(V(x, y, -d));
  const progress = new Map<PlayerHandle, number>();
  let lastChime = -1;
  function checkpoint(d: number, caption?: string, top = 0) {
    const p = f.bay(-d);
    const key = !!caption;
    p.box(spruce, 0, top + 0.008, -d, 11.7, 0.015, key ? 0.75 : 0.18);
    p.box(mint, 0, top + 0.02, -d, 11.7, 0.022, key ? 0.28 : 0.08);
    if (key) for (const s of sides) {
      p.drum(gold, 6.1 * s, top + 1.34, -d, 0.095, 2.7);
      p.bead(cream, 6.1 * s, top + 2.73, -d, 0.21);
      p.box(spruce, 6.81 * s, top + 2.08, -d, 1.43, 0.96, 0.14);
      p.box(mint, 6.81 * s, top + 2.08, -d, 0.51, 0.51, 0.18, 0, Math.PI / 4);
    }
    let first = true;
    ctx.physics.addSensor(R.cuboid(6.3, 2.5, 0.19), V(0, top + 2.26, -d), {
      onEnter(player) {
        if (player.status !== 'playing' || (progress.get(player) ?? 0) >= d) return;
        progress.set(player, d);
        player.setCheckpoint(V(THREE.MathUtils.clamp(player.position.x, -4, 4), top + 0.05, -d));
        if (!key) return;
        if (first) ctx.fx.announce(caption!, 1.7);
        first = false;
        if (ctx.elapsed - lastChime > 0.85) {
          lastChime = ctx.elapsed;
          ctx.audio.play('checkpoint', { volume: 0.55 });
        }
        ctx.art.effects.sparkle(ctx.scene, player.position.clone().setY(top + 0.85));
        ctx.fx.haptic(player, [45]);
      },
    });
  }

  // 1. Sorting line. Two fixed lanes and a reversing lane in each bank.
  f.deck(-7, 8);
  for (let d = -7; d < 257; d += 24) f.rail(d, d + 24);
  ctx.physics.addStatic(R.cuboid(6, 1.5, 0.2), { position: V(0, 1.3, 6.85) });
  const route = [0, 4, -4, 0];
  for (let i = 0; i < 4; i++) {
    const start = 8 + i * 19;
    for (const x of [-4, 0, 4]) {
      const boost = x === route[i];
      const reverse = x === route[(i + 1) % 3];
      line.belt(start, start + 15, x, 4, boost ? -3.4 : reverse ? 2.55 : -2.85, !boost && !reverse);
    }
    waypoint(start + 3, route[i]);
    waypoint(start + 13, route[i]);
    if (i < 3) {
      f.deck(start + 15, start + 19);
      checkpoint(start + 17);
    }
  }

  // 2. Allow the 0.7 m dive capsule plus its initial hop under a closed shoe.
  checkpoint(83, 'DIVE under the stamps!');
  for (let i = 0; i < 5; i++) {
    const d = 93 + i * 17;
    f.deck(d - 13, d + 4);
    line.press(d, i);
    waypoint(d, i % 2 ? -2.1 : 2.1);
    checkpoint(d + 5);
  }

  // 3. Wrapping drums. The two shorter rolls leave a passing lane.
  checkpoint(171, 'JUMP the paper rolls!');
  for (let i = 0; i < 5; i++) {
    const d = 181 + 17 * i;
    f.deck(d - 16, d + 1);
    path.push(line.roller(d, i));
    waypoint(d + 5);
    if (i < 4) checkpoint(d + 8);
  }

  // 4. Clockwork railway. Safe platforms separate the crossings and paired gears.
  f.deck(250, 269);
  checkpoint(255, 'Red lights mean train!');
  for (let i = 0; i < 3; i++) {
    const d = 259 + i * 42;
    line.train(d, i === 1 ? -1 : 1);
    waypoint(d);
    checkpoint(d + 5);
    if (i === 2) break;
    line.gear(d + 16.4, 0.53 + i * 0.12);
    line.gear(d + 28.6, -0.57 - i * 0.12);
    waypoint(d + 16.4);
    waypoint(d + 28.6);
    waypoint(d + 36);
    f.deck(d + 34, d + (i === 0 ? 52 : 58));
    checkpoint(d + 37);
  }

  // 5. Down the parcel chute to the sleigh. Each landing drops 0.55 m.
  checkpoint(352, 'Hop the gifts to the sleigh!');
  waypoint(356);
  for (let i = 0; i < 3; i++) {
    const from = 361 + 11 * i, top = -(i + 1) * 0.55;
    const x = [1.4, -1.4, 0][i];
    const color = [cherry, spruce, berry][i];
    const wrap = new THREE.Mesh(new THREE.BoxGeometry(9.7, 2.6, 9), ctx.art.giftWrap(color, cream));
    wrap.position.set(x, top - 1.3, -from - 4.5);
    wrap.receiveShadow = true;
    ctx.root.add(wrap);
    ctx.physics.addStatic(R.cuboid(4.85, 1.3, 4.5), { position: wrap.position });
    const p = f.bay(wrap.position.z);
    p.box(gold, x, top - 1.27, wrap.position.z, 1.03, 2.62, 9.04);
    p.box(gold, x, top - 1.27, wrap.position.z, 9.74, 2.64, 1.03);
    waypoint(from + 4.5, x, top);
  }
  const dock = -2.2;
  f.deck(394, 400, dock);
  checkpoint(397, undefined, dock);
  line.belt(400, 414, 0, 12, -4.6, false, dock);
  f.rail(394, 425, dock);
  f.deck(414, 429, dock);
  waypoint(398, 0, dock);
  waypoint(424, 0, dock);
  const finish = f.bay(-421);
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) {
    finish.box((i + j) % 2 ? ink : cream, (i - 7.5) * 0.75, dock + 0.018, -421 - j * 0.75, 0.75, 0.035, 0.75);
  }
  ctx.physics.addSensor(R.cuboid(6.5, 3, 0.6), V(0, dock + 2.8, -421.58), {
    onEnter(player) {
      if (player.status !== 'playing') return;
      ctx.finish(player);
      ctx.art.effects.confetti(ctx.scene, player.position.clone().setY(dock + 1));
    },
  });
  const disposeScenery = await dress(ctx, f);
  f.bake();
  line.update(0);
  return {
    getSpawnPoints(count) {
      const cols = Math.ceil(count / 2);
      return Array.from({ length: count }, (_, i) => ({
        position: V(((i % cols) - (cols - 1) / 2) * 1.78 + (i >= cols ? 0.39 : -0.39), 0.04, i >= cols ? 2.1 : 0),
        yaw: 0,
      }));
    },
    camera: {
      // Rail at face height so the focus sits on the pack (not metres below it).
      mode: 'rail', rail: [V(0, 0.9, 5), V(0, 0.9, -358), V(0, dock + 0.9, -395), V(0, dock + 0.9, -426)],
      offset: V(0, 6.8, -12), fov: 54, window: 8, minZoom: 0.8,
    },
    killY: -7,
    botPath: path,
    introFlyover: [V(-5, 10, -110), V(2, 5, -89), V(4, 5, -60), V(-4, 6, -32), V(0, 8.6, -18), V(0, 7, -10)],
    fixedUpdate(_dt, time) {
      line.update(time);
      // Help a runner recover from a tumble before the camera has to respawn
      // them. No boost within one second of the leader or on the last sprint.
      let front = 0;
      for (const p of ctx.players) if (p.status === 'playing') front = Math.max(front, -p.position.z);
      for (const p of ctx.players) {
        const deficit = front + p.position.z;
        p.setSpeedMultiplier(p.position.z < -397 ? 1 : 1 + 0.18 * THREE.MathUtils.smoothstep(deficit, 7, 14));
      }
    },
    dispose() {
      for (const p of ctx.players) p.setSpeedMultiplier(1);
      disposeScenery();
      line.dispose();
      f.dispose();
    },
  };
}

export default {
  id: 'workshop-rush',
  title: 'Workshop Rush',
  tagline: 'The last sleigh leaves in 100 seconds!',
  howTo: 'Ride the green belts. DIVE under stamps, JUMP the rolls and beat the trains to the sleigh!',
  environment: 'workshop',
  kind: 'race',
  props: ['sleigh'],
  timeLimitSec: 100,
  create: build,
} satisfies RoundDefinition;
