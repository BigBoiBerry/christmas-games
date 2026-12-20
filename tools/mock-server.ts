// Tiny in-memory stand-in for the real server (net workstream), for testing the TV host's
// online path. Speaks shared/protocol.ts over /ws?role=host|player. Optional fake phones.
//
//   PORT=3010 npx tsx tools/mock-server.ts [--fake 4] [--start 6] [--join-every 1.5]
//   (then run Vite with the same PORT so it proxies /ws here: PORT=3010 VITE_PORT=5180 npx vite)
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { WebSocket, WebSocketServer } from 'ws';
import {
  PLAYER_COLORS,
  type HostToServer,
  type InputState,
  type PhoneToServer,
  type PlayerProfile,
  type ServerToHost,
  type ServerToPhone,
} from '../shared/protocol';

const PORT = Number(process.env.PORT ?? 3010);
const VITE_PORT = Number(process.env.VITE_PORT ?? 5180);
const argv = process.argv.slice(2);
const arg = (k: string, d: number) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? Number(argv[i + 1]) : d;
};
const FAKE = arg('fake', 0);
const START_AFTER = arg('start', -1);
const JOIN_EVERY = arg('join-every', 1);

const lanIp =
  Object.values(networkInterfaces())
    .flat()
    .find((i) => i && i.family === 'IPv4' && !i.internal)?.address ?? 'localhost';
const ROOM = 'XMAS';
const joinUrl = `http://${lanIp}:${VITE_PORT}/?room=${ROOM}`;

let host: WebSocket | null = null;
const phones = new Map<string, { ws: WebSocket | null; profile: PlayerProfile }>();
let nextId = 1;
const counts: Record<string, number> = {};

const toHost = (m: ServerToHost) => host?.readyState === WebSocket.OPEN && host.send(JSON.stringify(m));
const toPhone = (id: string, m: ServerToPhone) => {
  const p = phones.get(id);
  if (p?.ws?.readyState === WebSocket.OPEN) p.ws.send(JSON.stringify(m));
  counts[`→phone ${m.t}`] = (counts[`→phone ${m.t}`] ?? 0) + 1;
};

function addPlayer(name: string, ws: WebSocket | null): PlayerProfile {
  const id = `p${nextId++}`;
  const idx = phones.size % PLAYER_COLORS.length;
  const profile: PlayerProfile = { id, name, color: PLAYER_COLORS[idx], colorIndex: idx, avatar: { status: 'none' }, connected: true };
  phones.set(id, { ws, profile });
  toHost({ t: 'player-joined', player: profile });
  return profile;
}

function onPhone(id: string, m: PhoneToServer) {
  counts[`phone→ ${m.t}`] = (counts[`phone→ ${m.t}`] ?? 0) + 1;
  switch (m.t) {
    case 'input':
      toHost({ t: 'input', playerId: id, seq: m.seq, input: m.input });
      break;
    case 'emote':
      toHost({ t: 'emote', playerId: id, emote: m.emote });
      break;
    case 'ready':
      toHost({ t: 'ready', playerId: id, ready: m.ready });
      break;
    case 'start-show':
      toHost({ t: 'start-show', playerId: id });
      break;
  }
}

const server = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end('mock server');
});
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws, req) => {
  const role = new URL(req.url ?? '', 'http://x').searchParams.get('role');
  if (role === 'host') {
    host = ws;
    console.log('host connected');
    ws.on('message', (data) => {
      const m = JSON.parse(String(data)) as HostToServer;
      counts[`host→ ${m.t}${m.t === 'broadcast' || m.t === 'to-player' ? `:${m.msg.t}` : ''}`] = (counts[`host→ ${m.t}${m.t === 'broadcast' || m.t === 'to-player' ? `:${m.msg.t}` : ''}`] ?? 0) + 1;
      if (m.t === 'host-hello') {
        toHost({ t: 'room', room: ROOM, joinUrl, players: [...phones.values()].map((p) => p.profile), presets: [] });
      } else if (m.t === 'broadcast') {
        for (const id of phones.keys()) toPhone(id, m.msg);
        if (m.msg.t === 'show') console.log(`show → ${m.msg.phase}${m.msg.round ? ` (${m.msg.round.title})` : ''}`);
      } else if (m.t === 'to-player') toPhone(m.playerId, m.msg);
      else if (m.t === 'kick') {
        phones.delete(m.playerId);
        toHost({ t: 'player-left', playerId: m.playerId });
      }
    });
    ws.on('close', () => {
      if (host === ws) host = null;
      console.log('host disconnected');
    });
  } else {
    let id: string | null = null;
    ws.on('message', (data) => {
      const m = JSON.parse(String(data)) as PhoneToServer;
      if (m.t === 'join') {
        const p = addPlayer(m.name, ws);
        id = p.id;
        toPhone(id, { t: 'welcome', you: p, resumeToken: id, isVip: phones.size === 1, presets: [] });
      } else if (id) onPhone(id, m);
    });
    ws.on('close', () => {
      if (!id) return;
      const p = phones.get(id);
      if (p) {
        p.profile = { ...p.profile, connected: false };
        toHost({ t: 'player-updated', player: p.profile });
      }
    });
  }
});

server.listen(PORT, () => console.log(`mock server :${PORT}, join URL ${joinUrl}, fake phones: ${FAKE}`));

// ---- fake phones (in-process, no sockets) ------------------------------------------------------------
const FAKE_NAMES = ['Mum', 'Dad', 'Grandma', 'Uncle Bob', 'Aunt Sue', 'Lily', 'Max', 'Noah', 'Ella', 'Leo', 'Ava', 'Finn'];
const fakes: { id: string; seq: number; t: number; input: InputState }[] = [];
for (let i = 0; i < FAKE; i++) {
  setTimeout(() => {
    const p = addPlayer(FAKE_NAMES[i % FAKE_NAMES.length], null);
    fakes.push({ id: p.id, seq: 0, t: Math.random() * 10, input: { moveX: 0, moveY: 0, jump: false, dive: false, grab: false } });
    if (i === 0) setTimeout(() => toHost({ t: 'ready', playerId: p.id, ready: true }), 800);
  }, 1000 + i * JOIN_EVERY * 1000);
}
if (START_AFTER >= 0) {
  setTimeout(() => {
    const vip = fakes[0];
    if (vip) {
      console.log('VIP presses start');
      toHost({ t: 'start-show', playerId: vip.id });
    }
  }, START_AFTER * 1000);
}
setInterval(() => {
  for (const f of fakes) {
    f.t += 0.05;
    // Mostly run "up" the course with some wobble; random jumps/dives.
    const a = Math.sin(f.t * 0.7) * 0.6;
    f.input = { moveX: Math.sin(a), moveY: Math.cos(a), jump: Math.sin(f.t * 3.1) > 0.85, dive: Math.random() < 0.01, grab: false };
    toHost({ t: 'input', playerId: f.id, seq: f.seq++, input: f.input });
  }
}, 50);
setInterval(() => {
  const summary = Object.entries(counts)
    .filter(([k]) => !k.startsWith('→phone'))
    .map(([k, v]) => `${k}=${v}`)
    .join('  ');
  if (summary) console.log(summary);
}, 10000);
