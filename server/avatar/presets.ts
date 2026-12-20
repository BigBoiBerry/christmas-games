import { randomUUID } from 'node:crypto';
import { readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AvatarPreset } from '../../shared/protocol';
import type { AvatarAssets } from './image';

export interface Manifest {
  name: string;
  selected: number; // One-based index, also the variant's directory name.
  variants: { palette: AvatarAssets['palette']; head?: boolean }[];
}

export function presetId(name: string) {
  const id = name.normalize().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  if (!id) throw new Error('Photo names must contain a letter or number');
  return id;
}

export async function writeManifest(dir: string, manifest: Manifest) {
  const tmp = path.join(dir, randomUUID() + '.tmp');
  await writeFile(tmp, JSON.stringify(manifest, null, 2) + '\n');
  await rename(tmp, path.join(dir, 'manifest.json'));
}

export async function readManifest(dir: string): Promise<Manifest | undefined> {
  let json: string;
  try {
    json = await readFile(path.join(dir, 'manifest.json'), 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw e;
  }
  const m: Manifest = JSON.parse(json);
  const hex = (v: string) => /^#[a-f0-9]{6}$/i.test(v);
  if (typeof m.name !== 'string' || presetId(m.name) !== path.basename(dir) ||
      !Array.isArray(m.variants) || !Number.isInteger(m.selected) || !m.variants[m.selected - 1] ||
      !m.variants.every(v => hex(v.palette.skin) && hex(v.palette.hair))) {
    throw new Error('Invalid preset manifest');
  }
  return m;
}

export async function manifests(root: string) {
  const result = new Map<string, Manifest>();
  const entries = await readdir(root, { withFileTypes: true }).catch(e => {
    if (e.code === 'ENOENT') return [];
    throw e;
  });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      const manifest = await readManifest(path.join(root, entry.name));
      if (manifest) result.set(entry.name, manifest);
    } catch {
      console.warn('Skipping invalid avatar preset', entry.name);
    }
  }
  return result;
}

export async function listPresets(root: string): Promise<AvatarPreset[]> {
  const presets: AvatarPreset[] = [];
  for (const [id, m] of await manifests(root)) {
    const variant = m.variants[m.selected - 1];
    const base = `/presets/${encodeURIComponent(id)}/${m.selected}/`;
    const exists = (file: string) => stat(path.join(root, id, String(m.selected), file))
      .then(info => info.isFile() && info.size > 0, () => false);
    if (!await exists('face.png') || !await exists('portrait.png')) continue;
    const head = variant.head && await exists('head.glb');
    presets.push({ id, name: m.name, avatar: {
      status: 'ready', palette: variant.palette, faceUrl: base + 'face.png',
      portraitUrl: base + 'portrait.png', headModelUrl: head ? base + 'head.glb' : undefined,
    } });
  }
  return presets.sort((a, b) => a.name.localeCompare(b.name));
}

export async function contactSheet(root: string) {
  const sections = [];
  for (const [id, m] of await manifests(root)) {
    const name = m.name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    const cards = m.variants.map((v, i) => {
      const base = encodeURIComponent(id) + '/' + (i + 1);
      return `<figure class="${i + 1 === m.selected ? 'selected' : ''}">
        <a href="${base}/portrait.png"><img src="${base}/portrait.png" width="220" alt="Portrait"></a>
        <figcaption><img src="${base}/face.png" width="64" alt="Face">
        #${i + 1} ${i + 1 === m.selected ? ' · Selected' : ''} ${v.head ? ' · 3D' : ''}</figcaption></figure>`;
    });
    sections.push(`<h2>${name}</h2><section>${cards.join('')}</section>`);
  }
  await writeFile(path.join(root, 'contact-sheet.html'), `<!doctype html><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Christmas portraits</title>
    <style>body{background:#102639;color:#fff8eb;font:16px system-ui;margin:3vw}
    section,figcaption{display:flex;flex-wrap:wrap;gap:1em;align-items:center}
    figure{background:#233e53;margin:0;border:3px solid transparent;border-radius:16px;overflow:hidden}
    .selected{border-color:#ffd171;color:#ffd171}img{display:block}</style>
    <h1>Christmas portraits</h1>${sections.join('\n')}`);
}
