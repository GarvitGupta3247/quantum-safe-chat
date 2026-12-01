// Every public-key primitive the protocol uses, in one place, so the implementation behind them can
// be audited and swapped without touching the protocol logic.
//
//   ML-KEM-768 (FIPS 203)  mlkem-wasm: WebAssembly build of PQCA's mlkem-native (constant-time C)
//   ML-DSA-65  (FIPS 204)  mldsa-wasm: WebAssembly build of PQCA's mldsa-native (constant-time C)
//   X25519, Ed25519        the platform's native WebCrypto (BoringSSL / NSS / OpenSSL), or
//                          @noble/curves where the runtime lacks them (older Android WebView)
//
// The algorithms and wire formats are unchanged; only the engine is. Secret-key operations no longer
// run in JavaScript, whose BigInt arithmetic and JIT give no timing guarantees. WebAssembly itself
// does not formally guarantee constant time either (engines may compile it differently), so this is
// a large reduction of timing risk, not a proof of its absence; see SECURITY.md.
//
// Private key formats:
//   ML-KEM-768  new keys: 64-byte seed (d || z); legacy keys: 2400-byte expanded decapsulation key
//   ML-DSA-65   new keys: 32-byte seed (xi);     legacy keys: 4032-byte expanded signing key
//   X25519 / Ed25519: 32 bytes (unchanged)
// Legacy expanded keys, created before this module existed, cannot be turned back into seeds; they
// still work through @noble/post-quantum (pure JavaScript) until they are rotated out.

import mlkem from 'mlkem-wasm';
import mldsa from 'mldsa-wasm';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { ed25519 as nobleEd25519, x25519 as nobleX25519 } from '@noble/curves/ed25519.js';
import { ProtocolError } from './errors.js';

export const KEY_SIZES = Object.freeze({
  kemPublic: 1184, kemCiphertext: 1088, kemSeed: 64, kemLegacySecret: 2400,
  dsaPublic: 1952, dsaSignature: 3309, dsaSeed: 32, dsaLegacySecret: 4032,
  x25519: 32, ed25519Public: 32, ed25519Seed: 32, ed25519Signature: 64,
});

const KEM = 'ML-KEM-768';
const DSA = 'ML-DSA-65';
const subtle = () => globalThis.crypto.subtle;
const u8 = (buffer) => new Uint8Array(buffer);

function expectLength(bytes, lengths, what) {
  if (!(bytes instanceof Uint8Array) || !lengths.includes(bytes.length)) throw new ProtocolError('bad_key', `Invalid ${what}.`);
}

// ----- ML-KEM-768 ------------------------------------------------------------------------------

/** New key pair. secretKey is the 64-byte seed. */
export async function kemKeypair() {
  const seed = globalThis.crypto.getRandomValues(new Uint8Array(KEY_SIZES.kemSeed));
  const privateKey = await mlkem.importKey('raw-seed', seed, KEM, false, ['decapsulateBits']);
  const publicKey = await mlkem.getPublicKey(privateKey, ['encapsulateBits']);
  return { publicKey: u8(await mlkem.exportKey('raw-public', publicKey)), secretKey: seed };
}

/** Encapsulates to a public key. Throws on a malformed key (FIPS 203 input check). */
export async function kemEncapsulate(publicKeyBytes) {
  expectLength(publicKeyBytes, [KEY_SIZES.kemPublic], 'ML-KEM public key');
  // mlkem-native runs the FIPS 203 section 7.2 modulus check during encapsulation itself.
  let result;
  try {
    const key = await mlkem.importKey('raw-public', publicKeyBytes, KEM, false, ['encapsulateBits']);
    result = await mlkem.encapsulateBits(KEM, key);
  } catch {
    throw new ProtocolError('bad_key', 'ML-KEM public key failed the FIPS 203 input check.');
  }
  return { cipherText: u8(result.ciphertext), sharedSecret: u8(result.sharedKey) };
}

/** Decapsulates. A forged ciphertext yields FIPS 203's implicit-rejection secret, not an error. */
export async function kemDecapsulate(cipherText, secretKey) {
  expectLength(cipherText, [KEY_SIZES.kemCiphertext], 'ML-KEM ciphertext');
  expectLength(secretKey, [KEY_SIZES.kemSeed, KEY_SIZES.kemLegacySecret], 'ML-KEM private key');
  if (secretKey.length === KEY_SIZES.kemLegacySecret) return ml_kem768.decapsulate(cipherText, secretKey); // legacy key
  const key = await mlkem.importKey('raw-seed', secretKey, KEM, false, ['decapsulateBits']);
  return u8(await mlkem.decapsulateBits(KEM, key, cipherText));
}

