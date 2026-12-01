// Post-quantum TLS: the server's optional HTTPS/WSS mode must negotiate the hybrid X25519MLKEM768
// key exchange with clients that support it, fall back to classical groups otherwise (unless
// pqOnly), refuse TLS < 1.3, and mark cookies Secure. A throwaway certificate is made per run, so
// no private key is ever committed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'node:tls';
import { startServer } from '../helpers.js';

function makeCertificate() {
  const dir = mkdtempSync(join(tmpdir(), 'qsc-tls-'));
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '1',
      '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
      '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
    return { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')), dir };
  } catch {
    rmSync(dir, { recursive: true, force: true });
    return null;
  }
}

const pem = makeCertificate();
const skip = pem ? false : 'openssl is not available to create a test certificate';
const portOf = (env) => Number(new URL(env.base).port);

function handshake(port, options = {}) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port, servername: 'localhost', ca: pem.cert, ...options }, () => {
      const info = { group: socket.getEphemeralKeyInfo()?.name, protocol: socket.getProtocol() };
      socket.end();
      resolve(info);
    });
    socket.on('error', reject);
  });
}

// Node's getEphemeralKeyInfo() predates hybrid groups and reports nothing for them, so the group is
// read from OpenSSL's own client, which prints it by name. Async: the server runs in this process.
function negotiatedGroup(port, groups) {
  return new Promise((resolve) => {
    const child = execFile('openssl', ['s_client', '-connect', `127.0.0.1:${port}`, '-brief', '-groups', groups], { timeout: 15000 }, (_error, stdout, stderr) => {
      const text = `${stdout}\n${stderr}`;
      resolve(text.match(/Negotiated TLS1\.3 group: (\S+)/)?.[1] ?? text.match(/Peer Temp Key: ([^,\s]+)/)?.[1] ?? null);
    });
    child.stdin.end();
  });
}

function httpsRequest(port, path, { method = 'GET', body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, servername: 'localhost', ca: pem.cert,
      headers: body ? { 'content-type': 'application/json' } : {} }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

test.after(() => { if (pem) rmSync(pem.dir, { recursive: true, force: true }); });

test('PQ TLS: a modern client negotiates the hybrid X25519MLKEM768 key exchange over TLS 1.3', { skip }, async () => {
  const env = await startServer({ quiet: true, tls: { key: pem.key, cert: pem.cert } });
  try {
    const info = await handshake(portOf(env));
    assert.equal(info.protocol, 'TLSv1.3');
    assert.equal(await negotiatedGroup(portOf(env), 'X25519MLKEM768:X25519'), 'X25519MLKEM768', 'hybrid preferred when offered');
    const health = await httpsRequest(portOf(env), '/api/health');
    assert.equal(health.status, 200, 'the API is served over the post-quantum connection');
  } finally {
    await env.close();
  }
});

test('PQ TLS: classical-only clients still connect by default; pqOnly refuses them', { skip }, async () => {
  const relaxed = await startServer({ quiet: true, tls: { key: pem.key, cert: pem.cert } });
  try {
    assert.equal((await handshake(portOf(relaxed), { ecdhCurve: 'X25519' })).group, 'X25519', 'fallback for older clients');
  } finally {
    await relaxed.close();
  }
  const strict = await startServer({ quiet: true, tls: { key: pem.key, cert: pem.cert, pqOnly: true } });
  try {
    await assert.rejects(handshake(portOf(strict), { ecdhCurve: 'X25519:P-256' }), 'no shared post-quantum group: handshake fails');
    assert.equal(await negotiatedGroup(portOf(strict), 'X25519MLKEM768'), 'X25519MLKEM768');
  } finally {
    await strict.close();
  }
});

test('PQ TLS: TLS 1.2 is refused and cookies are marked Secure', { skip }, async () => {
  const env = await startServer({ quiet: true, tls: { key: pem.key, cert: pem.cert } });
  try {
    await assert.rejects(handshake(portOf(env), { maxVersion: 'TLSv1.2' }));
    const logout = await httpsRequest(portOf(env), '/api/auth/logout', { method: 'POST', body: '{}' });
    assert.equal(logout.status, 200);
    assert.ok([].concat(logout.headers['set-cookie']).every((line) => /;\s*Secure/i.test(line)), 'Secure flag on cookies');
  } finally {
    await env.close();
  }
});
