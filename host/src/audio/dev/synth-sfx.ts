// Synthesizes the gap-filling sound effects (jsfxr-style) as 16-bit mono WAV files.
// Run: npx tsx host/src/audio/dev/synth-sfx.ts
// Output: assets/audio/sfx/{jump,dive,splash,whoosh,crack,pop,countdown-tick,countdown-go}.wav
// All sounds are original / project-owned (CC0).
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SR = 44100;
type Buf = Float32Array;
type Wave = 'sine' | 'square' | 'triangle' | 'saw';

const rnd = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const make = (dur: number): Buf => new Float32Array(Math.ceil(SR * dur));

function waveAt(wave: Wave, phase: number): number {
  switch (wave) {
    case 'sine':
      return Math.sin(phase);
    case 'square':
      return Math.tanh(Math.sin(phase) * 4) * 0.8;
    case 'triangle':
      return (2 / Math.PI) * Math.asin(Math.sin(phase));
    case 'saw': {
      const p = phase / (2 * Math.PI);
      return 2 * (p - Math.floor(p + 0.5));
    }
  }
}

/** Additive oscillator with frequency glide and a caller-supplied envelope env(u), u in [0,1]. */
function osc(
  buf: Buf,
  start: number,
  dur: number,
  f0: number,
  f1: number,
  wave: Wave,
  env: (u: number) => number,
  amp = 1,
  expGlide = true,
): void {
  const i0 = Math.round(start * SR);
  const n = Math.min(buf.length - i0, Math.round(dur * SR));
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const u = i / Math.max(1, n - 1);
    const f = expGlide ? f0 * Math.pow(f1 / f0, u) : f0 + (f1 - f0) * u;
    phase += (2 * Math.PI * f) / SR;
    buf[i0 + i] += waveAt(wave, phase) * env(u) * amp;
  }
}

interface NoiseOpts {
  lpFrom?: number;
  lpTo?: number;
  lpPeak?: number; // where (0..1) the lowpass sweep peaks before returning towards lpTo
  hpFrom?: number;
  hpTo?: number;
  gain?: number;
  seed?: number;
}

/** White noise through a swept one-pole lowpass (two cascaded) and optional highpass. */
function noise(buf: Buf, start: number, dur: number, env: (u: number) => number, o: NoiseOpts = {}): void {
  const i0 = Math.round(start * SR);
  const n = Math.min(buf.length - i0, Math.round(dur * SR));
  const r = rnd(o.seed ?? 1234567);
  const gain = o.gain ?? 1;
  let lp1 = 0;
  let lp2 = 0;
  let hp = 0;
  let xPrev = 0;
  const lpFrom = o.lpFrom ?? 8000;
  const lpTo = o.lpTo ?? lpFrom;
  const lpPeak = o.lpPeak;
  const hpFrom = o.hpFrom ?? 0;
  const hpTo = o.hpTo ?? hpFrom;
  for (let i = 0; i < n; i++) {
    const u = i / Math.max(1, n - 1);
    let cutoff: number;
    if (lpPeak != null) {
      cutoff = u < lpPeak ? lpFrom * Math.pow(lpTo / lpFrom, u / lpPeak) : lpTo * Math.pow(lpFrom / lpTo, (u - lpPeak) / (1 - lpPeak));
    } else {
      cutoff = lpFrom * Math.pow(lpTo / lpFrom, u);
    }
    const aLp = 1 - Math.exp((-2 * Math.PI * Math.min(cutoff, SR * 0.45)) / SR);
    const x = r() * 2 - 1;
    lp1 += aLp * (x - lp1);
    lp2 += aLp * (lp1 - lp2);
    let y = lp2;
    if (hpFrom > 0) {
      const cutHp = hpFrom * Math.pow(hpTo / hpFrom, u);
      const aHp = 1 - Math.exp((-2 * Math.PI * Math.min(cutHp, SR * 0.45)) / SR);
      hp = aHp * (hp + y - xPrev);
      xPrev = y;
      y = hp;
    }
    buf[i0 + i] += y * env(u) * gain;
  }
}

