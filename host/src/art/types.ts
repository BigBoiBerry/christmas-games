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
  | 'glow-cold'
  | 'water'; // dark glossy water / open lake (add-only)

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
  | 'gingerbread-man'
  // add-only (art kit):
  | 'tree-decorated' // snowy pine with baubles + star, ~3.4 m
  | 'wreath' // door wreath, ~0.9 m
  | 'fairy-lights' // 4 m catenary of glowing multicolour bulbs along +X, hang from its ends
  | 'snow-pile' // soft snow mound, ~0.6 m
  | 'bench' // park bench, ~0.9 m
  | 'train-wagon' // toy train wagon to follow 'toy-train'
  | 'candy-cane-green'
  | 'present-tall'
  | 'present-round'
  // add-only (Norwegian Christmas re-theme):
  | 'red-cabin' // red wooden Norwegian house, white window frames/trim, ~5 m
  | 'stabbur' // traditional storehouse on stilts, ~4 m
  | 'julenek' // sheaf of oats on a pole for the birds, ~2.2 m
  | 'julebukk' // straw Christmas goat with red ribbons, ~1.2 m
  | 'nisse' // farm gnome: grey wool, red knitted cap, white beard, ~1.0 m
  | 'troll' // friendly mossy mountain troll (static scenery), ~3 m
  | 'birch-tree' // snowy bare birch, ~4.5 m
  | 'lantern' // candle lantern, ~0.5 m
  | 'flag-garland' // 4 m string of small Norwegian flags along +X, hang from its ends
  | 'kicksled' // kick-sled (spark), ~1.0 m
  | 'cheese-wheel' // brown cheese wheel, ~0.9 m wide
  | 'gingerbread-house' // ~1.2 m
  | 'ring-cake' // tower of stacked almond rings with tiny flags, ~0.9 m
  | 'stave-church' // dark wooden stave church, backdrop scale ~14 m
  | 'rowboat' // small wooden boat, ~0.9 m
  | 'paper-star' // window advent star, ~0.6 m
  | 'wooden-sign' // signpost, ~1.6 m
  // add-only (2026-12-21, local Sørlandet theme: Homborsund / Grimstad / Lillesand):
  | 'lighthouse' // Homborsund-fyr style: square ~20 m tower against the gable of a white keeper's house, red lantern room, beam origin at top
  | 'white-house' // Sørlandet white wooden house, 2 storeys, dark roof, warm windows, ~8 m
  | 'boathouse' // red sea-shed (sjøbu) on stone footing, ~5 m
  | 'stone-church' // medieval grey stone church with small tower (Fjære style), backdrop ~12 m
  | 'pharmacy-house' // old white corner house with green door and sign, Grimstad-pharmacy style, ~8 m
  | 'skerry' // smooth rounded granite islet with snow patches, ~6 m wide, top at y≈1
  | 'sailboat' // small wooden sailboat (snekke with mast), ~4 m long
  | 'signal-flag'; // flag on a pole with a swappable coloured cloth, ~3 m
// Notes on the Sørlandet props (add-only documentation):
//  * 'lighthouse': built in real metres with the TOWER AXIS AT THE ORIGIN (the keeper's house extends
//    along +X). The glowing lantern-room centre is at y≈17.7 and is also given as
//    `obj.userData.beamOrigin` ([x, y, z] in prop space; propInstanced groups carry it too).
//  * 'skerry': origin = waterline centre; near-flat walkable top at y≈1 (radius ~2.2 m, edge ~3 m);
//    the rock continues ~2 m below the origin so it never floats.
//  * 'sailboat': keel at y=0, waterline ≈ 0.35 m, bow toward +Z.
//  * 'signal-flag': the cloth is a separate child mesh named 'cloth' with its OWN material per
//    prop() clone — recolour it with `(obj.getObjectByName('cloth') as Mesh).material.color.set(c)`.
//    With propInstanced() the cloth is the InstancedMesh named 'cloth' (own material per call; use
//    setColorAt for per-flag colours — the base colour is red, so set the material colour to white
//    first if you tint per instance).


export type EnvironmentPreset =
  | 'lobby' // cosy evening village square, warm lights
  | 'snowy-day' // bright crisp winter day, blue sky (Snowball Slope)
  | 'workshop' // indoor toy factory, warm tungsten + coloured accents (Workshop Rush)
  | 'frozen-lake-dusk' // pink/purple dusk sky, ice reflections (Thin Ice)
  | 'village-night' // festive night, fairy lights (Present Panic)
  | 'starry-night' // dramatic final, northern lights (Star on Top)
  // add-only:
  | 'fjord-dock' // wooden dock on a fjord, steep snowy mountains, clear blue hour (Troll Bowling)
  | 'mountain-farm' // snowy mountain summer-farm in low winter sun (Julebukk Stampede)
  // add-only (2026-12-21, Sørlandet coast):
  | 'skerry-coast' // winter archipelago off Homborsund: open grey-blue sea, granite skerries, lighthouse beam, dusk
  | 'white-town'; // Sørlandet harbour town at night: white wooden houses, harbour lights, snow (Grimstad/Lillesand)


export interface EnvironmentHandle {
  /** Animate sky, snowfall etc. */
  update(dt: number, camera: THREE.Camera): void;
  /** Re-centre the tight shadow camera on the action (call every frame with the camera focus
   *  point; radius = half-size of the shadowed area in metres, default 22). Without calls the
   *  kit auto-focuses where the camera looks. Add-only. */
  setShadowFocus?(center: THREE.Vector3, radius?: number): void;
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
  /** Many copies of a prop in ONE draw call per material (InstancedMesh). `transforms` place each
   *  copy (prop origin = base centre). Shadows on. Add-only. */
  propInstanced(name: PropName, transforms: THREE.Matrix4[]): Promise<THREE.Object3D>;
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
