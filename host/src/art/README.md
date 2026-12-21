# Art kit — cheat-sheet for round authors

One look for the whole game: soft 3D cartoon, warm key light, cool fill, rim light, gentle
bloom on glowing things, snowfall, sparkly snow and ice. Use `ctx.art` for everything you
can see, and the look stays consistent across rounds.

Gallery (every material, prop and preset, with real characters):
`/host/src/art/gallery.html?preset=snowy-day&cam=front|wide|hero|props|sky&fx=1`

## Materials — `ctx.art.material(name, { color?, tileSize? })`

Cached and shared. Never mutate a returned material; ask for a new `color`/`tileSize` instead.
Textures are **box-mapped in object space**: `tileSize` = metres per tile, and the pattern
sticks to moving/rotating objects. They work on any geometry (no UVs needed).

| Name | Use it for | Default tile |
|---|---|---|
| `snow` | ground, platforms, snow caps. Glints in the key light | 3 m |
| `packed-snow` | trodden paths, start/finish areas (greyer, so paths read) | 2.5 m |
| `ice` | slippery surfaces (pair with `setSurface('ice')`), thin-ice tiles. Glossy with deep cracks | 3 m |
| `water` | open water / lake below thin ice. Dark, glossy, reflects the sky | — |
| `candy-stripe` | poles, hammers, rails, bars. Helical stripes around the object's **local Y axis** (CylinderGeometry). `color` = stripe colour | 0.55 m per turn |
| `gingerbread` | blocks, walls, stairs. Piped-icing border per tile, so tile ≈ block size | 1.6 m |
| `icing` | ramps, trims, rims, roofs | 1.5 m |
| `wood` / `dark-wood` | planks, platforms, posts, crates (planks run along the texture V) | 1.6 m |
| `metal` | machinery, frames, conveyor sides (brushed, reflective) | 1 m |
| `gold` | coins, trophies, trims, rings (very shiny, catches highlights) | 0.6 m |
| `red-plastic` / `green-plastic` | bumpers, pads, toy parts. `color` works for any plastic colour | 2 m |
| `felt-red` / `felt-green` | banners, sacks, cushions, soft things. Strong fuzzy rim | 0.6 m |
| `pine` | hedges, garlands, wreaths on primitives | 0.8 m |
| `rubber` | conveyor belts, tyres, cables (ridged) | 1.2 m |
| `glow-warm` / `glow-cold` | bulbs, lanterns, windows, goal lines: anything that should **bloom**. `color` changes the glow colour | — |

`ctx.art.giftWrap(color, ribbon?)`: wrapping paper (dots, stripes, stars or snowflakes, picked
from the colour) with a ribbon cross on every face. Centre the box geometry on its origin so the
ribbon sits in the middle. Use it for presents, crates and anything "parcel".

Tips:
- Ground under a race: `snow` or `packed-snow` at tile 4–6. Big flat floors look best at 4+.
- Anything dangerous should read at a glance. Use the saturated plastics, candy stripes or `glow-*` edges.
- Use `glow-*` sparingly (bulbs, edges, goal lines), so bloom stays special.

## Props — `await ctx.art.prop(name)`

Each call returns a cheap clone (shared geometry and materials). Origin = base centre, +Y up,
front = +Z, real metres. Shadows are already on. `preload([...])` in `create()` so nothing pops in.

| Prop | Height | Notes |
|---|---|---|
| `pine-tree`, `pine-tree-snowy` | 3.2 / 3.3 m | ~2 m wide. Scale 1.5–2.6 for big trees |
| `tree-decorated` | 3.4 m | baubles + star, ~1.9 m wide |
| `present`, `present-tall`, `present-round` | 0.55 / 0.8 / 0.6 m | 0.43 / 1.24×0.86 / 0.7 m footprint |
| `present-stack` | 1.15 m | 3 presents, 1.5 × 1.1 m |
| `candy-cane`, `candy-cane-green` | 1.5 m | hook along X |
| `snowman` | 1.6 m | |
| `lamp-post` | 3.0 m | glowing lantern (blooms at night) |
| `fence` | 1.0 m | one section, 2.75 m long along X |
| `rock-snowy` | 1.3 m | 2.4 × 2 m cluster |
| `cabin` | 4.6 m | log cabin, 5 × 4 m footprint, glowing windows, door at +Z |
| `sleigh` | 1.35 m | red with gold runners, 1.1 × 2.3 m (long along Z) |
| `reindeer` | 1.7 m | |
| `toy-train`, `train-wagon` | 1.3 / 1.1 m | 2.0 / 2.5 m long along Z |
| `nutcracker` | 2.0 m | |
| `ornament` | 0.5 m | glossy red bauble |
| `star` | 1.0 m | gold, glows. Origin at the bottom tip, faces +Z |
| `stocking` | 0.7 m | |
| `gingerbread-man` | 1.0 m | |
| `wreath` | 0.9 m | |
| `fairy-lights` | — | 4 m string along X, centred, sags 0.45 m. Hang it from its ends |
| `snow-pile` | 0.6 m | wide soft mound, 3 × 3.3 m |
| `bench` | 0.9 m | 1.4 m long along X |

