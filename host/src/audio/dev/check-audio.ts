// Audio asset verification (static + live browser check).
//
// Run: npx tsx host/src/audio/dev/check-audio.ts
// Optional flags:
//   --no-browser   static checks only (fast, no Playwright / Vite)
//   --keep-open    keep the Vite server running after the check (for manual poking)
//
// Static checks: every SfxName is mapped to existing, non-empty files with valid headers;
// music definitions validate; announcer banks have their expected line counts with resolvable placeholders
// and pickLine never repeats back-to-back; license files + LICENSES.md entries exist.
// Browser checks: starts Vite (VITE_PORT=5185, strictPort), loads the soundboard in headless
// Chromium, unlocks audio, decodes every mapped file, clicks every SFX button, plays every
// music track, checks the master volume slider + announcer preview, runs the in-page
// "Verify all audio" action, and saves host/src/audio/dev/soundboard-screenshot.png.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
  MUSIC_TRACKS,
  MUSIC_TRACK_IDS,
  MUSIC_TRACK_INFO,
  SFX_MAP,
  SFX_NAMES,
  sfxFileUrls,
  validateTrackDefs,
} from '../index';
import {
  ANNOUNCER_CATEGORIES,
  ANNOUNCER_LINES,
  formatAnnouncerLine,
  pickLine,
  pickRoundIntro,
  resetAnnouncerHistory,
} from '../../../../shared/content/announcer';
import type { AnnouncerCategory } from '../../../../shared/content/announcer';
import type { SfxName } from '../types';

const args = new Set(process.argv.slice(2));
const runBrowser = !args.has('--no-browser');
const keepOpen = args.has('--keep-open');
const VITE_PORT = Number(process.env.VITE_PORT ?? 5185);
const SERVER_PORT = Number(process.env.PORT ?? 3015);

const failures: string[] = [];
const notes: string[] = [];
let checks = 0;

function check(cond: boolean, message: string): void {
  checks++;
  if (!cond) failures.push(message);
}

function isFile(url: string): boolean {
  try {
    return statSync(fileURLToPath(url)).isFile();
  } catch {
    return false;
  }
}

function magicOk(path: string): boolean {
  try {
    const buf = readFileSync(path);
    if (buf.length < 12) return false;
    if (path.endsWith('.ogg')) return buf.subarray(0, 4).toString('ascii') === 'OggS';
    if (path.endsWith('.wav')) {
      return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE';
    }
    return false;
  } catch {
    return false;
  }
}

// ============================================================ 1. static: SFX map + files

console.log('— Static checks —');

const sfxFiles = sfxFileUrls();
let totalBytes = 0;
for (const name of SFX_NAMES) {
  const def = SFX_MAP[name];
  check(!!def, `sfx "${name}": missing from SFX_MAP`);
  if (!def) continue;
  check(def.variants.length >= 1, `sfx "${name}": no variants`);
  check(def.volume > 0 && def.volume <= 1.5, `sfx "${name}": volume out of range (${def.volume})`);
  check(def.rateJitter >= 0 && def.rateJitter <= 0.5, `sfx "${name}": rateJitter out of range (${def.rateJitter})`);
  check(def.maxVoices >= 1, `sfx "${name}": maxVoices < 1`);
  check(def.label.trim().length > 0 && def.description.trim().length > 0, `sfx "${name}": empty label/description`);
  for (const url of def.variants) {
    check(url.startsWith('file://') && url.includes('/assets/audio/sfx/'), `sfx "${name}": url not under assets/audio/sfx: ${url}`);
    check(isFile(url), `sfx "${name}": file missing: ${url}`);
    if (isFile(url)) {
      const p = fileURLToPath(url);
      const size = statSync(p).size;
      totalBytes += size;
      check(size > 100, `sfx "${name}": suspiciously small (${size} bytes): ${p}`);
      check(magicOk(p), `sfx "${name}": invalid header for ${p}`);
    }
  }
}
check(SFX_NAMES.length === 27, `expected 27 SfxName entries, got ${SFX_NAMES.length}`);
check(new Set(SFX_NAMES).size === SFX_NAMES.length, 'duplicate entries in SFX_NAMES');
check(sfxFiles.length === new Set(sfxFiles).size, 'duplicate file URLs in manifest');
for (const url of sfxFiles) check(isFile(url), `mapped file missing: ${url}`);
notes.push(`SFX: ${SFX_NAMES.length} sounds, ${sfxFiles.length} files, ${(totalBytes / 1024).toFixed(1)} KiB on disk`);

