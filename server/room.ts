import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { WebSocket } from 'ws';
import {
  MAX_PLAYERS, PLAYER_COLORS, type AvatarPreset, type AvatarRef, type HostToServer,
  type InputState, type PhoneToServer, type PlayerProfile, type ServerToHost, type ServerToPhone,
} from '../shared/protocol';
import type { AvatarGenerator } from './avatar/types';
import { joinUrl, log } from './network';

type Show = Extract<ServerToPhone, { t: 'show' }>;
type Status = Extract<ServerToPhone, { t: 'status' }>;
interface Player {
  profile: PlayerProfile;
  token: string;
  socket?: WebSocket;
  expiry?: NodeJS.Timeout;
  revision: number;
  show?: Show;
  status?: Status;
}

const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const newCode = () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('');

function send(socket: WebSocket | undefined, msg: ServerToHost | ServerToPhone) {
  if (socket?.readyState !== WebSocket.OPEN) return;
  if (socket.bufferedAmount > 1024 * 1024) return socket.terminate();
  try {
    socket.send(JSON.stringify(msg));
  } catch {
    log('invalid-outbound-frame', { type: msg.t });
  }
}

function error(socket: WebSocket, code: Extract<ServerToPhone, { t: 'error' }>['code'], message: string): undefined {
  send(socket, { t: 'error', code, message });
}

function clamp(input: InputState): InputState | undefined {
  if (!input || !Number.isFinite(input.moveX) || !Number.isFinite(input.moveY) ||
      typeof input.jump !== 'boolean' || typeof input.grab !== 'boolean' || typeof input.dive !== 'boolean') return;
  const { moveX, moveY, jump, dive, grab } = input;
  const length = Math.max(1, Math.hypot(moveX, moveY));
  return { moveX: moveX / length, moveY: moveY / length, jump, dive, grab };
}

// Only the game host controls the show. Identity, membership and credentials
// always originate here, even if a host accidentally broadcasts a welcome.
function validRelay(body: ServerToPhone) {
  switch (body?.t) {
    case 'show': {
      const round = body.round;
      return ['lobby', 'round-intro', 'countdown', 'playing', 'round-results', 'standings', 'final-podium'].includes(body.phase)
        && (body.endsAt === undefined || Number.isFinite(body.endsAt))
        && (round === undefined || (round && typeof round.id === 'string' && typeof round.title === 'string'
          && typeof round.tagline === 'string' && typeof round.howTo === 'string'
          && Number.isInteger(round.index) && Number.isInteger(round.total)));
    }
    case 'status': {
      const team = body.team;
      return ['playing', 'waiting', 'finished', 'spectating', 'eliminated'].includes(body.status)
        && (body.place === undefined || Number.isInteger(body.place))
        && (body.score === undefined || Number.isFinite(body.score))
        && (team === undefined || (team && typeof team.name === 'string' && typeof team.color === 'string'));
    }
    case 'haptic': return Array.isArray(body.pattern) && body.pattern.every(n => Number.isFinite(n) && n >= 0);
    case 'toast': return typeof body.text === 'string';
    case 'pong': return Number.isFinite(body.at);
    default: return false;
  }
}

export class Room {
  private code?: string;
  private host?: WebSocket;
  private players = new Map<string, Player>();
  private show?: Show;

  constructor(private presets: AvatarPreset[], private generator: AvatarGenerator) {}

  private get vip() {
    return [...this.players.values()].find(player => player.socket);
  }

  private broadcast(msg: ServerToPhone) {
    for (const player of this.players.values()) send(player.socket, msg);
  }

  private welcome(player?: Player) {
    if (!player?.socket) return;
    send(player.socket, { t: 'welcome', you: player.profile, resumeToken: player.token,
      isVip: player === this.vip, presets: this.presets });
    if (!this.host) send(player.socket, { t: 'host-gone' });
    else {
      if (player.show) send(player.socket, player.show);
      if (player.status) send(player.socket, player.status);
    }
  }

  private snapshot() {
    if (!this.code) return;
    send(this.host, { t: 'room', room: this.code, joinUrl: joinUrl(this.code),
      players: [...this.players.values()].map(p => p.profile), presets: this.presets });
  }

