// "How it works": one message's journey, told in ten scroll-driven scenes (content in
// journey-content.js, where every claim names the code that backs it).
//
// Layout: the scene cards scroll; beside them (above them on phones) a sticky stage shows the two
// devices, the relay and the packet's route. Everything on the stage is a pure function of scroll
// position, so it advances as you read, stops when you stop, and runs backwards when you scroll up.
// Nothing plays on a timer. With reduced motion the stage snaps between finished scenes instead.
//
// Used by the public site (#journey, scrolling the window) and inside the app (the "How it works"
// tab, scrolling .tool-page). CSP: no style attributes in markup; per-frame values are SVG
// attributes or CSSOM writes.
import { ratchet, wobble } from './art.js';
import { ALGORITHMS, INTRO, LEDGER, SCENES, SERVER_VIEW, STATUS } from './journey-content.js';

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const num = (i) => String(i + 1).padStart(2, '0');
const ALGO = Object.fromEntries(ALGORITHMS.map((a) => [a.id, a]));

// ---------------------------------------------------------------------------------------------
// One small original illustration per algorithm, on a 120×120 canvas, coloured only by class.
export const ICONS = {
  // A password kept behind a frosted pane; the server's eye stays shut.
  opaque: () => `
    <rect class="a-paper a-line" x="12" y="46" width="88" height="38" rx="19"/>
    ${[30, 46, 62].map((x) => `<circle class="a-ink" cx="${x}" cy="65" r="5"/>`).join('')}
    <rect class="a-fill a-line" x="62" y="36" width="46" height="58" rx="8" transform="rotate(8 85 65)"/>
    <path class="a-line" d="M22 26 Q40 38 58 26 M30 33 l-4 7 M40 36 v8 M50 33 l4 7"/>`,
  // Memory-hard: a path forced through every block of a big memory grid.
  argon2id: () => `
    ${[0, 1, 2, 3].map((r) => [0, 1, 2].map((c) => `<rect class="${(r + c) % 3 === 0 ? 'a-fill' : 'a-paper'} a-line" x="${18 + c * 30}" y="${12 + r * 25}" width="24" height="19" rx="4"/>`).join('')).join('')}
    <path class="a-trace" d="M30 21 H90 V46 H30 V71 H90 V96 H30"/>`,
  // One secret branching into separately labelled keys.
  hkdf: () => `
    <circle class="a-fill a-line" cx="24" cy="60" r="13"/>
    <path class="a-line" d="M37 60 H52 C 66 60, 64 26, 80 26 M52 60 H80 M52 60 C 66 60, 64 94, 80 94"/>
    ${[26, 60, 94].map((y, i) => `<rect class="${i === 1 ? 'a-fill' : 'a-paper'} a-line" x="80" y="${y - 11}" width="28" height="22" rx="6"/>`).join('')}`,
  // A block-cipher state grid with an authentication tag hung on it.
  aesgcm: () => `
    ${[0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => `<rect class="${(r * 4 + c) % 5 === 1 ? 'a-fill' : 'a-paper'} a-line" x="${12 + c * 19}" y="${24 + r * 19}" width="15" height="15" rx="3"/>`).join('')).join('')}
    <path class="a-fill a-line" d="M92 46 H110 V86 L101 96 L92 86 Z"/><circle class="a-paper a-line" cx="101" cy="58" r="4"/>`,
  // A rounded Edwards-style curve with a pen stroke signing across it.
  ed25519: () => `
    <path class="a-paper a-line" d="M60 16 C 94 16, 104 26, 104 60 C 104 94, 94 104, 60 104 C 26 104, 16 94, 16 60 C 16 26, 26 16, 60 16 Z"/>
    <path class="a-line" d="M30 76 C 40 50, 50 88, 62 62 S 80 50, 90 70"/>
    <circle class="a-fill a-line" cx="90" cy="70" r="7"/>`,
  // A lattice of points, signed, with a seal.
  mldsa: () => `
    ${[0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4].map((c) => `<circle class="a-ink" cx="${20 + c * 20}" cy="${20 + r * 20}" r="2.6"/>`).join('')).join('')}
    <path class="a-trace" d="M16 86 C 30 56, 42 100, 56 72 S 76 60, 84 80"/>
    <path class="a-fill a-line" d="${wobble(86, 34, 17, { waves: 10, depth: 0.08, steps: 40 })}"/>
    <path class="a-line" d="M78 34 l6 6 l10 -12"/>`,
  // Two points on a curve that combine into one shared point.
  x25519: () => `
    <path class="a-line" d="M104 14 C 76 32, 64 46, 64 60 C 64 74, 76 88, 104 106"/>
    <path class="a-fill a-line" d="M16 60 C 16 42, 36 38, 46 50 C 52 56, 52 64, 46 70 C 36 82, 16 78, 16 60 Z"/>
    <path class="a-line jr-dotted" d="M22 100 L 100 24"/>
    <circle class="a-paper a-line" cx="44" cy="78" r="7"/><circle class="a-paper a-line" cx="82" cy="42" r="7"/>`,
  // A key sealed in a two-part capsule: encapsulation.
  mlkem: () => `
    <g transform="rotate(-18 60 60)">
      <path class="a-paper a-line" d="M60 34 H38 a26 26 0 0 0 0 52 H60 Z"/>
      <path class="a-fill a-line" d="M60 34 H82 a26 26 0 0 1 0 52 H60 Z"/>
      <circle class="a-ink" cx="36" cy="60" r="7"/><path class="a-line" d="M43 60 H70 M62 60 v8"/>
    </g>`,
  // Links of a chain, each step forward only.
  hmac: () => `
    <rect class="a-paper a-line" x="8" y="42" width="40" height="28" rx="14"/>
    <rect class="a-paper a-line" x="40" y="42" width="40" height="28" rx="14"/>
    <rect class="a-fill a-line" x="72" y="42" width="40" height="28" rx="14"/>
    <path class="a-line" d="M20 92 H98 M88 84 L98 92 L88 100"/>`,
  // Many inputs pressed into one short, fixed-size digest.
  sha2: () => `
    <path class="a-line" d="M10 30 H44 M10 48 H50 M10 66 H46 M10 84 H40"/>
    <path class="a-paper a-line" d="M52 22 L78 46 V74 L52 98 Z"/>
    <rect class="a-fill a-line" x="84" y="46" width="13" height="28" rx="3"/><rect class="a-ink" x="100" y="46" width="13" height="28" rx="3"/>`,
  // A tunnel around the connection, with a sealed packet already inside it.
  tls: () => `
    <path class="a-paper a-line" d="M8 92 C 30 40, 90 40, 112 92 L 112 70 C 90 18, 30 18, 8 70 Z"/>
    <rect class="a-fill a-line" x="46" y="44" width="28" height="20" rx="5" transform="rotate(-4 60 54)"/>
    <path class="a-line" d="M8 104 H112"/>`,
};
const icon = (id, cls = '') => `<svg class="feature-art jr-icon jr-palette ${cls}" viewBox="0 0 120 120" aria-hidden="true" focusable="false">${ICONS[id]()}</svg>`;

