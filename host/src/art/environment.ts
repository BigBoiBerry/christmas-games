// Environment presets: sky, fog, hemisphere fill, ONE shadow-casting key light with a tight,
// texel-snapped shadow camera, PMREM env map baked from the sky, distant scenery and snowfall.
//
// Lighting is "faces first": the key light's azimuth slowly follows the camera so faces (which
// look toward the camera) are always 3/4 front-lit, while the sun/moon glow in the sky sits in
// front of the camera (behind the action) for a cinematic back-glow. The shader rim light sells it.
import * as THREE from 'three';
import type { EnvironmentHandle, EnvironmentPreset, Quality } from './types';
import { Sky, type SkyParams } from './sky';
import { Snowfall, type SnowParams } from './snowfall';
import { farLighthouse, mountainRing, Scatter, type MountainParams, type ScatterParams } from './scenery';
import { globalUniforms } from './shaders';
import { createMaterial, getMaterial, setGlowScale } from './materials';
import type { MaterialName } from './types';

export interface Grade {
  exposure: number;
  saturation: number;
  contrast: number;
  tint: THREE.ColorRepresentation; // multiplied before tone mapping (white balance)
  lift: THREE.ColorRepresentation; // added to shadows after tone mapping
  vignette: number;
  bloom: number;
  bloomThreshold: number;
}

export interface PresetConfig {
  sky: SkyParams;
  skyAzimuth: number; // deg relative to camera forward (sun glow in view)
  skyElevation: number; // deg
  fog: { color: THREE.ColorRepresentation; near: number; far: number };
  hemi: { sky: THREE.ColorRepresentation; ground: THREE.ColorRepresentation; intensity: number };
  key: { color: THREE.ColorRepresentation; intensity: number; azimuth: number; elevation: number };
  envIntensity: number;
  rim: { color: THREE.ColorRepresentation; strength: number };
  sparkle: number;
  glowScale: number;
  grade: Grade;
  snow: SnowParams | null;
  mountains: MountainParams | null;
  scatter: ScatterParams | null;
  ground: { material: MaterialName; tile: number; drop: number } | null;
  hall?: boolean;
  bakeGround?: THREE.ColorRepresentation;
  /** distant lighthouse with a sweeping beam, `distance` m from the play-area centre, `azimuth`
   *  degrees from the sky glow (so it stays in the background of the shot) */
  farLighthouse?: { distance: number; azimuth: number };
}

// Sørlandet towns: mostly white board houses with a few falu-red and ochre ones.
const SOR_TINTS = ['#f2efe6', '#f2efe6', '#f4f1ea', '#f2efe6', '#a3261c', '#e8e2d4', '#a3261c', '#e8c27a'];

const deg = THREE.MathUtils.degToRad;

