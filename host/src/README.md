# TV host — guide for round authors

A round is a folder `host/src/rounds/<id>/index.ts` that default-exports a `RoundDefinition`
(contract: `rounds/types.ts`). Core finds it automatically. The sandbox
(`rounds/sandbox/index.ts`) uses every helper, so copy from it.

## Test your round

```
npm run dev                                    # or: PORT=3010 VITE_PORT=5180 npm run dev
http://localhost:5173/tv.html?round=<id>&bots=8&offline=1
```

| Param | Effect |
|---|---|
| `?round=<id>` | Jump straight into the round. It loops: results, standings, then the round again |
| `?round=sandbox&chase=1` | 150 m chase with two gaps and green checkpoints. Use `chase=final` to test the crown |
| `&intro=1` | Also play the intro card and camera flyover |
| `&bots=N` | Add N bots (0–12). They follow `botPath`, or `botTarget()` if there is no path |
| `&offline=1` | No server. Keyboard player 1 is added automatically |
| `&seed=N` | Seeds `ctx.rng()` and the bots |
| `&stats=1` | FPS, draw calls, triangles and physics time |
| `&quality=low\|medium\|high` | Quality presets |
| `&kb=0` | No keyboard players |
| `&fast=1` | Shorter show timings |

Keyboard player 1: **WASD** to move, **Space** jump, **Left Shift** dive, **E** grab (hold).
Player 2 joins in the lobby with **Enter**: **arrows**, **Enter** jump, **Right Shift** dive,
**Right Ctrl** grab.

TV keys: **G** start the show / play again / skip the intro, **Esc** back to the lobby,
**End** end the current round, **M** mute, **F** fullscreen.

### Headless screenshots

```
npx tsx tools/shot.ts --round <id> --bots 8 --t 2,6,12      # → tools/out/<id>-t2.png …
npx tsx tools/shot.ts --round <id> --query "intro=1" --t 1,4
npx tsx tools/shot.ts --show --bots 6                       # whole show, one PNG per phase
npx tsx tools/shot.ts --round <id> --bots 12 --bench 10 --gpu --query stats=1   # FPS / draw calls
npx tsx tools/hitch.ts --round <id> --secs 25                # long frames + shader programs compiled mid-game (real GPU)
npx tsx tools/probe.ts --round <id> --bots 8 --secs 40      # logs every player's state each second
npx tsx tools/feel.ts                                       # measures the real movement numbers
```

Screenshots run with `?shot=1`, so time only moves when the tool calls
`window.__game.advance(sec)`. Slow software GL doesn't change the result, and the same seed
gives the same picture.

## Movement numbers to design around

Measured with `tools/feel.ts`. Constants are in `player/tuning.ts`.

| | |
|---|---|
| Capsule | radius 0.35 m, height 1.4 m, mass 60 kg. Feet are `player.position` |
| Run speed | 7 m/s. Reaches 90% in about 0.12 s and stops in about 0.08 s |
| Jump | apex 1.6 m when held, about 0.9 m on a tap. Airtime 0.7 s |
| Running jump | reaches 4.9 m. Keep required gaps at 3.5 m or less |
| Dive | 2.9 m in the air plus a belly slide, 4.5 m in total, about 0.6 s until you can act again. Body is 0.7 m tall while diving, so obstacles with 0.9 m or more clearance can be dived under |
| Gravity | -22 m/s², plus extra gravity when falling and when jump is released early |
| Walkable slope | up to about 55° |
| Step | about 0.25 m bumps are climbed without jumping |
| Grab | reach 1.2 m (`Grabbable.radius`). Hold to carry. Release drops it with a small forward toss |
| Tumble | caused by `hit(..., tumbleSec)` or by any sudden sideways velocity change of 10.5 m/s or more. The player has no control, then gets up in 0.4 s |

## The context (`RoundContext`)

- Parent everything to `ctx.root`. Core removes it after the round and disposes its
  geometries. Materials and textures you create yourself, dispose in `dispose()`.