// ---------------------------------------------------------------------------------------------
// The stage: an 800×640 picture. Overlay layers are named in each scene's stage.show; inside a
// layer, [data-fx] elements are driven by that scene's reading progress (data-win picks the slice).
const ROUTE = 'M150 440 L150 330 C 160 200, 290 150, 400 160 C 510 150, 640 200, 650 330 L650 440';
const ARC = 'M150 330 C 160 200, 290 150, 400 160 C 510 150, 640 200, 650 330';
const win = (a, b) => `data-win="${a} ${b}"`;
const label = (x, y, text, anchor = 'middle', cls = '') => `<text class="jr-label ${cls}" x="${x}" y="${y}" text-anchor="${anchor}">${esc(text)}</text>`;
const keyShape = '<circle class="a-paper a-line" r="11"/><circle class="a-ink" r="3.5"/><path class="a-line" d="M11 0 H42 M32 0 V10 M40 0 V8"/>';

function device(x, name, node) {
  return `<g class="jr-node" data-node="${node}">
    <rect class="a-paper a-line" x="${x - 80}" y="300" width="160" height="250" rx="28"/>
    <rect class="jr-screen a-line" x="${x - 64}" y="330" width="128" height="176" rx="14"/>
    <circle class="a-ink" cx="${x}" cy="528" r="6"/>
    ${label(x, 590, name)}
  </g>`;
}

