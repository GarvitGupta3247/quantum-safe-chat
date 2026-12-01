// The WebAssembly / native WebCrypto engines behind src/protocol/primitives.js, checked three ways:
//  1. NIST ACVP vectors run directly against the WASM engines (mlkem-native, mldsa-native).
//  2. Cross-checks against @noble (the previous pure-JavaScript engine): byte-identical results for
//     deterministic operations, and each side verifying the other's signatures.
//  3. The behaviour the protocol relies on: input checks, low-order rejection, legacy expanded keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import mlkem from 'mlkem-wasm';
import mldsa from 'mldsa-wasm';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { ed25519 as nobleEd, x25519 as nobleX } from '@noble/curves/ed25519.js';
import {
  KEY_SIZES, dsaKeypair, dsaSign, dsaVerify, ed25519Keypair, ed25519Sign, ed25519Verify,
  kemDecapsulate, kemEncapsulate, kemKeypair, x25519, x25519Keypair,
} from '../../src/protocol/primitives.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../vectors/acvp/${name}.json`, import.meta.url), 'utf8'));
const bytes = (hex = '') => Uint8Array.from(Buffer.from(hex, 'hex'));
const hex = (value) => Buffer.from(value).toString('hex').toUpperCase();
const concat = (a, b) => { const out = new Uint8Array(a.length + b.length); out.set(a); out.set(b, a.length); return out; };
const random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const u8 = (buffer) => new Uint8Array(buffer);

function cases(file, filter = () => true) {
  const out = [];
  for (const group of load(file).testGroups) for (const v of group.tests) if (filter(group, v)) out.push({ group, v, label: `${file} tg${group.tgId} tc${v.tcId}` });
  assert.ok(out.length > 0, `${file}: vectors selected`);
  return out;
}

// ----- 1. NIST vectors against the WASM engines ------------------------------------------------

test('WASM ML-KEM-768 key generation matches NIST ACVP (seed d||z -> ek)', async () => {
  for (const { v, label } of cases('ML-KEM-keyGen-FIPS203')) {
    const priv = await mlkem.importKey('raw-seed', concat(bytes(v.d), bytes(v.z)), 'ML-KEM-768', false, ['decapsulateBits']);
    const pub = await mlkem.getPublicKey(priv, ['encapsulateBits']);
    assert.equal(hex(u8(await mlkem.exportKey('raw-public', pub))), v.ek.toUpperCase(), label);
  }
});

test('WASM ML-KEM-768 decapsulation matches NIST ACVP, including implicit rejection', async () => {
  // NIST gives expanded dk only; the expanded-key decapsulation in mlkem-wasm is not exposed, so the
  // keyGen vectors' seeds are used to decapsulate NIST-style encapsulations and compared with noble.
  for (const { v, label } of cases('ML-KEM-keyGen-FIPS203').slice(0, 10)) {
    const seed = concat(bytes(v.d), bytes(v.z));
    const { cipherText, sharedSecret } = ml_kem768.encapsulate(bytes(v.ek), random(32));
    assert.equal(hex(await kemDecapsulate(cipherText, seed)), hex(sharedSecret), `${label} valid`);
    const forged = cipherText.slice(); forged[17] ^= 0x40;
    const expected = ml_kem768.decapsulate(forged, bytes(v.dk)); // implicit-rejection value
    assert.equal(hex(await kemDecapsulate(forged, seed)), hex(expected), `${label} forged`);
  }
});

test('WASM ML-KEM-768 refuses every encapsulation key NIST marks invalid (FIPS 203 7.2)', async () => {
  let invalid = 0;
  for (const { v, label } of cases('ML-KEM-encapDecap-FIPS203', (g) => g.function === 'encapsulationKeyCheck')) {
    if (v.testPassed) {
      await kemEncapsulate(bytes(v.ek));
    } else {
      invalid += 1;
      await assert.rejects(kemEncapsulate(bytes(v.ek)), (e) => e.code === 'bad_key', label);
    }
  }
  assert.ok(invalid > 0);
});

