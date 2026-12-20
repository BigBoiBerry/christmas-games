// Original Web Audio arrangements of PUBLIC-DOMAIN Christmas carol melodies.
//
// Carols (all traditional / public domain, see assets/LICENSES.md):
//  - "O Tannenbaum" (traditional German, 19th century)      -> lobby (cosy waltz), final (grand finale)
//  - "Jingle Bells" (James Lord Pierpont, 1857)             -> race (upbeat)
//  - "God Rest Ye Merry Gentlemen" (traditional English, c. 1650) -> survival (tense)
//  - "Deck the Halls" / "Nos Galan" (traditional Welsh, 16th c.) -> team (bouncy), results (music box)
//  - "We Wish You a Merry Christmas" (traditional English, 16th c.) -> podium (triumphant fanfare)
//
// No recordings are used: every sound is synthesized here with oscillators, noise and filters.
// Tracks loop at exact bar boundaries (bar-level lookahead scheduling) so loops are seamless.
import type { MusicTrack } from './types';

// ============================================================ note / chord helpers

export interface MelodyEvent {
  beat: number;
  dur: number;
  midi: number;
  vel?: number;
}

const NOTE_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "C4" -> 60, "F#5" -> 78, "Bb3" -> 58. */
export function noteToMidi(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`Invalid note name: ${name}`);
  const pc = NOTE_PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return 12 * (Number(m[3]) + 1) + pc;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Parse a compact melody string starting at `startBeat`: "E4:1 E4:1 r:0.5 F#4:1.5". */
function seq(startBeat: number, str: string): MelodyEvent[] {
  const out: MelodyEvent[] = [];
  let beat = startBeat;
  for (const tok of str.trim().split(/\s+/)) {
    if (!tok || tok === '|') continue;
    const [name, durStr] = tok.split(':');
    const dur = Number(durStr);
    if (!name || !Number.isFinite(dur) || dur <= 0) throw new Error(`Invalid melody token: ${tok}`);
    if (name !== 'r') out.push({ beat, dur, midi: noteToMidi(name) });
    beat += dur;
  }
  return out;
}

interface ChordDef {
  rootPc: number;
  intervals: number[];
}

const PC: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

const QUALITIES: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '7': [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
  dim: [0, 3, 6],
  sus4: [0, 5, 7],
};

