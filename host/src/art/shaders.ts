// Shader injections shared by every art-kit material (MeshStandardMaterial + onBeforeCompile):
//  * object-space box mapping ("tileSize" metres per tile, follows moving/rotating objects)
//  * height-from-alpha bump via screen-space derivatives (works with any mapping)
//  * fresnel rim light (colour/strength set per environment preset)
//  * snow/ice glints, candy-cane helix stripes, gift-wrap pattern + ribbon cross, ice depth layer
// Programs are shared through customProgramCacheKey (one program per feature combination).
import * as THREE from 'three';

/** Global uniforms, mutated by the active environment. */
export const globalUniforms = {
  uArtTime: { value: 0 },
  uRimColor: { value: new THREE.Color('#ffe2c4') },
  uRimStrength: { value: 0.35 },
  uSparkle: { value: 1 },
};

export interface ArtFeatures {
  tex?: THREE.Texture | null; // RGBA: albedo + height
  tile?: number;
  bump?: number;
  sparkle?: number; // 0 = none
  sparkleWhiteOnly?: boolean; // glints only where albedo is near white (snow caps on props)
  candy?: { stripe: THREE.Color; base: THREE.Color; turns: number };
  gift?: { pattern: THREE.Texture; patternColor: THREE.Color; ribbon: THREE.Color; ribbonWidth: number };
  ice?: boolean;
  rim?: number; // per-material rim multiplier (default 1)
  shine?: number; // stylised "studio" reflection bands for metals (reads as polished on flat faces)
  emissiveBoost?: number;
}

const COMMON = /* glsl */ `
varying vec3 vArtPos;
varying vec3 vArtN;
uniform float uArtTime;
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uSparkle;
uniform float uArtRim;
`;

