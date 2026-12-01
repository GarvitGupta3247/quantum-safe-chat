// Double Ratchet, following Signal's "The Double Ratchet Algorithm" specification (revision 4):
//   GENERATE_DH / DH = X25519, KDF_RK = HKDF-SHA-256, KDF_CK = HMAC-SHA-256 (0x01 -> message key,
//   0x02 -> next chain key), ENCRYPT = AES-256-GCM with a key derived from the message key.
//
// Properties (see SECURITY.md for precise statements):
//  * Forward secrecy: used message keys and old chain keys are deleted.
//  * Post-compromise security: each DH ratchet step mixes a fresh X25519 secret into the root key.
//  * Protocol v2 sessions also run the post-quantum ratchet (pqratchet.js, after Signal's SPQR):
//    each message key is HKDF(Double Ratchet key, salt = post-quantum epoch key), so healing also
//    holds against an attacker who can break X25519. v1 sessions (created before this change) keep
//    the original derivation exactly, so messages already queued for them still decrypt.
//
// AES-GCM nonces are random 96-bit values carried in the signed header (rather than derived from
// the message key), so an accidental state rollback can never cause (key, nonce) reuse.
//
// All functions are transactional: they operate on a deep copy and return a new state, so a failed
// authentication leaves the caller's state untouched.

import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { fromBase64, randomBytes, toBase64, utf8 } from './bytes.js';
import { ProtocolError, SIZES } from './identity.js';
import { pqInit, pqPrepareSend, pqReceive } from './pqratchet.js';
import { x25519, x25519Keypair } from './primitives.js';

export const MAX_SKIP = 256;
const MAX_SKIPPED_TOTAL = 1000;
const MAX_PREVIOUS_CHAINS = 8;
const RK_INFO = utf8('QSC-DR-ROOT-v1');
const MK_INFO = utf8('QSC-DR-MESSAGE-KEY-v1');
const TR_MK_INFO = utf8('QSC-TR-MESSAGE-KEY-v1');

function clone(state) {
  return structuredClone(state);
}

async function generateDh() {
  const pair = await x25519Keypair();
  return { pub: toBase64(pair.publicKey), priv: toBase64(pair.secretKey) };
}

// Native WebCrypto X25519 (primitives.js); low-order and malformed keys are rejected.
async function dh(pair, publicB64) {
  let priv;
  let pub;
  try { priv = fromBase64(pair.priv, SIZES.x25519); pub = fromBase64(publicB64, SIZES.x25519); } catch {
    throw new ProtocolError('bad_dh', 'Invalid ratchet public key.');
  }
  return x25519(priv, pub);
}

function kdfRk(rkB64, dhOut) {
  const out = hkdf(sha256, dhOut, fromBase64(rkB64, 32), RK_INFO, 64);
  return [toBase64(out.subarray(0, 32)), toBase64(out.subarray(32))];
}

function kdfCk(ckB64) {
  const ck = fromBase64(ckB64, 32);
  return [toBase64(hmac(sha256, ck, Uint8Array.of(0x02))), toBase64(hmac(sha256, ck, Uint8Array.of(0x01)))];
}

// v1: HKDF(mk). v2 (Triple Ratchet): HKDF(mk, salt = post-quantum epoch key), so the message key
// needs both the X25519 Double Ratchet and the ML-KEM ratchet.
async function aeadKey(mkB64, usage, pqKey = null) {
  const raw = pqKey
    ? hkdf(sha256, fromBase64(mkB64, 32), pqKey, TR_MK_INFO, 32)
    : hkdf(sha256, fromBase64(mkB64, 32), new Uint8Array(32), MK_INFO, 32);
  return globalThis.crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, [usage]);
}

export async function initInitiator(sk, peerRatchetPublic, { pq = false } = {}) {
  const dhs = await generateDh();
  const [rk, cks] = kdfRk(toBase64(sk), await dh(dhs, peerRatchetPublic));
  const state = { rk, dhs, dhr: peerRatchetPublic, cks, ckr: null, ns: 0, nr: 0, pn: 0, skipped: {}, previous: [] };
  return pq ? { ...state, pq: pqInit(sk, 'initiator') } : state;
}

