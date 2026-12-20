// Headless screenshots of the character showcase (software WebGL via SwiftShader).
//   npx tsx host/src/character/dev/shoot.ts [name=query ...]
// Without args it shoots the default set. Output: tools/out/character-<name>.png
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../../..');
const out = resolve(root, 'tools/out');
mkdirSync(out, { recursive: true });
const port = Number(process.env.VITE_PORT ?? 5183);

const DEFAULT: Record<string, string> = {
  lineup: 'anim=idle&cam=three&t=1.2',
  front: 'anim=idle&cam=front&t=1.5',
  back: 'anim=run&cam=front&yaw=180&t=1.4',
  side: 'anim=run&cam=front&yaw=90&n=6&t=1.3',
  close: 'anim=idle&cam=close&n=3&t=1.0',
  hero: 'anim=idle&cam=hero&n=1&t=1.0',
  tv: 'anim=circle&cam=tv&t=2.0',
  jump: 'anim=jump&cam=three&n=6&t=0.35',
  fall: 'anim=fall&cam=three&n=6&t=0.6',
  dive: 'anim=dive&cam=front&yaw=90&n=6&t=0.5',
  tumble: 'anim=tumble&cam=three&n=6&t=0.6',
  getup: 'anim=getup&cam=front&yaw=60&n=6&t=0.45',
  carry: 'anim=carry&cam=three&n=6&t=1.0',
  grab: 'anim=grab&cam=three&n=6&t=1.0',
  finished: 'anim=finished&cam=three&n=6&t=0.8',
  ghost: 'anim=eliminated&cam=three&n=6&t=2.5',
  deco: 'anim=idle&cam=three&n=6&deco=all&t=1.5',
  fallback: 'anim=idle&cam=close&n=3&faces=fallback&t=1.0',
  'emote-wave': 'anim=idle&emote=wave&cam=three&n=6&t=1.0',
  'emote-dance': 'anim=idle&emote=dance&cam=three&n=6&t=1.6',
  'emote-laugh': 'anim=idle&emote=laugh&cam=three&n=6&t=0.8',
  'emote-cry': 'anim=idle&emote=cry&cam=three&n=6&t=1.0',
  'emote-celebrate': 'anim=idle&emote=celebrate&cam=three&n=6&t=0.95',
  'emote-sad': 'anim=idle&emote=sad&cam=three&n=6&t=1.4',
  'emote-taunt': 'anim=idle&emote=taunt&cam=three&n=6&t=1.2',
  'emote-close-wave': 'anim=idle&emote=wave&cam=close&n=3&t=1.0',
  'emote-close-dance': 'anim=idle&emote=dance&cam=close&n=3&t=1.6',
  'tumble-close': 'anim=tumble&cam=close&n=3&yaw=50&t=0.3',
  'getup-close': 'anim=tumble&cam=close&n=3&yaw=50&t=1.45',
  'dive-close': 'anim=dive&cam=close&n=3&yaw=60&t=0.75',
  'run-close': 'anim=run&cam=close&n=3&yaw=70&t=1.08',
  'finished-close': 'anim=finished&cam=close&n=3&t=1.3',
  pop: 'anim=idle&cam=close&n=3&faces=fallback&swap=0.5&t=0.62',
  glb: 'anim=idle&cam=close&n=3&faces=glb&t=1.0',
  low: 'anim=idle&cam=close&n=3&quality=low&t=1.0',
  'deco-close': 'anim=idle&cam=close&n=3&deco=all&t=1.5',
};

const args = process.argv.slice(2);
const shots: Record<string, string> = {};
if (args.length === 0) Object.assign(shots, DEFAULT);
for (const a of args) {
  const i = a.indexOf('=');
  if (i < 0) shots[a] = DEFAULT[a];
  else shots[a.slice(0, i)] = a.slice(i + 1);
}

const server = await createServer({ root, configFile: resolve(root, 'vite.config.ts'), server: { port, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') console.log(`  [${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
try {
  for (const [name, query] of Object.entries(shots)) {
    const t0 = Date.now();
    await page.goto(`http://127.0.0.1:${port}/host/src/character/showcase.html?hud=0&${query}`);
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true, null, { timeout: 120000 });
    const stats = await page.evaluate(() => (window as unknown as { __stats?: unknown }).__stats);
    const png = await page.screenshot();
    const file = resolve(out, `character-${name}.png`);
    writeFileSync(file, png);
    console.log(`${name}: ${file} (${Date.now() - t0} ms) ${JSON.stringify(stats)}`);
  }
} finally {
  await browser.close();
  await server.close();
}