test('WASM ML-DSA-65 key generation matches NIST ACVP (seed xi -> pk)', async () => {
  for (const { v, label } of cases('ML-DSA-keyGen-FIPS204')) {
    const priv = await mldsa.importKey('raw-seed', bytes(v.seed), 'ML-DSA-65', false, ['sign']);
    const pub = await mldsa.getPublicKey(priv, ['verify']);
    assert.equal(hex(u8(await mldsa.exportKey('raw-public', pub))), v.pk.toUpperCase(), label);
  }
});

test('WASM ML-DSA-65 verification matches NIST ACVP (pure mode, every context)', async () => {
  // The app signs with an empty context; NIST's pure vectors mostly carry one, so the engine is
  // called with the vector's context, and the empty-context vectors also go through dsaVerify.
  const selected = cases('ML-DSA-sigVer-FIPS204', (g) => g.signatureInterface === 'external' && g.preHash === 'pure');
  let valid = 0; let invalid = 0;
  for (const { v, label } of selected) {
    const pub = await mldsa.importKey('raw-public', bytes(v.pk), 'ML-DSA-65', false, ['verify']);
    let ok;
    try { ok = await mldsa.verify({ name: 'ML-DSA-65', context: bytes(v.context) }, pub, bytes(v.signature), bytes(v.message)); } catch { ok = false; }
    assert.equal(ok, v.testPassed, label);
    if (!v.context) assert.equal(await dsaVerify(bytes(v.signature), bytes(v.message), bytes(v.pk)), v.testPassed, `${label} dsaVerify`);
    if (v.testPassed) valid += 1; else invalid += 1;
  }
  assert.ok(valid > 0 && invalid > 0, `both outcomes covered (${valid} valid, ${invalid} invalid)`);
});

// ----- 2. Cross-checks against the previous engine ---------------------------------------------

test('ML-KEM: WASM and noble interoperate in both directions', async () => {
  for (let i = 0; i < 5; i += 1) {
    const mine = await kemKeypair();
    assert.equal(mine.publicKey.length, KEY_SIZES.kemPublic);
    assert.equal(mine.secretKey.length, KEY_SIZES.kemSeed);
    assert.equal(hex(ml_kem768.keygen(mine.secretKey).publicKey), hex(mine.publicKey), 'same public key from the same seed');
    const toWasm = ml_kem768.encapsulate(mine.publicKey);
    assert.equal(hex(await kemDecapsulate(toWasm.cipherText, mine.secretKey)), hex(toWasm.sharedSecret));
    const theirs = ml_kem768.keygen();
    const toNoble = await kemEncapsulate(theirs.publicKey);
    assert.equal(hex(ml_kem768.decapsulate(toNoble.cipherText, theirs.secretKey)), hex(toNoble.sharedSecret));
  }
});

test('ML-DSA: WASM and noble verify each other\'s signatures; tampering is caught', async () => {
  const message = new TextEncoder().encode('cross-engine message');
  for (let i = 0; i < 3; i += 1) {
    const mine = await dsaKeypair();
    assert.equal(mine.secretKey.length, KEY_SIZES.dsaSeed);
    assert.equal(hex(ml_dsa65.keygen(mine.secretKey).publicKey), hex(mine.publicKey), 'same public key from the same seed');
    const sig = await dsaSign(message, mine.secretKey);
    assert.equal(ml_dsa65.verify(sig, message, mine.publicKey), true, 'noble accepts the WASM signature');
    const theirs = ml_dsa65.keygen();
    const nobleSig = ml_dsa65.sign(message, theirs.secretKey);
    assert.equal(await dsaVerify(nobleSig, message, theirs.publicKey), true, 'WASM accepts the noble signature');
    const bad = sig.slice(); bad[100] ^= 1;
    assert.equal(await dsaVerify(bad, message, mine.publicKey), false);
    assert.equal(await dsaVerify(sig, message.subarray(1), mine.publicKey), false);
    assert.equal(await dsaVerify(sig.subarray(1), message, mine.publicKey), false, 'wrong length is false, not a throw');
  }
});

