// Post-quantum ratchet (pqratchet.js) and its integration into the Double Ratchet (ratchet.js),
// exercised directly so long conversations, reordering and deletion can be tested quickly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { x25519 } from '@noble/curves/ed25519.js';
import { randomBytes, toBase64, utf8 } from '../../src/protocol/bytes.js';
import { initInitiator, initResponder, ratchetDecrypt, ratchetEncrypt } from '../../src/protocol/ratchet.js';
import { PQ_KEEP_EPOCHS } from '../../src/protocol/pqratchet.js';
import { createAccountVault, needsPrekeys } from '../../src/protocol/envelope.js';

const ad = () => utf8('test-ad');
const text = (bytes) => new TextDecoder().decode(bytes);

async function pair({ pq = true } = {}) {
  const sk = randomBytes(32);
  const kp = x25519.keygen();
  const bobPair = { pub: toBase64(kp.publicKey), priv: toBase64(kp.secretKey) };
  return { a: await initInitiator(sk, bobPair.pub, { pq }), b: initResponder(sk, bobPair, { pq }) };
}

async function send(state, message) {
  const { state: next, header, ciphertext } = await ratchetEncrypt(state, utf8(message), ad);
  return { state: next, msg: { header, ciphertext } };
}
async function recv(state, msg) {
  const { state: next, plaintext } = await ratchetDecrypt(state, msg.header, msg.ciphertext, ad);
  return { state: next, text: text(plaintext) };
}

test('SPQR: alternating conversation advances epochs in lock-step and deletes used decapsulation keys', async () => {
  let { a, b } = await pair();
  for (let i = 0; i < 10; i += 1) {
    const [from, to] = i % 2 === 0 ? ['a', 'b'] : ['b', 'a'];
    const states = { a, b };
    const sent = await send(states[from], `m${i}`);
    states[from] = sent.state;
    const got = await recv(states[to], sent.msg);
    assert.equal(got.text, `m${i}`);
    states[to] = got.state;
    ({ a, b } = states);
  }
  assert.ok(a.pq.epoch >= 8 && b.pq.epoch >= 8, `epochs advanced (a=${a.pq.epoch}, b=${b.pq.epoch})`);
  assert.ok(Math.abs(a.pq.epoch - b.pq.epoch) <= 1, 'never more than one epoch apart');
  const shared = Math.min(a.pq.epoch, b.pq.epoch);
  assert.equal(a.pq.keys[shared], b.pq.keys[shared], 'both sides derived the same epoch key');
  for (const side of [a, b]) {
    if (side.pq.offer) assert.equal(side.pq.offer.t, side.pq.epoch + 1, 'only the current offer is kept, never a used one');
  }
});

test('SPQR: one side sending many messages without replies works (no deadlock) and repeats its offer', async () => {
  let { a, b } = await pair();
  const headers = [];
  for (let i = 0; i < 6; i += 1) {
    const sent = await send(a, `burst ${i}`);
    a = sent.state;
    headers.push(sent.msg.header.pqr);
    const got = await recv(b, sent.msg);
    assert.equal(got.text, `burst ${i}`);
    b = got.state;
  }
  assert.ok(headers.every((h) => h.ek && h.ek.ek === headers[0].ek.ek), 'the same offer is repeated until answered');
  assert.equal(b.pq.epoch, 1, 'bob answered the offer once');
  assert.ok(b.pq.reply, 'bob holds the ciphertext until alice acknowledges it');
});

test('SPQR: out-of-order delivery across an epoch change still decrypts', async () => {
  let { a, b } = await pair();
  let s = await send(a, 'hello'); a = s.state;
  let r = await recv(b, s.msg); b = r.state;
  const b1 = await send(b, 'b1'); b = b1.state;   // carries ciphertext for alice's offer: epoch 1
  const b2 = await send(b, 'b2'); b = b2.state;
  r = await recv(a, b2.msg); a = r.state;          // later message first
  assert.equal(r.text, 'b2');
  r = await recv(a, b1.msg); a = r.state;          // then the earlier one, from the skipped-key store
  assert.equal(r.text, 'b1');
});

test(`SPQR: epoch keys older than ${PQ_KEEP_EPOCHS} epochs are deleted; a message held back that long is refused`, async () => {
  let { a, b } = await pair();
  let s = await send(a, 'start'); a = s.state;
  let r = await recv(b, s.msg); b = r.state;
  const held = await send(b, 'held back'); b = held.state;
  for (let i = 0; i < PQ_KEEP_EPOCHS + 4; i += 1) {
    s = await send(a, `a${i}`); a = s.state; r = await recv(b, s.msg); b = r.state;
    s = await send(b, `b${i}`); b = s.state; r = await recv(a, s.msg); a = r.state;
  }
  assert.ok(Object.keys(a.pq.keys).length <= PQ_KEEP_EPOCHS, 'bounded key store');
  await assert.rejects(recv(a, held.msg), (error) => ['pq_expired', 'replay', 'decrypt_failed'].includes(error.code));
});

test('SPQR: a forged ciphertext or epoch fails authentication and leaves the state untouched', async () => {
  let { a, b } = await pair();
  let s = await send(a, 'hello'); a = s.state;
  let r = await recv(b, s.msg); b = r.state;
  const reply = await send(b, 'with ciphertext'); b = reply.state;
  const forged = structuredClone(reply.msg);
  const ct = Buffer.from(forged.header.pqr.ct.ct, 'base64'); ct[0] ^= 1;
  forged.header.pqr.ct.ct = ct.toString('base64');
  const before = structuredClone(a);
  await assert.rejects(recv(a, forged), (error) => error.code === 'decrypt_failed', 'implicit rejection is caught by AEAD');
  assert.deepEqual(a, before, 'state unchanged');
  const future = structuredClone(reply.msg); future.header.pqr.e += 5;
  await assert.rejects(recv(a, future), (error) => error.code === 'pq_out_of_order');
  r = await recv(a, reply.msg); // the genuine message still works afterwards
  assert.equal(r.text, 'with ciphertext');
});

test('SPQR: sessions never mix protocol versions; pre-upgrade sessions are retired for sending', async () => {
  const v2 = await pair();
  const v1 = await pair({ pq: false });
  const m2 = (await send(v2.a, 'v2')).msg;
  const m1 = (await send(v1.a, 'v1')).msg;
  assert.ok(m2.header.pqr && !m1.header.pqr);
  await assert.rejects(recv(v2.b, { ...m2, header: { ...m2.header, pqr: undefined } }), (error) => error.code === 'version_mismatch');
  await assert.rejects(recv(v1.b, { ...m1, header: { ...m1.header, pqr: m2.header.pqr } }), (error) => error.code === 'version_mismatch');
  assert.equal((await recv(v1.b, m1)).text, 'v1', 'pre-upgrade sessions still decrypt');

  // A vault whose active session predates the ratchet starts a fresh session on the next send.
  const { vault } = await createAccountVault('alice', { opkCount: 0, pqopkCount: 0 });
  const legacy = { ...vault, sessions: { bob: { active: 'sid', list: { sid: { ratchet: v1.a } } } } };
  const current = { ...vault, sessions: { bob: { active: 'sid', list: { sid: { ratchet: v2.a } } } } };
  assert.equal(needsPrekeys(legacy, 'bob'), true);
  assert.equal(needsPrekeys(current, 'bob'), false);
});
