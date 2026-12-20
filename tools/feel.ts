// Measures the real movement numbers (speed, accel, jump height/reach, dive distance) by driving
// keyboard player 1 in the sandbox headlessly.   npx tsx tools/feel.ts
import { chromium, type Page } from 'playwright';

const port = Number(process.env.VITE_PORT ?? 5180);
type V = { x: number; y: number; z: number };

async function main() {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));
  await page.goto(`http://localhost:${port}/tv.html?round=sandbox&bots=0&offline=1&shot=1&seed=1`);
  await page.waitForFunction(() => !!(window as any).__game?.ready, undefined, { timeout: 120000 });
  // Skip to playing.
  for (let i = 0; i < 40 && (await phase(page)) !== 'playing'; i++) await adv(page, 0.25);

  const pos = () => page.evaluate(() => {
    const p = (window as any).__game.roster.get('kb1');
    return { x: p.position.x, y: p.position.y, z: p.position.z, vx: p.velocity.x, vy: p.velocity.y, vz: p.velocity.z, motor: p.motor, g: p.grounded };
  });
  const tp = (v: V) => page.evaluate((v) => (window as any).__game.roster.get('kb1').teleport(v, 0), v);

  // 1) Acceleration to full speed (flat start pad).
  await tp({ x: 0, y: 0.05, z: 2 });
  await adv(page, 0.5);
  await page.keyboard.down('KeyW');
  let t = 0;
  let t90 = -1;
  for (; t < 1; t += 1 / 60) {
    await adv(page, 1 / 60);
    const s = await pos();
    if (t90 < 0 && Math.hypot(s.vx, s.vz) >= 0.9 * 7) t90 = t + 1 / 60;
  }
  const run = await pos();
  await page.keyboard.up('KeyW');
  let stopT = 0;
  for (; stopT < 1; stopT += 1 / 60) {
    await adv(page, 1 / 60);
    const s = await pos();
    if (Math.hypot(s.vx, s.vz) < 0.2) break;
  }
  console.log(`run speed ${Math.hypot(run.vx, run.vz).toFixed(2)} m/s, 0→90% in ${(t90 * 1000).toFixed(0)} ms, stop in ${(stopT * 1000).toFixed(0)} ms`);

  // 2) Jump height: full hold vs tap.
  for (const hold of [1.0, 0.05]) {
    await tp({ x: 0, y: 0.05, z: 2 });
    await adv(page, 0.4);
    const y0 = (await pos()).y;
    await page.keyboard.down('Space');
    let apex = y0;
    let air = 0;
    for (let i = 0; i < 120; i++) {
      await adv(page, 1 / 60);
      if (i * (1 / 60) >= hold) await page.keyboard.up('Space');
      const s = await pos();
      apex = Math.max(apex, s.y);
      if (i > 3 && s.g) {
        air = (i + 1) / 60;
        break;
      }
    }
    await page.keyboard.up('Space');
    console.log(`jump (${hold >= 1 ? 'hold' : 'tap'}): apex ${(apex - y0).toFixed(2)} m, airtime ${air.toFixed(2)} s`);
  }

  // 3) Running jump reach.
  await tp({ x: 0, y: 0.05, z: 3.5 });
  await adv(page, 0.3);
  await page.keyboard.down('KeyW');
  await adv(page, 0.5);
  const j0 = await pos();
  await page.keyboard.down('Space');
  let j1 = j0;
  for (let i = 0; i < 120; i++) {
    await adv(page, 1 / 60);
    const s = await pos();
    if (i > 3 && s.g) {
      j1 = s;
      break;
    }
  }
  await page.keyboard.up('Space');
  await page.keyboard.up('KeyW');
  console.log(`running jump reach ${Math.hypot(j1.x - j0.x, j1.z - j0.z).toFixed(2)} m`);

  // 4) Dive distance from a run (until recovered).
  await adv(page, 0.6);
  await tp({ x: 0, y: 0.05, z: 3.5 });
  await adv(page, 0.3);
  await page.keyboard.down('KeyW');
  await adv(page, 0.5);
  await page.keyboard.up('KeyW');
  const d0 = await pos();
  await page.keyboard.down('ShiftLeft');
  await adv(page, 1 / 60);
  await page.keyboard.up('ShiftLeft');
  let land: V | null = null;
  let d1 = d0;
  let dt = 0;
  for (let i = 0; i < 180; i++) {
    await adv(page, 1 / 60);
    const s = await pos();
    if (!land && i > 3 && s.g) land = s;
    if (i > 3 && s.motor !== 'diving' && s.motor !== 'air') {
      d1 = s;
      dt = (i + 1) / 60;
      break;
    }
  }
  console.log(
    `dive: airborne ${land ? Math.hypot(land.x - d0.x, land.z - d0.z).toFixed(2) : '?'} m, total ${Math.hypot(d1.x - d0.x, d1.z - d0.z).toFixed(2)} m until get-up (${dt.toFixed(2)} s)`,
  );
  await browser.close();
}

const adv = (page: Page, s: number) => page.evaluate((s) => (window as any).__game.advance(s, false), s);
const phase = (page: Page) => page.evaluate(() => (window as any).__game.phase());

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
