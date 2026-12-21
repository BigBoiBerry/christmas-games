// Named materials + gift wrap. Cached and shared: the same (name, color, tileSize) returns the
// same instance, so programs and textures are shared across every round.
import * as THREE from 'three';
import type { MaterialName, MaterialOptions } from './types';
import { applyArtShader, type ArtFeatures } from './shaders';
import { artTexture, type TexName } from './textures';

interface Recipe {
  color: THREE.ColorRepresentation;
  tex?: TexName;
  tile: number; // default metres per tile
  bump?: number;
  roughness: number;
  metalness?: number;
  sparkle?: number;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  envMapIntensity?: number;
  rim?: number;
  shine?: number;
  ice?: boolean;
  candy?: boolean;
  flatShading?: boolean;
}

export const RECIPES: Record<MaterialName, Recipe> = {
  snow: { color: '#ffffff', tex: 'snow', tile: 3, bump: 0.9, roughness: 0.82, sparkle: 1, rim: 0.7, envMapIntensity: 0.9 },
  'packed-snow': { color: '#f6f9ff', tex: 'packed-snow', tile: 2.5, bump: 0.6, roughness: 0.75, sparkle: 0.35, rim: 0.6 },
  ice: { color: '#ffffff', tex: 'ice', tile: 3, bump: 0.35, roughness: 0.08, metalness: 0.0, sparkle: 0.6, envMapIntensity: 1.6, ice: true, rim: 0.4 },
  'candy-stripe': { color: '#e8283c', tile: 0.55, bump: 0.6, roughness: 0.28, candy: true, envMapIntensity: 1.1, rim: 0.8 },
  gingerbread: { color: '#ffffff', tex: 'gingerbread', tile: 1.6, bump: 1.4, roughness: 0.72, rim: 0.9 },
  icing: { color: '#ffffff', tex: 'icing', tile: 1.5, bump: 0.8, roughness: 0.45, sparkle: 0.25, rim: 0.7 },
  wood: { color: '#ffffff', tex: 'wood', tile: 1.6, bump: 1.2, roughness: 0.7, rim: 0.9 },
  'dark-wood': { color: '#6e4b37', tex: 'wood', tile: 1.6, bump: 1.2, roughness: 0.7, rim: 0.9 },
  metal: { color: '#ffffff', tex: 'metal', tile: 1, bump: 0.25, roughness: 0.32, metalness: 0.9, envMapIntensity: 1.5, rim: 0.7, shine: 0.9 },
  gold: { color: '#ffc94a', tex: 'gold', tile: 0.6, bump: 0.3, roughness: 0.2, metalness: 1, envMapIntensity: 1.8, rim: 1.2, emissive: '#5a3a00', emissiveIntensity: 0.35, shine: 1.6 },
  'red-plastic': { color: '#e1262f', tex: 'plastic', tile: 2, bump: 0.15, roughness: 0.3, envMapIntensity: 1.1, rim: 1 },
  'green-plastic': { color: '#1f9d55', tex: 'plastic', tile: 2, bump: 0.15, roughness: 0.3, envMapIntensity: 1.1, rim: 1 },
  'felt-red': { color: '#c8202b', tex: 'felt', tile: 0.6, bump: 0.7, roughness: 0.95, rim: 1.6 },
  'felt-green': { color: '#17784a', tex: 'felt', tile: 0.6, bump: 0.7, roughness: 0.95, rim: 1.6 },
  pine: { color: '#ffffff', tex: 'pine', tile: 0.8, bump: 0.9, roughness: 0.85, rim: 1.2 },
  rubber: { color: '#ffffff', tex: 'rubber', tile: 1.2, bump: 1.0, roughness: 0.65, rim: 0.4 },
  water: { color: '#1b4a6e', tile: 14, roughness: 0.06, envMapIntensity: 1.5, rim: 0.3 },
  'glow-warm': { color: '#ffe2a8', roughness: 0.5, emissive: '#ffb64a', emissiveIntensity: 5, tile: 1, rim: 0 },
  'glow-cold': { color: '#dff4ff', roughness: 0.5, emissive: '#7cc8ff', emissiveIntensity: 5, tile: 1, rim: 0 },
};

const cache = new Map<string, THREE.Material>();
const owned = new Set<THREE.Material>();

/** Global multiplier for emissive "glow" materials (per preset: brighter at night). */
const glowMats: THREE.MeshStandardMaterial[] = [];
let glowScale = 1;

export function setGlowScale(s: number) {
  glowScale = s;
  for (const m of glowMats) m.emissiveIntensity = (m.userData.baseEmissive as number) * s;
}

