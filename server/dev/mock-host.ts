// PORT=3011 npx tsx server/dev/mock-host.ts [--room CODE] [--auto]
import { WebSocket } from 'ws';
import { WS_PATH, type HostToServer, type RoundInfo, type ServerToHost, type ServerToPhone, type ShowPhase } from '../../shared/protocol';

const roomArg = process.argv.indexOf('--room');
const socket = new WebSocket(`ws://localhost:${process.env.PORT ?? 3000}${WS_PATH}?role=host`);
const send = (msg: HostToServer) => socket.send(JSON.stringify(msg));
const tell = (playerId: string, msg: ServerToPhone) => send({ t: 'to-player', playerId, msg });
const round: RoundInfo = {
  id: 'snowball-slope', title: 'Snowball Slope', kind: 'race', index: 1, total: 5,
  tagline: 'An uphill dash through the snow!', howTo: 'Dodge the snowballs and jump over candy canes. Race to the flag!',
};
const roster = new Set<string>();
let phase: ShowPhase = 'lobby';
let started = false;
function show(next: ShowPhase, seconds?: number) {
  phase = next;
  console.log('Phase', phase);
  send({ t: 'broadcast', msg: { t: 'show', phase, round: phase === 'lobby' ? undefined : round,
    endsAt: seconds ? Date.now() + seconds * 1000 : undefined } });
}

function start() {
  if (started) return;
  started = true;
  show('round-intro');
  setTimeout(() => show('countdown', 3), 6000);
  setTimeout(() => {
    show('playing');
    let index = 0;
    for (const id of roster) {
      const team = index++ % 2 ? { id: 1, name: 'Snowflakes', color: '#3a86ff' } : { id: 2, name: 'Berries', color: '#e63946' };
      tell(id, { t: 'status', status: 'playing', team });
      tell(id, { t: 'haptic', pattern: [45, 60, 45] });
    }
  }, 9000);
  setTimeout(() => {
    let place = 0;
    for (const id of roster) {
      place++;
      tell(id, { t: 'status', status: place % 2 ? 'finished' : 'eliminated', place, score: 13 - place });
    }
  }, 24000);
  setTimeout(() => show('round-results'), 28000);
  setTimeout(() => show('standings'), 32000);
  setTimeout(() => show('final-podium'), 36000);
  setTimeout(() => { started = false; show('lobby'); }, 42000);
}

socket.on('open', () => send({ t: 'host-hello', room: roomArg < 0 ? undefined : process.argv[roomArg + 1] }));
socket.on('message', data => {
  const msg: ServerToHost = JSON.parse(data.toString());
  switch (msg.t) {
    case 'room':
      console.log('Join', msg.joinUrl);
      for (const p of msg.players) roster.add(p.id);
      if (!started) show('lobby');
      if (process.argv.includes('--auto') && !started) setTimeout(start, 4000);
      break;
    case 'player-joined':
      roster.add(msg.player.id);
      console.log('Joined', msg.player.name);
      break;
    case 'player-left': roster.delete(msg.playerId); break;
    case 'start-show': start(); break;
    case 'input':
      // Echo sequence numbers so fake phones can measure the full round trip.
      tell(msg.playerId, { t: 'pong', at: msg.seq });
      break;
    case 'emote': tell(msg.playerId, { t: 'toast', text: 'Emote sent!' }); break;
  }
});
socket.on('error', err => console.error(err.message));
socket.on('close', (code, reason) => {
  console.log('Host closed', code, reason.toString());
  process.exit(code === 1000 ? 0 : 1);
});
