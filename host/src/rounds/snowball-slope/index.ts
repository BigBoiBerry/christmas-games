import * as THREE from 'three';
import type { PlayerHandle, RoundContext, RoundDefinition, RoundInstance } from '../types';
import { at, buildCourse, finish, gaps, gates, grade, half, scenery, span } from './mountain';
import { hazards } from './hazards';
import { lodge } from './lodge';

async function build(ctx: RoundContext): Promise<RoundInstance> {
  const view = scenery(ctx);
  const { put } = view;
  const drawArch = buildCourse(ctx, put);
  const obstacles = hazards(ctx, put);

  // Snow shelves and stands of firs frame the trail, with clear blue drops at the ravines.
  put('box', 'frost', 0, 160, -12, 190, 1, 520, '#729ed6');
  for (const side of [-1, 1]) {
    for (let s = -30; s < finish + 30; s += 4) {
      const edge = s < 8 ? 8 : half;
      const ravine = gaps.some(g => s > g - 2 && s < g + span + 2);
      if (!ravine) {
        put('orb', 'snow', side * (edge + 4.6), s, -1.25, 5.3, 1.6 + ctx.rng(), 4.6);
      }
      const x = side * (edge + 2.2 + ctx.rng() * 4.3);
      const size = 0.8 + ctx.rng() * 1.3;
      if (ravine || (side === -1 && Math.abs(s - (finish - 6)) < 5)) continue;
      const base = 0;
      put('rod', 'wood', x, s, base, size * 0.18, size * 2, size * 0.18);
      for (let layer = 0; layer < 2; layer++) {
        const r = size * (1.15 - layer * 0.28);
        const h = base + size * (1.85 + layer * 1.12);
        put('cone', 'pine', x, s, h, r, 2.45 * size, r, layer ? '#ceffff' : '#9bcddf');
        put('cone', 'snow', x, s, h + size * 0.34, r * 0.88, 2.05 * size, r * 0.88);
      }
    }
    for (let i = 0; i < 4; i++) {
      const x = side * (6.6 + (i % 2) * 0.85);
      put('box', 'wrap', x, -3 + Math.floor(i / 2), 0.38, 0.77, 0.77, 0.77);
    }
    for (let i = 0; i < 18; i++) {
      const s = -50 + 24 * i;
      const h = 19 + ctx.rng() * 28;
      put('cone', 'frost', side * 36, s, -8, 22, h, 22, '#94add2');
      put('cone', 'snow', side * 36, s, -8 + h * 0.31, 9.1, h * 0.41, 9.1);
    }
  }
  put('box', 'snow', 0, -20, -1.04, 35, 2, 26);
  lodge(put, 0, -12, 0);
  lodge(put, -11, finish - 6, 1.4);
  put('box', 'snow', -11, finish - 6, -0.65, 8.6, 4.1, 7.5);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 13; i++) {
      const x = side * (0.25 + 0.5 * i);
      put('box', 'frost', x, 2.5, 0.012, 0.5, 0.02, 0.52, i % 2 ? '#ef4562' : '#ffffff');
    }
    for (const s of [4.5, 5.4]) {
      put('box', 'frost', side * 0.68, s, 0.017, 1.69, 0.025, 0.33, '#38a49e', 0, -side * 0.53);
    }
  }

  const cabin = await ctx.art.prop('cabin');
  cabin.position.copy(at(6.5, finish + 11));
  cabin.scale.setScalar(1.8);
  cabin.rotation.y = -0.5;
  ctx.root.add(cabin);

  for (const s of gates) {
    put('box', 'felt-green', 0, s, 0.012, 13, 0.02, 0.65);
    put('box', 'glow-cold', 0, s, 0.025, 13, 0.02, 0.13);
    for (const side of [-1, 1]) {
      put('rod', 'gold', side * half, s, 1.55, 0.085, 3.1, 0.085);
      put('box', 'felt-green', side * (half - 0.68), s, 2.55, 1.35, 0.92, 0.09);
      for (const arm of [-1, 1]) {
        put('box', 'frost', side * (half - 0.68) + arm * 0.2, s + 0.06, 2.54, 0.52, 0.12, 0.05, '#ffffff', 0, 0, arm * 0.65);
      }
    }
  }
  view.seal();
  // Aim at face height for the lineup, then lower the rail to leave space ahead of the
  // leaders. Core brings the focus halfway back to the pack. Allow room even at minimum
  // zoom when a lone leader gets more than a camera window ahead of the other racers.
  const rail = [at(0, -6, 0.6), at(0, 2, 0.6), at(0, 8, -1.1), at(0, 18, -6.2),
    at(0, 24, -7.5), at(0, finish + 4, -7.5)];
  const progress = new Map<PlayerHandle, number>();
  let nextSound = 0;
  let midway = false;
  // Frequent quiet recovery points keep the pack in the shared camera window.
  const saves = [12, 29, 46, 62, gates[0], 92, 110, 127, gates[1], 164, 179, 194, gates[2],
    ...gaps.map(g => g + 14), gates[3], 296, 312, 328, 342];
  const line = [
    [0, 9], [2, 26], [-1, 44], [1.5, 60], [0, 73], [2.4, 84], [-2.4, 97], [2.4, 110],
    [-2.4, 123], [2.4, 136], [0, 146], [2, 160], [-2, 175], [2, 190], [-2, 205],
    [2.8, 220], [2.8, 227], [2.8, 234], [-2.8, 241], [-2.8, 249], [-2.8, 255],
    [2.8, 262], [2.8, 269], [2.8, 276], [0, 283], [-2.4, 300], [2, 316], [-2.4, 332], [0, finish + 2],
  ];
  return {
    getSpawnPoints(count) {
      const spacing = Math.min(1.65, 13.75 / Math.max(count - 1, 1));
      return Array.from({ length: count }, (_, i) => ({
        position: at((i - (count - 1) / 2) * spacing, 0, 0.055), yaw: 0,
      }));
    },
    camera: {
      mode: 'rail', rail,
      offset: new THREE.Vector3(0, 14, -19), fov: 52,
    },
    introFlyover: [at(-6, 383, 14), at(0, 361, 10), at(6, 290, 12), at(-5, 225, 10),
      at(5, 160, 10), at(-4, 85, 8), at(0, 28, 13), at(0, 10, 7.5)],
    botPath: line.map(([x, s]) => at(x, s)),
    killY: -4,
    fixedUpdate(_dt, time) {
      if (time <= 0) return;
      obstacles.step(time);
      let lead = 0;
      for (const p of ctx.players) if (p.status === 'playing') lead = Math.max(lead, -p.position.z);
      for (const p of ctx.players) {
        if (p.status !== 'playing') continue;
        const s = -p.position.z;
        // A mild tailwind only outside the 18 m framing window. Preserve jump distances
        // through the ravines and return to normal speed well before overtaking.
        const tailwind = s > 212 && s < 281 ? 0 : 0.17 * THREE.MathUtils.smoothstep(lead - s, 18, 32);
        p.setSpeedMultiplier(1 + tailwind);
        if (!midway && s > finish / 2) {
          midway = true;
          ctx.fx.announce('Halfway! Watch the ice!', 2);
        }
        if (p.position.y < grade * s - 0.45 || Math.abs(p.position.x) > half) continue;
        const last = progress.get(p) ?? 0;
        const save = saves.findLast(u => u <= s);
        if (save === undefined || save <= last) continue;
        progress.set(p, save);
        p.setCheckpoint(at(THREE.MathUtils.clamp(p.position.x, -4.8, 4.8), save, 0.14), 0);
        if (gates.includes(save) && time > nextSound) {
          nextSound = time + 1.4;
          ctx.audio.play('checkpoint', { volume: 0.6 });
          ctx.art.effects.sparkle(ctx.scene, at(p.position.x, save, 1.5));
        }
      }
    },
    update(_dt, time) {
      drawArch(time);
      obstacles.draw(time);
      view.flush();
    },
    dispose() {
      for (const p of ctx.players) p.setSpeedMultiplier(1);
      view.dispose();
    },
  };
}

const round: RoundDefinition = {
  id: 'snowball-slope', title: 'Snowball Slope', kind: 'race', environment: 'snowy-day',
  tagline: 'Race the avalanche to the summit!',
  howTo: 'Stick DOWN to climb. Dodge the red lanes, JUMP the hammers and take the logs or leap for a boost!',
  timeLimitSec: 100, create: build,
};
export default round;
