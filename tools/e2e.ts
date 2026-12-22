// npx tsx tools/e2e.ts --n 12  (10 scripted sockets + two independent mobile browsers)
// --n counts all phones. Use 1 for solo or 0 for the keyboard-only path.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, type Browser, type Page } from 'playwright';
import sharp from 'sharp';
import { createServer } from 'vite';
import { createAvatarGenerator, draw, saveAssets } from '../server/avatar';
import { snowman } from '../server/avatar/image';
import { writeManifest } from '../server/avatar/presets';
import { gameServer } from '../server/http';
import { Room } from '../server/room';
import type { ServerToPhone, ShowPhase } from '../shared/protocol';

const { values } = parseArgs({ options: { n: { type: 'string', default: '12' }, rounds: { type: 'string' } } });
const n = Number(values.n);
assert(Number.isInteger(n) && n >= 0 && n <= 12);
process.env.PORT ??= '3020';
process.env.VITE_PORT ??= '5200';
process.env.AVATAR_MOCK = '1';
const base = 'http://localhost:' + process.env.VITE_PORT;
const out = resolve('tools/out/e2e-' + n);
const dataDir = await mkdtemp(join(tmpdir(), 'christmas-e2e-'));
const errors: string[] = [];
const messages: ServerToPhone[] = [];
const watch = (page: Page, label: string) => {
  page.on('pageerror', e => errors.push(label + ': ' + e.stack));
  page.on('console', m => {
    // Mock avatars have no hair/glasses sidecar. Only its documented optional
    // 404 is expected. Missing face/portrait textures must still fail the show.
    if (m.text().includes('status of 404') && /^\/(avatars|presets)\/[^/]+\/[^/]+\/face\.json$/.test(
      new URL(m.location().url || '/', base).pathname)) return;
    if (m.type() === 'error') errors.push(label + ': ' + m.text() + ' ' + m.location().url);
  });
};
const capture = (page: Page, name: string) => page.screenshot({ path: join(out, name + '.png'), animations: 'disabled' });

const generator = createAvatarGenerator({ dataDir, env: process.env });
const photo = await sharp(snowman).jpeg().toBuffer();
const preset = await draw(photo, process.env, Date.now() + 40_000, () => {});
const dir = join(dataDir, 'presets', 'frost');
await saveAssets(join(dir, '1'), preset);
await writeManifest(dir, { name: 'Frost', selected: 1, variants: [{ palette: preset.palette }] });
const server = gameServer(new Room(await generator.listPresets(), generator), dataDir);
const vite = await createServer({ server: { strictPort: true, watch: null } });
let browser: Browser | undefined;
let fake: ChildProcess | undefined;

async function mobile(name: string, room: string) {
  const page = await browser!.newPage({ isMobile: true, hasTouch: true, viewport: { width: 844, height: 390 } });
  watch(page, name);
  if (name === 'Holly') page.on('websocket', ws => {
    if (ws.url().includes('role=player')) ws.on('framereceived', f => messages.push(JSON.parse(String(f.payload))));
  });
  await page.goto(base + '/?room=' + room);
  await page.fill('[name=name]', name);
  await page.tap('form .primary');
  return page;
}

