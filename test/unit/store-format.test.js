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

test('contact links from disk are validated: both accounts must exist and the record must be consistent', () => {
  const users = { alice: { createdAt: 'x' }, bob: { createdAt: 'y' } };
  const store = parseStoreObject({
    format: 4, users, queue: [], accepted: {},
    links: {
      'alice|bob': { a: 'alice', b: 'bob', state: 'pending', from: 'alice', at: 1 },
      'alice|ghost': { a: 'alice', b: 'ghost', state: 'accepted', from: null, at: 1 }, // no such account
      'bob|alice': { a: 'bob', b: 'alice', state: 'accepted', from: null, at: 1 }, // unsorted key
      'alice|carol': { a: 'alice', b: 'bob', state: 'accepted', from: null, at: 1 }, // key does not match
    },
  });
  assert.deepEqual(Object.keys(store.links), ['alice|bob']);
  const forged = parseStoreObject({ format: 4, users, queue: [], accepted: {}, links: { 'alice|bob': { a: 'alice', b: 'bob', state: 'pending', from: 'mallory', at: 1 } } });
  assert.deepEqual(Object.keys(forged.links), [], 'a pending request must come from one of the two');
  assert.deepEqual(Object.keys(parseStoreObject({ format: 4, users, queue: [], accepted: {} }).links), [], 'older stores start with no contacts');
});
