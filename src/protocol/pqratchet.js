// Post-quantum ratchet (the "third ratchet"), modelled on Signal's SPQR / Triple Ratchet
// (https://signal.org/blog/spqr/): alongside the X25519 Double Ratchet, the two parties keep running
// ML-KEM-768 exchanges inside the conversation, and every message key mixes the Double Ratchet key
// with the current post-quantum epoch key. After a state compromise, the next completed exchange
// uses fresh ML-KEM randomness the attacker never saw, so the conversation heals even against an
// attacker who can break X25519 (classical Double Ratchet healing does not survive that).
//
// Differences from Signal's SPQR, by design:
//  * No erasure-coded chunking. SPQR spreads ML-KEM keys and ciphertexts over many small messages;
//    this app's messages already carry 3-10 KB (ML-DSA signatures), so each header carries a whole
//    encapsulation key (1184 B) or ciphertext (1088 B).
//  * Strict alternation. For epoch t, the "offerer" is the session initiator when t is odd and the
//    responder when t is even. The offerer attaches a fresh encapsulation key to every message until
//    the other side's ciphertext arrives; the other side encapsulates exactly once, advances to
//    epoch t, and attaches the ciphertext to every message until it sees the peer at epoch >= t.
//    Exchanges therefore never collide, and a sender is never more than one epoch ahead of the
//    receiver, which can always derive that epoch from the ciphertext in the same header.
//  * Epoch secrets chain through a post-quantum root seeded from the PQXDH session secret, so even
//    epoch 0 is already bound to the ML-KEM-768 handshake.
//
// All functions are pure: they take a state object and return a new one. The caller commits the
// returned state only after the message authenticated (see ratchet.js).

import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { encodeCanonical, fromBase64, toBase64, utf8, wipe } from './bytes.js';
import { ProtocolError, SIZES } from './identity.js';
import { kemDecapsulate, kemEncapsulate, kemKeypair } from './primitives.js';

// Epoch keys kept for late, out-of-order messages. Older epochs are deleted (forward secrecy).
export const PQ_KEEP_EPOCHS = 32;
const INIT_INFO = utf8('QSC-SPQR-INIT-v1');
const MAX_EPOCH = 2 ** 31;

const offerer = (epoch) => (epoch % 2 === 1 ? 'initiator' : 'responder');

function split64(bytes) {
  return [toBase64(bytes.subarray(0, 32)), toBase64(bytes.subarray(32, 64))];
}

/** Epoch 0, derived from the PQXDH session secret (already post-quantum). */
export function pqInit(sk, role) {
  if (role !== 'initiator' && role !== 'responder') throw new ProtocolError('bad_role', 'Unknown ratchet role.');
  const [root, key] = split64(hkdf(sha256, sk, new Uint8Array(32), INIT_INFO, 64));
  return { role, epoch: 0, root, keys: { 0: key }, offer: null, reply: null };
}

function advance(state, epoch, sharedSecret, ek, ct) {
  const info = encodeCanonical('QSC-SPQR-EPOCH-v1', [epoch, sha256(ek), sha256(ct)]);
  const out = hkdf(sha256, sharedSecret, fromBase64(state.root, 32), info, 64);
  wipe(sharedSecret);
  const [root, key] = split64(out);
  const keys = { ...state.keys, [epoch]: key };
  for (const old of Object.keys(keys)) if (Number(old) <= epoch - PQ_KEEP_EPOCHS) delete keys[old];
  return { ...state, epoch, root, keys };
}

/**
 * Before sending: makes sure an encapsulation key is on offer when it is our turn, and returns the
 * header fields to attach. `header.e` is the epoch whose key this message uses.
 */
export async function pqPrepareSend(state) {
  let s = state;
  const next = s.epoch + 1;
  if (offerer(next) === s.role && (!s.offer || s.offer.t !== next)) {
    const { publicKey, secretKey } = await kemKeypair();
    s = { ...s, offer: { t: next, ek: toBase64(publicKey), dk: toBase64(secretKey) } };
  }
  const header = {
    e: s.epoch,
    ek: s.offer ? { t: s.offer.t, ek: s.offer.ek } : null,
    ct: s.reply ? { t: s.reply.t, ct: s.reply.ct } : null,
  };
  return { state: s, header, key: fromBase64(s.keys[s.epoch], 32) };
}

/**
 * On receipt of an authenticated-but-not-yet-decrypted message: applies the peer's ciphertext and
 * encapsulation key, and returns the epoch key the message was encrypted under. Throws on any
 * inconsistency; the caller discards the returned state unless decryption then succeeds.
 */
export async function pqReceive(state, header) {
  let s = state;
  if (!Number.isSafeInteger(header?.e) || header.e < 0 || header.e > MAX_EPOCH) throw new ProtocolError('pq_malformed', 'Malformed post-quantum ratchet header.');

  // 1. The peer's ciphertext for the key we offered: decapsulate and move to that epoch.
  if (header.ct) {
    const { t } = header.ct;
    if (t > s.epoch + 1) throw new ProtocolError('pq_out_of_order', 'Post-quantum ciphertext for a future epoch.');
    if (t === s.epoch + 1) {
      if (!s.offer || s.offer.t !== t || offerer(t) !== s.role) throw new ProtocolError('pq_unexpected', 'Post-quantum ciphertext for a key that was not offered.');
      const ct = fromBase64(header.ct.ct, SIZES.kemCiphertext);
      // ML-KEM decapsulation never fails outright: a forged ciphertext yields an unrelated secret,
      // which is caught when AEAD authentication of this message fails.
      const ss = await kemDecapsulate(ct, fromBase64(s.offer.dk, SIZES.kemSecret));
      s = advance({ ...s, offer: null }, t, ss, fromBase64(s.offer.ek, SIZES.kemPublic), ct);
    }
    // t <= s.epoch: a repeat of a ciphertext already applied.
  }

  // 2. Our outstanding ciphertext is acknowledged once the peer writes at that epoch or later.
  if (s.reply && header.e >= s.reply.t) s = { ...s, reply: null };

  // 3. The peer's offered key for the next epoch: encapsulate once and move to that epoch.
  if (header.ek) {
    const { t } = header.ek;
    if (t > s.epoch + 1) throw new ProtocolError('pq_out_of_order', 'Post-quantum key offered for a future epoch.');
    if (t === s.epoch + 1) {
      if (offerer(t) === s.role) throw new ProtocolError('pq_unexpected', 'The peer offered a key out of turn.');
      const ek = fromBase64(header.ek.ek, SIZES.kemPublic);
      const { cipherText, sharedSecret } = await kemEncapsulate(ek);
      s = advance(s, t, sharedSecret, ek, cipherText);
      s = { ...s, reply: { t, ct: toBase64(cipherText) } };
    }
    // t <= s.epoch: a repeat of a key already answered.
  }

  if (header.e > s.epoch) throw new ProtocolError('pq_out_of_order', 'Message uses a post-quantum epoch that was never established.');
  const key = s.keys[header.e];
  if (!key) throw new ProtocolError('pq_expired', 'Message uses a post-quantum epoch key that was already deleted.');
  return { state: s, key: fromBase64(key, 32) };
}
