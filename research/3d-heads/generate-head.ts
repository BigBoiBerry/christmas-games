import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ApiError, createFalClient } from '@fal-ai/client';
import sharp from 'sharp';
import { processHead } from './process-head.js';

const providers = {
  tripo: 'tripo3d/h3.1/image-to-3d',
  idol: 'speridlabs/idol/max',
} as const;
const maxModelBytes = 80_000_000;
const maxPortraitBytes = 10_000_000;

const usage = `Usage:
  npx tsx --env-file=.env research/3d-heads/generate-head.ts portrait.png out.glb [--provider tripo|idol] [--raw-out raw.glb]
  npx tsx research/3d-heads/generate-head.ts sample.glb out.glb --dry-run
  Either mode accepts --crop auto|0..0.85 and --yaw DEGREES.
  Crop is measured from the bottom as a fraction of original height. Use 0 to retain the whole mesh.
  Positive yaw rotates +X toward -Z. Use --yaw=90 for a head facing -X.`;

async function readBoundedFile(path: string, limit: number) {
  if ((await stat(path)).size > limit) throw new Error(`Input exceeds ${limit} bytes`);
  const data = await readFile(path);
  if (data.byteLength > limit) throw new Error(`Input exceeds ${limit} bytes`);
  return data;
}

async function downloadGlb(url: string) {
  if (new URL(url).protocol !== 'https:') throw new Error('Expected an HTTPS model URL');
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) }).catch(() => {
    throw new Error('Model download could not connect or timed out');
  });
  if (!response.ok || !response.body) throw new Error(`Model download failed (HTTP ${response.status})`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxModelBytes) throw new Error('Downloaded GLB exceeds 80 MB');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks, size);
}

async function generate(provider: keyof typeof providers, input: string) {
  const credentials = process.env.FAL_KEY?.trim();
  if (!credentials) throw new Error('Set FAL_KEY to generate a model, or use --dry-run with a GLB');
  const image = await readBoundedFile(input, maxPortraitBytes);
  const { format, width, height } = await sharp(image, { limitInputPixels: 16_000_000 }).metadata();
  if (!format || !['png', 'jpeg', 'webp'].includes(format) || !width || !height || width < 32 || height < 32) {
    throw new Error('Portrait must be a PNG, JPEG or WebP of at least 32 × 32 pixels');
  }

  const signal = AbortSignal.timeout(8 * 60_000);
  const fal = createFalClient({
    credentials,
    fetch: (url, init) => fetch(url, { ...init, signal }),
  });
  const settings = {
    abortSignal: signal,
    pollInterval: 3000,
    storageSettings: { expiresIn: '1d' as const },
    onEnqueue: (requestId: string) => console.error(`Queued ${provider} request ${requestId}`),
  };
  let url: string | undefined;
  try {
    const file = new File([image], `portrait.${format}`, { type: `image/${format}` });
    const image_url = await fal.storage.upload(file, { lifecycle: { expiresIn: '1h' } });
    if (provider === 'tripo') {
      const { data } = await fal.subscribe(providers.tripo, {
        ...settings,
        input: {
          image_url,
          face_limit: 20_000,
          texture: true,
          pbr: false,
          texture_quality: 'standard',
          texture_alignment: 'original_image',
          orientation: 'align_image',
        },
      });
      url = data.model_urls?.glb?.url ?? data.model_mesh?.url;
    } else {
      const { data } = await fal.subscribe(providers.idol, {
        ...settings,
        input: { image_url, image_type: 'synthetic', enable_pbr: false },
      });
      url = data.game_glb?.url;
    }
  } catch (error) {
    const status = error instanceof ApiError ? `HTTP ${error.status}` : 'request interrupted';
    throw new Error(`fal ${provider} failed (${status}). Check the job in the fal dashboard before resubmitting.`);
  }
  if (!url) throw new Error('fal returned no GLB download URL');
  return downloadGlb(url);
}

async function writeAtomic(path: string, bytes: Uint8Array) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, bytes, { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      'dry-run': { type: 'boolean' },
      provider: { type: 'string', default: 'tripo' },
      crop: { type: 'string', default: 'auto' },
      yaw: { type: 'string', default: '0' },
      'raw-out': { type: 'string' },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  if (positionals.length !== 2) throw new Error(usage);

  const [inputArg, outputArg] = positionals;
  const input = resolve(inputArg);
  const output = resolve(outputArg);
  const raw = values['raw-out'] && resolve(values['raw-out']);
  const dryRun = values['dry-run'];
  const provider = values.provider;
  const crop = values.crop === 'auto' ? 'auto' : Number(values.crop || NaN);
  const yaw = Number(values.yaw || NaN);
  if (provider !== 'tripo' && provider !== 'idol') throw new Error('Use --provider tripo or --provider idol');
  if (crop !== 'auto' && (!Number.isFinite(crop) || crop < 0 || crop > 0.85)) {
    throw new Error('Use --crop auto or a fraction from 0 to 0.85');
  }
  if (!Number.isFinite(yaw)) throw new Error('--yaw must be a finite number of degrees');
  if (new Set([input, output, ...(raw ? [raw] : [])]).size !== (raw ? 3 : 2)) {
    throw new Error('Input, output and raw output must be different paths');
  }
  if ([output, ...(raw ? [raw] : [])].some((path) => extname(path).toLowerCase() !== '.glb')) {
    throw new Error('Output paths must end in .glb');
  }
  if (dryRun && raw) throw new Error('--raw-out is only used in live mode');

  const model = dryRun ? await readBoundedFile(input, maxModelBytes) : await generate(provider, input);
  if (model.subarray(0, 4).toString() !== 'glTF') throw new Error('Input model is not a GLB');
  if (raw) await writeAtomic(raw, model);
  const result = await processHead(model, { crop, yaw, requireTexture: !dryRun });
  await writeAtomic(output, result.bytes);
  console.log(JSON.stringify({ output, bytes: result.bytes.byteLength, ...result.stats }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Head generation failed');
  process.exitCode = 1;
});
