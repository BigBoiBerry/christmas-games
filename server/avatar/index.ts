import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AvatarRef } from '../../shared/protocol';
import { cartoonize, WorkshopError } from './gemini';
import { createFallbackAvatarAssets, mockCartoonize, normalisePhoto, renderAvatar, snowman, type AvatarAssets } from './image';
import { listPresets } from './presets';
import { AsyncQueue } from './queue';
import type { AvatarGenerator, AvatarGeneratorOptions } from './types';

export async function saveAssets(dir: string, assets: AvatarAssets) {
  await mkdir(dir, { recursive: true });
  await Promise.all([
    writeFile(path.join(dir, 'face.png'), assets.facePng),
    writeFile(path.join(dir, 'portrait.png'), assets.portraitPng),
  ]);
}

export async function draw(photo: Buffer, env: NodeJS.ProcessEnv, deadline: number,
  progress: (message: string) => void) {
  progress('Sculpting your festive look…');
  const timer = setTimeout(() => progress('Knitting your sweater…'), 4500);
  try {
    const image = env.AVATAR_MOCK === '1' ? await mockCartoonize(photo)
      : await cartoonize(photo, env, deadline, progress);
    progress('Adding holiday sparkle…');
    return await renderAvatar(image);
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
