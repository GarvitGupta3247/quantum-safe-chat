# Security design and threat model — QuantumSafe Chat v0.6.0

**Status: research prototype. Not independently audited. Do not use it for sensitive communication.**
This document describes what the code in this repository actually does, which properties it is
designed and tested to provide, and — just as importantly — what it does not protect against.

## 1. Components and trust boundaries

| Component | Holds | Trusted for |
| --- | --- | --- |
| Browser client (`src/`) | Password (transiently), OPAQUE export key, vault data key, all private keys, ratchet state, plaintext | Everything. A compromised client defeats every protection below. |
| Server (`server/app.js`) | OPAQUE registration records + server setup, encrypted vaults, public identity/prekey directory, queued ciphertext, in-memory sessions | **Availability and routing only.** It is *not* trusted for confidentiality, message integrity, sender identity, or key authenticity — with the exceptions in §6. |
| Network / TLS terminator | Transport | Hiding metadata from network observers; delivering the client code unmodified (§6.1). |

## 2. Protocol overview

### 2.1 Authentication and key custody (fixes audit F1, F5, F6)
* **OPAQUE** (RFC 9807, via `@serenity-kit/opaque` = the `opaque-ke` Rust crate compiled to WASM,
  ristretto255). Registration and login never send the password or anything from which it can be
  computed without guessing. Code: `src/protocol/client.js` (`register`, `login`), `server/app.js`
  (`/api/auth/*`).
* **Argon2id key stretching inside OPAQUE**: 64 MiB, t=3, p=1 (RFC 9106 §4 second recommendation,
  p=1 because WASM is single-threaded). Parameters are fixed in the client
  (`src/protocol/password.js`), so a server cannot request weaker stretching. Measured cost: ~160 ms
  per evaluation in Node 25 and ~0.3 s for a full browser login (Chrome 2026, development laptop).
* **Vault**: the OPAQUE *export key* (client-only) → HKDF-SHA-256 → key-encryption key (KEK) →
  wraps a random 256-bit data key (DEK) → AES-256-GCM encrypts the vault (identity keys, prekeys,
  ratchet sessions, pinned contacts, message history, outbox). The vault version and username are
  bound into the AEAD associated data. Code: `src/protocol/vault.js`.
* **Password policy** (client-side only — the server never sees the password): ≥12 characters,
  ≤256, not on a small common-password list, must not contain the username, ≥5 distinct characters.
* **Online guessing without account lockout**: OPAQUE lets the *client* detect a wrong password, so
  the server can only count login starts. Limits per 15 minutes (`429`): 60 per IP; for a browser
  that has logged in to the account before (it holds a random `qsc_device` cookie, stored
  server-side as a hash, ≤10 per account), 10 in its own bucket; for any other browser, 10 per
  (account, IP) and 30 per account. An attacker can therefore exhaust only the budget of *new*
  browsers for an account; the user's existing browsers keep working.
* **Account creation**: `register/finish` requires a single-use ticket from `register/start`
  (20 per IP per 15 minutes, 5-minute expiry), a well-formed 192-byte OPAQUE record, and a new
  vault of at most 2 MB. Client IPs come from `X-Forwarded-For` only when `TRUST_PROXY` is set.
* **Password change**: requires a fresh OPAQUE login (< 5 minutes), registers a new OPAQUE record,
  **rotates the DEK** and re-encrypts the vault, and revokes all other sessions.
* **Forgotten password**: *no recovery.* Nobody — including the operator — can decrypt the vault
  without the password. The user must create a new account (new identity; contacts see a new key).
  Recovery codes would be a reasonable future addition; they are not implemented.
* **Multi-device**: one active device per account. A new login revokes other sessions and closes
  their sockets (`displaced`). Vault writes use compare-and-swap on the version number, so a stale
  device cannot overwrite newer ratchet state. Moving between devices works because the vault is
  stored (encrypted) on the server. Simultaneous multi-device use is not supported.

