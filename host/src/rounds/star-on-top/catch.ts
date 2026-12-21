import * as THREE from 'three';
import type { PlayerHandle, RoundContext } from '../types';
import { RAIL_LIFT, TIER_LENGTH, TIER_RISE } from './course';
import type { CourseVisuals } from './visuals';
import { v } from './visuals';

const SLOPE = TIER_RISE / TIER_LENGTH;
const SEA_RADIUS = 175;
const PUFFS = 150;
const GLITTER = 150;
const SWALLOWS = 12;
const SWALLOW_SECS = 1.5;

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

function cloudTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#8fb0dc';
  g.fillRect(0, 0, size, size);
  // Deterministic soft blobs, drawn with wrap-around so the texture tiles.
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 170; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 18 + rnd() * 70;
    const light = rnd() < 0.62;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        grad.addColorStop(0, light ? 'rgba(236,246,255,0.5)' : 'rgba(86,118,178,0.42)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(9, 9);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * The catch line, shown as a rising sea of cold cloud. Its surface is the plane at the height of the
 * floor under the live catch line: the path is a rising spiral, so every metre of path behind the
 * line is under the surface and every metre ahead is above it. Runners swallowed by the cloud
 * disappear into a puff.
 */
export class FogSea {
  private readonly group = new THREE.Group();
  private readonly surface: THREE.Mesh;
  private readonly puffs: THREE.InstancedMesh;
  private readonly glitter: THREE.InstancedMesh;
  private readonly swallows: THREE.InstancedMesh;
  private readonly texture = cloudTexture();
  private readonly seaMaterial: THREE.MeshBasicMaterial;
  private readonly puffData: { x: number; z: number; r: number; h: number; phase: number }[] = [];
  private readonly glitterData: { angle: number; radius: number; phase: number; speed: number; size: number }[] = [];
  private readonly swallowing: { at: THREE.Vector3; age: number; player: PlayerHandle }[] = [];
  private height = -2;
  private smoothed = false;
  /** Surface height, exposed so the round can keep scenery out of the cloud. */
  get y() {
    return this.height;
  }

  constructor(private readonly ctx: RoundContext, visuals: CourseVisuals) {
    this.group.name = 'Rising cloud sea (catch line)';
    ctx.root.add(this.group);
    this.seaMaterial = new THREE.MeshBasicMaterial({ map: this.texture, color: 0xffffff });
    this.surface = new THREE.Mesh(new THREE.CircleGeometry(SEA_RADIUS, 56), this.seaMaterial);
    this.surface.rotation.x = -Math.PI / 2;
    this.surface.frustumCulled = false;
    this.group.add(this.surface);

    // Billows: squashed snow spheres heaped on the surface, densest around the path.
    for (let i = 0; i < PUFFS; i++) {
      const near = i < PUFFS * 0.7;
      const radius = near ? 4 + ctx.rng() * 24 : 24 + ctx.rng() * 70;
      const angle = ctx.rng() * Math.PI * 2;
      const r = 1.7 + ctx.rng() * 2.2;
      this.puffData.push({ x: Math.cos(angle) * radius, z: -Math.sin(angle) * radius, r, h: 0.24 + ctx.rng() * 0.16, phase: ctx.rng() * 6.28 });
    }
    this.puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), visuals.material('snow'), PUFFS);
    this.puffs.frustumCulled = false;
    this.puffs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.puffs);

    // Glitter: ice crystals rising out of the cloud.
    for (let i = 0; i < GLITTER; i++) {
      this.glitterData.push({
        angle: ctx.rng() * Math.PI * 2,
        radius: 5 + Math.sqrt(ctx.rng()) * 26,
        phase: ctx.rng() * 6,
        speed: 0.5 + ctx.rng() * 0.9,
        size: 0.07 + ctx.rng() * 0.1,
      });
    }
    this.glitter = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), visuals.material('glow-cold'), GLITTER);
    this.glitter.frustumCulled = false;
    this.glitter.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.glitter);

    this.swallows = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), visuals.material('snow'), SWALLOWS);
    this.swallows.frustumCulled = false;
    this.swallows.count = 0;
    this.swallows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    ctx.root.add(this.swallows);
    this.place(0);
  }

  /** Floor height under the catch line; the path keeps climbing at the same slope before the start. */
  private target() {
    const chase = this.ctx.chase;
    if (!chase) return -2;
    const line = chase.catchLine;
    chase.railPoint(line, _p);
    return _p.y - RAIL_LIFT + Math.min(0, line) * SLOPE - 0.28;
  }

  /** Cloud height under a world point, for caught runners. */
  swallow(player: PlayerHandle) {
    if (this.swallowing.length >= SWALLOWS) return;
    this.swallowing.push({ at: player.position.clone().add(v(0, 0.55, 0)), age: 0, player });
    this.ctx.art.effects.puff(this.ctx.scene, player.position.clone().add(v(0, 0.4, 0)), { color: '#cfe4ff', size: 2.4 });
    this.ctx.art.effects.sparkle(this.ctx.scene, player.position.clone().add(v(0, 1.0, 0)));
  }

  private place(time: number) {
    for (let i = 0; i < PUFFS; i++) {
      const d = this.puffData[i];
      const bob = 1 + Math.sin(time * 0.8 + d.phase) * 0.07;
      _p.set(d.x, d.r * d.h * 0.45 + Math.sin(time * 0.6 + d.phase * 2) * 0.12, d.z);
      _q.setFromEuler(_e.set(0, d.phase, 0));
      _s.set(d.r * bob, d.r * d.h * bob, d.r * bob);
      this.puffs.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    this.puffs.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < GLITTER; i++) {
      const d = this.glitterData[i];
      const rise = ((time * d.speed + d.phase) % 5) / 5;
      const a = d.angle + time * 0.04 * (d.phase < 3 ? 1 : -1);
      // Twinkle: scale pulses, fading in at the surface and out at the top.
      const twinkle = Math.max(0, Math.sin(time * 5 * d.speed + d.phase * 9)) * Math.sin(rise * Math.PI);
      _p.set(Math.cos(a) * d.radius, 0.2 + rise * 5.5, -Math.sin(a) * d.radius);
      _q.setFromEuler(_e.set(time * d.speed, time * 0.7 + d.phase, 0));
      const s = d.size * (0.25 + twinkle * 1.6);
      _s.set(s, s * 1.5, s);
      this.glitter.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    this.glitter.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, time: number) {
    const goal = this.target();
    this.height = this.smoothed ? THREE.MathUtils.damp(this.height, goal, 8, dt) : goal;
    this.smoothed = true;
    this.group.position.y = this.height;
    this.texture.offset.set(time * 0.006, time * 0.004);
    this.place(time);
    // Swallow bubbles: a puff swells around the caught runner, then sinks with them.
    let live = 0;
    for (let i = this.swallowing.length - 1; i >= 0; i--) {
      const s = this.swallowing[i];
      s.age += dt;
      if (s.age > SWALLOW_SECS) this.swallowing.splice(i, 1);
    }
    for (const s of this.swallowing) {
      const t = s.age / SWALLOW_SECS;
      const grow = Math.min(1, s.age / 0.35);
      const shrink = t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1;
      const size = 1.45 * (1 - Math.pow(1 - grow, 3)) * shrink;
      _p.copy(s.at).add(v(0, -t * 1.4, 0));
      _q.setFromEuler(_e.set(0, t * 3, 0));
      _s.set(size, size * 0.9, size);
      this.swallows.setMatrixAt(live++, _m.compose(_p, _q, _s));
    }
    this.swallows.count = live;
    this.swallows.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.texture.dispose();
    this.seaMaterial.dispose();
  }
}
