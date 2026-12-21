// Procedural, tileable textures (RGB = albedo in sRGB, A = height) generated once on the CPU and
// cached. No canvas: canvas premultiplies alpha and would destroy the height channel.
import * as THREE from 'three';

// ---- tileable noise ------------------------------------------------------------------------

function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Periodic value noise in [0,1]; `period` lattice cells per texture. */
function vnoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const m = (a: number) => ((a % period) + period) % period;
  const a = hash2(m(xi), m(yi), seed);
  const b = hash2(m(xi + 1), m(yi), seed);
  const c = hash2(m(xi), m(yi + 1), seed);
  const d = hash2(m(xi + 1), m(yi + 1), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(u: number, v: number, period: number, octaves: number, seed: number): number {
  let s = 0;
  let amp = 0.5;
  let norm = 0;
  let p = period;
  for (let i = 0; i < octaves; i++) {
    s += vnoise(u, v, p, seed + i * 17) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return s / norm;
}

/** Periodic Worley: returns [F1, F2] distances in cell units. */
function worley(u: number, v: number, period: number, seed: number): [number, number] {
  const x = u * period;
  const y = v * period;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let f1 = 9;
  let f2 = 9;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const cx = xi + i;
      const cy = yi + j;
      const mx = ((cx % period) + period) % period;
      const my = ((cy % period) + period) % period;
      const px = cx + hash2(mx, my, seed);
      const py = cy + hash2(mx, my, seed + 7);
      const d = Math.hypot(px - x, py - y);
      if (d < f1) {
        f2 = f1;
        f1 = d;
      } else if (d < f2) f2 = d;
    }
  return [f1, f2];
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mixc = (a: RGB, b: RGB, t: number): RGB => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

type Pixel = (u: number, v: number) => [number, number, number, number]; // rgb 0-255, height 0-1

function build(size: number, fn: Pixel, srgb = true): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [r, g, b, h] = fn((x + 0.5) / size, (y + 0.5) / size);
      const i = (y * size + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = Math.round(clamp01(h) * 255);
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// ---- recipes ---------------------------------------------------------------------------------

export type TexName =
  | 'snow'
  | 'packed-snow'
  | 'ice'
  | 'gingerbread'
  | 'icing'
  | 'wood'
  | 'metal'
  | 'felt'
  | 'pine'
  | 'rubber'
  | 'plastic'
  | 'gold'
  | 'gift-dots'
  | 'gift-stripes'
  | 'gift-stars'
  | 'gift-flakes'
  | 'planks'
  | 'straw'
  | 'bark';

const recipes: Record<TexName, () => THREE.DataTexture> = {
  snow: () =>
    build(256, (u, v) => {
      const n = fbm(u, v, 4, 5, 1);
      const d = fbm(u, v, 16, 3, 9);
      const c = mixc(hex('#dfe8f5'), hex('#ffffff'), smooth(0.25, 0.75, n * 0.7 + d * 0.3));
      return [c[0], c[1], c[2], n * 0.8 + d * 0.2];
    }),
  'packed-snow': () =>
    build(256, (u, v) => {
      const n = fbm(u, v, 4, 4, 3);
      const fine = fbm(u, v, 24, 2, 5);
      // faint compressed streaks along V (trodden path)
      const streak = smooth(0.55, 0.8, fbm(u * 0.5, v, 6, 3, 13) * 0.6 + vnoise(u, v * 0.25, 24, 17) * 0.4);
      const c = mixc(mixc(hex('#d3deec'), hex('#eef3fa'), n * 0.8 + fine * 0.2), hex('#c4d2e6'), streak * 0.35);
      return [c[0], c[1], c[2], 0.45 + n * 0.35 - streak * 0.15 + fine * 0.1];
    }),
  ice: () =>
    build(512, (u, v) => {
      const [a1, a2] = worley(u, v, 5, 11);
      const [b1, b2] = worley(u + 0.31, v + 0.17, 11, 23);
      const big = smooth(0.06, 0.0, a2 - a1);
      const small = smooth(0.05, 0.0, b2 - b1) * smooth(0.35, 0.7, fbm(u, v, 3, 3, 5));
      const frost = smooth(0.55, 0.85, fbm(u, v, 6, 5, 7));
      const crack = Math.max(big, small * 0.7);
      let c = mixc(hex('#5fb3e8'), hex('#9fd8f6'), fbm(u, v, 3, 4, 2));
      c = mixc(c, hex('#e9f7ff'), crack * 0.85);
      c = mixc(c, hex('#d8eefb'), frost * 0.45);
      return [c[0], c[1], c[2], 0.7 - crack * 0.6 + frost * 0.2];
    }),
  gingerbread: () =>
    build(512, (u, v) => {
      const n = fbm(u, v, 8, 4, 31);
      const crumbs = smooth(0.62, 0.7, vnoise(u, v, 96, 33)) * 0.6;
      // piped icing: a wavy border around the tile + a dot in each corner region
      const e = Math.min(u, v, 1 - u, 1 - v);
      const wave = 0.045 + 0.012 * Math.sin((u + v) * Math.PI * 24) * Math.sin((u - v) * Math.PI * 24);
      const border = smooth(0.022, 0.008, Math.abs(e - wave));
      const dots = [
        [0.25, 0.25],
        [0.75, 0.25],
        [0.25, 0.75],
        [0.75, 0.75],
      ].reduce((m, [x, y]) => Math.max(m, smooth(0.035, 0.022, Math.hypot(u - x, v - y))), 0);
      const icing = Math.max(border, dots);
      const bake = smooth(0.0, 0.12, e); // darker baked edges
      let c = mixc(hex('#8a4a1f'), hex('#c27a3c'), n * 0.7 + bake * 0.3);
      c = mixc(c, hex('#6a3412'), crumbs);
      c = mixc(c, hex('#fffaf2'), icing);
      return [c[0], c[1], c[2], 0.35 + n * 0.2 - crumbs * 0.15 + icing * 0.45];
    }),
  icing: () =>
    build(256, (u, v) => {
      const n = fbm(u, v, 3, 4, 41);
      const swirl = 0.5 + 0.5 * Math.sin((u * 3 + n * 2.2) * Math.PI * 2);
      const c = mixc(hex('#f4ecf2'), hex('#ffffff'), swirl * 0.6 + 0.3);
      return [c[0], c[1], c[2], swirl * 0.7 + n * 0.3];
    }),
  wood: () =>
    build(512, (u, v) => {
      // 4 planks across U, grain along V
      const plank = Math.floor(u * 4);
      const pu = u * 4 - plank;
      const off = hash2(plank, 0, 51);
      const grain = Math.sin((pu * 6 + fbm(pu / 4 + off, v, 4, 4, 53 + plank) * 5) * Math.PI * 2);
      const fine = vnoise(u * 2, v, 64, 57);
      const seam = smooth(0.035, 0.0, Math.min(pu, 1 - pu));
      const tone = 0.82 + off * 0.25;
      let c = mixc(hex('#9a6234'), hex('#c98d55'), (grain * 0.5 + 0.5) * 0.55 + fine * 0.25);
      c = [c[0] * tone, c[1] * tone, c[2] * tone];
      c = mixc(c, hex('#4a2a14'), seam * 0.8);
      return [Math.min(255, c[0]), Math.min(255, c[1]), Math.min(255, c[2]), 0.6 + grain * 0.08 - seam * 0.55];
    }),
  // painted vertical board cladding (greyscale, tinted by the material colour): 4 boards per
  // tile across U, each with a thin batten edge + faint brush grain along V
  planks: () =>
    build(256, (u, v) => {
      const plank = Math.floor(u * 4);
      const pu = u * 4 - plank;
      const off = hash2(plank, 0, 151);
      const grain = vnoise(pu * 0.5 + off * 3, v, 48, 153 + plank) * 0.6 + fbm(pu, v, 3, 3, 157) * 0.4;
      const seam = smooth(0.05, 0.0, Math.min(pu, 1 - pu));
      let c = mixc(hex('#e2e2e2'), hex('#ffffff'), grain * 0.7 + off * 0.3);
      c = mixc(c, hex('#5a5a5a'), seam * 0.75);
      return [c[0], c[1], c[2], 0.65 + grain * 0.1 - seam * 0.6];
    }),
  // golden straw: dense fibres along V
  straw: () =>
    build(256, (u, v) => {
      const f = vnoise(u, v * 0.06, 96, 171) * 0.6 + vnoise(u, v * 0.1, 48, 173) * 0.4;
      const dark = smooth(0.62, 0.8, vnoise(u, v * 0.05, 64, 177));
      let c = mixc(hex('#c9902e'), hex('#ffe08a'), f);
      c = mixc(c, hex('#8a5a1a'), dark * 0.5);
      return [c[0], c[1], c[2], f * 0.8 - dark * 0.3 + 0.2];
    }),
  // birch bark: chalk white with dark horizontal lenticels/patches
  bark: () =>
    build(256, (u, v) => {
      const n = fbm(u, v, 4, 3, 181);
      const band = vnoise(u * 0.35, v * 4, 18, 183);
      const mark = smooth(0.7, 0.78, band) * smooth(0.3, 0.6, vnoise(u, v, 6, 187));
      const dash = smooth(0.82, 0.9, vnoise(u * 0.25, v * 6, 40, 189)) * 0.8;
      let c = mixc(hex('#e6e1d6'), hex('#fbfaf5'), n);
      c = mixc(c, hex('#2a2420'), Math.max(mark, dash));
      return [c[0], c[1], c[2], 0.6 + n * 0.2 - Math.max(mark, dash) * 0.5];
    }),
  metal: () =>
    build(256, (u, v) => {
      const brushed = vnoise(u * 0.25, v, 128, 61) * 0.6 + vnoise(u, v, 16, 63) * 0.4;
      const c = mixc(hex('#c4ccd4'), hex('#e6ebf0'), brushed);
      return [c[0], c[1], c[2], 0.5 + brushed * 0.15];
    }),
  felt: () =>
    build(256, (u, v) => {
      const f = vnoise(u, v, 128, 71) * 0.5 + vnoise(u, v, 64, 73) * 0.3 + fbm(u, v, 8, 3, 75) * 0.2;
      const c = mixc(hex('#cfcfcf'), hex('#ffffff'), f);
      return [c[0], c[1], c[2], f];
    }),
  pine: () =>
    build(256, (u, v) => {
      // overlapping needle strokes
      let m = 0;
      for (let k = 0; k < 3; k++) {
        const s = Math.sin((u * 40 + v * 20 * (k - 1) + fbm(u, v, 4, 2, 80 + k) * 6) * Math.PI);
        m = Math.max(m, smooth(0.6, 1, s) * (0.6 + 0.4 * vnoise(u, v, 16, 90 + k)));
      }
      const c = mixc(hex('#0f3f27'), hex('#3c8a4e'), m);
      return [c[0], c[1], c[2], m];
    }),
  rubber: () =>
    build(256, (u, v) => {
      const ridge = smooth(0.25, 0.4, Math.abs(((v * 8) % 1) - 0.5));
      const n = vnoise(u, v, 64, 101);
      const c = mixc(hex('#2a2c31'), hex('#3d4048'), ridge * 0.6 + n * 0.3);
      return [c[0], c[1], c[2], ridge];
    }),
  plastic: () =>
    build(128, (u, v) => {
      const n = fbm(u, v, 8, 3, 111);
      const c = mixc(hex('#f2f2f2'), hex('#ffffff'), n);
      return [c[0], c[1], c[2], n];
    }),
  gold: () =>
    build(128, (u, v) => {
      const [f1] = worley(u, v, 10, 121); // hammered
      const c = mixc(hex('#f0f0f0'), hex('#ffffff'), f1);
      return [c[0], c[1], c[2], f1 * 0.8];
    }),
  // gift-wrap patterns: R = pattern mask (linear), height unused
  'gift-dots': () =>
    build(
      256,
      (u, v) => {
        const g = (a: number, b: number) => smooth(0.13, 0.1, Math.hypot(((u * 4 + a) % 1) - 0.5, ((v * 4 + b) % 1) - 0.5));
        const m = Math.max(g(0, 0), g(0.5, 0.5));
        return [m * 255, 0, 0, 0.5];
      },
      false,
    ),
  'gift-stripes': () =>
    build(
      256,
      (u, v) => {
        const s = ((u + v) * 5) % 1;
        const m = Math.max(smooth(0.02, 0.0, Math.abs(s - 0.25) - 0.12), smooth(0.02, 0.0, Math.abs(s - 0.62) - 0.03));
        return [m * 255, 0, 0, 0.5];
      },
      false,
    ),
  'gift-stars': () =>
    build(
      256,
      (u, v) => {
        let m = 0;
        for (const [ox, oy, sc] of [
          [0, 0, 1],
          [0.5, 0.5, 0.65],
        ]) {
          const x = ((u * 3 + ox) % 1) - 0.5;
          const y = ((v * 3 + oy) % 1) - 0.5;
          const a = Math.atan2(y, x);
          const r = Math.hypot(x, y) / sc;
          const star = 0.13 + 0.07 * Math.cos(a * 5);
          m = Math.max(m, smooth(star + 0.012, star - 0.012, r));
        }
        return [m * 255, 0, 0, 0.5];
      },
      false,
    ),
  'gift-flakes': () =>
    build(
      256,
      (u, v) => {
        let m = 0;
        for (const [ox, oy] of [
          [0, 0],
          [0.5, 0.5],
        ]) {
          const x = ((u * 3 + ox) % 1) - 0.5;
          const y = ((v * 3 + oy) % 1) - 0.5;
          const r = Math.hypot(x, y);
          const a = Math.atan2(y, x);
          const arm = Math.abs(Math.sin(a * 3)) * r; // distance to nearest of 6 arms
          const branch = Math.abs(Math.sin(a * 3 + 0.9)) * Math.abs(r - 0.1);
          const flake = Math.max(smooth(0.016, 0.006, arm), smooth(0.014, 0.004, branch) * smooth(0.16, 0.12, r)) * smooth(0.2, 0.17, r);
          m = Math.max(m, flake);
        }
        return [m * 255, 0, 0, 0.5];
      },
      false,
    ),
};

const cache = new Map<TexName, THREE.DataTexture>();

export function artTexture(name: TexName): THREE.DataTexture {
  let t = cache.get(name);
  if (!t) {
    t = recipes[name]();
    t.name = `art:${name}`;
    cache.set(name, t);
  }
  return t;
}

export function setTextureAnisotropy(a: number) {
  for (const t of cache.values()) {
    if (t.anisotropy !== a) {
      t.anisotropy = a;
      t.needsUpdate = true;
    }
  }
}

export function disposeTextures() {
  for (const t of cache.values()) t.dispose();
  cache.clear();
}