### 2.2 Identity and key authentication (fixes F2)
* Each account has a **hybrid signing identity**: Ed25519 + ML-DSA-65 (FIPS 204), plus an X25519
  identity DH key. A signature is valid only if *both* components verify (`hybridVerify`), so a
  forgery requires breaking both a classical and a post-quantum scheme (and defends against an
  implementation flaw in either library).
* The identity bundle is **self-signed and binds the username** (`QSC-IDENTITY-v1`). The server
  verifies it at registration (to reject garbage) but clients never rely on the server for trust.
* **Pinning (TOFU)**: the first identity seen for a contact is pinned in the encrypted vault, so the
  pin follows the user to new devices. Any later mismatch — in the directory, in a prekey bundle,
  or in an incoming message — is recorded as a pending change, **blocks sending**, and quarantines
  incoming messages. The user must explicitly accept the new key; it is then pinned as *unverified*.
* **Verification**: a 60-digit **safety number** (iterated SHA-512 over both identity
  fingerprints) is shown for every conversation. Users compare it out of band and mark the contact
  *verified*. Every received message shows whether its sender is verified or merely TOFU-pinned.
* **First-contact cross-check**: a session-establishment message from a never-seen sender must
  carry the same identity that the directory publishes.

### 2.2a Contacts: request and accept
Two accounts can talk only after one sends a contact request and the other accepts it. It is
enforced twice, so neither side has to trust the other:

* **On the relay** (`server/app.js`): the request/accept state is a per-pair record holding the two
  usernames, the state and a timestamp; no keys or content. Until a pair is accepted the relay
  answers *404* for the other's identity and prekeys (so no session can start and no one-time
  prekeys can be drained by strangers), refuses to relay packets between them, never delivers
  anything queued between them, and does not list them or tell either about the other's presence.
  Unknown and non-contact usernames get the same answer. Removing a contact (or declining or
  cancelling a request) deletes the record and drops every undelivered packet between the two.
* **On each device** (`src/protocol/client.js`): the list of people this account asked or accepted
  is kept in the encrypted vault (`allowed`), which the server cannot read or change. Every incoming
  packet whose sender is not on that list is dropped *before* any directory lookup, decryption or
  pinning, and logged as `not_a_contact`; sending to someone not on it is refused locally. If the
  relay claims someone is a contact who is not on the list, the app shows them as a request to
  confirm, not as a contact. A dishonest server can therefore withhold or fake request records, but
  it cannot make a stranger's message appear (`test/integration/contacts.test.js`).

Sending a request reveals whether the username exists, as signing up already does. Requests are
rate limited (30 per hour per account) and capped (50 waiting per sender, 200 per recipient).

### 2.3 Session establishment: PQXDH (fixes F4, part 1)
Signal's PQXDH (revision 3) with X25519, SHA-256 and ML-KEM-768 (`src/protocol/pqxdh.js`):
`SK = HKDF(0xFF·32 ‖ DH1 ‖ DH2 ‖ DH3 [‖ DH4] ‖ SS_mlkem)`. Prekeys: signed X25519 prekey,
signed ML-KEM-768 last-resort prekey, 20 one-time X25519 prekeys and 10 signed one-time ML-KEM-768
prekeys, replenished at login and whenever the relay reports that the owner's
one-time prekeys are low or the signed prekeys are older than a week (also checked hourly for
connected users); signed prekeys rotate weekly (3 retained).
Documented deviations from the spec:
1. Prekeys are signed with the hybrid identity signature instead of XEdDSA.
2. The HKDF `info` additionally binds SHA-256 of the ML-KEM public key and ciphertext and the prekey
   identifiers (a conservative binding measure; no spec input is removed).
3. AD encodes both parties' usernames and full identity fingerprints.

### 2.4 Messaging: Double Ratchet (fixes F4, part 2; F3; F7)
Signal's Double Ratchet (`src/protocol/ratchet.js`): X25519 DH ratchet, HKDF-SHA-256 root KDF,
HMAC-SHA-256 chain KDF, AES-256-GCM. AES-GCM nonces are random 96-bit values carried in the
signed header, so even an accidental state rollback cannot cause (key, nonce) reuse.

