// Regression tests for the December 2026 re-audit. Each test reproduces the failure condition the
// fix addresses, against the real server and the real client code paths.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountVault, planPrekeyMaintenance, SIGNED_PREKEY_ROTATION_MS } from '../../src/protocol/envelope.js';
import { fitVaultToBudget, generateDek, sealVault, VAULT_PLAINTEXT_BUDGET } from '../../src/protocol/vault.js';
import { befriend, connected, deliver, makeClient, PASSWORDS, startServer } from '../helpers.js';

const SERVER_VAULT_CAP_CHARS = 8 * 1024 * 1024; // server/app.js MAX_VAULT_CT_CHARS

// What the client stored per received message before the fix: up to 1000 per contact, no total.
function historyEntry(i, text) {
  return {
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, from: 'bob', to: 'alice', text,
    sentAt: 1_000_000 + i, receivedAt: 1_000_000 + i, sessionId: 'AAAAAAAAAAAAAAAAAAAAAA==',
    senderFp: 'f'.repeat(64), authenticated: true, verifiedContact: false, status: 'received',
  };
}

async function putVault(env, client, blob) {
  const response = await fetch(`${env.base}/api/vault`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie: client.jar.cookie },
    body: JSON.stringify({ expectedVersion: client.vaultVersion, blob }),
  });
  return response.status;
}

test('A1 vault size: one peer could push an account past the server cap; the budget keeps it storable', { timeout: 120000 }, async () => {
  const env = await startServer({ quiet: true });
  try {
    const alice = makeClient(env.base);
    await alice.register('alice', PASSWORDS.alice);

    // Worst case under the old rule: 1000 maximum-length messages from a single contact, in a script
    // where each UTF-16 unit is 3 bytes of UTF-8 (2000 units = 6000 bytes).
    const { vault } = await createAccountVault('alice');
    vault.history = { bob: Array.from({ length: 1000 }, (_, i) => historyEntry(i, '中'.repeat(2000))) };
    const dek = generateDek();
    const oversized = await sealVault(dek, 'alice', alice.vaultVersion + 1, vault);
    assert.ok(oversized.ct.length > SERVER_VAULT_CAP_CHARS, 'reproduction: the old policy produces a vault over the cap');
    assert.equal(await putVault(env, alice, oversized), 400, 'the server refuses it, so the account could no longer save');

    const { vault: fitted, trimmed } = fitVaultToBudget(vault);
    assert.ok(trimmed > 0);
    assert.ok(new TextEncoder().encode(JSON.stringify(fitted)).length <= VAULT_PLAINTEXT_BUDGET);
    const kept = fitted.history.bob;
    assert.equal(kept.at(-1).id, vault.history.bob.at(-1).id, 'the newest message is kept');
    assert.ok(!kept.some((entry) => entry.id === vault.history.bob[0].id), 'the oldest message is the one dropped');
    assert.deepEqual(fitted.identity, vault.identity, 'keys are never trimmed');
    assert.deepEqual(fitted.prekeys, vault.prekeys);
    const sealed = await sealVault(dek, 'alice', alice.vaultVersion + 1, fitted);
    assert.ok(sealed.ct.length <= SERVER_VAULT_CAP_CHARS);
    assert.equal(await putVault(env, alice, sealed), 200, 'the trimmed vault is accepted');

    // A vault already within budget is returned untouched (same object).
    const small = (await createAccountVault('carol')).vault;
    assert.equal(fitVaultToBudget(small).vault, small);
  } finally {
    await env.close();
  }
});

test('A2 vault size: a client keeps receiving after its history outgrows the budget, and says so', { timeout: 180000 }, async () => {
  const env = await startServer({ quiet: true });
  try {
    // A small budget stands in for the 5 MB production one.
    const alice = makeClient(env.base, { vaultBudget: 200_000 });
    const bob = makeClient(env.base);
    await alice.register('alice', PASSWORDS.alice);
    await bob.register('bob', PASSWORDS.bob);
    await connected(alice);
    await connected(bob);
    await befriend(alice, bob);
    const big = '中'.repeat(1990); // plus the index and a space: within the 2000-character limit
    let last;
    for (let i = 0; i < 30; i += 1) last = await deliver(bob, alice, `${i} ${big}`);
    assert.ok(last.message.text.startsWith('29 '), 'the 30th message still authenticated and decrypted');
    const vault = alice.snapshotForTesting();
    assert.ok(new TextEncoder().encode(JSON.stringify(vault)).length <= 200_000, 'stored vault stays within budget');
    const texts = alice.history('bob').map((entry) => entry.text.split(' ')[0]);
    assert.equal(texts.at(-1), '29');
    assert.ok(!texts.includes('0'), 'oldest messages were trimmed');
    assert.ok(alice.securityLog().some((entry) => entry.code === 'history_trimmed'), 'trimming is visible in the security log');
    // Sending still works after trimming.
    await deliver(alice, bob, 'still here');
  } finally {
    await env.close();
  }
});

test('A3 prekeys: a server reporting a fresh signed prekey cannot stop rotation', async () => {
  const now = Date.UTC(2026, 11, 2);
  const { vault } = await createAccountVault('alice', { opkCount: 0, pqopkCount: 0 });
  const old = now - SIGNED_PREKEY_ROTATION_MS - 60_000;
  const aged = { ...vault, prekeys: { ...vault.prekeys, spk: [{ ...vault.prekeys.spk[0], createdAt: old }], pqspk: [{ ...vault.prekeys.pqspk[0], createdAt: old }] } };
  const lyingServer = { opks: 50, pqopks: 20, spkCreatedAt: now };
  assert.equal(planPrekeyMaintenance(aged, lyingServer, now).rotateSigned, true, 'local age alone forces rotation');

  const fresh = { ...vault, prekeys: { ...vault.prekeys, spk: [{ ...vault.prekeys.spk[0], createdAt: now }], pqspk: [{ ...vault.prekeys.pqspk[0], createdAt: now }] } };
  assert.deepEqual(planPrekeyMaintenance(fresh, lyingServer, now), { opkCount: 0, pqopkCount: 0, rotateSigned: false });
  // Unchanged behaviour: low counts or a stale server record still trigger maintenance.
  assert.deepEqual(planPrekeyMaintenance(fresh, { opks: 3, pqopks: 2, spkCreatedAt: old }, now), { opkCount: 20, pqopkCount: 10, rotateSigned: true });
});