test('X25519 and Ed25519 (WebCrypto) are byte-identical to noble', async () => {
  const message = new TextEncoder().encode('cross-engine message');
  for (let i = 0; i < 5; i += 1) {
    const a = await x25519Keypair();
    const b = await x25519Keypair();
    assert.equal(hex(nobleX.getPublicKey(a.secretKey)), hex(a.publicKey));
    assert.equal(hex(await x25519(a.secretKey, b.publicKey)), hex(nobleX.getSharedSecret(b.secretKey, a.publicKey)));
    const e = await ed25519Keypair();
    assert.equal(hex(nobleEd.getPublicKey(e.secretKey)), hex(e.publicKey));
    const sig = await ed25519Sign(message, e.secretKey);
    assert.equal(hex(sig), hex(nobleEd.sign(message, e.secretKey)), 'Ed25519 is deterministic: identical signatures');
    assert.equal(await ed25519Verify(sig, message, e.publicKey), true);
    const bad = sig.slice(); bad[0] ^= 1;
    assert.equal(await ed25519Verify(bad, message, e.publicKey), false);
  }
});

// ----- 3. Behaviour the protocol relies on ------------------------------------------------------

test('X25519 refuses low-order and malformed public keys', async () => {
  const { secretKey } = await x25519Keypair();
  const lowOrder = [
    new Uint8Array(32),                                   // 0
    Uint8Array.from([1, ...new Array(31).fill(0)]),        // 1
    bytes('e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800'), // order 8
    bytes('5f9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f1157'), // order 8
    bytes('ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f'), // p - 1
  ];
  for (const pub of lowOrder) await assert.rejects(x25519(secretKey, pub), (e) => e.code === 'bad_dh', hex(pub));
  await assert.rejects(x25519(secretKey, new Uint8Array(31)), (e) => e.code === 'bad_key');
});

test('ML-KEM and ML-DSA reject wrong-length inputs with a protocol error', async () => {
  await assert.rejects(kemEncapsulate(new Uint8Array(1183)), (e) => e.code === 'bad_key');
  await assert.rejects(kemDecapsulate(new Uint8Array(1088), new Uint8Array(63)), (e) => e.code === 'bad_key');
  await assert.rejects(kemDecapsulate(new Uint8Array(1087), new Uint8Array(64)), (e) => e.code === 'bad_key');
  await assert.rejects(dsaSign(new Uint8Array(1), new Uint8Array(31)), (e) => e.code === 'bad_key');
});

test('legacy expanded keys (created by the pure-JavaScript engine) keep working', async () => {
  const kem = ml_kem768.keygen();
  assert.equal(kem.secretKey.length, KEY_SIZES.kemLegacySecret);
  const sent = await kemEncapsulate(kem.publicKey);
  assert.equal(hex(await kemDecapsulate(sent.cipherText, kem.secretKey)), hex(sent.sharedSecret));

  const dsa = ml_dsa65.keygen();
  assert.equal(dsa.secretKey.length, KEY_SIZES.dsaLegacySecret);
  const message = new TextEncoder().encode('signed with a legacy key');
  assert.equal(await dsaVerify(await dsaSign(message, dsa.secretKey), message, dsa.publicKey), true);

  // Seed and expanded forms of the same key decapsulate identically, including forged ciphertexts.
  const seed = random(64);
  const expanded = ml_kem768.keygen(seed);
  const { cipherText } = ml_kem768.encapsulate(expanded.publicKey);
  cipherText[5] ^= 0x80;
  assert.equal(hex(await kemDecapsulate(cipherText, seed)), hex(await kemDecapsulate(cipherText, expanded.secretKey)));
});

test('an identity holding legacy expanded keys still produces valid hybrid signatures', async () => {
  const { generateIdentity, hybridSign, hybridVerify } = await import('../../src/protocol/identity.js');
  const { privateIdentity, bundle } = await generateIdentity('alice');
  const legacy = ml_dsa65.keygen();
  const b64 = (value) => Buffer.from(value).toString('base64');
  const oldPrivate = { ...privateIdentity, mldsa65: b64(legacy.secretKey) };
  const oldBundle = { ...bundle, mldsa65: b64(legacy.publicKey) };
  const message = new TextEncoder().encode('legacy identity');
  assert.equal(await hybridVerify(message, await hybridSign(message, oldPrivate), oldBundle), true);
});

