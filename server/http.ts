import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { WS_PATH } from '../shared/protocol';
import { log } from './network';
import type { Room } from './room';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.wasm': 'application/wasm',
  '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
};

async function file(res: ServerResponse, root: string, name: string, head: boolean) {
  const base = await realpath(root);
  const target = await realpath(path.resolve(base, name));
  if (!target.startsWith(base + path.sep)) return res.writeHead(404).end();
  const info = await stat(target);
  if (!info.isFile()) return res.writeHead(404).end();
  res.writeHead(200, {
    'content-type': types[path.extname(target).toLowerCase()] ?? 'application/octet-stream',
    'content-length': info.size, 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache',
  });
  if (head) return res.end();
  const stream = createReadStream(target);
  res.on('close', () => stream.destroy());
  stream.on('error', () => res.destroy()).pipe(res);
}

const maxBytes = 8 * 1024 * 1024;
function matchesImage(data: Buffer, type: string) {
  switch (type) {
    case 'image/jpeg': return data.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
    case 'image/png': return data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
    case 'image/webp': return data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP';
    default: return false;
  }
}

async function upload(req: IncomingMessage, res: ServerResponse, room: Room) {
  const player = room.authenticate(String(req.headers['x-player-id']), String(req.headers['x-resume-token']));
  const type = req.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? '';
  if (!player) return res.writeHead(401).end();
  if (Number(req.headers['content-length']) > maxBytes) return res.writeHead(413).end();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) {
      req.resume();
      return res.writeHead(413).end();
    }
    chunks.push(chunk);
  }
  const image = Buffer.concat(chunks);
  if (!matchesImage(image, type)) return res.writeHead(415).end();
  res.writeHead(202).end();
  void room.upload(player, image, type);
}

export function gameServer(room: Room, dataDir: string, dist?: string) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url!, 'http://localhost');
      const route = decodeURIComponent(url.pathname);
      if (req.method === 'POST' && route === '/api/avatar') return await upload(req, res, room);
      const head = req.method === 'HEAD';
      if (req.method !== 'GET' && !head) return res.writeHead(405).end();
      const asset = /^\/(avatars|presets)\/(.+)$/.exec(route);
      if (asset) return await file(res, path.join(dataDir, asset[1]), asset[2], head);
      if (dist) return await file(res, dist, route === '/' ? 'index.html' : route.slice(1), head);
      res.writeHead(404).end();
    } catch {
      if (!res.headersSent) res.writeHead(404);
      res.end();
    }
  });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const pending = new Set<WebSocket>();
  server.on('upgrade', (req, socket, head) => {
    let url;
    try { url = new URL(req.url!, 'http://localhost'); } catch { return socket.destroy(); }
    const role = url.searchParams.get('role');
    if (url.pathname !== WS_PATH || (role !== 'player' && role !== 'host')) return socket.destroy();
    sockets.handleUpgrade(req, socket, head, ws => {
      ws.on('pong', () => pending.delete(ws));
      ws.on('close', () => pending.delete(ws));
      room.attach(ws, role);
    });
  });
  const heartbeat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (pending.has(ws)) ws.terminate();
      else {
        pending.add(ws);
        ws.ping();
      }
    }
  }, 15_000).unref();
  server.on('close', () => clearInterval(heartbeat));
  server.on('error', err => log('server-error', { message: err.message }));
  return server;
}
