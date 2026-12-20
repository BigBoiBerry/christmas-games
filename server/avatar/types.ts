// Contract between the server (rooms/HTTP, owned by the net agent) and the avatar pipeline
// (owned by the avatar agent). OWNER: architect. Add-only changes allowed.
//
// HTTP flow (implemented by the net agent in server/):
//   POST /api/avatar   headers: x-player-id, x-resume-token, content-type: image/jpeg|png|webp
//                      body: raw image bytes (phone downsizes to <= 1024px before upload)
//   -> 202 Accepted; server calls generator.generate(); every onProgress/final AvatarRef is
//      pushed to the host ('player-updated') and the phone ('profile').
//   GET /avatars/...   static files from data/avatars/ (generated assets)
//   GET /presets/...   static files from data/presets/ (pre-generated characters)
import type { AvatarPreset, AvatarRef } from '../../shared/protocol';

export interface AvatarJob {
  playerId: string;
  name: string;
  image: Buffer;
  mimeType: string;
}

export interface AvatarGenerator {
  /**
   * Turn a selfie into avatar assets under data/avatars/<playerId>/<jobId>/ and return
   * same-origin URLs (/avatars/...). MUST NOT throw: on any failure return
   * { status: 'failed' } plus the best fallback available (e.g. a plain face crop as faceUrl),
   * so the game never blocks on AI. Should finish within ~30 s (timeout internally).
   */
  generate(job: AvatarJob, onProgress?: (a: AvatarRef) => void): Promise<AvatarRef>;
  /** Pre-generated characters from data/presets/ (see scripts in server/avatar/). */
  listPresets(): Promise<AvatarPreset[]>;
}

export interface AvatarGeneratorOptions {
  /** Absolute path of the data/ directory. */
  dataDir: string;
  /** API keys come from process.env (.env file, never committed). */
  env: NodeJS.ProcessEnv;
}