**Norwegian Christmas** (procedural, `norsk-props.ts`):

| Prop | Height | Notes |
|---|---|---|
| `red-cabin` | 5 m | falu-red board house, white trim/frames, snowy roof, warm windows, door + wreath at +Z. ~6.9 × 5.4 m |
| `stabbur` | 4 m | storehouse on stilts, overhanging upper storey, stair at +Z. ~4 × 3.8 m |
| `julenek` | 2.2 m | oat sheaf on a pole, red bow, two bullfinches |
| `julebukk` | 1.2 m | straw goat with red ribbons, head toward +Z, ~1.4 m long |
| `nisse` | 1.0 m | grey wool, red knitted cap, white beard, faces +Z |
| `troll` | 3 m | friendly mossy troll with a pine on its head (static), ~2.5 m wide |
| `birch-tree` | 4.5 m | bare winter birch, snow on branches |
| `lantern` | 0.5 m | candle lantern (glows) |
| `flag-garland` | — | 4 m string of Norwegian flags along X, sags 0.4 m (like `fairy-lights`) |
| `kicksled` | 1.0 m | spark: chair on long runners, ~1.7 m along Z, front +Z |
| `cheese-wheel` | 0.4 m | brown cheese wheel lying flat, 0.9 m wide. Rotate 90° about X to roll it |
| `gingerbread-house` | 1.2 m | icing roof, gumdrops, glowing windows |
| `ring-cake` | 0.9 m | stacked almond rings + tiny flags |
| `stave-church` | 14 m | backdrop scale, dragon heads, ~10 × 8 m |
| `rowboat` | 0.9 m | double-ended boat with raised stems, ~3.3 m along Z, oars inside |
| `paper-star` | 0.6 m | glowing window star; hang it (cord at the top) |
| `wooden-sign` | 1.6 m | signpost with two blank arrow boards |

**Sørlandet coast** (procedural, `sorland-props.ts`; stylised Homborsund / Grimstad / Lillesand):

| Prop | Height | Notes |
|---|---|---|
| `lighthouse` | ~21 m | square concrete tower (glowing lantern room, red cap) against the gable of a white two-family keeper's house running along +X (~9.4 × 6.4 m). **Origin = tower axis at the base, not recentred.** `obj.userData.beamOrigin` (Vector3, local, ≈ y 17.7) is the lamp centre for your beam |
| `white-house` | 9.2 m | two-storey white Sørlandet house, dark roof, dormer with star, pilastered blue door + wreath at +Z, candle arches. ~8.6 m wide |
| `boathouse` | 5.3 m | red sjøbu on a granite footing, double doors + hoist beam at +Z, landing planks |
| `stone-church` | 12 m | grey stone church, west tower with dark octagonal spire at −X, chancel at +X, glowing windows, graveyard candles |
| `pharmacy-house` | 8 m | old white corner pharmacy (chamfered corner door, hanging mortar-and-pestle sign) |
| `skerry` | ~3 m (raw) | granite skerry ~6 m wide. **Origin at the waterline; walkable top at y ≈ 1.0, rock reaches y −2.** Not rescaled. Place it with y = water level |
| `sailboat` | real metres | 4.2 m double-ended snekke with mast, furled sail and Christmas lights; long along Z. Waterline at y ≈ 0.35 |
| `signal-flag` | 3.2 m | granite block, white pole, gold finial and a cloth flag |

- **Signal-flag cloth**: the flag is a separate child mesh named `'cloth'` with its own material
  per `prop()` clone, so `(obj.getObjectByName('cloth') as Mesh).material.color.set(teamColor)`
  only tints that flag. With `propInstanced`, the `'cloth'` InstancedMesh has its own material
  (base red): set its colour to white once, then `setColorAt(i, teamColor)` per instance.
- `lighthouse` and `skerry` are "raw": their origins are where the real thing touches the
  ground/water, and the catalogue height is only informative.

