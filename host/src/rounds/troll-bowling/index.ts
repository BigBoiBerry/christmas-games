import * as THREE from 'three';
import type { PlayerHandle, RoundContext, RoundDefinition, RoundInstance } from '../types';
import { addDock, camera, ENTRY_Z, EXIT_Z, FAR_END, NEAR_END, spawnPoints, WATER_Y } from './arena';
import { addFjord, fjordProps } from './fjord';
import { modelKit } from './models';
import { makeBowlModels, poseBowl, warningGeometry } from './telegraph';
import { makeTroll } from './troll';
import { applyHits, BOWLS, BowlingWaves, FLIGHT, makeDodgeBots, WIND_UP, type Shot } from './waves';

interface Volley {
  shots: Shot[];
  release: THREE.Vector3;
}

const GHOST_OPACITY = 0.26; // how see-through a big bowl gets while it hides a player
const FADE_RATE = 9; // opacity units per second (in and out)
const bowlBounds = new THREE.Box3();
const sight = new THREE.Ray();
const aim = new THREE.Vector3();
const intersection = new THREE.Vector3();

/** True when the bowl sits between the camera and a player's head OR torso (with a small margin,
 *  so the fade starts just before the overlap and the name tag never gets swallowed). */
function coversPlayer(bowl: THREE.Mesh, shot: Shot, players: readonly PlayerHandle[]) {
  const { x, y, z } = bowl.position;
  const { halfWidth, radius } = BOWLS[shot.kind];
  const eye = camera.position!;
  const m = 0.3;
  bowlBounds.min.set(x - halfWidth - m, y - radius - m, z - radius - m);
  bowlBounds.max.set(x + halfWidth + m, y + radius + m, z + radius + m);
  sight.origin.copy(eye);
  return players.some((player) => {
    if (player.status !== 'playing') return false;
    const p = player.position;
    for (const height of [1.18, 0.55]) {
      aim.set(p.x, p.y + height, p.z);
      sight.direction.subVectors(aim, eye).normalize();
      if (sight.intersectBox(bowlBounds, intersection) !== null &&
        eye.distanceToSquared(intersection) < eye.distanceToSquared(aim)) return true;
    }
    return false;
  });
}

