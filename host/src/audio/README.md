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
copied 1:1; the 8 gap sounds (`jump`, `dive`, `splash`, `whoosh`, `crack`, `pop`,
`countdown-tick`, `countdown-go`) are synthesized WAVs from `dev/synth-sfx.ts`.

## Music (`music.ts`)

Seven looping tracks, sequenced live with Web Audio (no audio files): public-domain carol melodies
in original arrangements. Lookahead bar scheduler against `AudioContext.currentTime`, 1 s
crossfade, lazy per-track instrument voices cleaned up on stop.

| Id | Title | Carol | Mood | BPM / meter / bars |
| --- | --- | --- | --- | --- |
| `lobby` | Fireside Gathering | O Tannenbaum | Cosy waltz | 100 / 3-4 / 16 |
| `race` | Jingle Dash | Jingle Bells | Upbeat | 150 / 4-4 / 16 |
| `survival` | Thin Ice | God Rest Ye Merry Gentlemen | Tense | 126 / 4-4 / 19 |
| `team` | Deck the Halls Hop | Deck the Halls | Bouncy | 132 / 4-4 / 12 |
| `final` | O Tannenbaum Grand Finale | O Tannenbaum | Epic | 116 / 3-4 / 16 |
| `results` | Deck the Halls Music Box | Deck the Halls | Light | 104 / 4-4 / 12 |
| `podium` | We Wish You a Merry Christmas Fanfare | We Wish You a Merry Christmas | Triumphant | 138 / 3-4 / 16 |

`validateTrackDefs()` checks chord counts, pattern lengths, valid characters and melody range.
Exports: `MUSIC_TRACKS`, `MUSIC_TRACK_IDS`, `MUSIC_TRACK_INFO` (`title`, `carol`, `mood`,
`description`, `bpm`, `beatsPerBar`, `bars`, `loopSeconds`).

## Announcer (`shared/content/announcer.ts`)

25 categories × 8–12 original family-friendly captions (232 lines total). Placeholders `{name}`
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
`lobby-waiting`, `player-joined`, `round-intro-{snowball-slope,workshop-rush,thin-ice,present-panic,star-on-top}`,
`countdown`, `first-finisher`, `middle-finisher`, `last-finisher`, `fell-off`, `respawn`, `tumble`,
`eliminated`, `time-running-out`, `round-over`, `standings-leader`, `standings-comeback`,
`final-round-hype`, `podium-winner`, `award-{most-tumbles,speed-demon,snow-angel,team-player}`.

## Dev soundboard + verification

- Soundboard: run `VITE_PORT=5185 PORT=3015 npm run dev` and open
  `http://localhost:5185/host/src/audio/soundboard.html` (or use Vite alone via
  `VITE_PORT=5185 npx vite`). Has a button for every SFX and music track, master volume slider,
  announcer preview, and an in-page "Verify all audio" action.
- Automated check: `npx tsx host/src/audio/dev/check-audio.ts`
  (`--no-browser` for static checks only). It starts Vite on `VITE_PORT` (default 5185) if needed,
  drives the soundboard in headless Chromium, decodes every mapped file, plays every SFX/track,
  measures master-output RMS to prove audible signal, verifies the slider + announcer preview,
  checks licenses/captions/music defs, and writes `dev/soundboard-screenshot.png`.
- Regenerate synthesized SFX: `npx tsx host/src/audio/dev/synth-sfx.ts`.
- `ffmpeg` is unavailable in this environment, so Kenney assets stay `.ogg` (already web-friendly)
  and synthesized sounds are `.wav`. Browsers decode both via Web Audio.
