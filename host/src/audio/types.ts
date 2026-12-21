// Contract for sound effects and music. OWNER: architect (add-only changes allowed).

export type SfxName =
  | 'join' // player joined lobby
  | 'jump'
  | 'land'
  | 'dive'
  | 'bonk' // hit by obstacle / tumble
  | 'splash' // fell in water / off the map
  | 'whoosh' // swinging obstacle
  | 'crack' // ice cracking
  | 'pop' // pickup / present grabbed
  | 'checkpoint'
  | 'finish' // player crossed finish
  | 'eliminated'
  | 'countdown-tick'
  | 'countdown-go'
  | 'round-end'
  | 'fanfare' // podium / crown
  | 'jingle' // generic UI sting
  | 'ui-click'
  // --- Norwegian-theme round sounds (synthesized originals, see dev/synth-sfx.ts) ---
  | 'troll-grunt' // deep friendly troll grumble/roar (troll-bowling windup)
  | 'troll-throw' // heavy whoosh of the troll launching a giant snowball/cheese wheel
  | 'rolling-heavy' // big snowball/cheese wheel rolling over wooden planks (short loopable one-shot)
  | 'goat-bleat' // single straw-goat bleat
  | 'goat-bells' // herd of jingling goat bells (goat-stampede warning waves)
  | 'stampede' // rumble of hooves charging across snow
  | 'avalanche' // deep rumbling wall of snow bearing down (snowball-slope)
  | 'ice-creak' // lake ice groaning, about to give way (thin-ice)
  | 'splash-big'; // heavy splash falling into the fjord (troll-bowling knockback)

export type MusicTrack = 'lobby' | 'race' | 'survival' | 'team' | 'final' | 'results' | 'podium';

export interface AudioKit {
  /** Browsers need a user gesture before audio; core calls this on first click/key. */
  unlock(): Promise<void>;
  play(sfx: SfxName, opts?: { volume?: number; rate?: number }): void;
  /** Crossfades to the track; null = silence. */
  music(track: MusicTrack | null): void;
  setMasterVolume(v: number): void;
}
