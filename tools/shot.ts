// Headless screenshots + quick FPS benchmark of tv.html.
//
//   npx tsx tools/shot.ts --round sandbox --bots 8 --t 2,6,12 [--query "quality=high&stats=1"] [--size 1920x1080]
//   npx tsx tools/shot.ts --show --bots 6                 # full show: lobby, intro, play, results, standings, podium
//   npx tsx tools/shot.ts --round sandbox --bots 12 --bench 10 [--gpu] [--headed]
//   --online: connect to the server (e.g. tools/mock-server.ts) instead of ?offline=1
//
// Uses a running Vite on VITE_PORT (default 5180) or starts one. Deterministic: the page runs with
// ?shot=1 and time is advanced with window.__game.advance(sec), so slow software GL doesn't matter.
// PNGs go to tools/out/.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Page } from 'playwright';

type Args = Record<string, string | boolean>;
function parseArgs(argv: string[]): Args {
  const out: Args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const port = Number(process.env.VITE_PORT ?? args.port ?? 5180);
const base = `http://localhost:${port}`;
const outDir = resolve(import.meta.dirname, 'out');
mkdirSync(outDir, { recursive: true });

async function up(): Promise<boolean> {
  try {
    const r = await fetch(`${base}/tv.html`);
    return r.ok;
  } catch {
    return false;
  }
}

async function ensureVite(): Promise<ChildProcess | null> {
  if (await up()) return null;
  console.log(`starting vite on :${port}…`);
  const child = spawn(process.execPath, [resolve(import.meta.dirname, '../node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort'], {
    cwd: resolve(import.meta.dirname, '..'),
    env: { ...process.env, VITE_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr?.on('data', (d) => process.stderr.write(d));
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await up()) return child;
  }
  child.kill();
  throw new Error('vite did not start');
}

type GameApi = {
  ready: boolean;
  advance(sec: number, draw?: boolean): Promise<void>;
  phase(): string;
  simTime(): number;
  stats(): unknown;
  startBench(): void;
  endBench(): unknown;
  info(): unknown;
};
declare const window: { __game?: GameApi };

async function waitReady(page: Page) {
  await page.waitForFunction(() => !!window.__game?.ready, undefined, { timeout: 180_000, polling: 250 });
}

async function main() {
  const vite = await ensureVite();
  const [w, h] = String(args.size ?? '1920x1080').split('x').map(Number);
  const bench = args.bench ? Number(args.bench) : 0;
  const q = new URLSearchParams();
  if (args.round) q.set('round', String(args.round));
  q.set('bots', String(args.bots ?? (args.round ? 8 : 6)));
  q.set('seed', String(args.seed ?? 1));
  if (!args.online) q.set('offline', '1');
  if (!bench) q.set('shot', '1');
  if (!args.kb) q.set('kb', '0');
  if (args.show) q.set('autostart', '1');
  if (args.query) for (const [k, v] of new URLSearchParams(String(args.query))) q.set(k, v);
  const url = `${base}/tv.html?${q}`;
  const name = String(args.name ?? (args.show ? 'show' : (args.round ?? 'tv')));

  const glArgs = args.gpu
    ? ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=default']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  const browser = await chromium.launch({ channel: args.gpu ? 'chrome' : undefined, headless: !args.headed, args: glArgs });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning' || args.verbose) console.log(`[${m.type()}]`, m.text());
  });
  console.log('open', url);
  await page.goto(url);
  await waitReady(page);

  try {
    if (bench) {
      const device = await page.evaluate(() => {
        const gl = document.querySelector('canvas')!.getContext('webgl2')!;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) as string : 'unknown';
      });
      console.log('renderer', device);
      if (args.gpu && /swiftshader|llvmpipe|software|unknown/i.test(device)) throw new Error('No hardware WebGL renderer');
      await page.waitForFunction(() => window.__game!.phase() === 'playing' || !location.search.includes('round='));
      await page.waitForTimeout(1000);
      await page.evaluate(() => window.__game!.startBench());
      await page.waitForTimeout(bench * 1000);
      const res = await page.evaluate(() => ({ bench: window.__game!.endBench(), info: window.__game!.info() }));
      console.log(JSON.stringify(res, null, 2));
      await page.screenshot({ path: resolve(outDir, `${name}-bench.png`) });
    } else if (args.show) {
      await runShow(page, name);
    } else {
      const times = String(args.t ?? '2,6,12').split(',').map(Number);
      let prev = 0;
      for (const t of times) {
        await page.evaluate((dt) => window.__game!.advance(dt), t - prev);
        prev = t;
        const file = resolve(outDir, `${name}-t${t}.png`);
        await page.screenshot({ path: file, animations: 'disabled' });
        console.log('saved', file);
      }
    }
  } finally {
    await browser.close();
    vite?.kill();
  }
}

/** Full show: screenshot each phase once (first round only), through to the podium. */
async function runShow(page: Page, name: string) {
  const settle: Record<string, number> = {
    lobby: 2.5,
    'round-intro': 2.5,
    countdown: 1.2,
    playing: 10,
    'round-results': 2.5,
    standings: 2.5,
    'final-podium': 4,
  };
  const taken = new Set<string>();
  let last = '';
  let phaseStart = 0;
  let sim = 0;
  const all = !!args.all;
  let round = 0;
  while (sim < 2400) {
    const phase = await page.evaluate(() => window.__game!.phase());
    if (phase !== last) {
      if (phase === 'round-intro') round++;
      last = phase;
      phaseStart = sim;
      console.log(`t=${sim.toFixed(1)} → ${phase}${phase === 'round-intro' ? ` (round ${round})` : ''}`);
    }
    const key = all ? `${phase}-${round}` : phase;
    if (!taken.has(key) && sim - phaseStart >= settle[phase]) {
      taken.add(key);
      await page.evaluate(() => window.__game!.advance(0, true));
      const file = resolve(outDir, `${name}-${key}.png`);
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log('saved', file);
      if (phase === 'final-podium') return;
    }
    await page.evaluate(() => window.__game!.advance(0.5, false));
    sim += 0.5;
  }
  console.warn('show did not reach the podium in time');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
