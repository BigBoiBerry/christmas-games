import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createAvatarGenerator } from './index';

const file = process.argv[2];
if (!file) throw new Error('Usage: npx tsx server/avatar/smoke.ts <photo>');
const generator = createAvatarGenerator({ dataDir: path.resolve('data'), env: process.env });
const image = await readFile(file);
const mimeType = 'image/' + path.extname(file).slice(1).toLowerCase().replace(/^jpg$/, 'jpeg');
const start = Date.now();
const avatar = await generator.generate({ playerId: 'smoke', name: 'Smoke', image, mimeType },
  a => console.error(a.message));
console.log(JSON.stringify(avatar, null, 2));
console.error(`${Date.now() - start} ms`);
if (avatar.status !== 'ready') process.exitCode = 1;
