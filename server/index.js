import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from './app.js';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

// Optional direct HTTPS with post-quantum TLS (X25519MLKEM768 preferred). Behind a proxy or a
// hosting platform that terminates TLS, configure the group there instead (see SECURITY.md 6.3).
//   TLS_KEY_FILE / TLS_CERT_FILE  PEM files (npm run cert:local makes a localhost pair in certs/)
//   TLS_PQ_ONLY=1                 refuse clients that cannot do the hybrid post-quantum exchange
const tls = process.env.TLS_KEY_FILE && process.env.TLS_CERT_FILE
  ? { key: readFileSync(process.env.TLS_KEY_FILE), cert: readFileSync(process.env.TLS_CERT_FILE), pqOnly: process.env.TLS_PQ_ONLY === '1' }
  : null;
const port = Number(process.env.PORT || 3100);
const scheme = tls ? 'https' : 'http';
const server = await createServer({
  // Point DATA_DIR at a mounted persistent volume in production when one is configured.
  dataDir: resolve(process.env.DATA_DIR || join(projectRoot, 'data')),
  distDir: join(projectRoot, 'dist'),
  tls,
  ...(tls && !process.env.ALLOWED_ORIGINS ? { allowedOrigins: [`https://localhost:${port}`, `https://127.0.0.1:${port}`] } : {}),
});
// Localhost only by default, so a local run is not reachable from the rest of the network.
// Hosting platforms (render.yaml) set HOST=0.0.0.0.
const host = process.env.HOST || '127.0.0.1';
await server.listen(port, host);
console.log(`QuantumSafe Chat API + WebSocket relay listening on ${scheme}://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
if (tls) console.log(`TLS 1.3 key exchange: ${tls.pqOnly ? 'X25519MLKEM768 only' : 'X25519MLKEM768 preferred, X25519/P-256 fallback'}.`);
console.log('Research prototype: not independently audited. See SECURITY.md before handling real data.');
