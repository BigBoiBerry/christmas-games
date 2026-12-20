// Debug helper: run a round headless and log player state over time.
//   npx tsx tools/probe.ts --round sandbox --bots 8 --secs 40 [--every 1] [--query ...]
import { chromium } from 'playwright';

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : d;
};
const port = Number(process.env.VITE_PORT ?? 5180);
const q = new URLSearchParams({ round: arg('round', 'sandbox'), bots: arg('bots', '8'), seed: arg('seed', '1'), offline: '1', shot: '1', kb: '0' });
for (const [k, v] of new URLSearchParams(arg('query', ''))) q.set(k, v);
const secs = Number(arg('secs', '40'));
const every = Number(arg('every', '1'));

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.log(`[${m.type()}]`, m.text()));
await page.goto(`http://localhost:${port}/tv.html?${q}`);
await page.waitForFunction(() => !!(window as any).__game?.ready, undefined, { timeout: 120000 });
for (let t = 0; t < secs; t += every) {
  await page.evaluate((dt) => (window as any).__game.advance(dt, false), every);
  const rows = await page.evaluate(() => {
    const g = (window as any).__game;
    const rt = g.director.runtime;
    if (!rt) return [];
    return rt.players.map((p: any) => `${p.profile.name.padEnd(9)} ${p.status.slice(0, 4)} ${p.motor.padEnd(10)} pos(${p.position.x.toFixed(1)},${p.position.y.toFixed(1)},${p.position.z.toFixed(1)}) v(${p.velocity.x.toFixed(1)},${p.velocity.y.toFixed(1)},${p.velocity.z.toFixed(1)}) g=${p.grounded ? 1 : 0} in=${JSON.stringify(p.input).replace(/"|move|:/g, '').slice(0, 60)}`);
  });
  console.log(`--- t=${(t + every).toFixed(1)} phase=${await page.evaluate(() => (window as any).__game.phase())}`);
  for (const r of rows) console.log(r);
}
await browser.close();
