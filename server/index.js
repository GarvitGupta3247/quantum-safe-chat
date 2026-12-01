import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from './app.js';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const server = await createServer({
  // Point DATA_DIR at a mounted persistent volume in production when one is configured.
  dataDir: resolve(process.env.DATA_DIR || join(projectRoot, 'data')),
  distDir: join(projectRoot, 'dist'),
});
const port = Number(process.env.PORT || 3100);
// Localhost only by default, so a local run is not reachable from the rest of the network.
// Hosting platforms (render.yaml) set HOST=0.0.0.0.
const host = process.env.HOST || '127.0.0.1';
await server.listen(port, host);
console.log(`QuantumSafe Chat API + WebSocket relay listening on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
console.log('Research prototype: not independently audited. See SECURITY.md before handling real data.');
