import { chromium } from 'playwright';
const base = `http://localhost:${process.env.VITE_PORT}`;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto(`${base}/tv.html?round=lighthouse-skerries&bots=8&seed=1&offline=1&shot=1&kb=0`);
await page.waitForFunction(() => !!(window as any).__game?.ready, undefined, { timeout: 180000 });
await page.evaluate(() => (window as any).__game.advance(8));
const black = async () => {
  await page.evaluate(() => (window as any).__game.advance(0));
  const buf = await page.screenshot({ clip: { x: 0, y: 200, width: 1000, height: 400 } });
  const { PNG } = await import('pngjs').catch(() => ({ PNG: null as any }));
  if (!PNG) return buf.length;
  const png = PNG.sync.read(buf); let n = 0;
  for (let i = 0; i < png.data.length; i += 4) if (png.data[i] + png.data[i + 1] + png.data[i + 2] === 0) n++;
  return n / (png.data.length / 4);
};
console.log('base', await black());
const names: string[] = await page.evaluate(() => {
  const g = (window as any).__game; const rt = g.director.runtime;
  (window as any).__objs = [];
  rt.scene.traverse((o: any) => { if (o.isMesh || o.isSprite || o.isPoints || o.isLine) (window as any).__objs.push(o); });
  return (window as any).__objs.map((o: any, i: number) => `${i}:${o.type}:${o.name}:${o.material?.type}`);
});
console.log('n objs', names.length);
// bisect: hide halves
let cand = names.map((_, i) => i);
while (cand.length > 1) {
  const half = cand.slice(0, Math.ceil(cand.length / 2));
  await page.evaluate((h) => { const o = (window as any).__objs; o.forEach((x: any) => (x.__v ??= x.visible)); h.forEach((i: number) => (o[i].visible = false)); }, half);
  const f = await black();
  await page.evaluate(() => (window as any).__objs.forEach((x: any) => (x.visible = x.__v)));
  console.log('hide', half.length, '->', f);
  cand = (typeof f === 'number' && f < 0.3) ? half : cand.slice(half.length);
}
console.log('culprit', names[cand[0]]);
await b.close();