function stageSvg() {
  const badge = (cx, w) => `<g data-fx="pop" data-pop="${cx} 404" ${w}>
      <path class="a-paper a-line" d="${wobble(cx, 404, 34, { waves: 12, depth: 0.06, steps: 60 })}"/>
      <path class="a-ink" d="M${cx} 384 a20 20 0 0 0 0 40 Z"/><path class="a-fill a-line" d="M${cx} 384 a20 20 0 0 1 0 40 Z"/>
    </g>`;
  const check = (w) => `<path class="a-line jr-check" data-fx="fade" ${w} d="M-8 0 l6 6 l12 -12"/>`;
  const tiles = [['a-paper', 'X25519, signed'], ['a-fill', 'ML-KEM-768, signed'], ['a-paper jr-dashed', 'one-time, if available']];
  const strands = [368, 396, 424, 452];
  const checks = ['both signatures valid', 'identity matches pin', 'not seen before', 'decrypted, keys deleted'];
  return `
  <svg class="jr-svg feature-art jr-palette" viewBox="0 0 800 640" aria-hidden="true" focusable="false">
    <defs><pattern id="jr-hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path class="jr-hatch-line" d="M0 0 V9"/></pattern></defs>

    <g class="jr-layer" data-layer="tunnel">
      <path class="jr-tunnel" d="${ARC}"/>
      <path class="jr-tunnel-edge" d="${ARC}"/>
      ${label(400, 42, 'TLS 1.3 · X25519MLKEM768, in HTTPS mode', 'middle', 'jr-small')}
    </g>
    <path class="jr-route-track" data-route d="${ROUTE}"/>
    <path class="jr-route-trail" data-trail d="${ROUTE}"/>

    <g class="jr-node" data-node="server">
      <path class="jr-cloud a-line" d="${wobble(400, 140, 80, { waves: 7, depth: 0.07 })}"/>
      ${[164, 138, 112].map((y) => `<ellipse class="a-paper a-line" cx="400" cy="${y}" rx="42" ry="12"/>`).join('')}
      ${label(400, 250, 'Relay server')}
    </g>
    ${device(150, 'Your device', 'sender')}
    ${device(650, 'Their device', 'recipient')}

    <g class="jr-layer" data-layer="draft">
      <rect class="a-paper a-line" x="296" y="340" width="208" height="128" rx="18"/>
      <path class="jr-ink-stroke jr-draw" pathLength="1" stroke-dashoffset="1" data-fx="draw" ${win(0, 0.4)} d="M322 378 H468"/>
      <path class="jr-ink-stroke jr-draw" pathLength="1" stroke-dashoffset="1" data-fx="draw" ${win(0.25, 0.65)} d="M322 404 H448"/>
      <path class="jr-ink-stroke jr-draw" pathLength="1" stroke-dashoffset="1" data-fx="draw" ${win(0.5, 0.9)} d="M322 430 H400"/>
      ${label(400, 500, 'plaintext, in this browser only', 'middle', 'jr-small')}
    </g>

    <g class="jr-layer" data-layer="vault">
      <path class="jr-dash" d="M400 262 V336"/>
      <g data-fx="move" data-move="400 268 400 318" ${win(0, 0.5)}><rect class="jr-hatched a-line" x="-28" y="-12" width="56" height="24" rx="6"/></g>
      ${label(438, 296, 'encrypted vault', 'start', 'jr-small')}
      <rect class="a-fill a-line" x="330" y="338" width="140" height="132" rx="18"/>
      <circle class="a-paper a-line" cx="400" cy="404" r="36"/>
      <g data-fx="spin" data-spin="400 404 300" ${win(0.2, 0.8)}><path class="a-line" d="M400 376 V390 M400 418 V432 M372 404 H386 M414 404 H428"/></g>
      <circle class="a-ink" cx="400" cy="404" r="7"/>
      <g data-fx="fade" ${win(0.7, 1)}><g transform="translate(372 508)">${keyShape}</g>${label(426, 512, 'keys open here', 'start', 'jr-small')}</g>
    </g>

    <g class="jr-layer" data-layer="identity">
      <path class="jr-ink-thin jr-draw" pathLength="1" stroke-dashoffset="1" data-fx="draw" ${win(0, 0.4)} d="M232 424 C 270 424, 290 404, 312 404"/>
      <path class="jr-ink-thin jr-draw" pathLength="1" stroke-dashoffset="1" data-fx="draw" ${win(0, 0.4)} d="M568 424 C 530 424, 510 404, 488 404"/>
      ${badge(346, win(0.15, 0.5))}${badge(454, win(0.3, 0.65))}
      <path class="a-line" data-fx="fade" ${win(0.6, 0.85)} d="M390 398 H410 M390 410 H410"/>
      <g data-fx="fade" ${win(0.65, 1)}>
        ${[0, 1].map((r) => [0, 1, 2, 3, 4, 5].map((c) => `<rect class="a-ink" x="${343 + c * 20}" y="${458 + r * 18}" width="14" height="11" rx="3"/>`).join('')).join('')}
        ${label(400, 516, 'same safety number on both screens', 'middle', 'jr-small')}
      </g>
    </g>

    <g class="jr-layer" data-layer="prekeys">
      ${tiles.map(([cls, text], k) => `
      <g data-fx="move" data-move="400 214 296 ${370 + k * 44}" ${win(k * 0.18, 0.5 + k * 0.18)}>
        <rect class="${cls} a-line" x="-26" y="-16" width="52" height="32" rx="8"/>${check(win(0.6 + k * 0.12, 0.72 + k * 0.12))}
      </g>
      <g data-fx="fade" ${win(0.6 + k * 0.12, 0.75 + k * 0.12)}>${label(334, 375 + k * 44, text, 'start', 'jr-small')}</g>`).join('')}
    </g>

    <g class="jr-layer" data-layer="handshake">
      ${strands.map((y, i) => `
      ${label(292, y + 5, `DH${i + 1}`, 'end', 'jr-small jr-mono')}
      <path class="jr-ink-thin ${i === 3 ? 'jr-optional' : 'jr-draw'}" ${i === 3 ? `data-fx="fade" ${win(0.3, 0.6)}` : `pathLength="1" stroke-dashoffset="1" data-fx="draw" ${win(i * 0.1, 0.5 + i * 0.1)}`} d="M300 ${y} C 380 ${y}, 420 420, 468 420"/>`).join('')}
      ${label(292, 495, 'ML-KEM', 'end', 'jr-small jr-mono')}
      <path class="a-trace jr-strong jr-draw" pathLength="1" stroke-dashoffset="1" data-fx="draw" ${win(0.2, 0.75)} d="M300 490 C 380 490, 420 420, 468 420"/>
      <g data-fx="pop" data-pop="468 420" ${win(0.72, 0.9)}><circle class="a-ink" cx="468" cy="420" r="13"/></g>
      <g data-fx="move" data-move="468 420 500 360" ${win(0.8, 1)}><g data-fx="fade" ${win(0.8, 0.9)}>${keyShape}</g></g>
      <g data-fx="fade" ${win(0.85, 1)}>${label(430, 530, 'one shared secret', 'middle', 'jr-small')}</g>
    </g>

    <g class="jr-layer" data-layer="ratchet">
      <g data-fx="spin" data-spin="368 412 150" ${win(0, 1)}><path class="a-paper a-line" d="${ratchet(368, 412, 62, 48, 12)}"/></g>
      <circle class="a-ink" cx="368" cy="412" r="11"/>
      <g data-fx="spin" data-spin="474 462 -225" ${win(0, 1)}><path class="a-fill a-line" d="${ratchet(474, 462, 40, 30, 9)}"/></g>
      <circle class="a-paper a-line" cx="474" cy="462" r="9"/>
      ${[0, 1, 2, 3].map((k) => `
      <g data-fx="fadeout" ${win(k * 0.22 + 0.24, k * 0.22 + 0.34)}${k === 3 ? ' data-keep' : ''}><g data-fx="fade" ${win(k * 0.22, k * 0.22 + 0.1)}>
        <rect class="a-fill a-line" x="${330 + k * 36}" y="320" width="24" height="18" rx="5"/></g></g>`).join('')}
      ${label(400, 306, 'one key per message, then deleted', 'middle', 'jr-small')}
      ${label(368, 504, 'Double Ratchet', 'middle', 'jr-small')}
      ${label(474, 530, 'ML-KEM ratchet', 'middle', 'jr-small')}
    </g>

    <g class="jr-layer" data-layer="seal">
      <rect class="a-fill a-line" x="326" y="384" width="148" height="100" rx="14"/>
      <path class="a-line" d="M326 412 H474"/>
      ${[344, 360, 376].map((x) => `<circle class="a-ink" cx="${x}" cy="398" r="4"/>`).join('')}
      <rect class="a-paper a-line" x="380" y="430" width="40" height="34" rx="6"/>
      <g data-fx="move" data-move="0 -16 0 0" ${win(0, 0.4)}><path class="a-line" d="M388 430 V418 a12 12 0 0 1 24 0 V430"/></g>
      <g data-fx="pop" data-pop="316 372" ${win(0.4, 0.7)}><path class="a-ink" d="${wobble(316, 372, 24, { waves: 10, depth: 0.07, steps: 48 })}"/><text class="jr-stamp jr-stamp-light" x="316" y="377" text-anchor="middle">Ed</text></g>
      <g data-fx="pop" data-pop="484 372" ${win(0.55, 0.85)}><path class="a-paper a-line" d="${wobble(484, 372, 24, { waves: 10, depth: 0.07, steps: 48 })}"/><text class="jr-stamp" x="484" y="377" text-anchor="middle">ML</text></g>
      ${label(400, 520, 'header bound in, signed twice', 'middle', 'jr-small')}
    </g>

    <g class="jr-layer" data-layer="serverView">
      <circle class="a-paper a-line" cx="400" cy="408" r="94"/>
      <path class="jr-ink-stroke" d="M468 474 L512 518"/>
      <g data-fx="fade" ${win(0, 0.3)}><rect class="jr-hatched a-line" x="340" y="360" width="120" height="58" rx="12"/></g>
      ${['who', 'when', 'size'].map((t, k) => `<g data-fx="fade" ${win(0.3 + k * 0.15, 0.45 + k * 0.15)}><rect class="jr-meta a-line" x="${333 + k * 46}" y="432" width="42" height="22" rx="11"/>${label(354 + k * 46, 447, t, 'middle', 'jr-tiny')}</g>`).join('')}
      ${label(400, 545, 'sees routing, not content', 'middle', 'jr-small')}
    </g>

    <g class="jr-layer" data-layer="open">
      ${checks.map((t, k) => `
      <g transform="translate(316 ${364 + k * 38})">
        <circle class="a-paper a-line" r="12"/>${check(win(k * 0.2, k * 0.2 + 0.15))}
      </g>
      <g data-fx="fade" ${win(k * 0.2, k * 0.2 + 0.15)}>${label(340, 369 + k * 38, t, 'start', 'jr-small')}</g>`).join('')}
    </g>

    <g data-marker>
      <g data-plain><rect class="a-paper a-line" x="-30" y="-21" width="60" height="42" rx="9"/><path class="jr-ink-thin" d="M-16 -7 H16 M-16 6 H8"/></g>
      <g data-sealed><rect class="a-fill a-line" x="-30" y="-21" width="60" height="42" rx="9"/><rect class="a-paper a-line" x="-9" y="-4" width="18" height="15" rx="3"/><path class="a-line" d="M-5 -4 V-9 a5 5 0 0 1 10 0 V-4"/></g>
    </g>
  </svg>`;
}

