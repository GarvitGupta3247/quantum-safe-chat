// F4 regression: forward secrecy and post-compromise security of the PQXDH + Double Ratchet +
// post-quantum ratchet sessions, demonstrated with real envelopes and real device-state snapshots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAccountVault, encryptEnvelope, openEnvelope } from '../../src/protocol/envelope.js';
import { deliver, injectAndProcess, interceptNext, setupUsers, startServer } from '../helpers.js';

function withoutReplayCache(vault) {
  return { ...vault, seen: {} };
}

test('F4 forward secrecy: compromising a device after delivery does not decrypt captured earlier traffic', async () => {
  const env = await startServer();
  try {
    const { alice, bob } = await setupUsers(env.base);
    // A passive network/relay attacker records every packet.
    const captured = [];
    for (const text of ['first flight 1', 'first flight 2']) {
      const packet = await interceptNext(env, alice, bob, text);
      captured.push(packet);
      await injectAndProcess(env, bob, [structuredClone(packet)]);
    }
    await deliver(bob, alice, 'reply');
    const later = await interceptNext(env, alice, bob, 'second chain');
    captured.push(later);
    await injectAndProcess(env, bob, [structuredClone(later)]);

    // Full compromise of bob's device NOW: identity keys, prekeys, ratchet state (replay cache removed
    // so that only cryptography, not bookkeeping, stands in the way).
    const stolen = withoutReplayCache(bob.snapshotForTesting());
    for (const packet of captured) {
      await assert.rejects(openEnvelope(stolen, structuredClone(packet)), (error) => ['replay', 'stale_prekey', 'decrypt_failed'].includes(error.code),
        `captured message ${packet.h.n} must stay confidential`);
    }
    // Even recomputing PQXDH from scratch fails: the one-time prekey was deleted after first use.
    const noSessions = { ...stolen, sessions: {} };
    await assert.rejects(openEnvelope(noSessions, structuredClone(captured[0])), (error) => error.code === 'stale_prekey');
    // Long-term identity keys alone are useless for decryption (they only sign / authenticate).
  } finally {
    await env.close();
  }
});

test('F4 post-compromise security: a stolen state snapshot stops working once a post-compromise key is used and answered', async () => {
  let { vault: alice } = await createAccountVault('alice');
  let { vault: bob, upload } = await createAccountVault('bob');
  const prekeys = { identity: upload.identity, spk: upload.spk, pq: upload.pqopks[0], opk: upload.opks[0] };
  const send = async (from, peer, text, pk) => encryptEnvelope(from, { peer, text, prekeys: pk });

  let r = await send(alice, 'bob', 'hello', prekeys); alice = r.vault;
  let o = await openEnvelope(bob, r.packet); bob = o.vault;
  r = await send(bob, 'alice', 'hi'); bob = r.vault;
  o = await openEnvelope(alice, r.packet); alice = o.vault;

  // Attacker steals alice's complete state, then only observes traffic passively.
  let attacker = withoutReplayCache(structuredClone(alice));

  r = await send(bob, 'alice', 'b1 (same chain as before compromise)'); bob = r.vault;
  const b1 = r.packet;
  o = await openEnvelope(alice, b1); alice = o.vault;
  const attackerB1 = await openEnvelope(attacker, structuredClone(b1));
  assert.equal(attackerB1.message.text, 'b1 (same chain as before compromise)', 'compromise is real: current chain readable');
  attacker = withoutReplayCache(attackerB1.vault);

  // a2 still uses alice's X25519 ratchet key A1 from before the compromise (the Double Ratchet alone
  // would only heal at b3), but it also offers a fresh ML-KEM-768 key generated after the theft.
  // Bob's answer b2 is encrypted under the post-quantum epoch that key establishes, so the attacker
  // is locked out one message earlier.
  r = await send(alice, 'bob', 'a2 (offers a fresh post-quantum key)'); alice = r.vault;
  assert.ok(r.packet.h.pqr.ek, 'a2 carries a new ML-KEM encapsulation key');
  o = await openEnvelope(bob, r.packet); bob = o.vault;
  r = await send(bob, 'alice', 'b2 (healed by the post-quantum ratchet)'); bob = r.vault;
  const b2 = r.packet;
  o = await openEnvelope(alice, b2); alice = o.vault; // alice now generates a fresh key A2
  await assert.rejects(openEnvelope(attacker, structuredClone(b2)), (error) => error.code === 'pq_unexpected');

  // Healing: alice sends with A2 (generated after the compromise, unknown to the attacker), bob replies.
  r = await send(alice, 'bob', 'a3 (fresh post-compromise key)'); alice = r.vault;
  o = await openEnvelope(bob, r.packet); bob = o.vault;
  r = await send(bob, 'alice', 'b3 (after healing)'); bob = r.vault;
  const b3 = r.packet;
  const aliceBeforeB3 = structuredClone(alice);
  o = await openEnvelope(alice, b3); alice = o.vault;
  assert.equal(o.message.text, 'b3 (after healing)');

  // The attacker's copy of the state can no longer derive the keys.
  await assert.rejects(openEnvelope(attacker, structuredClone(b3)), (error) => ['pq_unexpected', 'pq_out_of_order', 'decrypt_failed'].includes(error.code));

  // Quantum model: assume the attacker can break X25519, so it knows every classical secret alice
  // holds AFTER the compromise (her real Double Ratchet state). It only lacks the post-quantum
  // ratchet state, of which it holds the stolen, pre-healing copy. That is not enough: the message
  // key also needs the ML-KEM epoch secret established after the theft.
  const sid = b3.h.sid;
  const quantumAttacker = withoutReplayCache(structuredClone(aliceBeforeB3));
  quantumAttacker.sessions.bob.list[sid].ratchet.pq = structuredClone(attacker.sessions.bob.list[sid].ratchet.pq);
  await assert.rejects(openEnvelope(quantumAttacker, structuredClone(b3)), (error) => ['pq_unexpected', 'pq_out_of_order', 'decrypt_failed'].includes(error.code));
  // Sanity check of the model: with the real post-quantum state, the same classical state decrypts.
  const control = await openEnvelope(withoutReplayCache(structuredClone(aliceBeforeB3)), structuredClone(b3));
  assert.equal(control.message.text, 'b3 (after healing)');
});

test('LIMITATION (documented): first-flight messages without a one-time prekey are exposed by a later compromise before signed-prekey rotation', async () => {
  let { vault: alice } = await createAccountVault('alice');
  const { vault: bob, upload } = await createAccountVault('bob');
  // Server ran out of one-time prekeys: last-resort ML-KEM prekey and no X25519 one-time prekey.
  const prekeys = { identity: upload.identity, spk: upload.spk, pq: upload.pqspk, opk: null };
  const r = await encryptEnvelope(alice, { peer: 'bob', text: 'first flight, no OPK', prekeys });
  alice = r.vault;
  const delivered = await openEnvelope(bob, r.packet);
  // Bob's device is later compromised while the signed prekeys are still retained.
  const stolen = { ...withoutReplayCache(delivered.vault), sessions: {} };
  const exposed = await openEnvelope(stolen, structuredClone(r.packet));
  assert.equal(exposed.message.text, 'first flight, no OPK');
  // This mirrors the PQXDH specification's own caveat; mitigation is OPK replenishment + SPK rotation.
});
