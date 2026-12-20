import path from 'node:path';
import { createAvatarGenerator } from './avatar/index';
import { gameServer } from './http';
import { joinUrl, log } from './network';
import { Room } from './room';

const port = Number(process.env.PORT ?? 3000);
const dataDir = path.resolve('data');
const dist = process.env.NODE_ENV === 'production' ? path.resolve('dist') : undefined;
const generator = createAvatarGenerator({ dataDir, env: process.env });
const presets = await generator.listPresets().catch(() => {
  log('presets-unavailable');
  return [];
});
const server = gameServer(new Room(presets, generator), dataDir, dist);
server.once('error', () => { process.exitCode = 1; });
server.listen(port, () => {
  log('listening', { port, presets: presets.length, production: !!dist });
  if (dist) {
    console.log(`
TV      http://localhost:${port}/tv.html
Phones  ${joinUrl()}  (enter the code on the TV)
`);
  }
});
