// Screenshots of the art gallery for every preset → tools/out/art-<preset>[-<cam>].png
//   VITE_PORT=5184 npx tsx host/src/art/dev/gallery-shots.ts [--presets a,b] [--cams front,wide] [--quality medium] [--t 2] [--gpu]
// Needs a running Vite (npm run dev, or npx vite --port $VITE_PORT).
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const port = Number(process.env.VITE_PORT ?? 5184);
const presets = arg('presets', 'lobby,snowy-day,workshop,frozen-lake-dusk,village-night,starry-night,fjord-dock,mountain-farm').split(',');
const cams = arg('cams', 'front').split(',');
const quality = arg('quality', 'medium');
const t = arg('t', '2');
const extra = arg('query', '');
const gpu = process.argv.includes('--gpu');
const out = resolve(import.meta.dirname, '../../../../tools/out');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: gpu ? ['--enable-gpu', '--use-angle=gl', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') console.log(`[page ${m.type()}]`, m.text());
});
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
for (const p of presets)
  for (const c of cams) {
    const url = `http://localhost:${port}/host/src/art/gallery.html?preset=${p}&cam=${c}&quality=${quality}&t=${t}&hud=0${extra ? `&${extra}` : ''}`;
    await page.goto(url);
    await page.waitForFunction(() => (window as unknown as { __galleryReady?: boolean }).__galleryReady === true, null, { timeout: 180000 });
    const stats = await page.evaluate(() => (window as unknown as { __galleryStats?: unknown }).__galleryStats);
    const file = resolve(out, `art-${p}${c === 'front' ? '' : `-${c}`}.png`);
    await page.screenshot({ path: file });
    console.log('saved', file, JSON.stringify(stats));
  }
await browser.close();
