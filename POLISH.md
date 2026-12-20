# Polish backlog (architect-maintained)

Items found while reviewing merged work. The polish wave (after art + integration land) picks these up.

- [ ] ALL races (snowball-slope, workshop-rush): camera sits far ahead of the pack — faces are small. Tighten rail lead/zoom so
      the pack fills ~40% of screen height while upcoming obstacles stay visible.
- [ ] All rounds: rerun screenshots + `--bench --gpu` after the real art kit is merged.
- [ ] star-on-top: final must last longer (bots win at ~23 s) — being extended (follow-up agent).
- [ ] core: hold the camera on the final's winner during the outro; one finish slot in the HUD for finals.
- [ ] tools/e2e.ts: `assert(sounds.includes('land'))` fails now that real rounds are in the show order
      (test was written against the sandbox stand-in). Make the sound check robust; rest of e2e passes.
- [ ] present-panic: camera is high/far — characters small; frame tighter so faces read.
