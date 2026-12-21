// Run with node --import tsx --test server/avatar/avatar.test.ts. No keys or network required.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import sharp from 'sharp';
import { cropToHead, notesPrompt, parseNotes } from './describe';
import { mockCartoonize, normalisePhoto } from './image';
import { createAvatarGenerator } from './index';
import { contactSheet, writeManifest } from './presets';
import { AsyncQueue } from './queue';

const NOTES = {
  headBox: [100, 250, 500, 750], age: 34, presentation: 'woman', face: 'long narrow face, pointed chin',
  skin: 'fair', hairLength: 'long', hairVolume: 'big', hairStyle: 'wavy, centre parting', hairColour: 'copper',
  hairCovered: false, brows: 'thick straight', eyes: 'hooded green', nose: 'long straight', mouth: 'wide smile',
  facialHair: 'none', glasses: 'thin gold round frames', marks: 'none', distinctive: 'copper waves, gold glasses',
};
// The likeness notes call (text model) answers with JSON; image calls go to the image model.
const notesResponse = () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(NOTES) }] } }] });
const isNotes = (input: string | URL | Request) => /example-text:generateContent/.test(input instanceof Request ? input.url : String(input));

async function setup(t: TestContext) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'avatar-test-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const image = await sharp({ create: { width: 1200, height: 600, channels: 3, background: '#ad6442' } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const job = { name: 'Test', playerId: 'test', mimeType: 'image/jpeg', image };
  const generator = (env: NodeJS.ProcessEnv = {}) => createAvatarGenerator({ dataDir, env });
  return { dataDir, generator, job };
}

test('normalises orientation, limits size and strips EXIF', async t => {
  const { job } = await setup(t);
  const meta = await sharp(await normalisePhoto(job.image)).metadata();
  assert.deepEqual([meta.width, meta.height, meta.exif], [512, 1024, undefined]);
});

test('queues twelve in order and releases a slot on failure', async () => {
  const queue = new AsyncQueue();
  let active = 0, peak = 0;
  const starts: number[] = [];
  const results = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => queue.run(async () => {
    starts.push(i);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    if (i === 1) throw new Error('failed');
  })));
  assert.equal(peak, 4);
  assert.deepEqual(starts, Array.from({ length: 12 }, (_, i) => i));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 11);
});

test('SDK retries once on 503, honours model override, and returns a keyed face', async t => {
  const { job, generator, dataDir } = await setup(t);
  const data = (await mockCartoonize(await normalisePhoto(job.image))).toString('base64');
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | Request) => {
    if (isNotes(input)) return notesResponse();
    requests.push(input instanceof Request ? input.url : String(input));
    if (requests.length === 1) return Response.json({ error: { code: 503 } }, { status: 503 });
    return Response.json({ candidates: [{ content: { parts: [
      { thought: true, inlineData: { mimeType: 'image/png', data: 'skip' } },
      { inlineData: { mimeType: 'image/png', data } },
    ] } }] });
  });
  const progress: string[] = [];
  const avatar = await generator({ GEMINI_API_KEY: 'fixture', GEMINI_IMAGE_MODEL: 'example-image', GEMINI_TEXT_MODEL: 'example-text' })
    .generate(job, ref => progress.push(ref.message!));
  assert.equal(requests.length, 2);
  assert.match(requests[0], /example-image:generateContent/);
  assert.ok(progress.some(p => p.includes('another push')));
  assert.equal(avatar.status, 'ready');
  assert.match(avatar.palette!.skin!, /^#[\da-f]{6}$/);
  assert.match(avatar.palette!.hair!, /^#[\da-f]{6}$/);
  const face = sharp(path.join(dataDir, avatar.faceUrl!));
  const meta = await face.metadata();
  assert.deepEqual([meta.format, meta.width, meta.height, meta.hasAlpha], ['png', 512, 512, true]);
  const alpha = await face.extractChannel('alpha').raw().toBuffer();
  const first = Math.floor(alpha.findIndex(a => a > 100) / 512);
  const last = Math.floor(alpha.findLastIndex(a => a > 100) / 512);
  assert.ok(first >= 50 && first < 55 && last > 455 && last <= 461);
  const portrait = await sharp(path.join(dataDir, avatar.portraitUrl!)).metadata();
  assert.deepEqual([portrait.format, portrait.width, portrait.height], ['png', 512, 512]);
  const meta2 = JSON.parse(await readFile(path.join(dataDir, avatar.faceUrl!.replace('face.png', 'face.json')), 'utf8'));
  assert.deepEqual(meta2, { hair: { length: 'long', volume: 'big' }, glasses: true });
});