export function applyArtShader(mat: THREE.MeshStandardMaterial, f: ArtFeatures): THREE.MeshStandardMaterial {
  const defines: Record<string, string> = {};
  if (f.tex) defines.ART_TEX = '';
  if (f.sparkle) defines.ART_SPARKLE = '';
  if (f.sparkleWhiteOnly) defines.ART_SPARKLE_WHITE = '';
  if (f.candy) defines.ART_CANDY = '';
  if (f.gift) defines.ART_GIFT = '';
  if (f.ice) defines.ART_ICE = '';
  if (f.shine) defines.ART_SHINE = '';
  const key = `art:${Object.keys(defines).sort().join(',')}:${mat.map ? 'map' : ''}`;

  const local = {
    uArtTex: { value: f.tex ?? null },
    uArtTile: { value: f.tile ?? 1 },
    uArtBump: { value: f.bump ?? 0 },
    uArtSparkleAmt: { value: f.sparkle ?? 0 },
    uArtRim: { value: f.rim ?? 1 },
    uArtShine: { value: f.shine ?? 0 },
    uCandyStripe: { value: f.candy?.stripe ?? new THREE.Color() },
    uCandyBase: { value: f.candy?.base ?? new THREE.Color() },
    uCandyTurns: { value: f.candy?.turns ?? 2 },
    uGiftTex: { value: f.gift?.pattern ?? null },
    uGiftPattern: { value: f.gift?.patternColor ?? new THREE.Color() },
    uGiftRibbon: { value: f.gift?.ribbon ?? new THREE.Color() },
    uGiftRibbonW: { value: f.gift?.ribbonWidth ?? 0.06 },
  };
  mat.userData.artUniforms = local;

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, globalUniforms, local);
    shader.defines = { ...(shader.defines ?? {}), ...defines };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${COMMON}`)
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vec3 artScale = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
        #ifdef USE_INSTANCING
          artScale *= vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #endif
        vArtPos = transformed * artScale;
        vArtN = objectNormal;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        ${COMMON}
        uniform sampler2D uArtTex;
        uniform float uArtTile;
        uniform float uArtBump;
        uniform float uArtSparkleAmt;
        uniform vec3 uCandyStripe;
        uniform vec3 uCandyBase;
        uniform float uCandyTurns;
        uniform sampler2D uGiftTex;
        uniform vec3 uGiftPattern;
        uniform vec3 uGiftRibbon;
        uniform float uGiftRibbonW;
        uniform float uArtShine;
        vec3 artHash33(vec3 p) {
          p = fract(p * vec3(0.1031, 0.1030, 0.0973));
          p += dot(p, p.yxz + 33.33);
          return fract((p.xxy + p.yxx) * p.zyx);
        }
        vec3 artWeights() {
          vec3 w = abs(normalize(vArtN + vec3(1e-6)));
          w = pow(w, vec3(6.0));
          return w / (w.x + w.y + w.z);
        }
        vec4 artTri(sampler2D t, vec3 p, vec3 w) {
          return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z;
        }
        vec3 artPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
          vec3 vSigmaX = normalize(dFdx(surf_pos.xyz) + vec3(1e-6));
          vec3 vSigmaY = normalize(dFdy(surf_pos.xyz) + vec3(1e-6));
          vec3 R1 = cross(vSigmaY, surf_norm);
          vec3 R2 = cross(surf_norm, vSigmaX);
          float fDet = dot(vSigmaX, R1) * faceDir;
          vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
          return normalize(abs(fDet) * surf_norm - vGrad + vec3(1e-6));
        }`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
        float artH = 0.5;
        #ifdef ART_TEX
          vec3 artW = artWeights();
          vec4 artT = artTri(uArtTex, vArtPos / uArtTile, artW);
          #ifdef ART_ICE
            // second, deeper crack layer seen through the surface (parallax along the view ray)
            vec3 artVW = normalize((vec4(-vViewPosition, 0.0) * viewMatrix).xyz); // view->world (rotation transpose)
            vec2 artPar = (vArtPos.xz + artVW.xz / max(0.25, abs(artVW.y)) * 0.18) / (uArtTile * 0.73);
            vec4 artDeep = texture2D(uArtTex, artPar + 0.37);
            float artDeepCrack = 1.0 - smoothstep(0.1, 0.45, artDeep.a);
            artT.rgb = mix(artT.rgb, artT.rgb * vec3(0.72, 0.86, 1.0) + vec3(0.12, 0.18, 0.22) * artDeepCrack, 0.6);
          #endif
          diffuseColor.rgb *= artT.rgb;
          artH = artT.a;
        #endif
        #ifdef ART_CANDY
          float artAng = atan(vArtPos.z, vArtPos.x) / 6.2831853;
          float artS = fract(vArtPos.y / uArtTile + artAng * uCandyTurns);
          float artFw = max(fwidth(artS), 1e-3) * 1.2;
          float artWide = smoothstep(0.0, artFw, artS) * smoothstep(0.36 + artFw, 0.36, artS);
          float artThin = smoothstep(0.5, 0.5 + artFw, artS) * smoothstep(0.58 + artFw, 0.58, artS);
          float artStripe = max(artWide, artThin * 0.9);
          diffuseColor.rgb = mix(uCandyBase, uCandyStripe, artStripe);
          artH = 0.5 + artStripe * 0.2;
        #endif
        #ifdef ART_GIFT
          vec3 artGW = artWeights();
          float artPat = artTri(uGiftTex, vArtPos / uArtTile, artGW).r;
          diffuseColor.rgb = mix(diffuseColor.rgb, uGiftPattern, artPat);
          vec3 artAbs = abs(vArtPos);
          vec3 artAN = abs(normalize(vArtN + vec3(1e-6)));
          float artRx = 1.0 - smoothstep(uGiftRibbonW, uGiftRibbonW + 0.01, artAbs.x);
          float artRz = 1.0 - smoothstep(uGiftRibbonW, uGiftRibbonW + 0.01, artAbs.z);
          float artRib = artAN.x > 0.7 ? artRz : (artAN.z > 0.7 ? artRx : max(artRx, artRz));
          diffuseColor.rgb = mix(diffuseColor.rgb, uGiftRibbon, artRib);
          artH = 0.4 + artRib * 0.35 + artPat * 0.08;
        #endif`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        #if defined(ART_TEX) || defined(ART_CANDY) || defined(ART_GIFT)
          if (uArtBump > 0.0) {
            vec2 artD = vec2(dFdx(artH), dFdy(artH)) * uArtBump;
            normal = artPerturb(-vViewPosition, normal, artD, faceDirection);
          }
        #endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        #if defined(ART_SPARKLE) && NUM_DIR_LIGHTS > 0
        {
          float artDens = 34.0;
          vec3 artCellP = vArtPos * artDens;
          vec3 artCell = floor(artCellP);
          vec3 artR = artHash33(artCell);
          vec3 artF = fract(artCellP) - 0.5;
          float artDot = 1.0 - smoothstep(0.1, 0.32, length(artF - (artR.yzx - 0.5) * 0.4));
          vec3 artFacet = normalize(normal + (artR - 0.5) * 1.1);
          vec3 artVv = normalize(vViewPosition);
          vec3 artL = directionalLights[0].direction;
          float artSpec = pow(max(dot(reflect(-artVv, artFacet), artL), 0.0), 90.0);
          float artFade = 1.0 - smoothstep(0.15, 0.5, length(fwidth(artCellP)));
          float artGlint = step(0.55, artR.x) * artSpec * artDot * artFade;
          #ifdef ART_SPARKLE_WHITE
            artGlint *= smoothstep(0.75, 0.9, dot(diffuseColor.rgb, vec3(0.333)));
          #endif
          totalEmissiveRadiance += directionalLights[0].color * artGlint * uArtSparkleAmt * uSparkle * 3.0;
        }
        #endif`,
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `{
          vec3 artV = normalize(vViewPosition);
          float artFr = 1.0 - clamp(dot(normal, artV), 0.0, 1.0);
          float artRim = smoothstep(0.45, 1.0, artFr);
          artRim *= artRim;
          float artUp = 0.55 + 0.45 * clamp((vec4(normal, 0.0) * viewMatrix).y, 0.0, 1.0);
          outgoingLight += uRimColor * artRim * uRimStrength * uArtRim * artUp * (0.35 + 0.65 * diffuseColor.rgb);
          #ifdef ART_ICE
            outgoingLight += vec3(0.55, 0.8, 1.0) * pow(artFr, 3.0) * 0.35 * uRimStrength;
          #endif
          #ifdef ART_SHINE
            vec3 artR = (vec4(reflect(-artV, normal), 0.0) * viewMatrix).xyz;
            float artT = artR.y * 0.9 + (vArtPos.y + vArtPos.x * 0.35 + vArtPos.z * 0.2) * 0.3;
            float artB = exp(-pow((artT - 0.35) * 5.0, 2.0)) + 0.45 * exp(-pow((artT + 0.45) * 4.0, 2.0));
            outgoingLight += diffuseColor.rgb * artB * uArtShine * (1.0 - roughnessFactor);
          #endif
        }
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}
