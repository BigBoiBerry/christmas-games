import * as THREE from 'three';
import type { RoundContext, RoundDefinition, RoundInstance } from '../types';
import { addFloor, camera, ENTRY_Z, EXIT_Z, spawnPoints, WATER_Y } from './arena';
import { applyHits, BOWLS, bowlHeight, BowlingWaves, laneX, makeDodgeBots, type Shot } from './waves';

function create(ctx: RoundContext): RoundInstance {
  addFloor(ctx);
  const owned: { dispose(): void }[] = [];
  const waves = new BowlingWaves();
  const visuals = new Map<Shot, THREE.Mesh>();
  const models = Object.fromEntries(Object.entries(BOWLS).map(([kind, spec]) => {
    const wheel = kind === 'cheese' || kind === 'bounce';
    const geometry = wheel
      ? new THREE.CylinderGeometry(spec.radius, spec.radius, spec.halfWidth * 2, 24).rotateZ(Math.PI / 2)
      : new THREE.SphereGeometry(spec.radius, 20, 12);
    const material = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.81 });
    owned.push(geometry, material);
    return [kind, { geometry, material }];
  }));
  let started = false;
  return {
    camera,
    getSpawnPoints: spawnPoints,
    killY: WATER_Y,
    botTarget: makeDodgeBots(ctx, waves),
    start() {
      started = true;
    },
    onPlayerOut(player) {
      ctx.art.effects.puff(ctx.scene, player.position.clone().setY(WATER_Y + 0.12), { color: '#c9efff', size: 1.15 });
      return 'eliminate';
    },
    fixedUpdate(_dt, time) {
      if (!started) return;
      const volley = waves.advance(ctx, time);
      if (volley) {
        ctx.audio.play('whoosh', { volume: 0.45, rate: 0.75 });
        for (const shot of volley) {
          const { geometry, material } = models[shot.kind];
          const mesh = new THREE.Mesh(geometry, material);
          mesh.castShadow = true;
          mesh.visible = false;
          ctx.root.add(mesh);
          visuals.set(shot, mesh);
        }
      }
      for (const [shot, mesh] of visuals) {
        const z = ENTRY_Z + (time - shot.launch) * shot.speed;
        if (z < ENTRY_Z) continue;
        if (z > EXIT_Z) {
          mesh.removeFromParent();
          visuals.delete(shot);
        } else {
          mesh.visible = true;
          mesh.position.set(laneX(shot, z), bowlHeight(shot, z), z);
          mesh.rotation.x = (z - ENTRY_Z) / BOWLS[shot.kind].radius;
          applyHits(ctx, shot, z);
        }
      }
    },
    dispose() {
      for (const resource of owned) resource.dispose();
    },
  };
}

export default {
  id: 'troll-bowling',
  title: 'Troll Bowling',
  kind: 'survival',
  tagline: 'A fjord troll is bowling for a Christmas strike.',
  howTo: 'Watch the lit lanes, dodge the bowls and stay on the pier. Jump small snowballs or dive under high bounces.',
  environment: 'fjord-dock',
  timeLimitSec: 90,
  create,
} satisfies RoundDefinition;
