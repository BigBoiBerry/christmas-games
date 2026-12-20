// npx tsx tools/fake-phones.ts --url ws://localhost:3011/ws --room ABCD --n 8 [--photos dir]
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { WebSocket } from 'ws';
import { INPUT_SEND_HZ, MAX_PLAYERS, type PhoneToServer, type ServerToPhone } from '../shared/protocol';

const { values: { url, room, n, photos } } = parseArgs({ options: {
  url: { type: 'string', default: `ws://localhost:${process.env.PORT ?? 3000}/ws` },
  room: { type: 'string' }, n: { type: 'string', default: '8' }, photos: { type: 'string' },
} });
const count = Number(n);
if (!room || !Number.isInteger(count) || count < 1 || count > MAX_PLAYERS) {
  throw new Error('Provide --room CODE and --n 1–12');
}
const endpoint = new URL(url);
endpoint.searchParams.set('role', 'player');
const api = new URL('/api/avatar', endpoint);
api.protocol = endpoint.protocol === 'wss:' ? 'https:' : 'http:';
const files = photos ? (await readdir(photos)).filter(f => /\.(png|webp|jpe?g)$/i.test(f)).sort() : [];
if (photos && !files.length) throw new Error('No PNG, WebP or JPEG images found');

async function upload(i: number, msg: Extract<ServerToPhone, {t: 'welcome'}>) {
  const file = files[i % files.length];
  const type = path.extname(file).toLowerCase().slice(1).replace(/^jpg$/, 'jpeg');
  const response = await fetch(api, { method: 'POST', body: new Uint8Array(await readFile(path.join(photos!, file))),
    headers: { 'content-type': 'image/' + type, 'x-player-id': msg.you.id, 'x-resume-token': msg.resumeToken } });
  console.log(msg.you.name, 'upload', response.status);
}

const latency: number[] = [];
const ping: number[] = [];
function stats(samples: number[]) {
  if (!samples.length) return 'no echoes';
  samples.sort((a, b) => a - b);
  const percentile = (p: number) => samples[Math.floor(samples.length * p)].toFixed(1);
  const result = `p50 ${percentile(.5)} ms, p95 ${percentile(.95)} ms (${samples.length})`;
  samples.length = 0;
  return result;
}
setInterval(() => console.log(`Server RTT ${stats(ping)} | relay RTT via mock host ${stats(latency)}`), 3000).unref();

for (let i = 0; i < count; i++) {
  const ws = new WebSocket(endpoint);
  const send = (msg: PhoneToServer) => ws.send(JSON.stringify(msg));
  const name = 'Wanderer ' + (i + 1);
  const sent = new Map<number, number>();
  let seq = 0;
  let timer: NodeJS.Timeout | undefined;
  ws.on('open', () => send({ t: 'join', room: room.toUpperCase(), name }));
  ws.on('error', err => console.error(name, err.message));
  ws.on('close', () => clearInterval(timer));
  ws.on('message', raw => {
    const msg: ServerToPhone = JSON.parse(raw.toString());
    if (msg.t === 'error') {
      console.error(name, msg.message);
      process.exitCode = 1;
      ws.close();
    }
    if (msg.t === 'profile') console.log(name, msg.you.avatar.status);
    if (msg.t === 'pong') {
      if (msg.at < 0) ping.push(performance.now() + msg.at);
      const start = sent.get(msg.at);
      if (start !== undefined) latency.push(performance.now() - start);
      sent.delete(msg.at);
    }
    if (msg.t !== 'welcome' || timer) return;
    console.log(name, 'joined', msg.you.color);
    if (files.length) void upload(i, msg).catch(err => console.error(name, err.message));
    send({ t: 'ready', ready: true });
    timer = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const now = performance.now();
      if (seq % INPUT_SEND_HZ === 0) send({ t: 'ping', at: -now });
      const angle = i * 2.4 + now / 1200;
      sent.set(++seq, now);
      sent.delete(seq - INPUT_SEND_HZ * 5);
      send({ t: 'input', seq, input: { moveX: Math.sin(angle), moveY: Math.cos(angle),
        jump: seq % 85 < 4, dive: seq % 120 < 3, grab: seq % 160 < 40 } });
    }, Math.ceil(1000 / INPUT_SEND_HZ));
  });
}