function parseChord(name: string): ChordDef {
  const m = /^([A-G][#b]?)(maj7|m7|m|7|dim|sus4)?$/.exec(name);
  if (!m || PC[m[1]] == null) throw new Error(`Unknown chord: ${name}`);
  return { rootPc: PC[m[1]], intervals: QUALITIES[m[2] ?? ''] };
}

/** Chord tones in octave 3-4 (root MIDI 48..59). */
function chordMidis(c: ChordDef): number[] {
  const root = 48 + c.rootPc;
  return c.intervals.map((iv) => root + iv);
}

/** Bass note for a pattern character relative to the chord root (root MIDI 36..47). */
function bassMidi(c: ChordDef, ch: string): number | null {
  const root = 36 + c.rootPc;
  switch (ch) {
    case 'r':
      return root;
    case 'f':
      return root + 7;
    case 'o':
      return root + 12;
    case '3':
      return root + c.intervals[1];
    default:
      return null;
  }
}

// ============================================================ track definitions

export type LeadInstrument = 'pluck' | 'musicbox' | 'brass' | 'reed';
export type ChordMode = 'pad' | 'strings' | 'organ' | 'arp' | 'stab';
export type BellInstrument = 'sleigh' | 'shaker' | 'tambourine' | 'chime';

export interface LeadLayer {
  instrument: LeadInstrument;
  gain: number;
  events: MelodyEvent[];
  /** Semitones added to every note. */
  transpose?: number;
  /** Fraction of each note's written duration that is held (< 1 = staccato). */
  gate?: number;
}

export interface BassDef {
  gain: number;
  /** 16th-note grid, characters: r=root, f=fifth, o=octave, 3=third, .=rest. String repeats every bar; array is per bar. */
  pattern: string | string[];
}

export interface BellsDef {
  instrument: BellInstrument;
  gain: number;
  /** 16th-note grid, characters: x=hit, X=accent, .=rest. */
  pattern: string | string[];
}

export interface DrumsDef {
  gain: number;
  /** 16th-note grid: k=kick, s=snare, h=hat, o=open hat, t=tom, c=crash, .=rest. */
  pattern: string | string[];
}

export interface TrackDef {
  id: MusicTrack;
  title: string;
  carol: string;
  mood: string;
  description: string;
  bpm: number;
  beatsPerBar: number;
  bars: number;
  /** Loop gain sent to the music bus. */
  mix: number;
  lead: LeadLayer;
  /** Optional second voice playing the lead melody (e.g. an octave double). */
  double?: { instrument: LeadInstrument; gain: number; transpose?: number };
  /** One chord name per bar. */
  chords: string[];
  chordsMode: ChordMode;
  chordsGain: number;
  bass: BassDef;
  bells?: BellsDef;
  drums?: DrumsDef;
}

/** Build a per-bar pattern array with optional fills. */
function patBars(total: number, base: string, overrides: Record<number, string> = {}): string[] {
  return Array.from({ length: total }, (_, i) => overrides[i] ?? base);
}

// ---- O Tannenbaum (D major, 3/4, 16 bars). Traditional German carol, public domain.
const OTANNENBAUM_MELODY: MelodyEvent[] = [
  ...seq(0, 'D4:0.75 D4:0.25 D4:1 E4:1 F#4:0.75 F#4:0.25 F#4:1.5 F#4:0.5 E4:0.5 F#4:0.5 G4:1 C#4:1 E4:1 D4:1 A3:1'),
  ...seq(12, 'D4:0.75 D4:0.25 D4:1 E4:1 F#4:0.75 F#4:0.25 F#4:1.5 F#4:0.5 E4:0.5 F#4:0.5 G4:1 C#4:1 E4:1 D4:1 r:1'),
  ...seq(24, 'A4:0.5 F#4:0.5 B4:1.5 A4:0.5 A4:0.5 G4:0.5 G4:1.5 G4:0.5 G4:0.5 E4:0.5 A4:1.5 G4:0.5 G4:0.5 F#4:0.5 F#4:1 A3:1'),
  ...seq(36, 'D4:0.75 D4:0.25 D4:1 E4:1 F#4:0.75 F#4:0.25 F#4:1.5 F#4:0.5 E4:0.5 F#4:0.5 G4:1 C#4:1 E4:1 D4:2'),
];
const OTANNENBAUM_CHORDS = [
  'D', 'D', 'A7', 'D',
  'D', 'D', 'A7', 'D',
  'D', 'A', 'A7', 'D',
  'D', 'D', 'A7', 'D',
];

// ---- Jingle Bells (C major, 4/4, 16 bars). Music: James Lord Pierpont, 1857, public domain.
const JINGLE_BELLS_MELODY: MelodyEvent[] = [
  ...seq(0, 'E4:1 E4:1 E4:2 E4:1 E4:1 E4:2 E4:1 G4:1 C4:1 D4:1 E4:4'),
  ...seq(16, 'F4:1 F4:1 F4:1 F4:1 F4:1 E4:1 E4:1 E4:1 E4:1 D4:1 D4:1 E4:1 D4:2 G4:2'),
  ...seq(32, 'E4:1 E4:1 E4:2 E4:1 E4:1 E4:2 E4:1 G4:1 C4:1 D4:1 E4:4'),
  ...seq(48, 'F4:1 F4:1 F4:1 F4:1 F4:1 E4:1 E4:1 E4:1 G4:1 G4:1 F4:1 D4:1 C4:4'),
];
const JINGLE_BELLS_CHORDS = [
  'C', 'C', 'C', 'C',
  'F', 'C', 'G', 'G',
  'C', 'C', 'C', 'C',
  'F', 'C', 'G7', 'C',
];

// ---- God Rest Ye Merry Gentlemen (D minor, 4/4, 19 bars). Traditional English carol, public domain.
const GOD_REST_MELODY: MelodyEvent[] = [
  ...seq(0, 'D4:1 A4:1 A4:1 G4:1 F4:1 E4:1 D4:1 C4:1 D4:1 E4:1 F4:1 G4:1 A4:3 A4:1'),
  ...seq(16, 'D4:1 A4:1 A4:1 G4:1 F4:1 E4:1 D4:1 C4:1 D4:1 E4:1 F4:1 G4:1 A4:3 A4:1'),
  ...seq(32, 'Bb4:1 G4:1 A4:1 Bb4:1 C5:1 D5:1 A4:1 G4:1 F4:1 D4:1 E4:1 F4:1 G4:2 F4:1 G4:1'),
  ...seq(48, 'A4:2 Bb4:1 A4:1 A4:1 G4:1 F4:1 E4:1 D4:2 F4:0.5 E4:0.5 D4:1 G4:2 F4:1 G4:1'),
  ...seq(64, 'A4:1 Bb4:1 C5:1 D5:1 A4:1 G4:1 F4:1 E4:1 D4:4'),
];
const GOD_REST_CHORDS = [
  'Dm', 'Dm', 'Gm', 'A',
  'Dm', 'Bb', 'Gm', 'A',
  'Gm', 'F', 'Dm', 'C',
  'F', 'F', 'Dm', 'C',
  'Bb', 'F', 'Dm',
];

// ---- Deck the Halls (F major, 4/4, 12 bars). Traditional Welsh tune "Nos Galan", public domain.
const DECK_THE_HALLS_MELODY: MelodyEvent[] = [
  ...seq(0, 'C5:1.5 Bb4:0.5 A4:1 G4:1 F4:1 G4:1 A4:1 F4:1 G4:0.5 A4:0.5 Bb4:0.5 G4:0.5 A4:1.5 G4:0.5 F4:1 E4:1 F4:2'),
  ...seq(16, 'G4:1.5 A4:0.5 Bb4:1 G4:1 A4:1.5 Bb4:0.5 C5:1 G4:1 A4:0.5 B4:0.5 C5:1 D5:0.5 E5:0.5 F5:1 E5:1 D5:1 C5:2'),
  ...seq(32, 'C5:1.5 Bb4:0.5 A4:1 G4:1 F4:1 G4:1 A4:1 F4:1 D5:0.5 D5:0.5 D5:0.5 D5:0.5 C5:1.5 Bb4:0.5 A4:1 G4:1 F4:2'),
];
const DECK_THE_HALLS_CHORDS = ['F', 'F', 'F', 'F', 'Bb', 'F', 'G7', 'C', 'F', 'F', 'Bb', 'F'];

// ---- We Wish You a Merry Christmas (G major, 3/4, 16 bars). Traditional English carol, public domain.
const WE_WISH_MELODY: MelodyEvent[] = [
  ...seq(
    0,
    'G4:1 G4:0.5 A4:0.5 G4:0.5 F#4:0.5 E4:1 C4:1 E4:1 A4:1 A4:0.5 B4:0.5 A4:0.5 G4:0.5 F#4:1 D4:1 D4:1 ' +
      'B4:1 B4:0.5 C5:0.5 B4:0.5 A4:0.5 G4:1 E4:1 D4:0.5 D4:0.5 E4:1 A4:1 F#4:1 G4:2 D4:1',
  ),
  ...seq(
    24,
    'G4:1 G4:1 G4:1 F#4:2 F#4:1 G4:1 F#4:1 E4:1 D4:2 A4:1 B4:1 A4:0.5 A4:0.5 G4:1 ' +
      'D5:1 D4:1 D4:0.5 D4:0.5 E4:1 A4:1 F#4:1 G4:3',
  ),
];
const WE_WISH_CHORDS = ['G', 'C', 'D', 'D', 'G', 'Em', 'D', 'G', 'G', 'D', 'Em', 'D', 'G', 'D', 'D', 'G'];

export const MUSIC_TRACK_IDS: readonly MusicTrack[] = ['lobby', 'race', 'survival', 'team', 'final', 'results', 'podium'] as const;

export const MUSIC_TRACKS: Record<MusicTrack, TrackDef> = {
  lobby: {
    id: 'lobby',
    title: 'Fireside Gathering',
    carol: 'O Tannenbaum (traditional, public domain)',
    mood: 'Cosy',
    description: 'Music-box waltz with warm pad, soft sleigh bells and upright bass. Plays while players join.',
    bpm: 100,
    beatsPerBar: 3,
    bars: 16,
    mix: 0.85,
    lead: { instrument: 'musicbox', gain: 0.42, events: OTANNENBAUM_MELODY },
    chords: OTANNENBAUM_CHORDS,
    chordsMode: 'pad',
    chordsGain: 0.2,
    bass: { gain: 0.34, pattern: 'r...f...f...' },
    bells: { instrument: 'sleigh', gain: 0.14, pattern: '..x...x...x.' },
    drums: { gain: 0.3, pattern: 'k.......h...' },
  },
  race: {
    id: 'race',
    title: 'Jingle Dash',
    carol: 'Jingle Bells (James Lord Pierpont, 1857, public domain)',
    mood: 'Upbeat',
    description: 'Fast sleigh-bell sprint with driving bass, plucked lead and a snappy backbeat.',
    bpm: 150,
    beatsPerBar: 4,
    bars: 16,
    mix: 0.9,
    lead: { instrument: 'pluck', gain: 0.42, transpose: 12, gate: 0.82, events: JINGLE_BELLS_MELODY },
    chords: JINGLE_BELLS_CHORDS,
    chordsMode: 'stab',
    chordsGain: 0.2,
    bass: { gain: 0.42, pattern: 'r.r.r.f.r.r.f.o.' },
    bells: { instrument: 'sleigh', gain: 0.2, pattern: 'x.x.x.x.x.x.x.x.' },
    drums: {
      gain: 0.46,
      pattern: patBars(16, 'k.h.s.h.k.h.s.h.', {
        7: 'k.h.s.h.k.s.s.ss',
        15: 'k.h.s.h.k.s.s.ss',
      }),
    },
  },
  survival: {
    id: 'survival',
    title: 'Thin Ice',
    carol: 'God Rest Ye Merry Gentlemen (traditional English, public domain)',
    mood: 'Tense',
    description: 'Minor-key staccato plucks, ticking hats and a restless bass ostinato.',
    bpm: 126,
    beatsPerBar: 4,
    bars: 19,
    mix: 0.9,
    lead: { instrument: 'pluck', gain: 0.44, gate: 0.62, events: GOD_REST_MELODY },
    chords: GOD_REST_CHORDS,
    chordsMode: 'pad',
    chordsGain: 0.18,
    bass: { gain: 0.44, pattern: 'r.r.r.f.r.r.3.f.' },
    bells: { instrument: 'shaker', gain: 0.13, pattern: 'x.x.x.x.x.x.x.x.' },
    drums: {
      gain: 0.4,
      pattern: patBars(19, 'k.h.k.h.s.h.k.h.', {
        7: 'k.h.k.s.s.s.ssss',
        11: 'k.h.k.s.s.s.ssss',
        15: 'k.h.k.s.s.s.ssss',
        18: 'k.h.k.s.s.s.ssss',
      }),
    },
  },
  team: {
    id: 'team',
    title: 'Deck the Halls Hop',
    carol: 'Deck the Halls / Nos Galan (traditional Welsh, public domain)',
    mood: 'Bouncy',
    description: 'Polka-flavoured reed lead, oom-pah bass, offbeat stabs and tambourine-style sleigh bells.',
    bpm: 132,
    beatsPerBar: 4,
    bars: 12,
    mix: 0.9,
    lead: { instrument: 'reed', gain: 0.4, gate: 0.72, events: DECK_THE_HALLS_MELODY },
    chords: DECK_THE_HALLS_CHORDS,
    chordsMode: 'stab',
    chordsGain: 0.22,
    bass: { gain: 0.42, pattern: 'r.f.r.f.r.f.r.f.' },
    bells: { instrument: 'sleigh', gain: 0.18, pattern: '..x...x...x...x.' },
    drums: {
      gain: 0.42,
      pattern: patBars(12, 'k.h.s.h.k.k.s.h.', {
        3: 'k.h.s.h.k.s.s.ss',
        7: 'k.h.s.h.k.s.s.ss',
        11: 'k.h.s.h.k.s.s.ss',
      }),
    },
  },
  final: {
    id: 'final',
    title: 'O Tannenbaum Grand Finale',
    carol: 'O Tannenbaum (traditional, public domain)',
    mood: 'Epic',
    description: 'Heroic brass, string pads, timpani-like march drums and sleigh bells at a stately waltz tempo.',
    bpm: 116,
    beatsPerBar: 3,
    bars: 16,
    mix: 0.95,
    lead: { instrument: 'brass', gain: 0.44, transpose: 12, gate: 0.88, events: OTANNENBAUM_MELODY },
    double: { instrument: 'brass', gain: 0.18, transpose: 0 },
    chords: OTANNENBAUM_CHORDS,
    chordsMode: 'strings',
    chordsGain: 0.24,
    bass: { gain: 0.45, pattern: 'r.r.o.r.f.o.' },
    bells: { instrument: 'sleigh', gain: 0.2, pattern: 'x.x.x.x.x.x.' },
    drums: {
      gain: 0.46,
      pattern: patBars(16, 'k.k.s.k.s.ss', {
        3: 'k.k.s.s.ssss',
        7: 'k.k.s.s.ssss',
        11: 'k.k.s.s.ssss',
        15: 'k.k.s.s.ssss',
      }),
    },
  },
  results: {
    id: 'results',
    title: 'Deck the Halls Music Box',
    carol: 'Deck the Halls / Nos Galan (traditional Welsh, public domain)',
    mood: 'Light',
    description: 'Gentle music-box carol with soft plucked arpeggios and almost no percussion.',
    bpm: 104,
    beatsPerBar: 4,
    bars: 12,
    mix: 0.85,
    lead: { instrument: 'musicbox', gain: 0.42, events: DECK_THE_HALLS_MELODY },
    chords: DECK_THE_HALLS_CHORDS,
    chordsMode: 'arp',
    chordsGain: 0.2,
    bass: { gain: 0.3, pattern: 'r.......f.......' },
    bells: { instrument: 'sleigh', gain: 0.08, pattern: '....x.......x...' },
  },
  podium: {
    id: 'podium',
    title: 'We Wish You a Merry Christmas Fanfare',
    carol: 'We Wish You a Merry Christmas (traditional English, public domain)',
    mood: 'Triumphant fanfare',
    description: 'Brassy waltz fanfare with a sparkling music-box octave double, oom-pah bass and rolling drums.',
    bpm: 138,
    beatsPerBar: 3,
    bars: 16,
    mix: 0.95,
    lead: { instrument: 'brass', gain: 0.48, gate: 0.88, events: WE_WISH_MELODY },
    double: { instrument: 'musicbox', gain: 0.16, transpose: 12 },
    chords: WE_WISH_CHORDS,
    chordsMode: 'strings',
    chordsGain: 0.22,
    bass: { gain: 0.44, pattern: 'r.f.r.f.r.f.' },
    bells: { instrument: 'sleigh', gain: 0.22, pattern: 'x.x.x.x.x.x.' },
    drums: {
      gain: 0.46,
      pattern: patBars(16, 'k.k.s.k.s.ss', {
        7: 'k.k.s.s.ssss',
        15: 'k.k.s.s.ssss',
      }),
    },
  },
};

export interface MusicTrackInfo {
  id: MusicTrack;
  title: string;
  carol: string;
  mood: string;
  description: string;
  bpm: number;
  beatsPerBar: number;
  bars: number;
  loopSeconds: number;
}

export const MUSIC_TRACK_INFO: MusicTrackInfo[] = MUSIC_TRACK_IDS.map((id) => {
  const d = MUSIC_TRACKS[id];
  return {
    id,
    title: d.title,
    carol: d.carol,
    mood: d.mood,
    description: d.description,
    bpm: d.bpm,
    beatsPerBar: d.beatsPerBar,
    bars: d.bars,
    loopSeconds: (d.bars * d.beatsPerBar * 60) / d.bpm,
  };
});

// ============================================================ validation

function validatePattern(name: string, pat: string | string[], steps: number, allowed: string, errors: string[]): void {
  const list = Array.isArray(pat) ? pat : [pat];
  if (list.length === 0) errors.push(`${name}: empty pattern`);
  list.forEach((p, i) => {
    if (p.length !== steps) errors.push(`${name}[${i}]: length ${p.length}, expected ${steps} (${JSON.stringify(p)})`);
    for (const ch of p) {
      if (ch !== '.' && !allowed.includes(ch)) errors.push(`${name}[${i}]: invalid step '${ch}'`);
    }
  });
}

/** Returns a list of human-readable problems; empty means every track is safe to schedule. */
export function validateTrackDefs(): string[] {
  const errors: string[] = [];
  for (const id of MUSIC_TRACK_IDS) {
    const def = MUSIC_TRACKS[id];
    if (!def) {
      errors.push(`${id}: missing definition`);
      continue;
    }
    const loopBeats = def.bars * def.beatsPerBar;
    const steps = def.beatsPerBar * 4;
    if (!(def.bpm > 0)) errors.push(`${id}: invalid bpm`);
    if (def.chords.length !== def.bars) errors.push(`${id}: ${def.chords.length} chords for ${def.bars} bars`);
    for (const c of def.chords) {
      try {
        parseChord(c);
      } catch (e) {
        errors.push(`${id}: ${(e as Error).message}`);
      }
    }
    if (def.lead.events.length === 0) errors.push(`${id}: empty lead melody`);
    for (const ev of def.lead.events) {
      if (ev.beat < 0 || ev.dur <= 0 || ev.beat + ev.dur > loopBeats + 1e-6) {
        errors.push(`${id}: lead event out of loop range (beat ${ev.beat}, dur ${ev.dur}, loop ${loopBeats})`);
      }
    }
    for (let i = 1; i < def.lead.events.length; i++) {
      if (def.lead.events[i].beat < def.lead.events[i - 1].beat - 1e-6) errors.push(`${id}: lead events not sorted at index ${i}`);
    }
    validatePattern(`${id}.bass`, def.bass.pattern, steps, 'rf o3'.replace(' ', ''), errors);
    if (def.bells) validatePattern(`${id}.bells`, def.bells.pattern, steps, 'xX', errors);
    if (def.drums) validatePattern(`${id}.drums`, def.drums.pattern, steps, 'kshotc', errors);
    if (def.lead.gain <= 0 || def.chordsGain <= 0) errors.push(`${id}: non-positive gain`);
  }
  return errors;
}

// ============================================================ synth voices

class Synth {
  private noiseBuf: AudioBuffer;

  constructor(private ctx: AudioContext) {
    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
  }

  private track(out: Set<AudioScheduledSourceNode>, src: AudioScheduledSourceNode, stopAt: number): void {
    out.add(src);
    src.onended = () => {
      out.delete(src);
      try {
        src.disconnect();
      } catch {
        /* already disconnected */
      }
    };
    try {
      src.stop(stopAt);
    } catch {
      /* ignore */
    }
  }

  private noise(out: Set<AudioScheduledSourceNode>, t: number, dur: number): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const maxOffset = Math.max(0, this.noiseBuf.duration - Math.min(dur, this.noiseBuf.duration));
    src.start(t, Math.random() * maxOffset);
    this.track(out, src, t + dur + 0.02);
    return src;
  }

  /** Short plucked string/mallet tone. `vel` is peak linear amplitude. */
  pluck(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, freq: number, vel: number, decay: number): void {
    const ctx = this.ctx;
    const d = Math.max(0.14, decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel), t + 0.007);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    g.gain.linearRampToValueAtTime(0, t + d + 0.008);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.8;
    lp.frequency.setValueAtTime(Math.min(6000, freq * 5 + 700), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 1.8), t + d);
    lp.connect(g);
    g.connect(dest);
    const mk = (type: OscillatorType, mult: number, amp: number) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq * mult, t);
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og);
      og.connect(lp);
      o.start(t);
      this.track(out, o, t + d + 0.03);
    };
    mk('triangle', 1, 1);
    mk('sine', 2, 0.28);
    mk('sawtooth', 1, 0.16);
  }

  /** Sparkly music-box tone built from inharmonic partials. */
  musicbox(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, freq: number, vel: number, decay: number): void {
    const ctx = this.ctx;
    const d = Math.max(0.4, decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    g.gain.linearRampToValueAtTime(0, t + d + 0.008);
    g.connect(dest);
    const partials: [number, number][] = [
      [1, 1],
      [2, 0.3],
      [3.01, 0.12],
      [4.17, 0.045],
    ];
    for (const [mult, amp] of partials) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq * mult, t);
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og);
      og.connect(g);
      o.start(t);
      this.track(out, o, t + d + 0.03);
    }
  }

  /** Brassy saw stack with filter envelope. */
  brass(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, freq: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    const d = Math.max(0.11, dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel), t + 0.035);
    g.gain.setValueAtTime(Math.max(0.0002, vel), t + Math.max(0.05, d * 0.78));
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.09);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.1;
    lp.frequency.setValueAtTime(Math.min(700, freq * 0.9), t);
    lp.frequency.exponentialRampToValueAtTime(Math.min(4600, freq * 4.2 + 900), t + 0.07);
    lp.frequency.exponentialRampToValueAtTime(Math.max(900, freq * 1.7), t + Math.max(0.13, d));
    lp.connect(g);
    g.connect(dest);
    for (const cents of [-6, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(freq, t);
      o.detune.setValueAtTime(cents, t);
      const og = ctx.createGain();
      og.gain.value = 0.42;
      o.connect(og);
      og.connect(lp);
      o.start(t);
      this.track(out, o, t + d + 0.13);
    }
  }

  /** Accordion-ish reed for the bouncy team track. */
  reed(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, freq: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    const d = Math.max(0.11, dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel), t + 0.022);
    g.gain.setValueAtTime(Math.max(0.0002, vel), t + Math.max(0.04, d * 0.8));
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.07);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2500;
    lp.Q.value = 0.7;
    lp.connect(g);
    g.connect(dest);
    // gentle vibrato (5.5 Hz, ±6 cents)
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 5.5;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 6;
    lfo.connect(lfoGain);
    lfo.start(t);
    this.track(out, lfo, t + d + 0.1);
    const stopAt = t + d + 0.1;
    const mk = (type: OscillatorType, mult: number, amp: number) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq * mult, t);
      lfoGain.connect(o.detune);
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og);
      og.connect(lp);
      o.start(t);
      this.track(out, o, stopAt);
    };
    mk('square', 1, 0.34);
    mk('sawtooth', 1.003, 0.3);
    mk('triangle', 1, 0.36);
  }

  /** Round synth bass. */
  bass(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, freq: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    const d = Math.max(0.1, dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel), t + 0.008);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel * 0.72), t + Math.max(0.04, d * 0.85));
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.07);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 430;
    lp.Q.value = 0.8;
    lp.connect(g);
    g.connect(dest);
    const stopAt = t + d + 0.1;
    const mk = (type: OscillatorType, mult: number, amp: number) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq * mult, t);
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og);
      og.connect(lp);
      o.start(t);
      this.track(out, o, stopAt);
    };
    mk('triangle', 1, 0.75);
    mk('sine', 1, 0.45);
    mk('sawtooth', 1, 0.16);
  }

  kick(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, vel: number): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(155, t);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    this.track(out, o, t + 0.33);
  }

  snare(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, vel: number): void {
    const ctx = this.ctx;
    const src = this.noise(out, t, 0.2);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1900;
    bp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel), t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(190, t);
    o.frequency.exponentialRampToValueAtTime(125, t + 0.08);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel * 0.4), t + 0.003);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(og);
    og.connect(dest);
    o.start(t);
    this.track(out, o, t + 0.12);
  }

  hat(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, vel: number, open = false): void {
    const ctx = this.ctx;
    const dur = open ? 0.22 : 0.05;
    const src = this.noise(out, t, dur + 0.02);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = open ? 6500 : 7600;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel * (open ? 0.85 : 1)), t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(hp);
    hp.connect(g);
    g.connect(dest);
  }

  tom(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, vel: number): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(68, t + 0.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.27);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    this.track(out, o, t + 0.3);
  }

  crash(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, vel: number): void {
    const ctx = this.ctx;
    const src = this.noise(out, t, 0.85);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3600;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    src.connect(hp);
    hp.connect(g);
    g.connect(dest);
  }

  /** Sleigh bell: two quick metallic noise bursts ("chi-ching"). */
  sleigh(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, vel: number): void {
    const ctx = this.ctx;
    const burst = (at: number, freq: number, q: number, dur: number, amp: number) => {
      const src = this.noise(out, at, dur + 0.03);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq;
      bp.Q.value = q;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3200;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp), at + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      src.connect(bp);
      bp.connect(hp);
      hp.connect(g);
      g.connect(dest);
    };
    burst(t, 6100, 1.6, 0.1, vel);
    burst(t + 0.045, 7600, 2.2, 0.12, vel * 0.8);
  }

  shaker(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, vel: number): void {
    this.hat(dest, out, t, vel, false);
  }

  tambourine(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, vel: number): void {
    this.hat(dest, out, t, vel, true);
  }

  /** Sustained chord (pad / strings / organ). `midis` are chord tones; `vel` is the chord peak. */
  chord(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, midis: number[], dur: number, vel: number, mode: 'pad' | 'strings' | 'organ'): void {
    const ctx = this.ctx;
    if (midis.length === 0) return;
    const attack = mode === 'strings' ? 0.4 : mode === 'pad' ? 0.22 : 0.02;
    const release = mode === 'strings' ? 0.45 : mode === 'pad' ? 0.35 : 0.12;
    const holdEnd = t + Math.max(attack + 0.02, dur * 0.92);
    const stopAt = t + dur + release + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, vel), t + Math.min(attack, dur * 0.5));
    g.gain.setValueAtTime(Math.max(0.0002, vel), holdEnd);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + release);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = mode === 'strings' ? 1700 : mode === 'pad' ? 1150 : 2600;
    lp.Q.value = 0.6;
    lp.connect(g);
    g.connect(dest);
    const per = 1 / Math.sqrt(midis.length);
    for (const m of midis) {
      const f = midiToFreq(m);
      const addOsc = (type: OscillatorType, freq: number, amp: number, cents = 0) => {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(cents, t);
        const og = ctx.createGain();
        og.gain.value = amp * per;
        o.connect(og);
        og.connect(lp);
        o.start(t);
        this.track(out, o, stopAt);
      };
      if (mode === 'strings') {
        addOsc('sawtooth', f, 0.42, -7);
        addOsc('sawtooth', f, 0.42, 7);
        addOsc('triangle', f, 0.2, 0);
      } else if (mode === 'pad') {
        addOsc('triangle', f, 0.5, -5);
        addOsc('triangle', f, 0.4, 6);
        addOsc('sine', f, 0.55, 0);
      } else {
        addOsc('triangle', f, 0.45, 0);
        addOsc('sine', f, 0.5, 0);
        addOsc('sine', f * 2, 0.15, 0);
      }
    }
  }

  /** Short offbeat chord stab. */
  stab(dest: AudioNode, out: Set<AudioScheduledSourceNode>, t: number, midis: number[], vel: number, decay = 0.2): void {
    const ctx = this.ctx;
    if (midis.length === 0) return;
    const d = Math.max(0.1, decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel), t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3600, t);
    lp.frequency.exponentialRampToValueAtTime(1400, t + d);
    lp.Q.value = 0.9;
    lp.connect(g);
    g.connect(dest);
    const per = 1 / Math.sqrt(midis.length);
    for (const m of midis) {
      const f = midiToFreq(m);
      for (const [type, mult, amp] of [
        ['triangle', 1, 0.62],
        ['sawtooth', 1, 0.34],
      ] as [OscillatorType, number, number][]) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.setValueAtTime(f * mult, t);
        const og = ctx.createGain();
        og.gain.value = amp * per;
        o.connect(og);
        og.connect(lp);
        o.start(t);
        this.track(out, o, t + d + 0.03);
      }
    }
  }
}

