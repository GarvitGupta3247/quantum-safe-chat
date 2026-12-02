// All landing-page copy in one place. Claims here must stay true to the code and SECURITY.md:
// research prototype, not independently audited, metadata visible to the relay, no recovery.

export const site = {
  name: 'QuantumSafe',
  status: ['Research prototype', 'Not yet audited'],
};

export const nav = [
  { label: 'Features', href: '#features' },
  { label: 'How it works', href: '#journey' },
  { label: 'Timeline', href: '#timeline' },
  { label: 'FAQ', href: '#faq' },
];

export const hero = {
  lines: ['Messages quantum', "can't read"],
  pills: ['End-to-end encrypted', 'Post-quantum keys', 'Open research'],
  marquee: ['ML-KEM-768', 'ML-DSA-65', 'OPAQUE', 'Double Ratchet', 'X25519', 'Ed25519', 'AES-256-GCM'],
};

export const about = {
  eyebrow: 'Why it exists',
  text: 'Encrypted messages recorded today could be opened by a quantum computer tomorrow. QuantumSafe Chat puts post-quantum keys on top of proven classical ones, so a conversation stays private even if one of them falls.',
  pills: ['Harvest now, decrypt later', 'Hybrid by design', 'Nothing readable on the server'],
};

export const algorithms = [
  { short: 'KEM', name: 'ML-KEM-768', tone: 'signal' },
  { short: 'DSA', name: 'ML-DSA-65', tone: 'ink' },
  { short: 'OPQ', name: 'OPAQUE', tone: 'blush' },
  { short: 'DR', name: 'Double Ratchet', tone: 'sand' },
  { short: 'X25', name: 'X25519', tone: 'off' },
  { short: 'GCM', name: 'AES-256-GCM', tone: 'ember' },
];

export const features = {
  eyebrow: 'What it does',
  heading: ['Built', 'right in'],
  // tone = the card's paper colour; href = where the card leads.
  items: [
    { glyph: 'PQ', title: 'Post-quantum handshake', caption: 'PQXDH: X25519 + ML-KEM-768', tone: 'blush', href: '#how' },
    { glyph: 'Sg', title: 'Hybrid signatures', caption: 'Ed25519 + ML-DSA-65 on every message', tone: 'sand', href: '#how' },
    { glyph: 'Pw', title: 'Password-blind login', caption: 'OPAQUE + Argon2id', tone: 'off', href: '#how' },
    { glyph: 'Fs', title: 'Forward secrecy', caption: 'Double Ratchet: a new key per message', tone: 'blush', href: '#how' },
    { glyph: '60', title: 'Safety numbers', caption: 'Compare 60 digits to catch a key swap', tone: 'sand', href: '#faq' },
    { glyph: 'Lb', title: 'Research lab', caption: 'Live crypto trace, benchmarks, attack tests', tone: 'off', href: '#signin' },
  ],
  // The closing line under the cards, set like the original's "We could keep going…".
  stack: ['Only you and', 'the person you', 'message can read it.'],
  pills: ['Not the server', 'Not the operator', 'Not later'],
};

// Laid out like the original's services: each title is two words with a small icon between them.
export const how = {
  eyebrow: 'How it works',
  heading: ['Seven steps,', 'zero peeking'],
  steps: [
    { title: ['Sign', 'in'], text: 'OPAQUE checks your password without the server ever seeing it.' },
    { title: ['Unlock', 'keys'], text: 'Your private keys sit in an encrypted vault that only this browser can open.' },
    { title: ['Hybrid', 'handshake'], text: 'PQXDH mixes X25519 and ML-KEM-768 into one shared secret.' },
    { title: ['Ratchet', 'forward'], text: 'Every message gets a fresh key, so one leaked key cannot unlock the rest.' },
    { title: ['Sign', 'twice'], text: 'Ed25519 and ML-DSA-65 prove each message really came from its sender.' },
    { title: ['Blind', 'relay'], text: 'The server holds only ciphertext until it is delivered.' },
    { title: ['Verify', 'once'], text: 'Compare safety numbers once to rule out a swapped key.' },
  ],
};

// Seven stages from late September to late November 2026, 10–11 days apart. Shown like the
// original's testimonials: a deck of cards on an orange panel, dealt off one by one as you scroll.
export const cycle = {
  eyebrow: 'Development cycle',
  heading: ['From idea', 'to v0.6'],
  range: '26 Sep – 28 Nov 2026',
  stages: [
    { date: '2026-09-26', label: '26 Sep', title: 'Research', text: 'Threat model, harvest-now-decrypt-later, and which post-quantum algorithms to trust.' },
    { date: '2026-10-06', label: '6 Oct', title: 'Prototype', text: 'A first relay server and chat screen, end to end on one machine.' },
    { date: '2026-10-17', label: '17 Oct', title: 'Crypto lab', text: 'Live crypto trace, ML-KEM against X25519 benchmarks, and in-browser attack tests.' },
    { date: '2026-10-28', label: '28 Oct', title: 'Protocol v0.6', text: 'OPAQUE login, PQXDH, the Double Ratchet and hybrid identity signatures.' },
    { date: '2026-11-07', label: '7 Nov', title: 'Audit', text: 'A full review of the server and client, with every finding ranked.' },
    { date: '2026-11-18', label: '18 Nov', title: 'Hardening', text: 'Abuse limits, single-use sign-up tickets, safer storage and prekey refills.' },
    { date: '2026-11-28', label: '28 Nov', title: 'Apps', text: 'Home-screen app for iPhone, an Android build, and this redesign.' },
  ],
};

export const faq = {
  eyebrow: 'Frequently asked',
  heading: ['Things you', 'might ask'],
  items: [
    { q: 'Has it been audited?', a: 'No. It is a research prototype that has not been independently audited, so do not rely on it where your safety depends on it.' },
    { q: 'What can the server see?', a: 'Who talks to whom and when, but never what you say. Messages reach the relay already encrypted and signed in your browser.' },
    { q: 'Can I recover a forgotten password?', a: 'No. Your keys are locked with your password, so nobody can recover them, including the operator. Use a long passphrase.' },
    { q: 'Why post-quantum now?', a: 'Traffic recorded today can be decrypted later. Adding ML-KEM now protects today’s conversations from tomorrow’s computers.' },
    { q: 'Can I use it on my phone?', a: 'Yes. Add it to your home screen on iPhone or iPad, or install the Android build. One device or tab is signed in at a time.' },
    { q: 'What is a safety number?', a: 'A 60-digit number you and your contact compare in person or over another channel. If both match, nobody swapped your keys.' },
  ],
};

// The intro loader's wordmark.
export const intro = { word: 'QuantumSafe' };

// Laid out like the original's footer: a winking headline, a pointer to the FAQ where the studio had
// its email, the menu and the app links on the right, a one-liner and a place, then the wordmark.
export const footer = {
  heading: ["That's all", 'we can', 'tell you'],
  app: { label: 'Before you trust it', links: [{ label: 'Read the FAQ', href: '#faq' }] },
  menuLabel: 'Main menu',
  more: [{ label: 'Sign in', href: '#signin' }, { label: 'Create account', href: '#signin', mode: 'register' }],
  wink: ['Made by humans.', 'Encrypted by maths.'],
  place: ['Open research,', '2026'],
  note: 'Research prototype · not independently audited',
};
