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
| `thin-ice`, `troll-bowling`, `goat-stampede`, `lighthouse-skerries` (survival) | `survival` |
| `present-panic` (team) | `team` |
| `workshop-rush` | `race` or `team` (not in `MusicTrack`) |
| `blindleia` (final round) | `final` |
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

The seven stereo Vorbis loops in `public/audio/` total 12.21 MB. Vite serves them at
`/audio/<id>.ogg` and copies them into the production build. Game night needs only the
local server. No CDN, sample downloads, Python or live synthesis are involved in playback.

| Phase | Public-domain melody | Arrangement | Loop |
| --- | --- | --- | ---: |
| Lobby | [Glade jul](https://hymnary.org/tune/stille_nacht_gruber) / [Deilig er jorden](https://snl.no/Deilig_er_jorden) | Soft upright, harp, clarinet, flute and bowed strings, two verses each in changing keys | 3:20 |
| Race | [Jingle Bells](https://www.loc.gov/item/2023812429/) | Brisk clarinet and piano, cello pizzicato and real sleigh bells | 1:38 |
| Survival | [God Rest Ye Merry, Gentlemen](https://hymnary.org/tune/god_rest_you_merry_11554) | Minor-key bassoon, plucked strings and woodwinds over a quiet drum | 1:43 |
| Team | [Deck the Halls](https://hymnary.org/tune/nos_galan_welsh) | Piano and winds trade phrases over pizzicato and tambourine | 1:52 |
| Final | [In the Hall of the Mountain King](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1888) | Bassoon to full ensemble, 90 to 168 bpm across the crossing | 2:03 |
| Results | [The First Noel](https://hymnary.org/tune/the_first_nowell) | Gentle harp and piano with glockenspiel | 0:30 |
| Podium | [Joy to the World](https://www.hymnary.org/hymn/AV1849/94a) | Horn, piano, winds and strings with a broad final chord and harp flourish | 1:21 |

### Sources and rights

These are new instrumental arrangements and renders for the game. Only the underlying
melodies were used, with no lyrics, third-party performances, MIDI files or modern arrangements.
Franz Xaver Gruber (1818 tune, died 1863), James Lord Pierpont (1857 publication, died 1893),
Edvard Grieg (Op. 46, died 1907) and Lowell Mason (ANTIOCH, died 1872) are beyond
[Norway’s life plus 70 years term](https://www.regjeringen.no/no/tema/kultur-idrett-og-frivillighet/opphavsrett/innsiktsartikler/Opphavsrett1/id2000944/).
The [Silesian hymn](https://hymnary.org/tune/crusaders_hymn_111271) and the Welsh and
English traditional tunes are catalogued as public domain.

All individual instrument recordings are from Versilian Studios' [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e)
under [CC0 1.0](https://github.com/sgossner/VSCO-2-CE/blob/440300901dfe9275fd84e0b7763af1f8443ae62e/LICENSE).
The exact source paths, pitch conventions and articulations are in `dev/orchestra.py`.
Only the mixed tracks ship. The source library stays outside the repository.

### Playback and levels

`MusicEngine` decodes the requested recording on demand, keeps the previous one playing
until the next is ready, then crossfades over one second by default. Repeating the same
selection continues playback. Stop and rapid switches invalidate stale loads. Web Audio
loops the decoded buffer without a JavaScript timer. The renderer wraps note tails and
room reflections across the cut. The mixes measure −21.6 to −19.6 LUFS before the existing
0.65 music bus and 0.8 master. The highest absolute sample across all encoded tracks is below 0.524.
The final accelerates on its own timeline, independent of player progress.

### Re-rendering the score (optional, developer only)

Use Python 3 with NumPy, SciPy, SoundFile and pyloudnorm. From the repository root,
run `python3 -B host/src/audio/dev/score.py` for all tracks or append IDs, for example
`python3 -B host/src/audio/dev/score.py lobby final`. The first render downloads the selected
WAV samples from the pinned upstream revision into `~/.cache/christmas-vsco` (override with
`VSCO_CACHE`). Subsequent renders can reuse that cache. If editing lengths or tempi,
update the corresponding `MUSIC_TRACKS` metadata, then run the checks below.

## Announcer (`shared/content/announcer.ts`)

29 categories of original family-friendly captions (259 lines total). Placeholders `{name}`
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
`lobby-waiting`, `player-joined`, `round-intro-{snowball-slope,workshop-rush,thin-ice,present-panic,troll-bowling,goat-stampede,star-on-top,lighthouse-skerries,blindleia}`,
`countdown`, `first-finisher`, `middle-finisher`, `last-finisher`, `fell-off`, `respawn`, `tumble`,
`eliminated`, `time-running-out`, `round-over`, `standings-leader`, `standings-comeback`,
`final-round-hype`, `podium-winner`, `award-{most-tumbles,speed-demon,snow-angel,team-player}`.

## Dev soundboard + verification

- Soundboard: run `VITE_PORT=5257 PORT=3057 npm run dev` and open
  `http://localhost:5257/host/src/audio/soundboard.html` (or use Vite alone via
  `VITE_PORT=5257 npx vite`). Has a button for every SFX and music track, master volume slider,
  announcer preview, and an in-page "Verify all audio" action.
- Automated check: `npx tsx host/src/audio/dev/check-audio.ts`
  (`--no-browser` for static checks only). It starts Vite on `VITE_PORT` (default 5185) if needed,
  drives the soundboard in headless Chromium, decodes every mapped file, plays every SFX/track,
  measures master-output RMS to prove audible signal, verifies the slider + announcer preview,
  checks licenses/captions/music files and loop boundaries, and writes `dev/soundboard-screenshot.png`.
- Regenerate synthesized SFX: `npx tsx host/src/audio/dev/synth-sfx.ts`.
- Offline WAV previews of every track (headless Chromium + OfflineAudioContext; checks
  silence/clipping): `npx tsx host/src/audio/dev/render-previews.ts` — output in `tools/out/audio-previews/`.
