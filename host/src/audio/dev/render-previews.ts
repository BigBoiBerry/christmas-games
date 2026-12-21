// Offline audio preview renderer (dev tool, not part of the game).
//
// Run: npx tsx host/src/audio/dev/render-previews.ts [--seconds 12] [--no-server]
// Uses the soundboard page in headless Chromium + OfflineAudioContext to render every
// music track to a short WAV, plus decodes every mapped SFX file, and checks that
// nothing is silent or clipping. Output: tools/out/audio-previews/ (not committed).
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { MUSIC_TRACK_IDS, SFX_MAP, SFX_NAMES, sfxFileUrls } from '../index';
import type { MusicTrack, SfxName } from '../types';

const args = new Set(process.argv.slice(2).filter((a) => a.startsWith('--')));
const SECONDS = Number(
  (process.argv.find((a) => a.startsWith('--seconds=')) ?? '').split('=')[1] ?? 12,
);
const VITE_PORT = Number(process.env.VITE_PORT ?? 5257);
const SERVER_PORT = Number(process.env.PORT ?? 3057);

const outDir = fileURLToPath(new URL('../../../../tools/out/audio-previews/', import.meta.url));
mkdirSync(outDir, { recursive: true });

function pcm16ToWav(pcm: Int16Array, sampleRate: number): Buffer {
  const data = Buffer.alloc(44 + pcm.length * 2);
  data.write('RIFF', 0, 'ascii');
  data.writeUInt32LE(36 + pcm.length * 2, 4);
  data.write('WAVE', 8, 'ascii');
  data.write('fmt ', 12, 'ascii');
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); // PCM
  data.writeUInt16LE(1, 22); // mono
  data.writeUInt32LE(sampleRate, 24);
  data.writeUInt32LE(sampleRate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36, 'ascii');
  data.writeUInt32LE(pcm.length * 2, 40);
  for (let i = 0; i < pcm.length; i++) data.writeInt16LE(pcm[i], 44 + i * 2);
  return data;
}

const failures: string[] = [];
const check = (cond: boolean, msg: string): void => {
  if (!cond) failures.push(msg);
};

