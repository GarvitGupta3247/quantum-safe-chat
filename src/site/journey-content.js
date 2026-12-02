// Content for the "How it works" journey (journey.js). Pure data, so it can be checked in Node.
//
// Every scene and algorithm carries `evidence`: the source file and an exact snippet that implements
// what the text claims. test/unit/journey-claims.test.js fails if any snippet disappears, so the
// explainer cannot silently drift away from the code. Wording follows SECURITY.md; where the code
// cannot support a claim, the text marks it instead of making it.
//
// Status tags:
//   implemented  in this repository's code and exercised by its automated tests
//   conceptual   a simplified picture, not a literal mechanism
//   unverified   not independently reviewed or measured, or depends on how the app is deployed

export const STATUS = {
  implemented: { label: 'Implemented', help: 'In this repository’s code and covered by its automated tests.' },
  conceptual: { label: 'Conceptual', help: 'A simplified picture to explain the idea, not a literal mechanism.' },
  unverified: { label: 'Unverified', help: 'Not independently reviewed or measured, or depends on how the app is deployed.' },
};

export const ALGORITHMS = [
  {
    id: 'opaque', name: 'OPAQUE', label: 'Logs you in without sending your password',
    standard: 'RFC 9807 · ristretto255', engine: '@serenity-kit/opaque 1.1.0 (WebAssembly build of opaque-ke)',
    role: 'An asymmetric password-authenticated key exchange: the server stores a registration record, never the password, and both sides prove themselves. The client also gets an “export key” the server never sees.',
    caveat: 'Built on ristretto255, a classical group: OPAQUE itself is not post-quantum.',
    evidence: [{ file: 'src/protocol/client.js', has: 'opaque.client.finishLogin' }, { file: 'server/app.js', has: 'ristretto255 registration record' }],
  },
  {
    id: 'argon2id', name: 'Argon2id', label: 'Makes every password guess slow and memory-hungry',
    standard: 'RFC 9106 · 64 MiB, 3 passes', engine: 'Inside OPAQUE (WebAssembly)',
    role: 'Stretches the password before OPAQUE uses it, so each guess by someone holding the server database costs one 64 MiB Argon2id run. Parameters are fixed in the client so a server cannot ask for weaker ones.',
    evidence: [{ file: 'src/protocol/password.js', has: "'argon2id-custom': { iterations: 3, memory: 65536, parallelism: 1 }" }],
  },
  {
    id: 'hkdf', name: 'HKDF-SHA-256', label: 'Turns one secret into separate, labelled keys',
    standard: 'RFC 5869', engine: '@noble/hashes',
    role: 'Derives the vault key from the OPAQUE export key, the session secret from the handshake, the ratchet’s root and message keys, and the post-quantum epoch keys. Every use has its own label.',
    evidence: [{ file: 'src/protocol/vault.js', has: "hkdf(sha256, fromBase64Url(exportKey)" }, { file: 'src/protocol/pqxdh.js', has: 'hkdf(sha256, ikm' }],
  },
  {
    id: 'aesgcm', name: 'AES-256-GCM', label: 'Locks data and detects any tampering',
    standard: 'NIST SP 800-38D', engine: 'Browser WebCrypto',
    role: 'Authenticated encryption for every message, for the account vault and for the vault key. Each message uses a fresh random 96-bit nonce; its header is bound in as associated data.',
    evidence: [{ file: 'src/protocol/ratchet.js', has: "{ name: 'AES-GCM', iv: fromBase64(header.nonce, 12), additionalData: ad }" }, { file: 'src/protocol/vault.js', has: "name: 'AES-GCM', iv, additionalData: ad" }],
  },
  {
    id: 'ed25519', name: 'Ed25519', label: 'The classical half of every signature',
    standard: 'RFC 8032', engine: 'Native WebCrypto, JavaScript fallback on older browsers',
    role: 'Signs identities, prekeys and every message together with ML-DSA-65. A signature only counts if both halves verify.',
    evidence: [{ file: 'src/protocol/identity.js', has: 'return edOk === true && mlOk === true;' }, { file: 'src/protocol/primitives.js', has: "subtle().sign({ name: 'Ed25519' }" }],
  },
  {
    id: 'mldsa', name: 'ML-DSA-65', label: 'The post-quantum half of every signature',
    standard: 'FIPS 204', engine: 'mldsa-wasm 0.0.4 (WebAssembly build of PQCA mldsa-native)',
    role: 'A lattice-based signature designed to resist quantum computers. Forging a message would need Ed25519 and ML-DSA-65 both broken.',
    evidence: [{ file: 'src/protocol/primitives.js', has: "const DSA = 'ML-DSA-65';" }, { file: 'src/protocol/identity.js', has: 'dsaSign(message, fromBase64(privateIdentity.mldsa65' }],
  },
  {
    id: 'x25519', name: 'X25519', label: 'Classical key agreement',
    standard: 'RFC 7748', engine: 'Native WebCrypto, JavaScript fallback on older browsers',
    role: 'Elliptic-curve Diffie–Hellman. Used three or four times in the handshake and again at every ratchet step. Low-order public keys are refused.',
    evidence: [{ file: 'src/protocol/pqxdh.js', has: 'dh(myPrivate.x25519, spk.pub), dh(ekPriv, peerBundle.x25519), dh(ekPriv, spk.pub)' }, { file: 'src/protocol/primitives.js', has: "X25519 produced an all-zero secret." }],
  },
  {
    id: 'mlkem', name: 'ML-KEM-768', label: 'Post-quantum key exchange',
    standard: 'FIPS 203', engine: 'mlkem-wasm 0.0.7 (WebAssembly build of PQCA mlkem-native)',
    role: 'A lattice-based key-encapsulation mechanism: anyone can lock a fresh secret to a public key; only the private key opens it. Used once in the handshake and repeatedly by the post-quantum ratchet.',
    evidence: [{ file: 'src/protocol/pqxdh.js', has: 'await kemEncapsulate(fromBase64(pq.pub, SIZES.kemPublic))' }, { file: 'src/protocol/pqratchet.js', has: 'await kemEncapsulate(ek)' }],
  },
  {
    id: 'hmac', name: 'HMAC-SHA-256', label: 'Steps the chain to the next message key',
    standard: 'RFC 2104 · FIPS 198-1', engine: '@noble/hashes',
    role: 'The Double Ratchet’s chain function: each step yields one message key and the next chain key, and the old chain key is discarded.',
    evidence: [{ file: 'src/protocol/ratchet.js', has: 'hmac(sha256, ck, Uint8Array.of(0x02))' }],
  },
  {
    id: 'sha2', name: 'SHA-256 · SHA-512', label: 'Fingerprints and safety numbers',
    standard: 'FIPS 180-4', engine: '@noble/hashes',
    role: 'SHA-256 fingerprints each identity; the 60-digit safety number is 1,024 rounds of SHA-512 over both fingerprints, so two people can compare it out loud.',
    evidence: [{ file: 'src/protocol/identity.js', has: 'for (let i = 0; i < 1024; i += 1) digest = sha512(digest);' }, { file: 'src/protocol/identity.js', has: "toHex(sha256(encodeCanonical('QSC-IDENTITY-FP-v1'" }],
  },
  {
    id: 'tls', name: 'TLS 1.3 · X25519MLKEM768', label: 'Hybrid post-quantum transport (HTTPS mode)',
    standard: 'draft-ietf-tls-ecdhe-mlkem', engine: 'Node.js / OpenSSL ≥ 3.5, when the server runs its own HTTPS',
    role: 'A second, separate layer around the connection. It protects the session cookie, metadata and the app’s own code in transit. Message text is already end-to-end encrypted underneath it.',
    caveat: 'Only when the server terminates TLS itself. A hosting proxy decides its own groups; not verified for any real deployment.',
    evidence: [{ file: 'server/app.js', has: "export const PQ_TLS_GROUPS = 'X25519MLKEM768:X25519:P-256';" }],
  },
];