// ---------------------------------------------------------------------------------------------
const tag = (status) => `<span class="jr-tag" data-status="${status}">${esc(STATUS[status].label)}</span>`;

function sceneCard(scene, i) {
  const live = scene.live === 'connection' ? connectionNote() : '';
  const view = scene.serverView ? `
    <div class="jr-view">
      <div><h4 class="jr-view-title">The relay can see</h4><ul>${SERVER_VIEW.sees.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>
      <div data-blind><h4 class="jr-view-title">It cannot see</h4><ul>${SERVER_VIEW.blind.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>
    </div>` : '';
  const algos = scene.algos.length ? `<ul class="jr-algos" aria-label="Algorithms in this step">${scene.algos.map((id) => `<li>${icon(id)}<span><strong>${esc(ALGO[id].name)}</strong><span>${esc(ALGO[id].label)}</span></span></li>`).join('')}</ul>` : '';
  const files = [...new Set(scene.evidence.map((e) => e.file))];
  return `
  <li class="jr-scene" data-scene="${i}" id="journey-${scene.id}">
    <article class="jr-card" aria-labelledby="jr-h-${scene.id}">
      <p class="jr-kicker"><span class="jr-num">${num(i)}</span>${esc(scene.eyebrow)}</p>
      <h3 class="jr-title font-headline" id="jr-h-${scene.id}">${esc(scene.title)}</h3>
      <p class="jr-text">${esc(scene.body)}</p>
      ${algos}${view}${live}
      <ul class="jr-status" aria-label="What this step claims">${scene.status.map(([status, text]) => `<li>${tag(status)}<span>${esc(text)}</span></li>`).join('')}</ul>
      <details class="jr-tech">
        <summary>Technical detail</summary>
        <ul>${scene.tech.map((t) => `<li>${t}</li>`).join('')}</ul>
        <p class="jr-evidence">Checked against: ${files.map((f) => `<code>${esc(f)}</code>`).join(', ')}</p>
      </details>
    </article>
  </li>`;
}

