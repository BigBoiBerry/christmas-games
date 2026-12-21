import * as THREE from 'three';
import type { PlayerHandle, RoundContext, RoundDefinition, RoundInstance } from '../types';
import { FogSea } from './catch';
import {
  courseRail, flyover, PATH_WIDTH, pathPoint, pathYaw, RailMap, summitPath, SUMMIT_Y, TIER_COUNT, TIER_LENGTH,
  TIER_RISE, yawBetween,
} from './course';
import { addBackdrop, dressStations, dressTree } from './scenery';
import {
  CourseVisuals, decorateTree, loadProp, normalizeProp, ornamentFallback, starFallback, v,
} from './visuals';

const TIME_LIMIT = 140;
/** Camera scroll speed (m/s along the rail). Bots climb at ~5.7 m/s on average. */
const TUNE = new URLSearchParams(location.search); // TEMP tuning hooks
const tn = (k: string, d: number) => Number(TUNE.get(k) ?? d);
const scrollSpeed = (t: number) => Math.min(tn('cap', 5.0), tn('sp', 3.2) + t * tn('ramp', 0.02));
const STAR_CENTER = v(0, SUMMIT_Y + 1.52, 0);
const UP = v(0, 1, 0);
const TOUCH_REACH = 0.89;
const GRAB_REACH = 1.35;
const BRIDGE_PERIOD = 5.5;
const GUST_PERIOD = 6.5;
const WIND_ACCEL = 5.5;

type FloorStyle = 'branch' | 'ladder' | 'tinsel' | 'landing';
type Checkpoint = { at: THREE.Vector3; yaw: number; s: number };
type GustZone = {
  center: THREE.Vector3;
  baseY: number;
  phase: number;
  radius: number;
  active: boolean;
  flakes: { angle: number; radius: number; y: number; speed: number; size: number }[];
};

const _wind = new THREE.Vector3();
const _fm = new THREE.Matrix4();
const _fv = new THREE.Vector3();
const _fq = new THREE.Quaternion();
const _fs = new THREE.Vector3();
const _axisX = v(1, 0, 0);

