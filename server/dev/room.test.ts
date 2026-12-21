import assert from 'node:assert/strict';
import { once, on } from 'node:events';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { NEUTRAL_INPUT, type AvatarRef, type ServerToHost, type ServerToPhone } from '../../shared/protocol';
import { gameServer } from '../http';
import { Room } from '../room';

const port = Number(process.env.PORT ?? 3011);
const base = `localhost:${port}`;
type Message = ServerToPhone | ServerToHost;

test('room lifecycle, controls and selfie races', { timeout: 12_000 }, async t => {
  const jobs: ((avatar: AvatarRef) => void)[] = [];
  const room = new Room([{ id: 'elf', name: 'Elf', avatar: { status: 'ready' } }], {
    async listPresets() { return []; },
    generate(_, progress) {
      progress?.({ status: 'pending', message: 'Drawing' });
      return new Promise(resolve => jobs.push(resolve));
    },
  });
  const server = gameServer(room, 'data');
  const clients: WebSocket[] = [];
  t.after(() => {
    clients.forEach(ws => ws.terminate());
    server.close();
  });
  server.listen(port);
  await once(server, 'listening');
  async function connect(role = 'player') {
    const ws = new WebSocket(`ws://${base}/ws?role=${role}`);
    clients.push(ws);
    const events = on(ws, 'message');
    await once(ws, 'open');
    return {
      ws,
      send(msg: unknown) { ws.send(JSON.stringify(msg)); },
      async next<T extends Message['t']>(type: T): Promise<Extract<Message, {t: T}>> {
        for (;;) {
          const msg = JSON.parse((await events.next()).value![0].toString());
          if (msg.t === type) return msg;
        }
      },
    };
  }
  const host = await connect('host');
  host.send({ t: 'host-hello' });
  const { room: code, joinUrl } = await host.next('room');
  assert.match(code, /^[A-Z]{4}$/);
  assert.equal(new URL(joinUrl).searchParams.get('room'), code);
  const one = await connect(), two = await connect();
  const join = { t: 'join', room: code, name: '  Ada  ' };
  one.send(join);
  const { you, resumeToken, isVip } = await one.next('welcome');
  assert.equal(isVip, true);
  assert.equal(you.name, 'Ada');
  two.send({ ...join, name: 'ADA' });
  assert.equal((await two.next('error')).code, 'name-taken');
  two.send({ ...join, name: 'Bo' });
  const bo = await two.next('welcome');
  assert.equal(bo.isVip, false);
  assert.notEqual(bo.you.color, you.color);
  two.send({ t: 'start-show' });
  one.send({ t: 'start-show' });
  assert.equal((await host.next('start-show')).playerId, you.id);
  one.ws.send('{');
  one.send({ t: 'input', seq: 1, input: { ...NEUTRAL_INPUT, jump: 5 } });
  one.send({ t: 'input', seq: 2, input: { ...NEUTRAL_INPUT, moveX: 4, moveY: 3 } });
  const frame = await host.next('input');
  assert.equal(frame.seq, 2);
  assert.equal(frame.input.moveX, 0.8);
  one.send({ t: 'claim-preset', presetId: 'elf' });
  assert.equal((await two.next('presets')).presets[0].claimedBy, you.id);
  two.send({ t: 'claim-preset', presetId: 'elf' });
  assert.equal((await two.next('error')).code, 'bad-request');
  one.ws.close();
  assert.equal((await two.next('welcome')).isVip, true);
  const back = await connect();
  back.send({ ...join, resumeToken });
  assert.deepEqual((await back.next('welcome')).you, { ...you, avatar: { status: 'ready' } });
  assert.equal((await two.next('welcome')).isVip, false);
  const post = async (body: Buffer, token = resumeToken) => (await fetch(`http://${base}/api/avatar`, {
    method: 'POST', body: new Uint8Array(body),
    headers: { 'x-player-id': you.id, 'x-resume-token': token, 'content-type': 'image/png' },
  })).status;
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  assert.equal(await post(png, 'wrong'), 401);
  assert.equal(await post(Buffer.from('wrong')), 415);
  assert.equal(await post(Buffer.alloc(8 * 1024 * 1024 + 1)), 413);
  assert.equal(await post(png), 202);
  assert.equal((await two.next('presets')).presets[0].claimedBy, undefined);
  assert.equal(await post(png), 202);
  jobs[1]({ status: 'ready', message: 'new' });
  jobs[0]({ status: 'ready', message: 'old' });
  for (let i = 0; i < 4; i++) assert.equal((await back.next('profile')).you.avatar.status, 'pending');
  assert.equal((await back.next('profile')).you.avatar.message, 'new');
  host.send({ t: 'broadcast', msg: { t: 'show', phase: 'playing', round: { title: 12 } } });
  host.send({ t: 'broadcast', msg: { t: 'show', phase: 'playing' } });
  assert.equal((await two.next('show')).round, undefined);
  host.send({ t: 'to-player', playerId: bo.you.id, msg: { t: 'haptic', pattern: [20] } });
  assert.deepEqual((await two.next('haptic')).pattern, [20]);
  host.ws.close();
  await two.next('host-gone');
  const tv = await connect('host');
  tv.send({ t: 'host-hello', room: code });
  assert.equal((await tv.next('room')).players[0].avatar.message, 'new');
  assert.equal((await two.next('show')).phase, 'playing');
  tv.send({ t: 'kick', playerId: you.id });
  assert.equal((await tv.next('player-left')).playerId, you.id);
  assert.equal((await two.next('welcome')).isVip, true);
  for (let i = 0; i < 11; i++) {
    const phone = await connect();
    phone.send({ ...join, name: 'Player ' + i });
    const next = await phone.next('welcome');
    if (i === 0) assert.equal(next.you.color, you.color);
  }
  const extra = await connect();
  extra.send({ ...join, name: 'Thirteenth' });
  assert.equal((await extra.next('error')).code, 'room-full');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  two.ws.close();
  assert.equal((await tv.next('player-updated')).player.connected, false);
  t.mock.timers.tick(300_000);
  assert.equal((await tv.next('player-left')).playerId, bo.you.id);
  t.mock.timers.reset();
});