export function initResponder(sk, ownRatchetPair, { pq = false } = {}) {
  const state = { rk: toBase64(sk), dhs: { ...ownRatchetPair }, dhr: null, cks: null, ckr: null, ns: 0, nr: 0, pn: 0, skipped: {}, previous: [] };
  return pq ? { ...state, pq: pqInit(sk, 'responder') } : state;
}

// buildAd(header) must return the full associated data, including the header it is given.
export async function ratchetEncrypt(state, plaintext, buildAd) {
  const s = clone(state);
  if (!s.cks) throw new ProtocolError('no_sending_chain', 'This session cannot send yet.');
  const [nextCk, mk] = kdfCk(s.cks);
  s.cks = nextCk;
  const header = { dh: s.dhs.pub, pn: s.pn, n: s.ns, nonce: toBase64(randomBytes(12)) };
  let pqKey = null;
  if (s.pq) {
    const sent = await pqPrepareSend(s.pq);
    s.pq = sent.state;
    header.pqr = sent.header;
    pqKey = sent.key;
  }
  s.ns += 1;
  const ad = buildAd(header);
  const key = await aeadKey(mk, 'encrypt', pqKey);
  const ciphertext = new Uint8Array(await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: fromBase64(header.nonce, 12), additionalData: ad }, key, plaintext,
  ));
  return { state: s, header, ciphertext };
}

function skipMessageKeys(s, until) {
  if (!s.ckr) return;
  if (until - s.nr > MAX_SKIP) throw new ProtocolError('too_many_skipped', 'Too many skipped messages in one chain.');
  while (s.nr < until) {
    const [nextCk, mk] = kdfCk(s.ckr);
    s.ckr = nextCk;
    s.skipped[`${s.dhr}:${s.nr}`] = mk;
    s.nr += 1;
  }
  const keys = Object.keys(s.skipped);
  for (let i = 0; i < keys.length - MAX_SKIPPED_TOTAL; i += 1) delete s.skipped[keys[i]];
}

async function dhRatchet(s, header) {
  s.pn = s.ns;
  s.ns = 0;
  s.nr = 0;
  if (s.dhr) s.previous = [s.dhr, ...s.previous].slice(0, MAX_PREVIOUS_CHAINS);
  s.dhr = header.dh;
  [s.rk, s.ckr] = kdfRk(s.rk, await dh(s.dhs, s.dhr));
  s.dhs = await generateDh();
  [s.rk, s.cks] = kdfRk(s.rk, await dh(s.dhs, s.dhr));
}

async function aeadDecrypt(mk, header, ciphertext, ad, pqKey) {
  try {
    const key = await aeadKey(mk, 'decrypt', pqKey);
    return new Uint8Array(await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(header.nonce, 12), additionalData: ad }, key, ciphertext,
    ));
  } catch {
    throw new ProtocolError('decrypt_failed', 'Message authentication failed.');
  }
}

export async function ratchetDecrypt(state, header, ciphertext, buildAd) {
  const s = clone(state);
  const ad = buildAd(header);
  // A session never changes protocol version: a v2 session refuses headers without the
  // post-quantum fields, and a v1 session refuses headers that carry them.
  if (Boolean(s.pq) !== Boolean(header.pqr)) throw new ProtocolError('version_mismatch', "Message does not match this session's protocol version.");
  let pqKey = null;
  if (s.pq) {
    const received = await pqReceive(s.pq, header.pqr);
    s.pq = received.state;
    pqKey = received.key;
  }
  const skippedId = `${header.dh}:${header.n}`;
  if (Object.hasOwn(s.skipped, skippedId)) {
    const plaintext = await aeadDecrypt(s.skipped[skippedId], header, ciphertext, ad, pqKey);
    delete s.skipped[skippedId];
    return { state: s, plaintext };
  }
  // A key that was already consumed (or a chain we have moved past) is a replay, not a new chain.
  if ((header.dh === s.dhr && header.n < s.nr) || s.previous.includes(header.dh)) {
    throw new ProtocolError('replay', 'This message key has already been used.');
  }
  if (header.dh !== s.dhr) {
    skipMessageKeys(s, header.pn);
    await dhRatchet(s, header);
  }
  skipMessageKeys(s, header.n);
  const [nextCk, mk] = kdfCk(s.ckr);
  s.ckr = nextCk;
  s.nr += 1;
  const plaintext = await aeadDecrypt(mk, header, ciphertext, ad, pqKey);
  return { state: s, plaintext };
}
