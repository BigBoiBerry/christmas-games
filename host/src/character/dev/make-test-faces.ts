// Rasterise the hand-drawn SVG test faces to 512² transparent PNGs (the avatar target format).
//   npx tsx host/src/character/dev/make-test-faces.ts
import { chromium } from 'playwright';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dir = resolve(import.meta.dirname, '../../../../assets/characters/test-faces');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
for (const f of readdirSync(dir).filter((f) => f.endsWith('.svg'))) {
  const svg = readFileSync(join(dir, f), 'utf8');
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: 512, height: 512 } });
  writeFileSync(join(dir, f.replace('.svg', '.png')), png);
  console.log('wrote', f.replace('.svg', '.png'));
}
await browser.close();
