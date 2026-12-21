// Pluggable show formats. `points` is implemented; `elimination` can be added later by
// implementing participants()/knockedOut()/isOver() — the director never hard-codes scoring
// or who plays.
import type { PlayerId, RoundKind } from '../../../shared/protocol';
import type { RoundEntry } from './rounds';

export type Outcome = 'finished' | 'survived' | 'eliminated' | 'dnf' | 'team';

export interface PlayerResult {
  playerId: PlayerId;
  /** 1-based; ties share a place. */
  place: number;
  outcome: Outcome;
  /** Display detail, e.g. "0:42.3", "Survived", "12 pts". */
  detail: string;
  score?: number;
  teamId?: number;
}

export interface TeamResult {
  id: number;
  name: string;
  color: string;
  score: number;
  place: number;
  playerIds: PlayerId[];
}

export interface RoundResult {
  roundId: string;
  title: string;
  kind: RoundKind;
  index: number;
  total: number;
  isFinal: boolean;
  /** On timeout the last caught can win the crown even with runners still on course. */
  chaseWinnerId?: PlayerId;
  /** Sorted by place. Only participants. */
  placements: PlayerResult[];
  teams: TeamResult[];
}

export interface Standing {
  playerId: PlayerId;
  points: number;
  /** Points earned in the last round. */
  lastPoints: number;
  /** Rank before the last round (for ▲▼ arrows); 0 = none. */
  prevRank: number;
  rank: number;
  wins: number;
  crown: boolean;
  /** Knocked out of the show (elimination formats). */
  out: boolean;
}

export type StandingsTable = Map<PlayerId, Standing>;

export interface Award {
  points: number;
  note?: string;
}

export interface ShowFormat {
  readonly id: string;
  readonly name: string;
  /** Choose/arrange the rounds for this show from the discovered ones (already in show order). */
  planRounds(available: RoundEntry[]): RoundEntry[];
  /** Who plays round `index` (0-based); everyone else spectates. */
  participants(index: number, total: number, everyone: PlayerId[], standings: StandingsTable): PlayerId[];
  /** Points per player for a finished round. */
  award(result: RoundResult): Map<PlayerId, Award>;
  /** Who wears the crown after this round (null = unchanged). */
  crown(result: RoundResult): PlayerId | null;
  /** Elimination formats: players knocked out of the show after this round. */
  knockedOut?(result: RoundResult, standings: StandingsTable): PlayerId[];
  /** End the show early (e.g. one player left). */
  isOver?(index: number, total: number, standings: StandingsTable): boolean;
  /** Ranked standings (podium order). */
  rank(standings: StandingsTable): Standing[];
}

const PLACE_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
// User decision 2026-12-21: the final scores like every other round (no double points, no crown bonus).
export const FINAL_MULTIPLIER = 1;
export const FINAL_WIN_BONUS = 0;

function wonRound(result: RoundResult, r: PlayerResult) {
  return result.chaseWinnerId !== undefined ? result.chaseWinnerId === r.playerId : r.place === 1 && r.outcome !== 'dnf';
}

export const pointsFormat: ShowFormat = {
  id: 'points',
  name: 'Points',
  planRounds: (available) => available,
  participants: (_i, _t, everyone) => everyone,
  award(result) {
    const out = new Map<PlayerId, Award>();
    for (const r of result.placements) {
      let pts = r.outcome === 'dnf' ? 1 : (PLACE_POINTS[r.place - 1] ?? 1);
      let note: string | undefined;
      if (result.isFinal) {
        pts *= FINAL_MULTIPLIER;
        if (FINAL_WIN_BONUS > 0 && wonRound(result, r)) {
          pts += FINAL_WIN_BONUS;
          note = 'Crown bonus';
        }
      }
      out.set(r.playerId, { points: pts, note });
    }
    return out;
  },
  crown(result) {
    if (!result.isFinal) return null;
    const w = result.placements.find((r) => wonRound(result, r));
    return w?.playerId ?? null;
  },
  rank(standings) {
    return [...standings.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || Number(b.crown) - Number(a.crown));
  },
};

export function newStanding(playerId: PlayerId): Standing {
  return { playerId, points: 0, lastPoints: 0, prevRank: 0, rank: 0, wins: 0, crown: false, out: false };
}

/** Apply a round's awards to the standings and recompute ranks (ties share rank). */
export function applyAwards(format: ShowFormat, standings: StandingsTable, result: RoundResult): Map<PlayerId, Award> {
  const awards = format.award(result);
  for (const s of standings.values()) {
    s.prevRank = s.rank;
    s.lastPoints = 0;
  }
  for (const [id, a] of awards) {
    const s = standings.get(id);
    if (!s) continue;
    s.points += a.points;
    s.lastPoints = a.points;
  }
  for (const r of result.placements) if (wonRound(result, r)) {
    const s = standings.get(r.playerId);
    if (s) s.wins++;
  }
  const crown = format.crown(result);
  if (crown) for (const s of standings.values()) s.crown = s.playerId === crown;
  for (const id of format.knockedOut?.(result, standings) ?? []) {
    const s = standings.get(id);
    if (s) s.out = true;
  }
  rankStandings(format, standings);
  return awards;
}

export function rankStandings(format: ShowFormat, standings: StandingsTable) {
  const ranked = format.rank(standings);
  let rank = 0;
  let prevPts = NaN;
  ranked.forEach((s, i) => {
    if (s.points !== prevPts) rank = i + 1;
    prevPts = s.points;
    s.rank = rank;
  });
  return ranked;
}
