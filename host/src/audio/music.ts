// Original arrangements rendered offline with the CC0 VSCO 2 CE orchestra.
// Vite copies public/audio into the production build. No runtime sample bank or CDN.
import type { MusicTrack } from './types';

export interface MusicTrackInfo {
  id: MusicTrack;
  title: string;
  melody: string;
  mood: string;
  description: string;
  /** Opening tempo and meter. loopSeconds includes tempo and meter changes. */
  bpm: number;
  beatsPerBar: number;
  meter: string;
  bars: number;
  loopSeconds: number;
}

export type TrackDef = MusicTrackInfo & { url: string };

export const MUSIC_TRACKS: Record<MusicTrack, TrackDef> = {
  lobby: {
    id: 'lobby', url: '/audio/lobby.ogg', title: 'Glade jul · Deilig er jorden',
    melody: 'Franz Xaver Gruber · Silesian folk tune', mood: 'Cosy',
    description: 'Piano and harp trade verses with clarinet and flute over soft strings.',
    bpm: 78, meter: '3/4 · 4/4', beatsPerBar: 3, bars: 80, loopSeconds: 199.9641,
  },
  race: {
    id: 'race', url: '/audio/race.ogg', title: 'Jingle Bells',
    melody: 'James Lord Pierpont', mood: 'Brisk',
    description: 'A clarinet chorus, racing piano, plucked strings and sleigh bells.',
    bpm: 156, meter: '4/4', beatsPerBar: 4, bars: 64, loopSeconds: 98.4615,
  },
  survival: {
    id: 'survival', url: '/audio/survival.ogg', title: 'God Rest Ye Merry, Gentlemen',
    melody: 'Traditional English carol', mood: 'Playful',
    description: 'Pizzicato and bassoon tiptoe into a minor-key woodwind dance.',
    bpm: 126, meter: '4/4', beatsPerBar: 4, bars: 54, loopSeconds: 102.8571,
  },
  team: {
    id: 'team', url: '/audio/team.ogg', title: 'Deck the Halls',
    melody: 'Nos Galan · Traditional Welsh tune', mood: 'Bouncy',
    description: 'Piano, harp and winds answer one another over bouncing cellos.',
    bpm: 137, meter: '4/4', beatsPerBar: 4, bars: 64, loopSeconds: 112.1168,
  },
  final: {
    id: 'final', url: '/audio/final.ogg', title: 'In the Hall of the Mountain King',
    melody: 'Edvard Grieg · Peer Gynt, Op. 46', mood: 'Building',
    description: 'Low bassoon to full ensemble, accelerating from 90 to 168 bpm.',
    bpm: 90, meter: '4/4', beatsPerBar: 4, bars: 64, loopSeconds: 122.9423,
  },
  results: {
    id: 'results', url: '/audio/results.ogg', title: 'The First Noel',
    melody: 'Traditional English carol', mood: 'Gentle',
    description: 'A short harp and piano waltz with glockenspiel accents.',
    bpm: 98, meter: '3/4', beatsPerBar: 3, bars: 16, loopSeconds: 29.7879,
  },
  podium: {
    id: 'podium', url: '/audio/podium.ogg', title: 'Joy to the World',
    melody: 'Antioch · Lowell Mason', mood: 'Triumphant',
    description: 'Horn, piano and strings with a broad cadence and a rising harp flourish.',
    bpm: 116, meter: '4/4', beatsPerBar: 4, bars: 40, loopSeconds: 81.3242,
  },
};

export const MUSIC_TRACK_INFO: MusicTrackInfo[] = Object.values(MUSIC_TRACKS);
export const MUSIC_TRACK_IDS: readonly MusicTrack[] = MUSIC_TRACK_INFO.map(({ id }) => id);

export function validateTrackDefs(): string[] {
  const errors: string[] = [];
  for (const [id, track] of Object.entries(MUSIC_TRACKS)) {
    if (track.id !== id || track.url !== `/audio/${id}.ogg`) errors.push(`${id}: invalid track mapping`);
    if (![track.bpm, track.bars, track.beatsPerBar, track.loopSeconds].every(n => Number.isFinite(n) && n > 0)) {
      errors.push(`${id}: invalid track timing`);
    }
  }
  return errors;
}

