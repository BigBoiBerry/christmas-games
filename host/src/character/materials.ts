// Character materials: MeshStandardMaterial + small shader injections so the characters
// sit in whatever lighting the art kit provides, while getting:
//  * body: knitted-sweater shading (stitches, ribbing, motif bands), fur, felt, gold;
//    all parts of the outfit in ONE draw call, coloured per-player via uniforms.
//  * head: the player's cartoon face projected on the front of the sphere, blended into
//    hair / skin colours sampled from the face edge so it reads as one round head.
// Programs are shared between all characters (same onBeforeCompile + cache key).
import * as THREE from 'three';
import { MODE } from './geometry';
import type { OutfitColors } from './util';
import { shared } from './geometry';

// ---------------------------------------------------------------------------
// Sweater designs (stitch maps). 64 stitches around (u = 0.5 is the front), 32 rows.

const W = 64;
const ROWS = 32;
export const DESIGN_COUNT = 4;

const MOTIFS: string[][] = [
  // snowflake
  ['....a....', '.a..a..a.', '..a.a.a..', '...aaa...', 'aaaa.aaaa', '...aaa...', '..a.a.a..', '.a..a..a.', '....a....'],
  // christmas tree with baubles
  [
    '.....a.....',
    '....bbb....',
    '...bbabb...',
    '....bbb....',
    '...bbbbb...',
    '..babbbab..',
    '.bbbbbbbbb.',
    '.....a.....',
    '....aaa....',
  ],
  // reindeer
  [
    '........a..a.',
    '.........aa..',
    '.........aa..',
    '........aaab.',
    '.aaaaaaaaaa..',
    'aaaaaaaaaa...',
    '.aaaaaaaa....',
    '.a..a..a..a..',
    '.a..a..a..a..',
  ],
  // star
  ['....a....', '....a....', '...aaa...', 'aaaaaaaaa', '.aaaaaaa.', '..aaaaa..', '..aa.aa..', '.aa...aa.', '.a.....a.'],
];

