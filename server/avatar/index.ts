import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AvatarRef } from '../../shared/protocol';
import { cropToHead, describePerson, notesPrompt } from './describe';
import { cartoonize, WorkshopError } from './gemini';
import { avatarPrompt } from './prompts';
import { createFallbackAvatarAssets, mockCartoonize, normalisePhoto, renderAvatar, snowman, type AvatarAssets } from './image';
import { listPresets } from './presets';
import { AsyncQueue } from './queue';
import type { AvatarGenerator, AvatarGeneratorOptions } from './types';

export async function saveAssets(dir: string, assets: AvatarAssets) {
  await mkdir(dir, { recursive: true });
  await Promise.all([
    writeFile(path.join(dir, 'face.png'), assets.facePng),
    writeFile(path.join(dir, 'portrait.png'), assets.portraitPng),
    // Sidecar read by the character (hair length/volume, glasses). Optional for the client.
    assets.meta && writeFile(path.join(dir, 'face.json'), JSON.stringify(assets.meta)),
    assets.cartoonPng && writeFile(path.join(dir, 'cartoon.png'), assets.cartoonPng),
  ]);
}

const DESCRIBE_TIMEOUT = 7_000;

export async function draw(photo: Buffer, env: NodeJS.ProcessEnv, deadline: number,
  progress: (message: string) => void) {
  progress('Sculpting your festive look…');
  const timer = setTimeout(() => progress('Knitting your sweater…'), 4500);
  try {
    if (env.AVATAR_MOCK === '1') return await renderAvatar(await mockCartoonize(photo));
    // Likeness notes + head crop. Capped so the whole selfie stays well under 20 s;
    // without notes the image model still gets the full photo and the base prompt.
    const notes = await describePerson(photo, env, Math.min(DESCRIBE_TIMEOUT, deadline - Date.now() - 20_000));
    const input = notes ? await cropToHead(photo, notes.box).catch(() => photo) : photo;
    progress('Painting your portrait…');
    const image = await cartoonize(input, env, deadline, progress, avatarPrompt(notes && notesPrompt(notes)));
    progress('Adding holiday sparkle…');
    const assets = await renderAvatar(image);
    assets.cartoonPng = image;
    if (notes) assets.meta = { hair: { length: notes.hair.length, volume: notes.hair.volume }, glasses: !/^(none|no)\b/i.test(notes.glasses) };
    return assets;
  } finally {
    clearTimeout(timer);
  }
}

export function createAvatarGenerator({ dataDir, env }: AvatarGeneratorOptions): AvatarGenerator {
  const queue = new AsyncQueue();
  return {
    async generate(job, onProgress) {
      const deadline = Date.now() + 40_000;
      const progress = (message: string) => {
        try { onProgress?.({ status: 'pending', message }); } catch { /* disconnected client */ }
      };
      try {
        return await queue.run(async (): Promise<AvatarRef> => {
          if (!/^[a-zA-Z0-9_-]+$/.test(job.playerId)) throw new Error('Invalid player ID');
          const base = `/avatars/${job.playerId}/${randomUUID()}`;
          const photo = await normalisePhoto(job.image).catch(() => undefined);
          let assets: AvatarAssets;
          let message: string | undefined;
          try {
            if (!photo) throw new WorkshopError('We couldn’t read your selfie.');
            assets = await draw(photo, env, deadline, progress);
          } catch (error) {
            const reason = error instanceof WorkshopError ? error.message : 'The workshop hit a snag.';
            message = photo ? `${reason} Playing with your selfie!` : `${reason} Try another photo.`;
            assets = await createFallbackAvatarAssets(photo ?? snowman);
          }
          await saveAssets(path.join(dataDir, base), assets);
          return {
            status: message ? 'failed' : 'ready', message, palette: assets.palette,
            faceUrl: base + '/face.png', portraitUrl: base + '/portrait.png',
          };
        }, place => progress(`In the workshop queue (#${place})…`));
      } catch {
        return { status: 'failed', message: 'Couldn’t save your selfie. Try another photo.' };
      }
    },
    listPresets: () => listPresets(path.join(dataDir, 'presets')),
  };
}
