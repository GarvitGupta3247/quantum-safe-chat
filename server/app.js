import express from 'express';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { rename, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import * as opaque from '@serenity-kit/opaque';
import { WebSocketServer, WebSocket } from 'ws';
import { fromBase64Url } from '../src/protocol/bytes.js';
import { validatePacket } from '../src/protocol/envelope.js';
import {
  validOneTimePrekey, validUsername, verifyIdentityBundle, verifySignedPrekey,
} from '../src/protocol/identity.js';

// Server role: OPAQUE authentication, encrypted-vault storage, public identity/prekey directory, and a
// store-and-forward relay for signed, end-to-end encrypted envelopes. The server never receives
// passwords, OPAQUE export keys, vault keys, private keys or plaintext.

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const FRESH_AUTH_MS = 5 * 60 * 1000;
const LOGIN_STATE_TTL_MS = 60 * 1000;
const QUEUE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_QUEUE_PER_RECIPIENT = 1000;
const MAX_OPKS = 100;
const MAX_PQOPKS = 50;
const MAX_VAULT_CT_CHARS = 8 * 1024 * 1024;
const MAX_PACKET_BYTES = 64 * 1024;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_PER_DEVICE = 10;
const LOGIN_PER_ACCOUNT_IP = 10;
const LOGIN_PER_ACCOUNT_UNTRUSTED = 30;
const MAX_DEVICES = 10;
const DEVICE_TTL_S = 180 * 24 * 60 * 60;
const REGISTRATION_TTL_MS = 5 * 60 * 1000;
const OPAQUE_RECORD_BYTES = 192; // ristretto255 registration record (public key, masking key, envelope)
const MAX_NEW_VAULT_CT_CHARS = 2 * 1024 * 1024; // a fresh vault is ~100 KB
const PREKEY_LOW_OPKS = 10;
const PREKEY_LOW_PQOPKS = 5;
const SPK_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PENDING_OUT = 50; // contact requests one account can have waiting
const MAX_PENDING_IN = 200; // contact requests one account can be sent before answering
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const B64URL = /^[A-Za-z0-9_-]+$/;
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'", // WebAssembly: OPAQUE/Argon2id client, ML-KEM and ML-DSA engines
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// Post-quantum TLS. Application-level ML-KEM protects message contents, but TLS still carries the
// session cookie, metadata, vault ciphertext and the app's own code; a recording attacker who can
// later break X25519/P-256 could open all of that. X25519MLKEM768 is the hybrid key exchange from
// the IETF TLS working group's draft-ietf-tls-ecdhe-mlkem, already the default in current Chrome,
// Firefox and Cloudflare; it needs OpenSSL >= 3.5 (Node >= 24 bundles it). Listed first, so every
// client that supports it gets it; X25519 and P-256 remain as classical fallbacks unless
// `pqOnly` is set. TLS 1.3 only.
export const PQ_TLS_GROUPS = 'X25519MLKEM768:X25519:P-256';
export const PQ_ONLY_TLS_GROUPS = 'X25519MLKEM768';

export function tlsServerOptions({ key, cert, pqOnly = false }) {
  if (!key || !cert) throw new Error('TLS needs both a private key and a certificate.');
  return { key, cert, minVersion: 'TLSv1.3', ecdhCurve: pqOnly ? PQ_ONLY_TLS_GROUPS : PQ_TLS_GROUPS };
}

function emptyStore() {
  return { format: 4, users: Object.create(null), queue: [], accepted: Object.create(null), links: Object.create(null) };
}

// Contact links: one entry per pair of accounts, keyed by both names in sorted order ('|' cannot
// occur in a username). { a, b, state: 'pending' | 'accepted', from: requester, at }. Only names
// and a time: no keys, no message content.
export const pairKey = (x, y) => (x < y ? `${x}|${y}` : `${y}|${x}`);

function validLink(key, link, users) {
  if (!link || typeof link !== 'object') return false;
  const { a, b, state, from, at } = link;
  if (!validUsername(a) || !validUsername(b) || !(a < b) || key !== pairKey(a, b)) return false;
  if (!users[a] || !users[b] || !Number.isSafeInteger(at)) return false;
  if (state === 'accepted') return true;
  return state === 'pending' && (from === a || from === b);
}

// Format 4 keeps each encrypted vault blob in its own file (vaults/<user>.v<version>.json) so a
// message or vault write no longer re-serialises every user's vault. In memory the layout is the
// same as format 3: store.users[name].vault = { version, wrappedDek, blob }.
const vaultFileName = (username, version) => `${username}.v${version}.json`;

// Reads a format 3 or 4 store into the in-memory layout. Stores from before v0.6 (password hashes,
// server-side history) are no longer read: the server refuses to start rather than guess.
export function parseStoreObject(parsed) {
  const store = emptyStore();
  if (parsed?.format === 3 || parsed?.format === 4) {
    for (const [name, user] of Object.entries(parsed.users ?? {})) {
      // Usernames become file names below, so never trust them from disk.
      if (validUsername(name) && user && typeof user === 'object') store.users[name] = user;
    }
    store.queue = Array.isArray(parsed.queue) ? parsed.queue : [];
    for (const [key, value] of Object.entries(parsed.accepted ?? {})) {
      // Anything in the file is durable, so a write-in-progress marker is dropped.
      if (typeof value?.digest === 'string' && Number.isSafeInteger(value.at)) store.accepted[key] = { digest: value.digest, at: value.at };
    }
    for (const [key, link] of Object.entries(parsed.links ?? {})) {
      if (validLink(key, link, store.users)) store.links[key] = { a: link.a, b: link.b, state: link.state, from: link.state === 'pending' ? link.from : null, at: link.at };
    }
    return store;
  }
  throw new Error('This data file is from a version before 0.6, which is no longer supported. Move store.json aside to start with an empty server.');
}

export function parseTrustProxy(value) {
  if (value === undefined || value === '' || value === 'false' || value === '0') return 0;
  const hops = Number(value);
  if (!Number.isSafeInteger(hops) || hops < 0 || hops > 10) throw new Error('TRUST_PROXY must be the number of trusted proxy hops (0-10).');
  return hops;
}

// Loads store.json plus the vault files it references into the in-memory layout. Exported so tests
// can model an attacker who copies the whole data directory.
export function readStoreFromDisk(dataDir) {
  const dataFile = join(dataDir, 'store.json');
  if (!existsSync(dataFile)) return { store: emptyStore(), existed: false };
  let parsed;
  try { parsed = JSON.parse(readFileSync(dataFile, 'utf8')); } catch {
    throw new Error(`Could not read ${dataFile}. Back up or remove the invalid file before restarting.`);
  }
  const store = parseStoreObject(parsed);
  for (const [name, user] of Object.entries(store.users)) {
    if (!user.vault || user.vault.blob) continue; // no vault yet, or format 3 (blob inline)
    const file = join(dataDir, 'vaults', vaultFileName(name, user.vault.version));
    try {
      user.vault = { ...user.vault, blob: JSON.parse(readFileSync(file, 'utf8')).blob };
    } catch {
      throw new Error(`Vault file ${file} is missing or unreadable.`);
    }
  }
  return { store, existed: true };
}

export async function createServer({
  dataDir = resolve(process.env.DATA_DIR || 'data'),
  opaqueServerSetup = process.env.OPAQUE_SERVER_SETUP,
  allowedOrigins = [
    ...(process.env.ALLOWED_ORIGINS || 'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:3100,http://localhost:3100').split(','),
    // Render sets this to the service's public https:// URL automatically.
    ...(process.env.RENDER_EXTERNAL_URL ? [process.env.RENDER_EXTERNAL_URL] : []),
  ],
  production = process.env.NODE_ENV === 'production',
  // Number of reverse proxies in front of the server. 0 (the default) ignores X-Forwarded-For, which
  // a client could otherwise forge to dodge per-IP limits. Set it only when a proxy is guaranteed.
  trustProxy = parseTrustProxy(process.env.TRUST_PROXY),
  sessionTtlMs = SESSION_TTL_MS,
  distDir = null,
  log = console,
  // { key, cert, pqOnly } to serve HTTPS/WSS directly with post-quantum TLS (see tlsServerOptions).
  tls = null,
} = {}) {
  const secureTransport = Boolean(tls);
  await opaque.ready;
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const vaultDir = join(dataDir, 'vaults');
  mkdirSync(vaultDir, { recursive: true, mode: 0o700 });
  const dataFile = join(dataDir, 'store.json');

  // ----- Persistence -------------------------------------------------------------------------
  const loaded = readStoreFromDisk(dataDir);
  let store = loaded.store;

  // Asynchronous, coalesced writes. Every caller awaits a flush that started after its mutation, so
  // a response is only sent once the change is on disk, but bursts of changes share one write.
  // Commit order: new vault blob files first, then store.json (the commit point, which names the
  // vault version), then obsolete blob files are deleted. A crash at any step leaves a consistent
  // store; at worst an orphaned blob file.
  const writtenVaults = new Map(); // username -> vault version whose blob file is committed
  if (loaded.existed) {
    for (const [name, user] of Object.entries(store.users)) {
      if (user.vault && existsSync(join(vaultDir, vaultFileName(name, user.vault.version)))) writtenVaults.set(name, user.vault.version);
    }
  }
  let flushing = null;
  let dirty = false;
  let waiters = [];

  async function atomicWrite(file, text) {
    const temp = `${file}.tmp`;
    await writeFile(temp, text, { mode: 0o600 });
    await rename(temp, file);
  }

  async function writeOnce() {
    // Snapshot everything synchronously, so store.json only names vault versions whose blobs are
    // written below even if requests change the store while this write is in progress.
    const pending = [];
    const users = {};
    for (const [name, user] of Object.entries(store.users)) {
      if (!user.vault) { users[name] = user; continue; }
      users[name] = { ...user, vault: { version: user.vault.version, wrappedDek: user.vault.wrappedDek } };
      if (writtenVaults.get(name) !== user.vault.version) pending.push([name, user.vault.version, user.vault.blob]);
    }
    const storeText = JSON.stringify({ ...store, format: 4, users });
    for (const [name, version, blob] of pending) {
      await atomicWrite(join(vaultDir, vaultFileName(name, version)), JSON.stringify({ blob }));
    }
    await atomicWrite(dataFile, storeText);
    for (const [name, version] of pending) {
      const previous = writtenVaults.get(name);
      writtenVaults.set(name, version);
      if (previous !== undefined && previous !== version) await unlink(join(vaultDir, vaultFileName(name, previous))).catch(() => {});
    }
  }

  async function flushLoop() {
    while (dirty) {
      dirty = false;
      const batch = waiters;
      waiters = [];
      try {
        await writeOnce();
        for (const waiter of batch) waiter.resolve();
      } catch (error) {
        for (const waiter of batch) waiter.reject(error);
      }
    }
    flushing = null;
  }

  function persist() {
    return new Promise((resolvePersist, rejectPersist) => {
      waiters.push({ resolve: resolvePersist, reject: rejectPersist });
      dirty = true;
      flushing ??= flushLoop();
    });
  }
  await persist();

  // The OPAQUE server setup holds the OPRF seed and server AKE key. Anyone holding it AND the store
  // can mount an offline guessing attack (Argon2id per guess), so keep it outside the data volume
  // via OPAQUE_SERVER_SETUP in production.
  let serverSetup = opaqueServerSetup;
  const setupFile = join(dataDir, 'opaque-server-setup.txt');
  if (!serverSetup) {
    if (existsSync(setupFile)) {
      serverSetup = readFileSync(setupFile, 'utf8').trim();
    } else {
      serverSetup = opaque.server.createSetup();
      writeFileSync(setupFile, serverSetup, { mode: 0o600 });
    }
  }

  // ----- In-memory state ----------------------------------------------------------------------
  const sessions = new Map();
  const loginStates = new Map();
  const pendingRegistrations = new Map();
  const socketsByUser = new Map();
  const counters = new Map();
  const origins = new Set(allowedOrigins.map((origin) => origin.trim()).filter(Boolean));

  function rateLimited(bucket, key, max, windowMs) {
    const id = `${bucket}:${key}`;
    const now = Date.now();
    let entry = counters.get(id);
    if (!entry || now - entry.start >= windowMs) entry = { start: now, count: 0 };
    entry.count += 1;
    counters.set(id, entry);
    if (counters.size > 20_000) {
      for (const [k, v] of counters) if (now - v.start > 60 * 60 * 1000) counters.delete(k);
    }
    return entry.count > max;
  }
  function resetLimit(bucket, key) {
    counters.delete(`${bucket}:${key}`);
  }

  function parseCookies(header = '') {
    const cookies = {};
    for (const item of header.split(';')) {
      const separator = item.indexOf('=');
      if (separator > 0) {
        try { cookies[item.slice(0, separator).trim()] = decodeURIComponent(item.slice(separator + 1).trim()); } catch { /* ignore */ }
      }
    }
    return cookies;
  }

  function sessionFor(req) {
    const token = parseCookies(req.headers.cookie).qsc_session;
    if (!token) return null;
    const session = sessions.get(token);
    if (!session || session.expiresAt <= Date.now() || !store.users[session.username]?.opaqueRecord) {
      sessions.delete(token);
      return null;
    }
    return { token, ...session };
  }

  function cookie(res, token, maxAgeSeconds) {
    const secure = production || secureTransport ? '; Secure' : '';
    res.append('Set-Cookie', `qsc_session=${encodeURIComponent(token)}; Max-Age=${maxAgeSeconds}; Path=/; HttpOnly; SameSite=Strict${secure}`);
  }

  // ----- Login throttling without account lockout ----------------------------------------------
  // With OPAQUE a wrong password is detected by the client, so the server can only count login
  // *starts*. Counting them per account alone let anyone lock a user out. Instead, a browser that
  // has logged in to an account gets a random device cookie (stored server-side as a hash) and is
  // throttled in its own bucket, which an attacker without that cookie cannot exhaust. Unknown
  // browsers are throttled per (account, IP) and, across all IPs, per account.
  const hashToken = (token) => createHash('sha256').update(token).digest('hex');

  function trustedDevice(req, username) {
    const token = parseCookies(req.headers.cookie).qsc_device;
    if (typeof token !== 'string' || !token) return null;
    const hash = hashToken(token);
    return store.users[username]?.devices?.includes(hash) ? hash : null;
  }

  function loginThrottled(req, username) {
    const ip = clientIp(req);
    if (rateLimited('login-ip', ip, 60, LOGIN_WINDOW_MS)) return true;
    const device = trustedDevice(req, username);
    if (device) return rateLimited('login-device', `${username}:${device}`, LOGIN_PER_DEVICE, LOGIN_WINDOW_MS);
    return rateLimited('login-user-ip', `${username}:${ip}`, LOGIN_PER_ACCOUNT_IP, LOGIN_WINDOW_MS)
      || rateLimited('login-user', username, LOGIN_PER_ACCOUNT_UNTRUSTED, LOGIN_WINDOW_MS);
  }

  function loginSucceeded(req, res, username) {
    const user = store.users[username];
    const device = trustedDevice(req, username);
    if (device) {
      resetLimit('login-device', `${username}:${device}`);
      return false;
    }
    resetLimit('login-user-ip', `${username}:${clientIp(req)}`);
    const token = randomBytes(32).toString('base64url');
    user.devices = [...(user.devices ?? []), hashToken(token)].slice(-MAX_DEVICES);
    const secure = production || secureTransport ? '; Secure' : '';
    res.append('Set-Cookie', `qsc_device=${token}; Max-Age=${DEVICE_TTL_S}; Path=/api/auth; HttpOnly; SameSite=Strict${secure}`);
    return true; // caller persists the new device hash
  }

  function closeSockets(username, predicate = () => true, code = 4001, reason = 'Signed in elsewhere') {
    for (const socket of socketsByUser.get(username) ?? []) {
      if (predicate(socket)) socket.close(code, reason);
    }
  }

  // One active device per account: a new login revokes every other session for that user. This
  // prevents two clients from forking the shared ratchet/vault state.
  function startSession(username, res) {
    const now = Date.now();
    for (const [token, session] of sessions) {
      if (session.expiresAt <= now || session.username === username) sessions.delete(token);
    }
    closeSockets(username);
    const token = randomBytes(32).toString('base64url');
    sessions.set(token, { username, expiresAt: now + sessionTtlMs, authAt: now });
    cookie(res, token, Math.ceil(sessionTtlMs / 1000));
  }

  const app = express();
  app.set('trust proxy', trustProxy);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    if (production) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      // CSRF defence in depth (cookies are already SameSite=Strict): JSON only, allowed origins only.
      if (!req.is('application/json')) return res.status(415).json({ error: 'Expected application/json.' });
      const origin = req.headers.origin;
      if (origin && !origins.has(origin)) return res.status(403).json({ error: 'Origin not allowed.' });
    }
    next();
  });
  const smallJson = express.json({ limit: '256kb' });
  const largeJson = express.json({ limit: '12mb' });

  function requireUser(req, res, next) {
    const session = sessionFor(req);
    if (!session) return res.status(401).json({ error: 'Please log in first.' });
    req.username = session.username;
    req.session = session;
    next();
  }

  function requireFreshAuth(req, res, next) {
    if (Date.now() - req.session.authAt > FRESH_AUTH_MS) return res.status(401).json({ error: 'Please confirm your current password again.' });
    next();
  }

  const clientIp = (req) => req.ip || req.socket?.remoteAddress || 'unknown';
  const str = (value, max, pattern) => typeof value === 'string' && value.length > 0 && value.length <= max && (!pattern || pattern.test(value));
  const normalUser = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

  function validVaultBlob(blob) {
    return blob && typeof blob === 'object' && str(blob.iv, 16, B64) && str(blob.ct, MAX_VAULT_CT_CHARS, B64);
  }
  function validWrappedDek(wrapped) {
    return wrapped && typeof wrapped === 'object' && str(wrapped.iv, 16, B64) && str(wrapped.ct, 64, B64);
  }

  async function validatePrekeyUpload(upload, identity, { requireSigned }) {
    if (!upload || typeof upload !== 'object') return 'Missing prekeys.';
    if (requireSigned && (!upload.spk || !upload.pqspk)) return 'Signed prekeys are required.';
    if (upload.spk && !await verifySignedPrekey(upload.spk, identity, 'spk')) return 'Invalid signed prekey.';
    if (upload.pqspk && !await verifySignedPrekey(upload.pqspk, identity, 'pqspk')) return 'Invalid ML-KEM last-resort prekey.';
    const opks = upload.opks ?? [];
    const pqopks = upload.pqopks ?? [];
    if (!Array.isArray(opks) || !Array.isArray(pqopks) || opks.length > MAX_OPKS || pqopks.length > MAX_PQOPKS) return 'Too many prekeys.';
    if (!opks.every(validOneTimePrekey)) return 'Invalid one-time prekey.';
    // Await every check: `.every()` on promises would treat each pending check as true.
    const pqopkChecks = await Promise.all(pqopks.map((record) => verifySignedPrekey(record, identity, 'pqopk')));
    if (!pqopkChecks.every((valid) => valid === true)) return 'Invalid ML-KEM one-time prekey.';
    return null;
  }

  function applyPrekeys(user, upload) {
    user.prekeys ??= { spk: null, pqspk: null, opks: [], pqopks: [] };
    if (upload.spk) user.prekeys.spk = upload.spk;
    if (upload.pqspk) user.prekeys.pqspk = upload.pqspk;
    const opkIds = new Set(user.prekeys.opks.map((record) => record.id));
    const pqIds = new Set(user.prekeys.pqopks.map((record) => record.id));
    user.prekeys.opks.push(...(upload.opks ?? []).filter((record) => !opkIds.has(record.id)).map(({ id, pub }) => ({ id, pub })));
    user.prekeys.pqopks.push(...(upload.pqopks ?? []).filter((record) => !pqIds.has(record.id)));
    user.prekeys.opks = user.prekeys.opks.slice(-MAX_OPKS);
    user.prekeys.pqopks = user.prekeys.pqopks.slice(-MAX_PQOPKS);
  }

  async function persistOr500(res, rollback) {
    try { await persist(); return true; } catch {
      rollback?.();
      res.status(500).json({ error: 'Could not save data.' });
      return false;
    }
  }

  // Background writes whose failure is retried by the next write (queue acks, prekey consumption).
  function persistLater() {
    persist().catch((error) => log.error(`Could not save data: ${error?.code ?? 'error'}`));
  }

  function validOpaqueRecord(record) {
    if (!str(record, 512, B64URL)) return false;
    try { return fromBase64Url(record).length === OPAQUE_RECORD_BYTES; } catch { return false; }
  }

  function prekeysNeedAttention(user) {
    const p = user?.prekeys;
    if (!p) return false;
    return p.opks.length < PREKEY_LOW_OPKS || p.pqopks.length < PREKEY_LOW_PQOPKS
      || !p.spk?.createdAt || Date.now() - p.spk.createdAt > SPK_MAX_AGE_MS;
  }

  // ----- Routes ------------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => res.json({ ok: true, protocol: 'qsc-v1: OPAQUE + PQXDH(X25519, ML-KEM-768) + Double Ratchet + Ed25519/ML-DSA-65' }));

  app.post('/api/auth/register/start', smallJson, (req, res) => {
    if (rateLimited('register', clientIp(req), 20, 15 * 60 * 1000)) return res.status(429).json({ error: 'Too many registration attempts.' });
    const username = normalUser(req.body?.username);
    const { registrationRequest } = req.body ?? {};
    if (!validUsername(username)) return res.status(400).json({ error: 'Username must be 3–24 characters: letters, numbers, _ or -.' });
    if (!str(registrationRequest, 512, B64URL)) return res.status(400).json({ error: 'Invalid registration request.' });
    if (store.users[username]) return res.status(409).json({ error: 'That username is already registered.' });
    let registrationResponse;
    try {
      ({ registrationResponse } = opaque.server.createRegistrationResponse({ serverSetup, userIdentifier: username, registrationRequest }));
    } catch {
      return res.status(400).json({ error: 'Invalid registration request.' });
    }
    // register/finish is only accepted with this single-use ticket, so the per-IP limit above
    // bounds account creation (previously finish could be called directly, without any limit).
    const now = Date.now();
    for (const [id, entry] of pendingRegistrations) if (entry.expiresAt <= now) pendingRegistrations.delete(id);
    if (pendingRegistrations.size > 10_000) return res.status(503).json({ error: 'Server busy.' });
    const registrationId = randomBytes(24).toString('base64url');
    pendingRegistrations.set(registrationId, { username, expiresAt: now + REGISTRATION_TTL_MS });
    res.json({ registrationResponse, registrationId });
  });

  app.post('/api/auth/register/finish', largeJson, async (req, res) => {
    const username = normalUser(req.body?.username);
    const { registrationRecord, registrationId, identity, prekeys, vault } = req.body ?? {};
    if (!validUsername(username)) return res.status(400).json({ error: 'Invalid username.' });
    let identityFp;
    try { identityFp = await verifyIdentityBundle(identity, username); } catch {
      return res.status(400).json({ error: 'Invalid identity bundle.' });
    }
    const prekeyError = await validatePrekeyUpload(prekeys, identity, { requireSigned: true });
    if (prekeyError) return res.status(400).json({ error: prekeyError });
    if (!vault || !validWrappedDek(vault.wrappedDek) || !validVaultBlob(vault.blob)) return res.status(400).json({ error: 'Invalid encrypted vault.' });
    if (!validOpaqueRecord(registrationRecord)) return res.status(400).json({ error: 'Invalid registration record.' });
    const ticket = typeof registrationId === 'string' ? pendingRegistrations.get(registrationId) : null;
    if (!ticket || ticket.username !== username || ticket.expiresAt <= Date.now()) {
      return res.status(400).json({ error: 'Registration expired or was not started. Please try again.' });
    }
    pendingRegistrations.delete(registrationId);

    if (vault.blob.ct.length > MAX_NEW_VAULT_CT_CHARS) return res.status(413).json({ error: 'Encrypted vault is too large.' });
    if (store.users[username]) return res.status(409).json({ error: 'That username is already registered.' });
    const user = {
      createdAt: new Date().toISOString(),
      opaqueRecord: registrationRecord,
      identity, identityFp,
      prekeys: null,
      vault: { version: 1, wrappedDek: vault.wrappedDek, blob: vault.blob },
    };
    applyPrekeys(user, prekeys);
    store.users[username] = user;
    loginSucceeded(req, res, username); // this browser becomes a trusted device for the account
    if (!await persistOr500(res, () => { delete store.users[username]; })) return;
    startSession(username, res);
    res.status(201).json({ username, identityFp, vaultVersion: 1 });
  });

  app.post('/api/auth/login/start', smallJson, (req, res) => {
    const username = normalUser(req.body?.username);
    const { startLoginRequest } = req.body ?? {};
    // Online-guessing throttles (see loginThrottled): per IP, per trusted device, per account.
    if (loginThrottled(req, username)) {
      res.setHeader('Retry-After', '900');
      return res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes.' });
    }
    if (!validUsername(username) || !str(startLoginRequest, 512, B64URL)) return res.status(400).json({ error: 'Invalid login request.' });
    // Unknown users get a simulated response, so login does not reveal which
    // usernames exist (registration still does; that is an accepted limitation of open signup).
    const registrationRecord = store.users[username]?.opaqueRecord ?? null;
    try {
      const { serverLoginState, loginResponse } = opaque.server.startLogin({ serverSetup, userIdentifier: username, registrationRecord, startLoginRequest });
      const loginId = randomBytes(24).toString('base64url');
      const now = Date.now();
      for (const [id, state] of loginStates) if (state.expiresAt <= now) loginStates.delete(id);
      if (loginStates.size > 10_000) return res.status(503).json({ error: 'Server busy.' });
      loginStates.set(loginId, { username, serverLoginState, expiresAt: now + LOGIN_STATE_TTL_MS, real: Boolean(registrationRecord) });
      res.json({ loginId, loginResponse });
    } catch {
      res.status(400).json({ error: 'Invalid login request.' });
    }
  });

  app.post('/api/auth/login/finish', smallJson, async (req, res) => {
    const { loginId, finishLoginRequest } = req.body ?? {};
    const state = typeof loginId === 'string' ? loginStates.get(loginId) : null;
    if (state) loginStates.delete(loginId);
    if (!state || state.expiresAt <= Date.now() || !state.real || !str(finishLoginRequest, 512, B64URL)) {
      return res.status(401).json({ error: 'Incorrect username or password.' });
    }
    try {
      opaque.server.finishLogin({ finishLoginRequest, serverLoginState: state.serverLoginState });
    } catch {
      return res.status(401).json({ error: 'Incorrect username or password.' });
    }
    if (loginSucceeded(req, res, state.username) && !await persistOr500(res)) return;
    startSession(state.username, res);
    const user = store.users[state.username];
    res.json({ username: state.username, identityFp: user.identityFp, vault: user.vault });
  });

  app.post('/api/auth/logout', (req, res) => {
    const session = sessionFor(req);
    if (session) {
      sessions.delete(session.token);
      closeSockets(session.username, (socket) => socket.sessionToken === session.token, 1000, 'Logged out');
    }
    cookie(res, '', 0);
    res.json({ ok: true });
  });

  app.post('/api/auth/password/start', smallJson, requireUser, requireFreshAuth, (req, res) => {
    const { registrationRequest } = req.body ?? {};
    if (!str(registrationRequest, 512, B64URL)) return res.status(400).json({ error: 'Invalid registration request.' });
    try {
      const { registrationResponse } = opaque.server.createRegistrationResponse({ serverSetup, userIdentifier: req.username, registrationRequest });
      res.json({ registrationResponse });
    } catch {
      res.status(400).json({ error: 'Invalid registration request.' });
    }
  });

  app.post('/api/auth/password/finish', largeJson, requireUser, requireFreshAuth, async (req, res) => {
    const { registrationRecord, wrappedDek, blob, expectedVersion } = req.body ?? {};
    const user = store.users[req.username];
    if (!validOpaqueRecord(registrationRecord) || !validWrappedDek(wrappedDek) || !validVaultBlob(blob)) return res.status(400).json({ error: 'Invalid password change.' });
    if (expectedVersion !== user.vault.version) return res.status(409).json({ error: 'Vault changed; reload before changing the password.', version: user.vault.version });
    const previous = { record: user.opaqueRecord, vault: user.vault };
    user.opaqueRecord = registrationRecord;
    user.vault = { version: expectedVersion + 1, wrappedDek, blob };
    if (!await persistOr500(res, () => { user.opaqueRecord = previous.record; user.vault = previous.vault; })) return;
    startSession(req.username, res); // revokes every other session for this account
    res.json({ ok: true, vaultVersion: user.vault.version });
  });

  // Lets a reloaded page pre-fill the username; reveals nothing beyond the caller's own cookie.
  app.get('/api/session', (req, res) => {
    res.json({ username: sessionFor(req)?.username ?? null });
  });

  app.get('/api/me', requireUser, (req, res) => {
    const user = store.users[req.username];
    res.json({
      username: req.username,
      identityFp: user.identityFp,
      prekeys: {
        opks: user.prekeys?.opks.length ?? 0,
        pqopks: user.prekeys?.pqopks.length ?? 0,
        spkCreatedAt: user.prekeys?.spk?.createdAt ?? null,
        pqspkCreatedAt: user.prekeys?.pqspk?.createdAt ?? null,
      },
    });
  });

  app.get('/api/vault', requireUser, (req, res) => {
    res.json(store.users[req.username].vault);
  });

  app.put('/api/vault', largeJson, requireUser, async (req, res) => {
    const { expectedVersion, blob } = req.body ?? {};
    const user = store.users[req.username];
    if (!Number.isSafeInteger(expectedVersion) || !validVaultBlob(blob)) return res.status(400).json({ error: 'Invalid vault update.' });
    // Compare-and-swap: a stale client must reload instead of overwriting newer ratchet state.
    if (expectedVersion !== user.vault.version) return res.status(409).json({ error: 'Vault version conflict.', version: user.vault.version });
    const previous = user.vault;
    user.vault = { ...previous, version: expectedVersion + 1, blob };
    if (!await persistOr500(res, () => { user.vault = previous; })) return;
    res.json({ version: user.vault.version });
  });

  app.post('/api/prekeys', largeJson, requireUser, async (req, res) => {
    const user = store.users[req.username];
    const error = await validatePrekeyUpload(req.body, user.identity, { requireSigned: false });
    if (error) return res.status(400).json({ error });
    const previous = structuredClone(user.prekeys);
    applyPrekeys(user, req.body);
    if (!await persistOr500(res, () => { user.prekeys = previous; })) return;
    res.json({ opks: user.prekeys.opks.length, pqopks: user.prekeys.pqopks.length });
  });

  // ----- Contacts ------------------------------------------------------------------------------
  // Two accounts can fetch each other's keys, exchange messages and see each other's presence only
  // after one asked and the other accepted. This is the relay's access control (against spam and
  // to show strangers less metadata); clients enforce the same rule from their encrypted vaults,
  // so a dishonest server still cannot push a stranger's messages onto anyone.
  const linkOf = (x, y) => store.links[pairKey(x, y)] ?? null;
  const areContacts = (x, y) => x !== y && linkOf(x, y)?.state === 'accepted';
  const otherSide = (link, username) => (link.a === username ? link.b : link.a);
  const linksOf = (username) => Object.values(store.links).filter((link) => link.a === username || link.b === username);
  function notifyUsers(names) {
    for (const name of new Set(names)) for (const socket of socketsByUser.get(name) ?? []) safeSend(socket, { type: 'users-changed' });
  }
  // Presence goes to accepted contacts only (it used to go to every signed-in user).
  function notifyContacts(username) {
    notifyUsers(linksOf(username).filter((link) => link.state === 'accepted').map((link) => otherSide(link, username)));
  }

  app.get('/api/users', requireUser, (req, res) => {
    const me = req.username;
    const users = [];
    const incoming = [];
    const outgoing = [];
    for (const link of linksOf(me)) {
      const username = otherSide(link, me);
      if (link.state === 'accepted') users.push({ username, online: (socketsByUser.get(username)?.size ?? 0) > 0 });
      else (link.from === me ? outgoing : incoming).push({ username, at: link.at });
    }
    const byName = (x, y) => x.username.localeCompare(y.username);
    res.json({ users: users.sort(byName), incoming: incoming.sort(byName), outgoing: outgoing.sort(byName) });
  });

  app.post('/api/contacts/request', smallJson, requireUser, async (req, res) => {
    const me = req.username;
    const them = normalUser(req.body?.username);
    if (!validUsername(them) || them === me) return res.status(400).json({ error: 'Enter someone else’s username.' });
    if (rateLimited('contact-request', me, 30, 60 * 60 * 1000)) return res.status(429).json({ error: 'Too many contact requests. Try again later.' });
    // Like registration, this reveals whether a username exists (an accepted limitation of open signup).
    if (!store.users[them]?.identity) return res.status(404).json({ error: 'No account with that username.' });
    const key = pairKey(me, them);
    const existing = store.links[key];
    if (existing?.state === 'accepted') return res.json({ state: 'accepted' });
    if (existing?.from === me) return res.json({ state: 'pending' });
    if (!existing) {
      const mine = linksOf(me).filter((link) => link.state === 'pending' && link.from === me).length;
      if (mine >= MAX_PENDING_OUT) return res.status(429).json({ error: 'Too many requests waiting for an answer. Cancel some first.' });
      const theirs = linksOf(them).filter((link) => link.state === 'pending' && link.from !== them).length;
      if (theirs >= MAX_PENDING_IN) return res.status(429).json({ error: 'That person has too many requests waiting.' });
    }
    // They already asked: asking back is the same as accepting.
    store.links[key] = existing
      ? { ...existing, state: 'accepted', from: null, at: Date.now() }
      : { a: me < them ? me : them, b: me < them ? them : me, state: 'pending', from: me, at: Date.now() };
    if (!await persistOr500(res, () => { if (existing) store.links[key] = existing; else delete store.links[key]; })) return;
    notifyUsers([them]);
    res.status(existing ? 200 : 201).json({ state: store.links[key].state });
  });

  app.post('/api/contacts/accept', smallJson, requireUser, async (req, res) => {
    const me = req.username;
    const them = normalUser(req.body?.username);
    const key = validUsername(them) && them !== me ? pairKey(me, them) : null;
    const link = key ? store.links[key] : null;
    if (link?.state === 'accepted') return res.json({ state: 'accepted' });
    if (!link || link.from === me) return res.status(404).json({ error: 'No request from that user.' });
    store.links[key] = { ...link, state: 'accepted', from: null, at: Date.now() };
    if (!await persistOr500(res, () => { store.links[key] = link; })) return;
    notifyUsers([them]);
    res.json({ state: 'accepted' });
  });

  // Declines an incoming request, cancels an outgoing one, or removes a contact. Anything still
  // queued between the two is dropped, so a removed contact's undelivered messages never arrive.
  app.post('/api/contacts/remove', smallJson, requireUser, async (req, res) => {
    const me = req.username;
    const them = normalUser(req.body?.username);
    if (!validUsername(them) || them === me) return res.status(400).json({ error: 'Invalid username.' });
    const key = pairKey(me, them);
    const link = store.links[key];
    if (!link) return res.json({ state: 'none' });
    const previousQueue = store.queue;
    delete store.links[key];
    store.queue = store.queue.filter((item) => !((item.to === me && item.packet?.h?.from === them) || (item.to === them && item.packet?.h?.from === me)));
    if (!await persistOr500(res, () => { store.links[key] = link; store.queue = previousQueue; })) return;
    notifyUsers([them]);
    res.json({ state: 'none' });
  });

  // Same answer for "no such user" and "not your contact", so strangers learn nothing here.
  app.get('/api/users/:name/identity', requireUser, (req, res) => {
    const name = normalUser(req.params.name);
    const user = store.users[name];
    if (!user?.identity || !areContacts(req.username, name)) return res.status(404).json({ error: 'No identity published for that user.' });
    res.json({ identity: user.identity });
  });

  // Consumes one X25519 and one ML-KEM one-time prekey when available (POST: not idempotent).
  app.post('/api/users/:name/prekeys', smallJson, requireUser, (req, res) => {
    const name = normalUser(req.params.name);
    const user = store.users[name];
    if (!user?.identity || !areContacts(req.username, name)) return res.status(404).json({ error: 'No prekeys published for that user.' });
    if (rateLimited('prekey-fetch', `${req.username}:${name}`, 20, 60 * 60 * 1000)) return res.status(429).json({ error: 'Too many session starts with this contact.' });
    const opk = user.prekeys.opks.shift() ?? null;
    const pqopk = user.prekeys.pqopks.shift() ?? null;
    persistLater(); // the keys stay consumed in memory; a reused key is still safe-by-design
    // Ask the owner's open sessions to replenish now instead of waiting for their next login, so
    // draining one-time prekeys does not leave a long-lived session on the last-resort prekey.
    if (prekeysNeedAttention(user)) for (const socket of socketsByUser.get(name) ?? []) safeSend(socket, { type: 'prekeys-low' });
    res.json({ identity: user.identity, spk: user.prekeys.spk, pq: pqopk ?? user.prekeys.pqspk, opk });
  });

  // ----- WebSocket relay -----------------------------------------------------------------------
  const httpServer = tls ? createHttpsServer(tlsServerOptions(tls), app) : createHttpServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PACKET_BYTES * 2 });

  function safeSend(socket, message) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }
  function deliverQueued(username, socket) {
    const items = store.queue
      .filter((item) => item.to === username && areContacts(item.packet?.h?.from, username))
      .map(({ qid, packet }) => ({ qid, packet }));
    if (items.length) safeSend(socket, { type: 'deliver', items });
  }
  // A socket outlives its HTTP request, so its session must be re-checked, including expiry.
  function sessionAlive(token) {
    const session = sessions.get(token);
    if (session && session.expiresAt > Date.now()) return true;
    sessions.delete(token);
    return false;
  }
  function purgeQueue() {
    const now = Date.now();
    const cutoff = now - QUEUE_TTL_MS;
    const before = store.queue.length;
    store.queue = store.queue.filter((item) => item.at > cutoff && store.users[item.to]);
    let changed = store.queue.length !== before;
    // Relay de-duplication is persisted for as long as a packet could still be queued, so a client
    // retransmitting its outbox after a server restart is answered "accepted" instead of the packet
    // being queued twice (which receivers would flag as a replay).
    for (const [key, value] of Object.entries(store.accepted)) {
      if (value.at < cutoff) { delete store.accepted[key]; changed = true; }
    }
    if (changed) persistLater();
    for (const [username, set] of socketsByUser) {
      for (const socket of set) {
        if (!sessionAlive(socket.sessionToken)) socket.close(4002, 'Session ended');
        else if (prekeysNeedAttention(store.users[username])) safeSend(socket, { type: 'prekeys-low' });
      }
    }
  }
  purgeQueue();
  const purgeTimer = setInterval(purgeQueue, 60 * 60 * 1000);
  purgeTimer.unref();

  httpServer.on('upgrade', (req, socket, head) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    const origin = req.headers.origin;
    const session = sessionFor(req);
    if (path !== '/ws' || (origin && !origins.has(origin)) || !session) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.username = session.username;
      ws.sessionToken = session.token;
      wss.emit('connection', ws);
    });
  });

  wss.on('connection', (socket) => {
    const username = socket.username;
    if (!socketsByUser.has(username)) socketsByUser.set(username, new Set());
    socketsByUser.get(username).add(socket);
    safeSend(socket, { type: 'ready', username });
    notifyContacts(username);
    deliverQueued(username, socket);
    if (prekeysNeedAttention(store.users[username])) safeSend(socket, { type: 'prekeys-low' });

    socket.on('message', (raw) => {
      handleFrame(raw).catch((error) => log.error(`Relay error: ${error?.code ?? 'error'}`));
    });

    async function handleFrame(raw) {
      if (!sessionAlive(socket.sessionToken)) return socket.close(4002, 'Session ended');
      if (raw.length > MAX_PACKET_BYTES * 2) return safeSend(socket, { type: 'error', error: 'Packet too large.' });
      let message;
      try { message = JSON.parse(raw.toString()); } catch {
        return safeSend(socket, { type: 'error', error: 'Invalid message format.' });
      }
      if (message?.type === 'ack') {
        const qids = Array.isArray(message.qids) ? message.qids.filter((id) => typeof id === 'string').slice(0, 1000) : [];
        const remove = new Set(qids);
        const before = store.queue.length;
        store.queue = store.queue.filter((item) => !(item.to === username && remove.has(item.qid)));
        if (store.queue.length !== before) persistLater(); // if lost, entries are redelivered later
        return;
      }
      if (message?.type === 'sync') return deliverQueued(username, socket);
      if (message?.type !== 'send') return safeSend(socket, { type: 'error', error: 'Unknown message type.' });
      if (rateLimited('send', username, 120, 60 * 1000)) return safeSend(socket, { type: 'error', error: 'Sending too fast.' });

      const packet = message.packet;
      const messageId = packet?.h?.id;
      const reject = (error) => safeSend(socket, { type: 'rejected', id: typeof messageId === 'string' && UUID_PATTERN.test(messageId) ? messageId : null, error });
      const serialized = JSON.stringify(packet ?? null);
      if (serialized.length > MAX_PACKET_BYTES) return reject('Packet too large.');
      try { validatePacket(packet); } catch { return reject('Malformed envelope.'); }
      // Routing sanity checks only. Receivers verify signatures; the server is not trusted for this.
      if (packet.h.from !== username) return reject('Sender does not match the authenticated account.');
      const recipient = store.users[packet.h.to];
      // One answer for unknown and not-a-contact, so the relay does not reveal which names exist.
      if (!recipient?.identity || !areContacts(username, packet.h.to)) return reject('You can only message accepted contacts.');
      const digest = createHash('sha256').update(serialized).digest('hex');
      const dedupeKey = `${username}:${messageId}`;
      const prior = store.accepted[dedupeKey];
      if (prior) {
        if (prior.digest !== digest) return reject('Message ID already used.');
        // Identical retransmission: answer once it is durable (a pending write answers by itself).
        return prior.pending ? undefined : safeSend(socket, { type: 'accepted', id: messageId });
      }
      if (store.queue.filter((item) => item.to === packet.h.to).length >= MAX_QUEUE_PER_RECIPIENT) return reject('Recipient queue is full.');

      const item = { qid: randomUUID(), to: packet.h.to, packet, at: Date.now() };
      store.queue.push(item);
      const record = { digest, at: Date.now(), pending: true };
      store.accepted[dedupeKey] = record;
      try {
        await persist();
      } catch {
        store.queue = store.queue.filter((entry) => entry.qid !== item.qid);
        delete store.accepted[dedupeKey];
        return reject('Could not persist the message.');
      }
      delete record.pending;
      safeSend(socket, { type: 'accepted', id: messageId });
      for (const peer of socketsByUser.get(packet.h.to) ?? []) {
        if (sessionAlive(peer.sessionToken)) safeSend(peer, { type: 'deliver', items: [{ qid: item.qid, packet }] });
      }
    }

    socket.on('close', () => {
      const set = socketsByUser.get(username);
      set?.delete(socket);
      if (set?.size === 0) socketsByUser.delete(username);
      notifyContacts(username);
    });
  });

  if (distDir && existsSync(distDir)) {
    distDir = resolve(distDir); // sendFile requires an absolute path
    app.use(express.static(distDir, { index: false }));
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api') && req.path !== '/ws') return res.sendFile(join(distDir, 'index.html'));
      next();
    });
  }
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));
  // Never echo internal errors (they could include request data).
  app.use((error, _req, res, _next) => {
    const status = error?.type === 'entity.too.large' ? 413 : error?.type === 'entity.parse.failed' ? 400 : 500;
    res.status(status).json({ error: status === 500 ? 'Internal error.' : 'Invalid request body.' });
  });

  return {
    app,
    httpServer,
    // Exposed for tests that model a malicious or compromised server.
    get store() { return store; },
    serverSetup,
    dataFile,
    async listen(port = 0, host = '127.0.0.1') {
      await new Promise((resolveListen) => httpServer.listen(port, host, resolveListen));
      return httpServer.address().port;
    },
    async close() {
      clearInterval(purgeTimer);
      for (const set of socketsByUser.values()) for (const socket of set) socket.terminate();
      wss.close();
      await new Promise((resolveClose) => httpServer.close(resolveClose));
      await flushing; // let an in-progress write finish before the data directory goes away
    },
    // Waits for pending writes (tests read the data directory as an attacker would).
    async flush() { await persist(); },
  };
}
