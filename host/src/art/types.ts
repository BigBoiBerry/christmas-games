// Contract for the shared art kit: look & feel, materials, props, environment, effects, post-FX.
// OWNER: architect. Add-only changes allowed (e.g. new MaterialName / PropName / preset);
// note them in your commit message.
import type * as THREE from 'three';

/** Named, tuned materials so every round shares one look (soft-3D cartoon, toon-ish shading). */
export type MaterialName =
  | 'snow'
  | 'ice'
  | 'packed-snow'
  | 'candy-stripe'
  | 'gingerbread'
  | 'icing'
  | 'wood'
  | 'dark-wood'
  | 'metal'
  | 'gold'
  | 'red-plastic'
  | 'green-plastic'
  | 'felt-red'
  | 'felt-green'
  | 'pine'
  | 'rubber'
  | 'glow-warm' // emissive fairy-light bulbs
  | 'glow-cold';

/** Christmas prop catalogue (CC0 models or procedural). Loaded/cloned on demand. */
export type PropName =
  | 'pine-tree'
  | 'pine-tree-snowy'
  | 'present'
  | 'present-stack'
  | 'candy-cane'
  | 'snowman'
  | 'lamp-post'
  | 'fence'
  | 'rock-snowy'
  | 'cabin'
  | 'sleigh'
  | 'reindeer'
  | 'toy-train'
  | 'nutcracker'
  | 'ornament'
  | 'star'
  | 'stocking'
  | 'gingerbread-man';

export type EnvironmentPreset =
  | 'lobby' // cosy evening village square, warm lights
  | 'snowy-day' // bright crisp winter day, blue sky (Snowball Slope)
  | 'workshop' // indoor toy factory, warm tungsten + coloured accents (Workshop Rush)
  | 'frozen-lake-dusk' // pink/purple dusk sky, ice reflections (Thin Ice)
  | 'village-night' // festive night, fairy lights (Present Panic)
  | 'starry-night'; // dramatic final, northern lights (Star on Top)

export interface EnvironmentHandle {
  /** Animate sky, snowfall etc. */
  update(dt: number, camera: THREE.Camera): void;
  dispose(): void;
}

export interface MaterialOptions {
  /** Override base colour (CSS hex / THREE.Color). */
  color?: THREE.ColorRepresentation;
  /** Texture repeat for tiling materials, in world metres per tile. */
  tileSize?: number;
}

export interface PostFX {
  render(dt: number): void;
  setSize(width: number, height: number): void;
  setCamera(camera: THREE.Camera): void;
  dispose(): void;
}

export type Quality = 'low' | 'medium' | 'high';

export interface ArtKit {
  material(name: MaterialName, opts?: MaterialOptions): THREE.Material;
  /** Gift-wrap material in a given colour with ribbon pattern. */
  giftWrap(color: THREE.ColorRepresentation, ribbon?: THREE.ColorRepresentation): THREE.Material;
  /** Returns a fresh clone of the prop. Origin at base centre, +Y up. Real-world-ish scale in metres. */
  prop(name: PropName): Promise<THREE.Object3D>;
  /** Preload props so prop() resolves instantly during play. */
  preload(names: PropName[]): Promise<void>;
  /** Sky, fog, lights (incl. the single shadow-casting sun), ambient snowfall, distant scenery. */
  applyEnvironment(scene: THREE.Scene, preset: EnvironmentPreset): EnvironmentHandle;
  effects: {
    /** Short puff of snow/dust, e.g. on landing. */
    puff(scene: THREE.Scene, at: THREE.Vector3, opts?: { color?: THREE.ColorRepresentation; size?: number }): void;
    confetti(scene: THREE.Scene, at: THREE.Vector3): void;
    sparkle(scene: THREE.Scene, at: THREE.Vector3): void;
    /** Call every frame to advance pooled particles. */
    update(dt: number): void;
  };
  createPostFX(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): PostFX;
  setQuality(q: Quality): void;
}