// ----- ML-DSA-65 -------------------------------------------------------------------------------

/** New key pair. secretKey is the 32-byte seed. */
export async function dsaKeypair() {
  const seed = globalThis.crypto.getRandomValues(new Uint8Array(KEY_SIZES.dsaSeed));
  const privateKey = await mldsa.importKey('raw-seed', seed, DSA, false, ['sign']);
  const publicKey = await mldsa.getPublicKey(privateKey, ['verify']);
  return { publicKey: u8(await mldsa.exportKey('raw-public', publicKey)), secretKey: seed };
}

/** Hedged (randomized) ML-DSA-65 signature, pure mode, empty context, as before. */
export async function dsaSign(message, secretKey) {
  expectLength(secretKey, [KEY_SIZES.dsaSeed, KEY_SIZES.dsaLegacySecret], 'ML-DSA private key');
  if (secretKey.length === KEY_SIZES.dsaLegacySecret) return ml_dsa65.sign(message, secretKey); // legacy key
  const key = await mldsa.importKey('raw-seed', secretKey, DSA, false, ['sign']);
  return u8(await mldsa.sign(DSA, key, message));
}

export async function dsaVerify(signature, message, publicKeyBytes) {
  try {
    expectLength(publicKeyBytes, [KEY_SIZES.dsaPublic], 'ML-DSA public key');
    expectLength(signature, [KEY_SIZES.dsaSignature], 'ML-DSA signature');
    const key = await mldsa.importKey('raw-public', publicKeyBytes, DSA, false, ['verify']);
    return (await mldsa.verify(DSA, key, signature, message)) === true;
  } catch {
    return false;
  }
}

// ----- X25519 and Ed25519 (native WebCrypto, with a fallback) ------------------------------------
//
// WebCrypto gained X25519 and Ed25519 only recently (Chrome / Android WebView 133-137, Safari 17,
// Firefox 129-130). Each curve is probed once, on first use: if this runtime lacks it, or computes
// it differently, that curve falls back to @noble/curves (pure JavaScript, the previous engine).
// Both engines produce byte-identical keys and signatures, so a device can switch engines (for
// example after a WebView update) without any migration, and peers cannot tell which is in use.

// PKCS #8 wrappers for a raw 32-byte private key (RFC 8410): the only private-key format WebCrypto
// imports for these curves without also needing the public key.
const PKCS8_PREFIX = {
  X25519: Uint8Array.from([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20]),
  Ed25519: Uint8Array.from([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]),
};

function pkcs8(name, raw) {
  const out = new Uint8Array(48);
  out.set(PKCS8_PREFIX[name]);
  out.set(raw, 16);
  return out;
}

const equal = (a, b) => a.length === b.length && a.every((byte, i) => byte === b[i]);

const native = {
  async keypair(name, usages) {
    const { privateKey, publicKey } = await subtle().generateKey({ name }, true, usages);
    const der = u8(await subtle().exportKey('pkcs8', privateKey));
    return { publicKey: u8(await subtle().exportKey('raw', publicKey)), secretKey: der.slice(der.length - 32) };
  },
  async x25519(secretKey, publicKeyBytes) {
    const priv = await subtle().importKey('pkcs8', pkcs8('X25519', secretKey), { name: 'X25519' }, false, ['deriveBits']);
    const pub = await subtle().importKey('raw', publicKeyBytes, { name: 'X25519' }, false, []);
    return u8(await subtle().deriveBits({ name: 'X25519', public: pub }, priv, 256));
  },
  async sign(message, secretKey) {
    const priv = await subtle().importKey('pkcs8', pkcs8('Ed25519', secretKey), { name: 'Ed25519' }, false, ['sign']);
    return u8(await subtle().sign({ name: 'Ed25519' }, priv, message));
  },
  async verify(signature, message, publicKeyBytes) {
    const pub = await subtle().importKey('raw', publicKeyBytes, { name: 'Ed25519' }, false, ['verify']);
    return (await subtle().verify({ name: 'Ed25519' }, pub, signature, message)) === true;
  },
};

