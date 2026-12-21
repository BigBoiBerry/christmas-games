# Character visuals (`host/src/character/`)

The chibi player character: a big round head with the player's cartoon face, a chunky knitted
sweater in `profile.color`, scarf, mittens, boots and a deterministic hat. It has procedural
animation with squash and stretch, emotes and FX. Contract: [`types.ts`](./types.ts) (unchanged).

```ts
import { createCharacterVisual } from './character';

const vis = await createCharacterVisual({ profile, quality: 'high' }); // resolves after the face loads (max 4 s, then fallback)
scene.add(vis.object);

// every render frame, after physics:
vis.object.position.copy(capsuleFeet);   // origin = feet, model faces +Z
vis.object.quaternion.copy(bodyYawQuat); // core owns position/quaternion; the visual never touches them
vis.update(dt, sample);
```

## Integration notes for core

- **Call `update(dt, sample)` once per rendered frame**, after you set position and quaternion.
  `dt` is clamped to 0.1 s. The visual derives acceleration, turn rate and lean from consecutive
  samples, so skipping frames makes motion choppy. Off-screen characters may be updated less often.
- **`sample.velocity` is world space.** The visual converts it into the character's local frame.
- **`jumped` / `landed` should be true for exactly one frame.** Landing squash and dust scale with
  the fall speed seen just before `landed`.
- **State → animation:**

  | `state` / flag | Animation |
  |---|---|
  | `ground`, `grounded=true` | idle ↔ run blend by horizontal speed (0.25 → 1.4 m/s). Stride rate and amplitude scale with speed. Leans into acceleration and banks into turns. Idle characters look toward the camera. |
  | `ground`, `grounded=false`, or `air` | rise / apex / fall-flail, chosen by `velocity.y` |
  | `diving` | belly-flop (pivots about the chest, arms forward) |
  | `tumbling` | flail, dizzy stars, and its own spin **only if the root is upright** (world up · object up > 0.94). If core rotates the body itself, the spin is skipped so it isn't doubled. |
  | `getting-up` | ~1.05 s keyframed push-up with a head shake. The dizzy stars fade out. |
  | `grabbing` | arms reach forward; the legs keep running |
  | `carrying: true` | arms up over the head with stretchy noodle arms; the hat squashes down |
  | `finished` | happy hops |
  | `eliminated` | ghost: blue tint, translucent, no shadow |

- **`carrySocket`**: parent the carried object to it, with the object's origin at its base. It sits
  on top of the head and follows head bob and squash.
- **Emotes** (`emote(e)`): one-shot (durations in `EMOTE_DURATION`). Full body when standing,
  upper body only while running. Cancelled by tumbling, diving, getting-up and eliminated. A
  standing emote turns to face the camera (taunt turns away).
- **`setDecoration`** takes partial updates (omitted fields keep their value):
  - `crown` pops a gold crown on with sparkles (the hat hides while crowned)
  - `teamColor` recolours the scarf and mittens and shows an armband; `null` removes it
  - `ghost` is the same look as `eliminated`
- **`setAvatar`** can be called at any time, for example when the AI face arrives. It pops the new
  face in with a flash and sparkles. If the load fails, the previous good face (or the procedural
  fallback) stays. With `headModelUrl` set and status `ready`, the .glb loads asynchronously and
  replaces the sphere head.
- **Camera**: detected automatically in `onBeforeRender`, so no API is needed. It drives
  look-at-camera for idle characters and emotes.
- **`dispose()`** releases everything. Geometry, materials and textures are ref-counted and shared
  across characters. A create/decorate/dispose loop returns `renderer.info.memory` to its
  baseline (`?leaktest=1`).
- **`quality: 'low'`**: fewer segments (~4.9k triangles vs ~11k), no knit bump mapping, and a
  256² fallback face.

## Performance (measured in the showcase)

- **Draw calls per character:** 2 in the main pass (body + head) and 2 in the shadow pass.
  - +1 while crowned (no shadow)
  - +1 while FX particles are active
  - ghosts drop their shadows