export function getMaterial(name: MaterialName, opts?: MaterialOptions): THREE.Material {
  const r = RECIPES[name] ?? RECIPES['red-plastic'];
  const colorKey = opts?.color !== undefined ? new THREE.Color(opts.color).getHexString() : '';
  const tile = opts?.tileSize ?? r.tile;
  const key = `${name}|${colorKey}|${tile}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const m = createMaterial(name, opts);
  cache.set(key, m);
  owned.add(m);
  return m;
}

/** Uncached material (caller owns and disposes it). */
export function createMaterial(name: MaterialName, opts?: MaterialOptions): THREE.MeshStandardMaterial {
  const r = RECIPES[name] ?? RECIPES['red-plastic'];
  const tile = opts?.tileSize ?? r.tile;

  const m = new THREE.MeshStandardMaterial({
    color: r.candy ? '#ffffff' : (opts?.color ?? r.color),
    roughness: r.roughness,
    metalness: r.metalness ?? 0,
    envMapIntensity: r.envMapIntensity ?? 1,
  });
  m.name = `art:${name}`;
  if (r.emissive && !name.startsWith('glow')) {
    // subtle self-shine (gold): constant, not affected by the night glow scale
    m.emissive.set(r.emissive);
    m.emissiveIntensity = r.emissiveIntensity ?? 0.3;
  } else if (r.emissive) {
    // glow: the emissive follows the override colour so e.g. green fairy lights work
    m.emissive.set(opts?.color ?? r.emissive);
    m.userData.baseEmissive = r.emissiveIntensity ?? 3;
    m.emissiveIntensity = m.userData.baseEmissive * glowScale;
    if (opts?.color) m.color.set(opts.color).lerp(new THREE.Color('#ffffff'), 0.5);
    glowMats.push(m);
  }
  const f: ArtFeatures = {
    tex: r.tex ? artTexture(r.tex) : null,
    tile,
    bump: r.bump ?? 0,
    sparkle: r.sparkle ?? 0,
    ice: r.ice,
    rim: r.rim ?? 1,
    shine: r.shine ?? 0,
  };
  if (r.candy) {
    f.candy = { stripe: new THREE.Color(opts?.color ?? r.color), base: new THREE.Color('#fff6ee'), turns: 2 };
  }
  applyArtShader(m, f);
  return m;
}

// ---- gift wrap ---------------------------------------------------------------------------------

const PATTERNS: TexName[] = ['gift-dots', 'gift-stripes', 'gift-stars', 'gift-flakes'];

export function getGiftWrap(color: THREE.ColorRepresentation, ribbon?: THREE.ColorRepresentation): THREE.Material {
  const base = new THREE.Color(color);
  const rib = new THREE.Color(ribbon ?? '#ffd54a');
  const key = `gift|${base.getHexString()}|${rib.getHexString()}`;
  const hit = cache.get(key);
  if (hit) return hit;
  // pattern + pattern colour chosen deterministically from the colour
  const h = parseInt(base.getHexString(), 16);
  const pattern = PATTERNS[(h ^ (h >> 7) ^ (h >> 15)) % PATTERNS.length];
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  const patternColor =
    hsl.l > 0.6 ? base.clone().offsetHSL(0, 0.05, -0.22) : (h & 1) === 0 ? new THREE.Color('#fff7ea') : base.clone().offsetHSL(0.0, -0.1, 0.22);
  const m = new THREE.MeshStandardMaterial({ color: base, roughness: 0.42, envMapIntensity: 1.0 });
  m.name = 'art:gift';
  applyArtShader(m, {
    tile: 0.5,
    bump: 0.7,
    rim: 1,
    gift: { pattern: artTexture(pattern), patternColor, ribbon: rib, ribbonWidth: 0.055 },
  });
  cache.set(key, m);
  owned.add(m);
  return m;
}

export function disposeMaterials() {
  for (const m of owned) m.dispose();
  owned.clear();
  cache.clear();
  glowMats.length = 0;
}

// ---- internal finishes for the Norwegian props/scenery (not part of the MaterialName contract) ----

export type Finish = 'painted' | 'straw' | 'bark' | 'cloth' | 'stone' | 'cheese' | 'dough';
const FINISH: Record<Finish, { tex: TexName | null; tile: number; bump: number; roughness: number; rim: number; sparkle?: number; env?: number }> = {
  painted: { tex: 'planks', tile: 1.2, bump: 1.1, roughness: 0.72, rim: 0.9 },
  straw: { tex: 'straw', tile: 0.5, bump: 1.4, roughness: 0.85, rim: 1.3 },
  bark: { tex: 'bark', tile: 1.0, bump: 0.8, roughness: 0.8, rim: 0.8 },
  cloth: { tex: 'felt', tile: 0.4, bump: 0.9, roughness: 0.95, rim: 1.2 },
  stone: { tex: 'snow', tile: 1.2, bump: 1.6, roughness: 0.9, rim: 0.7 },
  cheese: { tex: 'plastic', tile: 1.0, bump: 0.25, roughness: 0.42, rim: 0.9, env: 1.0 },
  dough: { tex: 'felt', tile: 0.25, bump: 0.6, roughness: 0.7, rim: 1.0 },
};

/** Cached tinted finish (painted planks, straw, birch bark, wool cloth, stone, cheese, dough). */
export function getFinish(kind: Finish, color: THREE.ColorRepresentation, tileSize?: number): THREE.Material {
  const f = FINISH[kind];
  const tile = tileSize ?? f.tile;
  const key = `finish|${kind}|${new THREE.Color(color).getHexString()}|${tile}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const m = new THREE.MeshStandardMaterial({ color, roughness: f.roughness, envMapIntensity: f.env ?? 0.8 });
  m.name = `art:${kind}`;
  applyArtShader(m, { tex: f.tex ? artTexture(f.tex) : null, tile, bump: f.bump, sparkle: f.sparkle ?? 0, rim: f.rim, shine: 0 });
  cache.set(key, m);
  owned.add(m);
  return m;
}

/** Uncached finish (caller owns it): e.g. a recolourable flag cloth. Shares the cached program. */
export function createFinish(kind: Finish, color: THREE.ColorRepresentation, tileSize?: number): THREE.MeshStandardMaterial {
  const f = FINISH[kind];
  const m = new THREE.MeshStandardMaterial({ color, roughness: f.roughness, envMapIntensity: f.env ?? 0.8 });
  m.name = `art:${kind}`;
  applyArtShader(m, { tex: f.tex ? artTexture(f.tex) : null, tile: tileSize ?? f.tile, bump: f.bump, sparkle: f.sparkle ?? 0, rim: f.rim, shine: 0 });
  return m;
}