// ============================================================ 2. static: music definitions

const musicErrors = validateTrackDefs();
for (const e of musicErrors) check(false, `music: ${e}`);
check(MUSIC_TRACK_IDS.length === 7, `expected 7 music tracks, got ${MUSIC_TRACK_IDS.length}`);
for (const id of MUSIC_TRACK_IDS) {
  const def = MUSIC_TRACKS[id];
  check(!!def, `music track "${id}": missing def`);
  const path = fileURLToPath(new URL('../../../../public' + def.url, import.meta.url));
  check(existsSync(path) && magicOk(path), `missing or invalid music file: ${path}`);
  const info = MUSIC_TRACK_INFO.find((i) => i.id === id);
  check(!!info && info.loopSeconds > 0, `music track "${id}": invalid info/loopSeconds`);
  if (info) notes.push(`Track ${id}: "${def.title}" — ${info.bpm} bpm, ${info.meter}, ${info.bars} bars, loop ${info.loopSeconds.toFixed(1)} s`);
}

// ============================================================ 3. static: announcer

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const REQUIRED_CATEGORIES: AnnouncerCategory[] = [
  'lobby-waiting',
  'player-joined',
  'round-intro-snowball-slope',
  'round-intro-workshop-rush',
  'round-intro-thin-ice',
  'round-intro-present-panic',
  'round-intro-troll-bowling',
  'round-intro-goat-stampede',
  'round-intro-star-on-top',
  'round-intro-lighthouse-skerries',
  'round-intro-blindleia',
  'countdown',
  'first-finisher',
  'middle-finisher',
  'last-finisher',
  'fell-off',
  'respawn',
  'tumble',
  'eliminated',
  'time-running-out',
  'round-over',
  'standings-leader',
  'standings-comeback',
  'final-round-hype',
  'podium-winner',
  'award-most-tumbles',
  'award-speed-demon',
  'award-snow-angel',
  'award-team-player',
];

