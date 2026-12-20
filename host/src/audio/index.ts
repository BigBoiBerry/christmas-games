// Web Audio implementation of AudioKit: decoded SFX buffers with per-sfx voice pools and
// slight random pitch variation, a crossfading Web Audio music sequencer, and master volume.
//
// Safe by construction: it never throws if Web Audio is unavailable or a file is missing —
// it logs once and stays silent for that sound.
import type { AudioKit, MusicTrack, SfxName } from './types';
import { SFX_MAP, SFX_NAMES, sfxFileUrls } from './sfx-map';
import { MusicEngine, MUSIC_TRACKS } from './music';

export interface AudioKitOptions {
  /** 0..1, default 0.8. */
  masterVolume?: number;
  /** 0..1, default 0.65. Music bus level relative to master. */
  musicVolume?: number;
  /** 0..1, default 0.9. SFX bus level relative to master. */
  sfxVolume?: number;
  /** Music crossfade duration in seconds, default 1.0. */
  crossfadeSeconds?: number;
}

export interface AudioKitDebug {
  readonly contextState: AudioContextState | 'uninitialized' | 'unsupported';
  readonly activeTrack: MusicTrack | null;
  /** Track requested via music() (starts once the context is unlocked). */
  readonly desiredTrack: MusicTrack | null;
  readonly masterVolume: number;
  /** Number of SFX audio files decoded and ready to play. */
  readonly loadedSfxFiles: number;
  readonly totalSfxFiles: number;
  /** True once every SFX file load attempt has settled (success or failure). */
  readonly sfxLoadSettled: boolean;
  /** RMS level (0..~1) of the master output right now; 0 before unlock or while silent. */
  readonly rmsLevel: number;
  /** Loads (or joins) all SFX buffer loads; never rejects. */
  preloadAll(): Promise<void>;
}

export type AudioKitHandle = AudioKit & { readonly debug: AudioKitDebug };

type VariantState = 'idle' | 'loading' | 'ready' | 'failed';

interface Variant {
  url: string;
  buffer: AudioBuffer | null;
  state: VariantState;
  promise: Promise<void> | null;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

class AudioKitImpl implements AudioKitHandle {
  readonly debug: AudioKitDebug;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserBuf: Float32Array<ArrayBuffer> | null = null;
  private engine: MusicEngine | null = null;

  private masterVolume: number;
  private musicVolume: number;
  private sfxVolume: number;
  private crossfadeSeconds: number;

  private desiredTrack: MusicTrack | null = null;
  private readonly buffers = new Map<SfxName, Variant[]>();
  private readonly activeVoices = new Map<SfxName, number>();
  private readonly logged = new Set<string>();

  constructor(options: AudioKitOptions) {
    this.masterVolume = clamp(num(options.masterVolume, 0.8), 0, 1);
    this.musicVolume = clamp(num(options.musicVolume, 0.65), 0, 1);
    this.sfxVolume = clamp(num(options.sfxVolume, 0.9), 0, 1);
    this.crossfadeSeconds = Math.max(0, num(options.crossfadeSeconds, 1.0));

    for (const name of SFX_NAMES) {
      const def = SFX_MAP[name];
      this.buffers.set(
        name,
        def ? def.variants.map((url) => ({ url, buffer: null, state: 'idle' as VariantState, promise: null })) : [],
      );
    }

    const self = this;
    this.debug = {
      get contextState() {
        if (self.ctx) return self.ctx.state;
        return typeof window !== 'undefined' && (window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext)
          ? 'uninitialized'
          : 'unsupported';
      },
      get activeTrack() {
        return self.engine?.activeTrack ?? null;
      },
      get desiredTrack() {
        return self.desiredTrack;
      },
      get masterVolume() {
        return self.masterVolume;
      },
      get loadedSfxFiles() {
        return self.countReadyFiles();
      },
      get totalSfxFiles() {
        return sfxFileUrls().length;
      },
      get sfxLoadSettled() {
        for (const list of self.buffers.values()) for (const v of list) if (v.state === 'idle' || v.state === 'loading') return false;
        return true;
      },
      get rmsLevel() {
        return self.readRmsLevel();
      },
      preloadAll: () => self.preloadAll(),
    };
  }

