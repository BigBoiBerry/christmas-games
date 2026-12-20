// Announcer lines. If the audio workstream adds shared/content/announcer.ts (or .json) exporting
// `announcer` (or a default export) shaped like Partial<Record<AnnouncerKey, string[]>>, those
// lines win; otherwise the built-ins below are used. `{name}` / `{round}` are substituted.
export type AnnouncerKey =
  | 'lobby-waiting'
  | 'show-start'
  | 'round-intro'
  | 'final-intro'
  | 'go'
  | 'first-finish'
  | 'time-up'
  | 'round-over'
  | 'results'
  | 'standings'
  | 'champion';

const BUILTIN: Record<AnnouncerKey, string[]> = {
  'lobby-waiting': ['Grab your phone and scan to join!', 'The sleigh leaves soon — scan the code!'],
  'show-start': ["Let the Christmas Games begin!", 'Places, everyone!'],
  'round-intro': ['Next up: {round}!', 'Get ready for {round}!'],
  'final-intro': ['The final round! Winner takes the crown!'],
  go: ['GO!'],
  'first-finish': ['{name} finishes first!', '{name} takes the lead!'],
  'time-up': ["TIME'S UP!"],
  'round-over': ['FINISH!', 'ROUND OVER!'],
  results: ['Round results'],
  standings: ['Standings'],
  champion: ['{name} is the champion!'],
};

type Lines = Partial<Record<AnnouncerKey, string[]>>;
let external: Lines = {};
const mods = import.meta.glob<Record<string, unknown>>('../../../shared/content/announcer.{ts,json}', { eager: true });
for (const m of Object.values(mods)) {
  const lines = (m.announcer ?? m.default) as Lines | undefined;
  if (lines && typeof lines === 'object') external = { ...external, ...lines };
}

let counter = 0;
export function line(key: AnnouncerKey, vars: Record<string, string> = {}): string {
  const pool = external[key]?.length ? external[key]! : BUILTIN[key];
  const s = pool[counter++ % pool.length];
  return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}
