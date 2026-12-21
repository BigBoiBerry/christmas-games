// Round discovery: every host/src/rounds/<id>/index.ts default-exports a RoundDefinition.
import type { RoundKind } from '../../../shared/protocol';
import type { RoundDefinition } from '../rounds/types';

const modules = import.meta.glob<{ default: RoundDefinition }>('../rounds/*/index.ts');

/** Show order from ARCHITECTURE.md. */
export const SHOW_SLOTS: { id: string; title: string; kind: RoundKind }[] = [
  { id: 'snowball-slope', title: 'Snowball Slope', kind: 'race' }, // avalanche chase
  { id: 'troll-bowling', title: 'Troll Bowling', kind: 'survival' },
  { id: 'thin-ice', title: 'Thin Ice', kind: 'survival' },
  { id: 'present-panic', title: 'Present Panic', kind: 'team' },
  { id: 'goat-stampede', title: 'Julebukk Stampede', kind: 'survival' },
  { id: 'lighthouse-skerries', title: 'Lighthouse Signal', kind: 'survival' }, // keeper's beam picks the safe skerry
  { id: 'blindleia', title: 'Blindleia', kind: 'final' }, // hidden-path crossing
  // star-on-top: removed from the show (2026-12-21); still playable via ?round=star-on-top
  // workshop-rush: retired from the show (2026-12-21); still playable via ?round=workshop-rush
];

export const SANDBOX_ID = 'sandbox';

export interface RoundEntry {
  id: string;
  /** True if this is the sandbox standing in for a missing round. */
  standIn: boolean;
  load(): Promise<RoundDefinition>;
}

const idFromPath = (p: string) => p.split('/').at(-2) ?? p;

export function discoveredRoundIds(): string[] {
  return Object.keys(modules).map(idFromPath);
}

export function hasRound(id: string) {
  return Object.keys(modules).some((k) => idFromPath(k) === id);
}

export async function loadRound(id: string): Promise<RoundDefinition> {
  const key = Object.keys(modules).find((k) => idFromPath(k) === id);
  if (!key) throw new Error(`Round "${id}" not found`);
  const mod = await modules[key]();
  return mod.default;
}

function standIn(slot: (typeof SHOW_SLOTS)[number]): RoundEntry {
  return {
    id: slot.id,
    standIn: true,
    async load() {
      const sb = await loadRound(SANDBOX_ID);
      return {
        ...sb,
        id: slot.id,
        title: `${slot.title}`,
        tagline: `${sb.tagline} (sandbox stand-in)`,
        kind: slot.kind,
      };
    },
  };
}

/**
 * The show plan. Real rounds in show order (missing ones skipped). If none of the show rounds
 * exist yet, the sandbox stands in for every slot so the full flow can be tested.
 * `custom` (from ?rounds=a,b) overrides the order.
 */
export function showPlan(custom?: string[] | null): RoundEntry[] {
  if (custom?.length) {
    return custom.filter(hasRound).map((id) => ({ id, standIn: false, load: () => loadRound(id) }));
  }
  const real = SHOW_SLOTS.filter((s) => hasRound(s.id));
  if (real.length) return real.map((s) => ({ id: s.id, standIn: false, load: () => loadRound(s.id) }));
  if (!hasRound(SANDBOX_ID)) return [];
  return SHOW_SLOTS.map(standIn);
}
