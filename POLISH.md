# Polish backlog (architect-maintained)

Items found while reviewing merged work. The polish wave (after art + integration land) picks these up.

- [x] ALL races (snowball-slope, workshop-rush): camera sits far ahead of the pack — faces are small. Tighten rail lead/zoom so
      the pack fills ~40% of screen height while upcoming obstacles stay visible.
- [x] All rounds: rerun screenshots + `--bench --gpu` after the real art kit is merged.
- [x] star-on-top: final extended to ~60 s first finish (17 tiers).
- [x] star-on-top (and core floatText): stacked "Checkpoint!" labels when several players cross at once — dedupe/stagger floatText or show one caption per checkpoint.
- [x] core: hold the camera on the final's winner during the outro; one finish slot in the HUD for finals.
- [x] tools/e2e.ts: `assert(sounds.includes('land'))` fails now that real rounds are in the show order
      (test was written against the sandbox stand-in). Make the sound check robust; rest of e2e passes.
- [x] present-panic: camera is high/far — characters small; frame tighter so faces read.
- [x] Art requests to core: call `env.setShadowFocus?.(focus, radius)` every frame from the camera focus;
      `art.preload(roundProps)` before the intro (avoid ~120 ms compile hitch); pre-warm character
      shaders (knit bump / crown / decorations compile mid-play at ~t=18 s).
- [x] workshop-rush: conveyor belts render near-black with the real art kit — lift belt material.
- [x] thin-ice: replace the regular hex grid with irregular, natural ice floes (Voronoi-style cells, varied
      sizes) so the round is clearly our own design; tighten/lower the arena camera so faces read;
      early-survival balance (some bots die before the 30 s melt phase). 
- [x] thin-ice: face-height framing — camera window ~8, set `props` on the round definition (polish agent request).
- [ ] present-panic: sacks get cropped when action clusters mid-arena — keep goal sacks in frame.
- [x] Respawn pressure: tighter camera window respawns slow humans earlier — retune rubber-band thresholds.
- [ ] character: expose `visual.warm()` so core can pre-compile character shaders before the intro.
- [x] Re-bench all rounds `--bench --gpu` on a quiet machine before freeze (40–70 ms spikes remain in a few rounds).
- [x] core camera: arena zoom-to-fit zooms out hard when the pack spreads — add an arena fit margin / zoom-out cap;
      document in CameraSetup that `window` is rail-only.
- [ ] core bots: reachability-aware jumps so bots stop dying on narrow leads (thin-ice) and gaps.
- [x] thin-ice: campfire island is a permanent safe spot — consider pressure (e.g. fire flares / island ice) before 60 s.
- [x] server/host: a NEW TV tab gets "Room code required" (shows offline) when the server still holds an old room
      whose host is gone. If the room's host is offline, let a fresh host-hello take over (keep players/scores).
- [x] PERF pass (after art merge): goat-stampede 48 fps / 170 draw calls at 12 bots (target ≥55 fps, ≤150) — instance cliff
      segments/goats/dust; re-bench every round on a quiet machine.
- [x] goat-stampede: cliff looks segmented; heads ~40 px — tighten arena camera.
- [x] goat-stampede: heads ~40 px — tighten arena camera.
- [ ] goat-stampede: cliff looks segmented.
- [x] present-panic: add Norwegian props (red-cabin, lantern, julenek, nisse) — gingerbread buildings fill the frame.
- [x] core lobby: julenek, flag-garland, paper-star, kicksled in the village square.
- [x] goat-stampede: swap any leftover placeholder use; verify mountain-farm look after art merge.
- [x] art: stave-church dragon heads read as horns from afar; church can sit close in small arenas.
- [x] goat-stampede: use new sfx 'goat-bells' (telegraph), 'goat-bleat', 'stampede' (charge).
- [x] troll-bowling: wide cheese wheel covers players while passing — fade/transparent when overlapping players; bot sims + bench not reported (agent hit limit).
- [x] core: ?bots=N bots in online mode are created before presets arrive — re-apply presets to bots on 'presets'/'room' message.
- [ ] character: head is egg-shaped from the side; long hair cut at chin; hats cover hair.
- [x] core bot.ts: random jump overshoots small floes — skip when botTarget is within ~2 m.
- [x] PERF: thin-ice bench read 30 fps under heavy machine load (old code same) — re-bench on a quiet machine.

Bench 2026-12-21 17:35 (quiet machine, Iris Xe, 12 bots, --gpu): p95 frame / worst frame / draw calls —
snowball-slope 18.6/24.2 ms/136 · troll-bowling 23.6/23.9/123 · thin-ice 20.1/27.2/128 ·
present-panic 23.0/26.2/189 · goat-stampede 23.2/26.9/104 · star-on-top 19.9/20.1/196. No spikes >28 ms.