async function waitForServer(url: string, timeoutMs: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      /* not ready */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

async function main(): Promise<void> {
  const pageUrl = `http://localhost:${VITE_PORT}/host/src/audio/soundboard.html`;
  let server: ChildProcess | null = null;
  let alreadyRunning = false;
  try {
    const probe = await fetch(pageUrl, { signal: AbortSignal.timeout(800) });
    alreadyRunning = probe.ok;
  } catch {
    alreadyRunning = false;
  }
  if (!alreadyRunning) {
    const viteBin = fileURLToPath(new URL('../../../../node_modules/vite/bin/vite.js', import.meta.url));
    check(existsSync(viteBin), `vite bin not found at ${viteBin}`);
    server = spawn(process.execPath, [viteBin], {
      cwd: fileURLToPath(new URL('../../../..', import.meta.url)),
      env: { ...process.env, VITE_PORT: String(VITE_PORT), PORT: String(SERVER_PORT) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let serverLog = '';
    server.stdout?.on('data', (d: Buffer) => (serverLog += d.toString()));
    server.stderr?.on('data', (d: Buffer) => (serverLog += d.toString()));
    const ok = await waitForServer(pageUrl, 30_000);
    if (!ok) {
      check(false, `Vite server did not start on :${VITE_PORT}\n${serverLog.slice(-1500)}`);
      throw new Error('vite failed');
    }
  }

  const browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--disable-gpu'] });
  try {
    const page = await browser.newPage();
    page.on('pageerror', (err) => failures.push(`page error: ${String(err)}`));
    await page.goto(pageUrl, { waitUntil: 'load', timeout: 30_000 });
    await page.waitForFunction(() => Boolean((window as any).__soundboard), null, { timeout: 15_000 });

    // ---- music track previews (OfflineAudioContext render → WAV + stats)
    console.log(`— Rendering ${MUSIC_TRACK_IDS.length} music tracks (${SECONDS}s each) —`);
    for (const id of MUSIC_TRACK_IDS as readonly MusicTrack[]) {
      const res = await page.evaluate(
        async ({ id, seconds }) => {
          const p = await (window as any).__soundboard.renderTrackPreview(id, seconds);
          const ints = new Int16Array(p.data.length);
          for (let i = 0; i < p.data.length; i++) {
            ints[i] = Math.max(-32768, Math.min(32767, Math.round(p.data[i] * 32767)));
          }
          const bytes = new Uint8Array(ints.buffer);
          let b64 = '';
          const CHUNK = 0x8000;
          for (let i = 0; i < bytes.length; i += CHUNK) {
            b64 += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
          }
          return { sampleRate: p.sampleRate, duration: p.duration, peak: p.peak, rms: p.rms, b64: btoa(b64) };
        },
        { id, seconds: SECONDS },
      );
      const buf = Buffer.from(res.b64, 'base64');
      const pcm = new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 2));
      const path = `${outDir}/track-${id}.wav`;
      writeFileSync(path, pcm16ToWav(pcm, res.sampleRate));
      console.log(
        `  ${id.padEnd(9)} ${res.duration.toFixed(1)}s  peak ${res.peak.toFixed(3)}  rms ${res.rms.toFixed(4)}  -> ${path}`,
      );
      check(res.peak > 0.05, `track "${id}": too quiet (peak ${res.peak.toFixed(3)})`);
      check(res.peak <= 1.0, `track "${id}": clipping (peak ${res.peak.toFixed(3)})`);
      check(res.rms > 0.005, `track "${id}": near-silent (rms ${res.rms.toFixed(4)})`);
    }

    // ---- SFX decode + level stats (and WAV copies of the new synthesized ones)
    console.log(`— Decoding ${sfxFileUrls().length} SFX files —`);
    const sfxStats = await page.evaluate(async () => {
      const ctx = new AudioContext();
      const out: Record<string, { duration: number; peak: number; rms: number; b64: string; sampleRate: number }> = {};
      for (const name of (window as any).__soundboard.sfxNames as string[]) {
        const def = (window as any).__soundboard.sfxMap[name];
        const url = def.variants[0];
        const res = await fetch(url);
        const data = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(data);
        const ch = decoded.getChannelData(0);
        let peak = 0;
        let sumSq = 0;
        for (let i = 0; i < ch.length; i++) {
          const a = Math.abs(ch[i]);
          if (a > peak) peak = a;
          sumSq += ch[i] * ch[i];
        }
        const ints = new Int16Array(ch.length);
        for (let i = 0; i < ch.length; i++) ints[i] = Math.max(-32768, Math.min(32767, Math.round(ch[i] * 32767)));
        const bytes = new Uint8Array(ints.buffer);
        let b64 = '';
        const CHUNK = 0x8000;
        for (let i = 0; i < bytes.length; i += CHUNK) {
          b64 += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
        }
        out[name] = { duration: decoded.duration, peak, rms: Math.sqrt(sumSq / ch.length), b64: btoa(b64), sampleRate: decoded.sampleRate };
      }
      await ctx.close();
      return out;
    });
    for (const name of Object.keys(sfxStats) as SfxName[]) {
      const s = sfxStats[name];
      const def = SFX_MAP[name as SfxName];
      if (name.startsWith('troll') || name.startsWith('goat') || name.startsWith('stampede') || name.startsWith('avalanche') || name.startsWith('ice-creak') || name.startsWith('splash-big') || name.startsWith('rolling')) {
        const buf = Buffer.from(s.b64, 'base64');
        const pcm = new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 2));
        writeFileSync(`${outDir}/sfx-${name}.wav`, pcm16ToWav(pcm, s.sampleRate));
      }
      console.log(`  ${name.padEnd(14)} ${s.duration.toFixed(2)}s  peak ${s.peak.toFixed(3)}  rms ${s.rms.toFixed(4)}`);
      check(s.duration > 0.05, `sfx "${name}": too short (${s.duration.toFixed(2)}s)`);
      check(s.peak > 0.1, `sfx "${name}": too quiet (peak ${s.peak.toFixed(3)})`);
      // decodeAudioData resamples (44.1k -> device rate), which can overshoot slightly.
      check(s.peak <= 1.05, `sfx "${name}": clipping (peak ${s.peak.toFixed(3)})`);
      if (def && def.variants.length === 0) check(false, `sfx "${name}": no variants`);
    }
    console.log(`SFX_NAMES: ${SFX_NAMES.length}, files: ${sfxFileUrls().length}`);
  } finally {
    await browser.close().catch(() => undefined);
    if (server) {
      server.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 200));
      if (!server.killed) server.kill('SIGKILL');
    }
  }
}

await main().catch((err) => {
  failures.push(`render-previews crashed: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
});

if (failures.length > 0) {
  console.error(`\n❌ ${failures.length} problem(s):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('\n✅ Audio previews rendered and checked.');
