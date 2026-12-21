// Headless screenshots + quick FPS benchmark of tv.html.
//
//   npx tsx tools/shot.ts --round sandbox --bots 8 --t 2,6,12 [--query "quality=high&stats=1"] [--size 1920x1080]
//   npx tsx tools/shot.ts --show --bots 6                 # full show: lobby, intro, play, results, standings, podium
//   npx tsx tools/shot.ts --round sandbox --bots 12 --bench 10 [--gpu] [--headed]
//   --eval "<js>" [--evalAt <t>]: run JS in the page (e.g. force a finish) after the screenshot at time t
//   --metrics: after each screenshot print framing numbers (pack height as % of screen, head size in px)
//   --online: connect to the server (e.g. tools/mock-server.ts) instead of ?offline=1
//
// Uses a running Vite on VITE_PORT (default 5180) or starts one. Deterministic: the page runs with
// ?shot=1 and time is advanced with window.__game.advance(sec), so slow software GL doesn't matter.
// PNGs go to tools/out/.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';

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

/** Kills the whole vite process group (vite + esbuild + workers), escalating to SIGKILL.
 *  Resolves once the child is gone (or shortly after SIGKILL). */
async function killTree(child: ChildProcess, timeoutMs = 5000): Promise<void> {
  const pid = child.pid;
  if (pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise<void>((r) => child.once('exit', () => r()));
  const kill = (sig: NodeJS.Signals) => {
    try {
      process.kill(-pid, sig); // negative pid = the whole process group
    } catch { /* group already gone */ }
    try {
      child.kill(sig);
    } catch { /* child already gone */ }
  };
  kill('SIGTERM');
  const grace = new Promise<'timeout'>((r) => {
    const t = setTimeout(() => r('timeout'), timeoutMs);
    t.unref();
  });
  if ((await Promise.race([exited.then(() => 'exit' as const), grace])) === 'exit') return;
  kill('SIGKILL');
  await Promise.race([exited, new Promise((r) => {
    const t = setTimeout(r, 1000);
    t.unref();
  })]);
}

async function ensureVite(): Promise<ChildProcess | null> {
  if (await up()) return null;
  console.log(`starting vite on :${port}…`);
  const child = spawn(process.execPath, [resolve(import.meta.dirname, '../node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort'], {
    cwd: resolve(import.meta.dirname, '..'),
    env: { ...process.env, VITE_PORT: String(port) },
    // 'pipe' stdio would leave handles in this process that vite's grandchildren
    // (esbuild service) inherit — they keep our event loop alive after vite dies.
    // 'inherit' = no pipes to leak. detached: vite leads its own process group,
    // so killTree(-pid) reaches everything it spawned.
    stdio: 'inherit',
    detached: true,
  });
  // Last-resort synchronous cleanup on any process exit (incl. SIGINT/SIGTERM, which
  // don't propagate to a detached child). killTree() is async, 'exit' must be sync.
  process.once('exit', () => {
    if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
    }
  });
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await up()) return child;
  }
  await killTree(child);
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

// Everything we spawn, for cleanup from any path (success, failure, signal).
let browser: Browser | null = null;
let vite: ChildProcess | null = null;
let cleanupRun: Promise<void> | null = null;

/** Best-effort, idempotent teardown: close Playwright, then kill the vite tree. */
function cleanup(): Promise<void> {
  cleanupRun ??= (async () => {
    try {
      // browser.close() can hang if Chromium is wedged; don't take the exit down with it.
      await Promise.race([
        browser?.close(),
        new Promise((r) => {
          const t = setTimeout(r, 10_000);
          t.unref();
        }),
      ]);
    } catch { /* browser already gone */ }
    if (vite) await killTree(vite);
  })();
  return cleanupRun;
}

async function main() {
  vite = await ensureVite();
  try {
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
    browser = await chromium.launch({ channel: args.gpu ? 'chrome' : undefined, headless: !args.headed, args: glArgs });
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    page.on('pageerror', (e) => console.error('[pageerror]', e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning' || args.verbose) console.log(`[${m.type()}]`, m.text());
    });
    await page.addInitScript('window.__name = (f) => f;'); // tsx keepNames helper used inside evaluate()
    console.log('open', url);
    await page.goto(url);
    await waitReady(page);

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
        if (args.eval && t === Number(args.evalAt ?? times[0])) {
          await page.evaluate(`(() => { ${args.eval} })()`);
        }
        if (args.metrics) console.log(`  t=${t} framing`, JSON.stringify(await page.evaluate(framingMetrics)));
      }
    }
  } finally {
    // Close the browser and kill the vite tree even when an error is thrown mid-run.
    await cleanup();
  }
}

/** Runs in the page: how big the pack and the heads are on screen. */
function framingMetrics() {
  const g = (window as unknown as { __game: { roster: { players: any[] }; camera: { camera: any } } }).__game;
  const cam = g.camera.camera;
  const H = (window as any).innerHeight as number;
  const W = (window as any).innerWidth as number;
  const rows: { head: number; top: number; bottom: number; x: number; id: string; progress: number }[] = [];
  for (const p of g.roster.players) {
    const o = p.visual?.object;
    if (!o || !o.visible || !o.parent || p.hidden || !p.active) continue;
    const feet = o.position.clone().project(cam);
    const headC = o.position.clone().setY(o.position.y + 1.45).project(cam);
    const headTop = o.position.clone().setY(o.position.y + 1.9).project(cam);
    const right = cam.position.clone().set(1, 0, 0).applyQuaternion(cam.quaternion);
    const edge = o.position.clone().setY(o.position.y + 1.45).addScaledVector(right, 0.35).project(cam);
    const px = (a: number) => (a * 0.5 + 0.5);
    rows.push({
      id: p.id,
      progress: p.progress ?? 0,
      head: Math.abs(edge.x - headC.x) * 0.5 * W * 2,
      top: (1 - px(headTop.y)) * 100,
      bottom: (1 - px(feet.y)) * 100,
      x: px(headC.x) * 100,
    });
  }
  if (!rows.length) return { players: 0 };
  const inFrame = rows.filter((r) => r.x >= 0 && r.x <= 100 && r.bottom > 0 && r.top < 100);
  const lead = [...rows].sort((a, b) => b.progress - a.progress).slice(0, Math.max(3, Math.ceil(rows.length * 0.6)));
  const box = (rs: typeof rows) => ({ top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) });
  const lb = box(lead);
  const heads = inFrame.map((r) => r.head).sort((a, b) => a - b);
  return {
    players: rows.length,
    zoom: +((g.camera as any).zoom ?? 0).toFixed(2),
    dist: +cam.position.distanceTo((g.camera as any).focus).toFixed(1),
    inFrame: inFrame.length,
    leadPackTopPct: Math.round(lb.top),
    leadPackBottomPct: Math.round(lb.bottom),
    leadPackHeightPct: Math.round(lb.bottom - lb.top),
    headPxMedian: Math.round(heads[Math.floor(heads.length / 2)] ?? 0),
    headPxMin: Math.round(heads[0] ?? 0),
  };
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

// Signals must not orphan the browser or the detached vite group: default signal
// death skips 'exit' handlers and this async cleanup. Clean up, then exit via
// process.exit() so the synchronous 'exit' handler below still runs.
for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143]] as const) {
  process.on(sig, () => {
    void cleanup().finally(() => process.exit(code));
  });
}

// Explicit exit codes: cleanup is finished by now, and any stray handle
// (keep-alive socket, inherited pipe) must not keep the process alive.
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