export async function decodeTrack(ctx: BaseAudioContext, id: MusicTrack, signal?: AbortSignal): Promise<AudioBuffer> {
  const response = await fetch(MUSIC_TRACKS[id].url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return ctx.decodeAudioData(await response.arrayBuffer());
}

function loop(ctx: BaseAudioContext, buffer: AudioBuffer, destination: AudioNode): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(destination);
  source.start();
  return source;
}

interface PlayingTrack {
  id: MusicTrack;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class MusicEngine {
  private current: PlayingTrack | null = null;
  private pending: { id: MusicTrack; controller: AbortController } | null = null;
  private warned = new Set<MusicTrack>();

  constructor(
    private ctx: AudioContext,
    private destination: AudioNode,
    private crossfade = 1,
  ) {}

  get activeTrack(): MusicTrack | null {
    return this.current?.id ?? null;
  }

  setCrossfade(seconds: number): void {
    this.crossfade = Math.max(0, seconds);
  }

  play(id: MusicTrack): void {
    if (!MUSIC_TRACKS[id] || this.pending?.id === id) return;
    this.cancelPending();
    if (this.current?.id === id) return;
    const controller = new AbortController();
    this.pending = { id, controller };
    void this.start(id, controller.signal);
  }

  private async start(id: MusicTrack, signal: AbortSignal): Promise<void> {
    try {
      const buffer = await decodeTrack(this.ctx, id, signal);
      // decodeAudioData itself cannot be aborted. Discard late results on stop or switch.
      if (signal.aborted) return;
      const now = this.ctx.currentTime;
      const fade = this.current ? this.crossfade : Math.min(.04, this.crossfade);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1, now + fade);
      gain.connect(this.destination);
      const source = loop(this.ctx, buffer, gain);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
      };
      // Keep the outgoing cue playing until its replacement is ready. Only live
      // sources retain decoded PCM (the full soundtrack would occupy ~260 MB).
      this.fadeOut(this.crossfade);
      this.current = { id, source, gain };
    } catch (error) {
      if (signal.aborted) return;
      this.fadeOut(this.crossfade);
      if (!this.warned.has(id)) {
        this.warned.add(id);
        console.warn('[audio] Could not load', MUSIC_TRACKS[id].url, error);
      }
    } finally {
      if (!signal.aborted) this.pending = null;
    }
  }

  private cancelPending(): void {
    this.pending?.controller.abort();
    this.pending = null;
  }

  private fadeOut(seconds: number): void {
    if (!this.current) return;
    const { source, gain } = this.current;
    this.current = null;
    const now = this.ctx.currentTime;
    gain.gain.cancelAndHoldAtTime(now);
    gain.gain.linearRampToValueAtTime(0, now + seconds);
    source.stop(now + seconds);
  }

  stop(): void {
    this.cancelPending();
    this.fadeOut(this.crossfade);
  }

  dispose(): void {
    this.cancelPending();
    this.fadeOut(0);
  }
}

export interface TrackPreview {
  id: MusicTrack;
  sampleRate: number;
  /** Rendered duration in seconds. */
  duration: number;
  /** Peak absolute sample value (1.0 = digital full scale). */
  peak: number;
  /** Overall RMS level. */
  rms: number;
  /** Mono PCM samples, -1..1. */
  data: Float32Array;
}

// Preview the same encoded file and loop mechanism that the TV uses.
export async function renderTrackPreview(id: MusicTrack, seconds = 12, sampleRate = 44100): Promise<TrackPreview> {
  const ctx = new OfflineAudioContext(1, Math.ceil(sampleRate * Math.max(1, seconds)), sampleRate);
  loop(ctx, await decodeTrack(ctx, id), ctx.destination);
  const buffer = await ctx.startRendering();
  const data = new Float32Array(buffer.length);
  buffer.copyFromChannel(data, 0);
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < data.length; i++) {
    const a = Math.abs(data[i]);
    if (a > peak) peak = a;
    sumSq += data[i] * data[i];
  }
  return {
    id,
    sampleRate,
    duration: buffer.duration,
    peak,
    rms: Math.sqrt(sumSq / Math.max(1, data.length)),
    data,
  };
}