// The previous engine, pure JavaScript. Only used where the runtime lacks a curve.
const fallback = {
  keypair(name) {
    const curve = name === 'X25519' ? nobleX25519 : nobleEd25519;
    const secretKey = curve.utils.randomSecretKey();
    return { publicKey: curve.getPublicKey(secretKey), secretKey };
  },
  x25519: (secretKey, publicKeyBytes) => nobleX25519.getSharedSecret(secretKey, publicKeyBytes),
  sign: (message, secretKey) => nobleEd25519.sign(message, secretKey),
  // zip215: false = strict RFC 8032 verification, the same rules as WebCrypto.
  verify: (signature, message, publicKeyBytes) => nobleEd25519.verify(signature, message, publicKeyBytes, { zip215: false }) === true,
};

// Known-answer probes: the native engine must exist and agree with the fallback byte for byte.
async function probeX25519() {
  const a = new Uint8Array(32).fill(7);
  const b = new Uint8Array(32).fill(9);
  const shared = await native.x25519(a, nobleX25519.getPublicKey(b));
  const pair = await native.keypair('X25519', ['deriveBits']);
  return equal(shared, nobleX25519.getSharedSecret(b, nobleX25519.getPublicKey(a)))
    && equal(pair.publicKey, nobleX25519.getPublicKey(pair.secretKey));
}

async function probeEd25519() {
  const seed = new Uint8Array(32).fill(5);
  const message = new TextEncoder().encode('QSC engine probe');
  const signature = await native.sign(message, seed);
  const pair = await native.keypair('Ed25519', ['sign', 'verify']);
  return equal(signature, nobleEd25519.sign(message, seed))
    && (await native.verify(signature, message, nobleEd25519.getPublicKey(seed)))
    && equal(pair.publicKey, nobleEd25519.getPublicKey(pair.secretKey));
}

let detected = null; // Promise<{ X25519, Ed25519 }>, probed once per page load
let forced = null;   // tests only

function engines() {
  if (forced) {
    const engine = forced === 'native' ? native : fallback;
    return Promise.resolve({ X25519: engine, Ed25519: engine });
  }
  detected ??= (async () => {
    const pick = async (probe) => { try { return (await probe()) ? native : fallback; } catch { return fallback; } };
    const [x, e] = await Promise.all([pick(probeX25519), pick(probeEd25519)]);
    return { X25519: x, Ed25519: e };
  })();
  return detected;
}

/** Which engine each classical curve uses in this runtime: 'webcrypto' or 'javascript'. */
export async function classicalEngines() {
  const chosen = await engines();
  const label = (engine) => (engine === native ? 'webcrypto' : 'javascript');
  return { x25519: label(chosen.X25519), ed25519: label(chosen.Ed25519) };
}

/** Tests only: 'native' or 'fallback' forces an engine; null restores detection. */
export function setClassicalEngineForTests(mode) {
  forced = mode;
}

export async function x25519Keypair() {
  return (await engines()).X25519.keypair('X25519', ['deriveBits']);
}

export async function ed25519Keypair() {
  return (await engines()).Ed25519.keypair('Ed25519', ['sign', 'verify']);
}

/** X25519 shared secret. Rejects malformed and low-order public keys (all-zero output). */
export async function x25519(secretKey, publicKeyBytes) {
  expectLength(secretKey, [KEY_SIZES.x25519], 'X25519 private key');
  expectLength(publicKeyBytes, [KEY_SIZES.x25519], 'X25519 public key');
  let shared;
  try {
    shared = u8(await (await engines()).X25519.x25519(secretKey, publicKeyBytes));
  } catch {
    throw new ProtocolError('bad_dh', 'X25519 rejected a public key.');
  }
  if (shared.every((byte) => byte === 0)) throw new ProtocolError('bad_dh', 'X25519 produced an all-zero secret.');
  return shared;
}

export async function ed25519Sign(message, secretKey) {
  expectLength(secretKey, [KEY_SIZES.ed25519Seed], 'Ed25519 private key');
  return u8(await (await engines()).Ed25519.sign(message, secretKey));
}

export async function ed25519Verify(signature, message, publicKeyBytes) {
  try {
    expectLength(publicKeyBytes, [KEY_SIZES.ed25519Public], 'Ed25519 public key');
    expectLength(signature, [KEY_SIZES.ed25519Signature], 'Ed25519 signature');
    return (await (await engines()).Ed25519.verify(signature, message, publicKeyBytes)) === true;
  } catch {
    return false;
  }
}
