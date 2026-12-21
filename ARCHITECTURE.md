# Christmas Games — Architecture

A 3D Christmas obstacle-course party game for 5–12 family members (teens/adults), played on
**Dec 24, 2026**. Feature freeze **Dec 23 12:00**, family test run Dec 23 evening. English UI.
**Theme: Norwegian Christmas** (red wooden houses, storehouses on stilts, fjords, northern lights,
nisse in grey wool + red caps, straw goats, oat sheaves for birds, gingerbread, Norwegian-flag
garlands, folk-art flower patterns) — all original art.

Party-game *genre* (wobbly characters, chaotic obstacle races, survival and team rounds), but
**100% original**: our own levels, characters, names, art and look. Do not copy any existing
game's levels, characters, art, sounds or UI. Characters are chibi 3D versions of the players.

## Local theme (user decision 2026-12-21)

Push the Norwegian theme towards the user's home coast: **Homborsund / Grimstad / Lillesand** (Sørlandet).
Landmarks to use: Homborsund fyr (square concrete lighthouse tower against a white keeper's house on the
skerry Store Grønningen, lit 1879), smooth granite skerries and the Blindleia skerry channel, Sørlandet
white wooden houses (Grimstad/Lillesand centres), red sjøbuer (sea sheds), Fjære church (medieval stone
church), Ibsenhuset (old pharmacy in Grimstad), Terje Vigen (Ibsen's rower, statue/brygge in Grimstad),
Lillesand harbour, Saltholmen lighthouse. Winter + Christmas, English text.

## How it runs

```
 ┌───────────── laptop (Linux, Intel Iris Xe iGPU) ─────────────┐
 │  Chrome fullscreen → tv.html  (Three.js + Rapier, authoritative sim) ──HDMI──▶ TV
 │        ▲  ws /ws (role=host)                                  │
 │  Node server :3000  — rooms, WS relay, selfie upload, avatar gen (Gemini), static files
 │        ▲  ws /ws (role=player) + POST /api/avatar             │
 └────────┼──────────────────────────────────────────────────────┘
          │ home Wi-Fi (LAN, plain http)
   phones: http://<laptop-ip>:<port>/?room=ABCD  (index.html — 2D gamepad, no 3D)
```

* **TV host is authoritative.** Physics + game logic run only in the TV browser. Phones are
  dumb gamepads sending `InputState` at ≤30 Hz; the server relays (no simulation on server).
* **One shared screen — nobody plays off-screen.** No teleport-to-the-pack catch-up. Running
  rounds are CHASES (`camera.mode = 'chase'`): the camera scrolls on its own and whoever is
  caught behind the catch line is OUT. Everything else is an arena where the whole field fits
  on screen (dodge / survival / team).
* **Run into the screen (user decision 2026-12-21).** Running/chase rounds use a camera BEHIND
  the pack: players run AWAY from the camera; the chase catch line is the bottom of the screen.
  Faces show in arenas, intros, results and the podium. Controls are camera/screen-relative.
* Phones join by scanning the QR code on the TV. No app install. Plain http on LAN, so the
  selfie uses `<input type="file" accept="image/*" capture="user">` (works without https).
* Dev: `npm run dev` (Vite :5173 + server :3000 — override with `PORT=… VITE_PORT=…`; Vite proxies `/ws`, `/api`, `/avatars`,
  `/presets`). Prod: `npm run build && npm start` (server serves `dist/` on :3000).

## Tech

TypeScript everywhere · Three.js r187 · Rapier (`@dimforge/rapier3d-compat`) · `postprocessing`
(pmndrs) · Vite 8 · Node 22 + `ws` · `@google/genai` (avatar generation) · Playwright (headless
screenshots/tests). Single `package.json` at the root — **ask before adding big deps**; small
ones are fine, mention them in your commit message.

## Contracts (read these first)

| File | What |
|------|------|
| `shared/protocol.ts` | Phone ⇄ server ⇄ TV messages, `PlayerProfile`, `AvatarRef`, `InputState` |
| `host/src/rounds/types.ts` | Round plugin API (`RoundDefinition`, `RoundContext`, `PlayerHandle`, physics helpers) |
| `host/src/character/types.ts` | Character visual contract (`CharacterVisual`, `MotorState`) |
| `host/src/art/types.ts` | Art kit (materials, props, environments, effects, post-FX) |
| `host/src/audio/types.ts` | Sound effects + music |
| `server/avatar/types.ts` | Avatar generator contract + HTTP upload flow |

Contracts are owned by the architect. **Add-only** changes are OK when you need them (new
optional field, new union member) — say so in the commit message. Never rename/remove.
Every contract has a working stub implementation so all workstreams can run independently.

## Ownership (one owner per path — stay inside yours)

| Path | Owner workstream |
|------|------------------|
| `shared/`, `*/types.ts` contracts, `ARCHITECTURE.md` | architect |
| `tv.html`, `host/src/main.ts`, `host/src/engine/`, `host/src/player/`, `host/src/show/`, `host/src/ui/`, `tools/` | **core** |
| `server/` (except `server/avatar/`), `index.html`, `phone/`, `tools/fake-phones.ts` | **net** |
| `server/avatar/`, `data/presets/` tooling | **avatar-gen** |
| `host/src/character/`, `assets/characters/` | **character** |
| `host/src/art/`, `assets/art/` | **art** |
| `host/src/audio/`, `assets/audio/`, `shared/content/` | **audio** |
| `host/src/rounds/<round-id>/`, `assets/rounds/<round-id>/` | one **round** agent each |
| `research/` | research spikes |

If you need a change outside your path, don't make it — write it under
"Requests for other workstreams" in your final report.

## Show flow (core)

`lobby` (QR + join URL, characters idle in a cosy village square, VIP phone or TV key starts)
→ for each round: `round-intro` (title, tagline, howTo, camera flyover) → `countdown` 3-2-1
→ `playing` → `round-results` (placings + points) → `standings` → … → final round
→ `final-podium` (top 3 on podium, crown, confetti).

Round order: `snowball-slope`, `troll-bowling`, `thin-ice`, `present-panic`, `goat-stampede`,
`star-on-top` (`host/src/show/rounds.ts`; `workshop-rush` retired but still loadable via ?round=)
(skips missing rounds). Rounds are auto-discovered via `import.meta.glob('./*/index.ts')`.

**Show format is pluggable** (`host/src/show/format.ts`): `points` now (everyone plays every
round, points by placement, most points wins; final round gives bonus points + crown);
`elimination` later (format decides participants per round; eliminated players become
spectators — maybe saboteurs). Keep scoring/participation logic behind that interface.

## Rounds (phase 2)

| id | kind | env preset | idea |
|----|------|-----------|------|
| `snowball-slope` | race (chase) | `snowy-day` | Avalanche chase down a mountain: camera scrolls, snow wall swallows stragglers |
| `troll-bowling` | survival | `fjord-dock` | A troll rolls giant snowballs / cheese wheels down a dock at you; get knocked into the fjord and you're out |
| `thin-ice` | survival | `frozen-lake-dusk` | Big frozen lake, no island; any floe you touch falls ~1 s later; field shrinks |
| `present-panic` | team | `village-night` | Presents fall from a sleigh; carry them to your team's sack; tackle to steal |
| `goat-stampede` | survival | `mountain-farm` | Straw-goat herds charge across a hilltop farm in telegraphed waves; dodge or get knocked off |
| `lighthouse-skerries` | survival | `skerry-coast` | Homborsund fyr: the keeper's beam/flag picks ONE safe skerry by colour; all others sink into the sea; repeat, faster, fewer skerries |
| `blindleia` | final | `skerry-coast` | Hidden-path crossing of the foggy Blindleia channel: real stones reveal and stay lit, fake ones sink you (respawn at start); first across wins the crown |
| ~~`star-on-top`~~ | removed 2026-12-21 | | still loadable via ?round= |
| ~~`workshop-rush`~~ | race | `workshop` | Retired from the show (left-behind problem) |

## Gameplay feel (core, character)

Physics-driven characters (Rapier dynamic capsule, rotation locked except when tumbling):
snappy acceleration, slightly floaty jump, **dive** (forward belly-flop lunge, short recovery),
**grab** (hold players/objects), **tumble** when hit hard (spin, no control ~1 s, get-up).
Wobbly, squashy, funny — exaggerated reactions, big readable silhouettes, name tags in player
colour, face always visible to the camera when possible.

## Visual target

Soft 3D cartoon: rounded shapes, saturated festive palette, soft shadows, warm rim/fill
lighting, gentle bloom on lights, ambient snowfall, sparkly ice. Cosy, cinematic, readable.

## Performance budget (hard requirement)

Target device: this laptop's **Intel Iris Xe** iGPU at **1920×1080, 60 fps** with 12 players.
* ≤ 250 draw calls per frame (use InstancedMesh / merged geometry for repeated props).
* One shadow-casting directional light, shadow map ≤ 2048², tight shadow camera.
* Post-FX: bloom + tone mapping + FXAA/SMAA only. No SSAO/SSR on `medium` (default).
* Textures ≤ 1024² (faces 512²), compress where possible. Total assets < 60 MB.
* Physics: fixed 60 Hz step, primitives over trimeshes.
* `?quality=low|medium|high` URL param switches presets; `?stats=1` shows FPS/draw calls.

## Testing & verification

* `npm run typecheck` must pass before every commit.
* Headless screenshots: `tools/shot.ts` (core builds it) — launches Vite + Playwright Chromium,
  opens `tv.html?round=<id>&bots=8&seed=1&t=<sec>` and saves PNGs to `tools/out/`. Look at your
  screenshots — visual quality is the product.
* `tv.html` debug params (core): `?round=<id>` jump straight into a round, `?bots=N` add AI
  bots that follow `botPath`/`botTarget`, `?seed=N`, keyboard players (WASD+Space/Shift/E and
  arrows+Enter/RShift/Ctrl) for local testing without phones.
* Fake phones: `tools/fake-phones.ts` (net builds it) — N WebSocket players sending scripted input.

## Agent working rules

* Work only in your owned paths. Commit early and often on your branch with clear messages.
* Run `npm run typecheck` (and your own smoke test) before committing.
* No secrets in code or git. API keys only via `.env` (gitignored), read from `process.env`.
* CC0/public-domain assets only (Kenney, Quaternius, Poly Pizza CC0, etc.). Record source + license
  for every asset in `assets/LICENSES.md` (append-only, one line per asset pack).
* Final report: what you built, how to run/verify it, screenshots paths, known gaps, and
  "Requests for other workstreams".
