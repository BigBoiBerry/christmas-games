# Christmas portraits

Run from the repo root on Node 22 after `npm ci`. Set `GEMINI_API_KEY` in the ignored
root `.env` or pass its path to `--env-file`. The generator uses only the supplied environment.
The [image editing model](https://aistudio.google.com/docs/image-generation#model-selection)
defaults to `gemini-nano-banana-3`. Override it with `GEMINI_IMAGE_MODEL`.
Each selfie makes two requests. A fast text call ([describe.ts](describe.ts),
`gemini-3.1-flash-lite`, override with `GEMINI_TEXT_MODEL`, 7 s cap) returns the head box and
concrete likeness notes (face shape, hair cut/length/colour, brows, eyes, nose, smile, glasses,
facial hair, marks, age). The photo is cropped around the head and the notes are appended to the
[likeness-first prompt](prompts.ts). If the notes call fails, the full photo and the base prompt
are used. The image edit then supplies both PNGs and the palette. The prompt still asks for a
flat green background and a visible neck. One selfie takes about 10 s end to end.

Every result folder also holds `face.json` (hair length/volume, glasses; the character uses it
for the back-of-head hair) and `cartoon.png` (the raw keyed model output, for re-cutting). [Google lists](https://aistudio.google.com/docs/pricing#gemini-nano-banana-3)
$0.0336 per 1K output plus input and thinking tokens. Retries can add cost.

## Verify

```sh
npm run typecheck
node --import tsx --test server/avatar/avatar.test.ts
AVATAR_MOCK=1 npx tsx server/avatar/smoke.ts data/photos/Mom.jpg
npx tsx --env-file=.env server/avatar/smoke.ts data/photos/Mom.jpg
```

The smoke command prints progress and elapsed time to stderr and the final AvatarRef to
stdout. It exits nonzero on fallback. For an offline lobby run, start
`AVATAR_MOCK=1 PORT=3012 VITE_PORT=5182 npm run dev`, open the TV page on port 5182,
then use its room code in
`PORT=3012 VITE_PORT=5182 npx tsx tools/fake-phones.ts --room ABCD --n 12 --photos data/photos`.

Live uploads get four concurrent slots. The 40-second model budget includes queue time
and one retry for transient errors. A refusal, unavailable quota or missed deadline
returns a circular selfie with failed status. An unreadable photo gets a snowman.
The server saves derived images in `data/avatars/<playerId>/<jobId>/`. It does not save
original uploads. Derived images, including selfie crops, are available on the LAN by URL.

## Prepare presets

```sh
npx tsx --env-file=.env server/avatar/pregen.ts data/photos --variants 3
npx tsx --env-file=.env server/avatar/pregen.ts data/photos --only Mom --variants 4
npx tsx server/avatar/pregen.ts --only Mom --select 2
npx tsx server/avatar/pregen.ts --recut          # re-cut face/portrait from cartoon.png, no API calls
```

Use a unique filename stem for each person (JPEG, PNG or WebP). Open
`data/presets/contact-sheet.html` to compare portraits and thumbnail faces.
Selection starts at 1. Each completed variant is saved immediately. Reruns generate
only missing variants up to the target count, default 3. To replace a source or switch
from mock to real output, move the old person's folder outside `data/presets` first.
Failed edits leave the existing selection intact. Restart the game server after changes
because the room loads presets at startup.

## Optional 3D heads

Set `FAL_KEY` and choose the portraits before submitting paid jobs. The
[research CLI](../../research/3d-heads/README.md) uploads the selected cartoon portrait
to fal and normalises the result. Use only photos cleared for those services.

```sh
npm ci --prefix research/3d-heads
npx tsx --env-file=.env server/avatar/pregen.ts --heads --only Mom
npx tsx --env-file=.env server/avatar/pregen.ts --heads
```

Use `--provider idol` for an alternate attempt if Tripo fails. Two workers run at most.
A successful head lives beside that variant's portrait and is skipped on later runs.
Changing the selected variant also changes which head is served. Inspect orientation,
neck crop and likeness before the party. A missing GLB leaves the 2D face usable.