// ============================================================ scheduling

interface PreparedTrack {
  def: TrackDef;
  beatDur: number;
  stepDur: number;
  barDur: number;
  stepsPerBar: number;
  chords: ChordDef[];
  leadByBar: MelodyEvent[][];
  bassByBar: string[];
  bellsByBar: string[];
  drumsByBar: string[];
}

function patternAt(pattern: string | string[], bar: number): string {
  return Array.isArray(pattern) ? pattern[bar % pattern.length] : pattern;
}

function prepareTrack(def: TrackDef): PreparedTrack {
  const beatDur = 60 / def.bpm;
  const barDur = beatDur * def.beatsPerBar;
  const leadByBar: MelodyEvent[][] = Array.from({ length: def.bars }, () => []);
  for (const ev of def.lead.events) {
    const bar = Math.min(def.bars - 1, Math.floor((ev.beat + 1e-6) / def.beatsPerBar));
    leadByBar[bar].push(ev);
  }
  return {
    def,
    beatDur,
    stepDur: beatDur / 4,
    barDur,
    stepsPerBar: def.beatsPerBar * 4,
    chords: def.chords.map(parseChord),
    leadByBar,
    bassByBar: Array.from({ length: def.bars }, (_, b) => patternAt(def.bass.pattern, b)),
    bellsByBar: def.bells ? Array.from({ length: def.bars }, (_, b) => patternAt(def.bells!.pattern, b)) : [],
    drumsByBar: def.drums ? Array.from({ length: def.bars }, (_, b) => patternAt(def.drums!.pattern, b)) : [],
  };
}

