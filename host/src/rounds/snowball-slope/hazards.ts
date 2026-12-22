import type { PlayerHandle, RoundContext } from '../types';
import { at, cannons, finish, grade, half, type Put } from './mountain';
import { Vector3 } from 'three';

export function hazards(ctx: RoundContext, put: Put) {
  const immune = new Map<PlayerHandle, number>();
  let nextSound = 0;
  function hit(p: PlayerHandle, time: number, dx: number, dz: number) {
    if ((immune.get(p) ?? 0) > time || p.motor === 'tumbling' || p.motor === 'getting-up') return;
    // Eased after the Dec 22 playtest: longer immunity (was 2.1 s) and a shorter tumble (was 0.43 s).
    immune.set(p, time + 2.6);
    // Core plays the bonk and rumbles the phone on tumble.
    ctx.physics.hit(p, new Vector3(dx, 4.2, dz), 0.34);
    ctx.art.effects.puff(ctx.scene, p.position, { size: 1.4 });
  }
  const balls: { x: number; start: number; length: number; r: number; speed: number; offset: number }[] = [];
  for (let i = 0; i < 5; i++) {
    const r = [1.18, 0.72, 1.04, 1.32, 0.89][i];
    balls.push({ x: 2.5 * (i - 2), start: 9, length: 61, r, speed: 11 + ctx.rng() * 2, offset: [8, 39, 18, 50, 29][i] });
  }
  // Faster snowballs overtake runners from behind on the long straight.
  for (const x of [-4, 0, 4]) {
    balls.push({ x, start: 218, length: 60, r: 1.14, speed: 12, offset: 25 + x * 5 });
  }
  // The final wave alternates its openings. The same lanes stay open for a whole row.
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 5; i++) {
      if ([[1, 3], [0, 2], [2, 4]][row].includes(i)) continue;
      balls.push({ x: 2.5 * (i - 2), start: 358, length: finish - 362, r: i % 2 ? 1.03 : 1.22, speed: 10, offset: row * 13 });
    }
  }
  const hammers = Array.from({ length: 5 }, (_, i) => {
    const s = 84 + 13 * i;
    const side = i % 2 ? 1 : -1;
    put('rod', 'gold', side * 6.1, s, 0.6, 0.52, 1.2, 0.52);
    for (let j = 0; j <= 12; j++) {
      const a = (j - 6) * 0.145;
      put('box', 'frost', side * (6.1 - 6.8 * Math.cos(a)), s + 6.8 * Math.sin(a), 0.018, 0.14, 0.02, 0.64, '#ffab45', 0, -side * a);
    }
    return { s, side, phase: i * 1.6, freq: 1.4 + 0.08 * i }; // ~10% slower swings (was 1.55 + 0.09 i)
  });
  const guns = cannons.map((s, i) => {
    const side = i % 2 ? 1 : -1;
    const x = side * half;
    put('orb', 'red-plastic', x, s, 0.73, 0.82, 0.88, 0.88);
    put('rod', 'dark-wood', x - side * 0.68, s, 0.9, 0.52, 1.1, 0.52, '#ffffff', 0, 0, Math.PI / 2);
    put('rod', 'gold', x - side * 1.2, s, 0.9, 0.61, 0.27, 0.61, '#ffffff', 0, 0, Math.PI / 2);
    put('rod', 'rubber', x - side * 1.35, s, 0.9, 0.46, 0.06, 0.46, '#ffffff', 0, 0, Math.PI / 2);
    return { s, side, phase: i * 0.8 };
  });

  // Kinematic overlap tests avoid solid bodies trapping racers or sweeping across the track on reset.
  function run(time: number, draw: boolean) {
    // Keep the full course for the intro. During play, skip distant decorations
    // and collisions outside the entire visible stretch, including jump previews.
    const edge = time > 0 ? ctx.chase!.catchLine : 0;
    const near = time > 0 ? edge - 26 : -Infinity;
    const far = time > 0 ? edge + 66 : Infinity;
    for (const b of balls) {
      if (b.start + b.length < near || b.start > far) continue;
      const d = (time * b.speed + b.offset) % b.length;
      const s = b.start + d;
      const r = b.r * Math.min(1, d / 2, (b.length - d) / 2);
      if (draw) {
        // Telegraph a fresh wave for a second before it rolls out of the snow.
        if (b.length - d < b.speed) {
          for (let j = 0; j < 5; j++) {
            put('box', 'frost', b.x, b.start + j * 1.7, 0.04, 1.35, 0.03, 0.23, '#ff7639');
          }
        }
        if (r < 0.05) continue;
        const angle = -d / b.r;
        put('ball', 'snow', b.x, s, r, r, r, r, '#ffffff', angle);
        put('disc', 'frost', b.x, s, 0.035, r, r, 1, '#88afd1', -Math.PI / 2);
        for (let i = 0; i < 7; i++) {
          const a = angle + i * 2.4;
          const x = Math.sin(i * 4) * 0.66;
          const rr = r * Math.sqrt(1 - x * x);
          put('orb', 'frost', b.x + r * x, s - Math.sin(a) * rr, r + Math.cos(a) * rr, 0.16 * r, 0.16 * r, 0.16 * r, '#c9e4fa');
        }
        // Mark the lane ahead of each approaching ball.
        for (let j = 0; j < 5; j++) {
          const u = s + r + 1 + 2 * j;
          if (u > b.start + b.length) break;
          for (const side of [-1, 1]) {
            put('box', 'frost', b.x + side * 0.39, u, 0.04, 0.94, 0.03, 0.22, '#fa5061', 0, -side * 0.53);
          }
        }
      } else {
        for (const p of ctx.players) {
          const dz = p.position.z + s;
          if (p.status !== 'playing' || Math.abs(dz) > r + 0.35) continue;
          const dx = p.position.x - b.x;
          const h = p.position.y + p.position.z * grade;
          const dy = Math.max(h + 0.35 - r, r - h - (p.motor === 'diving' ? 0.35 : 1.05), 0);
          if (dx * dx + dz * dz + dy * dy < (r + 0.35) ** 2) hit(p, time, dx * 3, 3);
        }
      }
    }

    for (const m of hammers) {
      if (m.s < near || m.s > far) continue;
      const phase = time * m.freq + m.phase;
      const a = Math.sin(phase) * 0.9;
      const c = Math.cos(a), sn = Math.sin(a);
      const x = m.side * (6.1 - 6.8 * c);
      const s = m.s + 6.8 * sn;
      if (draw) {
        put('rod', 'candy-stripe', (x + m.side * 6.1) / 2, (s + m.s) / 2, 0.56, 0.14, 6.8, 0.14,
          '#ffffff', 0, -m.side * a, Math.PI / 2);
        for (let i = -2; i <= 2; i++) {
          put('rod', i % 2 ? 'icing' : 'red-plastic', x + m.side * sn * 0.42 * i, s + c * 0.42 * i, 0.73,
            0.7, 0.43, 0.7, '#ffffff', Math.PI / 2, 0, m.side * a);
        }
      } else {
        for (const p of ctx.players) {
          if (p.status !== 'playing' || Math.abs(p.position.z + m.s) > 7) continue;
          const along = (p.position.x - x) * m.side * sn + (-p.position.z - s) * c;
          const radial = (p.position.x - x) * m.side * c - (-p.position.z - s) * sn;
          const h = p.position.y + grade * p.position.z;
          const head = Math.abs(along) < 1.32 && Math.abs(radial) < 0.97 && h < 1.33;
          const handle = radial > 0 && radial < 6.8 && Math.abs(along) < 0.44 && h < 0.65;
          if (head || handle) hit(p, time, -m.side * 5, Math.cos(phase) > 0 ? -2 : 6);
          if (time > nextSound && Math.abs(a) < 0.08) {
            ctx.audio.play('whoosh', { volume: 0.55 });
            nextSound = time + 0.6;
          }
        }
      }
    }

    for (const gun of guns) {
      if (gun.s < near || gun.s > far) continue;
      const t = (time + gun.phase) % 3.2;
      const { s, side } = gun;
      if (t < 1.15) continue;
      if (draw) {
        put('orb', 'glow-warm', side * half, s, 1.7, 0.29, 0.29, 0.29);
        for (let j = 0; j < 9; j++) {
          put('box', 'frost', side * (5 - j), s, 0.03, 0.75, 0.03, 0.24, '#ff7639');
        }
      }
      if (t < 2.2) continue;
      const reach = Math.min(9, (t - 2.2) * 18);
      if (draw) {
        for (let i = 0; i < 18; i++) {
          const x = (i / 18 + t * 1.8) % 1;
          const r = 0.23 + 0.33 * x;
          put('orb', 'snow', side * (5.1 - x * reach), s + Math.sin(i * 7) * 0.48, 0.62 + 0.31 * Math.cos(i * 3), r, r, r);
        }
      } else {
        for (const p of ctx.players) {
          if (p.status !== 'playing' || Math.abs(p.position.z + s) > 8) continue;
          if (t < 2.24 && time > nextSound) {
            ctx.audio.play('whoosh', { volume: 0.7, rate: 0.75 });
            ctx.art.effects.puff(ctx.scene, at(side * 5, s, 0.9));
            nextSound = time + 0.6;
          }
          if (Math.abs(p.position.z + s) < 1 && p.position.x * side > 5.1 - reach && p.position.y + p.position.z * grade < 1.05) {
            hit(p, time, -side * 7, 3);
          }
        }
      }
    }
  }
  return { step: (time: number) => run(time, false), draw: (time: number) => run(time, true) };
}
