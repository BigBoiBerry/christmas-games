import * as THREE from 'three';
import type { PlayerHandle, RoundContext } from '../types';
import { Parts, V, halfPi, sides, brass, berry, cherry, cream, gold, ink, mint, present, spruce, type Factory } from './factory';

const clamp = THREE.MathUtils.clamp;
const phase = THREE.MathUtils.euclideanModulo;

export function machines(ctx: RoundContext, factory: Factory) {
  const { bay, mesh, lacquer } = factory;
  const R = ctx.RAPIER.ColliderDesc;
  const steps: ((time: number) => void)[] = [];
  const recovery = new Map<PlayerHandle, number>();
  const near = (z: number) => ctx.players.some(p => p.status === 'playing' && Math.abs(p.position.z - z) < 10);
  // Evaluate moving footprints directly. A solid closing press can trap a capsule
  // against the floor, and a train teleporting back to its depot must never sweep the track.
  function whack(p: PlayerHandle, impulse: THREE.Vector3, label: string) {
    if (p.status !== 'playing' || p.motor === 'tumbling' || (recovery.get(p) ?? 0) > ctx.elapsed) return;
    recovery.set(p, ctx.elapsed + 1.65);
    ctx.physics.hit(p, impulse, 0.65);
    ctx.fx.floatText(p, label, '#fff1ac');
    ctx.art.effects.puff(ctx.scene, p.position.clone(), { color: cream, size: 0.85 });
  }

  function belt(from: number, to: number, x: number, width: number, speed: number, switches = false, top = 0) {
    const z = -(from + to) / 2, length = to - from;
    const velocity = V(0, 0, speed);
    const col = ctx.physics.addStatic(R.cuboid(width / 2, 0.5, length / 2), { position: V(x, top - 0.5, z) });
    ctx.physics.setSurface(col, { type: 'conveyor', velocity });
    const p = bay(z);
    // Lifted slate-blue rubber: the real art kit's lighting made the old dark ink read as pure black.
    p.box(0x5f6d8c, x, top - 0.57, z, width, 1.1, length);
    for (const s of sides) {
      p.box(brass, x + s * (width / 2 - 0.075), top - 0.1, z, 0.15, 0.26, length);
      p.drum(gold, x, top - 0.17, z + s * (length / 2 - 0.2), 0.19, width - 0.04, 'x');
    }
    const arrows = new Parts();
    const rows = Math.floor(length / 2.45), stride = (length - 1.6) / rows;
    for (let j = 0; j < rows; j++) {
      const mid = (j - (rows - 1) / 2) * stride;
      for (let lane = -Math.floor(width / 8); lane <= Math.floor(width / 8); lane++) {
        for (const s of sides) arrows.box(0xffffff, lane * 3.3 + s * 0.51, 0, mid, 1.32, 0.028, 0.34, s * 0.54);
      }
    }
    for (const s of sides) {
      arrows.box(0xffffff, s * (width / 2 - 0.32), 0, 0, 0.1, 0.03, length - 2.5);
      if (switches) arrows.bead(0xffffff, s * (width / 2 - 0.34), 0.02, (length - 3) / 2, 0.17);
    }
    const mat = factory.paint.clone() as THREE.MeshStandardMaterial;
    const marks = mesh(arrows, x, top + 0.024, z, mat);
    const offset = ctx.rng() * 3;
    steps.push(t => {
      const cycle = (t + offset) % 6;
      const warn = switches && cycle % 3 > 2.17;
      velocity.z = switches && cycle >= 3 ? -speed : speed;
      const forward = velocity.z < 0;
      mat.color.setHex(warn ? gold : forward ? mint : 0xff615d);
      mat.emissive.copy(mat.color).multiplyScalar(warn ? 0.65 + 0.5 * Math.sin(t * 22) : 0.2);
      marks.rotation.y = forward ? Math.PI : 0;
      const travel = switches ? (3 - Math.abs(cycle - 3)) * speed : t * speed;
      marks.position.z = z + phase(travel, stride) - stride / 2;
    });
    disposables.push(mat);
  }

  function press(distance: number, index: number) {
    const z = -distance, p = bay(z);
    const period = 3.6 - index * 0.12;
    for (const side of sides) {
      const x = side * 3;
      p.box(ink, x, 0.012, z, 5.95, 0.02, 2.65);
      p.box(brass, x, 0.025, z, 5.7, 0.02, 2.22);
      p.box(spruce, side * 7.1, -0.3, z, 1.7, 7.6, 2.65);
      p.box(ink, side * 7.1, 3.09, z, 1.85, 0.52, 2.76);
      p.box(brass, side * 7.1, 0.62, z, 1.85, 0.31, 2.76);
      for (const dz of sides) {
        p.drum(brass, side * 6.55, 1.75, z + dz * 0.94, 0.18, 3.6);
        p.bead(gold, side * 6.55, 3.6, z + dz * 0.94, 0.23);
      }
      const shoe = new Parts();
      shoe.box(berry, 0, 0.12, 0, 5.94, 0.24, 1.83);
      shoe.box(cherry, side * 0.55, 0.32, 0, 6.8, 0.26, 1.62);
      shoe.box(gold, 0, 0.48, 0, 5.95, 0.09, 1.7);
      for (let i = -3; i <= 3; i++) shoe.box(ink, i * 0.78, 0.54, 0, 0.38, 0.045, 1.61, 0.31);
      const arm = mesh(shoe, x, 3.1, z);
      const light = new Parts();
      for (const s of sides) light.box(0xffffff, x, 0.047, z + s * 1.16, 5.84, 0.05, 0.22);
      light.bead(0xffffff, side * 6.91, 3.69, z, 0.38);
      const mat = factory.paint.clone() as THREE.MeshStandardMaterial;
      disposables.push(mat);
      mesh(light, 0, 0, 0, mat);
      let down = false;
      steps.push(t => {
        const u = (t + index * 0.71 + (side > 0 ? period / 2 : 0)) % period;
        const reach = clamp(Math.min(u / 0.65, (2.35 - u) / 0.45), 0, 1);
        const stroke = clamp(Math.min((u - 0.74) / 0.18, (1.94 - u) / 0.32), 0, 1);
        arm.position.x = x + side * (1 - reach) * 5.95;
        arm.position.y = 3.15 - stroke * stroke * 1.98;
        const unsafe = arm.position.y < 1.4;
        const warning = u < 0.92;
        mat.color.setHex(unsafe ? 0xff3933 : warning ? gold : mint);
        mat.emissive.copy(mat.color).multiplyScalar(warning ? 0.9 + 0.8 * Math.sin(t * 25) : 0.36);
        if (unsafe && !down && near(z)) {
          ctx.audio.play('crack', { volume: 0.42, rate: 0.68 });
          ctx.art.effects.puff(ctx.scene, V(x, 0.18, z), { color: gold, size: 1.1 });
        }
        down = unsafe;
        if (arm.position.y > 3 || !near(z)) return;
        for (const racer of ctx.players) {
          const pos = racer.position;
          if (Math.abs(pos.x - x) > 3.14 || Math.abs(pos.z - z) > 1.09 || pos.y < -0.4) continue;
          const height = racer.motor === 'diving' ? 0.7 : 1.4;
          if (pos.y + height > arm.position.y && pos.y < arm.position.y + 0.54) {
            whack(racer, V(-side * 3.1, 1.2, 3.6), 'STAMPED!');
          }
        }
      });
    }
  }

  function roller(distance: number, index: number) {
    const z = -distance, p = bay(z);
    const cylinder = new Parts();
    const length = index % 2 ? 8.25 : 11.6;
    const x = index === 1 ? -1.87 : index === 3 ? 1.87 : 0;
    const paper = index % 2 ? 0x10958c : cherry;
    cylinder.drum(paper, 0, 0, 0, 0.51, length, 'x');
    for (let i = -Math.floor(length / 2); i <= length / 2; i++) {
      cylinder.drum(cream, i, 0, 0, 0.52, 0.13, 'x');
      for (let j = 0; j < 4; j++) {
        const a = j * halfPi + i * 0.57;
        cylinder.bead(gold, i + 0.39, Math.sin(a) * 0.464, Math.cos(a) * 0.464, 0.105);
      }
    }
    for (const s of sides) {
      cylinder.drum(gold, s * (length / 2 - 0.07), 0, 0, 0.56, 0.19, 'x');
      cylinder.drum(ink, s * (length / 2 + 0.045), 0, 0, 0.22, 0.21, 'x');
      p.box(ink, x + s * (length / 2 - 0.1), 0.014, z, 0.33, 0.025, 6.6);
      for (let i = -3; i <= 3; i++) p.box(gold, x + s * (length / 2 - 0.1), 0.032, z + i, 0.29, 0.02, 0.35);
    }
    const roll = mesh(cylinder, x, 0.55, z);
    roll.castShadow = true;
    const jump = V(0, 0.74, z - 1);
    const offset = ctx.rng() * Math.PI * 2;
    steps.push(t => {
      const travel = 2.55 * Math.sin(offset + t * (1.04 + index * 0.11));
      roll.position.z = z + travel;
      roll.rotation.x = travel / 0.52;
      jump.z = roll.position.z - 0.9;
      if (!near(z)) return;
      for (const racer of ctx.players) {
        const pos = racer.position;
        if (Math.abs(pos.x - x) > length / 2 + 0.21 || pos.y < -0.4) continue;
        const dy = Math.max(0, pos.y + 0.35 - 0.55);
        if (dy * dy + (pos.z - roll.position.z) ** 2 < 0.83 ** 2) {
          whack(racer, V(pos.x > x ? -1 : 1, 4.4, 2.4), 'GIFT WRAPPED!');
        }
      }
    });
    return jump;
  }

  function train(distance: number, direction: number) {
    const p = bay(-distance), z = -distance;
    for (let j = -13; j <= 13; j++) p.box(0x804143, j, 0.012, z, 0.61, 0.024, 2.58);
    const signals = new Parts();
    for (const s of sides) {
      p.box(ink, 0, 0.05, z + s * 0.67, 28, 0.09, 0.18);
      p.box(gold, 0, 0.1, z + s * 0.67, 28, 0.03, 0.13);
      p.drum(ink, s * 6.4, 1.2, z + 1.7, 0.11, 2.8);
      for (const d of sides) p.box(cream, s * 6.4, 2.42, z + 1.7, 1.65, 0.25, 0.16, 0, d * 0.59);
      signals.bead(0xffffff, s * 6.4, 1.71, z + 1.66, 0.29);
      signals.box(0xffffff, 0, 0.027, z + s * 1.58, 12, 0.05, 0.15);
    }
    const mat = factory.paint.clone() as THREE.MeshStandardMaterial;
    disposables.push(mat);
    mesh(signals, 0, 0, 0, mat);
    const toy = new Parts();
    for (let i = 0; i < 3; i++) {
      const x = -i * 3.05;
      toy.box(cherry, x, 0.56, 0, 2.98, 0.33, 1.75);
      for (const s of sides) {
        toy.drum(ink, x + s * 0.82, 0.46, 0, 0.42, 1.86, 'z');
        toy.drum(gold, x + s * 0.82, 0.46, 0, 0.22, 1.93, 'z');
      }
      if (i) {
        toy.box(spruce, x, 0.86, 0, 2.67, 0.45, 1.7);
        for (const s of sides) present(toy, x + s * 0.59, 1.02, 0, 1.05, s > 0 ? berry : gold, cream);
      }
    }
    toy.drum(spruce, 0.51, 1.16, 0, 0.68, 1.92, 'x');
    toy.drum(gold, 1.47, 1.16, 0, 0.64, 0.16, 'x');
    toy.drum(ink, 0.91, 1.82, 0, 0.26, 0.75);
    toy.drum(cherry, 0.91, 2.21, 0, 0.37, 0.19);
    toy.box(cherry, -0.93, 1.53, 0, 1.04, 1.7, 1.48);
    toy.box(cream, -0.93, 1.77, 0, 0.65, 0.77, 1.54);
    toy.box(ink, -0.93, 2.41, 0, 1.46, 0.24, 1.89);
    const cars = mesh(toy, 0, 0, z);
    cars.rotation.y = direction < 0 ? Math.PI : 0;
    cars.castShadow = true;
    const offset = ctx.rng() * 4.4;
    let ringing = false;
    steps.push(t => {
      const u = (t + offset) % 4.4;
      const x = u * 11 - 18;
      cars.position.x = direction * x;
      cars.visible = x < 22;
      const warning = x < 13.8;
      mat.color.setHex(warning ? 0xff3a3a : mint);
      mat.emissive.copy(mat.color).multiplyScalar(warning ? 1.1 + Math.sin(u * 19) : 0.2);
      if (warning && !ringing && near(z)) ctx.audio.play('jingle', { volume: 0.45, rate: 1.3 });
      ringing = warning;
      if (!warning || !near(z)) return;
      for (const racer of ctx.players) {
        const pos = racer.position, along = pos.x * direction - x;
        if (Math.abs(pos.z - z) < 1.12 && along > -7.82 && along < 1.78 && pos.y < 2 && pos.y > -0.5) {
          whack(racer, V(direction * 6, 4.6, 4.2), 'ALL ABOARD!');
        }
      }
    });
  }

  function gear(distance: number, speed: number) {
    const cog = new Parts();
    cog.drum(brass, 0, -0.58, 0, 5.5, 1.1);
    cog.drum(gold, 0, -0.14, 0, 5.53, 0.26);
    cog.drum(spruce, 0, -0.07, 0, 4.85, 0.14);
    cog.drum(gold, 0, 0, 0, 1.29, 0.04);
    cog.drum(berry, 0, 0.02, 0, 0.97, 0.04);
    for (let j = 0; j < 20; j++) {
      const a = j * Math.PI / 10, x = Math.sin(a), z = Math.cos(a);
      cog.box(gold, x * 5.61, -0.39, z * 5.61, 0.87, 0.68, 0.62, a);
      cog.drum(ink, x * 5.17, 0, z * 5.17, 0.12, 0.025);
      if (j % 2 === 0) {
        cog.box(0x248482, x * 3, 0, z * 3, 0.65, 0.02, 3.46, a);
        cog.drum(cream, x * 4.3, 0.012, z * 4.3, 0.16, 0.018);
      }
    }
    const disk = mesh(cog, 0, 0, -distance, lacquer);
    ctx.physics.addKinematic(disk, [R.cylinder(0.55, 5.55).setTranslation(0, -0.55, 0)]);
    steps.push(t => { disk.rotation.y = speed * t; });
  }

  const disposables: THREE.Material[] = [];
  return {
    belt, press, roller, train, gear,
    update(time: number) { for (const step of steps) step(time); },
    dispose() { for (const m of disposables) m.dispose(); },
  };
}