/** What this page can honestly say about its own connection. */
function connectionNote() {
  const proto = typeof location === 'undefined' ? '' : location.protocol;
  const text = proto === 'https:'
    ? 'You reached this page over HTTPS. A web page cannot read which key exchange its own connection negotiated; your browser’s developer tools (Security panel) show it.'
    : 'You are on plain HTTP (local development), so this connection has no TLS at all. Messages are still end-to-end encrypted.';
  return `<p class="jr-live"><span class="jr-live-dot" data-proto="${proto === 'https:' ? 'https' : 'http'}" aria-hidden="true"></span><span><strong>This connection:</strong> ${esc(text)}</span></p>`;
}

function glossaryCard(algo) {
  const steps = SCENES.map((s, i) => (s.algos.includes(algo.id) ? i : -1)).filter((i) => i >= 0);
  const files = [...new Set(algo.evidence.map((e) => e.file))];
  return `
  <li class="jr-gloss">
    <div class="jr-gloss-art">${icon(algo.id, 'jr-icon-lg')}</div>
    <div class="jr-gloss-body">
      <h3 class="jr-gloss-name font-headline">${esc(algo.name)}</h3>
      <p class="jr-gloss-label">${esc(algo.label)}</p>
      <p class="jr-gloss-role">${esc(algo.role)}</p>
      ${algo.caveat ? `<p class="jr-gloss-caveat">${tag('unverified')}<span>${esc(algo.caveat)}</span></p>` : ''}
      <dl class="jr-gloss-meta">
        <div><dt>Standard</dt><dd>${esc(algo.standard)}</dd></div>
        <div><dt>Runs on</dt><dd>${esc(algo.engine)}</dd></div>
        <div><dt>Steps</dt><dd>${steps.map((i) => num(i)).join(', ')}</dd></div>
        <div><dt>Code</dt><dd>${files.map((f) => `<code>${esc(f)}</code>`).join(' ')}</dd></div>
      </dl>
    </div>
  </li>`;
}

