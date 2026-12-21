// Faces: loading + analysing the AI cartoon face PNG, and drawing the procedural fallback face.
//
// Every face (AI or fallback) goes through the same analysis so the head shader can
//  * fit the drawn head (alpha bounding box) onto the front of the sphere, and
//  * colour the sides/back of the sphere with the colours found just inside the face's
//    silhouette (hair at the top, cheeks/jaw lower down) → one seamless round head.
import * as THREE from 'three';
import type { AvatarRef } from '../../../shared/protocol';
import type { HeadShape } from './headshape';
import { HAIR_COLORS, SKIN_TONES, pick } from './util';

export const EDGE_BUCKETS = 64;

export interface FaceAnalysis {
  /** Centre of the head's alpha bbox in image uv (x right, y DOWN), 0..1. */
  cx: number;
  cy: number;
  /** max(bbox width, bbox height) in uv units. */
  size: number;
  /** Bottom of the head in image uv (y down) when a neck/shoulders were cut off; 1 = no cut. */
  chin: number;
  /** Edge colours by angle (atan2(y_up, x) mapped to 0..1), sRGB bytes RGBA. */
  edge: Uint8Array;
  hair: THREE.Color;
  skin: THREE.Color;
  /** Silhouette radius from (cx, cy) by angle (same buckets as `edge`), uv units. */
  sil: Float32Array;
  /** From the avatar's face.json sidecar (hair length for the back-of-head drape). */
  meta?: FaceMeta;
}

/** Written by server/avatar next to face.png. All optional. */
export interface FaceMeta {
  hair?: { length?: 'none' | 'buzz' | 'short' | 'medium' | 'long'; volume?: 'flat' | 'normal' | 'big' };
  glasses?: boolean;
}

export interface FaceAsset {
  texture: THREE.Texture;
  edgeTexture: THREE.DataTexture;
  analysis: FaceAnalysis;
  /** Head meshes shaped to this face (built lazily, see headshape.ts). */
  shapes?: Partial<Record<'low' | 'high', HeadShape>>;
  dispose(): void;
}

function disposeShapes(f: FaceAsset) {
  for (const s of Object.values(f.shapes ?? {})) s?.geometry.dispose();
  f.shapes = undefined;
}

// ---------------------------------------------------------------------------
// Analysis

const ANALYSIS_RES = 128;