  private hello(socket: WebSocket, room?: string) {
    // A fresh TV that lost its room code (new tab, cleared session storage) may adopt the
    // existing room once its host is offline — same code, players and profiles, exactly as if
    // the old TV had reconnected. While the old host is still connected, or for a wrong
    // code, the host must ask for the room code as before.
    const adoptable = room === undefined && this.host?.readyState !== WebSocket.OPEN;
    if (this.code && room !== this.code && !adoptable) return socket.close(4004, 'Room code required');
    this.code ??= newCode();
    const previous = this.host;
    this.host = socket;
    if (previous && previous !== socket) previous.close(4001, 'Host reconnected');
    this.snapshot();
    for (const player of this.players.values()) this.welcome(player);
    log('host-online', { room: this.code, joinUrl: joinUrl(this.code) });
    if (process.env.NODE_ENV === 'production') console.log(`Join room ${this.code}  ${joinUrl(this.code)}`);
  }

  private join(socket: WebSocket, msg: Extract<PhoneToServer, { t: 'join' }>) {
    if (!this.code || msg.room !== this.code) return error(socket, 'room-not-found', 'Check the code on the TV.');
    const previousVip = this.vip;
    let player = [...this.players.values()].find(p => p.token === msg.resumeToken);
    const resumed = Boolean(player);
    if (player) {
      clearTimeout(player.expiry);
      player.socket?.close(4001, 'Connected on another device');
      player.profile.connected = true;
      player.socket = socket;
    } else {
      if (msg.resumeToken !== undefined) return error(socket, 'bad-request', 'Your spot expired. Join again.');
      const name = typeof msg.name === 'string' ? msg.name.trim().normalize() : '';
      if (!name || [...name].length > 16 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) {
        return error(socket, 'bad-request', 'Enter a name with 1–16 characters.');
      }
      const profiles = [...this.players.values()].map(p => p.profile);
      if (profiles.length >= MAX_PLAYERS) return error(socket, 'room-full', 'All 12 spots are taken.');
      if (profiles.some(p => p.name.toLowerCase() === name.toLowerCase())) {
        return error(socket, 'name-taken', 'That name is taken. Try another one.');
      }
      const colorIndex = PLAYER_COLORS.findIndex((_, i) => !profiles.some(p => p.colorIndex === i));
      const profile: PlayerProfile = { id: randomUUID(), name, colorIndex, color: PLAYER_COLORS[colorIndex],
        avatar: { status: 'none' }, connected: true };
      player = { profile, token: randomBytes(32).toString('hex'), socket, revision: 0, show: this.show };
      this.players.set(profile.id, player);
    }
    this.welcome(player);
    if (previousVip && previousVip !== this.vip) this.welcome(previousVip);
    send(this.host, { t: resumed ? 'player-updated' : 'player-joined', player: player.profile });
    log(resumed ? 'resumed' : 'joined', { id: player.profile.id, size: this.players.size });
    return player;
  }

  private disconnect(player: Player) {
    const wasVip = this.vip === player;
    player.socket = undefined;
    player.profile.connected = false;
    send(this.host, { t: 'player-updated', player: player.profile });
    if (wasVip) this.welcome(this.vip);
    player.expiry = setTimeout(() => this.remove(player), 300_000).unref();
    log('disconnected', { id: player.profile.id });
  }

  private remove(player: Player) {
    const wasVip = this.vip === player;
    const playerId = player.profile.id;
    clearTimeout(player.expiry);
    this.players.delete(playerId);
    player.revision++;
    player.socket?.close(4003, 'Removed from room');
    player.socket = undefined;
    send(this.host, { t: 'player-left', playerId });
    this.release(playerId);
    if (wasVip) this.welcome(this.vip);
    log('removed', { id: playerId });
  }

  private release(id: string) {
    const preset = this.presets.find(p => p.claimedBy === id);
    if (preset) {
      delete preset.claimedBy;
      this.broadcast({ t: 'presets', presets: this.presets });
      this.snapshot();
    }
  }