export const PRESETS: Record<EnvironmentPreset, PresetConfig> = {
  lobby: {
    sky: {
      zenith: '#1d2b63',
      mid: '#4c4f95',
      horizon: '#e79a83',
      ground: '#2f3157',
      glow: '#ffb07a',
      glowStrength: 1.0,
      disc: '#ffd3a0',
      discStrength: 0,
      discSize: deg(1.5),
      stars: 0.35,
      aurora: 0.45,
      clouds: 0.3,
      cloudColor: '#6d5c90',
    },
    skyAzimuth: 25,
    skyElevation: 2,
    fog: { color: '#9890b8', near: 40, far: 210 },
    hemi: { sky: '#98a8e4', ground: '#4f4150', intensity: 1.05 },
    key: { color: '#ffc792', intensity: 2.3, azimuth: 35, elevation: 38 },
    envIntensity: 0.55,
    rim: { color: '#ffb98a', strength: 0.55 },
    sparkle: 0.8,
    glowScale: 1.3,
    grade: { exposure: 1.05, saturation: 1.1, contrast: 1.04, tint: '#fff6ee', lift: '#0d0a1c', vignette: 0.35, bloom: 0.9, bloomThreshold: 1.0 },
    snow: { count: 2600, color: '#ffffff', size: 0.09, fall: 0.9, sway: 0.5, opacity: 0.85 },
    mountains: { near: '#4c4a83', far: '#8a7fb2', snow: '#d9d4f0', haze: '#a690b8', height: 48, seed: 3, round: true, steep: 1.6 },
    scatter: { pines: 0.5, houses: 0.13, snowyPines: 1, windowColor: '#ffb04a', windowGlow: 3.5, wallTints: SOR_TINTS, radius: 220, cell: 11, birches: 0.3, churchEvery: 260 },
    ground: { material: 'snow', tile: 6, drop: 0.05 },
  },
  'snowy-day': {
    sky: {
      zenith: '#2a76de',
      mid: '#6aaaf0',
      horizon: '#cfe6fa',
      ground: '#e6eef8',
      glow: '#fff2d6',
      glowStrength: 0.45,
      disc: '#fff6e0',
      discStrength: 22,
      discSize: deg(1.6),
      clouds: 0.6,
      cloudColor: '#ffffff',
    },
    skyAzimuth: 30,
    skyElevation: 24,
    fog: { color: '#cfe6fa', near: 70, far: 300 },
    hemi: { sky: '#b9d6ff', ground: '#f1f4fa', intensity: 1.1 },
    key: { color: '#fff1dc', intensity: 3.1, azimuth: 40, elevation: 48 },
    envIntensity: 0.6,
    rim: { color: '#ffffff', strength: 0.35 },
    sparkle: 1.0,
    glowScale: 0.8,
    grade: { exposure: 0.95, saturation: 1.12, contrast: 1.06, tint: '#fffaf4', lift: '#04081a', vignette: 0.25, bloom: 0.55, bloomThreshold: 1.25 },
    snow: { count: 1500, color: '#ffffff', size: 0.08, fall: 1.1, sway: 0.6, opacity: 0.8 },
    mountains: { near: '#4f7fb8', far: '#8fb5e6', snow: '#f6fbff', haze: '#cfe6fa', height: 62, seed: 7, round: true, steep: 1.7 },
    scatter: { pines: 0.42, houses: 0.05, snowyPines: 1, windowColor: '#ffc070', windowGlow: 1.6, wallTints: SOR_TINTS, radius: 230, cell: 10, birches: 0.32, churchEvery: 420 },
    ground: { material: 'snow', tile: 6, drop: 12 },
  },
  workshop: {
    sky: {
      zenith: '#1c0f0c',
      mid: '#3a2017',
      horizon: '#6a3a24',
      ground: '#2a1710',
      glow: '#ffb070',
      glowStrength: 0.35,
      disc: '#ffcc88',
      discStrength: 0,
      discSize: deg(3),
    },
    skyAzimuth: 0,
    skyElevation: 10,
    fog: { color: '#4a2a1c', near: 30, far: 120 },
    hemi: { sky: '#ffd2a0', ground: '#6a3a2a', intensity: 1.0 },
    key: { color: '#ffc488', intensity: 2.6, azimuth: 25, elevation: 62 },
    envIntensity: 0.7,
    rim: { color: '#ff9f5e', strength: 0.6 },
    sparkle: 0.4,
    glowScale: 1.2,
    grade: { exposure: 1.1, saturation: 1.1, contrast: 1.05, tint: '#fff0e0', lift: '#120806', vignette: 0.4, bloom: 1.0, bloomThreshold: 1.0 },
    snow: { count: 900, color: '#ffd49a', size: 0.045, fall: -0.08, sway: 0.35, opacity: 0.55, box: [44, 20, 44] },
    mountains: null,
    scatter: null,
    ground: { material: 'dark-wood', tile: 3, drop: 12 },
    hall: true,
  },
  'frozen-lake-dusk': {
    sky: {
      zenith: '#2b2a6e',
      mid: '#7f5aa6',
      horizon: '#ffa2a2',
      ground: '#5d4f86',
      glow: '#ffa478',
      glowStrength: 1.4,
      disc: '#ffd0a0',
      discStrength: 9,
      discSize: deg(2.4),
      stars: 0.25,
      clouds: 0.5,
      cloudColor: '#c27aa8',
    },
    skyAzimuth: 12,
    skyElevation: 8,
    fog: { color: '#b48bb0', near: 45, far: 230 },
    hemi: { sky: '#a8a0dc', ground: '#4f5594', intensity: 1.1 },
    key: { color: '#ffbf9a', intensity: 2.5, azimuth: 40, elevation: 30 },
    envIntensity: 0.75,
    rim: { color: '#ff9fb0', strength: 0.6 },
    sparkle: 1.0,
    glowScale: 1.1,
    grade: { exposure: 1.0, saturation: 1.12, contrast: 1.05, tint: '#fff8f6', lift: '#0e0820', vignette: 0.35, bloom: 0.9, bloomThreshold: 1.1 },
    snow: { count: 1200, color: '#fff4fa', size: 0.08, fall: 0.8, sway: 0.5, opacity: 0.7 },
    mountains: { near: '#4a3b7e', far: '#8d73ae', snow: '#f2d6e8', haze: '#c294b6', height: 44, seed: 11, round: true, steep: 1.9 },
    // frozen bay off Lillesand: granite islets with pines and the odd white cottage
    scatter: { pines: 0.4, houses: 0.05, snowyPines: 1, windowColor: '#ffb04a', windowGlow: 3, wallTints: SOR_TINTS, radius: 230, cell: 13, birches: 0, churchEvery: 0, skerries: 0.2 },
    ground: { material: 'water', tile: 8, drop: 4 },
  },
  'village-night': {
    sky: {
      zenith: '#070d2a',
      mid: '#16245a',
      horizon: '#3a4c8a',
      ground: '#1a2146',
      glow: '#9fb8ff',
      glowStrength: 0.6,
      disc: '#f2f5ff',
      discStrength: 4,
      discSize: deg(3.2),
      moon: true,
      stars: 0.8,
      aurora: 0.6,
      clouds: 0.15,
      cloudColor: '#26346a',
    },
    skyAzimuth: -28,
    skyElevation: 24,
    fog: { color: '#27366b', near: 35, far: 190 },
    hemi: { sky: '#6f86d6', ground: '#2c2a4a', intensity: 1.05 },
    key: { color: '#c3d4ff', intensity: 2.0, azimuth: 35, elevation: 45 },
    envIntensity: 0.55,
    rim: { color: '#ffc58a', strength: 0.75 },
    sparkle: 0.9,
    glowScale: 1.6,
    grade: { exposure: 1.18, saturation: 1.1, contrast: 1.05, tint: '#f6f4ff', lift: '#06081c', vignette: 0.4, bloom: 1.1, bloomThreshold: 0.95 },
    snow: { count: 3000, color: '#ffffff', size: 0.09, fall: 1.0, sway: 0.6, opacity: 0.85 },
    mountains: { near: '#1f2a5a', far: '#2e3d75', snow: '#8fa2d8', haze: '#33447e', height: 42, seed: 19, round: true, steep: 1.7 },
    scatter: { pines: 0.45, houses: 0.17, snowyPines: 1, windowColor: '#ffaa40', windowGlow: 4.5, wallTints: SOR_TINTS, radius: 200, cell: 11, birches: 0.25, churchEvery: 240 },
    ground: { material: 'snow', tile: 6, drop: 0.05 },
  },
  'starry-night': {
    sky: {
      zenith: '#030716',
      mid: '#0c1a46',
      horizon: '#23407a',
      ground: '#0d1636',
      glow: '#7fe0d0',
      glowStrength: 0.5,
      disc: '#eef4ff',
      discStrength: 5,
      discSize: deg(2.6),
      moon: true,
      stars: 1.0,
      aurora: 1.0,
    },
    skyAzimuth: 20,
    skyElevation: 30,
    fog: { color: '#1b2f63', near: 50, far: 240 },
    hemi: { sky: '#5f8ad6', ground: '#232850', intensity: 1.05 },
    key: { color: '#bfe0ff', intensity: 2.2, azimuth: 35, elevation: 50 },
    envIntensity: 0.6,
    rim: { color: '#7ff0d0', strength: 0.8 },
    sparkle: 1.2,
    glowScale: 1.6,
    grade: { exposure: 1.15, saturation: 1.12, contrast: 1.06, tint: '#f2f8ff', lift: '#040a1a', vignette: 0.42, bloom: 1.15, bloomThreshold: 0.95 },
    snow: { count: 1600, color: '#ffffff', size: 0.08, fall: 0.7, sway: 0.5, opacity: 0.8 },
    mountains: { near: '#13214f', far: '#1f3268', snow: '#7a96d0', haze: '#203a72', height: 60, seed: 23, round: true, steep: 1.6 },
    scatter: { pines: 0.5, houses: 0.03, snowyPines: 1, windowColor: '#ffaa40', windowGlow: 4, wallTints: SOR_TINTS, radius: 230, cell: 11, birches: 0.2, churchEvery: 320 },
    ground: { material: 'snow', tile: 6, drop: 20 },
  },
  // Troll Bowling: a wooden dock in Grimstad harbour at blue hour. Low rounded granite hills,
  // dark-blue water all around, red sea sheds on the shore and white houses behind, first stars.
  'fjord-dock': {
    sky: {
      zenith: '#0f2a6b',
      mid: '#2c58a8',
      horizon: '#9cc0e8',
      ground: '#16305c',
      glow: '#ffc9a0',
      glowStrength: 0.7,
      disc: '#ffe0c0',
      discStrength: 0,
      discSize: deg(2),
      stars: 0.35,
      aurora: 0.25,
      clouds: 0.25,
      cloudColor: '#6f86c0',
    },
    skyAzimuth: 15,
    skyElevation: 3,
    fog: { color: '#6f8fc4', near: 60, far: 320 },
    hemi: { sky: '#9db8f0', ground: '#2a3d6a', intensity: 1.1 },
    key: { color: '#ffd8b8', intensity: 2.5, azimuth: 38, elevation: 36 },
    envIntensity: 0.7,
    rim: { color: '#b8d4ff', strength: 0.65 },
    sparkle: 0.9,
    glowScale: 1.3,
    grade: { exposure: 1.05, saturation: 1.12, contrast: 1.06, tint: '#f6f8ff', lift: '#050b20', vignette: 0.35, bloom: 0.9, bloomThreshold: 1.0 },
    snow: { count: 900, color: '#ffffff', size: 0.08, fall: 0.8, sway: 0.5, opacity: 0.7 },
    mountains: { near: '#2a3f74', far: '#4a64a0', snow: '#e8f0ff', haze: '#7f9cd0', height: 52, seed: 31, round: true, steep: 1.6, radiusScale: 0.8 },
    scatter: { pines: 0.4, houses: 0.14, snowyPines: 1, windowColor: '#ffb04a', windowGlow: 3.5, wallTints: SOR_TINTS, radius: 240, cell: 11, birches: 0.25, churchEvery: 320, shore: { radius: 85, height: 2.5, boathouses: 9 } },
    ground: { material: 'water', tile: 10, drop: 3 },
    bakeGround: '#5a74a8',
  },
  // Julebukk Stampede: coastal hill farm near Homborsund in low golden winter sun: birches, white
  // farmhouses + red barns, rounded granite hills, the sea all around and a lighthouse far out.
  'mountain-farm': {
    sky: {
      zenith: '#2f62b8',
      mid: '#7ea6dc',
      horizon: '#ffc27a',
      ground: '#d8c4b4',
      glow: '#ff9a3a',
      glowStrength: 1.6,
      disc: '#fff0c0',
      discStrength: 18,
      discSize: deg(2.2),
      clouds: 0.5,
      cloudColor: '#ffcf9e',
    },
    skyAzimuth: 14,
    skyElevation: 5,
    fog: { color: '#e9c9a6', near: 80, far: 320 },
    hemi: { sky: '#a9c4f0', ground: '#f0dcc6', intensity: 1.0 },
    key: { color: '#ffc77e', intensity: 3.1, azimuth: 44, elevation: 24 },
    envIntensity: 0.6,
    rim: { color: '#ffb35e', strength: 0.8 },
    sparkle: 1.3,
    glowScale: 0.9,
    grade: { exposure: 0.9, saturation: 1.18, contrast: 1.08, tint: '#fff2e0', lift: '#0a0818', vignette: 0.32, bloom: 0.7, bloomThreshold: 1.15 },
    snow: { count: 400, color: '#fff4e4', size: 0.07, fall: 0.6, sway: 0.5, opacity: 0.6 },
    mountains: { near: '#5d66a0', far: '#9a8cc0', snow: '#ffe6cc', haze: '#e2b8a0', height: 40, seed: 43, round: true, steep: 2.0 },
    scatter: { pines: 0.32, houses: 0.06, snowyPines: 1, windowColor: '#ffc070', windowGlow: 1.6, wallTints: ['#f2efe6', '#f2efe6', '#a3261c', '#a3261c', '#8c2a20', '#e8c27a'], radius: 230, cell: 10, birches: 0.6, churchEvery: 0, coast: { radius: 95 } },
    ground: { material: 'snow', tile: 6, drop: 10 },
    farLighthouse: { distance: 175, azimuth: -28 },
  },
  // Winter archipelago off Homborsund at dusk: open cold sea, granite skerries and pine islets,
  // low rounded islands on the horizon, a far lighthouse sweeping its beam. Water ground ~1 m
  // below the play area (rounds with their own sea should set scene.userData.artGroundY).
  'skerry-coast': {
    sky: {
      zenith: '#1a2b66',
      mid: '#4d64a8',
      horizon: '#f2a88c',
      ground: '#2a3a66',
      glow: '#ffb489',
      glowStrength: 1.25,
      disc: '#ffd6b0',
      discStrength: 6,
      discSize: deg(2.2),
      stars: 0.3,
      clouds: 0.35,
      cloudColor: '#8a7aa8',
    },
    skyAzimuth: 18,
    skyElevation: 4,
    fog: { color: '#8e9cc4', near: 60, far: 300 },
    hemi: { sky: '#a6b6ec', ground: '#3a4670', intensity: 1.1 },
    key: { color: '#ffc9a0', intensity: 2.5, azimuth: 38, elevation: 30 },
    envIntensity: 0.75,
    rim: { color: '#ffb8a0', strength: 0.65 },
    sparkle: 0.9,
    glowScale: 1.3,
    grade: { exposure: 1.03, saturation: 1.1, contrast: 1.05, tint: '#fff6f2', lift: '#060a1e', vignette: 0.35, bloom: 0.95, bloomThreshold: 1.0 },
    snow: { count: 900, color: '#ffffff', size: 0.08, fall: 0.8, sway: 0.6, opacity: 0.7 },
    mountains: { near: '#3e4a70', far: '#6a7aa6', snow: '#e6ecfa', haze: '#8e9cc4', height: 30, seed: 51, round: true, steep: 2.6, radiusScale: 0.9 },
    scatter: { pines: 0.3, houses: 0.03, snowyPines: 1, windowColor: '#ffb04a', windowGlow: 3.5, wallTints: SOR_TINTS, radius: 240, cell: 14, birches: 0, churchEvery: 0, skerries: 0.22 },
    ground: { material: 'water', tile: 10, drop: 1 },
    bakeGround: '#5a6a98',
    farLighthouse: { distance: 190, azimuth: -22 },
  },
  // Sørlandet harbour town at night (Grimstad / Lillesand): streets of white wooden houses with
  // warm windows, stone-church spires, low rounded hills, moon, stars and a faint aurora.
  'white-town': {
    sky: {
      zenith: '#08102e',
      mid: '#18285e',
      horizon: '#4a5a96',
      ground: '#1c2448',
      glow: '#a9bcff',
      glowStrength: 0.55,
      disc: '#f4f6ff',
      discStrength: 4,
      discSize: deg(3),
      moon: true,
      stars: 0.85,
      aurora: 0.35,
      clouds: 0.12,
      cloudColor: '#2a386e',
    },
    skyAzimuth: -25,
    skyElevation: 22,
    fog: { color: '#2a3a70', near: 40, far: 200 },
    hemi: { sky: '#7088d8', ground: '#2e2c4c', intensity: 1.05 },
    key: { color: '#c6d6ff', intensity: 2.0, azimuth: 35, elevation: 45 },
    envIntensity: 0.55,
    rim: { color: '#ffc890', strength: 0.75 },
    sparkle: 0.9,
    glowScale: 1.6,
    grade: { exposure: 1.18, saturation: 1.1, contrast: 1.05, tint: '#f8f4ff', lift: '#06081c', vignette: 0.4, bloom: 1.1, bloomThreshold: 0.95 },
    snow: { count: 2600, color: '#ffffff', size: 0.09, fall: 1.0, sway: 0.6, opacity: 0.85 },
    mountains: { near: '#1e2a58', far: '#2c3c74', snow: '#93a6dc', haze: '#33447e', height: 38, seed: 61, round: true, steep: 1.8 },
    scatter: { pines: 0.28, houses: 0.34, snowyPines: 1, windowColor: '#ffaa40', windowGlow: 4.8, wallTints: ['#f2efe6', '#f4f1ea', '#f2efe6', '#f2efe6', '#e8e2d4', '#f2efe6', '#a3261c', '#e8c27a'], radius: 190, cell: 10, birches: 0.2, churchEvery: 260, rows: true },
    ground: { material: 'snow', tile: 6, drop: 0.05 },
  },
};