- `ctx.rng()` is seeded. Use it for layout and randomness so screenshots and replays match.
- `ctx.elapsed` counts seconds since `start()` (the countdown's GO). It is 0 during the intro.
- The world is Y up and 1 unit is 1 m. **Races run toward -Z**. With a front camera, pull DOWN to run toward the TV.

### Spawning

Return `count` non-overlapping `SpawnPoint`s from `getSpawnPoints(count)`, at least 1.2 m
apart. `yaw: 0` faces -Z. The spawn point is also each player's first checkpoint.

### Camera

- **chase** (races and finals) uses a face-height `rail`, a front `offset` and e.g.
  `chase: { speed: t => Math.min(6, 4.5 + t * 0.06) }`. After `graceSec` (3 s), focus advances
  at this speed in m/s or faster to keep the leader within `maxLead` (9 m). The catch line
  trails by `catchDistance` (8 m). From `start()` or `update()`, use
  `ctx.chase!.railPoint(ctx.chase!.catchLine, wall.position)` to place a visible hazard.
  Distance is clamped when sampling the rail. The clock continues past the end.
  Set checkpoints every 8–12 m. A fall costs the round if the checkpoint is less than 2 m
  ahead of the line. Core eliminates caught runners and never moves them to the pack.
- **rail**: give `rail`, ordered points along the course centre. The camera follows the pack
  along the rail, favours the leaders, and zooms in and out so everyone fits. Players who stay
  more than 3 m behind the camera window and off-screen for 2 s are respawned. They go to their
  checkpoint, or to the furthest visible checkpoint if theirs is off-screen. `offset` is
  relative to the rail direction (default `(0, 10, 13)`).
- **Framing for faces** (races): put the rail at **face height** over the course (about 0.9 m
  above the floor), not far below it. The focus sits on the rail, so a low rail makes zoom-to-fit
  back off and shrinks every face. Use a close, low offset such as `(0, 6.5, -11.5)` (about 30°
  pitch, 13 m away) and set `window` (metres behind the leader that must fit, 8 is good), `minZoom`
  (0.8) and `maxZoom`. Runners further back may sit off the top of the screen. They are only
  respawned beyond 15 m, and the fit widens (up to +4 m) until half the runners are in frame.
  Check with `npx tsx tools/shot.ts --round <id> --bots 12 --t 6,12,25 --metrics`: it prints the
  lead pack's height as % of the screen and the head size in px (aim for 45 px or more).
- **arena**: frames all active players around `center`, with zoom-to-fit (`offset`, `minZoom`, `maxZoom`
  work as above), so the camera comes in when the action clusters.
- **fixed**: uses `position` and `lookAt`.
- **`introFlyover`**: camera path points for the 7 s intro. The camera looks along the path,
  and the last point should be near the gameplay camera. Without it, core builds a sweep from
  the rail.

### Bots

- **Races**: set `botPath`, waypoints along the racing line through the middle of each
  platform. Bots spread up to ±0.9 m sideways from it. They jump when blocked, at ledges, and
  when the next waypoint is 0.6 m or more higher. They wait at a gap if they can't see
  anywhere to land, which handles moving platforms. They dive across gaps of 4.2 m or more.
- **Survival and team**: implement `botTarget(player)` to return where the bot should go, or
  `null` to wander. When `botTarget` returns a point, bots also grab nearby grabbables, carry
  them to the target and let go within 1.4 m of it.

### Physics helpers (`ctx.physics`)

Use primitives (`cuboid`, `ball`, `cylinder`, `capsule`) and avoid trimeshes.

```ts
const R = ctx.RAPIER;
// Static floor (TOP at y = 0).
ctx.physics.addStatic(R.ColliderDesc.cuboid(5, 0.5, 5), { position: new THREE.Vector3(0, -0.5, 0) });

// Surfaces.
ctx.physics.setSurface(col, { type: 'ice' });                       // low traction, momentum carries
ctx.physics.setSurface(col, { type: 'sticky' });                    // deep snow: ~45% speed, lower jump
ctx.physics.setSurface(col, { type: 'conveyor', velocity: v });     // added to grounded players
ctx.physics.setSurface(col, { type: 'bouncy', strength: 13 });      // from above: launch up at 13 m/s
                                                                    // (13 ≈ 3.8 m high); from the side: bumper push

// Kinematic platform or obstacle: animate the Object3D in fixedUpdate. Core moves the body,
// carries standing players (including rotating platforms) and interpolates the visuals.
const k = ctx.physics.addKinematic(mesh, [R.ColliderDesc.cuboid(2, 0.25, 2)]);

// Knock a player back: Δv in m/s and tumble time in s.
ctx.physics.onPlayerContact(k.body.collider(0), (p, normal) => ctx.physics.hit(p, dir.multiplyScalar(8).setY(5), 1));
// `normal` points from the collider toward the player. Rate-limited to once per 0.3 s per player.

// Sensor (trigger): players only.
ctx.physics.addSensor(R.ColliderDesc.cuboid(4, 2, 0.5), pos, { onEnter: (p) => ctx.finish(p) });

// Simulated object: core syncs the mesh from the body (interpolated).
const body = ctx.physics.addDynamic(mesh, [R.ColliderDesc.ball(0.8)], { mass: 200, ccd: true });

// Carryable object: hold GRAB near it. While carried, `object` is parented to the character's
// carrySocket at (0,0,0), so give it its origin at its centre. Its body is disabled until dropped.
ctx.physics.addGrabbable({ object: mesh, body, radius: 1.3, onPickup: (p) => …, onDrop: (p) => … });
```

Masses are relative to a player (60). A present of 2–5 gets pushed around, and a 200 kg
snowball plows through players. Any sideways velocity change of 10.5 m/s or more knocks a
player over. To control the reaction yourself, call `hit()` with an explicit tumble time.

### Props

`RoundDefinition.props` lists the art props `create()` loads. Core preloads them before `create()` runs.

### Results and ending

- Chase races and finals end after all runners finish or are caught, or at the time limit.
  Finish order comes first, then current distance for active runners, then last caught first.
  In a chase final the first finisher wins the crown, or the last caught if nobody finishes.
  The qualification rules below apply only to other camera modes.
- Finals (`kind: 'final'`): the HUD shows one slot (`★ Winner`). When the first finisher ends the round,
  core holds a close-up on them (celebrate emote, confetti) for the longer outro, then shows the results.
- Races and the final: call `ctx.finish(p)` at the goal. Core records the order and freezes and
  hides the finisher. The round ends when `raceQualifyCount(n)` players have finished (default:
  everyone) or at `timeLimitSec`. Unfinished players are ranked by how far along the
  rail or `botPath` they got.
- Survival: falling below `killY` eliminates by default (`onPlayerOut` can return `'respawn'`
  instead). You can also call `ctx.eliminate(p)` yourself. The round ends when
  `survivorsToWin(n)` players remain (default 1).
- Team rounds: `ctx.teams` is filled with balanced teams (snake draft on current points).
  Use `ctx.addScore(team, n)`. Teams are ranked by score, and every member gets the team's place.
- Score rounds: `ctx.addScore(player, n)` shows "+n" over the player. Scores break ties and
  rank players who didn't finish.
- `ctx.endRound()` ends the round immediately.
- `ctx.fx.announce('HALFWAY!')`, `fx.floatText(p, '+1')`, `fx.shake(0.3, 0.4)` and
  `fx.haptic(p, [60, 30, 60])` (phones only) are also available.

### Lifecycle order (each 60 Hz step)

`bots think` → `round.fixedUpdate(dt, elapsed)` → kinematic targets → players (input, movement)
→ Rapier step → sensors → players (ground, contacts, `onPlayerContact`) → chase catches → killY → end checks.
`update(dt, elapsed)` runs every render frame and is for visuals only.

## Performance budget

At most 250 draw calls with 12 players on the Iris Xe at 1080p (check with `&stats=1`). Use
`InstancedMesh` for repeated props, primitive colliders, and at most a few dynamic bodies at a
time. The sandbox runs at about 65 draw calls with the stub art.