### 2.5 Post-quantum ratchet (protocol v2, after Signal's SPQR)
`src/protocol/pqratchet.js` runs a third ratchet next to the Double Ratchet, modelled on Signal's
SPQR / Triple Ratchet (Connell & Schmidt, Signal, Oct 2025, https://signal.org/blog/spqr/):
* The parties keep running ML-KEM-768 exchanges inside the conversation. For epoch *t* the session
  initiator offers a fresh encapsulation key when *t* is odd, the responder when *t* is even; the
  other side encapsulates exactly once and moves to epoch *t*. Offers and ciphertexts are repeated
  in every message until answered or acknowledged, so lost or reordered messages cannot stall it,
  and a sender is never more than one epoch ahead of the receiver.
* Epoch secrets chain through a post-quantum root seeded from the PQXDH secret:
  `root_t, key_t = HKDF(ss_t, salt = root_{t-1}, info = (t, SHA-256(ek), SHA-256(ct)))`.
  Every message key is `HKDF(Double Ratchet key, salt = key_epoch)`, so it needs both ratchets.
* Used decapsulation keys are deleted at once; epoch keys older than 32 epochs are deleted.
* All post-quantum header fields are covered by both signatures and the AEAD associated data, and
  the protocol version is signed: a server cannot strip or alter the ratchet (downgrade).
* Differences from Signal's SPQR: no erasure-coded chunking (each header carries a whole 1184-byte
  key or 1088-byte ciphertext, about 2.3 KB extra at most), and strict alternation of roles.
* Compatibility: sessions created before v2 still decrypt their queued v1 messages but are no
  longer used for sending; the next message starts a fresh v2 session. A session never mixes
  versions.

Envelope (`src/protocol/envelope.js`), JSON on the wire, but every security-relevant input is a
**canonical, type-tagged, length-prefixed binary encoding** (`encodeCanonical`, `src/protocol/bytes.js`):
* **Signed** (hybrid Ed25519 + ML-DSA-65) over: version, type, sender, recipient, sender and
  recipient identity fingerprints, conversation ID (hash of the sorted usernames), message UUID,
  timestamp, session ID, ratchet header (DH key, PN, N), nonce, the PQXDH header (identity
  fingerprint, ephemeral key, ML-KEM ciphertext, prekey IDs), the post-quantum ratchet header
  (epoch, offered key, ciphertext; protocol v2), and the ciphertext.
* **AEAD associated data**: the PQXDH session AD plus all of the header fields above.
* Plaintext is padded to 256-byte buckets (ISO/IEC 7816-4) to blur message lengths.

Receiver checks, in order, all fail-closed and transactional (no state changes on failure):
strict schema → recipient name *and* fingerprint → conversation ID → timestamp skew (≤10 min in the
future) → duplicate message ID → pinned identity → session lookup / replayed session ID → identity
bundle self-signature → **hybrid signature** → ratchet decryption + **AEAD** → payload validation.
Only then are one-time prekeys deleted, the contact pinned, and the message displayed.

**Replay protection (F7)** is enforced by the receiver: message-ID cache (5,000 per contact),
consumed ratchet keys, a permanent list of seen session IDs (so a replayed session-establishment
message cannot recreate a session), and deleted one-time prekeys. Out-of-order delivery is
tolerated (up to 256 skipped keys per chain, 1,000 total).

### 2.6 Cryptographic engines (side channels)
The algorithms are unchanged since v0.6.0; what changed is *which code* runs them. Every public-key
operation goes through one module, `src/protocol/primitives.js`:

| Algorithm | Engine | Private key stored as |
| --- | --- | --- |
| ML-KEM-768 (FIPS 203) | `mlkem-wasm` 0.0.7: WebAssembly build of PQCA **mlkem-native** | 64-byte seed (d‖z) |
| ML-DSA-65 (FIPS 204) | `mldsa-wasm` 0.0.4: WebAssembly build of PQCA **mldsa-native** | 32-byte seed (ξ) |
| X25519, Ed25519 | The browser's / Node's native **WebCrypto** (BoringSSL, NSS or OpenSSL); `@noble/curves` where the runtime lacks it (see below) | 32 bytes, as before |

