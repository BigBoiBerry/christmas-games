// STUB — to be replaced by the avatar agent. Saves the photo and uses it as the face texture.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AvatarPreset, AvatarRef } from '../../shared/protocol';
import type { AvatarGenerator, AvatarGeneratorOptions, AvatarJob } from './types';

export function createAvatarGenerator(opts: AvatarGeneratorOptions): AvatarGenerator {
  return {
    async generate(job: AvatarJob): Promise<AvatarRef> {
      const jobId = Date.now().toString(36);
      const dir = path.join(opts.dataDir, 'avatars', job.playerId, jobId);
      await mkdir(dir, { recursive: true });
      const ext = job.mimeType.includes('png') ? 'png' : job.mimeType.includes('webp') ? 'webp' : 'jpg';
      await writeFile(path.join(dir, `photo.${ext}`), job.image);
      const url = `/avatars/${job.playerId}/${jobId}/photo.${ext}`;
      return { status: 'ready', photoUrl: url, faceUrl: url, portraitUrl: url };
    },
    async listPresets(): Promise<AvatarPreset[]> {
      return [];
    },
  };
}