test('likeness notes: parse, crop around the head, prompt text', async () => {
  const notes = parseNotes(JSON.stringify({ ...NOTES, hairLength: 'mullet', age: 'x' }), 1000, 800);
  assert.deepEqual(notes.box, { left: 250, top: 80, width: 500, height: 320 });
  assert.equal(notes.hair.length, 'short');
  assert.equal(notes.age, 30);
  const text = notesPrompt(notes);
  assert.match(text, /30-year-old woman/);
  assert.match(text, /Glasses, clearly visible: thin gold round frames/);
  assert.match(text, /Clean-shaven/);
  const photo = await sharp({ create: { width: 1000, height: 800, channels: 3, background: '#808080' } }).jpeg().toBuffer();
  const crop = await sharp(await cropToHead(photo, { left: 450, top: 100, width: 100, height: 140 })).metadata();
  assert.deepEqual([crop.width, crop.height], [1024, 1024]);
  assert.equal(await cropToHead(photo, undefined), photo);
});

test('refusal, no key, invalid input and broken callbacks never reject the job', async t => {
  const { generator, dataDir, job } = await setup(t);
  const fetch = t.mock.method(globalThis, 'fetch', async (input: string | Request) => isNotes(input) ? notesResponse() : Response.json({
    promptFeedback: { blockReason: 'SAFETY' },
  }));
  const refused = await generator({ GEMINI_API_KEY: 'fixture', GEMINI_TEXT_MODEL: 'example-text' }).generate(job);
  const offline = await generator().generate(job, () => { throw new Error('disconnected'); });
  assert.equal(fetch.mock.calls.filter(c => !isNotes(c.arguments[0])).length, 1);
  assert.notEqual(refused.faceUrl, offline.faceUrl);
  for (const ref of [refused, offline]) {
    assert.equal(ref.status, 'failed');
    const mask = await sharp(path.join(dataDir, ref.faceUrl!)).extractChannel('alpha').raw().toBuffer();
    assert.equal(mask[0], 0);
    assert.equal(mask[256 * 512 + 256], 255);
  }
  const damaged = await generator().generate({ ...job, image: Buffer.from('bad') });
  assert.equal(damaged.status, 'failed');
  assert.ok(damaged.faceUrl);
  assert.equal((await generator().generate({ ...job, playerId: '..' })).status, 'failed');
});

test('selected variant owns its GLB and contact sheet escapes photo names', async t => {
  const { generator, dataDir } = await setup(t);
  const root = path.join(dataDir, 'presets');
  const dir = path.join(root, 'mom');
  const palette = { skin: '#ab8756', hair: '#123412' };
  const m = { name: '<Mom>', selected: 2, variants: [{ palette }, { palette, head: true }] };
  assert.deepEqual(await generator().listPresets(), []);
  for (const n of ['1', '2']) {
    await mkdir(path.join(dir, n), { recursive: true });
    for (const file of ['face.png', 'portrait.png']) await writeFile(path.join(dir, n, file), 'fixture');
  }
  await writeFile(path.join(dir, '2', 'head.glb'), 'fixture');
  await writeManifest(dir, m);
  const [p] = await generator().listPresets();
  assert.equal(p.avatar.headModelUrl, '/presets/mom/2/head.glb');
  await writeManifest(dir, { ...m, selected: 1 });
  const [other] = await generator().listPresets();
  assert.equal(other.avatar.faceUrl, '/presets/mom/1/face.png');
  assert.equal(other.avatar.headModelUrl, undefined);
  await contactSheet(root);
  assert.match(await readFile(path.join(root, 'contact-sheet.html'), 'utf8'), /&lt;Mom&gt;/);
});
