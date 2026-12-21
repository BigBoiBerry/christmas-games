import sharp from 'sharp';

interface RawRgba {
  data: Buffer;
  width: number;
  height: number;
}

export interface AvatarAssets {
  facePng: Buffer;
  portraitPng: Buffer;
  palette: { skin: string; hair: string };
  /** Written next to face.png as face.json for the character's hair shape. */
  meta?: FaceMeta;
  /** The keyed model output (cartoon.png), so presets can be re-cut without a new request. */
  cartoonPng?: Buffer;
}

export interface FaceMeta {
  hair: { length: 'none' | 'buzz' | 'short' | 'medium' | 'long'; volume: 'flat' | 'normal' | 'big' };
  glasses: boolean;
}

export function normalisePhoto(input: Buffer) {
  return sharp(input, { limitInputPixels: 50_000_000 })
    .rotate()
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb')
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 92 })
    .toBuffer();
}

// Use the actual green excess rather than a fixed RGB match. This removes compressed
// keys, including enclosed holes in curls, and feathers partially covered pixels.
// Preserve neutral greys and warm tones. Reject a missing key instead of pasting a
// rectangular scene or a blank image onto the head.
async function removeChromaKey(image: Buffer): Promise<RawRgba> {
  const { data, info: { width, height } } = await sharp(image, { limitInputPixels: 18_000_000 })
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let clear = 0;
  for (let i = 0; i < data.length; i += 4) {
    const other = Math.max(data[i], data[i + 2]);
    const green = data[i + 1] - other;
    if (green > 12) {
      const opacity = Math.max(0, 1 - (green - 12) / 135);
      data[i + 3] = Math.round(data[i + 3] * opacity);
      data[i + 1] = other + 5;
    }
    if (data[i + 3] < 16) clear++;
  }
  if (clear < width * height * 0.08 || clear > width * height * 0.9) {
    throw new Error('Missing subject or green screen');
  }
  return { data, width, height };
}

// The prompted cranberry crewneck: saturated deep red. Skin, lips and blond/red hair are
// warmer or lighter (green well above half of red).
const isSweater = (r: number, g: number, b: number) => r > 70 && g < r * 0.42 && b < r * 0.5 && r - g > 55;

// Top of the sweater in the central strip, walking up from the bottom edge: the neckline.
// Long hair in front of the shoulders hides the neck in the silhouette; this still finds it.
// Walking up (with a small gap allowance for knit shading) never jumps to a red mouth.
function necklineRow({ data, width, height }: RawRgba) {
  const half = Math.round(width * 0.08);
  const sweaterRow = (y: number) => {
    let n = 0, red = 0;
    for (let x = Math.floor(width / 2) - half; x <= Math.floor(width / 2) + half; x++) {
      const i = 4 * (y * width + x);
      if (data[i + 3] < 128) continue;
      n++;
      if (isSweater(data[i], data[i + 1], data[i + 2])) red++;
    }
    return n > half && red > n * 0.6;
  };
  let row = -1, gap = 0;
  for (let y = height - 1; y > height * 0.5; y--) {
    if (sweaterRow(y)) {
      row = y;
      gap = 0;
    } else if (row < 0 || ++gap > height * 0.015) break;
  }
  return row;
}