  private avatar(player: Player, avatar: AvatarRef) {
    player.profile.avatar = avatar;
    send(player.socket, { t: 'profile', you: player.profile });
    send(this.host, { t: 'player-updated', player: player.profile });
  }

  authenticate(id: string, token: string) {
    const player = this.players.get(id);
    return player && player.token === token ? player : undefined;
  }

  async upload(player: Player, image: Buffer, mimeType: string) {
    const { id: playerId, name } = player.profile;
    if (this.players.get(playerId) !== player) return;
    const revision = ++player.revision;
    this.release(playerId);
    const update = (avatar: AvatarRef) => {
      if (revision === player.revision) this.avatar(player, avatar);
    };
    update({ status: 'pending', message: 'Sending your selfie to the workshop…' });
    try {
      update(await this.generator.generate({ playerId, name, image, mimeType }, update));
    } catch {
      log('avatar-error', { playerId });
      update({ status: 'failed', message: 'The workshop hit a snag. Try another selfie.' });
    }
  }

  private fromPhone(player: Player, msg: PhoneToServer) {
    const playerId = player.profile.id;
    switch (msg.t) {
      case 'input': {
        const input = clamp(msg.input);
        if (input && Number.isSafeInteger(msg.seq) && msg.seq >= 0) {
          send(this.host, { t: 'input', playerId, seq: msg.seq, input });
        }
        break;
      }
      case 'emote':
        if (['wave', 'dance', 'laugh', 'cry'].includes(msg.emote)) send(this.host, { t: 'emote', playerId, emote: msg.emote });
        break;
      case 'ready':
        if (typeof msg.ready === 'boolean') send(this.host, { t: 'ready', playerId, ready: msg.ready });
        break;
      case 'start-show':
        if (this.vip === player && (!player.show || player.show.phase === 'lobby')) send(this.host, { t: 'start-show', playerId });
        break;
      case 'claim-preset': {
        const preset = this.presets.find(p => p.id === msg.presetId);
        if (!preset || preset.claimedBy || this.presets.some(p => p.claimedBy === playerId)) {
          return error(player.socket!, 'bad-request', 'That character is unavailable.');
        }
        player.revision++;
        preset.claimedBy = playerId;
        this.avatar(player, preset.avatar);
        this.broadcast({ t: 'presets', presets: this.presets });
        this.snapshot();
        break;
      }
    }
  }

  private fromHost(msg: HostToServer) {
    if (msg.t === 'kick') {
      const player = this.players.get(msg.playerId);
      if (player) this.remove(player);
      return;
    }
    if (msg.t !== 'broadcast' && msg.t !== 'to-player') return;
    const body = msg.msg;
    if (!validRelay(body)) return;
    if (msg.t === 'broadcast' && body.t === 'show') this.show = body;
    for (const player of this.players.values()) {
      if (msg.t === 'to-player' && player.profile.id !== msg.playerId) continue;
      if (body.t === 'show') {
        if (body.phase === 'lobby' || body.phase === 'round-intro' || (body.round && body.round.id !== player.show?.round?.id)) {
          player.status = undefined;
        }
        player.show = body;
      }
      if (body.t === 'status') player.status = body;
      send(player.socket, body);
    }
  }

  attach(socket: WebSocket, role: string) {
    let player: Player | undefined;
    socket.on('error', err => log('socket-error', { role, message: err.message }));
    socket.on('message', (raw, binary) => {
      if (binary || socket.readyState !== WebSocket.OPEN) return;
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || typeof msg.t !== 'string') return;
      if (role === 'host') {
        if (msg.t === 'host-hello') this.hello(socket, msg.room);
        else if (this.host === socket) this.fromHost(msg);
      } else if (msg.t === 'ping' && Number.isFinite(msg.at)) send(socket, { t: 'pong', at: msg.at });
      else if (!player && msg.t === 'join') player = this.join(socket, msg);
      else if (player?.socket === socket) this.fromPhone(player, msg);
    });
    socket.on('close', () => {
      if (socket === this.host) {
        this.host = undefined;
        this.broadcast({ t: 'host-gone' });
        log('host-offline');
      }
      if (player?.socket === socket) this.disconnect(player);
    });
  }
}
