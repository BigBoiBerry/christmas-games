import * as THREE from 'three';
import type { CameraSetup, PlayerHandle, RoundContext, RoundDefinition, RoundInstance } from '../types';
import { at, bridgeLane, buildCourse, finish, gaps, gates, grade, half, scenery, span } from './mountain';
import { avalanche } from './avalanche';
import { hazards } from './hazards';
import { farms, village, villageProps } from './village';

export function slopeCamera(): CameraSetup {
  const rail = [at(0, -5, 0.9), at(0, finish + 9, 0.9)];
  return {
    mode: 'chase', rail,
    // Eased after the Dec 22 playtest (was min(5.4, 4.4 + 0.025 t), grace 1.2 s, maxLead 14): ~8-10%
    // slower, a longer head start, and the leader may pull 22 m (was 18 m) ahead of the stripe before
    // the camera hurries everyone else along. It still sweeps the finish (400 m) at ~85 s.
    chase: { speed: t => Math.min(5.0, 4.0 + t * 0.022), graceSec: 2.2, catchDistance: 4, maxLead: 18 },
    // Shallow pitch and a longer lens keep the leader readable 22 m ahead of the stripe.
    offset: new THREE.Vector3(0, 8, 22.05), fov: 25, lead: 3.65, minZoom: 1, maxZoom: 1.7,
  };
}