// Stage state per scene. marker: 0 = sender, 0.5 = relay, 1 = recipient. sealed: packet locked.
// show: stage overlays visible in this scene. focus: which node is lit.
export const SCENES = [
  {
    id: 'compose', eyebrow: 'On your device', title: 'It starts with you',
    body: 'You type a message. Until it is encrypted it exists only in this browser’s memory. What leaves your device is always the sealed packet, never the text.',
    algos: [],
    stage: { marker: 0, sealed: 0, focus: ['sender'], show: ['draft'] },
    status: [
      ['implemented', 'The text is encrypted on your device; the server is only ever sent the sealed packet.'],
      ['unverified', 'The encrypting code is itself delivered by the server. A malicious server could ship altered JavaScript; this is the main limit of any browser-based encryption.'],
    ],
    tech: [
      'Messages are 1–2,000 characters, wrapped as JSON and padded (ISO/IEC 7816-4) to a multiple of 256 bytes, so the relay only sees a size bucket.',
      'Sending is one function: <code>encryptEnvelope()</code> in <code>src/protocol/envelope.js</code>.',
      'Serving tampered client code is outside the protocol’s threat model; see SECURITY.md §6.1.',
    ],
    evidence: [{ file: 'src/protocol/envelope.js', has: "out[bytes.length] = 0x80; // ISO/IEC 7816-4 padding" }],
  },
  {
    id: 'unlock', eyebrow: 'Your keys', title: 'Your keys unlock, locally',
    body: 'Your private keys live in an encrypted vault on the server. Signing in with OPAQUE proves you know your password without sending it, and gives your browser a key that only it can compute. That key opens the vault, here, on your device.',
    algos: ['opaque', 'argon2id', 'hkdf', 'aesgcm'],
    stage: { marker: 0, sealed: 0, focus: ['sender', 'server'], show: ['vault'] },
    status: [
      ['implemented', 'The password, the OPAQUE export key and your private keys never cross the network. Tested against an attacker holding the database and recorded traffic.'],
      ['unverified', 'OPAQUE runs on a classical group. A future quantum computer plus recorded logins could allow password guessing, still slowed by Argon2id per guess.'],
    ],
    tech: [
      'OPAQUE (RFC 9807, ristretto255) via <code>@serenity-kit/opaque</code>; Argon2id 64 MiB, t = 3, p = 1, fixed in <code>src/protocol/password.js</code>.',
      'Export key → HKDF-SHA-256 → key-encryption key, which unwraps a random 256-bit data key; the data key opens the vault with AES-256-GCM. The username and vault version are bound in as associated data (<code>src/protocol/vault.js</code>).',
      'The server stores only the OPAQUE record and vault ciphertext. Tests: <code>test/integration/attack-key-custody.test.js</code>.',
    ],
    evidence: [{ file: 'src/protocol/vault.js', has: 'export async function deriveKek(exportKey, username)' }, { file: 'test/integration/attack-key-custody.test.js', has: 'test(' }],
  },
  {
    id: 'identity', eyebrow: 'Who’s who', title: 'Knowing who’s on the other end',
    body: 'Every account has a long-term identity: one classical and one post-quantum signing key, plus a key-agreement key. Your app remembers a contact’s identity the first time and blocks sending if it ever changes. Comparing the 60-digit safety number with them proves nobody is in the middle.',
    algos: ['ed25519', 'mldsa', 'sha2'],
    stage: { marker: 0, sealed: 0, focus: ['sender', 'recipient'], show: ['identity'] },
    status: [
      ['implemented', 'Identity bundles are self-signed with both keys and bound to the username; changed keys trigger a blocking warning.'],
      ['unverified', 'The very first contact is “trust on first use”: until you compare safety numbers, a malicious server could substitute keys at that first moment.'],
    ],
    tech: [
      'Bundle signature covers username, Ed25519 key, ML-DSA-65 key, X25519 key and creation time (<code>identityPayload()</code> in <code>src/protocol/identity.js</code>).',
      'Fingerprint: SHA-256 over a canonical encoding of the same keys. Safety number: 1,024 rounds of SHA-512 per person, two 30-digit halves ordered by username.',
      'Pins and the “verified” mark live inside the encrypted vault, not on the server.',
    ],
    evidence: [{ file: 'src/protocol/identity.js', has: "encodeCanonical('QSC-IDENTITY-v1'" }, { file: 'src/protocol/envelope.js', has: "identity key changed. Verify it before sending." }],
  },
  {
    id: 'prekeys', eyebrow: 'Starting a conversation', title: 'Fetching their published keys',
    body: 'Your contact may be offline, so they published “prekeys” in advance. Your app downloads them from the server’s directory and checks every signature before using any of them.',
    algos: ['x25519', 'mlkem', 'ed25519', 'mldsa'],
    stage: { marker: 0, sealed: 0, focus: ['sender', 'server'], show: ['prekeys'] },
    status: [
      ['implemented', 'The signed X25519 prekey and the ML-KEM-768 prekey must carry a valid hybrid signature, or the app refuses to send.'],
      ['unverified', 'The server can withhold one-time prekeys. The first message then relies on the signed prekeys alone, which weakens forward secrecy for that message.'],
    ],
    tech: [
      'A bundle holds: the identity, a signed X25519 prekey (rotated at least weekly, judged by the device’s own clock), a signed ML-KEM-768 prekey (one-time when available, otherwise a last-resort key) and, when available, an X25519 one-time prekey.',
      'Checked in <code>verifyPeerPrekeys()</code>, <code>src/protocol/envelope.js</code>.',
    ],
    evidence: [{ file: 'src/protocol/envelope.js', has: 'async function verifyPeerPrekeys(prekeys, peer)' }, { file: 'src/protocol/envelope.js', has: 'export const SIGNED_PREKEY_ROTATION_MS = 7 * 24 * 60 * 60 * 1000;' }],
  },
  {
    id: 'handshake', eyebrow: 'The handshake', title: 'Two locks on one secret: PQXDH',
    body: 'Your device combines three or four classical X25519 exchanges with one post-quantum ML-KEM-768 encapsulation, and mixes them into a single shared secret. Recovering it means breaking both kinds of maths.',
    algos: ['x25519', 'mlkem', 'hkdf'],
    stage: { marker: 0, sealed: 0, focus: ['sender'], show: ['handshake'] },
    status: [
      ['implemented', 'Follows Signal’s PQXDH (revision 3) with X25519, SHA-256 and ML-KEM-768; the deviations are documented in the code.'],
      ['unverified', 'This composition, including its deviations, has not been independently reviewed or formally analysed.'],
    ],
    tech: [
      'DH1 = IK<sub>A</sub>·SPK<sub>B</sub>, DH2 = EK<sub>A</sub>·IK<sub>B</sub>, DH3 = EK<sub>A</sub>·SPK<sub>B</sub>, DH4 = EK<sub>A</sub>·OPK<sub>B</sub> when a one-time prekey exists; (ct, ss) = ML-KEM-768.Encaps(PQPK<sub>B</sub>).',
      'SK = HKDF-SHA-256(0xFF×32 ‖ DH1…DH4 ‖ ss), with the info string also binding SHA-256 of the ML-KEM key and ciphertext and the prekey IDs.',
      'Deviation from Signal: prekeys are signed with the hybrid Ed25519 + ML-DSA-65 signature instead of XEdDSA. Code: <code>src/protocol/pqxdh.js</code>.',
    ],
    evidence: [{ file: 'src/protocol/pqxdh.js', has: "const PQXDH_INFO_LABEL = 'QSC_PQXDH_CURVE25519_SHA-256_ML-KEM-768';" }, { file: 'src/protocol/pqxdh.js', has: 'new Uint8Array(32).fill(0xff)' }],
  },
  {
    id: 'ratchet', eyebrow: 'Every message', title: 'A fresh key for every message',
    body: 'The shared secret seeds two ratchets that turn side by side. The classical Double Ratchet gives each message its own key and throws old keys away. A post-quantum ML-KEM ratchet keeps refreshing the mix, so a conversation can recover after a key leaks, even against an attacker who can break X25519.',
    algos: ['x25519', 'hmac', 'hkdf', 'mlkem'],
    stage: { marker: 0, sealed: 0, focus: ['sender'], show: ['ratchet'] },
    status: [
      ['implemented', 'Used keys are deleted (forward secrecy); each message key needs both ratchets. Covered by the ratchet and session-security tests.'],
      ['unverified', 'The post-quantum ratchet is modelled on Signal’s SPQR but is a new, simplified design (no erasure-coded chunking, strict turn-taking). It has not been formally analysed.'],
    ],
    tech: [
      'Double Ratchet (Signal rev. 4): root step HKDF-SHA-256, chain step HMAC-SHA-256 (0x01 → message key, 0x02 → next chain key).',
      'Message key = HKDF-SHA-256(Double Ratchet key, salt = current post-quantum epoch key). Epochs advance as the two sides take turns sending an ML-KEM-768 public key (1,184 B) and a ciphertext (1,088 B) in message headers.',
      'Epoch keys older than 32 epochs are deleted; at most 256 skipped keys per chain. Code: <code>src/protocol/ratchet.js</code>, <code>src/protocol/pqratchet.js</code>.',
    ],
    evidence: [{ file: 'src/protocol/ratchet.js', has: "const TR_MK_INFO = utf8('QSC-TR-MESSAGE-KEY-v1');" }, { file: 'src/protocol/pqratchet.js', has: 'export const PQ_KEEP_EPOCHS = 32;' }],
  },
  {
    id: 'seal', eyebrow: 'Sealing', title: 'Locked, then signed',
    body: 'The padded message is encrypted with AES-256-GCM. The routing details (who, to whom, when) travel in the clear so the relay can deliver it, but they are locked into the encryption and covered by a two-part signature, so nobody can quietly change them.',
    algos: ['aesgcm', 'ed25519', 'mldsa'],
    stage: { marker: 0, sealed: 1, focus: ['sender'], show: ['seal'] },
    status: [
      ['implemented', 'Changing any header field, the ciphertext or either signature makes the recipient reject the packet. Covered by the protocol attack tests.'],
    ],
    tech: [
      'AES-256-GCM with a random 96-bit nonce carried in the signed header; associated data = session data + every header field, including the post-quantum ratchet fields.',
      'Signature = Ed25519 + ML-DSA-65 over all header fields and the ciphertext. The ML-DSA-65 signature alone is 3,309 bytes.',
      'Code: <code>signPacket()</code> and <code>associatedData()</code> in <code>src/protocol/envelope.js</code>; tests in <code>test/integration/attack-protocol.test.js</code>.',
    ],
    evidence: [{ file: 'src/protocol/envelope.js', has: "encodeCanonical('QSC-ENVELOPE-SIG-v1'" }, { file: 'test/integration/attack-protocol.test.js', has: 'test(' }],
  },
  {
    id: 'transit', eyebrow: 'In transit', title: 'Across the network',
    body: 'The sealed packet travels over a WebSocket to the relay. When the server runs its built-in HTTPS mode, the connection itself also uses hybrid post-quantum TLS: a second, separate layer that protects metadata and your sign-in cookie.',
    algos: ['tls'],
    stage: { marker: 0.5, sealed: 1, focus: ['server'], show: ['tunnel'] },
    live: 'connection',
    status: [
      ['implemented', 'In HTTPS mode the server offers TLS 1.3 with X25519MLKEM768 first; a browser test checks this from Chrome itself.'],
      ['unverified', 'Not verified for any real hosted deployment: a hosting proxy that handles TLS chooses its own settings. Plain http://localhost has no TLS at all.'],
      ['conceptual', 'The arc is a picture. Real packets take ordinary internet routes.'],
    ],
    tech: [
      'Groups offered: X25519MLKEM768, then X25519 and P-256 as classical fallbacks; <code>TLS_PQ_ONLY=1</code> refuses clients without the hybrid group.',
      'If TLS were broken, an attacker would learn metadata and could steal the session cookie, but message text stays end-to-end encrypted.',
      'Code: <code>tlsServerOptions()</code> in <code>server/app.js</code>; test: <code>npm run test:browser:tls</code>.',
    ],
    evidence: [{ file: 'server/app.js', has: "minVersion: 'TLSv1.3'" }, { file: 'test/browser/e2e.mjs', has: 'TLS 1.3 X25519MLKEM768' }],
  },
  {
    id: 'relay', eyebrow: 'At the relay', title: 'A relay, not a reader',
    body: 'The server checks that the sender is signed in, queues the packet, hands it over when the recipient connects, and deletes it once they confirm receipt. It moves sealed packets; it cannot open them.',
    algos: [],
    stage: { marker: 0.5, sealed: 1, focus: ['server'], show: ['serverView'] },
    serverView: true,
    status: [
      ['implemented', 'Packets are deleted on delivery and expire after 30 days if undelivered; there is no per-message server logging.'],
      ['unverified', 'A malicious server can still drop or delay messages, see metadata, and serve modified app code.'],
    ],
    tech: [
      'Queue deletion on the recipient’s acknowledgement and the 30-day expiry: <code>server/app.js</code>.',
      'Not implemented: sealed sender, cover traffic, private contact discovery, hidden presence (SECURITY.md §7).',
    ],
    evidence: [{ file: 'server/app.js', has: 'const QUEUE_TTL_MS = 30 * 24 * 60 * 60 * 1000;' }, { file: 'server/app.js', has: "message?.type === 'ack'" }],
  },
  {
    id: 'open', eyebrow: 'On their device', title: 'Checked first, then opened',
    body: 'The recipient’s app checks everything before decrypting: both signatures, the remembered identity, and that this exact message hasn’t been seen before. Then it repeats the handshake and ratchet steps from its side, decrypts, and deletes the keys it no longer needs.',
    algos: ['ed25519', 'mldsa', 'mlkem', 'x25519', 'hkdf', 'hmac', 'aesgcm'],
    stage: { marker: 1, sealed: 0, focus: ['recipient'], show: ['open'] },
    status: [
      ['implemented', 'Forged, replayed or relabelled packets are rejected without changing any saved state. One-time prekeys are deleted only after the first message authenticates.'],
    ],
    tech: [
      'Order: strict schema check → recipient, conversation and timestamp checks → replay check by message ID → identity pin → both signatures → handshake response (ML-KEM-768 decapsulation) or ratchet step → AES-256-GCM decrypt → unpad.',
      'An invalid ML-KEM ciphertext does not error; it yields an unrelated secret, which AES-GCM then rejects.',
      'Code: <code>openEnvelope()</code> in <code>src/protocol/envelope.js</code>; tests in <code>test/integration/session-security.test.js</code>.',
    ],
    evidence: [{ file: 'src/protocol/envelope.js', has: 'export async function openEnvelope(vault, packet' }, { file: 'src/protocol/envelope.js', has: 'One-time prekeys are deleted only after the first message authenticated successfully.' }],
  },
];