Before this, all four ran in pure JavaScript (`@noble/*`), where BigInt arithmetic and JIT
optimisation make no timing promises. mlkem-native and mldsa-native are written to be constant-time
(no secret-dependent branches or memory indices) and are checked for it upstream; the WebAssembly is
inlined in the bundle and runs under the existing `'wasm-unsafe-eval'` CSP (no `eval`, no CSP change). **This is a large
reduction of timing risk, not a proof of its absence**: WebAssembly has no constant-time guarantee
(the CT-Wasm proposal was never standardised), and an engine could in principle compile a
constant-time instruction sequence into a variable-time one. No timing measurement was attempted.

Wire formats are identical, so v0.6 peers interoperate. Keys created earlier are stored in their
expanded form (ML-KEM 2400 bytes, ML-DSA 4032 bytes), which cannot be turned back into seeds; they
are recognised by length and still handled by `@noble/post-quantum` until they are rotated out
(prekeys rotate on schedule; an identity key lasts as long as the account). `@noble/hashes`
(SHA-2, HKDF) and AES-GCM via WebCrypto are unchanged. A side benefit: generating keys during
registration is roughly 40% faster in the browser test.

WebCrypto only gained X25519 and Ed25519 recently (Chrome and Android WebView 133–137, Safari 17,
Firefox 129–130). On first use each curve is probed with a known-answer test; if the runtime lacks
it or disagrees with the reference, that curve uses `@noble/curves` (pure JavaScript, the previous
engine) for that page load. Both engines give byte-identical keys and signatures (both refuse
malleable Ed25519 signatures with S ≥ L), so switching engines needs no migration and peers
cannot tell which is in use. A device on the fallback has the old timing exposure for those two
curves only; updating Android System WebView / the browser removes it.

## 3. Properties: what comes from where

| Property | Mechanism | Source |
| --- | --- | --- |
| Password never sent; server cannot unwrap keys without guessing | OPAQUE + export-key-wrapped vault | Standard (RFC 9807) + protocol design |
| Offline guessing cost after a full server breach | Argon2id 64 MiB, t=3 | Standard (RFC 9106) + parameter choice |
| Message confidentiality vs. classical and quantum attackers who record traffic | PQXDH (X25519 + ML-KEM-768) then Double Ratchet | FIPS 203 + Signal specs |
| Sender authenticity, metadata integrity | Hybrid signature + AEAD AD over canonical encoding | FIPS 204 / RFC 8032 + protocol design |
| Key-substitution detection | Self-signed bundles, vault-held pins, safety numbers | Protocol design (trust model below) |
| Forward secrecy | Ratchet key deletion, one-time prekey deletion | Signal specs |
| Post-compromise security | DH ratchet + post-quantum (ML-KEM-768) ratchet | Signal specs (Double Ratchet, SPQR design) + this implementation (§2.5, §5) |
| Transport confidentiality of metadata, cookie, client code | TLS | **Deployment configuration** (§6.1) |

## 4. Verified by automated tests
`npm test` (79 tests, Node), `npm run test:browser` (10 steps, real Chrome) and
`npm run test:browser:tls` (the same 10 steps over post-quantum HTTPS/WSS, plus an 11th). Highlights,
each run against the real server and real `ChatClient` code paths:
* **NIST known-answer tests** (`test/unit/acvp.test.js`, `npm run test:acvp`): 198 ACVP vectors from
  usnistgov/ACVP-Server (commit c719d09), filtered to ML-KEM-768 and ML-DSA-65
  (`scripts/extract-acvp-vectors.mjs`), run against the exact `@noble/post-quantum` functions the
  protocol calls. Key generation, encapsulation, decapsulation (including implicit rejection),
  both FIPS 203 key checks, and ML-DSA key generation, signing (pure, pre-hash, internal,
  external-mu; deterministic and hedged) and verification all match byte for byte. Pre-hash cases
  whose hash is weaker than ML-DSA-65's 192-bit level (e.g. SHA2-256) are refused by the library by
  design, and the test requires exactly those refusals. This shows the primitives compute the
  standard; it is **not** a CAVP/CMVP validation (that needs an accredited lab).
