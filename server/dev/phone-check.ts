// Run after npm run build. Uses the production file server and real sockets.
// Avatar jobs are controlled here so every state can be captured without an API key.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium, devices, type Page } from 'playwright';
import { WebSocket } from 'ws';
import type { AvatarPreset, AvatarRef, HostToServer, RoundInfo, ServerToHost, ServerToPhone } from '../../shared/protocol';
import { gameServer } from '../http';
import { Room } from '../room';

const port = Number(process.env.PORT ?? 3011);
const origin = `http://localhost:${port}`;
const out = 'tools/out';
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const pip = await readFile('phone/src/pip.svg', 'utf8');
const portraits = ['#ed314d', '#2f76c6', '#2a9d8f', '#9b5de5', '#ff8939', '#00abc4'].map(color =>
  'data:image/svg+xml;base64,' + Buffer.from(pip.replaceAll('#ed314d', color)).toString('base64'));
const presets: AvatarPreset[] = ['Ada', 'Kit', 'Robin', 'Noah', 'Mina', 'Felix'].map((name, i) =>
  ({ id: name, name, avatar: { status: 'ready', portraitUrl: portraits[i] } }));
const round: RoundInfo = { id: 'snowball-slope', title: 'Snowball Slope', tagline: 'An uphill dash through the snow!',
  kind: 'race', index: 1, total: 5, howTo: 'Dodge the snowballs and jump over candy canes. Race to the flag!' };
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function verify(page: Page, device: string) {
  const errors: Error[] = [];
  page.on('pageerror', e => errors.push(e));
  page.setDefaultTimeout(5000);
  await page.addInitScript(() => {
    const create = window.WebSocket.prototype.send;
    window.WebSocket.prototype.send = function(data) {
      if (typeof data === 'string' && data.includes('"join"')) {
        window.addEventListener('test-disconnect', () => this.close(), { once: true });
      }
      create.call(this, data);
    };
  });
  let finish: (avatar: AvatarRef) => void = () => { throw new Error('No upload'); };
  const room = new Room(device.startsWith('iphone') ? structuredClone(presets) : [], {
    async listPresets() { return []; },
    generate(job, progress) {
      assert.equal(job.mimeType, 'image/jpeg');
      progress?.({ status: 'pending', message: 'Knitting a tiny winter hat…' });
      return new Promise(resolve => finish = resolve);
    },
  });
  const server = gameServer(room, 'data', 'dist');
  server.listen(port);
  await once(server, 'listening');
  const host = new WebSocket(`ws://localhost:${port}/ws?role=host`);
  const send = (msg: HostToServer) => host.send(JSON.stringify(msg));
  const broadcast = (msg: ServerToPhone) => send({ t: 'broadcast', msg });
  const frames: Extract<ServerToHost, { t: 'input' }>[] = [];
  let started = false;
  host.on('message', data => {
    const msg: ServerToHost = JSON.parse(data.toString());
    if (msg.t === 'input') frames.push(msg);
    if (msg.t === 'start-show') started = true;
  });
  const shot = async (screen: string, selector: string) => {
    await page.locator(selector).first().waitFor();
    await page.evaluate(async () => Promise.all(Array.from(document.images, image => image.decode())));
    const overflow = await page.evaluate(() => [document.body.scrollWidth - innerWidth, document.body.scrollHeight - innerHeight]);
    assert.ok(overflow.every(n => n <= 1), device + ' ' + screen + ' overflow ' + overflow);
    await page.screenshot({ path: `${out}/phone-${device}-${screen}.png`, scale: 'css' });
  };
  try {
    await once(host, 'open');
    send({ t: 'host-hello' });
    const { room: code } = JSON.parse((await once(host, 'message'))[0].toString());
    await page.goto(origin);
    await shot('code', 'input[name=room]');
    await page.fill('input', code);
    await page.tap('.primary');
    await shot('name', 'input[name=name]');
    await page.fill('input', 'This name is too long');
    await page.tap('.primary');
    await shot('invalid-name', '.warning');
    await page.fill('input', 'Nicholas');
    await page.tap('.primary');
    if (device.startsWith('iphone')) await shot('presets', '.option');
    else await shot('selfie', '.choose');
    const photo = await page.evaluate(async image => {
      const img = new Image();
      img.src = image;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 1500;
      canvas.height = 1500;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#bde5ff';
      context.fillRect(0, 0, 1500, 1500);
      context.drawImage(img, 105, 110, 1290, 1250);
      return canvas.toDataURL();
    }, portraits[0]);
    await page.setInputFiles('#selfie', { name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(photo.split(',')[1], 'base64') });
    await shot('preview', '.preview');
    await page.tap('[data-action=upload]');
    await page.getByText('Knitting a tiny winter hat…').waitFor();
    await shot('generating', '.working');
    finish({ status: 'failed', message: 'The workshop hit a snag. Try another selfie.' });
    await shot('avatar-failed', '.confirm');
    await page.setInputFiles('#selfie', { name: 'retry.png', mimeType: 'image/png', buffer: Buffer.from(photo.split(',')[1], 'base64') });
    await page.tap('[data-action=upload]');
    await page.getByText('Knitting a tiny winter hat…').waitFor();
    finish({ status: 'ready', portraitUrl: portraits[0] });
    await shot('portrait', '.confirm');
    await page.tap('[data-action=accept]');
    await shot('vip', '.lobby');
    await page.evaluate(() => window.dispatchEvent(new Event('test-disconnect')));
    await shot('reconnecting', '.gone');
    await page.locator('.lobby').waitFor();
    await page.reload();
    await page.tap('[data-action=start]');
    await delay(50);
    assert.ok(started);
    broadcast({ t: 'show', phase: 'round-intro', round });
    await shot('intro', '.intro');
    broadcast({ t: 'show', phase: 'countdown', round, endsAt: Date.now() + 3000 });
    await shot('countdown', '.countdown');
    broadcast({ t: 'show', phase: 'playing', round });
    await shot('pad', '.pad');
    broadcast({ t: 'status', status: 'playing', team: { id: 1, name: 'Snowflakes', color: '#2877bc' } });
    await shot('team', '.team');
    const session = await page.context().newCDPSession(page);
    const point = async (selector: string, id: number) => {
      const b = (await page.locator(selector).boundingBox())!;
      return { id, x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const stick = await point('.stick', 1), jump = await point('.jump', 2), grab = await point('.grab', 3);
    const moved = { ...stick, x: stick.x + 44, y: stick.y - 80 };
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: typeof stick[]) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints });
    await touch('touchStart', stick);
    await touch('touchMove', moved);
    await touch('touchStart', moved, jump);
    await touch('touchStart', moved, jump, grab);
    await shot('multi', '.jump.pressed');
    await touch('touchEnd');
    await delay(120);
    assert.ok(frames.some(({ input }) => input.jump && input.grab && input.moveY > .5 && input.moveX > .2));
    assert.ok(frames.at(-1)?.input.moveY === 0 && !frames.at(-1)?.input.jump && !frames.at(-1)?.input.grab);
    for (const status of ['eliminated', 'spectating', 'finished'] as const) {
      broadcast({ t: 'status', status, ...(status === 'finished' ? { place: 1, score: 14 } : {}) });
      await shot(status, '.result .kicker:text-matches("' + status + '", "i")');
    }
    for (const phase of ['round-results', 'standings', 'final-podium'] as const) {
      broadcast({ t: 'show', phase, round });
      await shot(phase, '.result .kicker:text-matches("' + phase.replace('-', ' ') + '", "i")');
    }
    broadcast({ t: 'show', phase: 'lobby' });
    await page.locator('.lobby').waitFor();
    const other = await browser.newPage({ viewport: page.viewportSize()!, hasTouch: true, isMobile: true });
    await other.goto(origin + '/?room=' + code);
    await other.fill('input', 'Robin');
    await other.tap('.primary');
    if (device.startsWith('iphone')) {
      await other.tap('[data-preset=Robin]');
      await other.locator('.confirm').waitFor();
    }
    await other.tap('[data-action=accept]');
    await other.getByText('Waiting for the host…').waitFor();
    await other.screenshot({ path: `${out}/phone-${device}-waiting.png`, scale: 'css' });
    await other.context().close();
    host.close();
    await shot('host-gone', '.gone');
    assert.deepEqual(errors, []);
    console.log(device, 'passed');
  } finally {
    host.terminate();
    await page.context().close();
    server.close();
    await once(server, 'close');
  }
}

try {
  for (const [label, model] of [['iphone', 'iPhone 13'], ['android', 'Pixel 7']]) {
    const settings = devices[model];
    const { width, height } = settings.viewport;
    for (const landscape of [false, true]) {
      const page = await browser.newPage({ ...settings, viewport: landscape ? { width: height, height: width } : settings.viewport });
      await verify(page, label + (landscape ? '-landscape' : '-portrait'));
    }
  }
} finally {
  await browser.close();
}
