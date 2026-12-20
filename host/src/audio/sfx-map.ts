// Sound-effect manifest: maps every SfxName to one or more audio files.
//
// Sources (see assets/LICENSES.md and assets/audio/licenses/):
//  - Kenney CC0 packs: Interface Sounds, Impact Sounds, Digital Audio, Music Jingles.
//    Files were copied 1:1 (no re-encoding; no ffmpeg available) and renamed for clarity.
//  - Synthesized originals (host/src/audio/dev/synth-sfx.ts): jump, dive, splash, whoosh,
//    crack, pop, countdown-tick, countdown-go.
//
// URLs use `new URL(..., import.meta.url)` with string literals so Vite fingerprints/copies
// the files in production builds AND Node/tsx can resolve them to disk for checks.
import type { SfxName } from './types';

export interface SfxDef {
  /** Human label for the dev soundboard. */
  label: string;
  /** One-line usage hint. */
  description: string;
  /** Audio files; one is picked at random per play. */
  variants: string[];
  /** Base trim multiplied with the per-call volume option. */
  volume: number;
  /** Random playback-rate variation: effective rate = (opts.rate ?? 1) * (1 ± rateJitter). */
  rateJitter: number;
  /** Maximum simultaneous voices for this sound; extra plays are dropped while full. */
  maxVoices: number;
  category: 'movement' | 'impact' | 'game' | 'ui' | 'stinger';
}

// Each URL is a static literal so Vite fingerprints/copies the file in production builds.
export const SFX_NAMES: readonly SfxName[] = [
  'join',
  'jump',
  'land',
  'dive',
  'bonk',
  'splash',
  'whoosh',
  'crack',
  'pop',
  'checkpoint',
  'finish',
  'eliminated',
  'countdown-tick',
  'countdown-go',
  'round-end',
  'fanfare',
  'jingle',
  'ui-click',
] as const;