- **One skinned mesh** holds body, outfit, hat, scarf and mittens on a 24-bone skeleton.
- **CPU:** `update()` for 12 characters ≈ 0.1–0.2 ms per frame.
- **Not yet measured on real Iris Xe.** If it's over budget, use `quality: 'low'` first.

## Face image expectations (for the avatar pipeline)

- **Format:** 512² PNG, transparent background, front-facing cartoon head (hair included) filling
  ~80% and centred. No dark outline at the silhouette edge.
- **Robustness:**
  - The alpha bbox is detected automatically.
  - A neck or shoulders below the chin are detected and clipped (`?faces=neck`).
  - Fully opaque images are assumed to be a centred head at 80%.
- **Head shape (`headshape.ts`):** the head mesh is a sphere pushed in or out by angle so its
  front outline matches the face PNG's silhouette (hair volume, jaw, ears). The face is projected
  along +Z right up to that outline. The average radius is 1.1 × the old head. Hat, crown, carry
  socket and carry arms follow the taller head. One mesh per face URL and quality, disposed with
  the face.
- **`face.json` (optional, next to `face.png`):** `{ hair: { length, volume }, glasses }`. Medium
  or long hair adds a hair drape at the back and turns the back/sides of the head to hair.
  Without it, short hair is assumed.
- **Head colours:** the sides and back take colours from just inside the face silhouette, blended
  with `palette.hair` (30%) and `palette.skin` (20%). The palette should describe the cartoon,
  not the photo.

## Dev showcase

`npm run dev`, then open `/host/src/character/showcase.html`. There is a HUD, and all parameters
are URL query params:

- `anim`: `cycle` (default), `idle`, `walk`, `run`, `circle`, `jump`, `fall`, `dive`, `tumble`,
  `getup`, `grab`, `carry`, `finished`, `eliminated`
- `emote`: `wave`, `dance`, `laugh`, `cry`, `celebrate`, `sad`, `taunt`
- `faces`: `mixed`, `test`, `fallback`, `glb`, `neck`, `urls` (with `urls=/presets/a/1/face.png,…`
  through the dev proxy; start the server on the matching `PORT`)
- `cam`: `front`, `three`, `side`, `back`, `top`, `close`, `hero`, `tv`
- `deco`: `crown`, `team`, `ghost`, `all`
- `n`: character count
- `t`: deterministic time; pauses the simulation
- `quality`: `low` or `high`
- `yaw`, `orbit`, `layout`, `hat`, `swap`, `hud=0`, `leaktest=1`

Screenshots (SwiftShader, needs Playwright Chromium):

```sh
npx tsx host/src/character/dev/shoot.ts                    # default set → tools/out/character-*.png
npx tsx host/src/character/dev/shoot.ts "name=anim=run&cam=side&t=1.3"
```

Other dev scripts:

- `dev/make-test-faces.ts` rasterises `assets/characters/test-faces/*.svg` to PNG.
- `dev/make-test-head.ts` writes the test `.glb` head.

## Files

| File | Contents |
|---|---|
| `index.ts` | `createCharacterVisual`, the `ChibiCharacter` class (pose application, secondary springs, decorations, avatar) |
| `anim.ts` | procedural animator: 38 pose channels, cross-faded state layers, emotes |
| `geometry.ts` | skeleton constants and the merged skinned body / outfit / hat / crown / head geometry |
| `materials.ts` | knit shader (stitch bump, motif texture), face-projection head shader, crown |
| `face.ts` | face PNG analysis (bbox, neck crop, edge colours, polar silhouette), `face.json`, loading cache, procedural fallback face |
| `headshape.ts` | per-face head mesh shaped to the face silhouette (+ long-hair drape) |
| `fx.ts` | per-character particle sprites (sparkles, stars, tears, notes, puffs, confetti) |
| `util.ts` | hashing, springs, outfit colour derivation |