const ARP_ORDER = [0, 1, 2, 1, 0, 2, 1, 2];

class PlayingTrack {
  readonly gain: GainNode;
  private timer: number | null = null;
  private fadeTimer: number | null = null;
  private sources = new Set<AudioScheduledSourceNode>();
  private nextBarTime: number;
  private barCounter = 0;
  private disposed = false;

  constructor(
    private ctx: AudioContext,
    private prep: PreparedTrack,
    private synth: Synth,
    destination: AudioNode,
    startAt: number,
    fadeIn: number,
    private onDisposed: (track: PlayingTrack) => void,
  ) {
    this.gain = ctx.createGain();
    const now = ctx.currentTime;
    const mix = prep.def.mix;
    this.gain.gain.setValueAtTime(0.0001, Math.min(now, startAt));
    this.gain.gain.linearRampToValueAtTime(mix, startAt + Math.max(0.02, fadeIn));
    this.gain.connect(destination);
    this.nextBarTime = startAt;
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 45);
  }

  private tick(): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const ahead = 0.35;
    if (this.nextBarTime < now - 0.25) {
      // Timer stalled (background tab): skip missed bars so we stay on the bar grid.
      const missed = Math.ceil((now - this.nextBarTime) / this.prep.barDur);
      this.barCounter += missed;
      this.nextBarTime += missed * this.prep.barDur;
    }
    let guard = 0;
    while (this.nextBarTime < now + ahead && guard++ < 8) {
      this.scheduleBar(this.barCounter % this.prep.def.bars, this.nextBarTime);
      this.barCounter++;
      this.nextBarTime += this.prep.barDur;
    }
  }

  private scheduleBar(bar: number, barTime: number): void {
    const { def, beatDur, stepDur, stepsPerBar, chords, leadByBar, bassByBar, bellsByBar, drumsByBar } = this.prep;
    const chord = chords[bar];
    const midis = chordMidis(chord);
    const dest = this.gain;

    // --- Lead (+ optional double)
    const gate = def.lead.gate ?? 0.92;
    const relStart = bar * def.beatsPerBar;
    for (const ev of leadByBar[bar]) {
      const t = barTime + (ev.beat - relStart) * beatDur;
      const durSec = ev.dur * beatDur * gate;
      const vel = def.lead.gain * (ev.vel ?? 1);
      this.playLead(def.lead.instrument, t, midiToFreq(ev.midi + (def.lead.transpose ?? 0)), durSec, vel);
      if (def.double) {
        this.playLead(
          def.double.instrument,
          t,
          midiToFreq(ev.midi + (def.double.transpose ?? 0)),
          durSec,
          def.double.gain * (ev.vel ?? 1),
        );
      }
    }

    // --- Chords
    if (def.chordsMode === 'pad' || def.chordsMode === 'strings' || def.chordsMode === 'organ') {
      this.synth.chord(dest, this.sources, barTime, midis, this.prep.barDur, def.chordsGain, def.chordsMode);
    } else if (def.chordsMode === 'arp') {
      const eighth = beatDur / 2;
      const count = def.beatsPerBar * 2;
      for (let i = 0; i < count; i++) {
        const idx = ARP_ORDER[i % ARP_ORDER.length] % midis.length;
        const midi = midis[idx] + 12;
        this.synth.pluck(dest, this.sources, barTime + i * eighth, midiToFreq(midi), def.chordsGain * 0.7, Math.max(0.3, eighth * 2.2));
      }
    } else if (def.chordsMode === 'stab') {
      for (let b = 0; b < def.beatsPerBar; b++) {
        if (b % 2 === 1) {
          this.synth.stab(dest, this.sources, barTime + (b + 0.5) * beatDur, midis, def.chordsGain, Math.max(0.16, beatDur * 0.32));
        }
      }
    }

    // --- Bass
    const bassPat = bassByBar[bar];
    for (let i = 0; i < stepsPerBar; i++) {
      const ch = bassPat[i];
      if (ch === '.') continue;
      const midi = bassMidi(chord, ch);
      if (midi == null) continue;
      this.synth.bass(dest, this.sources, barTime + i * stepDur, midiToFreq(midi), Math.max(0.09, stepDur * 1.75), def.bass.gain);
    }

    // --- Bells / percussion layer
    if (def.bells) {
      const pat = bellsByBar[bar];
      for (let i = 0; i < stepsPerBar; i++) {
        const ch = pat[i];
        if (ch !== 'x' && ch !== 'X') continue;
        const t = barTime + i * stepDur;
        const vel = def.bells.gain * (ch === 'X' ? 1.25 : 1);
        switch (def.bells.instrument) {
          case 'sleigh':
            this.synth.sleigh(dest, this.sources, t, vel);
            break;
          case 'shaker':
            this.synth.shaker(dest, this.sources, t, vel);
            break;
          case 'tambourine':
            this.synth.tambourine(dest, this.sources, t, vel);
            break;
          case 'chime':
            this.synth.musicbox(dest, this.sources, t, midiToFreq(chordMidis(chord)[0] + 24), vel, 0.8);
            break;
        }
      }
    }

    // --- Drums
    if (def.drums) {
      const pat = drumsByBar[bar];
      const g = def.drums.gain;
      for (let i = 0; i < stepsPerBar; i++) {
        const ch = pat[i];
        if (ch === '.') continue;
        const t = barTime + i * stepDur;
        switch (ch) {
          case 'k':
            this.synth.kick(dest, this.sources, t, g);
            break;
          case 's':
            this.synth.snare(dest, this.sources, t, g * 0.85);
            break;
          case 'h':
            this.synth.hat(dest, this.sources, t, g * 0.5);
            break;
          case 'o':
            this.synth.hat(dest, this.sources, t, g * 0.45, true);
            break;
          case 't':
            this.synth.tom(dest, this.sources, t, g * 0.9);
            break;
          case 'c':
            this.synth.crash(dest, this.sources, t, g * 0.55);
            break;
        }
      }
    }
  }

  private playLead(inst: LeadInstrument, t: number, freq: number, durSec: number, vel: number): void {
    switch (inst) {
      case 'pluck':
        this.synth.pluck(this.gain, this.sources, t, freq, vel, Math.max(0.18, Math.min(1.0, durSec * 1.6 + 0.14)));
        break;
      case 'musicbox':
        this.synth.musicbox(this.gain, this.sources, t, freq, vel, Math.max(0.45, Math.min(1.7, durSec * 1.8 + 0.3)));
        break;
      case 'brass':
        this.synth.brass(this.gain, this.sources, t, freq, durSec, vel);
        break;
      case 'reed':
        this.synth.reed(this.gain, this.sources, t, freq, durSec, vel);
        break;
    }
  }

  fadeOut(now: number, seconds: number): number {
    this.clearTimer();
    const g = this.gain.gain;
    const v = Math.max(0.0001, g.value);
    g.cancelScheduledValues(now);
    g.setValueAtTime(v, now);
    g.linearRampToValueAtTime(0.0001, now + seconds);
    const ms = Math.ceil(seconds * 1000) + 60;
    this.fadeTimer = window.setTimeout(() => this.dispose(), ms);
    return ms;
  }

  private clearTimer(): void {
    if (this.timer != null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearTimer();
    if (this.fadeTimer != null) {
      window.clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    for (const s of [...this.sources]) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* already ended */
      }
      try {
        s.disconnect();
      } catch {
        /* ignore */
      }
    }
    this.sources.clear();
    try {
      this.gain.disconnect();
    } catch {
      /* ignore */
    }
    this.onDisposed(this);
  }
}