const GRANITE = '#a39590';
/** Deterministic 0..1 per tree slot, so new scenery does not shift the round's rng stream. */
const heath = (s: number, side: number) => {
  const v = Math.sin(s * 12.9898 + side * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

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
      if (farms.some((u, i) => side === (i % 2 ? 1 : -1) && Math.abs(s - u) < 5)) continue;
      if (ravine) continue;
      // Bare granite knobs of the heath poke through the snow between the pines.
      if (heath(s, side) < 0.22) {
        put('orb', 'packed-snow', x, s, -0.15, size * 1.9, size * 0.95, size * 1.5, GRANITE, 0, s);
        put('orb', 'packed-snow', x - side * size * 0.3, s, size * 0.35, size * 1.4, size * 0.5, size * 1.1);
        continue;
      }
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
    // Rounded granite hills of Fjæreheia, snow lying in patches on their crowns.
    for (let i = 0; i < 21; i++) {
      const s = -50 + 24 * i;
      const h = 19 + ctx.rng() * 28;
      put('orb', 'packed-snow', side * 36, s, -8, 20, h * 0.55, 18, i % 3 ? GRANITE : '#7d726e', 0, i);
      put('orb', 'packed-snow', side * (35 - (i % 2) * 3), s + 2, -8 + h * 0.18, 14, h * 0.4, 13);
      put('cone', 'pine', side * (29 + (i % 3) * 2), s - 7, -2, 2.4, 6 + (i % 4), 2.4, '#9bcddf');
    }
  }
  put('box', 'snow', 0, -20, -1.04, 35, 2, 26);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 13; i++) {
      const x = side * (0.25 + 0.5 * i);
      put('box', 'frost', x, 2.5, 0.012, 0.5, 0.02, 0.52, i % 2 ? '#ef4562' : '#ffffff');
    }
    for (const s of [4.5, 5.4]) {
      put('box', 'frost', side * 0.68, s, 0.017, 1.69, 0.025, 0.33, '#38a49e', 0, -side * 0.53);
    }
  }

  const town = await village(ctx, put);
  for (const s of gates) {
    put('box', 'felt-green', 0, s, 0.012, 13, 0.02, 0.65);
    put('box', 'glow-cold', 0, s, 0.025, 13, 0.02, 0.13);
    for (const side of [-1, 1]) {
      put('rod', 'gold', side * half, s, 1.55, 0.085, 3.1, 0.085);
      put('box', 'felt-green', side * (half - 0.68), s, 2.55, 1.35, 0.92, 0.09);
      for (const arm of [-1, 1]) {
        put('box', 'frost', side * (half - 0.68) + arm * 0.2, s - 0.06, 2.54, 0.52, 0.12, 0.05, '#ffffff', 0, 0, arm * 0.65);
      }
    }
  }
  const drawAvalanche = avalanche(ctx, put);
  view.seal();
  const progress = new Map<PlayerHandle, number>();
  let nextSound = 0;
  let midway = false;
  // Save on solid snow either side of each bridge, never in a shortcut gap.
  const saves: number[] = [];
  let previous = 0;
  const bridgeEnds = gaps.flatMap(s => [s - 0.5, s + span + 0.5]);
  for (const end of [...gates, ...bridgeEnds, finish].sort((a, b) => a - b)) {
    const steps = Math.max(1, Math.round((end - previous) / 10));
    for (let i = 1; i < steps; i++) saves.push(previous + i * (end - previous) / steps);
    saves.push(end);
    previous = end;
  }
  const line = [
    [0, 9], [2, 26], [-1, 44], [1.5, 60], [0, 73], [2.4, 84], [-2.4, 97], [2.4, 110],
    [-2.4, 123], [2.4, 136], [0, 146], [2, 160], [-2, 175], [2, 190], [-2, 205],
    [2, 218], [2, 236], [-2, 254], [-2, 272], [2.8, 290], [2.8, 304],
    [-2.8, 312], [-2.8, 325], [2.8, 333], [2.8, 346], [0, 351],
    [-2.4, 365], [2, 379], [-2.4, 392], [0, finish + 2],
  ];
  return {
    getSpawnPoints(count) {
      const spacing = Math.min(1.65, 13.75 / Math.max(count - 1, 1));
      return Array.from({ length: count }, (_, i) => ({
        position: at((i - (count - 1) / 2) * spacing, 0, 0.055), yaw: 0,
      }));
    },
    camera: slopeCamera(),
    introFlyover: [at(-6, finish + 20, 14), at(0, finish + 4, 10), at(6, 290, 12), at(-5, 225, 10),
      at(5, 160, 10), at(-4, 85, 8), at(-10, 8, 10), at(-4, -18, 11), at(0, -14, 10)],
    botPath: line.map(([x, s]) => at(x, s)),
    killY: grade * finish - 3,
    fixedUpdate(_dt, time) {
      if (time <= 0) return;
      obstacles.step(time);
      for (const p of ctx.players) {
        if (p.status !== 'playing') continue;
        const s = -p.position.z;
        if (!midway && s > finish / 2) {
          midway = true;
          ctx.fx.announce('Halfway! Dodge the snowballs!', 2);
        }
        if (p.position.y < grade * s - 0.45 || Math.abs(p.position.x) > half) continue;
        const last = progress.get(p) ?? 0;
        const save = saves.findLast(u => u <= s);
        if (save === undefined || save <= last) continue;
        progress.set(p, save);
        // A missed shortcut must not respawn a stationary runner facing a gap.
        const bridge = gaps.indexOf(save + 0.5);
        const lane = bridge < 0 ? THREE.MathUtils.clamp(p.position.x, -4.8, 4.8) : bridgeLane(bridge);
        p.setCheckpoint(at(lane, save, 0.14), 0);
        if (gates.includes(save) && time > nextSound) {
          nextSound = time + 1.4;
          ctx.audio.play('checkpoint', { volume: 0.6 });
          ctx.art.effects.sparkle(ctx.scene, at(p.position.x, save, 1.5));
        }
      }
    },
    update(_dt, time) {
      // The intro flyover starts at the valley, so the town shows then too.
      town.update(time <= 0 ? finish : Math.max(0, ...ctx.players.map(p => -p.position.z)));
      drawAvalanche(time);
      drawArch(time);
      obstacles.draw(time);
      view.flush();
    },
    dispose() {
      town.dispose();
      view.dispose();
    },
  };
}

const round: RoundDefinition = {
  id: 'snowball-slope', title: 'Snowball Slope', kind: 'race', environment: 'snowy-day', props: villageProps,
  place: 'Fjæreheia, Grimstad',
  tagline: 'Outrun the avalanche to the valley lodge!',
  howTo: 'Hold UP to run downhill. Dodge red lanes, JUMP the hammers and cross on the logs.',
  timeLimitSec: 90, create: build,
};
export default round;
