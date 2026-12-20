// STUB — the net agent replaces this with the real server (rooms, WS relay, avatar upload, static).
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 3000);
createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end('ok');
}).listen(PORT, () => console.log(`server on :${PORT}`));
