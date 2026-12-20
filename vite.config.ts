import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Dev: Vite on :5173 (LAN-exposed) proxies realtime + API traffic to the Node server on :3000.
// Prod: `npm run build` then `npm start` — the Node server serves dist/ itself on :3000.
// Ports are configurable so several agents/devs can run side by side:
//   PORT=3011 VITE_PORT=5181 npm run dev
const SERVER = `http://localhost:${process.env.PORT ?? 3000}`;

export default defineConfig({
  server: {
    host: true,
    port: Number(process.env.VITE_PORT ?? 5173),
    strictPort: true,
    proxy: {
      '/ws': { target: SERVER, ws: true },
      '/api': SERVER,
      '/avatars': SERVER,
      '/presets': SERVER,
    },
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        phone: resolve(import.meta.dirname, 'index.html'),
        tv: resolve(import.meta.dirname, 'tv.html'),
      },
    },
  },
});