for (const cat of REQUIRED_CATEGORIES) {
  check(ANNOUNCER_CATEGORIES.includes(cat), `announcer: category "${cat}" missing from ANNOUNCER_CATEGORIES`);
  const bank = ANNOUNCER_LINES[cat];
  // The two coastal rounds ship with five intros each.
  const minimum = cat === 'round-intro-lighthouse-skerries' || cat === 'round-intro-blindleia' ? 5 : 8;
  check(Array.isArray(bank) && bank.length >= minimum, `announcer "${cat}": needs >= ${minimum} lines, got ${bank?.length ?? 0}`);
  if (!bank) continue;
  check(new Set(bank).size === bank.length, `announcer "${cat}": duplicate lines`);
  for (const line of bank) {
    check(line.trim().length > 0, `announcer "${cat}": empty line`);
    check(!/\{[^}]*\}/.test(line.replace(/\{name\}|\{place\}/g, '')), `announcer "${cat}": unknown placeholder in ${JSON.stringify(line)}`);
    check(!/[\n\r]/.test(line), `announcer "${cat}": multi-line caption`);
    const f = formatAnnouncerLine(line, {});
    check(!/[{}]/.test(f), `announcer "${cat}": unresolved placeholder after format: ${JSON.stringify(f)}`);
    check(f.length <= 105, `announcer "${cat}": caption too long (${f.length} chars): ${JSON.stringify(line)}`);
    if (line.includes('{name}')) {
      check(formatAnnouncerLine(line, { name: '  Ada  ', place: '2nd place' }).includes('Ada'), `announcer "${cat}": name var not applied`);
    }
    if (line.includes('{place}')) {
      check(formatAnnouncerLine(line, { place: ' 2nd place ' }).includes('2nd place'), `announcer "${cat}": place var not applied`);
    }
  }
}
for (const cat of ANNOUNCER_CATEGORIES) {
  check(REQUIRED_CATEGORIES.includes(cat), `announcer: unexpected category "${cat}" (not in required list)`);
}
// No-immediate-repeat, deterministic and random.
for (const cat of REQUIRED_CATEGORIES) {
  resetAnnouncerHistory();
  const rng = mulberry32(42);
  let prev = '';
  for (let i = 0; i < 300; i++) {
    const line = pickLine(cat, { name: 'Ada', place: '1st place' }, rng);
    check(line !== prev, `announcer "${cat}": immediate repeat at draw ${i}: ${JSON.stringify(line)}`);
    check(!/[{}]/.test(line), `announcer "${cat}": unresolved placeholder at draw ${i}: ${JSON.stringify(line)}`);
    prev = line;
  }
  resetAnnouncerHistory();
  prev = '';
  for (let i = 0; i < 100; i++) {
    const line = pickLine(cat, { name: 'Ada' });
    check(line !== prev, `announcer "${cat}": random immediate repeat at draw ${i}`);
    prev = line;
  }
}
// Round-intro / award convenience helpers and fallbacks.
for (let i = 0; i < 20; i++) {
  const line = pickRoundIntro('thin-ice');
  check(line.length > 0 && !/[{}]/.test(line), `pickRoundIntro failed: ${line}`);
}
check(formatAnnouncerLine('Hi {name} in {place}', {}) === 'Hi Friend in the podium', 'formatAnnouncerLine fallback');
check(formatAnnouncerLine('Hi {name}', { name: '   ' }) === 'Hi Friend', 'formatAnnouncerLine blank-name fallback');
// Verify placeholder usage makes sense: categories with {place} contain it in some lines; {name} is required in player-specific banks.
const NEED_NAME: AnnouncerCategory[] = [
  'player-joined',
  'first-finisher',
  'middle-finisher',
  'last-finisher',
  'fell-off',
  'respawn',
  'tumble',
  'eliminated',
  'standings-leader',
  'standings-comeback',
  'podium-winner',
  'award-most-tumbles',
  'award-speed-demon',
  'award-snow-angel',
  'award-team-player',
];
for (const cat of NEED_NAME) {
  check(ANNOUNCER_LINES[cat].every((l) => l.includes('{name}')), `announcer "${cat}": every line should include {name}`);
}
const NEED_PLACE: AnnouncerCategory[] = ['first-finisher', 'middle-finisher', 'last-finisher'];
for (const cat of NEED_PLACE) {
  check(ANNOUNCER_LINES[cat].every((l) => l.includes('{place}')), `announcer "${cat}": every line should include {place}`);
}
notes.push(`Announcer: ${ANNOUNCER_CATEGORIES.length} categories, ${ANNOUNCER_CATEGORIES.reduce((n, c) => n + ANNOUNCER_LINES[c].length, 0)} lines`);

// ============================================================ 4. static: licenses

const licenseDir = new URL('../../../../assets/audio/licenses/', import.meta.url);
for (const f of ['kenney-interface-sounds.txt', 'kenney-impact-sounds.txt', 'kenney-digital-audio.txt', 'kenney-music-jingles.txt']) {
  const p = new URL(f, licenseDir);
  check(isFile(p.href), `license file missing: ${p.pathname}`);
  if (isFile(p.href)) {
    const text = readFileSync(fileURLToPath(p.href), 'utf8');
    check(/CC0|Creative Commons Zero/i.test(text), `license file ${f} does not mention CC0`);
  }
}
const licensesMdPath = fileURLToPath(new URL('../../../../assets/LICENSES.md', import.meta.url));
const licensesMd = existsSync(licensesMdPath) ? readFileSync(licensesMdPath, 'utf8') : '';
for (const slug of ['interface-sounds', 'impact-sounds', 'digital-audio', 'music-jingles']) {
  check(licensesMd.includes(`assets/audio/licenses/kenney-${slug}.txt`), `assets/LICENSES.md missing entry for ${slug}`);
}
check(/CC0/i.test(licensesMd), 'assets/LICENSES.md does not mention CC0');
check(/original/i.test(licensesMd), 'assets/LICENSES.md missing original-audio note');
check(licensesMd.includes('VSCO-2-CE') && licensesMd.includes('public/audio/*.ogg'), 'missing music credits');
const synthScript = fileURLToPath(new URL('./synth-sfx.ts', import.meta.url));
check(existsSync(synthScript), 'synth-sfx.ts source missing');

// ============================================================ 5. browser check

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