/**
 * Crossfading music player: one playing track at a time, fades in/out over `crossfade`
 * seconds, schedules bars with a short lookahead against AudioContext time.
 */
export class MusicEngine {
  private synth: Synth;
  private prepared = new Map<MusicTrack, PreparedTrack>();
  private current: PlayingTrack | null = null;
  private currentId: MusicTrack | null = null;

  constructor(
    private ctx: AudioContext,
    private destination: AudioNode,
    private crossfade = 1.0,
  ) {
    this.synth = new Synth(ctx);
  }

  get activeTrack(): MusicTrack | null {
    return this.currentId;
  }

  setCrossfade(seconds: number): void {
    this.crossfade = Math.max(0, seconds);
  }

  play(id: MusicTrack): void {
    if (this.currentId === id) return;
    const def = MUSIC_TRACKS[id];
    if (!def) return;
    let prep = this.prepared.get(id);
    if (!prep) {
      prep = prepareTrack(def);
      this.prepared.set(id, prep);
    }
    const now = this.ctx.currentTime;
    const fade = this.crossfade;
    if (this.current) {
      this.current.fadeOut(now, fade);
    }
    const track = new PlayingTrack(this.ctx, prep, this.synth, this.destination, now + 0.04, fade, (t) => {
      if (this.current === t) {
        this.current = null;
        this.currentId = null;
      }
    });
    this.current = track;
    this.currentId = id;
  }

  stop(): void {
    if (!this.current) {
      this.currentId = null;
      return;
    }
    const now = this.ctx.currentTime;
    const track = this.current;
    this.current = null;
    this.currentId = null;
    // Fade out; the track disposes itself after the fade.
    track.fadeOut(now, this.crossfade);
  }

  dispose(): void {
    this.current?.dispose();
    this.current = null;
    this.currentId = null;
    this.prepared.clear();
  }
}
