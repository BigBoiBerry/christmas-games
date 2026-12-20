// Uncapped GPU benchmark (vsync off) to see real frame-time headroom on this laptop's iGPU.
//   VITE_PORT=5184 npx tsx host/src/art/dev/bench.ts [--url "tv.html?round=sandbox&bots=12&offline=1&kb=0"] [--secs 8] [--quality medium]
import { chromium } from 'playwright';

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const port = Number(process.env.VITE_PORT ?? 5184);
const quality = arg('quality', 'medium');
const path = arg('url', `tv.html?round=sandbox&bots=12&seed=1&offline=1&kb=0&stats=1&quality=${quality}`);
const secs = Number(arg('secs', '8'));
const browser = await chromium.launch({
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=default', '--disable-gpu-vsync', '--disable-frame-rate-limit'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${port}/${path}`);
const gpu = await page.evaluate(() => {
  const c = document.createElement('canvas').getContext('webgl2');
  const ext = c?.getExtension('WEBGL_debug_renderer_info');
  return ext ? c!.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
});
console.log('GPU:', gpu);
const isTv = path.startsWith('tv.html');
if (isTv) {
  await page.waitForFunction(() => (window as any).__game?.ready === true, null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  await page.evaluate(() => (window as any).__game.startBench());
  await page.waitForTimeout(secs * 1000);
  console.log(JSON.stringify(await page.evaluate(() => (window as any).__game.endBench()), null, 2));
} else {
  await page.waitForTimeout(4000 + secs * 1000);
  console.log(await page.evaluate(() => document.getElementById('stats')?.textContent));
}
await browser.close();