async function maxRms(page: import('playwright').Page, ms: number): Promise<number> {
  const start = Date.now();
  let max = 0;
  while (Date.now() - start < ms) {
    const v: number = await page.evaluate(() => (window as any).__soundboard.kit.debug.rmsLevel);
    if (v > max) max = v;
    if (max > 0.02) break;
    await page.waitForTimeout(25);
  }
  return max;
}

async function browserChecks(): Promise<void> {
  console.log('— Browser checks (Playwright + Vite) —');
  const pageUrl = `http://localhost:${VITE_PORT}/host/src/audio/soundboard.html`;
  const readyUrl = `http://localhost:${VITE_PORT}/host/src/audio/soundboard.html`;
  let server: ChildProcess | null = null;
  let alreadyRunning = false;
  try {
    const probe = await fetch(readyUrl, { signal: AbortSignal.timeout(800) });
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
    const ok = await waitForServer(readyUrl, 30_000);
    if (!ok) {
      check(false, `Vite server did not start on :${VITE_PORT}\n${serverLog.slice(-2000)}`);
      return;
    }
  }

  const browser = await chromium.launch({
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required', '--disable-gpu'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const audioWarnings: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error') consoleErrors.push(text);
    if (text.startsWith('[audio]')) audioWarnings.push(`${msg.type()}: ${text}`);
  });

  try {
    const res = await page.goto(pageUrl, { waitUntil: 'load', timeout: 30_000 });
    check(!!res && res.ok(), `soundboard page failed to load: HTTP ${res?.status()}`);

    await page.waitForFunction(() => Boolean((window as any).__soundboard), null, { timeout: 15_000 });

    // -- buttons exist for every sfx + track
    const domCounts = await page.evaluate(() => ({
      sfx: document.querySelectorAll('.sfx-btn[data-sfx]').length,
      tracks: document.querySelectorAll('.track-btn[data-track]').length,
      unlock: Boolean(document.getElementById('unlock')),
      master: Boolean(document.getElementById('master')),
      verify: Boolean(document.getElementById('verify')),
    }));
    check(domCounts.sfx === SFX_NAMES.length, `soundboard: ${domCounts.sfx} sfx buttons, expected ${SFX_NAMES.length}`);
    check(domCounts.tracks === MUSIC_TRACK_IDS.length, `soundboard: ${domCounts.tracks} track buttons, expected ${MUSIC_TRACK_IDS.length}`);
    check(domCounts.unlock && domCounts.master && domCounts.verify, 'soundboard: missing unlock/master/verify controls');

    // -- unlock
    await page.click('#unlock');
    await page.waitForFunction(() => (window as any).__soundboard.kit.debug.contextState === 'running', null, { timeout: 10_000 });
    check(
      await page.evaluate(() => (window as any).__soundboard.kit.debug.contextState === 'running'),
      'browser: AudioContext did not reach "running" state after unlock',
    );

    // -- preload all + decode check
    await page.evaluate(() => (window as any).__soundboard.kit.debug.preloadAll());
    await page.waitForFunction(() => (window as any).__soundboard.kit.debug.sfxLoadSettled, null, { timeout: 20_000 });
    const loadStats = await page.evaluate(() => {
      const d = (window as any).__soundboard.kit.debug;
      return { loaded: d.loadedSfxFiles, total: d.totalSfxFiles, state: d.contextState };
    });
    check(loadStats.loaded === sfxFiles.length, `browser: decoded ${loadStats.loaded}/${sfxFiles.length} sfx files`);
    check(loadStats.loaded === loadStats.total, `browser: debug.loadedSfxFiles ${loadStats.loaded} != total ${loadStats.total}`);

    // -- click every sfx button through the DOM
    const sfxNames = await page.evaluate(() => [...(window as any).__soundboard.sfxNames]);
    for (const name of sfxNames as SfxName[]) {
      await page.click(`.sfx-btn[data-sfx="${name}"]`);
      await page.waitForTimeout(70);
      const ok = await page.evaluate((n) => Boolean(document.querySelector(`.sfx-btn[data-sfx="${n}"]`)), name);
      check(ok, `soundboard: sfx button vanished after click: ${name}`);
    }
    // Direct play() calls with options (volume/rate) to exercise those paths.
    await page.evaluate(() => {
      const kit = (window as any).__soundboard.kit;
      kit.play('jump', { volume: 0.5, rate: 1.2 });
      kit.play('pop', { volume: 0, rate: 1 });
      kit.play('land', { volume: 1.5, rate: 0.6 });
      kit.play('unknown-sfx' as any);
      kit.play('unknown-sfx' as any);
      kit.music('unknown-track' as any);
      kit.music('unknown-track' as any);
    });
    await page.waitForTimeout(120);
    check(
      audioWarnings.filter((w) => w.includes('Unknown sound effect "unknown-sfx"')).length === 1,
      'browser: unknown sfx warning should be logged exactly once',
    );
    check(
      audioWarnings.filter((w) => w.includes('Unknown music track "unknown-track"')).length === 1,
      'browser: unknown track warning should be logged exactly once',
    );

    // -- prove the graph actually produces sound: play one isolated sfx and read master RMS
    // (long settle: the new 3 s avalanche / 2.3 s stampede one-shots must fully decay)
    await page.waitForTimeout(3400);
    const baseRms = await maxRms(page, 120);
    check(baseRms < 0.01, `browser: expected near-silence before sfx, RMS was ${baseRms.toFixed(4)}`);
    await page.click('.sfx-btn[data-sfx="fanfare"]');
    const sfxRms = await maxRms(page, 800);
    check(sfxRms > 0.003, `browser: fanfare produced no audible signal (peak RMS ${sfxRms.toFixed(4)})`);
    notes.push(`Browser: fanfare output peak RMS ${sfxRms.toFixed(3)}`);
    await page.waitForTimeout(1300);

    // -- play every track; confirm engine accepts each and stays active across the crossfade
    const waitForTrack = (id: string) => page.waitForFunction(
      expected => (window as any).__soundboard.kit.debug.activeTrack === expected,
      id, { timeout: 10_000 },
    );
    const trackRms: Record<string, number> = {};
    for (const id of MUSIC_TRACK_IDS) {
      await page.click(`.track-btn[data-track="${id}"]`);
      await waitForTrack(id);
      // Measure only the incoming recording, once the previous cue has stopped.
      await page.waitForTimeout(1100);
      trackRms[id] = await maxRms(page, 700);
      check(trackRms[id] > 0.002, `browser: track "${id}" produced no audible signal (peak RMS ${trackRms[id].toFixed(4)})`);
    }
    notes.push(
      `Browser: track output peak RMS ${MUSIC_TRACK_IDS.map((id) => `${id}=${trackRms[id].toFixed(3)}`).join(' ')}`,
    );
    // Let the last track (podium) run across its crossfade + a bit of its first bar.
    await page.waitForTimeout(500);
    check(
      await page.evaluate(() => (window as any).__soundboard.kit.debug.activeTrack === 'podium'),
      'browser: podium track stopped unexpectedly',
    );
    const activeBtn = await page.evaluate(() => document.querySelector('.track-btn.active')?.getAttribute('data-track'));
    check(activeBtn === 'podium', `browser: active track button is ${String(activeBtn)}, expected podium`);

    // -- stop music, wait out the crossfade and confirm the output goes quiet
    await page.click('#stop-music');
    await page.waitForTimeout(120);
    const afterStop = await page.evaluate(() => {
      const d = (window as any).__soundboard.kit.debug;
      return { active: d.activeTrack, desired: d.desiredTrack };
    });
    check(afterStop.active === null && afterStop.desired === null, `browser: stop music left state ${JSON.stringify(afterStop)}`);
    await page.waitForTimeout(1300);
    const stoppedRms = await maxRms(page, 150);
    check(stoppedRms < 0.01, `browser: audio still loud after stop music + crossfade (RMS ${stoppedRms.toFixed(4)})`);

    // -- re-select music after stop (quick re-toggle)
    await page.click(`.track-btn[data-track="race"]`);
    await waitForTrack('race');
    check(
      await page.evaluate(() => (window as any).__soundboard.kit.debug.activeTrack === 'race'),
      'browser: race track did not start after stop',
    );
    // Crossfade race -> survival -> race quick toggles.
    await page.click(`.track-btn[data-track="survival"]`);
    await page.waitForTimeout(80);
    await page.click(`.track-btn[data-track="race"]`);
    await waitForTrack('race');
    check(
      await page.evaluate(() => (window as any).__soundboard.kit.debug.activeTrack === 'race'),
      'browser: rapid re-select of race failed',
    );

    // Stop while a large recording is still pending. A late decode must not resume playback.
    await page.evaluate(() => {
      const kit = (window as any).__soundboard.kit;
      kit.music('lobby');
      kit.music(null);
    });
    await page.waitForTimeout(1250);
    check(await page.evaluate(() => (window as any).__soundboard.kit.debug.activeTrack === null),
      'browser: stopped music resumed after a pending request');

    // -- master volume slider
    await page.evaluate(() => {
      const el = document.getElementById('master') as HTMLInputElement;
      el.value = '35';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const vol = await page.evaluate(() => ({
      debug: (window as any).__soundboard.kit.debug.masterVolume,
      out: document.getElementById('master-out')?.textContent,
    }));
    check(Math.abs(vol.debug - 0.35) < 0.001, `browser: master volume debug ${vol.debug} != 0.35`);
    check(vol.out === '35%', `browser: master volume label ${String(vol.out)} != 35%`);
    await page.evaluate(() => {
      const el = document.getElementById('master') as HTMLInputElement;
      el.value = '80';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // -- announcer preview cycles every category without repeats
    const cats = await page.evaluate(() => [...(window as any).__soundboard.categories]);
    check(cats.length === ANNOUNCER_CATEGORIES.length, 'browser: announcer categories mismatch');
    for (const cat of cats as AnnouncerCategory[]) {
      await page.selectOption('#ann-category', cat);
      let prev = await page.evaluate(() => (window as any).__soundboard.lastAnnouncerLine());
      check(prev.length > 0 && !/[{}]/.test(prev), `browser: announcer line invalid for ${cat}: ${prev}`);
      for (let i = 0; i < 12; i++) {
        await page.click('#ann-next');
        const line = await page.evaluate(() => (window as any).__soundboard.lastAnnouncerLine());
        check(line !== prev, `browser: announcer immediate repeat for ${cat}: ${line}`);
        check(!/[{}]/.test(line), `browser: announcer unresolved placeholder for ${cat}: ${line}`);
        prev = line;
      }
    }

    // -- in-page verify action
    const verifyRes = await page.evaluate(() => (window as any).__soundboard.verifyAssets());
    check(verifyRes.ok === true, `browser: verifyAssets() failed: ${verifyRes.summary}`);
    check(verifyRes.files.length === sfxFiles.length && verifyRes.files.every((f: any) => f.ok), 'browser: verifyAssets file results not all ok');
    await page.click('#verify');
    await page.waitForFunction(() => Boolean(document.querySelector('#verify-out .good')), null, { timeout: 15_000 });
    await page.waitForTimeout(150);

    // -- screenshot (top of the page showing the unlocked state)
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(100);
    const shotPath = fileURLToPath(new URL('./soundboard-screenshot.png', import.meta.url));
    await page.screenshot({ path: shotPath, fullPage: true });
    notes.push(`Screenshot: ${shotPath}`);

    check(pageErrors.length === 0, `browser page errors: ${pageErrors.join(' | ')}`);
    check(consoleErrors.length === 0, `browser console errors: ${consoleErrors.join(' | ')}`);
    const unexpectedWarnings = audioWarnings.filter((w) => !w.includes('Unknown sound effect') && !w.includes('Unknown music track'));
    check(unexpectedWarnings.length === 0, `unexpected [audio] warnings: ${unexpectedWarnings.join(' | ')}`);
  } finally {
    await browser.close().catch(() => undefined);
    if (server && !keepOpen) {
      server.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 200));
      if (!server.killed) server.kill('SIGKILL');
    } else if (server && keepOpen) {
      console.log(`Vite server left running at ${pageUrl} (pid ${server.pid})`);
    }
  }
}

if (runBrowser) {
  await browserChecks().catch((err) => {
    failures.push(`browser check crashed: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  });
} else {
  console.log('— Browser checks skipped (--no-browser) —');
}

// ============================================================ summary

console.log('');
for (const n of notes) console.log(`  • ${n}`);
console.log(`  • ${checks} checks run`);
if (failures.length > 0) {
  console.error(`\n❌ ${failures.length} check(s) failed:`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('\n✅ Audio checks passed.');
