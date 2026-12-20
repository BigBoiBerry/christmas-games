// URL parameters for tv.html. All optional:
//   ?round=<id>        jump straight into one round (sandbox is only reachable this way)
//   ?rounds=a,b,c      custom show order
//   ?bots=N            add N test bots (0..12)
//   ?offline=1         don't connect to the server: keyboard players + bots only
//   ?autostart=1       start the show automatically (and loop past the podium)
//   ?seed=N            seeded RNG for layouts/bots (default 1)
//   ?quality=low|medium|high
//   ?stats=1           FPS / draw-call overlay
//   ?shot=1            deterministic mode: no rAF loop, window.__game.advance(sec) drives time
//   ?fast=1            shorter show timings (testing)
//   ?kb=0              disable keyboard players
//   ?intro=1           with ?round=: play the intro card + flyover too
//   ?podium=1          debug: jump to the final podium with made-up standings
import type { Quality } from '../art/types';

export interface Params {
  round: string | null;
  rounds: string[] | null;
  bots: number;
  offline: boolean;
  autostart: boolean;
  seed: number;
  quality: Quality;
  stats: boolean;
  shot: boolean;
  fast: boolean;
  keyboard: boolean;
  /** With ?round=: still play the intro card + flyover. */
  intro: boolean;
  /** Debug: jump straight to the podium with made-up standings. */
  podium: boolean;
}

function flag(q: URLSearchParams, name: string): boolean {
  const v = q.get(name);
  return v !== null && v !== '0' && v !== 'false';
}

export function readParams(search: string = location.search): Params {
  const q = new URLSearchParams(search);
  const quality = q.get('quality');
  const rounds = q.get('rounds');
  return {
    round: q.get('round'),
    rounds: rounds ? rounds.split(',').map((s) => s.trim()).filter(Boolean) : null,
    bots: Math.max(0, Math.min(12, Number(q.get('bots') ?? 0) || 0)),
    offline: flag(q, 'offline'),
    autostart: flag(q, 'autostart'),
    seed: Number(q.get('seed') ?? 1) || 1,
    quality: quality === 'low' || quality === 'high' ? quality : 'medium',
    stats: flag(q, 'stats'),
    shot: flag(q, 'shot'),
    fast: flag(q, 'fast'),
    keyboard: q.get('kb') !== '0',
    intro: flag(q, 'intro'),
    podium: flag(q, 'podium'),
  };
}