/** Full markup. `cta` is optional extra HTML for the closing block (the site adds "Open the app"). */
export function journeyMarkup({ cta = '' } = {}) {
  return `
  <section class="jr" id="journey" aria-labelledby="jr-heading" data-journey-root>
    <header class="jr-intro">
      <p class="jr-eyebrow">${esc(INTRO.eyebrow)}</p>
      <h1 id="jr-heading" class="jr-heading font-display">${INTRO.title.map((l) => `<span>${esc(l)}</span>`).join('')}</h1>
      <p class="jr-lede">${esc(INTRO.lede)}</p>
      <p class="jr-honesty">${esc(INTRO.honesty)}</p>
      <ul class="jr-legend" aria-label="How claims are marked">${Object.keys(STATUS).map((s) => `<li>${tag(s)}<span>${esc(STATUS[s].help)}</span></li>`).join('')}</ul>
    </header>

    <div class="jr-body">
      <div class="jr-stage-wrap">
        <div class="jr-stage">
          ${stageSvg()}
          <ul class="jr-rail" aria-hidden="true">${ALGORITHMS.map((a) => `<li data-rail="${a.id}">${icon(a.id)}<span>${esc(a.name)}</span></li>`).join('')}</ul>
        </div>
        <nav class="jr-stepper" aria-label="Jump to a step">
          <ol>${SCENES.map((s, i) => `<li><button type="button" data-goto="${i}" aria-label="Step ${i + 1}: ${esc(s.title)}"><span aria-hidden="true">${num(i)}</span></button></li>`).join('')}</ol>
        </nav>
      </div>
      <ol class="jr-scenes" aria-label="The journey, step by step">${SCENES.map(sceneCard).join('')}</ol>
    </div>

    <section class="jr-glossary" aria-labelledby="jr-gloss-heading">
      <p class="jr-eyebrow">The algorithms</p>
      <h2 id="jr-gloss-heading" class="jr-h2 font-headline">Eleven algorithms, one job each</h2>
      <ul class="jr-gloss-grid">${ALGORITHMS.map(glossaryCard).join('')}</ul>
    </section>

    <section class="jr-ledger" aria-labelledby="jr-ledger-heading">
      <p class="jr-eyebrow">The honest ledger</p>
      <h2 id="jr-ledger-heading" class="jr-h2 font-headline">What is built, what is drawn, what is unproven</h2>
      <div class="jr-ledger-grid">
        ${Object.entries(LEDGER).map(([status, items]) => `<div class="jr-ledger-col" data-status="${status}">${tag(status)}<ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>`).join('')}
      </div>
      <p class="jr-footnote">Not claimed anywhere: that this app is unbreakable, or definitively quantum-safe. Read the full reasoning in <code>SECURITY.md</code> and <code>THREAT_MODEL.md</code>.</p>
      ${cta ? `<div class="jr-cta">${cta}</div>` : ''}
    </section>
  </section>`;
}

