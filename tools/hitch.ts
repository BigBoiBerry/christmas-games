// Logs long frames and every shader program compiled mid-game, on the real GPU.
//   VITE_PORT=5250 npx tsx tools/hitch.ts --round snowball-slope --bots 12 --secs 25 [--show]
import { chromium } from 'playwright';

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d);
const port = process.env.VITE_PORT ?? '5180';
const q = new URLSearchParams({ bots: arg('bots', '12'), seed: '1', offline: '1', kb: '0' });
if (argv.includes('--round')) q.set('round', arg('round', 'snowball-slope'));
if (argv.includes('--show')) q.set('autostart', '1');
const browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=default'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('console', (m) => m.type() === 'error' && console.log('[error]', m.text()));
await page.addInitScript('window.__name = (f) => f;');
await page.goto(`http://localhost:${port}/tv.html?${q}`);
await page.waitForFunction(() => (window as any).__game?.ready === true, null, { timeout: 120000 });
await page.evaluate(`(() => {
  const g = window.__game;
  const log = (window.__hitch = []);
  let last = performance.now();
  let progs = g.renderer.info.programs.length;
  const t0 = performance.now();
  const f = () => {
    const now = performance.now();
    const p = g.renderer.info.programs.length;
    if (p !== progs) log.push('NEW ' + g.renderer.info.programs.slice(progs).map((x) => x.name + ':' + (x.cacheKey || '').slice(0, ${Number(arg('key', '60'))})).join(' | '));
    if (now - last > 40 || p !== progs) log.push('t=' + ((now - t0) / 1000).toFixed(2) + ' dt=' + (now - last).toFixed(0) + 'ms programs ' + progs + '->' + p + ' phase=' + g.phase());
    progs = p;
    last = now;
    requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
})()`);
await page.waitForTimeout(Number(arg('secs', '25')) * 1000);
console.log((await page.evaluate(() => (window as any).__hitch)).join('\n') || 'no hitches > 40 ms');
await browser.close();
