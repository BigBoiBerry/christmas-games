import { networkInterfaces } from 'node:os';

export function lanIp(interfaces = networkInterfaces()) {
  const candidates: { ip: string; priority: number }[] = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    if (/^(lo\d*$|docker|virbr|tailscale|br-|veth|tun|utun|wg|vmnet|vbox|zt)/i.test(name)) continue;
    for (const { address, internal, family } of entries ?? []) {
      if (internal || family !== 'IPv4' || /^(127|169\.254|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(address)) continue;
      const local = /^(10|172\.(1[6-9]|2\d|3[01])|192\.168)\./.test(address);
      const physical = /^(wl|en|eth|wi-fi)/i.test(name);
      candidates.push({ ip: address, priority: (local ? 2 : 0) + Number(physical) });
    }
  }
  return candidates.sort((a, b) => b.priority - a.priority)[0]?.ip ?? '127.0.0.1';
}

export function joinUrl(room?: string) {
  const { PORT = '3000', VITE_PORT = '5173', PUBLIC_URL, PUBLIC_PORT, NODE_ENV } = process.env;
  const port = PUBLIC_PORT || (NODE_ENV === 'production' ? PORT : VITE_PORT);
  const url = new URL(PUBLIC_URL || `http://${lanIp()}:${port}/`);
  if (room) url.searchParams.set('room', room);
  return url.href;
}

export function log(event: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), event, ...fields }));
}