// ---- shared state set by the kit ------------------------------------------------------------

export interface EnvContext {
  renderer: THREE.WebGLRenderer | null;
  quality: Quality;
  onPreset(cfg: PresetConfig): void; // postFX picks up the grade
}

const SHADOW_SIZE: Record<Quality, number> = { low: 1024, medium: 2048, high: 2048 };
const SNOW_DENSITY: Record<Quality, number> = { low: 0.45, medium: 0.8, high: 1 };
const SCATTER_DENSITY: Record<Quality, number> = { low: 0.55, medium: 0.85, high: 1 };

export interface ArtEnvironmentHandle extends EnvironmentHandle {
  setQuality(q: Quality): void;
  readonly preset: EnvironmentPreset;
  readonly config: PresetConfig;
}

export function applyEnvironment(scene: THREE.Scene, preset: EnvironmentPreset, ctx: EnvContext): ArtEnvironmentHandle {
  const cfg = PRESETS[preset] ?? PRESETS['snowy-day'];
  const group = new THREE.Group();
  group.name = `art:env:${preset}`;
  scene.add(group);

  const prev = { background: scene.background, fog: scene.fog, environment: scene.environment, envI: scene.environmentIntensity };

  // sky
  const sky = new Sky(cfg.sky);
  group.add(sky.mesh);
  const background = new THREE.Color(cfg.fog.color);
  const fog = new THREE.Fog(cfg.fog.color, cfg.fog.near, cfg.fog.far);
  scene.background = background;
  scene.fog = fog;

  // lights
  const hemi = new THREE.HemisphereLight(cfg.hemi.sky, cfg.hemi.ground, cfg.hemi.intensity);
  group.add(hemi);
  const key = new THREE.DirectionalLight(cfg.key.color, cfg.key.intensity);
  key.name = 'art:key';
  key.castShadow = true;
  key.shadow.mapSize.setScalar(SHADOW_SIZE[ctx.quality]);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.035;
  key.shadow.radius = 2;
  const sc = key.shadow.camera;
  sc.near = 1;
  sc.far = 160;
  group.add(key, key.target);

  globalUniforms.uRimColor.value.set(cfg.rim.color);
  globalUniforms.uRimStrength.value = cfg.rim.strength;
  globalUniforms.uSparkle.value = cfg.sparkle;
  setGlowScale(cfg.glowScale);

  // env map baked from the sky
  let envTex: THREE.Texture | null = null;
  if (ctx.renderer) {
    try {
      const pm = new THREE.PMREMGenerator(ctx.renderer);
      const s2 = new THREE.Scene();
      // below the horizon the env map sees lit snow (so metals/gold don't reflect a black void)
      const bake = new Sky({ ...cfg.sky, ground: cfg.bakeGround ?? new THREE.Color(cfg.hemi.ground).lerp(new THREE.Color(cfg.fog.color), 0.5).lerp(new THREE.Color('#ffffff'), 0.35) }, 50);
      bake.sunDir.set(0.3, 0.6, -0.75).normalize();
      s2.add(bake.mesh);
      // soft "studio" panels around the horizon so metals/gold/ice get highlights from any view
      const boxMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(cfg.key.color).multiplyScalar(6 * cfg.key.intensity / 3), side: THREE.DoubleSide });
      const boxGeo = new THREE.PlaneGeometry(9, 5);
      // plus a soft bright band all around (gives every vertical metal face a gradient highlight)
      const bandMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(cfg.key.color).lerp(new THREE.Color(cfg.sky.horizon), 0.4).multiplyScalar(1.6), side: THREE.DoubleSide });
      const bandGeo = new THREE.CylinderGeometry(32, 32, 7, 32, 1, true);
      const band = new THREE.Mesh(bandGeo, bandMat);
      band.position.y = 9;
      s2.add(band);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        const pnl = new THREE.Mesh(boxGeo, boxMat);
        pnl.position.set(Math.cos(a) * 30, 16 + (i % 2) * 6, Math.sin(a) * 30);
        pnl.lookAt(0, 0, 0);
        s2.add(pnl);
      }
      // a bright warm "bounce" patch low on the horizon so metals catch a highlight
      envTex = pm.fromScene(s2, 0, 0.1, 200).texture;
      bake.dispose();
      boxMat.dispose();
      boxGeo.dispose();
      bandMat.dispose();
      bandGeo.dispose();
      pm.dispose();
      scene.environment = envTex;
      scene.environmentIntensity = cfg.envIntensity;
    } catch (e) {
      console.warn('[art] env bake failed', e);
    }
  }

  // ground + scenery
  let ground: THREE.Mesh | null = null;
  if (cfg.ground) {
    ground = new THREE.Mesh(new THREE.CircleGeometry(620, 48), getMaterial(cfg.ground.material, { tileSize: cfg.ground.tile }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    ground.name = 'art:ground';
    ground.renderOrder = -10;
    group.add(ground);
  }
  const mountains = cfg.mountains ? mountainRing(cfg.mountains) : null;
  if (mountains) group.add(mountains);
  const scatter = cfg.scatter ? new Scatter(cfg.scatter) : null;
  if (scatter) {
    scatter.setDensity(SCATTER_DENSITY[ctx.quality]);
    group.add(scatter.group);
  }
  const hall = cfg.hall ? buildHall() : null;
  if (hall) group.add(hall.group);
  const lighthouse = cfg.farLighthouse ? farLighthouse() : null;
  if (lighthouse) group.add(lighthouse.group);
  const snow = cfg.snow ? new Snowfall(cfg.snow) : null;
  if (snow) {
    snow.setDensity(SNOW_DENSITY[ctx.quality]);
    group.add(snow.points);
  }

  ctx.onPreset(cfg);

  // ---- per-frame state ----
  const focus = new THREE.Vector3();
  let focusRadius = 22;
  let manualFocusT = 0;
  let groundY = -(cfg.ground?.drop ?? 10);
  let boundsDone = 0;
  let frames = 0;
  const camFwd = new THREE.Vector3();
  let keyYaw = NaN;
  let skyYaw = NaN;
  const lightDir = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const tmpBox = new THREE.Box3();
  const playArea = new THREE.Box3();

  const measurePlayArea = () => {
    playArea.makeEmpty();
    const override = scene.userData.artPlayArea as THREE.Box3 | undefined;
    if (override?.isBox3) playArea.copy(override);
    else
      for (const root of scene.children) {
        if (!root.name.startsWith('round:')) continue;
        root.updateWorldMatrix(true, true);
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.geometry) return;
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          tmpBox.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
          const sz = tmpBox.getSize(tmp);
          if (sz.x > 150 || sz.z > 150) return; // big backdrop planes
          if ((m as THREE.InstancedMesh).isInstancedMesh) {
            const im = m as THREE.InstancedMesh;
            if (!im.boundingBox) im.computeBoundingBox();
            tmpBox.copy(im.boundingBox!).applyMatrix4(m.matrixWorld);
          }
          playArea.union(tmpBox);
        });
      }
    if (playArea.isEmpty()) playArea.set(new THREE.Vector3(-15, 0, -15), new THREE.Vector3(15, 2, 15));
    const gy = scene.userData.artGroundY;
    groundY = typeof gy === 'number' ? gy : playArea.min.y - (cfg.ground?.drop ?? 10);
    if (scatter) scatter.setExclusion(new THREE.Box2(new THREE.Vector2(playArea.min.x, playArea.min.z), new THREE.Vector2(playArea.max.x, playArea.max.z)), groundY);
    if (hall) hall.setBounds(playArea, groundY);
  };

  const handle: ArtEnvironmentHandle = {
    preset,
    config: cfg,
    update(dt: number, camera: THREE.Camera) {
      frames++;
      if ((frames === 2 || frames === 20 || frames === 90 || frames === 300) && boundsDone < 4) {
        boundsDone++;
        measurePlayArea();
        // pre-compile every program in the scene (incl. off-screen course parts and late props)
        // so nothing compiles mid-race. Same HDR target state as the post-FX scene pass.
        if (ctx.renderer) warmPrograms(ctx.renderer, scene, camera);
      }
      globalUniforms.uArtTime.value += dt;
      sky.update(dt, camera);

      camera.getWorldDirection(camFwd);
      const yaw = Math.atan2(camFwd.x, camFwd.z);
      const k = Number.isNaN(keyYaw) ? 1 : 1 - Math.exp(-dt / 2.5);
      const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
      keyYaw = Number.isNaN(keyYaw) ? yaw : keyYaw + wrap(yaw - keyYaw) * k;
      skyYaw = Number.isNaN(skyYaw) ? yaw : skyYaw + wrap(yaw - skyYaw) * k;

      // sky glow sits in view (in front of the camera)
      const sa = skyYaw + deg(cfg.skyAzimuth);
      const se = deg(cfg.skyElevation);
      sky.sunDir.set(Math.sin(sa) * Math.cos(se), Math.sin(se), Math.cos(sa) * Math.cos(se));

      // key light from the camera side, offset to the side for 3/4 lighting
      const ka = keyYaw + Math.PI + deg(cfg.key.azimuth);
      const ke = deg(cfg.key.elevation);
      lightDir.set(Math.sin(ka) * Math.cos(ke), Math.sin(ke), Math.cos(ka) * Math.cos(ke));

      // shadow focus: explicit (core) or where the camera looks
      if (manualFocusT > 0) manualFocusT -= dt;
      else {
        const cp = camera.position;
        const refY = playArea.isEmpty() ? 0 : Math.min(Math.max(cp.y - 30, playArea.min.y), playArea.max.y);
        let t = camFwd.y < -0.08 ? (cp.y - refY) / -camFwd.y : 18;
        t = THREE.MathUtils.clamp(t, 6, 34);
        focus.copy(cp).addScaledVector(camFwd, t);
        focusRadius = THREE.MathUtils.clamp(t * 0.85, 12, 26);
      }
      placeShadow(key, focus, focusRadius, lightDir);

      if (ground) {
        const snap = (cfg.ground!.tile || 4) * 4;
        ground.position.set(Math.round(camera.position.x / snap) * snap, groundY, Math.round(camera.position.z / snap) * snap);
      }
      if (mountains) mountains.position.set(camera.position.x, groundY, camera.position.z);
      scatter?.update(camera);
      hall?.update(camera);
      if (lighthouse && cfg.farLighthouse) {
        const la = skyYaw + deg(cfg.farLighthouse.azimuth);
        playArea.getCenter(tmp);
        if (playArea.isEmpty()) tmp.copy(camera.position);
        lighthouse.group.position.set(tmp.x + Math.sin(la) * cfg.farLighthouse.distance, groundY, tmp.z + Math.cos(la) * cfg.farLighthouse.distance);
        lighthouse.group.rotation.y = la + Math.PI / 2;
        lighthouse.update(dt);
      }
      if (snow) snow.update(dt, camera, ctx.renderer ? ctx.renderer.domElement.height : 1080);
    },
    setShadowFocus(center: THREE.Vector3, radius?: number) {
      focus.copy(center);
      if (radius !== undefined) focusRadius = THREE.MathUtils.clamp(radius, 6, 40);
      manualFocusT = 1.0;
    },
    setQuality(q: Quality) {
      const n = SHADOW_SIZE[q];
      if (key.shadow.mapSize.x !== n) {
        key.shadow.mapSize.setScalar(n);
        key.shadow.map?.dispose();
        key.shadow.map = null;
      }
      snow?.setDensity(SNOW_DENSITY[q]);
      scatter?.setDensity(SCATTER_DENSITY[q]);
    },
    dispose() {
      group.removeFromParent();
      sky.dispose();
      snow?.dispose();
      scatter?.dispose();
      hall?.dispose();
      lighthouse?.dispose();
      mountains?.geometry.dispose();
      (mountains?.material as THREE.Material | undefined)?.dispose();
      ground?.geometry.dispose();
      key.shadow.map?.dispose();
      key.dispose();
      hemi.dispose();
      envTex?.dispose();
      if (scene.environment === envTex) {
        scene.environment = prev.environment;
        scene.environmentIntensity = prev.envI;
      }
      // only restore if a newer environment hasn't taken over in the meantime
      if (scene.fog === fog) scene.fog = prev.fog;
      if (scene.background === background) scene.background = prev.background;
    },
  };
  return handle;
}