// ---------------------------------------------------------------------------------------------
function parseFx(el) {
  const [a, b] = (el.dataset.win ?? '0 1').split(' ').map(Number);
  const args = (el.dataset.move ?? el.dataset.spin ?? el.dataset.pop ?? '').split(' ').filter(Boolean).map(Number);
  return { el, kind: el.dataset.fx, a, b, args, last: NaN };
}

function applyFx(fx, t) {
  const u = smooth(clamp01((t - fx.a) / Math.max(1e-6, fx.b - fx.a)));
  if (u === fx.last) return;
  fx.last = u;
  const { el, args } = fx;
  if (fx.kind === 'draw') el.setAttribute('stroke-dashoffset', (1 - u).toFixed(4));
  else if (fx.kind === 'fade') el.setAttribute('opacity', u.toFixed(3));
  else if (fx.kind === 'fadeout') el.setAttribute('opacity', el.hasAttribute('data-keep') ? '1' : (1 - u).toFixed(3));
  else if (fx.kind === 'move') el.setAttribute('transform', `translate(${lerp(args[0], args[2], u).toFixed(1)} ${lerp(args[1], args[3], u).toFixed(1)})`);
  else if (fx.kind === 'spin') el.setAttribute('transform', `rotate(${(u * args[2]).toFixed(2)} ${args[0]} ${args[1]})`);
  else if (fx.kind === 'pop') {
    el.setAttribute('opacity', u.toFixed(3));
    const s = 0.6 + 0.4 * u;
    el.setAttribute('transform', `translate(${args[0]} ${args[1]}) scale(${s.toFixed(3)}) translate(${-args[0]} ${-args[1]})`);
  }
}

/**
 * Makes the journey inside `container` follow the scroll position of `scroller` (window or an
 * element). Returns a cleanup function.
 */