async function create(ctx: RoundContext): Promise<RoundInstance> {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });
  const foregroundMaterial = material.clone();
  foregroundMaterial.transparent = true;
  foregroundMaterial.opacity = GHOST_OPACITY;
  foregroundMaterial.depthWrite = false;
  const warningMaterial = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const warning = new THREE.Mesh(warningGeometry([]), warningMaterial);
  warning.visible = false;
  ctx.root.add(warning);
  const kit = modelKit();
  const models = makeBowlModels(kit, material);
  const troll = makeTroll(kit, material);
  const warmup = new THREE.Mesh(models.cheese.geometry, foregroundMaterial);
  warmup.visible = false;
  ctx.root.add(warmup);
  const owned: { dispose(): void }[] = [material, foregroundMaterial, warningMaterial];
  const pier = addDock(ctx, kit, material, owned);
  ctx.root.add(troll.root);
  const water = await addFjord(ctx, kit, material);
  owned.push(water);
  kit.dispose();
  const previousGround = ctx.scene.userData.artGroundY;
  const artGroundY = WATER_Y - 0.04;
  ctx.scene.userData.artGroundY = artGroundY;
  const waves = new BowlingWaves();
  const visuals = new Map<Shot, { mesh: THREE.Mesh; volley: Volley; ghost: THREE.MeshStandardMaterial | null; fade: number }>();
  const grip = new THREE.Vector3();
  let volley: Volley | undefined;
  let started = false;
  let nextRollSound = 0;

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
      ctx.audio.play('splash-big', { volume: 0.82 });
      ctx.art.effects.puff(ctx.scene, player.position.clone().setY(WATER_Y + 0.12), { color: '#c9efff', size: 1.15 });
      return 'eliminate';
    },
    fixedUpdate(dt, time) {
      if (!started) return;
      pier.fixed(time);
      waves.farEnd = pier.farEnd;
      const shots = waves.advance(ctx, time);
      if (shots) {
        const release = new THREE.Vector3();
        troll.pose(time + WIND_UP, 1, 0, shots[0].lane);
        troll.grips(release);
        volley = { shots, release };
        warning.geometry.dispose();
        warning.geometry = warningGeometry(shots);
        warning.visible = true;
        ctx.audio.play('troll-grunt', { volume: 0.63 });
        for (const shot of shots) {
          const mesh = models[shot.kind].clone();
          mesh.visible = false;
          ctx.root.add(mesh);
          const big = shot.kind === 'cheese' || shot.kind === 'snow';
          visuals.set(shot, { mesh, volley, ghost: big ? foregroundMaterial.clone() : null, fade: 1 });
        }
      }
      let rolling = false;
      for (const [shot, { mesh, volley: batch, ghost }] of visuals) {
        const z = ENTRY_Z + (time - shot.launch) * shot.speed;
        if (batch.shots[0] === shot) {
          const release = shot.launch - FLIGHT;
          if (time - dt < release && time >= release) {
            ctx.audio.play('troll-throw', { volume: 0.78 });
          }
          if (time - dt < shot.launch && time >= shot.launch) {
            ctx.audio.play('land', { volume: 0.48, rate: shot.kind === 'cheese' ? 0.60 : 0.78 });
          }
        }
        if (z < ENTRY_Z) continue;
        if (z > EXIT_Z) {
          mesh.removeFromParent();
          ghost?.dispose();
          visuals.delete(shot);
        } else {
          applyHits(ctx, shot, z);
          if (z >= NEAR_END && z <= FAR_END && (shot.kind === 'cheese' || shot.kind === 'snow')) {
            rolling = true;
          }
        }
      }
      if (rolling && time >= nextRollSound) {
        ctx.audio.play('rolling-heavy', { volume: 0.48 });
        nextRollSound = time + 1.6;
      }
    },
    update(dt, time) {
      water.uniforms.clock.value = time;
      pier.animate(dt, time);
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
      for (const [shot, entry] of visuals) {
        const { mesh, volley: batch, ghost } = entry;
        mesh.visible = time >= shot.launch - FLIGHT || batch.shots[0] === shot;
        if (!mesh.visible) continue;
        if (time < shot.launch - FLIGHT) {
          mesh.material = material;
          mesh.position.copy(grip);
          mesh.scale.setScalar(THREE.MathUtils.lerp(0.24, 1, raise));
        } else {
          mesh.scale.setScalar(1);
          poseBowl(mesh, shot, time, batch.release);
          if (ghost) {
            // Big bowls fade to a see-through ghost while they cover a player (seen from the TV camera).
            const target = coversPlayer(mesh, shot, ctx.players) ? GHOST_OPACITY : 1;
            entry.fade += Math.sign(target - entry.fade) * Math.min(Math.abs(target - entry.fade), FADE_RATE * dt);
            if (entry.fade > 0.995) mesh.material = material;
            else {
              ghost.opacity = entry.fade;
              mesh.material = ghost;
            }
          } else mesh.material = material;
        }
      }
    },
    dispose() {
      if (ctx.scene.userData.artGroundY === artGroundY) {
        if (previousGround === undefined) delete ctx.scene.userData.artGroundY;
        else ctx.scene.userData.artGroundY = previousGround;
      }
      for (const { ghost } of visuals.values()) ghost?.dispose();
      for (const model of Object.values(models)) model.geometry.dispose();
      for (const resource of owned) resource.dispose();
    },
  };
}

export default {
  id: 'troll-bowling',
  title: 'Troll Bowling',
  kind: 'survival',
  place: 'Grimstad harbour',
  tagline: 'A harbour troll is bowling for a Christmas strike in Grimstad.',
  howTo: 'Watch the lit lanes, dodge the bowls and stay on the pier. Jump small snowballs or dive under high bounces.',
  environment: 'fjord-dock',
  props: fjordProps,
  timeLimitSec: 90,
  create,
} satisfies RoundDefinition;
