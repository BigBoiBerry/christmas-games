import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto(`http://localhost:5196/tv.html?round=lighthouse-skerries&bots=8&seed=1&offline=1&shot=1&kb=0`);
await page.waitForFunction(() => !!(window as any).__game?.ready, undefined, { timeout: 180000 });
await page.evaluate(() => (window as any).__game.advance(8));
console.log(await page.evaluate(() => {
  const rt = (window as any).__game.director.runtime; const objs: any[] = [];
  rt.scene.traverse((o: any) => { if (o.isMesh || o.isSprite || o.isPoints || o.isLine) objs.push(o); });
  const o = objs[57]; const chain = []; let p = o; while (p) { chain.push(`${p.type}:${p.name}`); p = p.parent; }
  const m = o.material; const g = o.geometry;
  const pos = g.attributes.position.array; let nan = 0; for (const v of pos) if (!Number.isFinite(v)) nan++;
  const nrm = g.attributes.normal?.array; let nn = 0; if (nrm) for (const v of nrm) if (!Number.isFinite(v)) nn++;
  let zeroN = 0; if (nrm) for (let i = 0; i < nrm.length; i += 3) if (nrm[i] === 0 && nrm[i+1] === 0 && nrm[i+2] === 0) zeroN++;
  return JSON.stringify({ chain, attrs: Object.keys(g.attributes), count: g.attributes.position.count, nan, nn, zeroN, mat: { color: m.color?.getHexString(), map: !!m.map, emissive: m.emissive?.getHexString(), ei: m.emissiveIntensity, vc: m.vertexColors, rough: m.roughness, metal: m.metalness, transparent: m.transparent, side: m.side, normalMap: !!m.normalMap }, pos: o.getWorldPosition(new o.position.constructor()).toArray(), scale: o.scale.toArray(), visible: o.visible });
}));
await b.close();
