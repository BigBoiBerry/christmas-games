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
  | 'ui-click';

export type MusicTrack = 'lobby' | 'race' | 'survival' | 'team' | 'final' | 'results' | 'podium';

export interface AudioKit {
  /** Browsers need a user gesture before audio; core calls this on first click/key. */
  unlock(): Promise<void>;
  play(sfx: SfxName, opts?: { volume?: number; rate?: number }): void;
  /** Crossfades to the track; null = silence. */
  music(track: MusicTrack | null): void;
  setMasterVolume(v: number): void;
}
