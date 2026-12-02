// The server reads only current data files; a pre-v0.6 store is refused instead of converted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStoreObject } from '../../server/app.js';

test('current stores load; usernames from disk are still validated', () => {
  const store = parseStoreObject({ format: 4, users: { alice: { createdAt: 'x' }, '../evil': {} }, queue: [], accepted: {} });
  assert.deepEqual(Object.keys(store.users), ['alice']);
  assert.equal('legacyMessages' in store, false);
});

test('a pre-v0.6 store (password hashes, server-side history) is refused', () => {
  const old = { users: { alice: { salt: 's', passwordHash: 'h' } }, messages: [] };
  assert.throws(() => parseStoreObject(old), /before 0\.6/);
});
