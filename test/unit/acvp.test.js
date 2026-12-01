// NIST ACVP known-answer tests for the post-quantum primitives the app uses: ML-KEM-768 (FIPS 203)
// and ML-DSA-65 (FIPS 204), run against the same @noble/post-quantum functions the protocol code
// calls. Vectors: test/vectors/acvp (filtered from usnistgov/ACVP-Server; see each file's `source`
// and scripts/extract-acvp-vectors.mjs). Each case feeds NIST's inputs, including NIST's fixed
// randomness where the algorithm is normally randomized, and requires byte-identical outputs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { sha224, sha256, sha384, sha512, sha512_224, sha512_256 } from '@noble/hashes/sha2.js';
import { sha3_224, sha3_256, sha3_384, sha3_512, shake128_32, shake256_64 } from '@noble/hashes/sha3.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../vectors/acvp/${name}.json`, import.meta.url), 'utf8'));
const bytes = (hex = '') => Uint8Array.from(Buffer.from(hex, 'hex'));
const hex = (value) => Buffer.from(value).toString('hex').toUpperCase();
const concat = (a, b) => { const out = new Uint8Array(a.length + b.length); out.set(a); out.set(b, a.length); return out; };
const throws = (fn) => { try { fn(); return false; } catch { return true; } };

// FIPS 204 pre-hash functions (SHAKE128/256 with 256/512-bit outputs).
const HASHES = {
  'SHA2-224': sha224, 'SHA2-256': sha256, 'SHA2-384': sha384, 'SHA2-512': sha512,
  'SHA2-512/224': sha512_224, 'SHA2-512/256': sha512_256,
  'SHA3-224': sha3_224, 'SHA3-256': sha3_256, 'SHA3-384': sha3_384, 'SHA3-512': sha3_512,
  'SHAKE-128': shake128_32, 'SHAKE-256': shake256_64,
};

function each(file, run) {
  const vectors = load(file);
  let count = 0;
  for (const group of vectors.testGroups) {
    for (const vector of group.tests) {
      run(group, vector, `${file} tg${group.tgId} tc${vector.tcId}`);
      count += 1;
    }
  }
  assert.ok(count > 0, `${file} has vectors`);
  return count;
}

test('ACVP ML-KEM-768 key generation (FIPS 203 KeyGen with fixed d, z)', () => {
  each('ML-KEM-keyGen-FIPS203', (_group, v, label) => {
    const { publicKey, secretKey } = ml_kem768.keygen(concat(bytes(v.d), bytes(v.z)));
    assert.equal(hex(publicKey), v.ek.toUpperCase(), `${label} ek`);
    assert.equal(hex(secretKey), v.dk.toUpperCase(), `${label} dk`);
  });
});

test('ACVP ML-KEM-768 encapsulation, decapsulation (incl. implicit rejection) and key checks', () => {
  const seen = {};
  each('ML-KEM-encapDecap-FIPS203', (group, v, label) => {
    seen[group.function] = (seen[group.function] ?? 0) + 1;
    if (group.function === 'encapsulation') {
      const { cipherText, sharedSecret } = ml_kem768.encapsulate(bytes(v.ek), bytes(v.m));
      assert.equal(hex(cipherText), v.c.toUpperCase(), `${label} c`);
      assert.equal(hex(sharedSecret), v.k.toUpperCase(), `${label} k`);
    } else if (group.function === 'decapsulation') {
      // Includes modified ciphertexts: the expected k is then FIPS 203's implicit-rejection value.
      assert.equal(hex(ml_kem768.decapsulate(bytes(v.c), bytes(v.dk))), v.k.toUpperCase(), `${label} k`);
    } else if (group.function === 'encapsulationKeyCheck') {
      // FIPS 203 section 7.2 input check: a malformed encapsulation key must be refused.
      assert.equal(throws(() => ml_kem768.encapsulate(bytes(v.ek))), !v.testPassed, `${label} ek check`);
    } else if (group.function === 'decapsulationKeyCheck') {
      // FIPS 203 section 7.3 input check on the decapsulation key (length and H(ek) consistency).
      const ciphertext = new Uint8Array(1088);
      assert.equal(throws(() => ml_kem768.decapsulate(ciphertext, bytes(v.dk))), !v.testPassed, `${label} dk check`);
    } else {
      assert.fail(`unexpected function ${group.function}`);
    }
  });
  for (const fn of ['encapsulation', 'decapsulation', 'encapsulationKeyCheck', 'decapsulationKeyCheck']) assert.ok(seen[fn] > 0, `${fn} covered`);
});