export function analyzeFace(img: CanvasImageSource, srcW: number, srcH: number): FaceAnalysis | null {
  const N = ANALYSIS_RES;
  const cv = document.createElement('canvas');
  cv.width = N;
  cv.height = N;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  // letterbox non-square images into the square
  const s = Math.min(N / srcW, N / srcH);
  const dw = srcW * s;
  const dh = srcH * s;
  ctx.drawImage(img, (N - dw) / 2, (N - dh) / 2, dw, dh);
  const px = ctx.getImageData(0, 0, N, N).data;
  const A = (x: number, y: number) => px[(y * N + x) * 4 + 3];

  let x0 = N,
    y0 = N,
    x1 = -1,
    y1 = -1,
    opaque = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (A(x, y) > 128) {
        opaque++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  let neckCut = false;
  // If the image includes a neck / shoulders below the chin, cut the bbox at the neck:
  // find the widest row (cheeks/ears) and walk down until the silhouette narrows sharply.
  if (x1 >= 0) {
    const rowW = new Array<number>(N).fill(0);
    for (let y = y0; y <= y1; y++) {
      let a = -1;
      let b = -1;
      for (let x = 0; x < N; x++) {
        if (A(x, y) > 128) {
          if (a < 0) a = x;
          b = x;
        }
      }
      rowW[y] = a < 0 ? 0 : b - a + 1;
    }
    // scan down with a running max (shoulders may be wider than the head, so no global max);
    // the first sharp narrowing in the lower part of the head is the chin/neck
    let maxW = 0;
    let ny = -1;
    for (let y = y0; y <= y1; y++) {
      if (rowW[y] > maxW) maxW = rowW[y];
      else if (rowW[y] < maxW * 0.6 && y - y0 > (y1 - y0) * 0.4) {
        ny = y;
        break;
      }
    }
    if (ny >= 0) {
      let neckW = rowW[ny];
      let widenY = -1;
      for (let y = ny; y <= y1; y++) {
        if (rowW[y] < neckW) neckW = rowW[y];
        if (rowW[y] > neckW * 1.5 && rowW[y] > maxW * 0.5) {
          widenY = y;
          break;
        }
      }
      const offBottom = y1 >= N - 2 && rowW[y1] > maxW * 0.2;
      if (neckW > 0 && (widenY >= 0 || offBottom)) {
        // jaw/neck junction: where the profile stops narrowing; the chin overlaps the neck a bit
        let jy = ny;
        while (jy < y1 && rowW[jy] > neckW * 1.15) jy++;
        const cut = Math.min(y1, jy + Math.round((jy - y0) * 0.05));
        if (cut < y1) {
          y1 = cut;
          neckCut = true;
          x0 = N;
          x1 = -1;
          for (let y = y0; y <= y1; y++) {
            for (let x = 0; x < N; x++) {
              if (A(x, y) > 128) {
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
              }
            }
          }
        }
      }
    }
  }
  const fullyOpaque = opaque > N * N * 0.97;
  if (x1 < 0 || opaque < N * N * 0.04) return null;
  if (fullyOpaque) {
    // no transparency (e.g. a JPEG-ish face): assume the head fills ~80%, centred
    x0 = y0 = Math.round(N * 0.1);
    x1 = y1 = Math.round(N * 0.9);
  }
  const cx = (x0 + x1 + 1) / 2;
  const cy = (y0 + y1 + 1) / 2;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;

  // average colour of a disc
  const sample = (sx: number, sy: number, r: number, out: number[]) => {
    let n = 0;
    let rr = 0,
      gg = 0,
      bb = 0;
    for (let y = Math.max(0, Math.floor(sy - r)); y <= Math.min(y1, Math.ceil(sy + r)); y++) {
      for (let x = Math.max(0, Math.floor(sx - r)); x <= Math.min(N - 1, Math.ceil(sx + r)); x++) {
        if ((x - sx) ** 2 + (y - sy) ** 2 > r * r) continue;
        const i = (y * N + x) * 4;
        if (px[i + 3] < 200) continue;
        rr += px[i];
        gg += px[i + 1];
        bb += px[i + 2];
        n++;
      }
    }
    if (n === 0) return false;
    out[0] = rr / n;
    out[1] = gg / n;
    out[2] = bb / n;
    return true;
  };

  // edge colours: march outward along rays, sample a little inside the silhouette
  const edge = new Uint8Array(EDGE_BUCKETS * 4);
  const raw: number[][] = [];
  const tmp = [0, 0, 0];
  const maxR = Math.max(w, h) * 0.75;
  for (let k = 0; k < EDGE_BUCKETS; k++) {
    const ang = ((k + 0.5) / EDGE_BUCKETS) * Math.PI * 2 - Math.PI; // atan2(yUp, x)
    const dx = Math.cos(ang);
    const dy = -Math.sin(ang);
    // ellipse-normalised march so tall heads are handled
    let last = -1;
    for (let r = 0; r < maxR; r += 0.5) {
      const x = Math.round(cx + dx * r * (w / Math.max(w, h)));
      const y = Math.round(cy + dy * r * (h / Math.max(w, h)));
      if (x < 0 || y < 0 || x >= N || y >= N || y > y1) break;
      if (A(x, y) > 160) last = r;
    }
    let col = [200, 160, 130];
    if (last > 0) {
      const back = Math.max(3, last * 0.07);
      const r = last - back;
      const sx = cx + dx * r * (w / Math.max(w, h));
      const sy = cy + dy * r * (h / Math.max(w, h));
      if (sample(sx, sy, 2.2, tmp)) col = [...tmp];
    }
    raw.push(col);
  }
  // circular smoothing
  for (let k = 0; k < EDGE_BUCKETS; k++) {
    const acc = [0, 0, 0];
    let wsum = 0;
    for (let j = -2; j <= 2; j++) {
      const c = raw[(k + j + EDGE_BUCKETS) % EDGE_BUCKETS];
      const wt = 3 - Math.abs(j);
      acc[0] += c[0] * wt;
      acc[1] += c[1] * wt;
      acc[2] += c[2] * wt;
      wsum += wt;
    }
    edge[k * 4] = acc[0] / wsum;
    edge[k * 4 + 1] = acc[1] / wsum;
    edge[k * 4 + 2] = acc[2] / wsum;
    edge[k * 4 + 3] = 255;
  }

  // silhouette: plain polar radius of the opaque region (true angles, not ellipse-normalised),
  // above the chin cut. Gaps between curls are bridged by taking the outermost opaque pixel.
  const sil = new Float32Array(EDGE_BUCKETS);
  const silRaw: number[] = [];
  const reach = Math.hypot(w, h);
  for (let k = 0; k < EDGE_BUCKETS; k++) {
    const ang = ((k + 0.5) / EDGE_BUCKETS) * Math.PI * 2 - Math.PI;
    const dx = Math.cos(ang);
    const dy = -Math.sin(ang);
    let last = 0;
    for (let r = 0; r < reach; r += 0.5) {
      const x = Math.round(cx + dx * r);
      const y = Math.round(cy + dy * r);
      if (x < 0 || y < 0 || x >= N || y >= N || y > y1) break;
      if (A(x, y) > 128) last = r;
    }
    silRaw.push(Math.max(last, 0.5) + 0.5);
  }
  for (let k = 0; k < EDGE_BUCKETS; k++) {
    let acc = 0;
    let wsum = 0;
    for (let j = -2; j <= 2; j++) {
      const wt = 3 - Math.abs(j);
      acc += silRaw[(k + j + EDGE_BUCKETS) % EDGE_BUCKETS] * wt;
      wsum += wt;
    }
    sil[k] = acc / wsum / N;
  }
  if (fullyOpaque) sil.fill(0.4);

  // hair = edge colours around the top; skin = cheeks
  const hairAcc = [0, 0, 0];
  let hn = 0;
  for (let k = 0; k < EDGE_BUCKETS; k++) {
    const ang = ((k + 0.5) / EDGE_BUCKETS) * Math.PI * 2 - Math.PI;
    if (ang > Math.PI * 0.3 && ang < Math.PI * 0.7) {
      hairAcc[0] += edge[k * 4];
      hairAcc[1] += edge[k * 4 + 1];
      hairAcc[2] += edge[k * 4 + 2];
      hn++;
    }
  }
  const skinAcc = [0, 0, 0];
  let sn = 0;
  for (const [ox, oy] of [
    [-0.26, 0.14],
    [0.26, 0.14],
    [0, 0.33],
  ]) {
    if (sample(cx + ox * w, cy + oy * h, 3, tmp)) {
      skinAcc[0] += tmp[0];
      skinAcc[1] += tmp[1];
      skinAcc[2] += tmp[2];
      sn++;
    }
  }
  const toColor = (c: number[], n: number, fallback: string) =>
    n > 0
      ? new THREE.Color().setRGB(c[0] / n / 255, c[1] / n / 255, c[2] / n / 255, THREE.SRGBColorSpace)
      : new THREE.Color(fallback);

  return {
    cx: cx / N,
    cy: cy / N,
    size: Math.max(w, h) / N,
    chin: neckCut ? (y1 + 1) / N : 1,
    edge,
    hair: toColor(hairAcc, hn, '#4a2f1d'),
    skin: toColor(skinAcc, sn, '#f1c3a1'),
    sil,
  };
}

function makeEdgeTexture(edge: Uint8Array) {
  const t = new THREE.DataTexture(edge, EDGE_BUCKETS, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

function configureFaceTexture(t: THREE.Texture) {
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Loading AI faces (ref-counted by URL so re-created characters reuse the GPU texture)

const faceCache = new Map<string, { refs: number; promise: Promise<FaceAsset>; value?: FaceAsset }>();

export function acquireFace(url: string): Promise<FaceAsset> {
  let e = faceCache.get(url);
  if (!e) {
    const metaUrl = /\/face\.png(\?.*)?$/.test(url) ? url.replace(/\/face\.png(\?.*)?$/, '/face.json') : null;
    const meta: Promise<FaceMeta | undefined> = metaUrl
      ? fetch(metaUrl).then((r) => (r.ok ? r.json() : undefined)).catch(() => undefined)
      : Promise.resolve(undefined);
    const promise = new THREE.TextureLoader().loadAsync(url).then(async (texture) => {
      configureFaceTexture(texture);
      const img = texture.image as HTMLImageElement | ImageBitmap;
      const iw = (img as HTMLImageElement).naturalWidth || img.width;
      const ih = (img as HTMLImageElement).naturalHeight || img.height;
      const analysis = analyzeFace(img, iw, ih);
      if (!analysis) {
        texture.dispose();
        throw new Error(`face image has no usable content: ${url}`);
      }
      const m = await meta;
      if (m && typeof m === 'object') analysis.meta = m;
      const edgeTexture = makeEdgeTexture(analysis.edge);
      const asset: FaceAsset = {
        texture,
        edgeTexture,
        analysis,
        dispose() {
          texture.dispose();
          edgeTexture.dispose();
          disposeShapes(asset);
        },
      };
      return asset;
    });
    const entry: { refs: number; promise: Promise<FaceAsset>; value?: FaceAsset } = { refs: 0, promise };
    e = entry;
    faceCache.set(url, entry);
    promise.then(
      (v) => (entry.value = v),
      () => faceCache.delete(url),
    );
  }
  e.refs++;
  return e.promise;
}

export function releaseFace(url: string) {
  const e = faceCache.get(url);
  if (!e) return;
  if (--e.refs <= 0) {
    faceCache.delete(url);
    if (e.value) e.value.dispose();
    else e.promise.then((f) => f.dispose()).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Procedural fallback face (also the "no selfie yet" look). Same format as AI faces:
// 512² transparent PNG-like canvas, head filling ~80%.

export interface FallbackStyle {
  skin: string;
  hair: string;
  eyes: string;
  hairStyle: number;
  freckles: boolean;
}

export function fallbackStyle(id: string, avatar?: AvatarRef): FallbackStyle {
  const eyes = ['#5b3a24', '#3d6fa8', '#3f7d4e', '#6b4a2b', '#2f2a26'];
  return {
    skin: avatar?.palette?.skin ?? SKIN_TONES[pick(id, 'skin', SKIN_TONES.length)],
    hair: avatar?.palette?.hair ?? HAIR_COLORS[pick(id, 'hair', HAIR_COLORS.length)],
    eyes: eyes[pick(id, 'eyes', eyes.length)],
    hairStyle: pick(id, 'hairstyle', 3),
    freckles: pick(id, 'freckles', 4) === 0,
  };
}

const shade = (hex: string, amt: number) => {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amt)));
  return `#${c.getHexString()}`;
};

export type FallbackExpression = 'open' | 'blink';

export function drawFallbackFace(style: FallbackStyle, expr: FallbackExpression, size = 512): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d')!;
  g.scale(size / 512, size / 512);
  const cx = 256;
  const cy = 262;
  const R = 198;
  const ink = '#3a2218';

  // ears
  for (const s of [-1, 1]) {
    g.fillStyle = shade(style.skin, -0.06);
    g.beginPath();
    g.ellipse(cx + s * 190, cy + 30, 36, 42, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = shade(style.skin, -0.14);
    g.beginPath();
    g.ellipse(cx + s * 196, cy + 32, 17, 23, 0, 0, Math.PI * 2);
    g.fill();
  }
  // head
  const hg = g.createRadialGradient(cx - 50, cy - 70, 20, cx, cy, R * 1.15);
  hg.addColorStop(0, shade(style.skin, 0.07));
  hg.addColorStop(0.62, style.skin);
  hg.addColorStop(1, shade(style.skin, -0.1));
  g.fillStyle = hg;
  g.beginPath();
  g.ellipse(cx, cy, R + 6, R, 0, 0, Math.PI * 2);
  g.fill();

  // hair cap + fringe
  const hairG = g.createLinearGradient(0, cy - R - 20, 0, cy - 40);
  hairG.addColorStop(0, shade(style.hair, 0.1));
  hairG.addColorStop(1, shade(style.hair, -0.05));
  g.fillStyle = hairG;
  g.beginPath();
  const top = R + 16;
  g.ellipse(cx, cy - 6, top + 4, top, 0, Math.PI - 0.12, Math.PI * 2 + 0.12);
  if (style.hairStyle === 0) {
    // side-swept fringe
    g.quadraticCurveTo(cx + 196, cy - 60, cx + 150, cy - 92);
    g.quadraticCurveTo(cx + 110, cy - 70, cx + 70, cy - 112);
    g.quadraticCurveTo(cx + 20, cy - 70, cx - 40, cy - 118);
    g.quadraticCurveTo(cx - 100, cy - 80, cx - 150, cy - 96);
    g.quadraticCurveTo(cx - 190, cy - 60, cx - 206, cy + 10);
  } else if (style.hairStyle === 1) {
    // straight bangs
    g.quadraticCurveTo(cx + 200, cy - 70, cx + 160, cy - 82);
    g.quadraticCurveTo(cx, cy - 66, cx - 160, cy - 82);
    g.quadraticCurveTo(cx - 200, cy - 70, cx - 206, cy + 10);
  } else {
    // curly / tufty
    const n = 7;
    let px = cx + 200;
    let py = cy - 30;
    g.lineTo(px, py);
    for (let i = 0; i < n; i++) {
      const t = (i + 1) / n;
      const nx = cx + 200 - 400 * t;
      const ny = cy - 30 - Math.sin(t * Math.PI) * 80;
      g.quadraticCurveTo((px + nx) / 2, (py + ny) / 2 + 34, nx, ny);
      px = nx;
      py = ny;
    }
  }
  g.closePath();
  g.fill();
  // hair shine
  g.strokeStyle = 'rgba(255,255,255,0.22)';
  g.lineWidth = 14;
  g.lineCap = 'round';
  g.beginPath();
  g.ellipse(cx - 10, cy - 14, top - 30, top - 34, 0, Math.PI * 1.18, Math.PI * 1.42);
  g.stroke();
  if (style.hairStyle === 0) {
    // cowlick
    g.fillStyle = style.hair;
    g.beginPath();
    g.moveTo(cx - 10, cy - top + 4);
    g.quadraticCurveTo(cx + 10, cy - top - 50, cx + 46, cy - top - 34);
    g.quadraticCurveTo(cx + 18, cy - top - 22, cx + 22, cy - top + 6);
    g.fill();
  }

  // cheeks
  for (const s of [-1, 1]) {
    const cg = g.createRadialGradient(cx + s * 122, cy + 88, 4, cx + s * 122, cy + 88, 52);
    cg.addColorStop(0, 'rgba(255,120,130,0.55)');
    cg.addColorStop(1, 'rgba(255,120,130,0)');
    g.fillStyle = cg;
    g.beginPath();
    g.arc(cx + s * 122, cy + 88, 52, 0, Math.PI * 2);
    g.fill();
  }
  if (style.freckles) {
    g.fillStyle = shade(style.skin, -0.22);
    for (const [fx, fy] of [
      [-110, 70],
      [-128, 84],
      [-100, 92],
      [110, 70],
      [128, 84],
      [100, 92],
    ]) {
      g.beginPath();
      g.arc(cx + fx, cy + fy, 4, 0, Math.PI * 2);
      g.fill();
    }
  }

  // eyes
  for (const s of [-1, 1]) {
    const ex = cx + s * 76;
    const ey = cy + 18;
    if (expr === 'blink') {
      g.strokeStyle = ink;
      g.lineWidth = 9;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(ex - 40, ey + 6);
      g.quadraticCurveTo(ex, ey + 30, ex + 40, ey + 6);
      g.stroke();
    } else {
      g.save();
      g.beginPath();
      g.ellipse(ex, ey, 42, 50, 0, 0, Math.PI * 2);
      g.fillStyle = '#ffffff';
      g.fill();
      g.clip();
      const ig = g.createRadialGradient(ex - s * 2, ey + 6, 6, ex - s * 2, ey + 8, 36);
      ig.addColorStop(0, shade(style.eyes, 0.15));
      ig.addColorStop(1, shade(style.eyes, -0.12));
      g.fillStyle = ig;
      g.beginPath();
      g.arc(ex - s * 3, ey + 8, 33, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#16100d';
      g.beginPath();
      g.arc(ex - s * 3, ey + 8, 18, 0, Math.PI * 2);
      g.fill();
      // lid shadow
      g.fillStyle = 'rgba(80,40,30,0.18)';
      g.beginPath();
      g.ellipse(ex, ey - 46, 50, 22, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(ex - 14, ey - 6, 12, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(ex + 12, ey + 22, 5.5, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = ink;
      g.lineWidth = 5;
      g.beginPath();
      g.ellipse(ex, ey, 42, 50, 0, 0, Math.PI * 2);
      g.stroke();
      // upper lash line
      g.lineWidth = 9;
      g.lineCap = 'round';
      g.beginPath();
      g.ellipse(ex, ey, 43, 51, 0, Math.PI * 1.12, Math.PI * 1.88);
      g.stroke();
      g.beginPath();
      g.moveTo(ex + s * 38, ey - 26);
      g.lineTo(ex + s * 52, ey - 36);
      g.stroke();
    }
    // eyebrows
    g.strokeStyle = shade(style.hair, -0.08);
    g.lineWidth = 13;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(ex - 34, ey - 70);
    g.quadraticCurveTo(ex + s * 4, ey - 92, ex + 36, ey - 72);
    g.stroke();
  }

  // nose
  g.fillStyle = shade(style.skin, -0.12);
  g.beginPath();
  g.ellipse(cx, cy + 74, 15, 10, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.45)';
  g.beginPath();
  g.arc(cx - 5, cy + 70, 4, 0, Math.PI * 2);
  g.fill();

  // open smile
  const my = cy + 108;
  g.save();
  g.beginPath();
  g.moveTo(cx - 60, my);
  g.quadraticCurveTo(cx, my + 14, cx + 60, my);
  g.bezierCurveTo(cx + 54, my + 74, cx - 54, my + 74, cx - 60, my);
  g.closePath();
  g.fillStyle = '#6e1e2b';
  g.fill();
  g.clip();
  g.fillStyle = '#f07080';
  g.beginPath();
  g.ellipse(cx, my + 60, 36, 22, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.fillRect(cx - 60, my - 4, 120, 18);
  g.restore();
  g.strokeStyle = ink;
  g.lineWidth = 6;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(cx - 60, my);
  g.quadraticCurveTo(cx, my + 14, cx + 60, my);
  g.bezierCurveTo(cx + 54, my + 74, cx - 54, my + 74, cx - 60, my);
  g.closePath();
  g.stroke();
  return cv;
}

export interface FallbackFace {
  open: FaceAsset;
  blink: THREE.Texture;
  dispose(): void;
}

export function createFallbackFace(id: string, avatar?: AvatarRef, size = 512): FallbackFace {
  const style = fallbackStyle(id, avatar);
  const openCv = drawFallbackFace(style, 'open', size);
  const blinkCv = drawFallbackFace(style, 'blink', size);
  const open = new THREE.CanvasTexture(openCv);
  const blink = new THREE.CanvasTexture(blinkCv);
  configureFaceTexture(open);
  configureFaceTexture(blink);
  const analysis = analyzeFace(openCv, size, size)!;
  const edgeTexture = makeEdgeTexture(analysis.edge);
  return {
    open: {
      texture: open,
      edgeTexture,
      analysis,
      dispose() {},
    },
    blink,
    dispose() {
      open.dispose();
      blink.dispose();
      edgeTexture.dispose();
      disposeShapes(this.open);
    },
  };
}
