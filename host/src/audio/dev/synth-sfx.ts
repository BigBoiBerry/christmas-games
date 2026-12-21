// Synthesizes the gap-filling sound effects (jsfxr-style) as 16-bit mono WAV files.
// Run: npx tsx host/src/audio/dev/synth-sfx.ts
// Output: assets/audio/sfx/*.wav — the original 8 gap sounds (jump, dive, splash, whoosh,
// crack, pop, countdown-tick, countdown-go) plus the 9 Norwegian-round sounds
// (troll-grunt, troll-throw, rolling-heavy, goat-bleat, goat-bells, stampede,
// avalanche, ice-creak, splash-big). All sounds are original / project-owned (CC0).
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

// ---------------------------------------------------------------- Norwegian-round sounds

/** Deep friendly troll grumble/roar: beating detuned saws + chest sub + breath, friendly end flick. */
function trollGrunt(): Buf {
  const b = make(1.12);
  const env = (u: number) => Math.min(1, u * 18) * (u < 0.72 ? 1 : Math.max(0, 1 - (u - 0.72) * 3.2));
  osc(b, 0, 0.86, 82, 66, 'saw', env, 0.5);
  osc(b, 0, 0.86, 85.5, 68, 'saw', env, 0.42); // slow beat -> natural growl wobble
  osc(b, 0, 0.86, 41, 34, 'square', env, 0.2); // chest sub
  osc(b, 0, 0.86, 164, 132, 'triangle', env, 0.22); // vocal-formant octave
  noise(b, 0, 0.86, env, { lpFrom: 700, lpTo: 340, gain: 0.38, seed: 401 });
  // friendly upward flick at the end
  osc(b, 0.84, 0.22, 95, 155, 'triangle', (u) => Math.min(1, u * 24) * Math.exp(-5 * u), 0.3);
  osc(b, 0.84, 0.22, 190, 300, 'sine', (u) => Math.min(1, u * 24) * Math.exp(-5 * u), 0.2);
  return finish(b, 0.9);
}

/** Heavy whoosh of the troll launching a giant snowball/cheese wheel. */
function trollThrow(): Buf {
  const b = make(0.8);
  noise(b, 0, 0.7, (u) => Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.15)), 1.6), {
    lpFrom: 240,
    lpTo: 1500,
    lpPeak: 0.5,
    hpFrom: 60,
    hpTo: 200,
    gain: 1.7,
    seed: 402,
  });
  osc(b, 0.05, 0.5, 130, 55, 'triangle', (u) => Math.pow(Math.sin(Math.PI * u), 1.5), 0.4);
  osc(b, 0.08, 0.4, 65, 28, 'sine', (u) => Math.pow(Math.sin(Math.PI * u), 1.5), 0.5);
  return finish(b, 0.88);
}

/** Big snowball/cheese wheel rolling over wooden planks — constant 0.16 s thud period so it can loop. */
function rollingHeavy(): Buf {
  const b = make(1.62);
  const r = rnd(77);
  for (let i = 0; i < 10; i++) {
    const t = i * 0.16;
    const amp = 0.85 + r() * 0.25;
    noise(b, t, 0.13, (u) => Math.exp(-11 * u), { lpFrom: 700, lpTo: 300, gain: amp, seed: 500 + i });
    osc(b, t, 0.1, 150, 95, 'triangle', (u) => Math.exp(-9 * u), 0.5 * amp); // plank flex
    osc(b, t, 0.035, 420, 330, 'sine', (u) => Math.exp(-22 * u), 0.28 * amp); // wood knock
    osc(b, t + 0.02, 0.05, 210, 160, 'sine', (u) => Math.exp(-16 * u), 0.2 * amp);
  }
  noise(b, 0, 1.55, () => 0.5, { lpFrom: 220, lpTo: 160, gain: 0.5, seed: 403 }); // rumble bed
  return finish(b, 0.85);
}

