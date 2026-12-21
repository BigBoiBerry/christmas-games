// Test-bot brains for Lighthouse Signal: wander to a nearby rock between signals, react to the
// flag after a human-ish delay, sometimes chase the beam's fake-out or misread the flag and
// correct too late. Mistakes get likelier as the countdowns shrink, so bots drop out over time.
import * as THREE from 'three';
import type { PlayerHandle } from '../types';
import type { SignalSchedule } from './cycle';
import { dist, type SkerryDef } from './layout';

interface BotState {
  cycle: number;
  home: number;
  react: number;
  followsFake: boolean;
  mistake: number;
  fixAfter: number;
  angle: number;
  radius: number;
}

function hashId(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

export function makeBots(
  sched: SignalSchedule, rocks: SkerryDef[], tops: () => number[], now: () => number, rng: () => number,
  players: () => readonly PlayerHandle[],
) {
  const states = new Map<string, BotState>();
  const out = new THREE.Vector3();

  const standing = (i: number) => tops()[i] > 0.2;
  const rockUnder = (p: PlayerHandle) => {
    let best = -1;
    let bd = Infinity;
    rocks.forEach((r, i) => {
      const d = dist(p.position, r);
      if (d < r.r + 0.6 && d < bd) { bd = d; best = i; }
    });
    return best;
  };
  const nearestStanding = (p: PlayerHandle) => {
    let best = 0;
    let bd = Infinity;
    rocks.forEach((r, i) => {
      if (!standing(i)) return;
      const d = dist(p.position, r);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  };

  const point = (i: number, s: BotState) => {
    const r = rocks[i];
    const rad = s.radius * r.r;
    out.set(r.x + Math.cos(s.angle) * rad, tops()[i], r.z + Math.sin(s.angle) * rad);
    return out;
  };

  return (p: PlayerHandle): THREE.Vector3 | null => {
    const c = sched.cycle;
    const t = now();
    const skill = hashId(p.id as string); // 0 = sharp, 1 = dozy
    let s = states.get(p.id as string);
    if (!s) {
      s = { cycle: -1, home: -1, react: 0, followsFake: false, mistake: -1, fixAfter: 0, angle: 0, radius: 0.3 };
      states.set(p.id as string, s);
    }
    if (!c) return point(nearestStanding(p), s);

    if (s.cycle !== c.index) {
      // New cycle: choose where to loiter, how fast to react, and whether to blunder.
      s.cycle = c.index;
      const cur = rockUnder(p);
      const from = cur >= 0 ? cur : nearestStanding(p);
      // Leave a crowded rock (or the last safe one, which is never safe twice) for a quieter
      // neighbour; otherwise mostly stay put.
      const nb = sched.neighbours(from, c.up);
      const crowd = cur >= 0 ? players().filter((o) => o.status === 'playing' && dist(o.position, rocks[cur]) < rocks[cur].r).length : 0;
      const wantMove = cur === sched.prev?.safe ? 0.6 : crowd > 3 ? 0.5 : 0.15;
      s.home = nb.length && rng() < wantMove ? nb[Math.floor(rng() * nb.length)] : from;
      s.react = 0.3 + skill * 0.45 + rng() * 0.35;
      s.followsFake = rng() < 0.25 + skill * 0.3;
      const pMiss = Math.min(0.4, 0.04 + 0.035 * c.index + skill * 0.08);
      s.mistake = -1;
      if (rng() < pMiss) {
        const wrong = c.up.map((u, i) => (u ? i : -1)).filter((i) => i >= 0);
        s.mistake = wrong[Math.floor(rng() * wrong.length)] ?? -1;
      }
      s.fixAfter = 0.9 + rng() * 0.9;
      s.angle = rng() * Math.PI * 2;
      s.radius = 0.15 + rng() * 0.4;
    }

    if (c.safe < 0 || t < c.start) return point(standing(s.home) ? s.home : nearestStanding(p), s);

    if (t < c.settle) {
      // The beam is swinging: some bots chase it when it lingers (the fake-out).
      const b = sched.beam(t);
      if (s.followsFake && b && c.fake >= 0 && b.from === c.fake && b.to === c.fake) s.home = c.fake;
      return point(standing(s.home) ? s.home : nearestStanding(p), s);
    }
    const since = t - c.settle;
    if (since < s.react) return point(standing(s.home) ? s.home : nearestStanding(p), s);
    if (s.mistake >= 0 && s.mistake !== c.safe && since < s.react + s.fixAfter && standing(s.mistake)) return point(s.mistake, s);
    return point(c.safe, s);
  };
}