export function mountJourney(container, { scroller = window } = {}) {
  const root = container.matches('[data-journey-root]') ? container : container.querySelector('[data-journey-root]');
  if (!root) return () => {};
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isWindow = scroller === window;
  const cards = [...root.querySelectorAll('[data-scene]')];
  const n = cards.length;
  const svg = root.querySelector('.jr-svg');
  const route = svg.querySelector('[data-route]');
  const trail = svg.querySelector('[data-trail]');
  const length = route.getTotalLength();
  trail.setAttribute('stroke-dasharray', `${length.toFixed(1)} ${length.toFixed(1)}`);
  const marker = svg.querySelector('[data-marker]');
  const plain = marker.querySelector('[data-plain]');
  const sealed = marker.querySelector('[data-sealed]');
  const nodes = [...svg.querySelectorAll('[data-node]')].map((el) => ({ el, name: el.dataset.node }));
  const layers = [...svg.querySelectorAll('[data-layer]')].map((el) => {
    const scenes = SCENES.map((s, i) => (s.stage.show.includes(el.dataset.layer) ? i : -1)).filter((i) => i >= 0);
    return { el, scenes, owner: scenes[0] ?? 0, fx: [...el.querySelectorAll('[data-fx]')].map(parseFx), shown: null };
  });
  const chips = [...root.querySelectorAll('[data-rail]')].map((el) => ({ el, scenes: SCENES.map((s, i) => (s.algos.includes(el.dataset.rail) ? i : -1)).filter((i) => i >= 0) }));
  const steps = [...root.querySelectorAll('[data-goto]')];
  const arts = reduced ? [] : [...root.querySelectorAll('.jr-gloss-art')];

  const viewport = () => {
    if (isWindow) return { top: 0, height: window.innerHeight };
    const rect = scroller.getBoundingClientRect();
    return { top: rect.top, height: scroller.clientHeight };
  };
  const READ_LINE = 0.55; // a card is "current" once its top passes 55% of the viewport
  const HOLD = 0.55; // the first 55% of each card is for reading; the stage then moves on

  let lastKey = '';
  let active = -1;
  let height = 0;
  function update() {
    const vp = viewport();
    if (vp.height !== height) { height = vp.height; root.style.setProperty('--jvh', `${height}px`); }
    const line = vp.top + vp.height * READ_LINE;
    const tops = cards.map((card) => card.getBoundingClientRect().top);
    let idx = 0;
    let frac = 0;
    if (line >= tops[0]) {
      for (let i = 0; i < n; i += 1) if (tops[i] <= line) idx = i;
      const next = idx + 1 < n ? tops[idx + 1] : tops[idx] + cards[idx].offsetHeight;
      frac = clamp01((line - tops[idx]) / Math.max(1, next - tops[idx]));
    }
    let pos = idx + (idx < n - 1 ? smooth(clamp01((frac - HOLD) / (1 - HOLD))) : 0);
    const local = clamp01(frac / HOLD);
    if (reduced) pos = Math.round(pos);
    const current = Math.round(pos);
    const progressOf = (j) => (reduced ? (j <= current ? 1 : 0) : j < idx ? 1 : j > idx ? 0 : local);

    // Glossary pictures settle as they come up the screen (independent of the stage).
    for (const art of arts) {
      const r = art.getBoundingClientRect();
      const p = clamp01((vp.top + vp.height - r.top) / (vp.height * 0.55));
      const key = p.toFixed(3);
      if (art.dataset.p === key) continue;
      art.dataset.p = key;
      const e = 1 - smooth(p);
      art.style.transform = `translateY(${(e * 32).toFixed(1)}px) rotate(${(e * -9).toFixed(2)}deg)`;
      art.style.opacity = (0.25 + 0.75 * smooth(p)).toFixed(3);
    }

    const key = `${pos.toFixed(4)}|${local.toFixed(4)}`;
    if (key === lastKey) return;
    lastKey = key;
    const weight = (j) => Math.max(0, 1 - Math.abs(pos - j));

    let m = 0;
    let s = 0;
    const focus = { sender: 0, server: 0, recipient: 0 };
    SCENES.forEach((scene, j) => {
      const w = weight(j);
      if (!w) return;
      m += w * scene.stage.marker;
      s += w * scene.stage.sealed;
      for (const f of scene.stage.focus) focus[f] += w;
    });
    const pt = route.getPointAtLength(m * length);
    marker.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
    plain.setAttribute('opacity', (1 - s).toFixed(3));
    sealed.setAttribute('opacity', s.toFixed(3));
    trail.setAttribute('stroke-dashoffset', (length * (1 - m)).toFixed(1));
    for (const node of nodes) node.el.setAttribute('opacity', (0.42 + 0.58 * Math.min(1, focus[node.name])).toFixed(3));

    for (const layer of layers) {
      const o = Math.min(1, layer.scenes.reduce((sum, j) => sum + weight(j), 0));
      const shown = o > 0.001;
      if (shown !== layer.shown) { layer.el.setAttribute('visibility', shown ? 'visible' : 'hidden'); layer.shown = shown; }
      if (!shown) continue;
      layer.el.setAttribute('opacity', o.toFixed(3));
      const t = progressOf(layer.owner);
      for (const fx of layer.fx) applyFx(fx, t);
    }
    for (const chip of chips) {
      const on = Math.min(1, chip.scenes.reduce((sum, j) => sum + weight(j), 0));
      chip.el.style.opacity = (0.3 + 0.7 * on).toFixed(3);
      chip.el.toggleAttribute('data-on', on > 0.5);
    }
    if (current !== active) {
      active = current;
      cards.forEach((card, i) => card.toggleAttribute('data-active', i === current));
      steps.forEach((step, i) => { if (i === current) step.setAttribute('aria-current', 'step'); else step.removeAttribute('aria-current'); });
    }
  }

  let frame = 0;
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; update(); }); };
  const target = isWindow ? window : scroller;
  target.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  const resize = new ResizeObserver(schedule);
  resize.observe(root);

  // Stepper: scroll so the chosen scene is fully drawn and still being read.
  const onStep = (event) => {
    const button = event.target.closest('[data-goto]');
    if (!button) return;
    const i = Number(button.dataset.goto);
    const vp = viewport();
    const top = cards[i].getBoundingClientRect().top;
    const next = i + 1 < n ? cards[i + 1].getBoundingClientRect().top : top + cards[i].offsetHeight;
    const delta = top + (next - top) * HOLD * 0.98 - (vp.top + vp.height * READ_LINE);
    (isWindow ? window : scroller).scrollBy({ top: delta, behavior: reduced ? 'auto' : 'smooth' });
    cards[i].querySelector('h3')?.setAttribute('tabindex', '-1');
    cards[i].querySelector('h3')?.focus({ preventScroll: true });
  };
  root.addEventListener('click', onStep);

  update();
  return () => {
    cancelAnimationFrame(frame);
    target.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    resize.disconnect();
    root.removeEventListener('click', onStep);
  };
}
