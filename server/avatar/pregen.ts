import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { normalisePhoto, renderAvatar } from './image';
import { draw, saveAssets } from './index';
import { contactSheet, manifests, presetId, readManifest, writeManifest, type Manifest } from './presets';
import { AsyncQueue } from './queue';

const root = path.resolve('data/presets');
const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  variants: { type: 'string' }, only: { type: 'string' }, select: { type: 'string' },
  heads: { type: 'boolean' }, recut: { type: 'boolean' }, provider: { type: 'string', default: 'tripo' },
} });
const usage = `npx tsx --env-file=.env server/avatar/pregen.ts <photosDir> [--variants 3] [--only Name] [--heads]
npx tsx server/avatar/pregen.ts --only Name --select 2
npx tsx server/avatar/pregen.ts --recut [--only Name]   (re-cut face/portrait from cartoon.png, no API calls)
npx tsx --env-file=.env server/avatar/pregen.ts --heads [--only Name] [--provider idol]`;
const only = values.only && presetId(values.only);
const count = Number(values.variants ?? 3);
const selected = Number(values.select);
const photos = positionals[0];

async function generate(file: string, name: string, id: string) {
  const dir = path.join(root, id);
  const m: Manifest = await readManifest(dir) ?? { name, selected: 1, variants: [] };
  if (m.name !== name) throw new Error('Name conflicts with an existing preset');
  if (m.variants.length >= count) return;
  const photo = await normalisePhoto(await readFile(file));
  // Keep every completed variant if a later API request fails. Never accidentally
  // publish a family photo as a ready preset when the model is unavailable.
  while (m.variants.length < count) {
    const n = m.variants.length + 1;
    const assets = await draw(photo, process.env, Date.now() + 40_000,
      message => console.log(name, n, message));
    await saveAssets(path.join(dir, String(n)), assets);
    m.variants.push({ palette: assets.palette });
    await writeManifest(dir, m);
  }
}

async function addHead(id: string, m: Manifest) {
  const variant = m.variants[m.selected - 1];
  if (variant.head) return;
  const dir = path.join(root, id, String(m.selected));
  const cli = fileURLToPath(new URL('../../research/3d-heads/generate-head.ts', import.meta.url));
  console.log('Generating 3D head', m.name, m.selected, values.provider);
  await promisify(execFile)(process.execPath, ['--import', 'tsx', cli,
    path.join(dir, 'portrait.png'), path.join(dir, 'head.glb'), '--provider', values.provider],
    { timeout: 600_000 });
  variant.head = true;
  await writeManifest(path.join(root, id), m);
}

function report(error: unknown) {
  process.exitCode = 1;
  console.error(error instanceof Error ? error.message : 'Preset generation failed');
}

async function main() {
  if (positionals.length > 1 || (!photos && !values.heads && !values.select && !values.recut) ||
      (values.select && (!only || !Number.isSafeInteger(selected) || selected < 1)) ||
      !Number.isSafeInteger(count) || count < 1 || !['tripo', 'idol'].includes(values.provider)) {
    throw new Error(usage);
  }
  await mkdir(root, { recursive: true });
  const ids = new Set<string>();
  if (photos && !values.select) {
    const inputs = [];
    for (const file of (await readdir(photos)).sort()) {
      if (!/\.(png|webp|jpe?g)$/i.test(file)) continue;
      const name = path.parse(file).name.trim().normalize();
      const id = presetId(name);
      if (only && only !== id) continue;
      if (ids.has(id)) throw new Error('Duplicate preset name: ' + name);
      ids.add(id);
      inputs.push({ file, name, id });
    }
    if (!inputs.length) throw new Error('No matching photos');
    const queue = new AsyncQueue();
    await Promise.all(inputs.map(({ file, name, id }) =>
      queue.run(() => generate(path.join(photos, file), name, id)).catch(report)));
  }

  const all = await manifests(root);
  if (only && !all.has(only)) throw new Error('No matching preset');
  if (values.select && only) {
    const m = all.get(only)!;
    if (!m.variants[selected - 1]) throw new Error('Variant does not exist');
    m.selected = selected;
    await writeManifest(path.join(root, only), m);
  }
  if (values.recut) {
    for (const [id, m] of all) {
      if (only && only !== id) continue;
      for (let i = 0; i < m.variants.length; i++) {
        const dir = path.join(root, id, String(i + 1));
        const cartoon = await readFile(path.join(dir, 'cartoon.png')).catch(() => undefined);
        if (!cartoon) continue;
        const assets = await renderAvatar(cartoon);
        await saveAssets(dir, assets);
        m.variants[i].palette = assets.palette;
        console.log('Re-cut', m.name, i + 1);
      }
      await writeManifest(path.join(root, id), m);
    }
  }
  if (values.heads) {
    if (!process.env.FAL_KEY?.trim()) return report(new Error('Set FAL_KEY to generate 3D heads'));
    const queue = new AsyncQueue(2);
    await Promise.all([...all].filter(([id]) => (!only || only === id) && (!ids.size || ids.has(id)))
      .map(([id, m]) => queue.run(() => addHead(id, m)).catch(report)));
  }
}

try {
  await main();
  await contactSheet(root);
  console.log(path.join(root, 'contact-sheet.html'));
} catch (error) {
  report(error);
}