/** Normalize to peak 0.9, apply short fades, return clipped copy. */
function finish(buf: Buf, peak = 0.9): Buf {
  let max = 0;
  for (let i = 0; i < buf.length; i++) max = Math.max(max, Math.abs(buf[i]));
  const g = max > 0 ? peak / max : 1;
  const fadeIn = Math.min(buf.length, Math.round(0.002 * SR));
  const fadeOut = Math.min(buf.length, Math.round(0.008 * SR));
  for (let i = 0; i < buf.length; i++) {
    buf[i] *= g;
    if (i < fadeIn) buf[i] *= i / fadeIn;
    if (i >= buf.length - fadeOut) buf[i] *= (buf.length - 1 - i) / fadeOut;
    buf[i] = Math.max(-1, Math.min(1, buf[i]));
  }
  return buf;
}

function toWav(buf: Buf): Buffer {
  const data = Buffer.alloc(44 + buf.length * 2);
  data.write('RIFF', 0, 'ascii');
  data.writeUInt32LE(36 + buf.length * 2, 4);
  data.write('WAVE', 8, 'ascii');
  data.write('fmt ', 12, 'ascii');
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); // PCM
  data.writeUInt16LE(1, 22); // mono
  data.writeUInt32LE(SR, 24);
  data.writeUInt32LE(SR * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36, 'ascii');
  data.writeUInt32LE(buf.length * 2, 40);
  for (let i = 0; i < buf.length; i++) {
    data.writeInt16LE(Math.round(buf[i] * 32767), 44 + i * 2);
  }
  return data;
}

// ---------------------------------------------------------------- sounds

function jump(): Buf {
  const b = make(0.3);
  const env = (u: number) => Math.min(1, u * 40) * Math.exp(-4.2 * u);
  osc(b, 0, 0.27, 300, 840, 'square', env, 0.34);
  osc(b, 0, 0.27, 300, 840, 'triangle', env, 0.62);
  osc(b, 0.02, 0.22, 900, 1680, 'sine', (u) => Math.min(1, u * 30) * Math.exp(-6 * u), 0.16);
  return finish(b);
}

function dive(): Buf {
  const b = make(0.42);
  const env = (u: number) => Math.min(1, u * 30) * Math.exp(-3.0 * u);
  osc(b, 0, 0.36, 820, 150, 'triangle', env, 0.75);
  osc(b, 0, 0.36, 410, 80, 'square', env, 0.2);
  noise(b, 0, 0.32, (u) => Math.pow(Math.sin(Math.PI * u), 1.4) * 0.5, { lpFrom: 2400, lpTo: 420, gain: 0.8, seed: 22 });
  return finish(b);
}

function whoosh(): Buf {
  const b = make(0.62);
  noise(b, 0, 0.6, (u) => Math.pow(Math.sin(Math.PI * u), 1.5), {
    lpFrom: 320,
    lpTo: 2800,
    lpPeak: 0.45,
    hpFrom: 140,
    hpTo: 380,
    gain: 1.6,
    seed: 7,
  });
  osc(b, 0.08, 0.44, 180, 420, 'saw', (u) => Math.pow(Math.sin(Math.PI * u), 2) * 0.25, 0.18);
  return finish(b, 0.85);
}

function splash(): Buf {
  const b = make(0.78);
  noise(b, 0, 0.72, (u) => Math.min(1, u * 90) * Math.exp(-5.2 * u), { lpFrom: 6500, lpTo: 900, gain: 1.5, seed: 31 });
  noise(b, 0, 0.1, (u) => Math.exp(-10 * u), { lpFrom: 9000, lpTo: 2500, gain: 0.7, seed: 37 });
  const r = rnd(99);
  for (let i = 0; i < 8; i++) {
    const t = 0.05 + i * 0.062 + r() * 0.03;
    const f = 460 + r() * 760;
    osc(b, t, 0.09, f * 1.5, f * 0.6, 'sine', (u) => Math.min(1, u * 50) * Math.exp(-3.2 * u), 0.3);
  }
  return finish(b, 0.88);
}