export const SFX_MAP: Record<SfxName, SfxDef> = {
  join: {
    label: 'Player joined',
    description: 'Bright rising chime when someone joins the lobby.',
    variants: [new URL('../../../assets/audio/sfx/join.ogg', import.meta.url).href],
    volume: 0.85,
    rateJitter: 0.03,
    maxVoices: 3,
    category: 'stinger',
  },
  jump: {
    label: 'Jump',
    description: 'Short upward boing for a jump.',
    variants: [new URL('../../../assets/audio/sfx/jump.wav', import.meta.url).href],
    volume: 0.7,
    rateJitter: 0.08,
    maxVoices: 3,
    category: 'movement',
  },
  land: {
    label: 'Land',
    description: 'Soft snow thud on landing.',
    variants: [new URL('../../../assets/audio/sfx/land_1.ogg', import.meta.url).href, new URL('../../../assets/audio/sfx/land_2.ogg', import.meta.url).href, new URL('../../../assets/audio/sfx/land_3.ogg', import.meta.url).href],
    volume: 0.8,
    rateJitter: 0.1,
    maxVoices: 3,
    category: 'movement',
  },
  dive: {
    label: 'Dive',
    description: 'Downward belly-flop whoop.',
    variants: [new URL('../../../assets/audio/sfx/dive.wav', import.meta.url).href],
    volume: 0.72,
    rateJitter: 0.07,
    maxVoices: 2,
    category: 'movement',
  },
  bonk: {
    label: 'Bonk',
    description: 'Cartoony punch when hit by an obstacle or another player.',
    variants: [new URL('../../../assets/audio/sfx/bonk_1.ogg', import.meta.url).href, new URL('../../../assets/audio/sfx/bonk_2.ogg', import.meta.url).href, new URL('../../../assets/audio/sfx/bonk_3.ogg', import.meta.url).href],
    volume: 0.92,
    rateJitter: 0.1,
    maxVoices: 4,
    category: 'impact',
  },
  splash: {
    label: 'Splash',
    description: 'Water splash for falling off the map.',
    variants: [new URL('../../../assets/audio/sfx/splash.wav', import.meta.url).href],
    volume: 0.85,
    rateJitter: 0.07,
    maxVoices: 3,
    category: 'impact',
  },
  whoosh: {
    label: 'Whoosh',
    description: 'Air whoosh for swinging candy-cane hammers and fast passes.',
    variants: [new URL('../../../assets/audio/sfx/whoosh.wav', import.meta.url).href],
    volume: 0.6,
    rateJitter: 0.1,
    maxVoices: 3,
    category: 'impact',
  },
  crack: {
    label: 'Crack',
    description: 'Ice cracking underfoot on the frozen lake.',
    variants: [new URL('../../../assets/audio/sfx/crack.wav', import.meta.url).href],
    volume: 0.85,
    rateJitter: 0.09,
    maxVoices: 4,
    category: 'impact',
  },
  pop: {
    label: 'Pop',
    description: 'Bubbly pop for pickups, presents and grabs.',
    variants: [new URL('../../../assets/audio/sfx/pop.wav', import.meta.url).href],
    volume: 0.8,
    rateJitter: 0.08,
    maxVoices: 4,
    category: 'game',
  },
  checkpoint: {
    label: 'Checkpoint',
    description: 'Friendly two-note blip for reaching a checkpoint.',
    variants: [new URL('../../../assets/audio/sfx/checkpoint.ogg', import.meta.url).href],
    volume: 0.8,
    rateJitter: 0.02,
    maxVoices: 2,
    category: 'game',
  },
  finish: {
    label: 'Finish',
    description: 'Short plucked jingle when a player crosses the finish line.',
    variants: [new URL('../../../assets/audio/sfx/finish.ogg', import.meta.url).href],
    volume: 0.9,
    rateJitter: 0.02,
    maxVoices: 2,
    category: 'stinger',
  },
  eliminated: {
    label: 'Eliminated',
    description: 'Descending three-tone "aww" for elimination.',
    variants: [new URL('../../../assets/audio/sfx/eliminated.ogg', import.meta.url).href],
    volume: 0.85,
    rateJitter: 0.02,
    maxVoices: 2,
    category: 'stinger',
  },
  'countdown-tick': {
    label: 'Countdown tick',
    description: 'Crisp woodblock tick for 3-2-1.',
    variants: [new URL('../../../assets/audio/sfx/countdown-tick.wav', import.meta.url).href],
    volume: 0.8,
    rateJitter: 0.01,
    maxVoices: 2,
    category: 'game',
  },
  'countdown-go': {
    label: 'Countdown GO',
    description: 'Rising three-note GO chime.',
    variants: [new URL('../../../assets/audio/sfx/countdown-go.wav', import.meta.url).href],
    volume: 0.9,
    rateJitter: 0,
    maxVoices: 1,
    category: 'game',
  },
  'round-end': {
    label: 'Round end',
    description: 'Steel-drum jingle when a round ends.',
    variants: [new URL('../../../assets/audio/sfx/round-end.ogg', import.meta.url).href],
    volume: 0.9,
    rateJitter: 0,
    maxVoices: 1,
    category: 'stinger',
  },
  fanfare: {
    label: 'Fanfare',
    description: 'Triumphant fanfare for podium and crown moments.',
    variants: [new URL('../../../assets/audio/sfx/fanfare.ogg', import.meta.url).href],
    volume: 1.0,
    rateJitter: 0,
    maxVoices: 1,
    category: 'stinger',
  },
  jingle: {
    label: 'Jingle',
    description: 'Generic short UI sting.',
    variants: [new URL('../../../assets/audio/sfx/jingle.ogg', import.meta.url).href],
    volume: 0.78,
    rateJitter: 0.02,
    maxVoices: 2,
    category: 'ui',
  },
  'ui-click': {
    label: 'UI click',
    description: 'Menu / button click.',
    variants: [new URL('../../../assets/audio/sfx/ui-click_1.ogg', import.meta.url).href, new URL('../../../assets/audio/sfx/ui-click_2.ogg', import.meta.url).href, new URL('../../../assets/audio/sfx/ui-click_3.ogg', import.meta.url).href],
    volume: 0.7,
    rateJitter: 0.05,
    maxVoices: 3,
    category: 'ui',
  },
};

/** All distinct audio file URLs referenced by the manifest (for prefetch/verification). */
export function sfxFileUrls(): string[] {
  const seen = new Set<string>();
  for (const name of SFX_NAMES) {
    for (const url of SFX_MAP[name].variants) seen.add(url);
  }
  return [...seen];
}