/** Single straw-goat bleat: square-ish tone with an 8.5 Hz throat flutter. */
function goatBleat(): Buf {
  const b = make(0.75);
  const env = (u: number) => Math.min(1, u * 30) * Math.exp(-2.2 * u);
  const flut = (u: number) => 0.62 + 0.38 * Math.abs(Math.sin(2 * Math.PI * 8.5 * 0.72 * u));
  osc(b, 0, 0.7, 250, 292, 'square', (u) => env(u) * flut(u), 0.3);
  osc(b, 0, 0.7, 253, 296, 'saw', (u) => env(u) * flut(u), 0.22); // slight beat adds rasp
  osc(b, 0, 0.7, 125, 146, 'triangle', (u) => env(u) * flut(u), 0.25);
  noise(b, 0.02, 0.6, (u) => env(u), { lpFrom: 3000, lpTo: 1500, gain: 0.22, seed: 404 });
  return finish(b, 0.85);
}

/** Herd of jingling goat bells: scattered low clunky bell hits with wood bodies. */
function goatBells(): Buf {
  const b = make(1.9);
  const r = rnd(88);
  for (let i = 0; i < 16; i++) {
    const t = Math.min(1.42, r() * 1.5);
    const f = 750 + r() * 1150;
    const amp = 0.4 + r() * 0.5;
    osc(b, t, 0.16, f, f * 0.94, 'sine', (u) => Math.exp(-14 * u), amp);
    osc(b, t, 0.09, f * 2.7, f * 2.5, 'sine', (u) => Math.exp(-18 * u), amp * 0.4); // inharmonic partial
    osc(b, t, 0.05, f * 0.5, f * 0.48, 'triangle', (u) => Math.exp(-24 * u), amp * 0.3); // clunk body
  }
  noise(b, 0, 1.6, (u) => Math.exp(-2.4 * u), { lpFrom: 1400, lpTo: 900, hpFrom: 500, gain: 0.16, seed: 405 });
  return finish(b, 0.85);
}

/** Hooves-on-snow rumble: swelling 4-beat gallop clusters over a low rumble bed. */
function stampede(): Buf {
  const b = make(2.3);
  const r = rnd(99);
  const offs = [0, 0.11, 0.19, 0.28];
  for (let c = 0; c < 5; c++) {
    const base = 0.06 + c * 0.42;
    const swell = 0.55 + 0.45 * Math.min(1, 0.3 + c * 0.2);
    for (let j = 0; j < offs.length; j++) {
      const t = base + offs[j] + r() * 0.015;
      const amp = swell * (0.7 + r() * 0.5);
      noise(b, t, 0.09, (u) => Math.exp(-13 * u), { lpFrom: 420, lpTo: 240, gain: 1.1 * amp, seed: 600 + c * 4 + j });
      osc(b, t, 0.07, 105, 70, 'sine', (u) => Math.exp(-11 * u), 0.35 * amp);
    }
  }
  noise(b, 0, 2.2, (u) => Math.min(1, u * 6) * Math.exp(-1.6 * u), { lpFrom: 160, lpTo: 110, gain: 0.8, seed: 406 });
  return finish(b, 0.9);
}

/** Deep avalanche rumble/whoosh: swelling low noise + sub sweep + leading hiss and cracks. */
function avalanche(): Buf {
  const b = make(3.0);
  noise(b, 0, 2.9, (u) => Math.pow(Math.min(1, u * 3.2), 2) * (u < 0.35 ? 0.5 + u : Math.exp(-1.3 * (u - 0.35))), {
    lpFrom: 420,
    lpTo: 65,
    gain: 1.7,
    seed: 407,
  });
  osc(b, 0.1, 2.6, 52, 26, 'sine', (u) => Math.pow(Math.min(1, u * 3), 2) * (u < 0.4 ? 0.8 : Math.exp(-1.1 * (u - 0.4))), 0.45);
  osc(b, 0.1, 2.6, 78, 39, 'triangle', (u) => Math.pow(Math.min(1, u * 3), 2) * (u < 0.4 ? 0.6 : Math.exp(-1.2 * (u - 0.4))), 0.22);
  noise(b, 0, 0.9, (u) => Math.exp(-3.5 * u), { lpFrom: 3200, lpTo: 500, hpFrom: 400, gain: 0.5, seed: 408 });
  const r = rnd(11);
  for (let i = 0; i < 6; i++) {
    const t = r() * 0.5;
    osc(b, t, 0.04, 900 + r() * 1400, 300, 'triangle', (u) => Math.exp(-20 * u), 0.2); // settling cracks
  }
  return finish(b, 0.9);
}