async function run(tv: Page) {
  watch(tv, 'TV');
  const q = new URLSearchParams({ fast: '1', shot: '1', seed: '42' });
  if (values.rounds) q.set('rounds', values.rounds);
  await tv.goto(base + '/tv.html?' + q);
  const ready = async () => {
    await tv.waitForFunction(() => (window as any).__game?.ready);
    await tv.waitForSelector('.qr img');
    // Keep CSS keyframes aligned with manually stepped frames (especially 3-2-1).
    await tv.addStyleTag({ content: '#app .layer *:not(.confetti) { animation: none !important }' });
    await tv.mouse.click(40, 40);
    await tv.evaluate(() => {
      const g = (window as any).__game;
      const audio = g.director.runtime.audio;
      const play = audio.play.bind(audio);
      g.sounds = new Set<string>();
      audio.play = (name: string, opts: unknown) => { g.sounds.add(name); play(name, opts); };
    });
    await tv.waitForFunction(() => (window as any).__game.director.runtime.audio.debug.contextState === 'running');
    return tv.innerText('.room b');
  };
  const room = await ready();
  assert.match(room, /^[A-Z]{4}$/);
  assert((await tv.innerText('.join .url')).includes('?room=' + room));
  const advance = (sec: number, draw = false) => tv.evaluate(([sec, draw]) =>
    (window as any).__game.advance(sec, draw), [sec, draw] as const);
  const phase = (): Promise<ShowPhase> => tv.evaluate(() => (window as any).__game.phase());
  const roster = (count: number) => tv.waitForFunction(count => (window as any).__game.roster.players.length === count, count);
  const start = async () => {
    if (phone) await phone.tap('[data-action=start]');
    else await tv.keyboard.press('g');
    await tv.waitForFunction(() => (window as any).__game.phase() === 'round-intro');
  };
  const phone = n ? await mobile('Holly', room) : null;
  if (phone) {
    await phone.waitForSelector('.choose');
    await phone.setInputFiles('#selfie', { name: 'snow.jpg', mimeType: 'image/jpeg', buffer: photo });
    await phone.tap('[data-action=upload]');
    await phone.tap('.confirm [data-action=accept]');
    await tv.waitForSelector('.pcard img[src^="/avatars/"]');
    await tv.waitForFunction(() => (window as any).__game.roster.players[0].visual?.faceUrl?.startsWith('/avatars/'));
    assert(messages.some(m => m.t === 'profile' && m.you.avatar.status === 'pending'));
    await tv.evaluate(() => {
      const g = (window as any).__game;
      const v = g.roster.players[0].visual;
      const emote = v.emote.bind(v);
      v.emote = (e: string) => { g.lastEmote = e; emote(e); };
    });
    await phone.tap('[data-emote=dance]');
    await tv.waitForFunction(() => (window as any).__game.lastEmote === 'dance');
    await start();
    // Solo show gets the free family face. A late human takes that seat next round.
    assert(await tv.evaluate(() => {
      const g = (window as any).__game;
      const bot = g.director.runtime.players[1];
      return bot?.isBot && g.roster.localKind(bot) === 'bot' && bot.profile.avatar.faceUrl?.startsWith('/presets/');
    }));
    await advance(6.7);
    await phone.waitForSelector('.pad');
    // First run is a controlled plugin/phone smoke test, separate from the
    // uninterrupted show after reload. Check the real jump, impact and out paths.
    await phone.tap('[data-key=jump]');
    await tv.waitForFunction(() => (window as any).__game.roster.players[0].source.latch.jump);
    await advance(1);
    // A phone tap is a short hop (~0.9 m): it lands below the 7 m/s the 'land' sound needs, and
    // what the first real round's ground does varies. Drop the player 4 m so landing is deterministic.
    await tv.evaluate(() => {
      const p = (window as any).__game.director.runtime.players[0];
      p.teleport(p.position.clone().setY(p.position.y + 4));
    });
    // Land before the pacing bot pulls the catch line over the spawn checkpoint.
    await advance(0.9);
    await tv.evaluate(() => {
      const rt = (window as any).__game.director.runtime;
      const p = rt.players[0];
      rt.physics.hit(p, p.velocity.clone().set(2, 3, 0), 0.6);
      if (rt.def.kind === 'race') rt.playerOut(p);
    });
    const late = n > 1 ? await mobile('Snow', room) : null;
    if (late) {
      await late.getByText('Spectating', { exact: true }).waitFor();
      // Exercise plugin result callbacks separately from the timed show below.
      await tv.evaluate(() => {
        const rt = (window as any).__game.director.runtime;
        rt.finish(rt.players[0]);
      });
      await phone.getByText('Finished!', { exact: true }).waitFor();
      assert.equal(await phone.innerText('.place'), '1st');
      await tv.keyboard.press('n');
      await advance(9);
      if (await phase() === 'round-intro') {
        await advance(6.7);
        await late.waitForSelector('.pad');
        assert(await tv.evaluate(() => {
          const g = (window as any).__game;
          return g.roster.players.length === 2 && g.director.runtime.players.every((p: any) => !p.isBot);
        }));
        await tv.evaluate(() => {
          const rt = (window as any).__game.director.runtime;
          rt.eliminate(rt.players[1]);
        });
        await late.getByText('Eliminated', { exact: true }).waitFor();
        if (!values.rounds) {
          // Leave a reserved, disconnected profile in the roster. The replacement
          // only plays from the next round, and yields the seat on reconnect.
          const url = late.url();
          await late.goto('about:blank');
          await tv.waitForFunction(() => !(window as any).__game.roster.players[1].profile.connected);
          assert(await tv.evaluate(() => (window as any).__game.director.runtime.players.every((p: any) => !p.isBot)));
          await tv.keyboard.press('n');
          await advance(9);
          assert(await tv.evaluate(() => {
            const rt = (window as any).__game.director.runtime;
            return rt.players.length === 2 && rt.players[1].isBot;
          }));
          await late.goto(url);
          await tv.waitForFunction(() => (window as any).__game.roster.players[1].profile.connected);
          await advance(6.7);
          await tv.keyboard.press('n');
          await advance(9);
          assert(await tv.evaluate(() => {
            const g = (window as any).__game;
            return g.roster.players.length === 2 && g.director.runtime.players.every((p: any) => !p.isBot);
          }));
        }
      }
    }
    const sounds: string[] = await tv.evaluate(() => [...(window as any).__game.sounds]);
    const missing = ['join', 'countdown-tick', 'countdown-go', 'jump', 'land', 'bonk'].filter(s => !sounds.includes(s));
    assert.deepEqual(missing, [], `sounds never played: ${missing.join(', ')} (played: ${sounds.join(', ')})`);
    if (late) assert(sounds.includes('finish'));
    if (!values.rounds && sounds.includes('splash')) console.log('Fall and respawn audio verified');
    await tv.reload();
    assert.equal(await ready(), room);
    if (late) {
      await late.tap('[data-action=character]');
      await late.tap('[data-preset=frost]');
      await late.tap('.confirm [data-action=accept]');
      await tv.waitForFunction(() => (window as any).__game.roster.players[1].visual?.faceUrl?.startsWith('/presets/'));
    }
    await phone.waitForSelector('[data-action=start]');
    if (n > 2) {
      fake = spawn(process.execPath, ['--import', 'tsx', 'tools/fake-phones.ts', '--room', room, '--n', String(n - 2)],
        { stdio: ['ignore', 'ignore', 'inherit'] });
    }
    await roster(n);
    await tv.waitForFunction(n => (window as any).__game.roster.ready.size === n, n);
  } else {
    await tv.keyboard.press('Space');
    await roster(1);
  }

  const taken = new Set<string>();
  async function check(expected: ShowPhase) {
    assert.equal(await phase(), expected);
    const first = !taken.has(expected);
    const info = await tv.evaluate(() => {
      const g = (window as any).__game;
      return { id: g.director.runtime.def.id, chase: !!g.director.runtime.chase, kind: g.director.runtime.def.kind, track: g.director.runtime.audio.debug.desiredTrack,
        count: g.director.runtime.players.length, total: g.director.info?.total,
        bots: g.director.runtime.players.filter((p: any) => p.isBot && g.roster.localKind(p) === 'bot').length,
        botFace: g.director.runtime.players.find((p: any) => p.isBot)?.profile.avatar.faceUrl,
        teamSizes: g.director.runtime.teams.map((team: any) => team.players.length) };
    });
    const humans = n || 1;
    const filler = expected === 'lobby' ? 0 : humans % 2;
    assert.equal(info.count, humans + filler);
    assert.equal(info.bots, filler);
    if (n > 1 && filler) assert.equal(info.botFace, undefined, 'the only preset belongs to Snow');
    if (info.kind === 'team') assert.deepEqual(info.teamSizes, [info.count / 2, info.count / 2]);
    const expectedTrack = { lobby: 'lobby', 'round-results': 'results', standings: 'results', 'final-podium': 'podium' }[expected as string] ?? info.kind;
    assert.equal(info.track, expectedTrack);
    if (phone) {
      const selectors: Record<ShowPhase, string> = {
        lobby: '.lobby', 'round-intro': '.intro', countdown: '.countdown b', playing: '.pad',
        'round-results': '.result .place', standings: '.result .place', 'final-podium': '.result .place',
      };
      await phone.waitForSelector(selectors[expected]);
      if (expected === 'standings' || expected === 'round-results' || expected === 'final-podium') {
        await phone.getByText(expected === 'standings' ? 'Standings' : expected === 'round-results' ? 'Round results' : 'Final podium', { exact: true }).waitFor();
        await phone.locator('.result h3').filter({ hasText: /points?$/ }).waitFor();
      }
      const msg = messages.findLast(m => m.t === 'show');
      assert(msg?.t === 'show' && msg.phase === expected);
      if (expected === 'countdown') assert(msg.endsAt && Math.abs(msg.endsAt - Date.now()) < 5000);
      if (expected === 'playing' && info.kind === 'team') await phone.waitForSelector('.team:not([hidden])');
    }
    if (first) {
      if (expected === 'final-podium') await advance(0.05, true);
      await advance(expected === 'playing' ? 1.05 : expected === 'final-podium' ? 2.5 : 0.25, true);
      await capture(tv, 'tv-' + expected);
      if (phone) await capture(phone, 'phone-' + expected);
      taken.add(expected);
    }
    if (expected === 'playing') {
      if (!first) await advance(0, true);
      await capture(tv, 'tv-' + info.id);
    }
    console.log(expected, info.id, info.track, info.count);
    return info;
  }

  // Advance until the TV actually changes state. Fixed-step boundaries and short
  // rounds can introduce a frame of drift in either direction.
  async function leave(current: ShowPhase, maxSec = 12) {
    for (let i = 0; i < maxSec * 2 && await phase() === current; i++) await advance(0.5);
    assert.notEqual(await phase(), current, current + ' timed out');
  }

  await check('lobby');
  await start();
  for (let round = 1; ; round++) {
    const info = await check('round-intro');
    assert(round <= info.total);
    await leave('round-intro');
    await check('countdown');
    await leave('countdown');
    await check('playing');
    if (round === 1 && phone) {
      assert(messages.some(m => m.t === 'haptic' && m.pattern.includes(120)));
      const id = messages.find(m => m.t === 'welcome')!.you.id;
      await phone.reload();
      await phone.waitForSelector('.pad');
      assert.equal(messages.findLast(m => m.t === 'welcome')!.you.id, id);
      if (info.kind === 'race') {
        const box = (await phone.locator('.movement').boundingBox())!;
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        await phone.mouse.move(x, y);
        await phone.mouse.down();
        // Chase runners move away from the TV. The retired front rail still runs toward it.
        const forward = info.chase ? 1 : -1;
        await phone.mouse.move(x, y - forward * 90);
        await tv.waitForFunction(sign => (window as any).__game.roster.players[0].source.read().moveY * sign > 0.9, forward);
        const progress = () => tv.evaluate(() => (window as any).__game.roster.players[0].progress);
        const before = await progress();
        await advance(0.6);
        await phone.mouse.up();
        assert(await progress() > before + 0.5, `pushing ${info.chase ? 'up' : 'down'} must advance the runner`);
      }
    }
    // Let the real round timer or plugin end play, including the director's outro.
    await leave('playing', 300);
    await check('round-results');
    await leave('round-results');
    await check('standings');
    await leave('standings');
    if (round === info.total) break;
  }
  await check('final-podium');
  assert.equal(taken.size, 7);
  const audio = await tv.evaluate(() => {
    const g = (window as any).__game;
    const d = g.director.runtime.audio.debug;
    return { loaded: d.loadedSfxFiles, total: d.totalSfxFiles, fanfare: g.sounds.has('fanfare') };
  });
  assert(audio.fanfare && audio.loaded === audio.total && audio.total > 0);
  // The phone stays on final-podium while the TV visits each player, including the filler.
  const order: string[] = await tv.evaluate(() =>
    (window as any).__game.director.runtime.players.map((p: any) => p.profile.name).reverse());
  const seen: string[] = [];
  let inCloseUp = false;
  for (let i = 0; i < 70 && !await tv.locator('.podium-banner').count(); i++) {
    const [name] = await tv.locator('.podium-player strong').allTextContents();
    if (name && !inCloseUp) seen.push(name);
    inCloseUp = !!name;
    await advance(0.5);
  }
  assert.deepEqual(seen, order);
  assert.equal(await tv.locator('.podium-list .row').count(), order.length);
  await advance(2, true);
  await capture(tv, 'tv-podium-wide');
  if (await tv.evaluate(() => (window as any).__game.director.podiumLines.length)) {
    await advance(2, true);
    await tv.waitForSelector('.caption');
    await capture(tv, 'tv-award');
  }
  assert.deepEqual(errors, []);
  console.log('PASS', out);
}

try {
  await mkdir(out, { recursive: true });
  server.listen(Number(process.env.PORT));
  await once(server, 'listening');
  await vite.listen();
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  await run(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
} finally {
  if (errors.length) console.error(errors);
  fake?.kill();
  await browser?.close();
  await vite.close();
  server.close();
  server.closeAllConnections();
  await rm(dataDir, { recursive: true, force: true });
}
