import * as THREE from 'three';
import type { RoundContext, RoundDefinition, RoundInstance } from '../types';
import { addDock, camera, ENTRY_Z, EXIT_Z, spawnPoints, WATER_Y } from './arena';
import { addFjord, fjordProps } from './fjord';
import { modelKit } from './models';
import { makeBowlModels, poseBowl, warningGeometry } from './telegraph';
import { makeTroll } from './troll';
import { applyHits, BowlingWaves, FLIGHT, makeDodgeBots, WIND_UP, type Shot } from './waves';

interface Volley {
  shots: Shot[];
  release: THREE.Vector3;
}

async function create(ctx: RoundContext): Promise<RoundInstance> {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });
  const warningMaterial = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const warning = new THREE.Mesh(warningGeometry([]), warningMaterial);
  warning.visible = false;
  ctx.root.add(warning);
  const kit = modelKit();
  const models = makeBowlModels(kit, material);
  const troll = makeTroll(kit, material);
  const owned: { dispose(): void }[] = [material, warningMaterial];
  addDock(ctx, kit, material, owned);
  ctx.root.add(troll.root);
  const water = await addFjord(ctx, kit, material);
  owned.push(water);
  kit.dispose();
  const waves = new BowlingWaves();
  const visuals = new Map<Shot, { mesh: THREE.Mesh; volley: Volley }>();
  const grip = new THREE.Vector3();
  let volley: Volley | undefined;
  let started = false;

  return {
    camera,
    getSpawnPoints: spawnPoints,
    introFlyover: [
      new THREE.Vector3(13, 15, -25),
      new THREE.Vector3(8, 12.6, -20.5),
      new THREE.Vector3(0.63, 10.53, -15),
      camera.position!.clone(),
    ],
    killY: WATER_Y,
    botTarget: makeDodgeBots(ctx, waves),
    start() {
      started = true;
    },
    onPlayerOut(player) {
      ctx.art.effects.puff(ctx.scene, player.position.clone().setY(WATER_Y + 0.12), { color: '#c9efff', size: 1.15 });
      return 'eliminate';
    },
    fixedUpdate(dt, time) {
      if (!started) return;
      const shots = waves.advance(ctx, time);
      if (shots) {
        const release = new THREE.Vector3();
        troll.pose(time + WIND_UP, 1, 0, shots[0].lane);
        troll.grips(release);
        volley = { shots, release };
        warning.geometry.dispose();
        warning.geometry = warningGeometry(shots);
        warning.visible = true;
        ctx.audio.play('whoosh', { volume: 0.24, rate: 0.6 });
        for (const shot of shots) {
          const mesh = models[shot.kind].clone();
          mesh.visible = false;
          ctx.root.add(mesh);
          visuals.set(shot, { mesh, volley });
        }
      }
      for (const [shot, { mesh, volley: batch }] of visuals) {
        const z = ENTRY_Z + (time - shot.launch) * shot.speed;
        if (batch.shots[0] === shot) {
          const release = shot.launch - FLIGHT;
          if (time - dt < release && time >= release) {
            ctx.audio.play('whoosh', { volume: 0.66, rate: 0.83 });
          }
          if (time - dt < shot.launch && time >= shot.launch) {
            ctx.audio.play('land', { volume: 0.48, rate: shot.kind === 'cheese' ? 0.60 : 0.78 });
          }
        }
        if (z < ENTRY_Z) continue;
        if (z > EXIT_Z) {
          mesh.removeFromParent();
          visuals.delete(shot);
        } else {
          applyHits(ctx, shot, z);
        }
      }
    },
    update(_dt, time) {
      water.uniforms.clock.value = time;
      const lead = volley?.shots[0];
      const sinceRelease = lead ? time - (lead.launch - FLIGHT) : Infinity;
      const windUp = WIND_UP + sinceRelease;
      const raise = sinceRelease < 0
        ? THREE.MathUtils.smoothstep(windUp, 0, 0.88)
        : 1 - THREE.MathUtils.smoothstep(sinceRelease, 0, 0.30);
      const follow = sinceRelease >= 0 && sinceRelease < 0.62 ? Math.sin(sinceRelease / 0.62 * Math.PI) : 0;
      troll.pose(time, raise, follow, lead?.lane ?? 0);
      troll.grips(grip);

      warning.visible = !!lead && sinceRelease < FLIGHT + 0.14;
      if (warning.visible) {
        warningMaterial.opacity = (0.65 + 0.35 * Math.sin(windUp * 15) ** 2) *
          (1 - THREE.MathUtils.smoothstep(sinceRelease, FLIGHT, FLIGHT + 0.14));
      }
      for (const [shot, { mesh, volley: batch }] of visuals) {
        mesh.visible = time >= shot.launch - FLIGHT || batch.shots[0] === shot;
        if (!mesh.visible) continue;
        if (time < shot.launch - FLIGHT) {
          mesh.position.copy(grip);
          mesh.scale.setScalar(THREE.MathUtils.lerp(0.24, 1, raise));
        } else {
          mesh.scale.setScalar(1);
          poseBowl(mesh, shot, time, batch.release);
        }
      }
    },
    dispose() {
      for (const model of Object.values(models)) model.geometry.dispose();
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
  props: fjordProps,
  timeLimitSec: 90,
  create,
} satisfies RoundDefinition;