* **The WebAssembly engines against NIST and the old engine** (`test/unit/primitives.test.js`): the
  same ACVP key-generation vectors (ML-KEM-768 and ML-DSA-65, from seed) and the pure-mode ML-DSA
  verification vectors run against mlkem-native / mldsa-native; every ML-KEM encapsulation key NIST
  marks invalid is refused; decapsulation (valid and forged ciphertexts) and signatures are
  cross-checked against `@noble/post-quantum` in both directions; WebCrypto X25519/Ed25519 output
  is byte-identical to `@noble/curves`; low-order X25519 keys are refused; legacy expanded keys
  still sign, decapsulate and unlock; the JavaScript fallback for X25519/Ed25519 is interchangeable
  with WebCrypto and refuses the same low-order keys and malleable signatures. In the browser test
  one user runs with WebCrypto X25519/Ed25519 disabled (like an old Android WebView) and chats
  normally with a user who has them.
* **Post-quantum TLS** (`test/integration/pq-tls.test.js`): the server's HTTPS mode negotiates
  `X25519MLKEM768` over TLS 1.3 (read from OpenSSL's own client), falls back to classical groups
  for older clients unless `pqOnly`, refuses TLS 1.2 and sets `Secure` cookies; the TLS browser run
  checks from Chrome's DevTools protocol that every response used `X25519MLKEM768`.
* The original F1 attack (database + captured login traffic → private key) fails; neither the
  password, the export key nor any private key appears in traffic or the database; offline
  guessing requires the OPAQUE server setup and one Argon2id evaluation per guess
  (`test/integration/attack-key-custody.test.js`).
* Key substitution by the server is detected and blocks sending, including on a new device; a
  forged identity for a pinned contact is rejected and quarantined (`attack-protocol.test.js`).
* 20 tampering variants (relabelled sender, altered recipient/conversation/ID/timestamp/counter/
  ratchet key/nonce/ciphertext, corrupted or missing signatures, foreign signer, extra fields,
  unknown version, downgrade to v1, altered post-quantum ratchet fields) are rejected; misdirected and replayed packets are rejected; reordering works.
* AEAD binding is tested independently of signatures (sender re-signs altered metadata), and an
  invalid ML-KEM ciphertext is shown to fail at AEAD, not "succeed" (`test/unit/protocol.test.js`).
* Forward secrecy and post-compromise security are demonstrated with device-state snapshots
  (`session-security.test.js`), including a model of an attacker who knows every classical secret
  but only a stolen copy of the post-quantum state; the post-quantum ratchet's state machine
  (long exchanges, bursts, reordering, deletion, forgery, version mixing) is tested in
  `test/unit/pqratchet.test.js`.
* No plaintext, password or key material in network payloads, the server store, server logs,
  trace events or exported reports.

## 5. Known limitations (read these)
1. **First contact is trust-on-first-use.** A malicious server that lies consistently from the
   very first contact can impersonate that contact until the users compare safety numbers. There is
   no key-transparency log.
2. **Post-quantum post-compromise security depends on the conversation continuing.** In v2
   sessions, healing after a state compromise needs one completed ML-KEM exchange (one message each
   way) after the compromise; until then a stolen snapshot keeps working, as with any ratchet.
   This design is modelled on Signal's SPQR but is a new implementation with no formal analysis of
   its own (Signal's SPQR was analysed by its designers; this variant was not). Sessions created
   before v2 heal classically only, and are replaced on the next message sent.
3. **First-flight exposure without a one-time prekey.** If the server has run out of (or withholds)
   one-time prekeys, a later compromise of the recipient's identity + signed prekeys, before those
   prekeys rotate out (≤ ~3 weeks), exposes the first messages of that session. This mirrors the
   PQXDH specification's own caveat and is demonstrated by a test labelled `LIMITATION`.
4. **The vault stores message history.** Anyone who obtains the password (or guesses it after
   stealing the database *and* the OPAQUE server setup) can read stored history and current
   sessions. Forward secrecy protects captured *traffic*, not the user's own saved history.
5. **OPAQUE itself is not post-quantum.** A future quantum adversary holding recorded login
   transcripts could recover the OPRF key and mount Argon2id-bounded offline guessing. Strong
   passwords remain important.
6. **Vault rollback** is detected only on a device that has previously seen a newer version. The
   device remembers the highest version per account identity (username + identity fingerprint), so
   an account re-created under the same name after the server lost its data starts fresh, while an
   old copy of the earlier account is still refused. Counters saved before v0.7.2 were per username
   only; they are discarded at the next login, so that device starts counting again from there.
7. **Signatures remove deniability**: a recipient can prove to a third party that the sender signed
   a message. This was a deliberate requirement (audit F3) and differs from Signal.
8. **Library maturity**: mlkem-native and mldsa-native are PQCA projects with formal verification
   of parts of their C code, but the npm WebAssembly wrappers (`mlkem-wasm`, `mldsa-wasm`) are young
   (0.0.x), single-maintainer packages, pinned to exact versions. `@noble/post-quantum`, still used
   for legacy keys, is self-audited only; `@noble/hashes` has had independent audits; the OPAQUE
   WASM build wraps the `opaque-ke` crate. The hybrid constructions limit, but do not eliminate,
   this risk. Timing: secret-key public-key operations no longer run in JavaScript (§2.6), but
   WebAssembly gives no formal constant-time guarantee, runtimes without WebCrypto X25519/Ed25519
   use the JavaScript fallback for those curves, legacy expanded keys still use the
   JavaScript engine, and HKDF/SHA-2 remain in JavaScript (they process no data whose timing is
   known to depend on secrets in a useful way, but this was not measured).
9. **No independent review** of this protocol composition or implementation has been performed.
10. **Bounded storage means old history can be pushed out.** The vault is kept under 5 MB of
    plaintext so the server (8 MiB ciphertext cap) always accepts it; before the December 2026
    re-audit a single contact could push an account past the cap and lock it out of saving. Now the
    oldest stored messages (then quarantined packets) are trimmed first and a `history_trimmed`
    entry is written to the security log. A contact who sends a lot can therefore erase *your stored
    copy* of older history; keys, sessions and replay state are never trimmed.
11. **Replay state grows slowly.** Per-contact session identifiers are kept indefinitely so replayed
    session-start messages stay rejected (worst case a few MB per year under a sustained attack,
    bounded by the 20-per-hour prekey fetch limit).
12. **Signed-prekey rotation** is decided from this device's own vault as well as the server's
    report (a server claiming a fresh key can no longer stop rotation). One-time prekey counts
    still come from the server, which can always withhold them (item 3).

## 6. Deployment requirements and remaining server powers

### 6.1 The server delivers the client code (audit F8)
A browser-based end-to-end encrypted app **cannot protect users against the server that serves its
JavaScript**: a malicious or compromised server can ship code that steals the password, the export
key or plaintext. Mitigations implemented: strict CSP (`default-src 'self'`, `script-src 'self'
'wasm-unsafe-eval'`, no third-party origins, no inline script, no `data:` fonts), no third-party
runtime requests (fonts are bundled), `frame-ancestors 'none'`, COOP/CORP. Stronger options not
implemented: a signed/pinned desktop or extension client, or published reproducible builds with
independent hash monitoring.

### 6.2 What a malicious server can still do
* Serve malicious client code (6.1).
* See metadata (§7), drop, delay or withhold messages, and deny service.
* Impersonate a contact *at first contact* until safety numbers are compared (§5.1).
* Withhold one-time prekeys (§5.3).
* Attempt offline password guessing if it is the operator (it has the OPAQUE setup): ~one Argon2id
  evaluation per guess per user.
* Roll back a vault for a user on a new device (§5.6).

It can **no longer**: learn passwords from login, unwrap private keys without guessing, substitute
keys for pinned contacts undetected, forge or relabel senders, alter message metadata, or replay
messages.

### 6.3 Transport security (audit F6)
Application-level ML-KEM does **not** make HTTPS/WSS quantum-resistant. TLS still protects session
cookies, metadata, vault ciphertext in transit, and the integrity of the delivered client code.
* Use HTTPS/WSS only in production (`NODE_ENV=production` sets `Secure` cookies and HSTS).
* **Post-quantum TLS is built in** for direct HTTPS: set `TLS_KEY_FILE` and `TLS_CERT_FILE` (for a
  local test, `npm run cert:local` then `npm run start:tls`). The server then speaks TLS 1.3 only
  and prefers the hybrid `X25519MLKEM768` exchange (draft-ietf-tls-ecdhe-mlkem), with X25519 and
  P-256 as classical fallbacks; `TLS_PQ_ONLY=1` refuses clients without it. Needs Node built with
  OpenSSL >= 3.5 (Node 24+). The Vite LAN HTTPS mode uses the same settings. Verified by the tests
  above, including from Chrome itself.
* **Behind a proxy or host that terminates TLS**, the app's setting does not apply; configure the
  group there. nginx built against OpenSSL >= 3.5: `ssl_ecdh_curve X25519MLKEM768:X25519:prime256v1;`.
  Caddy built with Go >= 1.24 offers `X25519MLKEM768` by default. **Render** terminates TLS in its
  own edge, which this app cannot configure; its `render.yaml` also pins Node 22 (OpenSSL 3.0, no
  ML-KEM groups), which only matters if the app terminates TLS itself. Whether any particular edge
  negotiates `X25519MLKEM768` has **not** been verified for a real deployment: check with a current
  browser's security panel or `openssl s_client -connect host:443 -groups X25519MLKEM768`.
* The password no longer crosses the network, so recorded TLS traffic no longer yields it even if
  TLS is broken later. Recorded OPAQUE transcripts are subject to limitation §5.5.

### 6.4 Operator configuration
* `OPAQUE_SERVER_SETUP`: keep the OPAQUE server secret outside the data volume (secret manager). If
  unset, it is generated into `DATA_DIR/opaque-server-setup.txt` (mode 600 on POSIX; Windows
  does not enforce that mode, so restrict the directory ACL there). Losing it locks every
  user out; leaking it together with the store enables offline guessing.
* `ALLOWED_ORIGINS`: exact HTTPS origin(s).
* `DATA_DIR`: persistent volume. `store.json` holds accounts, the queue and relay de-duplication
  records; each encrypted vault is a separate file (`vaults/<user>.v<version>.json`). Writes are
  asynchronous and coalesced, and a response is sent only after its change is on disk. Sessions,
  rate-limit counters and login states are in memory.
* `TRUST_PROXY`: the number of reverse proxies in front of the server, so per-IP limits use the
  real client address. Leave it at `0` when clients connect directly; otherwise they can forge it.

## 7. Metadata (audit F10)
End-to-end encryption hides message *content*, not metadata. The server sees: account names and
creation times; the identity directory; who sends to whom and when (sender is in the signed header
and authenticated by the socket); queue sizes; ciphertext sizes (padded to 256-byte buckets);
which accounts are contacts or have a pending request; online presence (sent to accepted contacts only); IP addresses; login times; vault sizes and
update frequency. Minimisation implemented: ciphertext is deleted as soon as the recipient
acknowledges it (30-day maximum for undelivered messages) instead of being kept as server-side
history; no per-message server logging; padding; contact lists and conversation history live only in
the encrypted vault. Not implemented: sealed sender, cover traffic, private contact discovery, or
hiding presence.

## 8. Legacy accounts (audit F9)
Removed in v0.7.1. The one-time v0.5 upgrade route (the only route that ever received a password)
is gone, and the server refuses to start on a pre-v0.6 data file instead of converting it. The app
silently deletes key material that pre-v0.6 builds left in `localStorage`; nothing reads it.

## 9. Reporting
This is a student research project. Please open a GitHub issue for security problems in the
prototype; do not test against deployments you do not own.
