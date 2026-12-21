// Head mesh shaped like the player's cartoon: the round head is pushed in/out by angle so that,
// seen from the front, its outline matches the face PNG's silhouette (hair volume, jaw, ears,
// glasses). The face texture is projected straight along +Z, so the drawn hair reaches exactly
// to the mesh edge instead of sitting inside a ball. Long hair (face.json) adds a drape at the
// back. One mesh per face, cached on the FaceAsset; same single draw call as the old sphere.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FaceAnalysis, FaceAsset } from './face';
import { HEAD_R } from './geometry';

export interface HeadShape {
  geometry: THREE.BufferGeometry;
  /** Face-image uv units per metre of head (texture projection scale). */
  uvPerMetre: number;
  /** Metres from the head centre to the top of the hair / the chin. */
  top: number;
  bottom: number;
  /** Width of the hair region around the top, relative to HEAD_R (hat fit). */
  crown: number;
  /** 0..1: how far hair covers the back and sides below the ears. */
  hairLow: number;
}

/** Average head radius vs. the old sphere: the face reads bigger on the TV. */
export const HEAD_GROW = 1.1;
const K_MIN = 0.8;
const K_MAX = 1.38;

function silAt(sil: Float32Array, ang: number) {
  const n = sil.length;
  const f = ((ang + Math.PI) / (Math.PI * 2)) * n - 0.5;
  const i = Math.floor(f);
  const t = f - i;
  const a = sil[((i % n) + n) % n];
  const b = sil[(((i + 1) % n) + n) % n];
  return a + (b - a) * t;
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export function buildHeadShape(a: FaceAnalysis, quality: 'low' | 'high'): HeadShape {
  const hi = quality === 'high';
  const sphere = new THREE.SphereGeometry(1, hi ? 52 : 30, hi ? 36 : 20);
  sphere.deleteAttribute('uv');
  sphere.deleteAttribute('normal');
  const base = mergeVertices(sphere);
  sphere.dispose();

  // Scale the image so the side-to-side face width (incl. hair) lands on HEAD_GROW × the old
  // head radius; hair above and the chin below then extend as far as the drawing says.
  const sil = a.sil;
  const side = (silAt(sil, 0) + silAt(sil, Math.PI) + silAt(sil, 0.25) + silAt(sil, Math.PI - 0.25)) / 4;
  let rms = 0;
  for (const r of sil) rms += r * r;
  rms = Math.sqrt(rms / sil.length);
  const ref = Math.max(side, rms * 0.9);
  const uvPerMetre = ref / (HEAD_R * HEAD_GROW);
  const k = (ang: number) => Math.min(K_MAX * HEAD_GROW, Math.max(K_MIN * HEAD_GROW, silAt(sil, ang) / uvPerMetre / HEAD_R));

  const len = a.meta?.hair?.length;
  const drape = len === 'long' ? 0.24 : len === 'medium' ? 0.1 : 0;
  const hairLow = len === 'long' ? 1 : len === 'medium' ? 0.55 : len === 'none' || len === 'buzz' ? -0.4 : 0;

  const pos = base.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const rho2 = x * x + y * y;
    const kk = k(Math.atan2(y, x));
    let px = x * kk * HEAD_R;
    let py = y * kk * HEAD_R;
    // depth follows the outline a little so big hair is round, but the face (front pole) stays put
    const pz = z * HEAD_R * (1 + (kk - HEAD_GROW) * 0.45 * rho2 + (HEAD_GROW - 1) * 0.8);
    if (drape > 0) {
      // hair hanging down behind the head and neck, slightly fuller at the bottom
      const back = smooth(0.35, -0.45, z);
      const low = smooth(0.15, -0.85, y);
      py -= drape * back * low;
      px *= 1 + 0.1 * back * low;
    }
    pos.setXYZ(i, px, py, pz);
  }
  base.computeVertexNormals();
  base.computeBoundingSphere();
  let crown = 0;
  for (let t = 0; t <= 8; t++) crown += k(Math.PI * (0.28 + 0.44 * (t / 8)));
  return {
    geometry: base,
    uvPerMetre,
    top: k(Math.PI / 2) * HEAD_R,
    bottom: k(-Math.PI / 2) * HEAD_R,
    crown: crown / 9,
    hairLow,
  };
}

/** Cached per face asset + quality; disposed together with the face (see face.ts). */
export function headShapeFor(asset: FaceAsset, quality: 'low' | 'high'): HeadShape {
  const shapes = (asset.shapes ??= {});
  return (shapes[quality] ??= buildHeadShape(asset.analysis, quality));
}