function crack(): Buf {
  const b = make(0.42);
  noise(b, 0, 0.05, (u) => Math.exp(-12 * u), { lpFrom: 8500, lpTo: 3000, gain: 1.1, seed: 51 });
  const r = rnd(5);
  for (let i = 0; i < 6; i++) {
    const t = 0.004 + i * 0.038 + r() * 0.022;
    const f = 1900 + r() * 1900;
    osc(b, t, 0.055, f, f * 0.68, 'triangle', (u) => Math.exp(-17 * u), 0.42);
    noise(b, t, 0.03, (u) => Math.exp(-24 * u), { lpFrom: 9500, hpFrom: 2200, gain: 0.7, seed: 60 + i });
  }
  noise(b, 0, 0.36, (u) => Math.min(1, u * 100) * Math.exp(-8 * u), { lpFrom: 1500, lpTo: 480, gain: 0.9, seed: 71 });
  return finish(b, 0.9);
}

function pop(): Buf {
  const b = make(0.17);
  const env = (u: number) => Math.min(1, u * 70) * Math.exp(-8.5 * u);
  osc(b, 0, 0.14, 640, 170, 'sine', env, 0.95);
  osc(b, 0, 0.11, 320, 85, 'triangle', env, 0.32);
  noise(b, 0, 0.012, (u) => Math.exp(-20 * u), { hpFrom: 1200, gain: 0.5, seed: 13 });
  return finish(b, 0.9);
}

function countdownTick(): Buf {
  const b = make(0.22);
  const env = (u: number) => Math.min(1, u * 220) * Math.exp(-15 * u);
  osc(b, 0, 0.17, 784, 760, 'sine', env, 0.85);
  osc(b, 0, 0.12, 1568, 1500, 'sine', env, 0.28);
  osc(b, 0, 0.1, 392, 390, 'triangle', env, 0.32);
  noise(b, 0, 0.008, (u) => Math.exp(-30 * u), { hpFrom: 900, gain: 0.45, seed: 3 });
  return finish(b, 0.86);
}

function countdownGo(): Buf {
  const b = make(0.95);
  const blip = (t: number, f: number, dur: number, amp: number) => {
    const env = (u: number) => Math.min(1, u * 60) * (0.35 + 0.65 * Math.exp(-4.5 * u));
    osc(b, t, dur, f, f, 'triangle', env, amp);
    osc(b, t, dur, f, f, 'square', env, amp * 0.22);
    osc(b, t, dur * 0.8, f * 2, f * 2, 'sine', env, amp * 0.35);
    osc(b, t, dur * 0.55, f * 3, f * 3, 'sine', env, amp * 0.12);
  };
  blip(0.0, 659.25, 0.1, 0.55); // E5
  blip(0.09, 783.99, 0.1, 0.58); // G5
  blip(0.18, 1046.5, 0.72, 0.62); // C6
  blip(0.18, 1318.5, 0.6, 0.22); // E6
  blip(0.18, 1568.0, 0.5, 0.14); // G6
  blip(0.26, 2093.0, 0.45, 0.08); // C7 sparkle
  noise(b, 0.16, 0.5, (u) => Math.exp(-7 * u), { lpFrom: 11000, hpFrom: 5000, gain: 0.35, seed: 77 });
  return finish(b, 0.9);
}

// ---------------------------------------------------------------- main

const SOUNDS: Record<string, () => Buf> = {
  jump,
  dive,
  splash,
  whoosh,
  crack,
  pop,
  'countdown-tick': countdownTick,
  'countdown-go': countdownGo,
};

const outDir = fileURLToPath(new URL('../../../../assets/audio/sfx', import.meta.url));
mkdirSync(outDir, { recursive: true });
for (const [name, makeSound] of Object.entries(SOUNDS)) {
  const wav = toWav(makeSound());
  writeFileSync(`${outDir}/${name}.wav`, wav);
  console.log(`wrote ${name}.wav (${wav.length} bytes)`);
}