Review them with `gallery.html?cam=lineup` (also `lineup-close`, `lineup-big`), and the coast
props with `gallery.html?preset=skerry-coast&cam=coast` (also `coast-close`, `coast-wide`).

**Many copies, one draw call**: `await ctx.art.propInstanced('pine-tree-snowy', matrices)`
returns a Group of InstancedMeshes (one per material). Use it for rows of trees, fences,
candy canes and so on. The budget is ≤ 250 draw calls with 12 players.

## Environment presets (`RoundDefinition.environment`)

The kit adds the sky, fog, lights (ONE shadow-casting key light), the env map, distant mountains,
a forest/village **outside your play area**, a far ground and snowfall. You don't add lights.

| Preset | Mood | Ground |
|---|---|---|
| `lobby` | blue hour, peach horizon, glowing village windows, gentle snow | snow at your floor level |
| `snowy-day` | crisp blue sky, bright sun, clouds, light snow | snow 12 m below your lowest geometry (falls read as falls) |
| `workshop` | indoor toy factory: warm tungsten, wooden hall with arched night windows, hanging lamps, dust motes | wood floor 12 m below |
| `frozen-lake-dusk` | pink/purple dusk, low sun glow, glossy ice | dark water 4 m below |
| `village-night` | moonlit night, stars, cosy houses, heavy snow, strong bloom | snow at your floor level |
| `starry-night` | dramatic finale: aurora, moon, dense stars | snow 20 m below |
| `fjord-dock` | blue hour on a fjord: steep snowy walls, first stars, faint aurora, red boathouses on a shore ring 85 m from the play-area centre | dark water 3 m below |
| `mountain-farm` | coastal farm near Homborsund: low golden winter sun, birches, white + red farm houses, sea beyond 95 m, far lighthouse | snow 10 m below |
| `skerry-coast` | winter archipelago at dusk: open sea, distant skerries and low islands, far lighthouse with a sweeping beam | water 1 m below (set `artGroundY` to your water level) |
| `white-town` | Sørlandet harbour town at night: rows of white houses with warm windows, stone church, stars | snow at your floor level |

Every outdoor preset is tuned towards Sørlandet: low rounded granite hills with forest and
patchy snow, mostly white houses with some red and ochre ones (warm windows), pine + birch, and
stone-church silhouettes, all around (never inside) the play area. Night presets (`lobby`,
`village-night`, `starry-night`) have northern lights.

- **Far lighthouse** (`mountain-farm`, `skerry-coast`): a small lighthouse with a rotating
  beam, placed far out ahead of the camera on the env ground. It is the scene object named
  `'art:far-lighthouse'`; hide it (`scene.getObjectByName('art:far-lighthouse')!.visible = false`)
  if your round has its own lighthouse in that direction.
- Rounds on water should set `ctx.scene.userData.artGroundY` to the water level so the far
  islands, skerries and lighthouse sit on the sea, not on a floor 10 m below.

- The play area is measured automatically from `ctx.root` a few frames after `create()`. Huge
  planes (>150 m) are ignored. Override it with `ctx.scene.userData.artPlayArea = new THREE.Box3(...)`
  and the env ground height with `ctx.scene.userData.artGroundY = y`. Set both in `create()`
  and restore them in `dispose()`. Pin them if you keep pooled or hidden meshes far below the
  arena (e.g. at y −40): they otherwise drag the env ground down and bury the scenery.
- **Lighting is "faces first"**: the key light's direction slowly follows the camera azimuth, so
  the faces turned toward the camera are always 3/4 front-lit. The sun/moon glow sits in front
  of the camera.
- **Shadows**: tight 2048² box (1024² on low), ~22 m radius, auto-centred where the camera looks.
  Core can pin it with `env.setShadowFocus(center, radius)`.
- Your own emissive bits: `glow-*` materials, or any material with emissive/colour > 1 (HDR),
  will bloom. Night presets bloom more.

## Effects

`ctx.art.effects.puff(scene, at, { color?, size? })` for landings, hits and snow bursts.
`confetti(scene, at)` for wins and goals (also sparkles). `sparkle(scene, at)` for pickups,
checkpoints and magic. All three are pooled, cost no allocations, and take at most 3 draw calls.

## Performance (Iris Xe, 1080p, medium, sandbox + 12 bots)

About 125 draw calls in total. Uncapped ~7 ms/frame. The env costs about 8 draw calls (sky,
mountains, ground, forest, houses+windows, snow, shadow). `?quality=low` gives a 1024² shadow,
fewer flakes and trees, and smaller bloom. `high` gives SMAA.