function buildDesignTexture(): THREE.DataTexture {
  const data = new Uint8Array(W * ROWS * DESIGN_COUNT * 4);
  const set = (d: number, x: number, row: number, ch: number) => {
    const xx = ((x % W) + W) % W;
    const i = ((d * ROWS + row) * W + xx) * 4;
    data[i + ch] = 255;
  };
  for (let d = 0; d < DESIGN_COUNT; d++) {
    for (let x = 0; x < W; x++) {
      for (let r = 0; r < ROWS; r++) data[((d * ROWS + r) * W + x) * 4 + 3] = 255;
      for (let r = 0; r <= 3; r++) set(d, x, r, 2); // hem rib
      if (x % 4 === 2) set(d, x, 5, 1);
      if (x % 4 === 0) set(d, x, 6, 0);
      if (x % 2 === 1) set(d, x, 7, 0);
      if (x % 4 === 2) set(d, x, 8, 0);
      if (x % 4 === 0) set(d, x, 20, 0);
      if (x % 2 === 1) set(d, x, 21, 0);
      if (x % 4 === 2) set(d, x, 22, 0);
      if (x % 4 === 0) set(d, x, 23, 1);
      if (x % 8 === 3) set(d, x, 26, 0);
      if (x % 8 === 7) set(d, x, 29, 0);
    }
    const motif = MOTIFS[d];
    const mw = motif[0].length;
    for (let rep = 0; rep < 4; rep++) {
      const cx = 32 + rep * 16;
      const x0 = cx - Math.floor(mw / 2);
      motif.forEach((line, li) => {
        const row = 18 - li;
        for (let k = 0; k < mw; k++) {
          const c = line[k];
          if (c === 'a') set(d, x0 + k, row, 0);
          else if (c === 'b') set(d, x0 + k, row, 1);
        }
      });
      // little accent crosses between motifs (snowflake + star designs)
      if (d === 0 || d === 3) {
        const gx = cx + 8;
        set(d, gx, 14, 1);
        set(d, gx - 1, 14, 1);
        set(d, gx + 1, 14, 1);
        set(d, gx, 13, 1);
        set(d, gx, 15, 1);
      }
    }
  }
  const tex = new THREE.DataTexture(data, W, ROWS * DESIGN_COUNT, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export const designTexture = shared(buildDesignTexture);

// ---------------------------------------------------------------------------
// Body material

const BODY_VERT_PARS = /* glsl */ `
attribute vec2 aKnit;
attribute float aMode;
varying vec2 vKnit;
varying float vMode;
`;

const BODY_FRAG_PARS = /* glsl */ `
varying vec2 vKnit;
varying float vMode;
uniform sampler2D uDesign;
uniform float uDesignIdx;
uniform vec3 uSweater;
uniform vec3 uAccent1;
uniform vec3 uAccent2;
uniform vec3 uScarfA;
uniform vec3 uScarfB;
uniform vec3 uMitten;
uniform vec3 uHatA;
uniform vec3 uHatB;
uniform vec4 uTeam;
uniform float uRim;
uniform float uGhost;
uniform float uFlash;

float kHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float kNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(kHash(i), kHash(i + vec2(1, 0)), f.x), mix(kHash(i + vec2(0, 1)), kHash(i + vec2(1, 1)), f.x), f.y);
}
// V-shaped knit stitch height in a cell
float kStitch(vec2 c) {
  vec2 f = fract(c) - 0.5;
  vec2 q = vec2(abs(f.x), f.y) - vec2(0.22, 0.06);
  vec2 ax = normalize(vec2(0.42, 1.0));
  vec2 pr = vec2(ax.y, -ax.x);
  float d = length(vec2(dot(q, pr) / 0.2, dot(q, ax) / 0.5));
  return 1.0 - smoothstep(0.45, 1.05, d);
}
float kRib(vec2 c) {
  float fx = abs(fract(c.x) - 0.5);
  float fy = abs(fract(c.y * 1.4) - 0.5);
  return (1.0 - smoothstep(0.12, 0.42, fx)) * (0.85 + 0.15 * (1.0 - fy));
}
vec3 perturbKnit(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
  vec3 vSigmaX = normalize(dFdx(surf_pos.xyz));
  vec3 vSigmaY = normalize(dFdy(surf_pos.xyz));
  vec3 R1 = cross(vSigmaY, surf_norm);
  vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}
`;

const BODY_COLOR = /* glsl */ `
#include <color_fragment>
int kMode = int(vMode + 0.5);
vec3 kCol = diffuseColor.rgb;
float kH = 0.5;          // height field for bump
float kBump = 0.0;       // bump strength
float kRough = 0.86;
float kMetal = 0.0;
float kFuzz = 0.0;
float kGlow = 0.0;
vec2 kc = vKnit;
float kPx = max(max(fwidth(kc.x), fwidth(kc.y)), 1e-4);
float kDetail = 1.0 - smoothstep(0.16, 0.42, kPx);
bool kKnit = false;
bool kIsRib = false;

if (kMode == ${MODE.SWEATER}) {
  kKnit = true;
  float row = clamp(kc.y, 0.0, 31.99);
  ivec2 cell = ivec2(int(floor(kc.x)) & 63, int(row) + int(uDesignIdx) * 32);
  vec4 dn = texelFetch(uDesign, cell, 0);
  vec2 duv = vec2(kc.x / 64.0, (row + uDesignIdx * 32.0) / 128.0);
  vec4 df = textureGrad(uDesign, duv, dFdx(vec2(kc.x / 64.0, kc.y / 128.0)), dFdy(vec2(kc.x / 64.0, kc.y / 128.0)));
  vec4 d = mix(df, dn, 1.0 - smoothstep(0.3, 0.75, kPx));
  kCol = mix(uSweater, uAccent1, d.r);
  kCol = mix(kCol, uAccent2, d.g);
  kIsRib = dn.b > 0.5;
} else if (kMode == ${MODE.SLEEVE}) {
  kKnit = true;
  float r = floor(kc.y);
  kCol = uSweater;
  if (r == 3.0 || r == 5.0) kCol = uAccent1;
  if (r == 4.0) kCol = uAccent2;
  if (r == 8.0 && mod(floor(kc.x), 4.0) == 1.0) kCol = uAccent1;
  kIsRib = kc.y < 1.7;
} else if (kMode == ${MODE.SCARF}) {
  kKnit = true;
  float s = mod(floor(kc.y / 4.0), 2.0);
  vec3 a = uTeam.a > 0.5 ? uTeam.rgb : uScarfA;
  vec3 b = uTeam.a > 0.5 ? mix(uTeam.rgb, vec3(1.0), 0.75) : uScarfB;
  kCol = mix(a, b, s);
} else if (kMode == ${MODE.MITTEN}) {
  kKnit = true;
  kCol = uTeam.a > 0.5 ? uTeam.rgb : uMitten;
  kIsRib = kc.y < 0.0;
} else if (kMode == ${MODE.BEANIE}) {
  kKnit = true;
  float r = floor(kc.y);
  kCol = uHatA;
  if (r == 5.0 || r == 6.0 || r == 9.0) kCol = uHatB;
  kIsRib = kc.y < 0.0;
} else if (kMode == ${MODE.TEAM}) {
  if (uTeam.a < 0.5) discard; // armband only exists in team rounds
  kKnit = true;
  kCol = uTeam.rgb;
  kGlow = 0.25;
} else if (kMode == ${MODE.FUR} || kMode == ${MODE.FUR_A}) {
  float n = kNoise(kc * 2.6) * 0.6 + kNoise(kc * 6.3) * 0.4;
  vec3 base = kMode == ${MODE.FUR_A} ? uHatA : diffuseColor.rgb;
  kCol = base * (0.84 + 0.2 * n);
  kH = n;
  kBump = 0.9;
  kRough = 1.0;
  kFuzz = 0.55;
} else if (kMode == ${MODE.GOLD}) {
  kRough = 0.3;
  kMetal = 0.55;
  kGlow = 0.18;
} else if (kMode == ${MODE.HAT_A}) {
  kCol = uHatA;
  kRough = 0.7;
} else if (kMode == ${MODE.STRIPE}) {
  float s = step(0.5, fract(kc.x / 5.0));
  kCol = mix(diffuseColor.rgb, vec3(0.97, 0.94, 0.88), s);
  kRough = 0.6;
} else if (kMode == ${MODE.SATIN}) {
  kRough = 0.42;
} else {
  kFuzz = 0.18; // felt
}

if (kKnit) {
  float h = kIsRib ? kRib(kc) : kStitch(kc);
  float shade = kIsRib ? mix(0.7, 1.02, h) : mix(0.74, 1.05, h);
  float avg = kIsRib ? 0.86 : 0.88;
  kCol *= mix(avg, shade, kDetail);
  if (kIsRib) kCol *= 0.92;
  kH = h;
  kBump = 1.6;
  kRough = 0.95;
  kFuzz = 0.35;
}

kCol = mix(kCol, vec3(0.38, 0.62, 1.0), uGhost * 0.5);
diffuseColor.rgb = kCol;
`;

const BODY_ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = kRough;
`;
const BODY_METAL = /* glsl */ `
#include <metalnessmap_fragment>
metalnessFactor = kMetal;
`;
const BODY_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
#ifdef KNIT_BUMP
if (kBump > 0.0 && kDetail > 0.0) {
  vec2 dH = vec2(dFdx(kH), dFdy(kH)) * kBump * kDetail * 0.004;
  normal = perturbKnit(-vViewPosition, normal, dH, faceDirection);
}
#endif
`;
const BODY_EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
{
  vec3 V = normalize(vViewPosition);
  float fres = pow(1.0 - saturate(dot(normal, V)), 2.6);
  totalEmissiveRadiance += kCol * (fres * (uRim + kFuzz * 0.5) + kGlow);
  totalEmissiveRadiance += vec3(0.35, 0.65, 1.0) * uGhost * (0.12 + fres * 1.4);
  totalEmissiveRadiance += vec3(1.0, 0.95, 0.8) * uFlash;
}
`;

export interface BodyUniforms {
  uDesign: { value: THREE.Texture };
  uDesignIdx: { value: number };
  uSweater: { value: THREE.Color };
  uAccent1: { value: THREE.Color };
  uAccent2: { value: THREE.Color };
  uScarfA: { value: THREE.Color };
  uScarfB: { value: THREE.Color };
  uMitten: { value: THREE.Color };
  uHatA: { value: THREE.Color };
  uHatB: { value: THREE.Color };
  uTeam: { value: THREE.Vector4 };
  uRim: { value: number };
  uGhost: { value: number };
  uFlash: { value: number };
}

export function createBodyMaterial(
  colors: OutfitColors,
  designIdx: number,
  quality: 'low' | 'high',
): { material: THREE.MeshStandardMaterial; uniforms: BodyUniforms } {
  const uniforms: BodyUniforms = {
    uDesign: { value: designTexture.acquire() },
    uDesignIdx: { value: designIdx },
    uSweater: { value: colors.sweater.clone() },
    uAccent1: { value: colors.accent1.clone() },
    uAccent2: { value: colors.accent2.clone() },
    uScarfA: { value: colors.scarfA.clone() },
    uScarfB: { value: colors.scarfB.clone() },
    uMitten: { value: colors.mitten.clone() },
    uHatA: { value: colors.hatA.clone() },
    uHatB: { value: colors.hatB.clone() },
    uTeam: { value: new THREE.Vector4(0, 0, 0, 0) },
    uRim: { value: 0.22 },
    uGhost: { value: 0 },
    uFlash: { value: 0 },
  };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  if (quality === 'high') material.defines = { KNIT_BUMP: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BODY_VERT_PARS}`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvKnit = aKnit;\nvMode = aMode;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${BODY_FRAG_PARS}`)
      .replace('#include <color_fragment>', BODY_COLOR)
      .replace('#include <roughnessmap_fragment>', BODY_ROUGH)
      .replace('#include <metalnessmap_fragment>', BODY_METAL)
      .replace('#include <normal_fragment_maps>', BODY_NORMAL)
      .replace('#include <emissivemap_fragment>', BODY_EMISSIVE);
  };
  material.customProgramCacheKey = () => 'xmas-character-body-v1';
  return { material, uniforms };
}

export function releaseBodyMaterial(m: THREE.Material) {
  m.dispose();
  designTexture.release();
}

// ---------------------------------------------------------------------------
// Head material (face projection)

const HEAD_VERT_PARS = /* glsl */ `
varying vec3 vHP;
`;
const HEAD_FRAG_PARS = /* glsl */ `
varying vec3 vHP;
uniform sampler2D uFace;
uniform sampler2D uEdge;
uniform vec4 uFaceXf; // xy: image uv at head centre, z: uv per metre, w: chin cut (uv, y up; 0 = none)
uniform vec3 uHair;
uniform vec3 uSkin;
uniform float uFaceGlow;
uniform float uHairLow;
uniform float uRim;
uniform float uGhost;
uniform float uFlash;
`;
const HEAD_COLOR = /* glsl */ `
#include <color_fragment>
vec3 hn = normalize(vHP);
vec2 fuv = uFaceXf.xy + vHP.xy * uFaceXf.z;
vec4 face = texture2D(uFace, fuv);
vec2 inside = step(vec2(0.0), fuv) * step(fuv, vec2(1.0));
face.a *= inside.x * inside.y * smoothstep(uFaceXf.w - 0.012, uFaceXf.w + 0.004, fuv.y);
// the head mesh follows the drawing's outline, so the face wraps right to the silhouette
float front = smoothstep(-0.16, 0.14, hn.z);
float ang = atan(hn.y, hn.x);
vec3 edge = texture2D(uEdge, vec2(ang * 0.15915494 + 0.5, 0.5)).rgb;
float az = atan(hn.x, -hn.z);           // 0 at the back, ±PI at the front
float sideness = abs(az) / 3.14159265;  // 0 back .. 1 front
float hairline = mix(-0.62, -0.08, smoothstep(0.22, 0.62, sideness));
// long hair covers the back and sides down to the drape; short/bald lifts it
hairline = uHairLow > 0.0 ? mix(hairline, -1.6, uHairLow * (1.0 - smoothstep(0.6, 0.9, sideness)))
                          : hairline - uHairLow * 0.35;
float hairMask = smoothstep(hairline - 0.05, hairline + 0.05, hn.y);
float strands = 0.9 + 0.1 * sin(az * 22.0 + hn.y * 5.0 + sin(az * 5.0) * 1.5);
strands *= mix(0.86, 1.0, smoothstep(hairline, hairline + 0.35, hn.y));
vec3 backCol = mix(uSkin * 0.96, uHair * strands, hairMask);
float backBlend = smoothstep(0.36, -0.14, hn.z);
vec3 baseCol = mix(edge, backCol, backBlend);
float fa = face.a * front;
vec3 hCol = mix(baseCol, face.rgb, fa);
hCol *= mix(mix(0.62, 1.0, smoothstep(-0.98, -0.62, hn.y)), 1.0, fa); // contact shadow above the scarf (not on the face)
hCol = mix(hCol, vec3(0.45, 0.68, 1.0), uGhost * 0.3);
diffuseColor.rgb = hCol;
`;
const HEAD_EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
{
  vec3 V = normalize(vViewPosition);
  float fres = pow(1.0 - saturate(dot(normal, V)), 2.8);
  totalEmissiveRadiance += hCol * (uFaceGlow * fa + fres * uRim);
  totalEmissiveRadiance += vec3(0.35, 0.65, 1.0) * uGhost * (0.1 + fres * 1.4);
  totalEmissiveRadiance += vec3(1.0, 0.97, 0.85) * uFlash;
}
`;

export interface HeadUniforms {
  uFace: { value: THREE.Texture | null };
  uEdge: { value: THREE.Texture | null };
  uFaceXf: { value: THREE.Vector4 };
  uHair: { value: THREE.Color };
  uSkin: { value: THREE.Color };
  uFaceGlow: { value: number };
  uHairLow: { value: number };
  uRim: { value: number };
  uGhost: { value: number };
  uFlash: { value: number };
}

export function createHeadMaterial(): { material: THREE.MeshStandardMaterial; uniforms: HeadUniforms } {
  const uniforms: HeadUniforms = {
    uFace: { value: null },
    uEdge: { value: null },
    uFaceXf: { value: new THREE.Vector4(0.5, 0.5, 1.5, 0) },
    uHair: { value: new THREE.Color('#5a3a22') },
    uSkin: { value: new THREE.Color('#f1c3a1') },
    uFaceGlow: { value: 0.22 },
    uHairLow: { value: 0 },
    uRim: { value: 0.18 },
    uGhost: { value: 0 },
    uFlash: { value: 0 },
  };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${HEAD_VERT_PARS}`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvHP = position;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD_FRAG_PARS}`)
      .replace('#include <color_fragment>', HEAD_COLOR)
      .replace('#include <emissivemap_fragment>', HEAD_EMISSIVE);
  };
  material.customProgramCacheKey = () => 'xmas-character-head-v2';
  return { material, uniforms };
}

// ---------------------------------------------------------------------------
// Crown material (shared)

export const crownMaterial = shared(
  () =>
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      metalness: 0.55,
      roughness: 0.28,
      emissive: new THREE.Color('#ffb52e'),
      emissiveIntensity: 0.28,
    }),
);