test('fresh TV adopts an orphaned room', { timeout: 12_000 }, async t => {
  const room = new Room([], {
    async listPresets() { return []; },
    async generate() { throw new Error('no avatar in this test'); },
  });
  const server = gameServer(room, 'data');
  const clients: WebSocket[] = [];
  t.after(() => {
    clients.forEach(ws => ws.terminate());
    server.close();
  });
  server.listen(port);
  await once(server, 'listening');
  async function connect(role = 'player') {
    const ws = new WebSocket(`ws://${base}/ws?role=${role}`);
    clients.push(ws);
    const events = on(ws, 'message');
    await once(ws, 'open');
    return {
      ws,
      send(msg: unknown) { ws.send(JSON.stringify(msg)); },
      async next<T extends Message['t']>(type: T): Promise<Extract<Message, { t: T }>> {
        for (;;) {
          const msg = JSON.parse((await events.next()).value![0].toString());
          if (msg.t === type) return msg;
        }
      },
    };
  }
  const tv1 = await connect('host');
  tv1.send({ t: 'host-hello' });
  const { room: code } = await tv1.next('room');
  assert.match(code, /^[A-Z]{4}$/);
  const phone = await connect();
  phone.send({ t: 'join', room: code, name: 'Ada' });
  const { you } = await phone.next('welcome');
  // While the original TV is online, a second TV without a room code is still rejected.
  const tv2 = await connect('host');
  const rejected = once(tv2.ws, 'close');
  tv2.send({ t: 'host-hello' });
  assert.equal((await rejected)[0], 4004);
  // The TV goes offline (tab closed): the phone is told, then a brand-new TV with no
  // room code adopts the room — same code, same players, phone stays live for it.
  tv1.ws.close();
  await phone.next('host-gone');
  const tv3 = await connect('host');
  tv3.send({ t: 'host-hello' });
  const adopted = await tv3.next('room');
  assert.equal(adopted.room, code);
  assert.deepEqual(adopted.players, [you]);
  await phone.next('welcome');
  phone.send({ t: 'input', seq: 1, input: NEUTRAL_INPUT });
  const frame = await tv3.next('input');
  assert.equal(frame.playerId, you.id);
  assert.equal(frame.seq, 1);
});