function smooth01(t: number) {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

function gustTime(phase: number, time: number) {
  return ((time + phase) % GUST_PERIOD + GUST_PERIOD) % GUST_PERIOD;
}

async function create(ctx: RoundContext): Promise<RoundInstance> {
  const { art, physics, root, RAPIER: R } = ctx;
  const visuals = new CourseVisuals(ctx);
  const ornament = await loadProp(ctx, 'ornament', () => ornamentFallback(visuals));
  const star = await loadProp(ctx, 'star', () => starFallback(visuals));
  const moving: ((time: number, dt: number) => void)[] = [];
  const checkpoints: Checkpoint[] = [];
  const reached = new Map<PlayerHandle, Checkpoint>();
  const gustZones: GustZone[] = [];
  const bots: THREE.Vector3[] = [pathPoint(2.6, 0.13)];
  const summit = summitPath();
  // The rail ends on the last ornament island. Runners in the air over the star disc then all measure as "at the end",
  // instead of one wild jump dragging the catch line over everyone still on the ramp.
  const rail = courseRail(summit.slice(0, 2));
  const railMap = new RailMap(rail);
  const stations: { at: THREE.Vector3; yaw: number }[] = [];
  const railDistance = (at: THREE.Vector3) => railMap.project(at); // same as core: raw feet position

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
      visuals.rod(root, 'candy-stripe', foot, foot.clone().add(v(0, 2.55, 0)), 0.12);
      visuals.shape(root, 'bulb', 'glow-cold', foot.clone().add(v(0, 2.62, 0)), v(0.2, 0.24, 0.2));
    }
    checkpoints.push({ at, yaw, s: railDistance(at) });
    stations.push({ at, yaw });
  }

  /** A mid-tier save point on the fixed floor: two lantern posts and a glowing line across the path. */
  function waypoint(at: THREE.Vector3, toward: THREE.Vector3) {
    const delta = toward.clone().sub(at);
    const along = delta.normalize();
    const across = UP.clone().cross(along).normalize();
    const normal = along.clone().cross(across);
    const rotation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, normal, along));
    visuals.shape(root, 'box', 'glow-cold', at.clone().addScaledVector(normal, 0.02), v(PATH_WIDTH * 0.92, 0.03, 0.2), rotation);
    for (const side of [-1, 1]) {
      const foot = at.clone().addScaledVector(across, side * (PATH_WIDTH / 2 - 0.2));
      visuals.rod(root, 'candy-stripe', foot, foot.clone().add(v(0, 1.1, 0)), 0.07);
      visuals.shape(root, 'bulb', 'glow-cold', foot.clone().add(v(0, 1.18, 0)), v(0.15, 0.18, 0.15));
    }
    checkpoints.push({ at: at.clone().addScaledVector(normal, 0.02), yaw: yawBetween(at, toward), s: railDistance(at) });
  }

  function giftPad(at: THREE.Vector3, yaw: number) {
    const rotation = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const center = at.clone().add(v(0, -0.34, 0));
    visuals.shape(root, 'box', 'felt-red', center, v(2.14, 0.64, 1.9), rotation);
    visuals.shape(root, 'box', 'red-plastic', at.clone().add(v(0, -0.09, 0)), v(2.26, 0.20, 2.02), rotation);
    visuals.shape(root, 'box', 'glow-warm', at.clone(), v(0.28, 0.035, 2.03), rotation);
    visuals.shape(root, 'box', 'glow-warm', at.clone(), v(2.27, 0.035, 0.28), rotation);
    const pad = physics.addStatic(R.ColliderDesc.cuboid(1.13, 0.34, 1.01), { position: center, quaternion: rotation });
    // Decoration only. A launch pad would throw a runner up to the next turn of the tree, where core's nearest-point
    // progress on the spiral rail jumps a whole turn ahead.
    void pad;
  }

  function swing(
    at: THREE.Vector3, yaw: number, phase: number,
    opts?: { speed?: number; amplitude?: number; radius?: number; rope?: number },
  ) {
    const rope = opts?.rope ?? 3.0;
    const radius = opts?.radius ?? 1.05;
    const speed = opts?.speed ?? 1.77;
    const amplitude = opts?.amplitude ?? 0.85;
    const pivot = new THREE.Group();
    const mount = new THREE.Group();
    const baseRotation = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const arm = v(radius * 0.55, 0, 0).applyAxisAngle(UP, yaw);
    pivot.position.copy(at).add(arm).add(v(0, rope + 1.38, 0));
    pivot.quaternion.copy(baseRotation);
    const bob = normalizeProp(ornament.clone(true), radius * 2.1);
    bob.position.y = -rope;
    pivot.add(bob);
    root.add(pivot, mount);
    mount.position.copy(pivot.position);
    mount.quaternion.copy(baseRotation);
    const span = rope + 1.1;
    visuals.rod(mount, 'dark-wood', v(-span, 0, 0), v(0.28, 0, 0), 0.11);
    visuals.shape(mount, 'bulb', 'glow-warm', v(0, 0, 0), v(0.18, 0.18, 0.18));
    visuals.rod(pivot, 'gold', v(0, 0, 0), v(0, -rope + 0.8, 0), 0.047);
    const kinematic = physics.addKinematic(pivot, [R.ColliderDesc.ball(radius).setTranslation(0, -rope, 0)]);
    const tilt = new THREE.Quaternion();
    const axis = v(0, 0, 1);
    const lateral = v(1, 0, 0).applyQuaternion(baseRotation);
    const backward = v(0, 0, 1).applyQuaternion(baseRotation);
    moving.push((time) => {
      const angle = Math.sin(time * speed + phase) * amplitude;
      pivot.quaternion.copy(baseRotation).multiply(tilt.setFromAxisAngle(axis, angle));
    });
    physics.onPlayerContact(kinematic.body.collider(0), (player, normal) => {
      // In a chase a knock must cost time, not the round: shove back down the path more than sideways.
      const side = normal.dot(lateral) < 0 ? -1 : 1;
      const push = backward.clone().multiplyScalar(2.6).addScaledVector(lateral, side * 2.6).setY(2.2);
      physics.hit(player, push, 0.4);
      ctx.fx.shake(0.24, 0.3);
      ctx.audio.play('bonk', { volume: 0.75 });
    });
  }

  function drawbridge(near: THREE.Vector3, far: THREE.Vector3, phase: number) {
    const delta = far.clone().sub(near);
    const length = delta.length();
    const along = delta.clone().normalize();
    const across = UP.clone().cross(along).normalize();
    const normal = along.clone().cross(across);
    const rotation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, normal, along));
    const pivot = new THREE.Group();
    pivot.name = 'Gingerbread drawbridge';
    pivot.position.copy(near);
    pivot.quaternion.copy(rotation);
    root.add(pivot);
    const width = PATH_WIDTH;
    const depth = 0.34;
    const half = length / 2;
    visuals.shape(pivot, 'box', 'gingerbread', v(0, -depth / 2, half), v(width, depth, length));
    visuals.shape(pivot, 'box', 'icing', v(0, 0.018, half), v(width * 0.88, 0.07, length * 0.9));
    for (const side of [-1, 1]) {
      const x = side * (width / 2 - 0.12);
      visuals.shape(pivot, 'box', 'icing', v(x, 0.04, half), v(0.16, 0.09, length));
      visuals.rod(pivot, 'candy-stripe', v(x, 0.58, 0.12), v(x, 0.58, length - 0.12), 0.065);
      for (const z of [0.16, half, length - 0.16]) visuals.rod(pivot, 'gold', v(x, 0.02, z), v(x, 0.58, z), 0.05);
    }
    for (const z of [0.1, length - 0.1]) {
      for (const x of [-1.4, 0, 1.4]) visuals.shape(pivot, 'bulb', 'red-plastic', v(x, 0.1, z), v(0.17, 0.17, 0.17));
    }
    const collider = R.ColliderDesc.cuboid(width / 2, depth / 2, half).setTranslation(0, -depth / 2, half);
    physics.addKinematic(pivot, [collider]);
    const tilt = new THREE.Quaternion();
    let wasOpen = false;
    // The bridge never lifts while someone is on it: a raising deck would catapult a runner into the tree above.
    let hold = 0;
    const footprint = new THREE.Vector3();
    const occupied = () => ctx.players.some((p) => {
      if (p.status !== 'playing') return false;
      footprint.copy(p.position).sub(near);
      const h = footprint.dot(normal);
      return footprint.dot(along) > -0.9 && footprint.dot(along) < length + 0.9 && Math.abs(footprint.dot(across)) < width / 2 + 0.5 && h > -0.8 && h < 2.6;
    });
    moving.push((time, dt) => {
      let t = ((time + phase + hold) % BRIDGE_PERIOD + BRIDGE_PERIOD) % BRIDGE_PERIOD;
      if (t > 3.0 && t < 3.6 && started && occupied()) {
        hold -= dt;
        t -= dt;
      }
      let open: number;
      if (t < 3.6) open = 0;
      else if (t < 4.5) open = smooth01((t - 3.6) / 0.9);
      else if (t < 4.9) open = 1;
      else open = 1 - smooth01((t - 4.9) / 0.6);
      pivot.quaternion.copy(rotation).multiply(tilt.setFromAxisAngle(_axisX, -open * 1.28));
      const openNow = open > 0.5;
      if (openNow !== wasOpen) {
        wasOpen = openNow;
        const nearby = ctx.players.some((p) => p.status === 'playing' && p.position.distanceToSquared(near) < 14 * 14);
        if (nearby) ctx.audio.play('whoosh', { volume: 0.35, rate: 1.25 });
      }
    });
  }

  function march(at: THREE.Vector3, yaw: number, phase: number, guard: number) {
    const group = new THREE.Group();
    group.name = 'Toy-soldier parade float';
    const base = at.clone();
    group.position.copy(base);
    group.quaternion.setFromAxisAngle(UP, yaw + Math.PI); // faces the runners coming up behind it
    group.scale.set(0.6, 1, 1); // a slim float
    root.add(group);

    // Float deck with gold trim and four little wheels.
    visuals.shape(group, 'box', 'felt-red', v(0, 0.16, 0), v(1.9, 0.32, 1.35));
    visuals.shape(group, 'box', 'gold', v(0, 0.33, 0), v(1.94, 0.06, 1.39));
    const wheelRotation = new THREE.Quaternion().setFromAxisAngle(v(0, 0, 1), Math.PI / 2);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        visuals.shape(group, 'cylinder', 'dark-wood', v(sx * 0.62, 0.16, sz * 0.5), v(0.22, 0.16, 0.22), wheelRotation);
      }
    }
    // Toy soldier standing on the float, facing the front camera (-Z).
    for (const side of [-1, 1]) {
      visuals.shape(group, 'box', 'dark-wood', v(side * 0.16, 0.52, 0), v(0.22, 0.36, 0.26));
      visuals.shape(group, 'box', 'rubber', v(side * 0.16, 0.41, -0.05), v(0.24, 0.16, 0.36));
      visuals.shape(group, 'box', 'red-plastic', v(side * 0.43, 1.05, 0), v(0.16, 0.55, 0.22));
      visuals.shape(group, 'box', 'rubber', v(side * 0.12, 1.56, -0.205), v(0.07, 0.09, 0.05));
    }
    visuals.shape(group, 'box', 'red-plastic', v(0, 1.02, 0), v(0.68, 0.68, 0.44));
    visuals.shape(group, 'box', 'icing', v(0, 0.85, 0), v(0.70, 0.10, 0.46));
    visuals.shape(group, 'box', 'gold', v(0, 1.14, -0.225), v(0.09, 0.09, 0.03));
    visuals.shape(group, 'box', 'gold', v(0, 1.00, -0.225), v(0.09, 0.09, 0.03));
    visuals.shape(group, 'bulb', 'packed-snow', v(0, 1.55, 0), v(0.23, 0.23, 0.22));
    visuals.shape(group, 'box', 'rubber', v(0, 2.02, 0), v(0.44, 0.62, 0.42));
    visuals.shape(group, 'box', 'gold', v(0, 1.76, 0), v(0.46, 0.08, 0.44));
    visuals.shape(group, 'bulb', 'glow-warm', v(0, 2.38, 0), v(0.14, 0.18, 0.14));

    const deckDesc = R.ColliderDesc.cuboid(0.57, 0.16, 0.72).setTranslation(0, 0.16, 0);
    const bodyDesc = R.ColliderDesc.cuboid(0.26, 0.92, 0.34).setTranslation(0, 1.38, 0);
    const kinematic = physics.addKinematic(group, [deckDesc, bodyDesc]);
    const lateral = v(1, 0, 0).applyAxisAngle(UP, yaw);
    const backward = v(0, 0, 1).applyAxisAngle(UP, yaw);
    // The parade guards one lane and sways across it, so the other lane stays free: dodge it, or get swatted.
    const amp = 0.55;
    const speed = 1.65;
    moving.push((time) => {
      const slide = guard * 1.2 + Math.sin(time * speed + phase) * amp;
      group.position.copy(base).addScaledVector(lateral, slide);
    });
    // The parade just stands its ground: bumping it is a solid shove and a bonk, never a launch.
    const onContact = (player: PlayerHandle, normal: THREE.Vector3) => {
      if (normal.y > 0.55) return;
      ctx.fx.shake(0.08, 0.2);
      ctx.audio.play('bonk', { volume: 0.4 });
    };
    physics.onPlayerContact(kinematic.body.collider(0), onContact);
    physics.onPlayerContact(kinematic.body.collider(1), onContact);
  }

  function gust(at: THREE.Vector3, baseY: number, phase: number) {
    const zone: GustZone = { center: at.clone(), baseY, phase, radius: 5.2, active: false, flakes: [] };
    for (let i = 0; i < 32; i++) {
      zone.flakes.push({
        angle: ctx.rng() * Math.PI * 2,
        radius: 1.1 + ctx.rng() * 4.6,
        y: 0.3 + ctx.rng() * 4.4,
        speed: (0.75 + ctx.rng() * 0.9) * (ctx.rng() < 0.5 ? -1 : 1),
        size: 0.55 + ctx.rng() * 0.75,
      });
    }
    gustZones.push(zone);
  }

  const start = pathPoint(0, 0);
  const startYaw = pathYaw(0);
  deck(start, startYaw, 8.4, 7.4);
  markDirection(pathPoint(2.75, 0), pathYaw(2.75), 1.35);
  const padBase = start.clone().add(v(0, -2.3, 0));
  visuals.shape(root, 'cylinder', 'pine', padBase, v(4.5, 3.58, 4.5));
  visuals.shape(root, 'cylinder', 'gold', padBase.clone().add(v(0, 0.95, 0)), v(4.56, 0.16, 4.56));

  const bridgeTiers = new Set([4, 6, 8, 11, 14, 16]);
  const soldierTiers = new Set([5, 9, 12, 15]);
  const gustTiers = new Set([7, 10, 13]);
  const ladderTiers = new Set([2, 5, 8, 11, 14, 16]);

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

    const station = pathPoint(s + TIER_LENGTH, y + TIER_RISE);
    const ladder = ladderTiers.has(tier);

    if (bridgeTiers.has(tier)) {
      const near = point(11.75, 2.48);
      const far = point(14.85, 3.46);
      fixedFloor(firstFixed, near, PATH_WIDTH, ladder ? 'ladder' : 'branch', 0.2);
      drawbridge(near, far, ctx.rng() * BRIDGE_PERIOD);
      fixedFloor(far, station, PATH_WIDTH, 'landing', 0.2);
      bots.push(near, far, station);
    } else {
      const landing = [firstFixed, point(12.15, 2.66), point(14.05, 3.56), point(15.7, TIER_RISE)];
      for (let i = 1; i < landing.length; i++) {
        fixedFloor(landing[i - 1], landing[i], PATH_WIDTH, ladder ? 'ladder' : 'branch');
      }
      bots.push(landing[1], landing[2], station);
    }

    if (soldierTiers.has(tier) && !tn('nosold', 0)) march(point(13.0, 3.06), pathYaw(s + 13.0), ctx.rng() * Math.PI * 2, tier % 2 ? -1 : 1);
    if (gustTiers.has(tier) && !tn('nogust', 0)) gust(point(13.2, 3.1), y, ctx.rng() * GUST_PERIOD);
    if ((tier === 1 || tier === 4 || tier === 10) && !tn('nopad', 0)) giftPad(point(8.35, 1.21, -3.35), pathYaw(s + 8.35));
    if (tn('tierswing', 0) && tier === 3) swing(point(12.05, 2.6), pathYaw(s + 12.05), ctx.rng() * Math.PI);
    waypoint(firstFixed, bridgeTiers.has(tier) ? point(11.75, 2.48) : point(12.15, 2.66));
    checkpoint(station, pathYaw(s + TIER_LENGTH));
  }

  // Ornament gauntlet: launch ramp, a small island over a gap, then the star disc.
  const last = checkpoints[checkpoints.length - 1];
  const [p1, p2, rim] = summit;
  const summitS = railDistance(p1) - 1;
  fixedFloor(last.at, p1, 4.0, 'landing', 0.1);
  const yawP1 = yawBetween(p1, p2);
  deck(p1, yawP1, 3.4, 1.9);
  markDirection(p1.clone().add(v(0, 0.05, 0)), yawP1, 0.75);
  const yawP2 = yawBetween(p2, rim);
  deck(p2, yawP2, 2.9, 2.2);
  // The ornament islands save progress too, so a miss on the last jump costs a retry, not the round.
  checkpoints.push({ at: p1.clone(), yaw: yawP1, s: railDistance(p1) }, { at: p2.clone(), yaw: yawP2, s: railDistance(p2) });
  markDirection(p2.clone().add(v(0, 0.05, 0)), yawP2, 0.65);
  if (!tn('nosum', 0)) swing(p1, yawP1, 0.6, { speed: 1.9, amplitude: 0.68, radius: 0.95 });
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
  const sea = new FogSea(ctx, visuals);
  await Promise.all([dressTree(ctx), dressStations(ctx, stations, start, startYaw), addBackdrop(ctx, visuals)]);

  const flakeCount = gustZones.reduce((n, zone) => n + zone.flakes.length, 0);
  let windMesh: THREE.InstancedMesh | null = null;
  if (flakeCount > 0) {
    windMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.16, 0), visuals.material('snow'), flakeCount);
    windMesh.name = 'Swirling snow gusts';
    windMesh.frustumCulled = false;
    root.add(windMesh);
  }

  let started = false;
  let winner: PlayerHandle | undefined;
  let timeoutWin = false;
  let announced = false;
  let midAnnounced = false;
  let finalAnnounced = false;
  let visualTime = 0;
  let lastStep = -1;
  let liveStep = false;
  const center = new THREE.Vector3();
  const swallowed = new Set<PlayerHandle>();
  const warnedAt = new Map<PlayerHandle, number>();
  let rumbleAt = 0;
  // Everyone who reaches the star is recorded, so the others can still place. The first one takes the crown.
  function win(player: PlayerHandle, timedOut = false) {
    if (!liveStep || player.status !== 'playing') return;
    ctx.finish(player);
    if (winner) {
      art.effects.sparkle(ctx.scene, STAR_CENTER.clone());
      ctx.audio.play('jingle', { volume: 0.5 });
      return;
    }
    winner = player;
    timeoutWin = timedOut;
    ctx.audio.play('fanfare');
    ctx.fx.shake(0.42, 0.55);
    art.effects.confetti(ctx.scene, timedOut ? player.position.clone().add(v(0, 1.4, 0)) : STAR_CENTER.clone());
  }
  physics.addSensor(R.ColliderDesc.ball(TOUCH_REACH), STAR_CENTER, { onEnter: (p) => win(p) });

  /** The cloud's side of the round: swallow caught runners, warn the ones next in line, rumble. */
  function watchCatchLine(time: number) {
    const chase = ctx.chase;
    if (!chase) return;
    let nearest = Infinity;
    for (const p of ctx.players) {
      if (p.status === 'eliminated' && !swallowed.has(p)) {
        swallowed.add(p);
        sea.swallow(p);
        ctx.fx.shake(0.16, 0.3);
        ctx.fx.floatText(p, 'Swallowed!', '#bfe0ff');
      }
      if (p.status !== 'playing') continue;
      const gap = railMap.project(p.position) - chase.catchLine;
      nearest = Math.min(nearest, gap);
      if (gap < 2.2 && time - (warnedAt.get(p) ?? -9) > 3.2) {
        warnedAt.set(p, time);
        ctx.fx.floatText(p, 'RUN!', '#ff9a9a');
        ctx.fx.haptic(p, [40, 30, 40]);
      }
    }
    // A low rumble from the cloud, rising and quickening as someone is about to be caught.
    const danger = nearest < 4 ? 1 : 0;
    if (time >= rumbleAt && time > 3) {
      rumbleAt = time + (danger ? 0.7 : 2.4);
      ctx.fx.shake(danger ? 0.09 : 0.035, danger ? 0.6 : 1.1);
      ctx.audio.play('whoosh', { volume: danger ? 0.4 : 0.22, rate: 0.45 });
    }
  }

  return {
    camera: {
      mode: 'chase', rail, offset: v(tn('ox', 0), tn('oy', 8), tn('oz', 17)), fov: tn('fov', 42), lead: 4, minZoom: 0.7, maxZoom: 2.4,
      chase: {
        // The cloud eases off on the last stretch: the ornament islands need a few calm seconds to cross.
        speed: (t) => scrollSpeed(t) * THREE.MathUtils.lerp(1, 0.4, THREE.MathUtils.smoothstep(ctx.chase?.progress ?? 0, summitS - 16, summitS - 6)), graceSec: 5, catchDistance: tn('cd', 8), maxLead: tn('ml', 10) },
    },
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
      if (started) watchCatchLine(time);
      liveStep = started && time > lastStep;
      lastStep = time;
      if (!liveStep) return;
      // Resolve one fixed step before the host applies its generic race timeout.
      if (!winner && time + 1.5 * dt >= TIME_LIMIT) {
        let highest: PlayerHandle | undefined;
        for (const p of ctx.players) {
          if (p.status === 'playing' && (!highest || p.position.y > highest.position.y)) highest = p;
        }
        if (highest) win(highest, true);
        return;
      }
      for (const zone of gustZones) {
        const t = gustTime(zone.phase, time);
        const gusting = t >= 4.5 && t < 6.0;
        if (gusting && !zone.active) {
          const nearby = ctx.players.some((p) => p.status === 'playing' && p.position.distanceToSquared(zone.center) < 16 * 16);
          if (nearby) ctx.audio.play('whoosh', { volume: 0.42, rate: 0.8 });
        }
        zone.active = gusting;
        if (!gusting) continue;
        const ramp = Math.min(1, (t - 4.5) / 0.15, (6.0 - t) / 0.15);
        for (const p of ctx.players) {
          if (p.status !== 'playing') continue;
          if (p.position.y < zone.baseY + 1.1 || p.position.y > zone.baseY + 3.75) continue;
          const dx = p.position.x - zone.center.x;
          const dz = p.position.z - zone.center.z;
          if (dx * dx + dz * dz > zone.radius * zone.radius) continue;
          const r = Math.hypot(p.position.x, p.position.z) || 1;
          const amount = WIND_ACCEL * ramp * dt;
          _wind.set(p.position.x / r * amount, 0, p.position.z / r * amount);
          physics.hit(p, _wind);
        }
      }
      for (const p of ctx.players) {
        if (p.status !== 'playing') continue;
        const saved = reached.get(p);
        for (let i = 0; i < checkpoints.length; i++) {
          const cp = checkpoints[i];
          if (saved && cp.at.y <= saved.at.y) continue;
          if (!p.grounded || Math.abs(p.position.y - cp.at.y) >= 0.24 || p.position.distanceToSquared(cp.at) >= 2.5 ** 2) continue;
          reached.set(p, cp);
          p.setCheckpoint(cp.at.clone().add(v(0, 0.08, 0)), cp.yaw);
          ctx.audio.play('checkpoint', { volume: 0.42, rate: 0.92 + cp.at.y * 0.013 });
          ctx.fx.floatText(p, 'Checkpoint!', '#9af6ff');
          if (i === Math.floor(TIER_COUNT / 2) && !midAnnounced) {
            midAnnounced = true;
            ctx.fx.announce('Halfway up the tree!', 2.2);
          }
          if (i === checkpoints.length - 1 && !finalAnnounced) {
            finalAnnounced = true;
            ctx.fx.announce("Someone's near the star!", 2.4);
            ctx.audio.play('jingle', { volume: 0.55 });
          }
          break;
        }
        // Up on the ornament islands a miss goes straight back to the last island, before the fall can carry the
        // runner down to the ramp (behind the catch line). Only a real fall counts, so walking down the ramp is fine.
        const islandFall = saved && saved.s >= summitS && p.velocity.y < -3 && p.position.y < saved.at.y - 0.9
          && p.position.x * p.position.x + p.position.z * p.position.z < 100;
        if (saved && (p.position.y < saved.at.y - 2.45 || islandFall)) {
          // A checkpoint at or behind the catch line is no way back: the cloud has it.
          if (ctx.chase && saved.s < ctx.chase.catchLine + 2) {
            ctx.eliminate(p);
            continue;
          }
          const spot = saved.at.clone().add(v(0, 0.1, 0));
          const occupied = ctx.players.some((other) => other !== p && other.status === 'playing' && other.position.distanceToSquared(spot) < 0.65);
          if (occupied) spot.add(v(0.9, 0, 0.6).applyAxisAngle(UP, saved.yaw));
          p.teleport(spot, saved.yaw);
        }
        if (p.input.grab && center.copy(p.body.translation()).distanceToSquared(STAR_CENTER) <= GRAB_REACH ** 2) {
          win(p);
        }
      }
    },
    update(dt, time) {
      visualTime += dt;
      sea.update(dt, visualTime);
      topper.rotation.y = summitYaw + visualTime * 0.68;
      halo.scale.setScalar(1 + Math.sin(visualTime * 2.1) * 0.06);
      if (windMesh) {
        let index = 0;
        for (const zone of gustZones) {
          const t = gustTime(zone.phase, time);
          const telegraph = t >= 3.2 && t < 4.5;
          const gusting = t >= 4.5 && t < 6.0;
          const strength = gusting ? Math.min(1, (t - 4.5) / 0.15, (6.0 - t) / 0.15) : 0;
          const energy = 0.45 + (telegraph ? 0.9 : 0) + strength * 1.5;
          const boost = 0.55 + (telegraph ? 0.55 : 0) + strength * 0.8;
          for (const flake of zone.flakes) {
            const angle = flake.angle + time * flake.speed * energy;
            const radius = flake.radius * (1 + strength * 0.25);
            _fv.set(
              zone.center.x + Math.cos(angle) * radius,
              zone.baseY + 0.45 + flake.y + Math.sin(angle * 2 + time * 2) * 0.25,
              zone.center.z + Math.sin(angle) * radius,
            );
            _fq.setFromAxisAngle(UP, angle);
            const s = flake.size * boost;
            _fs.set(s, s * 0.75, s);
            _fm.compose(_fv, _fq, _fs);
            windMesh.setMatrixAt(index++, _fm);
          }
        }
        windMesh.instanceMatrix.needsUpdate = true;
      }
      if (winner && !announced) {
        announced = true;
        ctx.fx.announce(timeoutWin ? `${winner.profile.name} climbed highest!` : `${winner.profile.name} takes the star!`, 2.5);
      }
    },
    dispose() {
      sea.dispose();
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
  tagline: 'The cloud is rising. Climb the tree and take the star!',
  howTo: 'Run UP the branches. Stay ahead of the rising cloud, jump the gaps and touch or GRAB the star.',
  environment: 'starry-night',
  props: ['star', 'ornament', 'paper-star', 'flag-garland', 'nisse', 'julenek', 'stave-church'],
  timeLimitSec: TIME_LIMIT,
  create,
};

export default round;
