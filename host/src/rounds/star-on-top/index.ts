import * as THREE from 'three';
import type { PlayerHandle, RoundContext, RoundDefinition, RoundInstance } from '../types';
import {
  courseRail, flyover, PATH_WIDTH, pathPoint, pathYaw, summitPath, SUMMIT_Y, TIER_COUNT, TIER_LENGTH, TIER_RISE, yawBetween,
} from './course';
import {
  CourseVisuals, decorateTree, loadProp, normalizeProp, ornamentFallback, starFallback, v,
} from './visuals';

const TIME_LIMIT = 150;
const STAR_CENTER = v(0, SUMMIT_Y + 1.52, 0);
const UP = v(0, 1, 0);
const TOUCH_REACH = 0.89;
const GRAB_REACH = 1.35;

type FloorStyle = 'branch' | 'ladder' | 'tinsel' | 'landing';
type Checkpoint = { at: THREE.Vector3; yaw: number };

async function create(ctx: RoundContext): Promise<RoundInstance> {
  const { art, physics, root, RAPIER: R } = ctx;
  const visuals = new CourseVisuals(ctx);
  const ornament = await loadProp(ctx, 'ornament', () => ornamentFallback(visuals));
  const star = await loadProp(ctx, 'star', () => starFallback(visuals));
  const moving: ((time: number, dt: number) => void)[] = [];
  const checkpoints: Checkpoint[] = [];
  const reached = new Map<PlayerHandle, Checkpoint>();
  const bots: THREE.Vector3[] = [pathPoint(2.6, 0.13)];

  // Both the artwork and the primitive collision use the same tilted frame.
  function floor(
    from: THREE.Vector3, to: THREE.Vector3, width: number, style: FloorStyle,
    parent = root, extension = 0.26,
  ) {
    const delta = to.clone().sub(from);
    const length = delta.length() + extension * 2;
    const along = delta.normalize();
    const across = UP.clone().cross(along).normalize();
    const normal = along.clone().cross(across);
    const rotation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, normal, along));
    const center = from.clone().lerp(to, 0.5);
    const depth = style === 'tinsel' ? 0.26 : 0.52;
    const local = (x: number, y: number, z: number) => v(x, y, z).applyQuaternion(rotation).add(center);

    visuals.shape(parent, 'box', style === 'tinsel' ? 'dark-wood' : 'wood', local(0, -depth / 2, 0), v(width, depth, length), rotation);
    if (style === 'landing') {
      visuals.shape(parent, 'box', 'packed-snow', local(0, -0.03, 0), v(width * 0.99, 0.065, length * 0.99), rotation);
    }
    for (const side of [-1, 1]) {
      const rim = width / 2 - 0.13;
      visuals.shape(parent, 'box', style === 'tinsel' ? 'gold' : 'packed-snow', local(side * rim, 0.01, 0), v(0.19, 0.1, length), rotation);
      if (style === 'branch') {
        visuals.shape(parent, 'box', 'pine', local(side * width * 0.34, -0.54, 0), v(width * 0.31, 0.23, length * 0.97), rotation);
      }
    }

    if (style === 'ladder' || style === 'tinsel') {
      const n = Math.ceil(length / (style === 'tinsel' ? 0.38 : 0.47));
      for (let i = 0; i < n; i++) {
        const z = length * ((i + 0.5) / n - 0.5);
        if (style === 'tinsel') {
          visuals.shape(parent, 'box', 'wood', local(0, 0.028, z), v(width * 0.91, 0.06, 0.27), rotation);
        } else {
          visuals.rod(parent, i % 2 ? 'icing' : 'candy-stripe', local(-width * 0.43, 0.035, z), local(width * 0.43, 0.035, z), 0.072);
        }
      }
      for (const side of [-1, 1]) {
        const x = side * (width / 2 - 0.10);
        const y = style === 'ladder' ? 0.38 : 0.18;
        visuals.rod(parent, style === 'tinsel' ? 'gold' : 'candy-stripe', local(x, y, -length / 2), local(x, y, length / 2), 0.07);
        visuals.rod(parent, 'gold', local(x, 0, 0), local(x, y, 0), 0.055);
      }
    }
    if (style === 'branch' || style === 'tinsel') {
      const n = Math.ceil(length / 0.85);
      for (let i = 0; i < n; i++) {
        const x = width / 2 - 0.09;
        const z = length * ((i + 0.5) / n - 0.5);
        for (const side of [-1, 1]) {
          visuals.shape(parent, 'bulb', 'glow-warm', local(side * x, -0.035, z), v(0.10, 0.10, 0.10));
        }
      }
    }

    return R.ColliderDesc.cuboid(width / 2, depth / 2, length / 2)
      .setTranslation(...local(0, -depth / 2, 0).toArray()).setRotation(rotation);
  }

  function fixedFloor(from: THREE.Vector3, to: THREE.Vector3, width: number, style: FloorStyle, extension?: number) {
    return physics.addStatic(floor(from, to, width, style, root, extension));
  }

  function deck(at: THREE.Vector3, yaw: number, width: number, length: number) {
    const forward = v(0, 0, -1).applyAxisAngle(UP, yaw);
    fixedFloor(at.clone().addScaledVector(forward, -length / 2), at.clone().addScaledVector(forward, length / 2), width, 'landing', 0);
  }

  function markDirection(at: THREE.Vector3, yaw: number, scale: number, parent = root) {
    const local = (x: number, z: number) => v(x * scale, 0.04, z * scale).applyAxisAngle(UP, yaw).add(at);
    for (const z of [-0.55, 0.28]) {
      const tip = local(0, z - 0.38);
      visuals.rod(parent, 'glow-warm', local(-0.63, z + 0.14), tip, 0.064);
      visuals.rod(parent, 'glow-warm', local(0.63, z + 0.14), tip, 0.064);
    }
  }

  function checkpoint(at: THREE.Vector3, yaw: number) {
    deck(at, yaw, 5.8, 5.2);
    markDirection(at, yaw, 1.25);
    for (const side of [-1, 1]) {
      const foot = v(side * 2.54, 0, 0).applyAxisAngle(UP, yaw).add(at);
      visuals.rod(root, 'candy-stripe', foot, foot.clone().add(v(0, 1.25, 0)), 0.12);
      visuals.shape(root, 'bulb', 'glow-cold', foot.clone().add(v(0, 1.30, 0)), v(0.19, 0.22, 0.19));
    }
    checkpoints.push({ at, yaw });
  }

  function giftPad(at: THREE.Vector3, yaw: number) {
    const rotation = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const center = at.clone().add(v(0, -0.34, 0));
    visuals.shape(root, 'box', 'felt-red', center, v(2.14, 0.64, 1.9), rotation);
    visuals.shape(root, 'box', 'red-plastic', at.clone().add(v(0, -0.09, 0)), v(2.26, 0.20, 2.02), rotation);
    visuals.shape(root, 'box', 'glow-warm', at.clone(), v(0.28, 0.035, 2.03), rotation);
    visuals.shape(root, 'box', 'glow-warm', at.clone(), v(2.27, 0.035, 0.28), rotation);
    const pad = physics.addStatic(R.ColliderDesc.cuboid(1.13, 0.34, 1.01), { position: center, quaternion: rotation });
    physics.setSurface(pad, { type: 'bouncy', strength: 15 });
  }

  function swing(at: THREE.Vector3, yaw: number, phase: number) {
    const pivot = new THREE.Group();
    const mount = new THREE.Group();
    const rope = 3.0;
    const radius = 1.05;
    const baseRotation = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const arm = v(radius * 0.55, 0, 0).applyAxisAngle(UP, yaw);
    pivot.position.copy(at).add(arm).add(v(0, 4.38, 0));
    pivot.quaternion.copy(baseRotation);
    const bob = normalizeProp(ornament.clone(true), 2.2);
    bob.position.y = -rope;
    pivot.add(bob);
    root.add(pivot, mount);
    mount.position.copy(pivot.position);
    mount.quaternion.copy(baseRotation);
    visuals.rod(mount, 'dark-wood', v(-4.1, 0, 0), v(0.28, 0, 0), 0.11);
    visuals.shape(mount, 'bulb', 'glow-warm', v(0, 0, 0), v(0.18, 0.18, 0.18));
    visuals.rod(pivot, 'gold', v(0, 0, 0), v(0, -rope + 0.8, 0), 0.047);
    const kinematic = physics.addKinematic(pivot, [R.ColliderDesc.ball(radius).setTranslation(0, -rope, 0)]);
    const tilt = new THREE.Quaternion();
    const axis = v(0, 0, 1);
    const lateral = v(1, 0, 0).applyQuaternion(baseRotation);
    moving.push((time) => {
      const angle = Math.sin(time * 1.77 + phase) * 0.85;
      pivot.quaternion.copy(baseRotation).multiply(tilt.setFromAxisAngle(axis, angle));
    });
    physics.onPlayerContact(kinematic.body.collider(0), (player, normal) => {
      const side = normal.dot(lateral) < 0 ? -1 : 1;
      const push = lateral.clone().multiplyScalar(side * 5.8).setY(2.6);
      physics.hit(player, push, 0.48);
      ctx.fx.shake(0.24, 0.3);
      ctx.audio.play('bonk', { volume: 0.75 });
    });
  }

  const start = pathPoint(0, 0);
  const startYaw = pathYaw(0);
  deck(start, startYaw, 8.4, 7.4);
  markDirection(pathPoint(2.75, 0), pathYaw(2.75), 1.35);
  const padBase = start.clone().add(v(0, -2.3, 0));
  visuals.shape(root, 'cylinder', 'pine', padBase, v(4.5, 3.58, 4.5));
  visuals.shape(root, 'cylinder', 'gold', padBase.clone().add(v(0, 0.95, 0)), v(4.56, 0.16, 4.56));

  for (let tier = 0; tier < TIER_COUNT; tier++) {
    const s = tier * TIER_LENGTH;
    const y = tier * TIER_RISE;
    const point = (distance: number, height: number, offset = 0) => pathPoint(s + distance, y + height, offset);
    const group = new THREE.Group();
    group.name = `Rotating branches ${tier + 1}`;
    root.add(group);

    const branch = [point(1.15, 0), point(3.8, 0.19), point(6.08, 0.71), point(8.18, 1.26)];
    const movingFloor = branch.slice(1).map((to, i) => floor(branch[i], to, PATH_WIDTH, 'branch', group));
    physics.addKinematic(group, movingFloor);
    const direction = tier % 2 === 0 ? -1 : 1;
    const middle = point(5, 0);
    const amplitude = 0.68 / Math.hypot(middle.x, middle.z);
    moving.push((time) => {
      group.rotation.y = direction * amplitude * Math.sin(time * 0.78);
    });

    const tinsel = tier % 2 === 0 && tier !== 0;
    const firstFixed = tinsel ? point(11.6, 2.34) : point(9.72, 1.52);
    if (tinsel) {
      const bridge = new THREE.Group();
      bridge.name = 'Sagging tinsel bridge';
      root.add(bridge);
      const route = [point(7.68, 1.17), point(9.45, 1.34), firstFixed];
      const movingBridge = route.slice(1).map((to, i) => floor(route[i], to, PATH_WIDTH - 0.25, 'tinsel', bridge));
      physics.addKinematic(bridge, movingBridge);
      let sag = 0;
      const bridgeMiddle = route[1];
      moving.push((time, dt) => {
        const occupied = ctx.players.some((p) => p.status === 'playing' && Math.abs(p.position.y - bridgeMiddle.y) < 1.0 && p.position.distanceToSquared(bridgeMiddle) < 7);
        sag = THREE.MathUtils.damp(sag, occupied ? 0.20 : 0, 6, dt);
        bridge.position.y = -sag + 0.055 * Math.sin(time * 2.3);
      });
      bots.push(branch[1], branch[2], route[1]);
    } else {
      markDirection(branch[2].clone().add(v(0, 0.11, 0)), pathYaw(s + 6.08), 0.8, group);
      bots.push(branch[1], branch[2], point(10.5, 1.88));
    }

    const landing = [firstFixed, point(12.15, 2.66), point(14.05, 3.56), point(15.7, TIER_RISE)];
    for (let i = 1; i < landing.length; i++) {
      fixedFloor(landing[i - 1], landing[i], PATH_WIDTH, tier === 2 || tier === 5 ? 'ladder' : 'branch');
    }
    if (tier === 1 || tier === 4) giftPad(point(8.35, 1.21, -2.9), pathYaw(s + 8.35));
    if (tier === 1 || tier === 3 || tier === 6) swing(point(12.05, 2.6), pathYaw(s + 12.05), ctx.rng() * Math.PI);
    const station = pathPoint(s + TIER_LENGTH, y + TIER_RISE);
    checkpoint(station, pathYaw(s + TIER_LENGTH));
    bots.push(landing[1], landing[2], station);
  }

  const last = checkpoints[checkpoints.length - 1];
  const summit = summitPath();
  let previous = last.at;
  for (const point of summit) {
    fixedFloor(previous, point, 4.5, 'branch');
    previous = point;
  }
  const summitYaw = yawBetween(summit[summit.length - 2], summit[summit.length - 1]);
  physics.addStatic(R.ColliderDesc.cylinder(0.31, 2.55), { position: v(0, SUMMIT_Y - 0.31, 0) });
  visuals.shape(root, 'cylinder', 'dark-wood', v(0, SUMMIT_Y - 0.34, 0), v(2.65, 0.58, 2.65));
  visuals.shape(root, 'cylinder', 'gold', v(0, SUMMIT_Y - 0.16, 0), v(2.67, 0.22, 2.67));
  visuals.shape(root, 'cylinder', 'felt-red', v(0, SUMMIT_Y - 0.054, 0), v(2.61, 0.105, 2.61));
  bots.push(...summit);
  decorateTree(ctx, visuals, normalizeProp(ornament, 1.55));

  const topper = new THREE.Group();
  topper.name = 'Summit star';
  topper.position.copy(STAR_CENTER);
  const jewel = normalizeProp(star, 2.55);
  topper.add(jewel);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(1.54, 0.045, 6, 48), visuals.material('glow-warm'));
  topper.add(halo);
  root.add(topper);
  visuals.flush();

  let started = false;
  let winner: PlayerHandle | undefined;
  let timeoutWin = false;
  let announced = false;
  let visualTime = 0;
  let lastStep = -1;
  let liveStep = false;
  const center = new THREE.Vector3();
  function win(player: PlayerHandle, timedOut = false) {
    if (!liveStep || winner || player.status !== 'playing') return;
    winner = player;
    timeoutWin = timedOut;
    ctx.finish(player);
    ctx.audio.play('fanfare');
    ctx.fx.shake(0.42, 0.55);
    art.effects.confetti(ctx.scene, timedOut ? player.position.clone().add(v(0, 1.4, 0)) : STAR_CENTER.clone());
  }
  physics.addSensor(R.ColliderDesc.ball(TOUCH_REACH), STAR_CENTER, { onEnter: (p) => win(p) });

  return {
    camera: { mode: 'rail', rail: courseRail(summit), offset: v(3.5, 7.5, -20), fov: 52 },
    introFlyover: flyover(),
    botPath: bots,
    killY: -3.8,
    getSpawnPoints(count) {
      const radius = 2.76;
      return Array.from({ length: count }, (_, i) => {
        const a = i * Math.PI * 2 / count;
        return {
          position: start.clone().add(v(Math.sin(a) * radius, 0.06, Math.cos(a) * radius).applyAxisAngle(UP, startYaw)),
          yaw: startYaw,
        };
      });
    },
    start() {
      started = true;
    },
    fixedUpdate(dt, time) {
      for (const animate of moving) animate(time, dt);
      liveStep = started && !winner && time > lastStep;
      lastStep = time;
      if (!liveStep) return;
      // Resolve one fixed step before the host applies its generic race timeout.
      if (time + 1.5 * dt >= TIME_LIMIT) {
        let highest: PlayerHandle | undefined;
        for (const p of ctx.players) {
          if (p.status === 'playing' && (!highest || p.position.y > highest.position.y)) highest = p;
        }
        if (highest) win(highest, true);
        return;
      }
      for (const p of ctx.players) {
        if (p.status !== 'playing') continue;
        const saved = reached.get(p);
        for (const cp of checkpoints) {
          if (saved && cp.at.y <= saved.at.y) continue;
          if (!p.grounded || Math.abs(p.position.y - cp.at.y) >= 0.24 || p.position.distanceToSquared(cp.at) >= 2.5 ** 2) continue;
          reached.set(p, cp);
          p.setCheckpoint(cp.at.clone().add(v(0, 0.08, 0)), cp.yaw);
          ctx.audio.play('checkpoint', { volume: 0.42, rate: 0.92 + cp.at.y * 0.013 });
          ctx.fx.floatText(p, 'Checkpoint!', '#9af6ff');
          break;
        }
        if (saved && p.position.y < saved.at.y - 2.45) {
          const spot = saved.at.clone().add(v(0, 0.1, 0));
          const occupied = ctx.players.some((other) => other !== p && other.status === 'playing' && other.position.distanceToSquared(spot) < 0.65);
          if (occupied) spot.add(v(0.9, 0, 0.6).applyAxisAngle(UP, saved.yaw));
          p.teleport(spot, saved.yaw);
        }
        if (p.input.grab && center.copy(p.body.translation()).distanceToSquared(STAR_CENTER) <= GRAB_REACH ** 2) {
          win(p);
          return;
        }
      }
    },
    update(dt) {
      visualTime += dt;
      topper.rotation.y = summitYaw + visualTime * 0.68;
      halo.scale.setScalar(1 + Math.sin(visualTime * 2.1) * 0.06);
      if (winner && !announced) {
        announced = true;
        ctx.fx.announce(timeoutWin ? `${winner.profile.name} climbed highest!` : `${winner.profile.name} takes the star!`, 2.5);
      }
    },
    dispose() {
      root.traverse((object) => {
        if (object instanceof THREE.InstancedMesh) object.dispose();
      });
    },
  };
}

const round: RoundDefinition = {
  id: 'star-on-top',
  title: 'Star on Top',
  kind: 'final',
  tagline: 'The crown waits at the top of the tallest tree.',
  howTo: 'Race up the branches. Jump the gaps and touch or GRAB the star.',
  environment: 'starry-night',
  timeLimitSec: TIME_LIMIT,
  raceQualifyCount: () => 1,
  create,
};

export default round;
