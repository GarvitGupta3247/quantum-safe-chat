// The "How it works" film: shots of a low-poly world, played in a video frame (journey.js drives it,
// journey-world.js draws it). Like a short explainer video with the sound off: one idea per shot,
// a few big words, the picture does the rest.
//
// Plain words, but tied to the checked claims: `backs` names the detailed scenes in
// journey-content.js (and so the code evidence) each shot rests on. journey-claims.test.js checks
// these links and the wording.

export const SHOTS = [
  { id: 'intro', kicker: 'How it works', chip: 'One message. From you to them.', sub: 'Under a minute, no jargon.' },
  { id: 'write', chip: 'Only you can read it', sub: 'Your message starts on your phone, readable only there.', backs: ['compose'] },
  {
    id: 'locks', chip: 'Two locks, not one', sub: 'A classic lock and a newer, post-quantum one.', backs: ['handshake'],
    callouts: [{ anchor: 'lockA', text: 'X25519', win: [0.55, 1] }, { anchor: 'lockB', text: 'ML-KEM-768', win: [0.72, 1] }],
  },
  {
    id: 'whatif', kicker: 'What if, one day…', chip: 'One breaks. One holds.', sub: 'A big enough quantum computer could pick the classic lock. The second is designed to resist it.', backs: ['handshake'],
    callouts: [{ anchor: 'crowbar', text: 'a future quantum computer', win: [0.12, 0.45] }, { anchor: 'lockB', text: 'still locked', win: [0.86, 1] }],
  },
  {
    id: 'keys', chip: 'A new key for every message', sub: 'Each key is used once, then destroyed.', backs: ['ratchet'],
    callouts: [{ anchor: 'key1', text: 'used once', win: [0.28, 0.58] }, { anchor: 'key2', text: 'next message', win: [0.8, 1] }],
  },
  { id: 'carry', chip: 'The server carries it', sub: 'Sealed and signed before it leaves your phone.', backs: ['seal', 'transit'] },
  {
    id: 'label', cut: false, chip: 'It sees the label. Not the note.', sub: 'Who, when and how big: yes. Your words: never.', backs: ['relay'],
    callouts: [{ anchor: 'tag', text: 'Server sees: who · when · size', win: [0.15, 0.56] }, { anchor: 'inside', text: 'Inside: sealed', win: [0.26, 0.56], tone: 'ink' }],
  },
  {
    id: 'open', chip: 'Only they can open it', sub: 'Their phone checks the signatures, then unlocks it.', backs: ['open'],
    callouts: [{ anchor: 'note', text: 'readable again, only here', win: [0.78, 1] }],
  },
  { id: 'outro', chip: 'That’s QuantumSafe.', sub: 'A research prototype, not yet independently audited. Post-quantum means harder to break, not unbreakable.' },
];