// What the relay can and cannot see (SECURITY.md §7).
export const SERVER_VIEW = {
  sees: [
    'Account names and when they were created',
    'Who messages whom, and when',
    'Approximate size (256-byte buckets)',
    'Who is online',
    'IP addresses and sign-in times',
    'Size and timing of vault updates',
  ],
  blind: [
    'Message text',
    'Your password and OPAQUE export key',
    'Private keys and ratchet state',
    'Your contact list and history (inside the vault)',
  ],
};

// The closing ledger. Every line is backed by SECURITY.md.
export const LEDGER = {
  implemented: [
    'Hybrid identities: Ed25519 + ML-DSA-65, both must verify',
    'PQXDH handshake: X25519 + ML-KEM-768',
    'Double Ratchet plus a post-quantum ML-KEM-768 ratchet',
    'OPAQUE sign-in with Argon2id; password never sent',
    'Server stores only encrypted vaults and queued ciphertext',
    'Replay, relabelling and tampering rejected',
    'NIST known-answer tests for ML-KEM-768 and ML-DSA-65',
  ],
  conceptual: [
    'The flight path, devices and relay are pictures, not network topology',
    'Animations show order, not timing or real data sizes',
    'Algorithm illustrations are metaphors for the maths',
  ],
  unverified: [
    'No independent audit of the protocol or the code',
    'PQXDH deviations and the SPQR-style ratchet are not formally analysed',
    'Constant-time behaviour of the WebAssembly engines was not measured',
    'Post-quantum TLS not verified for any real hosted deployment',
    'OPAQUE login is not post-quantum',
    'First contact is trust-on-first-use until safety numbers are compared',
    'The server delivers the app’s code and could change it',
  ],
};

export const INTRO = {
  eyebrow: 'How it works',
  title: ['Where does', 'your message go?'],
  lede: 'Press play: one message travels from you to them in 36 seconds. No jargon.',
  honesty: '“Post-quantum” here means the app uses NIST’s standardised ML-KEM-768 and ML-DSA-65 alongside classical algorithms, so an attacker would need to break both. It does not mean unbreakable, and this research prototype has not been independently audited.',
  // The one line of fine print under the story, for everyone.
  fineprint: 'A research prototype, not yet independently audited. “Built to resist quantum computers” means harder to break, not unbreakable.',
};
