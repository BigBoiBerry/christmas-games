// Host ⇄ server WebSocket link (role=host). Auto-reconnects; reports offline when unreachable.
import {
  WS_PATH,
  type HostToServer,
  type PlayerId,
  type ServerToHost,
  type ServerToPhone,
} from '../../../shared/protocol';

export type NetState = 'connecting' | 'online' | 'offline' | 'replaced' | 'room-required';

export interface NetHandlers {
  message(msg: ServerToHost): void;
  state(s: NetState): void;
}

const ROOM_KEY = 'xmas-games-room';

export class HostNet {
  state: NetState = 'connecting';
  room: string | null = null;
  private ws: WebSocket | null = null;
  private retry = 0;
  private timer: number | null = null;
  private closed = false;
  private everConnected = false;

  constructor(private h: NetHandlers) {
    const requested = new URL(location.href).searchParams.get('room')?.toUpperCase();
    if (requested && /^[A-Z]{4}$/.test(requested)) {
      this.room = requested;
      return;
    }
    try {
      this.room = sessionStorage.getItem(ROOM_KEY);
    } catch {
      this.room = null;
    }
  }

  connect() {
    if (this.closed) return;
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}?role=host`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    const openTimeout = window.setTimeout(() => {
      if (ws.readyState !== WebSocket.OPEN) ws.close();
    }, 2500);
    ws.onopen = () => {
      window.clearTimeout(openTimeout);
      this.send({ t: 'host-hello', room: this.room ?? undefined });
    };
    ws.onmessage = (ev) => {
      let msg: ServerToHost;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (msg.t === 'room') {
        this.room = msg.room;
        this.retry = 0;
        this.everConnected = true;
        this.setState('online');
        try {
          sessionStorage.setItem(ROOM_KEY, msg.room);
        } catch {
          /* ignore */
        }
      }
      this.h.message(msg);
    };
    ws.onclose = (event) => {
      window.clearTimeout(openTimeout);
      if (this.ws !== ws) return;
      this.ws = null;
      // A replacement TV must not enter a reconnect fight with the original tab.
      if (event.code === 4001) {
        this.closed = true;
        this.setState('replaced');
        return;
      }
      // A code-less TV may adopt the room once its previous host goes offline.
      if (event.code === 4004) this.setState('room-required');
      else this.setState(this.everConnected ? 'connecting' : 'offline');
      this.scheduleRetry();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  private scheduleRetry() {
    if (this.closed || this.timer !== null) return;
    const delay = Math.min(5000, 600 * 2 ** this.retry++);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.connect();
    }, delay);
  }

  private setState(s: NetState) {
    if (this.state === s) return;
    this.state = s;
    this.h.state(s);
  }

  send(msg: HostToServer) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  broadcast(msg: ServerToPhone) {
    this.send({ t: 'broadcast', msg });
  }

  toPlayer(playerId: PlayerId, msg: ServerToPhone) {
    this.send({ t: 'to-player', playerId, msg });
  }

  close() {
    this.closed = true;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.ws?.close();
  }
}
