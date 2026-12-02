// Client-side key custody. The OPAQUE export key (never sent to, or derivable by, the server without
// guessing the password) derives a key-encryption key (KEK). The KEK wraps a random data-encryption
// key (DEK), and the DEK encrypts the account vault (identity keys, prekeys, ratchet sessions,
// pinned contacts and message history). The server stores only ciphertext.
//
// The vault version number is bound into the AEAD associated data, so the server cannot relabel an
// older blob as a newer version. It can still serve an older (blob, version) pair; clients detect
// that on a device where they have seen a newer version (see ChatClient rollback detection).

import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { encodeCanonical, fromBase64, fromBase64Url, randomBytes, textDecoder, toBase64, utf8 } from './bytes.js';
import { ProtocolError } from './identity.js';

const subtle = () => globalThis.crypto.subtle;

export async function deriveKek(exportKey, username) {
  const raw = hkdf(sha256, fromBase64Url(exportKey), utf8('QSC-VAULT-KEK-SALT-v1'), encodeCanonical('QSC-VAULT-KEK-v1', [username]), 32);
  return subtle().importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export function generateDek() {
  return randomBytes(32);
}

async function importDek(dek) {
  return subtle().importKey('raw', dek, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function wrapDek(kek, dek, username) {
  const iv = randomBytes(12);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: encodeCanonical('QSC-VAULT-DEK-v1', [username]) }, kek, dek);
  return { iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)) };
}

export async function unwrapDek(kek, wrapped, username) {
  try {
    const dek = await subtle().decrypt(
      { name: 'AES-GCM', iv: fromBase64(wrapped.iv, 12), additionalData: encodeCanonical('QSC-VAULT-DEK-v1', [username]) },
      kek, fromBase64(wrapped.ct, 48),
    );
    return new Uint8Array(dek);
  } catch {
    throw new ProtocolError('vault_unwrap_failed', 'Could not unwrap the vault key.');
  }
}

// The server refuses vault ciphertext over 8 MiB of Base64 (about 6.29 MB of plaintext). Without a
// total limit on the client, peers could push an account past that cap (1000 history entries per
// contact, each up to ~6 KB of UTF-8), after which every save failed: the account could no longer
// send or receive. Every seal therefore goes through fitVaultToBudget first. 5 MB leaves room for
// AES-GCM and Base64 overhead and for the keys, sessions and logs, which are never trimmed.
export const VAULT_PLAINTEXT_BUDGET = 5_000_000;

const jsonBytes = (value) => utf8(JSON.stringify(value)).length;

/**
 * Returns { vault, trimmed }: the vault unchanged when it fits, otherwise a copy with the oldest
 * message history removed first (across all contacts, by sent time) and then the oldest quarantined
 * packets, until the serialised vault is within `maxBytes`. Keys, sessions, contacts and replay
 * state are never removed. Throws if those alone exceed the budget.
 */
export function fitVaultToBudget(vault, maxBytes = VAULT_PLAINTEXT_BUDGET) {
  const size = jsonBytes(vault);
  if (size <= maxBytes) return { vault, trimmed: 0 };
  let excess = size - maxBytes;
  const entries = [];
  for (const [peer, list] of Object.entries(vault.history ?? {})) {
    list.forEach((item, index) => entries.push({ peer, index, at: Number(item?.sentAt) || 0, bytes: jsonBytes(item) + 1 }));
  }
  entries.sort((a, b) => a.at - b.at);
  const drop = new Map();
  let trimmed = 0;
  for (const entry of entries) {
    if (excess <= 0) break;
    if (!drop.has(entry.peer)) drop.set(entry.peer, new Set());
    drop.get(entry.peer).add(entry.index);
    excess -= entry.bytes;
    trimmed += 1;
  }
  const history = Object.fromEntries(Object.entries(vault.history ?? {}).map(([peer, list]) => (
    [peer, drop.has(peer) ? list.filter((_, index) => !drop.get(peer).has(index)) : list]
  )));
  let quarantine = vault.quarantine ?? [];
  while (excess > 0 && quarantine.length) {
    excess -= jsonBytes(quarantine[0]) + 1;
    quarantine = quarantine.slice(1);
    trimmed += 1;
  }
  if (excess > 0) throw new ProtocolError('vault_too_large', 'The account vault is too large to store, even without message history.');
  const fitted = { ...vault, history, quarantine };
  // The per-entry estimate can be off by a separator byte; re-check the real size.
  if (jsonBytes(fitted) > maxBytes) {
    const again = fitVaultToBudget(fitted, maxBytes);
    return { vault: again.vault, trimmed: trimmed + again.trimmed };
  }
  return { vault: fitted, trimmed };
}

export async function sealVault(dek, username, version, vault) {
  const iv = randomBytes(12);
  const ad = encodeCanonical('QSC-VAULT-v1', [username, version]);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: ad }, await importDek(dek), utf8(JSON.stringify(vault)));
  return { iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)) };
}

export async function openVault(dek, username, version, blob) {
  let plaintext;
  try {
    const ad = encodeCanonical('QSC-VAULT-v1', [username, version]);
    plaintext = await subtle().decrypt({ name: 'AES-GCM', iv: fromBase64(blob.iv, 12), additionalData: ad }, await importDek(dek), fromBase64(blob.ct));
  } catch {
    throw new ProtocolError('vault_open_failed', 'The account vault failed authentication.');
  }
  const vault = JSON.parse(textDecoder.decode(new Uint8Array(plaintext)));
  if (vault?.format !== 'qsc-vault-v1' || vault.username !== username) throw new ProtocolError('vault_open_failed', 'Vault does not belong to this account.');
  if (!vault.allowed || typeof vault.allowed !== 'object' || Array.isArray(vault.allowed)) vault.allowed = {};
  return vault;
}