let warmRT: THREE.WebGLRenderTarget | null = null;
function warmPrograms(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  warmRT ??= new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const prev = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(warmRT);
    renderer.compileAsync(scene, camera).catch(() => {});
  } catch {
    /* best effort */
  } finally {
    renderer.setRenderTarget(prev);
  }
}

const _lp = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();

/** Tight ortho shadow box around `focus`, snapped to texels to stop shimmering. */
function placeShadow(light: THREE.DirectionalLight, focus: THREE.Vector3, radius: number, dir: THREE.Vector3) {
  const cam = light.shadow.camera;
  const texel = (radius * 2) / light.shadow.mapSize.x;
  // light-space basis
  _up.set(0, 1, 0);
  if (Math.abs(dir.y) > 0.99) _up.set(0, 0, 1);
  _right.crossVectors(_up, dir).normalize();
  _up.crossVectors(dir, _right).normalize();
  const r = Math.round(focus.dot(_right) / texel) * texel;
  const u = Math.round(focus.dot(_up) / texel) * texel;
  const f = focus.dot(dir);
  _lp.set(0, 0, 0).addScaledVector(_right, r).addScaledVector(_up, u).addScaledVector(dir, f);
  light.target.position.copy(_lp);
  light.position.copy(_lp).addScaledVector(dir, 80);
  light.target.updateMatrixWorld();
  light.updateMatrixWorld();
  if (cam.right !== radius) {
    cam.left = -radius;
    cam.right = radius;
    cam.top = radius;
    cam.bottom = -radius;
    cam.updateProjectionMatrix();
  }
  void _m;
}

