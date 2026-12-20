// TV captions use the same line banks as the soundboard. Statistics are show-wide,
// independent of points, and only include events while a round is live.
import { ANNOUNCER_ROUND_IDS, pickAward, pickLine, pickRoundIntro, type AnnouncerAwardId } from '../../../shared/content/announcer';
import type { RoundInfo } from '../../../shared/protocol';
import type { RoundRuntime } from '../engine/runtime';
import type { PlayerController } from '../player/controller';

export function introduction(info: RoundInfo) {
  const id = ANNOUNCER_ROUND_IDS.find(id => id === info.id);
  if (id) return pickRoundIntro(id);
  return info.kind === 'final' ? pickLine('final-round-hype') : pickLine('countdown');
}

export class Highlights {
  private totals = new Map<string, Record<AnnouncerAwardId, number>>();

  record(rt: RoundRuntime) {
    for (const p of rt.players) {
      const stats = this.totals.get(p.id) ?? { 'most-tumbles': 0, 'snow-angel': 0, 'team-player': 0, 'speed-demon': 0 };
      stats['most-tumbles'] += p.tumbles;
      stats['snow-angel'] += p.falls;
      if (rt.def.kind === 'team') stats['team-player'] += rt.scores.get(p.id) ?? 0;
      if (rt.def.kind === 'race') {
        const time = rt.times.get(p.id) ?? rt.elapsed;
        if (time > 0) stats['speed-demon'] = Math.max(stats['speed-demon'], p.progress / time);
      }
      this.totals.set(p.id, stats);
    }
  }

  captions(players: PlayerController[]) {
    const lines: string[] = [];
    for (const award of ['most-tumbles', 'speed-demon', 'snow-angel', 'team-player'] as const) {
      let best = 0;
      let winner: PlayerController | undefined;
      for (const p of players) {
        const score = this.totals.get(p.id)?.[award] ?? 0;
        if (score > best) {
          best = score;
          winner = p;
        }
      }
      if (winner) lines.push(pickAward(award, { name: winner.profile.name }));
    }
    return lines;
  }
}