test('ACVP ML-DSA-65 key generation (FIPS 204 KeyGen with fixed seed)', () => {
  each('ML-DSA-keyGen-FIPS204', (_group, v, label) => {
    const { publicKey, secretKey } = ml_dsa65.keygen(bytes(v.seed));
    assert.equal(hex(publicKey), v.pk.toUpperCase(), `${label} pk`);
    assert.equal(hex(secretKey), v.sk.toUpperCase(), `${label} sk`);
  });
});

// @noble/post-quantum refuses pre-hash functions whose collision strength (half the digest size)
// is below the parameter set's security level, 192 bits for ML-DSA-65; NIST's vectors deliberately
// include weaker ones (e.g. SHA2-256). Those cases must be refused, the rest must match exactly.
const ML_DSA_65_STRENGTH = 192;
const tooWeak = (v) => (HASHES[v.hashAlg].outputLen * 8) / 2 < ML_DSA_65_STRENGTH;
const refusedForStrength = (error) => /security strength too low/i.test(error?.message ?? '');

function signer(group, v) {
  if (group.signatureInterface === 'internal') return { api: ml_dsa65.internal, input: group.externalMu ? bytes(v.mu) : bytes(v.message), opts: group.externalMu ? { externalMu: true } : {} };
  if (group.preHash === 'preHash') return { api: ml_dsa65.prehash(HASHES[v.hashAlg]), input: bytes(v.message), opts: { context: bytes(v.context) } };
  return { api: ml_dsa65, input: bytes(v.message), opts: { context: bytes(v.context) } };
}

test('ACVP ML-DSA-65 signature generation: pure (the app\'s mode), pre-hash, internal and external-mu; deterministic and hedged', () => {
  const modes = new Set();
  let refused = 0;
  each('ML-DSA-sigGen-FIPS204', (group, v, label) => {
    if (group.preHash === 'preHash') {
      assert.ok(HASHES[v.hashAlg], `${label}: hash ${v.hashAlg} mapped`);
      if (tooWeak(v)) {
        assert.throws(() => signer(group, v).api.sign(bytes(v.message), bytes(v.sk), { context: bytes(v.context) }), refusedForStrength, `${label}: ${v.hashAlg} refused`);
        refused += 1;
        return;
      }
    }
    const { api, input, opts } = signer(group, v);
    const signature = api.sign(input, bytes(v.sk), { ...opts, extraEntropy: group.deterministic ? false : bytes(v.rnd) });
    assert.equal(hex(signature), v.signature.toUpperCase(), label);
    modes.add(`${group.signatureInterface}/${group.preHash}/${group.externalMu}/${group.deterministic}`);
  });
  assert.ok(modes.has('external/pure/false/false'), 'hedged pure signing (what identity.js uses) is covered');
  assert.ok(modes.has('external/preHash/false/true'), 'pre-hash signing with an accepted hash is covered');
  assert.ok(refused > 0, 'weak pre-hash functions are refused');
});

test('ACVP ML-DSA-65 signature verification accepts exactly the valid signatures', () => {
  let valid = 0;
  let invalid = 0;
  each('ML-DSA-sigVer-FIPS204', (group, v, label) => {
    if (group.preHash === 'preHash' && tooWeak(v)) {
      assert.throws(() => signer(group, v).api.verify(bytes(v.signature), bytes(v.message), bytes(v.pk), { context: bytes(v.context) }), refusedForStrength, `${label}: ${v.hashAlg} refused`);
      return;
    }
    const { api, input, opts } = signer(group, v);
    let ok;
    try { ok = api.verify(bytes(v.signature), input, bytes(v.pk), opts); } catch { ok = false; }
    assert.equal(ok, v.testPassed, label);
    if (v.testPassed) valid += 1; else invalid += 1;
  });
  assert.ok(valid > 0 && invalid > 0, 'both valid and invalid signatures are exercised');
});