// ---- workshop hall ---------------------------------------------------------------------------

function buildHall() {
  const group = new THREE.Group();
  group.name = 'art:hall';
  const R = 70;
  const H = 34;
  const wallMat = createMaterial('dark-wood', { tileSize: 5, color: '#9a7a62' });
  wallMat.side = THREE.BackSide;
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 32, 1, true), wallMat);
  wall.position.y = H / 2;
  group.add(wall);
  // tall glowing windows showing a snowy night outside + warm lamp globes hung high
  const winGeo = new THREE.PlaneGeometry(6, 11);
  const winTex = windowTexture();
  const winMat = new THREE.MeshBasicMaterial({ map: winTex, color: new THREE.Color(1.5, 1.5, 1.5), side: THREE.DoubleSide, fog: true });
  const N = 20;
  const wins = new THREE.InstancedMesh(winGeo, winMat, N);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a - Math.PI / 2);
    m.compose(new THREE.Vector3(Math.cos(a) * (R - 0.3), 12, Math.sin(a) * (R - 0.3)), q, new THREE.Vector3(1, 1, 1));
    wins.setMatrixAt(i, m);
  }
  wins.frustumCulled = false;
  group.add(wins);
  const lampGeo = new THREE.SphereGeometry(0.9, 12, 8);
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffc070').multiplyScalar(5) });
  const cordGeo = new THREE.CylinderGeometry(0.04, 0.04, 10, 4);
  const cordMat = new THREE.MeshBasicMaterial({ color: '#1a0d08' });
  const LN = 49;
  const lamps = new THREE.InstancedMesh(lampGeo, lampMat, LN);
  const cords = new THREE.InstancedMesh(cordGeo, cordMat, LN);
  lamps.frustumCulled = cords.frustumCulled = false;
  group.add(lamps, cords);
  const bounds = new THREE.Box3(new THREE.Vector3(-20, 0, -20), new THREE.Vector3(20, 0, 20));
  let groundY = 0;
  let lastKey = '';
  return {
    group,
    setBounds(b: THREE.Box3, gy: number) {
      bounds.copy(b);
      groundY = gy;
      lastKey = '';
    },
    update(camera: THREE.Camera) {
      // walls follow the camera; lamps sit on a world grid (wrapping), above the play area
      wall.position.set(camera.position.x, groundY + H / 2, camera.position.z);
      wins.position.set(camera.position.x, groundY, camera.position.z);
      const cell = 14;
      const cx = Math.round(camera.position.x / cell);
      const cz = Math.round(camera.position.z / cell);
      const keyS = `${cx},${cz}`;
      if (keyS === lastKey) return;
      lastKey = keyS;
      const top = Math.max(bounds.max.y + 9, groundY + 18);
      let n = 0;
      for (let j = -3; j <= 3; j++)
        for (let i = -3; i <= 3; i++) {
          const x = (cx + i) * cell + 3;
          const z = (cz + j) * cell + 3;
          m.makeTranslation(x, top, z);
          lamps.setMatrixAt(n, m);
          m.makeTranslation(x, top + 5.6, z);
          cords.setMatrixAt(n, m);
          n++;
        }
      lamps.count = cords.count = n;
      lamps.instanceMatrix.needsUpdate = true;
      cords.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      wall.geometry.dispose();
      wallMat.dispose();
      winGeo.dispose();
      winMat.dispose();
      winTex.dispose();
      lampGeo.dispose();
      lampMat.dispose();
      cordGeo.dispose();
      cordMat.dispose();
      wins.dispose();
      lamps.dispose();
      cords.dispose();
    },
  };
}

