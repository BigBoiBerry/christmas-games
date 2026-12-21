import { MathUtils, Vector3 } from 'three';
import type { PlayerHandle, RoundContext } from '../types';
import { at, grade, stretch, type Put } from './mountain';

export function avalanche(ctx: RoundContext, put: Put) {
  const point = new Vector3();
  const swallowed = new Set<PlayerHandle>();
  let warnAt = 0;
  let rumbleAt = 0;
  let shakeAt = 0;
  const spray = Array.from({ length: 85 }, () => ({
    x: (ctx.rng() - 0.5) * 17, phase: ctx.rng(), rate: 0.65 + ctx.rng() * 0.85,
    height: 0.5 + ctx.rng() * 1.15, radius: 0.045 + ctx.rng() * 0.085,
  }));

  return function draw(time: number) {
    const chase = ctx.chase!;
    chase.railPoint(chase.catchLine, point);
    // The rail runs 0.9 m above the snow along the piste normal.
    const front = -point.z + 0.9 * grade / stretch;
    let nearest = Infinity;
    let last: PlayerHandle | undefined;
    for (const p of ctx.players) {
      const gap = -p.position.z - front;
      if (p.status === 'playing' && gap < nearest) {
        nearest = gap;
        last = p;
      }
      if (p.status !== 'eliminated' || swallowed.has(p)) continue;
      swallowed.add(p);
      ctx.art.effects.puff(ctx.scene, at(p.position.x, front, 0.7), { size: 2.3 });
      ctx.art.effects.puff(ctx.scene, at(p.position.x, front, 1.5), { size: 1.5, color: '#c3eaff' });
      ctx.fx.floatText(p, 'Caught!', '#ffcc50');
      ctx.fx.shake(0.27, 0.25);
      ctx.audio.play('crack', { volume: 0.52, rate: 0.45 });
    }
    // Warn the runner at risk without covering the rest of the pack.
    const danger = chase.catchLine < 0 ? 0 : 1 - MathUtils.smoothstep(nearest, 0, 9);
    if (last && danger > 0.1 && time >= warnAt) {
      warnAt = time + 2.6;
      ctx.fx.floatText(last, 'Avalanche!', '#ff9a9a');
      ctx.fx.haptic(last, [60, 40, 60]);
    }
    // The avalanche sample lasts three seconds and allows one voice.
    if (time > rumbleAt && Number.isFinite(nearest)) {
      rumbleAt = time + 3.15;
      ctx.audio.play('avalanche', { volume: 0.22 + danger * 0.72 });
    }
    if (danger > 0.1 && time > shakeAt) {
      shakeAt = time + 0.75 - 0.26 * danger;
      ctx.fx.shake(0.15 * danger, 0.38);
    }

    // Ground stripe ends exactly at the live line. Keep the lip low so that
    // feet stay visible from behind until the instant the runner is caught.
    put('box', 'frost', 0, front - 0.2, 0.055, 14, 0.09, 0.4, '#e91c40');
    for (let i = -8; i <= 8; i++) {
      put('box', 'frost', i * 0.81, front - 0.2, 0.11, 0.27, 0.03, 0.39, '#fff4bf', 0, -0.48);
    }
    // Low blue curling lip, then two rows of larger breaking snow clouds.
    for (let row = 0; row < 3; row++) {
      for (let i = -11; i <= 11; i++) {
        const phase = time * (2.8 + row * 0.6) + i * 1.3 + row * 4;
        const r = 0.55 + row * 0.49 + 0.12 * Math.sin(phase);
        const x = i * 0.86 + 0.26 * Math.cos(phase * 0.7);
        const s = front - r - 1.29 - row * 1.18 + 0.12 * Math.cos(phase);
        const h = 0.09 + row * 0.23 + 0.12 * Math.cos(phase);
        put('orb', 'snow', x, s, h, r * 1.35, r * 0.85, r, row === 0 ? '#5aa9ef' : '#8fc6fb', -phase);
        put('orb', 'snow', x, s - 0.13, h + 0.14 * r, r * 1.10, r * 0.64, r * 0.98, '#ffffff', -phase);
      }
    }
    for (const flake of spray) {
      const u = (time * flake.rate + flake.phase) % 1;
      const arc = 4 * u * (1 - u);
      const r = flake.radius * arc;
      put('orb', 'frost', flake.x + 0.33 * Math.sin(6 * u + flake.x), front - 1.7 + 1.95 * u,
        0.35 + arc * flake.height, r, r, r, flake.phase < 0.35 ? '#98d8ff' : '#ffffff');
    }
  };
}