// Row spans ignore isolated specks. Look for the narrowest part of the neck
// between the jaw and the sweater. Long hair can hide it, so cap at chin height.
function headBounds({ data, width, height }: RawRgba) {
  const rows = [];
  for (let y = 0; y < height; y++) {
    let left = width, right = -1, count = 0;
    for (let x = 0; x < width; x++) {
      if (data[4 * (y * width + x) + 3] < 100) continue;
      left = Math.min(left, x);
      right = x;
      count++;
    }
    if (count > width * 0.02) rows.push({ y, left, right, count });
  }
  if (rows.length < height * 0.5) throw new Error('Incomplete portrait');
  const top = rows[0].y;
  const span = rows.at(-1)!.y - top;
  const neck = rows.filter(r => r.y >= top + span * 0.62 && r.y <= top + span * 0.86)
    .reduce((best, r) => r.count < best.count ? r : best);
  // The silhouette narrows before the chin ends. Follow the shadow under
  // the chin in the central strip, with the prompted height as a prior.
  let estimate = neck.count < width * 0.4 ? neck.y + span * 0.025 : top + span * 0.78;
  const neckline = necklineRow({ data, width, height });
  if (neckline > top + span * 0.5) estimate = Math.min(estimate, neckline - span * 0.1);
  const luminance = (y: number) => {
    let total = 0;
    const half = Math.round(width * 0.06);
    for (let x = -half; x <= half; x++) {
      const i = (y * width + Math.floor(width / 2) + x) * 4;
      total += (data[i] + 2 * data[i + 1] + data[i + 2]) / 4;
    }
    return total / (2 * half + 1);
  };
  let bottom = Math.round(estimate), best = 18;
  const dy = Math.ceil(span * 0.012);
  for (let y = Math.ceil(estimate - 0.06 * span); y < Math.min(estimate + 0.07 * span, height - dy); y++) {
    const score = luminance(y - dy) - luminance(y + dy) - Math.abs(y - estimate) * 250 / span;
    if (score > best) {
      best = score;
      bottom = y + dy;
    }
  }
  if (neck.count < width * 0.25) bottom = Math.min(bottom, neck.y + dy);
  if (neckline > top + span * 0.5) bottom = Math.min(bottom, neckline - 1);
  const head = rows.filter(r => r.y <= bottom);
  const left = Math.min(...head.map(r => r.left));
  const right = Math.max(...head.map(r => r.right));
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

export async function renderAvatar(image: Buffer): Promise<AvatarAssets> {
  const { data, width, height } = await removeChromaKey(image);
  const subject = sharp(data, { raw: { width, height, channels: 4 } });
  const bounds = headBounds({ data, width, height });
  const crop = await subject.clone().extract(bounds).raw().toBuffer();
  // Any crewneck left at the bottom (long hair hid the neck) would paint the chin red. Clear it
  // column by column from the bottom edge up, so a red mouth or lips are never reached.
  for (let x = 0; x < bounds.width; x++) {
    for (let y = bounds.height - 1; y > bounds.height * 0.6; y--) {
      const i = 4 * (y * bounds.width + x);
      if (crop[i + 3] >= 128 && !isSweater(crop[i], crop[i + 1], crop[i + 2])) break;
      crop[i + 3] = 0;
    }
  }
  // Round the cut under the jaw instead of leaving a flat slice of neck.
  for (let x = 0; x < bounds.width; x++) {
    const u = 2 * x / bounds.width - 1;
    const edge = bounds.height * (1 - 0.27 * u * u);
    for (let y = Math.max(0, Math.floor(edge - 5)); y < bounds.height; y++) {
      const a = 4 * (y * bounds.width + x) + 3;
      crop[a] = Math.round(crop[a] * Math.max(0, Math.min(1, (edge - y) / 5)));
    }
  }
  const facePng = await sharp(crop, { raw: { ...bounds, channels: 4 } })
    .resize(410, 410, { fit: 'contain', background: 'transparent' })
    .extend({ top: 51, bottom: 51, left: 51, right: 51, background: 'transparent' })
    .png().toBuffer();
  const bust = await subject.resize(512, 512, {
    fit: 'contain', position: 'bottom', background: 'transparent',
  }).png().toBuffer();
  const portraitPng = await sharp(createFestiveBackgroundSvg(512))
    .composite([{ input: bust }]).png().toBuffer();
  return { facePng, portraitPng, palette: samplePalette({ data: crop, ...bounds }) };
}

function createFestiveBackgroundSvg(size: number): Buffer {
  const s = size;
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
  <defs>
    <filter id="blur"><feGaussianBlur stdDeviation="5"/></filter>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#19324a"/>
      <stop offset="52%" stop-color="#281d38"/>
      <stop offset="100%" stop-color="#1b3a2e"/>
    </linearGradient>
    <radialGradient id="warmGlow" cx="50%" cy="46%" r="54%">
      <stop offset="0%" stop-color="#ffd97d" stop-opacity="0.34"/>
      <stop offset="55%" stop-color="#e63946" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#101828" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="vignette" cx="50%" cy="50%" r="72%">
      <stop offset="65%" stop-color="#000000" stop-opacity="0"/>
      <stop offset="100%" stop-color="#090d16" stop-opacity="0.48"/>
    </radialGradient>
  </defs>
  <rect width="${s}" height="${s}" fill="url(#bg)"/>
  <rect width="${s}" height="${s}" fill="url(#warmGlow)"/>
  <g opacity="0.34" filter="url(#blur)">
    <circle cx="${s * 0.14}" cy="${s * 0.18}" r="${s * 0.085}" fill="#ffd166"/>
    <circle cx="${s * 0.86}" cy="${s * 0.22}" r="${s * 0.075}" fill="#ff70a6"/>
    <circle cx="${s * 0.2}" cy="${s * 0.78}" r="${s * 0.095}" fill="#06d6a0"/>
    <circle cx="${s * 0.84}" cy="${s * 0.74}" r="${s * 0.09}" fill="#ffd166"/>
    <circle cx="${s * 0.52}" cy="${s * 0.12}" r="${s * 0.055}" fill="#fff3b0"/>
    <circle cx="${s * 0.1}" cy="${s * 0.48}" r="${s * 0.05}" fill="#f4a261"/>
    <circle cx="${s * 0.91}" cy="${s * 0.46}" r="${s * 0.045}" fill="#90e0ef"/>
  </g>
  <g fill="#ffffff" opacity="0.55">
    <circle cx="${s * 0.18}" cy="${s * 0.14}" r="2.2"/>
    <circle cx="${s * 0.79}" cy="${s * 0.15}" r="2.6"/>
    <circle cx="${s * 0.89}" cy="${s * 0.34}" r="1.8"/>
    <circle cx="${s * 0.11}" cy="${s * 0.36}" r="2.0"/>
    <circle cx="${s * 0.32}" cy="${s * 0.09}" r="1.6"/>
    <circle cx="${s * 0.67}" cy="${s * 0.11}" r="1.9"/>
  </g>
  <rect width="${s}" height="${s}" fill="url(#vignette)"/>
</svg>`;
  return Buffer.from(svg);
}

// Channel quantiles dampen highlights, pupils and deep shadows. Take skin
// from the central face and hair from the crown, ignoring transparent pixels.
function samplePalette({ data, width, height }: RawRgba) {
  function sample(top: number, bottom: number, radius: number, skin: boolean) {
    const channels: number[][] = [[], [], []];
    for (let y = Math.floor(height * top); y < height * bottom; y += 2) {
      for (let x = Math.floor(width * (0.5 - radius)); x < width * (0.5 + radius); x += 2) {
        const i = (y * width + x) * 4;
        if (data[i + 3] < 200 || (skin && data[i] < data[i + 2] + 10)) continue;
        for (let c = 0; c < 3; c++) channels[c].push(data[i + c]);
      }
    }
    if (!channels[0].length) return;
    return '#' + channels.map(values => {
      values.sort((a, b) => a - b);
      return values[Math.floor(values.length * (skin ? 0.68 : 0.5))].toString(16).padStart(2, '0');
    }).join('');
  }
  return {
    skin: sample(0.64, 0.74, 0.22, true) ?? '#efbc96',
    hair: sample(0.04, 0.21, 0.39, false) ?? '#503a2c',
  };
}

// A damaged upload can pass the HTTP magic-byte check yet contain no decodable
// pixels. Give that player a face too, without making a model request.
export const snowman = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
  <rect width="512" height="512" fill="#e0f5ff"/>
  <g fill="#233448"><circle cx="178" cy="215" r="21"/><circle cx="334" cy="215" r="21"/></g>
  <path d="M240 255Q204 279 245 298L352 275Z" fill="#ef792c"/>
  <path d="M160 312Q250 407 352 312" fill="none" stroke="#233448" stroke-width="15"
    stroke-linecap="round" stroke-dasharray="1 32"/>
</svg>`);

export async function createFallbackAvatarAssets(
  input: Buffer,
  size = 512,
): Promise<AvatarAssets> {
  const { data: squareRaw } = await sharp(input)
    .resize(size, size, { fit: 'cover', position: 'centre' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const radius = Math.round(size * 0.43);
  const cx = size / 2;
  const cy = size / 2;
  const circleMaskSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
      <circle cx="${cx}" cy="${cy}" r="${radius}" fill="#ffffff"/>
    </svg>`,
  );

  const facePng = await sharp(squareRaw, { raw: { width: size, height: size, channels: 4 } })
    .composite([{ input: circleMaskSvg, blend: 'dest-in' }])
    .png()
    .toBuffer();

  const portraitPng = await sharp(createFestiveBackgroundSvg(size))
    .resize(size, size)
    .composite([{ input: facePng, left: 0, top: 0 }])
    .png()
    .toBuffer();

  const { data: maskedRaw } = await sharp(facePng)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const palette = samplePalette({ data: maskedRaw, width: size, height: size });

  return { facePng, portraitPng, palette };
}

/**
 * Mock cartoonizer used when AVATAR_MOCK=1 (no API key required).
 * Produces a stylised, saturated, painted head+shoulders cutout on a solid
 * #00FF00 chroma-key background so the full downstream pipeline (chroma-keying,
 * neck-aware head cropping, festive portrait compositing, palette sampling)
 * runs identically to a real Gemini response.
 */
export async function mockCartoonize(normalisedJpg: Buffer): Promise<Buffer> {
  const size = 688;

  // Stylised portrait crop: warm saturation + slight smoothing for cartoon feel.
  const paintedFace = await sharp(normalisedJpg)
    .resize(440, 440, { fit: 'cover', position: 'centre' })
    .median(5)
    .modulate({ saturation: 1.35, brightness: 1.05 })
    .ensureAlpha()
    .toBuffer();

  // Head silhouette mask (rounded oval centered in upper-middle).
  const headMask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="440">
      <ellipse cx="220" cy="220" rx="165" ry="195" fill="#ffffff"/>
    </svg>`,
  );

  const maskedHead = await sharp(paintedFace)
    .composite([{ input: headMask, blend: 'dest-in' }])
    .png()
    .toBuffer();

  // Solid chroma-key green backdrop + cosy red holiday sweater shoulders.
  const chromaBackdropAndSweater = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
      <rect width="${size}" height="${size}" fill="#00FF00"/>
      <ellipse cx="${size / 2}" cy="${size * 1.04}" rx="${size * 0.34}" ry="${size * 0.24}" fill="#c1121f"/>
      <rect x="286" y="459" width="116" height="110" fill="#d9a07e"/>
      <ellipse cx="${size / 2}" cy="${size * 0.84}" rx="86" ry="26" fill="#f8edeb"/>
    </svg>`,
  );

  return sharp(chromaBackdropAndSweater)
    .resize(size, size)
    .composite([
      {
        input: maskedHead,
        left: Math.round((size - 440) / 2),
        top: Math.round(size * 0.13),
      },
    ])
    .png()
    .toBuffer();
}
