// Run with PORT=3064 VITE_PORT=5264 npm run dev already listening.
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import WebSocket from 'ws';

const host = new WebSocket('ws://localhost:3064/ws?role=host');
const arrivals = new EventEmitter();
const messages = [];
host.on('message', raw => {
  messages.push(JSON.parse(raw.toString()));
  arrivals.emit('message');
});

async function receive(from, predicate) {
  const signal = AbortSignal.timeout(4000);
  while (true) {
    const match = messages.slice(from).find(predicate);
    if (match) return match;
    await once(arrivals, 'message', { signal });
  }
}

const holly = 'Holly' + (Date.now() % 1000);
const neutral = { moveX: 0, moveY: 0, jump: false, dive: false, grab: false };
const isNeutral = input => Object.keys(neutral).every(key => input[key] === neutral[key]);
const round = { id: 'thin-ice', title: 'Thin Ice', kind: 'survival', tagline: '', howTo: '', index: 3, total: 6 };
const out = 'tools/out/phone-pad';
const send = message => host.send(JSON.stringify(message));
let playerId;
let browser;

try {
  await once(host, 'open');
  send({ t: 'host-hello' });
  const { room } = await receive(0, message => message.t === 'room');
  await mkdir(out, { recursive: true });
  browser = await chromium.launch();
  const page = await browser.newPage({ hasTouch: true, isMobile: true,
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', error => errors.push(error));
  const cdp = await page.context().newCDPSession(page);
  const box = async selector => {
    const bounds = await page.locator(selector).boundingBox();
    assert(bounds, selector + ' has no visible bounds');
    return bounds;
  };
  const shot = name => page.screenshot({ path: out + '/' + name + '.png', animations: 'disabled' });
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });

  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0.0.0 Mobile Safari/537.36' });
    window.landscapeCalls = [];
    Element.prototype.requestFullscreen = async function () {
      window.landscapeCalls.push(['fullscreen', navigator.userActivation.isActive]);
    };
    ScreenOrientation.prototype.lock = async function (angle) { window.landscapeCalls.push(['lock', angle]); };
  });
  await page.goto('http://localhost:5264/?room=' + room);
  await page.locator('[name=name]').fill(holly);
  const joining = messages.length;
  await page.tap('form .primary');
  const joined = await receive(joining, message => message.t === 'player-joined');
  playerId = joined.player.id;
  const inputAfter = (from, test) => receive(from, message =>
    message.t === 'input' && message.playerId === playerId && test(message.input));

  const show = messages.length;
  send({ t: 'broadcast', msg: { t: 'show', phase: 'playing', round } });
  await page.getByText('Turn your phone sideways').waitFor();
  assert.equal(await page.locator('.pad-controls').isVisible(), false);
  const firstNeutral = await inputAfter(show, isNeutral);
  await page.tap('.rotate-overlay h2');
  await page.tap('.rotate-overlay h2');
  await inputAfter(messages.length, isNeutral);
  assert(messages.slice(show).filter(m => m.t === 'input').every(m => isNeutral(m.input)));
  assert.deepEqual(await page.evaluate(() => window.landscapeCalls), [['fullscreen', true], ['lock', 'landscape']]);
  await shot('portrait-390x844');

  async function landscape(width, height, inset = 0) {
    await page.setViewportSize({ width, height });
    await cdp.send('Emulation.setSafeAreaInsetsOverride', {
      insets: { left: inset, right: inset, bottom: inset ? 21 : 0, top: 0 },
    });
    await page.locator('.pad-controls').waitFor();
    assert.equal(await page.locator('.rotate-overlay').isVisible(), false);
    assert.equal(await page.locator('.identity b').textContent(), holly);
    assert.equal(await page.locator('.pad-round strong').textContent(), round.title);
    assert.equal(await page.getByRole('img', { name: 'Connected' }).count(), 1);
    const status = await box('.pad-status');
    assert(status.x >= inset && status.x + status.width <= width - inset);
    const jump = await box('[data-key=jump]');
    const dive = await box('[data-key=dive]');
    const grab = await box('[data-key=grab]');
    for (const button of [jump, dive, grab]) {
      assert(button.width >= 80 && button.height >= 80);
      assert(button.x >= width / 2 && button.x + button.width <= width - inset);
      assert(button.y >= status.y + status.height && button.y + button.height <= height - (inset ? 21 : 0));
    }
    assert(jump.width > dive.width && jump.width > grab.width);
    assert(dive.x + dive.width < jump.x && grab.y + grab.height < jump.y);
    await shot('landscape-' + width + 'x' + height);
    return { jump, dive, grab };
  }

  await landscape(667, 375);
  const { jump, dive, grab } = await landscape(844, 390, 44);
  const movement = await box('.movement');
  const left = { x: movement.x + 90, y: movement.y + 132, id: 1 };
  const right = button => ({ x: button.x + button.width / 2, y: button.y + button.height / 2, id: 2 });
  let from = messages.length;
  await touch('touchStart', left, right(jump));
  await inputAfter(from, input => input.jump && input.moveX === 0 && input.moveY === 0);
  const stick = await box('.stick');
  assert(Math.abs(stick.x + stick.width / 2 - left.x) < 1 && Math.abs(stick.y + stick.height / 2 - left.y) < 1);

  await touch('touchMove', { ...left, x: left.x + 6, y: left.y - 6 }, right(jump));
  await inputAfter(messages.length, input => input.jump && input.moveX === 0 && input.moveY === 0);
  const analog = { ...left, x: left.x + 25, y: left.y - 26 };
  from = messages.length;
  await touch('touchMove', analog, right(jump));
  await inputAfter(from, input => input.jump && input.moveX > .2 && input.moveY > .2 && Math.hypot(input.moveX, input.moveY) < .8);
  await shot('multitouch-844x390');

  from = messages.length;
  const a = right(jump), b = right(dive);
  const gap = { ...a, x: (a.x + b.x) / 2 + (dive.width - jump.width) / 4, y: (a.y + b.y) / 2 };
  await touch('touchMove', analog, gap);
  await touch('touchMove', analog, right(dive));
  await inputAfter(from, input => !input.jump && input.dive && input.moveY > .2);
  // Sliding across the gap must never drop to "no button held" in between.
  assert(messages.slice(from).filter(m => m.t === 'input').every(m => m.input.jump || m.input.dive));
  from = messages.length;
  await touch('touchMove', analog, right(dive));
  await inputAfter(from, input => !input.jump && input.dive && input.moveY > .2);
  const full = { ...left, x: left.x + 103, y: left.y - 100 };
  from = messages.length;
  await touch('touchMove', full, right(grab));
  await inputAfter(from, input => !input.dive && input.grab && Math.abs(Math.hypot(input.moveX, input.moveY) - 1) < .001);
  await inputAfter(messages.length, input => input.grab && input.moveY > .6);
  from = messages.length;
  await touch('touchEnd');
  await inputAfter(from, isNeutral);
  assert.equal(await page.locator('.movement.active, .actions button.pressed').count(), 0);

  from = messages.length;
  await touch('touchStart', left, right(grab));
  await inputAfter(from, input => input.grab);
  await touch('touchMove', full, right(grab));
  await inputAfter(from, input => input.grab && input.moveY > .6);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText('Turn your phone sideways').waitFor();
  const cleared = await inputAfter(from, input => isNeutral(input));
  assert(cleared.seq > firstNeutral.seq);
  await touch('touchCancel');
  await inputAfter(messages.length, isNeutral);
  await landscape(932, 430, 48);
  assert.equal(await page.locator('.movement.active, .actions button.pressed').count(), 0);
  assert.deepEqual(errors, []);
  console.log('PASS landscape layout, Android lock request, multitouch relay, grab hold, and portrait neutral input');
  console.log(out);
} finally {
  if (playerId) send({ t: 'kick', playerId });
  await browser?.close();
  host.close();
}
