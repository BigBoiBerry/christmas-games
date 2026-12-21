# Audio workstream

Owner paths: `host/src/audio/`, `assets/audio/`, `shared/content/` (plus `assets/LICENSES.md`).

## Usage (core)

```ts
import { createAudioKit } from './audio';
import { pickLine } from '../../shared/content/announcer';

const audio = createAudioKit(); // optional: { masterVolume, musicVolume, sfxVolume, crossfadeSeconds }
// Call once per user gesture until it resolves; safe to call repeatedly.
button.addEventListener('click', () => void audio.unlock(), { once: true });

audio.play('jump', { volume: 1, rate: 1 }); // volume multiplier + base playback rate (random jitter added)
audio.music('lobby'); // 'lobby' | 'race' | 'survival' | 'team' | 'final' | 'results' | 'podium' | null
audio.setMasterVolume(0.8);
```

- `play()` / `music()` before `unlock()` never throw. `music(track)` is remembered and starts on unlock.
  `play()` before unlock is dropped (loads buffers in the background once unlocked).
- Missing or undecodable files log one `[audio] Could not load ...` warning and stay silent.
- Extra dev handle available from `createAudioKit()`: `kit.debug` (`contextState`, `activeTrack`,
  `desiredTrack`, `loadedSfxFiles`, `totalSfxFiles`, `sfxLoadSettled`, `rmsLevel`, `preloadAll()`).
  The `AudioKit` contract itself is unchanged.

### Suggested phase → music mapping

| Phase / round | Track |
| --- | --- |
| Lobby / waiting | `lobby` |
| `snowball-slope` (race) | `race` |
| `thin-ice` (survival) | `survival` |
| `present-panic` (team) | `team` |
| `workshop-rush` | `race` or `team` (not in `MusicTrack`) |
| `star-on-top` (final round) | `final` |
| Results / awards | `results` |
| Podium / winner | `podium` |

## Sound effects (`sfx-map.ts`)

One entry per `SfxName` with 1–3 variants chosen at random, base volume, random playback-rate
jitter (`rateJitter`), and `maxVoices`. Files live in `assets/audio/sfx/`.
Kenney CC0 `.ogg` files (Interface Sounds, Impact Sounds, Digital Audio, Music Jingles) are
copied 1:1; the 17 synthesized WAVs (jump, dive, splash, whoosh, crack, pop, countdown-tick,
countdown-go + the 9 Norwegian-round sounds troll-grunt, troll-throw, rolling-heavy,
goat-bleat, goat-bells, stampede, avalanche, ice-creak, splash-big) come from
`dev/synth-sfx.ts`.

Suggested round usage for the new sounds (round workstreams own the actual triggers):
`snowball-slope` → `avalanche`; `troll-bowling` → `troll-grunt` (windup), `troll-throw`,
`rolling-heavy` (approaching wheel), `splash-big` (knocked into the fjord);
`thin-ice` → `ice-creak` (floe about to drop); `goat-stampede` → `goat-bells` (telegraph),
`goat-bleat`, `stampede` (wave charge).

## Music (`music.ts`)

Seven looping tracks, sequenced live with Web Audio (no audio files): **all melodies are
ORIGINAL compositions** written for this project in a Norwegian folk Christmas style —
Hardanger-fiddle-flavoured lead voices, low drone strings, sleigh bells, waltz and 6/8
folk-dance meters, and warm accordion pads. Lookahead bar scheduler against
`AudioContext.currentTime`, 1 s crossfade, lazy per-track instrument voices cleaned up on stop.

| Id | Title | Style | Mood | BPM / meter / bars |
| --- | --- | --- | --- | --- |
| `lobby` | Fireside Fjord Waltz | Original cosy folk waltz | Cosy | 92 / 3-4 / 16 |
| `race` | Sledding Springar | Original fast 6/8 folk dance | Upbeat | 192 (eighth) / 6-8 / 12 |
| `survival` | Under the Ice | Original tense staccato theme | Tense | 124 / 4-4 / 16 |
| `team` | Package Polka | Original bouncy polka | Bouncy | 136 / 4-4 / 12 |
| `final` | The Star Chase | Original epic 6/8 hunt theme | Epic | 170 (eighth) / 6-8 / 12 |
| `results` | Winter Night Waltz | Original gentle music-box waltz | Light | 104 / 3-4 / 12 |
| `podium` | Fjord Fanfare | Original triumphant folk fanfare | Triumphant | 144 / 3-4 / 16 |

For 6/8 tracks the beat grid is the eighth note (`beatsPerBar: 6`).

`validateTrackDefs()` checks chord counts, pattern lengths, valid characters and melody range.
Exports: `MUSIC_TRACKS`, `MUSIC_TRACK_IDS`, `MUSIC_TRACK_INFO` (`title`, `melody`, `mood`,
`description`, `bpm`, `beatsPerBar`, `meter`, `bars`, `loopSeconds`), `renderTrackPreview`
(offline OfflineAudioContext render used by the dev preview tool).

## Announcer (`shared/content/announcer.ts`)

27 categories × 8–12 original family-friendly captions (250 lines total). Placeholders `{name}`
and `{place}`; missing vars fall back to `Friend` / `the podium`.

```ts
import { pickLine, pickRoundIntro, pickAward, ANNOUNCER_CATEGORIES } from '../../shared/content/announcer';

pickLine('player-joined', { name: 'Ada' });
pickRoundIntro('thin-ice');          // -> category 'round-intro-thin-ice'
pickAward('speed-demon', { name: 'Ada' }); // -> category 'award-speed-demon'
pickLine('first-finisher', { name: 'Ada', place: '1st place' });
```

`pickLine(category, vars?, rng?)` never repeats the previous line for the same category
(module-level history; `resetAnnouncerHistory()` for tests). Categories:
`lobby-waiting`, `player-joined`, `round-intro-{snowball-slope,workshop-rush,thin-ice,present-panic,troll-bowling,goat-stampede,star-on-top}`,
`countdown`, `first-finisher`, `middle-finisher`, `last-finisher`, `fell-off`, `respawn`, `tumble`,
`eliminated`, `time-running-out`, `round-over`, `standings-leader`, `standings-comeback`,
`final-round-hype`, `podium-winner`, `award-{most-tumbles,speed-demon,snow-angel,team-player}`.

## Dev soundboard + verification

- Soundboard: run `VITE_PORT=5257 PORT=3057 npm run dev` and open
  `http://localhost:5257/host/src/audio/soundboard.html` (or use Vite alone via
  `VITE_PORT=5257 npx vite`). Has a button for every SFX and music track, master volume slider,
  announcer preview, and an in-page "Verify all audio" action.
- Automated check: `npx tsx host/src/audio/dev/check-audio.ts`
  (`--no-browser` for static checks only). It starts Vite on `VITE_PORT` (default 5257) if needed,
  drives the soundboard in headless Chromium, decodes every mapped file, plays every SFX/track,
  measures master-output RMS to prove audible signal, verifies the slider + announcer preview,
  checks licenses/captions/music defs, and writes `dev/soundboard-screenshot.png`.
- Regenerate synthesized SFX: `npx tsx host/src/audio/dev/synth-sfx.ts`.
- Offline WAV previews of every track (headless Chromium + OfflineAudioContext; checks
  silence/clipping): `npx tsx host/src/audio/dev/render-previews.ts` — output in `tools/out/audio-previews/`.
- `ffmpeg` is unavailable in this environment, so Kenney assets stay `.ogg` (already web-friendly)
  and synthesized sounds are `.wav`. Browsers decode both via Web Audio.
