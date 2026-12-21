// Results computation from what the round reported (finish order, eliminations, scores, teams)
// plus balanced team assignment.
import type { PlayerId, PlayerProfile } from '../../../shared/protocol';
import type { Team } from '../rounds/types';
import type { RoundRuntime } from '../engine/runtime';
import type { PlayerController } from '../player/controller';
import { shuffle, type Rng } from '../engine/rng';
import type { PlayerResult, RoundResult, StandingsTable, TeamResult } from './format';

export function fmtTime(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

export function finalWinner(rt: RoundRuntime) {
  if (rt.def.kind !== 'final') return undefined;
  return rt.finishOrder[0] ?? (rt.chase ? rt.elimOrder.at(-1) : undefined);
}

export function computeResults(rt: RoundRuntime, info: { index: number; total: number; isFinal: boolean }): RoundResult {
  const finishTimes = rt.times;
  const def = rt.def;
  const players = rt.players;
  const score = (p: PlayerController) => rt.scores.get(p.id) ?? 0;
  const placements: PlayerResult[] = [];
  const teams: TeamResult[] = [];

  if (def.kind === 'team' && rt.teams.length) {
    const sorted = [...rt.teams].sort((a, b) => b.score - a.score);
    let place = 0;
    let prev = NaN;
    sorted.forEach((t, i) => {
      if (t.score !== prev) place = i + 1;
      prev = t.score;
      teams.push({ id: t.id, name: t.name, color: t.color, score: t.score, place, playerIds: t.players.map((p) => p.id) });
    });
    for (const tr of teams) {
      const members = players.filter((p) => p.team?.id === tr.id).sort((a, b) => score(b) - score(a));
      for (const p of members) {
        placements.push({ playerId: p.id, place: tr.place, outcome: 'team', detail: `${tr.name} · ${tr.score}`, score: score(p), teamId: tr.id });
      }
    }
    // Players without a team (shouldn't happen) go last.
    for (const p of players) if (!p.team) placements.push({ playerId: p.id, place: teams.length + 1, outcome: 'dnf', detail: '—' });
  } else if (def.kind === 'survival') {
    const survivors = players.filter((p) => p.status === 'playing').sort((a, b) => score(b) - score(a));
    let place = 1;
    for (const p of survivors) placements.push({ playerId: p.id, place: 1, outcome: 'survived', detail: 'Survived!', score: score(p) });
    place = survivors.length + 1;
    const elim = [...rt.elimOrder].reverse();
    elim.forEach((p, i) => placements.push({ playerId: p.id, place: place + i, outcome: 'eliminated', detail: `Out at ${fmtTime(finishTimes.get(p.id) ?? 0)}` }));
    // Anyone else (left mid-round).
    for (const p of players) if (!placements.some((r) => r.playerId === p.id)) placements.push({ playerId: p.id, place: players.length, outcome: 'dnf', detail: '—' });
  } else if (rt.chase) {
    const runners = players.filter(p => p.status === 'playing').sort((a, b) => b.progress - a.progress);
    for (const p of [...rt.finishOrder, ...runners, ...rt.elimOrder.toReversed()]) {
      const time = fmtTime(finishTimes.get(p.id) ?? 0);
      const outcome = p.status === 'finished' ? 'finished' : p.status === 'eliminated' ? 'eliminated' : 'dnf';
      const detail = outcome === 'finished' ? time : outcome === 'eliminated' ? `Out at ${time}` : `${Math.floor(p.progress)} m`;
      placements.push({ playerId: p.id, place: placements.length + 1, outcome, detail, score: score(p) });
    }
  } else {
    // Race / final / generic: finishers in order, then by score, then by progress.
    rt.finishOrder.forEach((p, i) => placements.push({ playerId: p.id, place: i + 1, outcome: 'finished', detail: fmtTime(finishTimes.get(p.id) ?? 0), score: score(p) }));
    const rest = players
      .filter((p) => !rt.finishOrder.includes(p))
      .sort((a, b) => score(b) - score(a) || b.progress - a.progress);
    const anyScore = rest.some((p) => score(p) > 0);
    let place = rt.finishOrder.length;
    rest.forEach((p) => {
      place++;
      const eliminated = p.status === 'eliminated';
      placements.push({
        playerId: p.id,
        place,
        outcome: anyScore && !rt.finishOrder.length ? 'finished' : eliminated ? 'eliminated' : 'dnf',
        detail: anyScore ? `${score(p)} pts` : eliminated ? 'Out' : 'Did not finish',
        score: score(p),
      });
    });
  }
  placements.sort((a, b) => a.place - b.place);
  return { roundId: def.id, title: def.title, kind: def.kind, index: info.index, total: info.total, isFinal: info.isFinal, placements, teams,
    chaseWinnerId: rt.chase ? finalWinner(rt)?.id : undefined };
}

const TEAM_STYLES = [
  { name: 'Team Holly', color: '#e63946' },
  { name: 'Team Frost', color: '#3a86ff' },
  { name: 'Team Pine', color: '#2b9348' },
  { name: 'Team Gold', color: '#f4b400' },
];

/** Balanced teams: snake draft over current standings (ties shuffled). */
export function assignTeams(players: PlayerController[], count: number, standings: StandingsTable, rng: Rng): Team[] {
  const n = Math.max(2, Math.min(TEAM_STYLES.length, count, players.length || 2));
  const teams: Team[] = Array.from({ length: n }, (_, i) => ({ id: i, name: TEAM_STYLES[i].name, color: TEAM_STYLES[i].color, players: [], score: 0 }));
  const order = shuffle(rng, [...players]).sort((a, b) => (standings.get(b.id)?.points ?? 0) - (standings.get(a.id)?.points ?? 0));
  order.forEach((p, i) => {
    const round = Math.floor(i / n);
    const idx = round % 2 === 0 ? i % n : n - 1 - (i % n);
    teams[idx].players.push(p);
    p.team = teams[idx];
  });
  return teams;
}

export function profileOf(players: Iterable<PlayerController>, id: PlayerId): PlayerProfile | undefined {
  for (const p of players) if (p.id === id) return p.profile;
  return undefined;
}