/** Ice about to give way: stick-slip creak segments + groaning sub. */
function iceCreak(): Buf {
  const b = make(1.3);
  const r = rnd(123);
  for (let i = 0; i < 9; i++) {
    const t = 0.02 + i * 0.12 + r() * 0.04;
    const f = 260 + r() * 480;
    const dur = 0.06 + r() * 0.07;
    osc(b, t, dur, f, f * (1.2 + r() * 0.5), 'saw', (u) => Math.pow(Math.sin(Math.PI * u), 1.3), 0.2 + r() * 0.12);
  }
  noise(b, 0, 1.2, (u) => Math.pow(Math.sin(Math.PI * u), 1.1) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 14 * u)), {
    lpFrom: 4200,
    lpTo: 900,
    hpFrom: 700,
    gain: 0.5,
    seed: 409,
  });
  osc(b, 0.15, 0.9, 62, 48, 'sine', (u) => Math.pow(Math.sin(Math.PI * u), 1.4), 0.3); // low groan
  osc(b, 0.3, 0.6, 93, 72, 'triangle', (u) => Math.pow(Math.sin(Math.PI * u), 1.4), 0.16);
  return finish(b, 0.85);
}

/** Heavy fall into the fjord: big smack, deep sub thud, bubbles and trailing drips. */
function splashBig(): Buf {
  const b = make(1.4);
  noise(b, 0, 0.14, (u) => Math.exp(-9 * u), { lpFrom: 9000, lpTo: 2000, gain: 1.6, seed: 410 }); // initial smack
  noise(b, 0, 1.1, (u) => Math.min(1, u * 60) * Math.exp(-3.4 * u), { lpFrom: 5200, lpTo: 700, gain: 1.6, seed: 411 });
  osc(b, 0, 0.35, 110, 38, 'sine', (u) => Math.min(1, u * 25) * Math.exp(-6 * u), 0.6); // sub thud
  const r = rnd(77);
  for (let i = 0; i < 12; i++) {
    const t = 0.08 + i * 0.075 + r() * 0.04;
    const f = 420 + r() * 820;
    osc(b, t, 0.1, f * 1.4, f * 0.55, 'sine', (u) => Math.min(1, u * 40) * Math.exp(-3.5 * u), 0.24); // bubbles
  }
  for (let i = 0; i < 4; i++) {
    const t = 0.7 + i * 0.15 + r() * 0.06;
    const f = 900 + r() * 700;
    osc(b, t, 0.06, f * 1.3, f * 0.8, 'sine', (u) => Math.exp(-14 * u), 0.18); // drips
  }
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
  'troll-grunt': trollGrunt,
  'troll-throw': trollThrow,
  'rolling-heavy': rollingHeavy,
  'goat-bleat': goatBleat,
  'goat-bells': goatBells,
  stampede: stampede,
  avalanche: avalanche,
  'ice-creak': iceCreak,
  'splash-big': splashBig,
};

const outDir = fileURLToPath(new URL('../../../../assets/audio/sfx', import.meta.url));
mkdirSync(outDir, { recursive: true });
for (const [name, makeSound] of Object.entries(SOUNDS)) {
  const wav = toWav(makeSound());
  writeFileSync(`${outDir}/${name}.wav`, wav);
  console.log(`wrote ${name}.wav (${wav.length} bytes)`);
}
