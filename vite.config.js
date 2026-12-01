import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// LAN mode must use HTTPS because the app uses browser Web Crypto APIs.
// Create these files with mkcert; do not commit or share the private key.
const lanHttps = process.env.LAN_HTTPS === '1';
const https = lanHttps
  ? {
      key: readFileSync(resolve(process.env.LAN_TLS_KEY || 'certs/lan-key.pem')),
      cert: readFileSync(resolve(process.env.LAN_TLS_CERT || 'certs/lan-cert.pem')),
      // Same post-quantum TLS settings as the server (server/app.js PQ_TLS_GROUPS).
      minVersion: 'TLSv1.3',
      ecdhCurve: 'X25519MLKEM768:X25519:P-256',
    }
  : undefined;

export default defineConfig({
  plugins: [tailwindcss()],
  build: {
    // Never inline assets as data: URIs; the production CSP only allows same-origin fonts/scripts.
    assetsInlineLimit: 0,
  },
  server: {
    host: '0.0.0.0',
    https,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3100',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:3100',
        ws: true,
      },
    },
  },
});
