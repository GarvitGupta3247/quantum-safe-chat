// Contact requests: two accounts can exchange keys and messages only after one asked and the other
// accepted. The relay enforces it, and each client enforces it again from its encrypted vault, so a
// relay that lies about who is a contact still cannot get a stranger's message shown.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as opaque from '@serenity-kit/opaque';
import { WebSocket } from 'ws';
import { pairKey } from '../../server/app.js';
import { befriend, deliver, injectAndProcess, interceptNext, nextEvent, setupUsers, startServer, waitFor } from '../helpers.js';

const post = (base, path, cookie, body = {}) => fetch(`${base}${path}`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify(body),
});
// Sends one packet over a raw relay socket and returns the relay's answer.
function relaySend(base, cookie, packet) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${base.replace('http', 'ws')}/ws`, { headers: { cookie } });
    socket.on('message', (data) => {
      const frame = JSON.parse(String(data));
      if (frame.type === 'ready') socket.send(JSON.stringify({ type: 'send', packet }));
      if (frame.type === 'rejected' || frame.type === 'accepted') { socket.close(); resolve(frame); }
    });
    socket.on('error', reject);
  });
}
const get = (base, path, cookie) => fetch(`${base}${path}`, { headers: { cookie } });

test('strangers cannot see each other, fetch keys, or message each other', async () => {
  await opaque.ready;
  const env = await startServer();
  try {
    const { alice, bob } = await setupUsers(env.base, ['alice', 'bob'], { contacts: false });
    const listing = await (await get(env.base, '/api/users', alice.jar.cookie)).json();
    assert.deepEqual(listing, { users: [], incoming: [], outgoing: [] }, 'no directory of every account');
    assert.equal((await get(env.base, '/api/users/bob/identity', alice.jar.cookie)).status, 404);
    assert.equal((await post(env.base, '/api/users/bob/prekeys', alice.jar.cookie)).status, 404);
    const opksBefore = env.server.store.users.bob.prekeys.opks.length;

    // The client refuses before touching the network.
    await assert.rejects(alice.sendText('bob', 'hi'), (error) => error.code === 'not_a_contact');
    assert.equal(env.server.store.queue.length, 0);
    assert.equal(env.server.store.users.bob.prekeys.opks.length, opksBefore, 'no prekeys consumed');
  } finally {
    await env.close();
  }
});

test('request, accept, then messages flow; asking back counts as accepting', async () => {
  await opaque.ready;
  const env = await startServer();
  try {
    const { alice, bob, carol } = await setupUsers(env.base, ['alice', 'bob', 'carol'], { contacts: false });
    await assert.rejects(alice.requestContact('alice'), /your own/);
    await assert.rejects(alice.requestContact('nobody'), /No account/);

    const notified = nextEvent(bob, 'users');
    assert.equal((await alice.requestContact('bob')).state, 'pending');
    await notified;
    assert.deepEqual((await bob.directory()).incoming.map((user) => user.username), ['alice']);
    assert.deepEqual((await alice.directory()).outgoing.map((user) => user.username), ['bob']);
    assert.equal(alice.isAllowed('bob'), true, 'the requester already allows the answer');
    assert.equal(bob.isAllowed('alice'), false, 'nobody is allowed until they accept');
    await assert.rejects(alice.sendText('bob', 'too early'), /Not one of your contacts|accepted contacts|No prekeys/);

    await bob.acceptContact('alice');
    assert.deepEqual((await alice.listUsers()).map((user) => user.username), ['bob']);
    assert.equal((await deliver(alice, bob, 'hello contact')).message.text, 'hello contact');
    assert.equal((await deliver(bob, alice, 'hi back')).message.text, 'hi back');

    // carol asks alice while alice asks carol: the second request completes the pair.
    await carol.requestContact('alice');
    assert.equal((await alice.requestContact('carol')).state, 'accepted');
    assert.deepEqual((await carol.listUsers()).map((user) => user.username), ['alice']);
    // bob and carol are still strangers to each other.
    assert.equal((await get(env.base, '/api/users/carol/identity', bob.jar.cookie)).status, 404);
  } finally {
    await env.close();
  }
});

test('removing a contact blocks both directions and drops anything still queued', async () => {
  await opaque.ready;
  const env = await startServer();
  try {
    const { alice, bob } = await setupUsers(env.base);
    await deliver(alice, bob, 'before removal');
    const captured = await interceptNext(env, alice, bob, 'captured by the relay');
    bob.disconnect();
    await alice.sendText('bob', 'queued while offline');
    await waitFor(() => env.server.store.queue.some((item) => item.to === 'bob'), { message: 'queued packet' });

    await alice.removeContact('bob');
    assert.equal(env.server.store.queue.length, 0, 'undelivered messages are dropped');
    assert.equal(env.server.store.links[pairKey('alice', 'bob')], undefined);
    assert.equal(alice.isAllowed('bob'), false);
    // A genuine, correctly signed packet is still refused by the relay once they are not contacts.
    const replay = await relaySend(env.base, alice.jar.cookie, { ...captured, h: { ...captured.h, id: crypto.randomUUID() } });
    assert.equal(replay.type, 'rejected');
    assert.match(replay.error, /accepted contacts/);
    assert.equal(alice.history('bob').length, 3, 'past history stays in the vault');
    await assert.rejects(alice.sendText('bob', 'after removal'), (error) => error.code === 'not_a_contact');
    assert.equal((await post(env.base, '/api/users/alice/prekeys', bob.jar.cookie)).status, 404);
    assert.deepEqual((await alice.directory()), { users: [], incoming: [], outgoing: [] });
  } finally {
    await env.close();
  }
});

test('a lying relay that marks a stranger as a contact still cannot get their message shown', async () => {
  await opaque.ready;
  const env = await startServer();
  try {
    const { alice, mallory } = await setupUsers(env.base, ['alice', 'mallory'], { contacts: false });
    // Mallory asks; the malicious relay then pretends alice accepted, without alice doing anything.
    await mallory.requestContact('alice');
    const key = pairKey('alice', 'mallory');
    env.server.store.links[key] = { ...env.server.store.links[key], state: 'accepted', from: null };

    // The relay now hands out alice's keys and relays mallory's message...
    const received = nextEvent(alice, 'rejected');
    await mallory.sendText('alice', 'let me in');
    assert.equal((await received).code, 'not_a_contact');
    await alice.idle();
    // ...but alice's device never decrypted or displayed it, and pinned nothing for mallory.
    assert.equal(alice.history('mallory').length, 0);
    assert.equal(alice.contact('mallory').state, 'unknown');
    assert.equal(alice.securityLog().at(-1).code, 'not_a_contact');
    // Alice's app shows mallory as a request to confirm, not as a contact.
    const directory = await alice.directory();
    assert.deepEqual(directory.users, []);
    assert.deepEqual(directory.incoming.map((user) => user.username), ['mallory']);

    // Even a packet injected straight into her queue under a stranger's name is dropped unread.
    const outcomes = await injectAndProcess(env, alice, [{ v: 1, h: { t: 'msg', id: crypto.randomUUID(), from: 'mallory', to: 'alice', ts: Date.now() } }]);
    assert.deepEqual(outcomes, [{ kind: 'rejected', code: 'not_a_contact' }]);

    // Once alice really accepts, mallory's next message goes through normally.
    await befriend(mallory, alice);
    assert.equal((await deliver(mallory, alice, 'accepted now')).message.text, 'accepted now');
  } finally {
    await env.close();
  }
});

test('presence and directory updates go to contacts only', async () => {
  await opaque.ready;
  const env = await startServer();
  try {
    const { alice, bob, carol } = await setupUsers(env.base, ['alice', 'bob', 'carol'], { contacts: false });
    await befriend(alice, bob);
    let carolHeard = 0;
    carol.on('users', () => { carolHeard += 1; });
    const bobHeard = nextEvent(bob, 'users');
    alice.disconnect();
    await bobHeard;
    await waitFor(() => !env.server.socketsByUser?.get?.('alice')?.size, { timeout: 2000 }).catch(() => {});
    assert.equal(carolHeard, 0, 'a stranger learns nothing when alice goes offline');
    assert.deepEqual((await bob.listUsers()).map(({ username, online }) => [username, online]), [['alice', false]]);
  } finally {
    await env.close();
  }
});
