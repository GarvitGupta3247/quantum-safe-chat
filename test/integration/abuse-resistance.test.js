// Regression tests for the v0.6 audit follow-up: account lockout, unthrottled account creation,
// forged X-Forwarded-For, one-time prekey draining, relay de-duplication across restarts, expired
// sessions on open sockets, and per-user vault files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import * as opaque from '@serenity-kit/opaque';
import { createAccountVault } from '../../src/protocol/envelope.js';
import { befriend, connected, makeClient, PASSWORDS, sentPackets, setupUsers, startServer, waitFor } from '../helpers.js';

const json = (body, headers = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

async function junkLoginStarts(base, username, count, ip) {
  let limited = 0;
  for (let i = 0; i < count; i += 1) {
    const { startLoginRequest } = opaque.client.startLogin({ password: `attacker-guess-${i}` });
    const headers = ip ? { 'x-forwarded-for': typeof ip === 'function' ? ip(i) : ip } : {};
    const response = await fetch(`${base}/api/auth/login/start`, json({ username, startLoginRequest }, headers));
    if (response.status === 429) limited += 1;
  }
  return limited;
}

test('an attacker cannot lock a user out of a browser that has logged in before', async () => {
  await opaque.ready;
  // trustProxy: 1 lets this test play an attacker spread over many IP addresses.
  const env = await startServer({ trustProxy: 1 });
  try {
    const alice = makeClient(env.base);
    await alice.register('alice', PASSWORDS.alice);
    assert.match(alice.jar.cookie, /qsc_device=/, 'registration marks this browser as a trusted device');
    await alice.logout();

    // 60 guesses for alice from 60 different addresses: the untrusted per-account budget runs out.
    const limited = await junkLoginStarts(env.base, 'alice', 60, (i) => `198.51.100.${i}`);
    assert.ok(limited >= 25, `untrusted login starts for alice are throttled (${limited} refused)`);

    // Alice's own browser still logs in, because it has its own bucket.
    await alice.login('alice', PASSWORDS.alice);
    assert.equal(alice.username, 'alice');

    // One IP hammering one account is still throttled after 10 attempts.
    const bob = makeClient(env.base);
    await bob.register('bob', PASSWORDS.bob);
    assert.ok(await junkLoginStarts(env.base, 'bob', 12, '192.0.2.7') >= 2, 'per-(account, IP) throttle engaged');
  } finally {
    await env.close();
  }
});

test('X-Forwarded-For is ignored unless a proxy is configured', async () => {
  const env = await startServer();
  try {
    let limited = 0;
    for (let i = 0; i < 25; i += 1) {
      const response = await fetch(`${env.base}/api/auth/register/start`, json({ username: `user${i}x`, registrationRequest: 'AAAA' }, { 'x-forwarded-for': `203.0.113.${i}` }));
      if (response.status === 429) limited += 1;
    }
    assert.ok(limited >= 5, `forged addresses do not reset the per-IP limit (${limited} refused)`);
  } finally {
    await env.close();
  }
});

test('register/finish needs a single-use ticket from register/start and a well-formed OPAQUE record', async () => {
  await opaque.ready;
  const env = await startServer();
  try {
    const { upload } = await createAccountVault('dave', { opkCount: 1, pqopkCount: 1 });
    const { registrationRequest, clientRegistrationState } = opaque.client.startRegistration({ password: PASSWORDS.alice });
    const start = await (await fetch(`${env.base}/api/auth/register/start`, json({ username: 'dave', registrationRequest }))).json();
    const { registrationRecord } = opaque.client.finishRegistration({ clientRegistrationState, registrationResponse: start.registrationResponse, password: PASSWORDS.alice });
    const body = {
      username: 'dave', registrationRecord, identity: upload.identity,
      prekeys: { spk: upload.spk, pqspk: upload.pqspk, opks: upload.opks, pqopks: upload.pqopks },
      vault: { wrappedDek: { iv: 'AAAAAAAAAAAAAAAA', ct: 'A'.repeat(64) }, blob: { iv: 'AAAAAAAAAAAAAAAA', ct: 'AAAA' } },
    };
    const finish = (extra) => fetch(`${env.base}/api/auth/register/finish`, json({ ...body, ...extra }));

    assert.equal((await finish({})).status, 400, 'no ticket');
    assert.equal((await finish({ registrationId: 'made-up' })).status, 400, 'unknown ticket');
    assert.equal((await finish({ registrationId: start.registrationId, registrationRecord: 'AAAA' })).status, 400, 'fake OPAQUE record');
    assert.equal((await finish({ registrationId: start.registrationId })).status, 201, 'valid ticket');
    assert.equal(env.server.store.users.dave.opaqueRecord, registrationRecord);
    const again = await (await fetch(`${env.base}/api/auth/register/start`, json({ username: 'erin', registrationRequest }))).json();
    assert.equal((await finish({ registrationId: again.registrationId })).status, 400, 'ticket is bound to its username');
    assert.equal((await finish({ registrationId: start.registrationId })).status, 400, 'ticket is single use');
  } finally {
    await env.close();
  }
});

test('draining one-time prekeys makes a logged-in owner replenish them without logging in again', async () => {
  const env = await startServer();
  try {
    const { bob } = await setupUsers(env.base, ['alice', 'bob']);
    const carol = makeClient(env.base);
    await carol.register('carol', PASSWORDS.carol);
    await befriend(carol, bob); // only contacts may fetch prekeys at all
    const before = env.server.store.users.bob.prekeys.opks.length;
    for (let i = 0; i < before - 5; i += 1) {
      const response = await fetch(`${env.base}/api/users/bob/prekeys`, json({}, { cookie: carol.jar.cookie }));
      assert.equal(response.status, 200);
    }
    await waitFor(() => env.server.store.users.bob.prekeys.opks.length >= 10 && env.server.store.users.bob.prekeys.pqopks.length >= 5, { message: 'bob replenished prekeys' });
    await bob.idle();
  } finally {
    await env.close();
  }
});

test('a packet retransmitted after a relay restart is not queued twice; vault files are replaced, not accumulated', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'qsc-restart-'));
  try {
    let env = await startServer({ dataDir });
    const { alice, bob } = await setupUsers(env.base, ['alice', 'bob']);
    bob.disconnect();
    await alice.sendText('bob', 'sent once');
    await waitFor(() => env.server.store.queue.length === 1, { message: 'queued' });
    const packet = sentPackets(alice).at(-1);
    await alice.logout();
    await env.close({ keepData: true });

    env = await startServer({ dataDir });
    try {
      const again = makeClient(env.base);
      await again.login('alice', PASSWORDS.alice); // also proves the vault files load after a restart
      const reply = await new Promise((resolve, reject) => {
        const socket = new WebSocket(`${env.base.replace('http', 'ws')}/ws`, { headers: { cookie: again.jar.cookie } });
        socket.on('open', () => socket.send(JSON.stringify({ type: 'send', packet })));
        socket.on('message', (data) => {
          const frame = JSON.parse(data.toString());
          if (frame.type === 'accepted' || frame.type === 'rejected') { socket.close(); resolve(frame); }
        });
        socket.on('error', reject);
      });
      assert.equal(reply.type, 'accepted');
      assert.equal(env.server.store.queue.length, 1, 'retransmission was de-duplicated');
      await env.server.flush();
      const vaultFiles = readdirSync(join(dataDir, 'vaults')).filter((name) => name.endsWith('.json'));
      assert.deepEqual(vaultFiles.map((name) => name.split('.')[0]).sort(), ['alice', 'bob'], 'one current vault file per user');
    } finally {
      await env.close({ keepData: true });
    }
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('sending a message uploads the vault once; the relay acknowledgement is saved lazily', async () => {
  const env = await startServer();
  try {
    const { alice } = await setupUsers(env.base, ['alice', 'bob']);
    const vaultPuts = () => alice.network.filter((entry) => entry.method === 'PUT' && entry.url.endsWith('/api/vault')).length;
    const before = vaultPuts();
    const sent = new Promise((resolve) => alice.on('sent', resolve));
    await alice.sendText('bob', 'one upload please');
    await sent;
    await alice.idle();
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(vaultPuts() - before, 1);
    assert.equal(alice.history('bob').at(-1).status, 'sent');
    await alice.logout(); // the pending "sent" status is flushed here
    assert.equal(vaultPuts() - before, 2);
  } finally {
    await env.close();
  }
});

test('an open WebSocket stops working once its session expires', async () => {
  const env = await startServer({ sessionTtlMs: 1500 });
  try {
    const alice = makeClient(env.base);
    await alice.register('alice', PASSWORDS.alice);
    const closed = await new Promise((resolve, reject) => {
      const socket = new WebSocket(`${env.base.replace('http', 'ws')}/ws`, { headers: { cookie: alice.jar.cookie } });
      socket.on('open', () => setTimeout(() => socket.send(JSON.stringify({ type: 'sync' })), 1700));
      socket.on('close', (code) => resolve(code));
      socket.on('error', reject);
    });
    assert.equal(closed, 4002);
  } finally {
    await env.close();
  }
});
