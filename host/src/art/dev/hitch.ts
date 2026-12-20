// Logs long frames and every shader program compiled mid-game (name + cache key).
//   VITE_PORT=5184 npx tsx host/src/art/dev/hitch.ts
import { chromium } from 'playwright';
const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=default', ] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto(`http://localhost:5184/tv.html?round=sandbox&bots=12&seed=1&offline=1&kb=0`);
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
    if (p !== progs) log.push('NEW ' + g.renderer.info.programs.slice(progs).map((x) => x.name + ':' + (x.cacheKey || '').slice(0, 60)).join(' | '));
    if (now - last > 40 || p !== progs) log.push('t=' + ((now - t0) / 1000).toFixed(2) + ' dt=' + (now - last).toFixed(0) + 'ms programs ' + progs + '->' + p + ' phase=' + g.phase());
    progs = p;
    last = now;
    requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
})()`);
await page.waitForTimeout(25000);
console.log((await page.evaluate(() => (window as any).__hitch)).join('\n'));
await browser.close();