  private logOnce(key: string, ...args: unknown[]): void {
    if (this.logged.has(key)) return;
    this.logged.add(key);
    try {
      console.warn('[audio]', ...args);
    } catch {
      /* console unavailable */
    }
  }

  private countReadyFiles(): number {
    let n = 0;
    for (const list of this.buffers.values()) for (const v of list) if (v.state === 'ready') n++;
    return n;
  }

  private readRmsLevel(): number {
    const analyser = this.analyser;
    const buf = this.analyserBuf;
    if (!analyser || !buf || !this.ctx || this.ctx.state !== 'running') return 0;
    try {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      return Math.sqrt(sum / buf.length);
    } catch {
      return 0;
    }
  }

  // ---------------------------------------------------------------- context

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) {
      this.logOnce('no-webaudio', 'Web Audio API unavailable; audio is disabled.');
      return null;
    }
    try {
      const ctx = new Ctor({ latencyHint: 'interactive' });
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.masterVolume;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 18;
      limiter.ratio.value = 5;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.25;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.2;
      master.connect(analyser);
      analyser.connect(limiter);
      limiter.connect(ctx.destination);

      const sfxBus = ctx.createGain();
      sfxBus.gain.value = this.sfxVolume;
      sfxBus.connect(master);

      const musicBus = ctx.createGain();
      musicBus.gain.value = this.musicVolume;
      musicBus.connect(master);

      this.masterGain = master;
      this.limiter = limiter;
      this.analyser = analyser;
      this.analyserBuf = new Float32Array(analyser.fftSize);
      this.sfxBus = sfxBus;
      this.musicBus = musicBus;
      this.engine = new MusicEngine(ctx, musicBus, this.crossfadeSeconds);
      return ctx;
    } catch (err) {
      this.logOnce('context-failed', 'Could not create AudioContext; audio is disabled:', err);
      return null;
    }
  }

  async unlock(): Promise<void> {
    try {
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (ctx.state !== 'running') {
        try {
          await ctx.resume();
        } catch (err) {
          this.logOnce('resume-failed', 'AudioContext.resume() failed:', err);
        }
      }
      if (ctx.state !== 'running') return;
      // Warm every SFX buffer as soon as we are allowed to make sound.
      void this.preloadAll();
      // Start music that was requested before the first user gesture.
      if (this.desiredTrack != null && this.engine && this.engine.activeTrack !== this.desiredTrack) {
        this.engine.play(this.desiredTrack);
      }
    } catch (err) {
      this.logOnce('unlock-failed', 'unlock() failed:', err);
    }
  }

  // ---------------------------------------------------------------- sfx loading

  private loadVariant(name: SfxName, v: Variant): Promise<void> {
    if (v.state === 'ready' || v.state === 'failed') return Promise.resolve();
    if (v.promise) return v.promise;
    const ctx = this.ctx;
    v.state = 'loading';
    v.promise = (async () => {
      try {
        if (!ctx) throw new Error('no AudioContext');
        const res = await fetch(v.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(data);
        v.buffer = decoded;
        v.state = 'ready';
      } catch (err) {
        v.state = 'failed';
        v.buffer = null;
        const reason = err instanceof Error ? err.message : String(err);
        this.logOnce(`load:${v.url}`, `Could not load ${name} (${v.url}): ${reason}`);
      }
    })();
    return v.promise;
  }

  preloadAll(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return Promise.resolve();
    const tasks: Promise<void>[] = [];
    for (const name of SFX_NAMES) {
      const list = this.buffers.get(name);
      if (!list) continue;
      for (const v of list) {
        if (v.state === 'idle') tasks.push(this.loadVariant(name, v));
        else if (v.promise) tasks.push(v.promise);
      }
    }
    return Promise.all(tasks).then(() => undefined);
  }

  // ---------------------------------------------------------------- public API

  play(sfx: SfxName, opts?: { volume?: number; rate?: number }): void {
    try {
      const def = SFX_MAP[sfx];
      if (!def) {
        this.logOnce(`unknown-sfx:${sfx}`, `Unknown sound effect "${String(sfx)}".`);
        return;
      }
      const ctx = this.ctx;
      if (!ctx || ctx.state !== 'running' || !this.sfxBus) {
        // Browsers only allow sound after a gesture; try to unlock (no-op if not allowed).
        void this.unlock();
        return;
      }
      const list = this.buffers.get(sfx) ?? [];
      // Kick off any lazy loads (resolves in the background; skipped for this call).
      for (const v of list) if (v.state === 'idle') void this.loadVariant(sfx, v);
      const ready = list.filter((v) => v.state === 'ready' && v.buffer);
      if (ready.length === 0) return;

      const active = this.activeVoices.get(sfx) ?? 0;
      if (active >= def.maxVoices) return;

      const variant = ready[Math.floor(Math.random() * ready.length)];
      const buffer = variant.buffer;
      if (!buffer) return;

      const callVolume = clamp(num(opts?.volume, 1), 0, 4);
      const gainValue = def.volume * callVolume;
      if (gainValue <= 0.0001) return;

      const baseRate = clamp(num(opts?.rate, 1), 0.25, 4);
      const jitter = def.rateJitter > 0 ? 1 + (Math.random() * 2 - 1) * def.rateJitter : 1;
      const rate = clamp(baseRate * jitter, 0.25, 4);

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = rate;
      const gain = ctx.createGain();
      gain.gain.value = gainValue;
      src.connect(gain);
      gain.connect(this.sfxBus);

      this.activeVoices.set(sfx, active + 1);
      src.onended = () => {
        const now = this.activeVoices.get(sfx) ?? 1;
        this.activeVoices.set(sfx, Math.max(0, now - 1));
        try {
          src.disconnect();
          gain.disconnect();
        } catch {
          /* already disconnected */
        }
      };
      src.start();
    } catch (err) {
      this.logOnce(`play:${sfx}`, `play("${String(sfx)}") failed:`, err);
    }
  }

  music(track: MusicTrack | null): void {
    this.desiredTrack = track;
    try {
      const ctx = this.ctx;
      if (!ctx || ctx.state !== 'running' || !this.engine) return;
      if (track === null) {
        this.engine.stop();
      } else if (track in MUSIC_TRACKS) {
        this.engine.play(track);
      } else {
        this.logOnce(`unknown-track:${String(track)}`, `Unknown music track "${String(track)}".`);
      }
    } catch (err) {
      this.logOnce('music-failed', 'music() failed:', err);
    }
  }

  setMasterVolume(v: number): void {
    const vol = clamp(num(v, 0.8), 0, 1);
    this.masterVolume = vol;
    try {
      if (this.ctx && this.masterGain) {
        const now = this.ctx.currentTime;
        const param = this.masterGain.gain;
        param.cancelScheduledValues(now);
        param.setTargetAtTime(vol, now, 0.015);
      }
    } catch (err) {
      this.logOnce('volume-failed', 'setMasterVolume() failed:', err);
    }
  }
}

export function createAudioKit(options: AudioKitOptions = {}): AudioKitHandle {
  return new AudioKitImpl(options ?? {});
}

export { SFX_MAP, SFX_NAMES, sfxFileUrls } from './sfx-map';
export { MUSIC_TRACKS, MUSIC_TRACK_IDS, MUSIC_TRACK_INFO, validateTrackDefs } from './music';
export type { SfxDef } from './sfx-map';
export type { MusicTrackInfo, TrackDef } from './music';