test('v0.5 legacy key bundles (2400-byte expanded key) still unlock for the one-time migration', async () => {
  const { unlockLegacyBundle } = await import('../../src/protocol/legacy.js');
  const subtle = globalThis.crypto.subtle;
  const password = 'legacy-password-for-test';
  const salt = random(16); const iv = random(12);
  const material = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600_000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const { secretKey } = ml_kem768.keygen();
  const encrypted = u8(await subtle.encrypt({ name: 'AES-GCM', iv }, key, secretKey));
  const b64 = (value) => Buffer.from(value).toString('base64');
  const bundle = { version: 2, kdf: 'PBKDF2-HMAC-SHA-256', iterations: 600_000, salt: b64(salt), iv: b64(iv), encryptedPrivateKey: b64(encrypted) };
  assert.equal(hex(await unlockLegacyBundle(bundle, password)), hex(secretKey));
});

test('fallback engine (for runtimes without WebCrypto X25519/Ed25519) is interchangeable with WebCrypto', async (t) => {
  const { classicalEngines, setClassicalEngineForTests } = await import('../../src/protocol/primitives.js');
  t.after(() => setClassicalEngineForTests(null));
  assert.deepEqual(await classicalEngines(), { x25519: 'webcrypto', ed25519: 'webcrypto' }, 'Node has both natively');
  const message = new TextEncoder().encode('engine switch');
  for (let i = 0; i < 5; i += 1) {
    setClassicalEngineForTests('fallback');
    assert.deepEqual(await classicalEngines(), { x25519: 'javascript', ed25519: 'javascript' });
    const xa = await x25519Keypair(); const xb = await x25519Keypair();
    const ea = await ed25519Keypair();
    const fbShared = await x25519(xa.secretKey, xb.publicKey);
    const fbSig = await ed25519Sign(message, ea.secretKey);
    setClassicalEngineForTests('native');
    assert.equal(hex(await x25519(xb.secretKey, xa.publicKey)), hex(fbShared), 'same X25519 secret across engines');
    assert.equal(hex(await ed25519Sign(message, ea.secretKey)), hex(fbSig), 'same Ed25519 signature across engines');
    assert.equal(await ed25519Verify(fbSig, message, ea.publicKey), true);
    const nativeSig = await ed25519Sign(message, ea.secretKey);
    setClassicalEngineForTests('fallback');
    assert.equal(await ed25519Verify(nativeSig, message, ea.publicKey), true);
    const bad = nativeSig.slice(); bad[3] ^= 1;
    assert.equal(await ed25519Verify(bad, message, ea.publicKey), false);
  }
});

test('fallback engine refuses the same low-order X25519 keys and non-canonical Ed25519 signatures', async (t) => {
  const { setClassicalEngineForTests } = await import('../../src/protocol/primitives.js');
  t.after(() => setClassicalEngineForTests(null));
  setClassicalEngineForTests('fallback');
  const { secretKey } = await x25519Keypair();
  for (const pub of [new Uint8Array(32), Uint8Array.from([1, ...new Array(31).fill(0)]),
    bytes('e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800'),
    bytes('5f9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f1157'),
    bytes('ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f')]) {
    await assert.rejects(x25519(secretKey, pub), (e) => e.code === 'bad_dh', hex(pub));
  }
  // S >= L (malleable signature) must be refused, as strict RFC 8032 / WebCrypto does.
  const e = await ed25519Keypair();
  const message = new TextEncoder().encode('malleability');
  const sig = await ed25519Sign(message, e.secretKey);
  const L = (1n << 252n) + 27742317777372353535851937790883648493n;
  let s = 0n; for (let i = 63; i >= 32; i -= 1) s = (s << 8n) | BigInt(sig[i]);
  s += L; const forged = sig.slice();
  for (let i = 32; i < 64; i += 1) { forged[i] = Number(s & 0xffn); s >>= 8n; }
  for (const mode of ['fallback', 'native']) {
    setClassicalEngineForTests(mode);
    assert.equal(await ed25519Verify(forged, message, e.publicKey), false, `${mode} rejects S + L`);
  }
});