/** Arched factory window: snowy night outside, mullions, snow on the sill. Opaque canvas. */
function windowTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2a1810';
  g.fillRect(0, 0, W, H);
  const pad = 10;
  const arch = (inset: number) => {
    g.beginPath();
    g.moveTo(pad + inset, H - pad - inset);
    g.lineTo(pad + inset, W / 2);
    g.arc(W / 2, W / 2, W / 2 - pad - inset, Math.PI, 0);
    g.lineTo(W - pad - inset, H - pad - inset);
    g.closePath();
  };
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#16224f');
  sky.addColorStop(0.7, '#3f5fae');
  sky.addColorStop(1, '#8fb0e8');
  arch(0);
  g.fillStyle = sky;
  g.fill();
  g.save();
  arch(0);
  g.clip();
  // distant snowy hills + flakes
  g.fillStyle = '#c9d8f4';
  g.beginPath();
  g.moveTo(0, H);
  for (let x = 0; x <= W; x += 8) g.lineTo(x, H - 46 - Math.sin(x * 0.07) * 10 - Math.sin(x * 0.19) * 4);
  g.lineTo(W, H);
  g.fill();
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 70; i++) {
    const x = (i * 37.7) % W;
    const y = (i * 91.3) % (H - 40);
    g.globalAlpha = 0.5 + ((i * 13) % 10) / 20;
    g.fillRect(x, y, 2, 2);
  }
  g.globalAlpha = 1;
  g.restore();
  // mullions
  g.strokeStyle = '#3a2216';
  g.lineWidth = 7;
  arch(0);
  g.stroke();
  g.beginPath();
  g.moveTo(W / 2, 12);
  g.lineTo(W / 2, H - pad);
  for (const y of [W / 2, H * 0.55, H * 0.78]) {
    g.moveTo(pad, y);
    g.lineTo(W - pad, y);
  }
  g.stroke();
  // snow on the sill
  g.fillStyle = '#f4f8ff';
  g.beginPath();
  g.ellipse(W / 2, H - pad - 2, W / 2 - 4, 9, 0, Math.PI, 0);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
