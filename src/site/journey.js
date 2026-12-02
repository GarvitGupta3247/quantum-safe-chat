// "How it works": a short explainer film (a low-poly 3D world, journey-world.js) that plays inside a
// video frame with play/pause, a scrubber and chapters (journey-story.js). Everything behind it
// (every algorithm, every claim with its code evidence and status) sits in one closed "For the
// technical reader" section.
//
// Used by the public site (#journey) and the app's "How it works" tab. CSP: no style attributes in
// markup; per-frame values go through the CSSOM.
import { ALGORITHMS, INTRO, LEDGER, SCENES, SERVER_VIEW, STATUS } from './journey-content.js';
import { SHOTS } from './journey-story.js';
import { wobble } from './art.js';

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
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
  <li class="jx-step" id="journey-${scene.id}">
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




// ---------------------------------------------------------------------------------------------
// The video: the low-poly film (journey-world.js, three.js, loaded on demand) playing inside a
// 16:9 frame like a video. Nothing plays until the visitor presses play; then the clock runs one
// shot every SHOT_SECONDS, with pause, a scrubber, and chapters that jump to their shot.
const SHOT_SECONDS = 4;
const DURATION = SHOTS.length * SHOT_SECONDS;

const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>';
const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>';
const REPLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5a7 7 0 1 1-6.6 4.7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M4 4.5v5.2h5.2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const EXPAND = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SHRINK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const words = (text) => text.split(' ').map((w) => `<span class="jx-word">${esc(w)}</span>`).join(' ');

function shotCaption(shot, i) {
  return `
    <li class="jx-shot" data-shot-caption="${i}"${i === 0 ? ' data-on' : ''}>
      ${shot.kicker ? `<p class="jx-cap-kicker">${esc(shot.kicker)}</p>` : ''}
      <p class="jx-chip font-headline">${words(shot.chip)}</p>
      <p class="jx-sub">${esc(shot.sub)}</p>
    </li>`;
}

const callouts = () => SHOTS.flatMap((shot, i) => (shot.callouts ?? []).map((c) => `
  <div class="jx-callout" data-callout="${c.anchor}" data-shot="${i}" data-win="${c.win[0]} ${c.win[1]}"${c.tone ? ` data-tone="${c.tone}"` : ''}>
    <span class="jx-callout-dot"></span><span class="jx-callout-line"></span><span class="jx-callout-text">${esc(c.text)}</span>
  </div>`)).join('');

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function player() {
  return `
    <div class="jx-frame" data-player data-state="poster">
      <div class="jx-screen">
        <canvas class="jx-canvas" aria-hidden="true"></canvas>
        <div class="jx-callouts" aria-hidden="true">${callouts()}</div>
        <ol class="jx-captions" aria-live="polite">${SHOTS.map(shotCaption).join('')}</ol>
        <button class="jx-big" type="button" data-big aria-label="Play the video"><span class="jx-play">${PLAY}</span></button>
        <p class="jx-fallback" hidden>This browser has 3D graphics (WebGL) turned off, so the video cannot play. The chapters below tell the same story.</p>
      </div>
      <div class="jx-bar">
        <button class="jx-toggle" type="button" data-toggle aria-label="Play">${PLAY}</button>
        <input class="jx-seek" type="range" min="0" max="${DURATION * 10}" step="1" value="0" data-seek aria-label="Seek" aria-valuetext="0:00 of ${clock(DURATION)}">
        <span class="jx-time" data-time>0:00 / ${clock(DURATION)}</span>
        <button class="jx-toggle" type="button" data-full aria-label="Full screen" aria-pressed="false">${EXPAND}</button>
      </div>
    </div>`;
}

/** What the video walks through: the plain-language shots, as chapters that jump to their shot. */
function chapters() {
  return `
    <ol class="jx-chapters" aria-label="Chapters">
      ${SHOTS.map((shot, i) => (shot.backs?.length ? `<li><button class="jx-chapter" type="button" data-chapter="${i}"><span class="jx-chapter-num">${clock(i * SHOT_SECONDS)}</span><span>${esc(shot.chip)}</span></button></li>` : '')).join('')}
    </ol>`;
}

function technicalNotes() {
  return `
  <details class="jx-deep">
    <summary>
      <span class="jx-deep-title font-headline">For the technical reader</span>
      <span class="jx-deep-sub">Every algorithm, every claim with the code behind it, and what is still unproven.</span>
    </summary>
    <div class="jx-deep-body jr">
      <p class="jr-honesty">${esc(INTRO.honesty)}</p>
      <ul class="jr-legend" aria-label="How claims are marked">${Object.keys(STATUS).map((s) => `<li>${tag(s)}<span>${esc(STATUS[s].help)}</span></li>`).join('')}</ul>
      <h2 class="jr-h2 font-headline">Step by step</h2>
      <ol class="jx-steps">${SCENES.map(sceneCard).join('')}</ol>
      <h2 class="jr-h2 font-headline">Eleven algorithms, one job each</h2>
      <ul class="jr-gloss-grid">${ALGORITHMS.map(glossaryCard).join('')}</ul>
      <h2 class="jr-h2 font-headline">What is built, what is drawn, what is unproven</h2>
      <div class="jr-ledger-grid">
        ${Object.entries(LEDGER).map(([status, items]) => `<div class="jr-ledger-col" data-status="${status}">${tag(status)}<ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>`).join('')}
      </div>
      <p class="jr-footnote">The video is a picture, not a diagram: the islands, drone and padlocks are metaphors. Not claimed anywhere: that this app is unbreakable, or definitively quantum-safe. Full reasoning in <code>SECURITY.md</code> and <code>THREAT_MODEL.md</code>.</p>
    </div>
  </details>`;
}

/** Full markup. `cta` is optional extra HTML for the end (the site adds "Open the app"). */
export function journeyMarkup({ cta = '' } = {}) {
  return `
  <section class="jx" id="journey" aria-labelledby="jx-heading" data-journey-root>
    <header class="jx-head">
      <p class="jx-kicker">${esc(INTRO.eyebrow)}</p>
      <h1 id="jx-heading" class="jx-title font-headline">${INTRO.title.map(esc).join(' ')}</h1>
      <p class="jx-lede">${esc(INTRO.lede)}</p>
    </header>
    <figure class="jx-video">
      ${player()}
      <figcaption>${chapters()}</figcaption>
    </figure>
    <div class="jx-after">
      <p class="jx-fine">${esc(INTRO.fineprint)}</p>
      ${cta ? `<div class="jx-cta">${cta}</div>` : ''}
      ${technicalNotes()}
    </div>
  </section>`;
}

// ---------------------------------------------------------------------------------------------
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const fade = (u, a, b) => Math.min(clamp01((u - a) / 0.06), b >= 1 ? 1 : clamp01((b - u) / 0.06));

/**
 * Makes the player in `container` work. Returns a cleanup function. The app keeps the same node
 * across its re-renders, so it mounts once; playback pauses whenever the node leaves the page.
 */
export function mountJourney(container, { fillOnly = false } = {}) {
  const root = container.matches('[data-journey-root]') ? container : container.querySelector('[data-journey-root]');
  const frame = root?.querySelector('[data-player]');
  if (!frame) return () => {};
  const canvas = frame.querySelector('.jx-canvas');
  const big = frame.querySelector('[data-big]');
  const toggle = frame.querySelector('[data-toggle]');
  const seek = frame.querySelector('[data-seek]');
  const time = frame.querySelector('[data-time]');
  const captions = [...frame.querySelectorAll('[data-shot-caption]')].map((el) => ({ el, words: [...el.querySelectorAll('.jx-word')] }));
  const marks = [...frame.querySelectorAll('[data-callout]')].map((el) => {
    const [a, b] = el.dataset.win.split(' ').map(Number);
    return { el, name: el.dataset.callout, shot: Number(el.dataset.shot), a, b };
  });
  const chapterButtons = [...root.querySelectorAll('[data-chapter]')];

  let world = null;
  let failed = false;
  let disposed = false;
  let seconds = 0;
  let playing = false;
  let last = 0;
  let raf = 0;
  let shown = -1;
  let size = '';

  function draw() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (world && `${w}x${h}` !== size) { size = `${w}x${h}`; world.resize(w, h); }
    seconds = Math.min(DURATION, Math.max(0, seconds));
    const t = Math.min(SHOTS.length - 1e-4, (seconds / DURATION) * SHOTS.length);
    const s = Math.floor(t);
    const u = t - s;
    if (s !== shown) {
      captions.forEach((c, i) => c.el.toggleAttribute('data-on', i === s));
      chapterButtons.forEach((b) => b.toggleAttribute('data-current', Number(b.dataset.chapter) === s));
      root.dataset.shot = SHOTS[s].id;
      shown = s;
    }
    const cap = captions[s];
    // The poster (before play) shows its caption whole; while playing, words arrive one by one.
    const poster = frame.dataset.state === 'poster';
    cap.words.forEach((el, i) => {
      const k = poster ? 1 : clamp01((u - 0.02 - (i / cap.words.length) * 0.22) / 0.08);
      el.style.opacity = k >= 1 ? '' : k.toFixed(3);
      el.style.transform = k >= 1 ? '' : `translateY(${((1 - k) * 0.35).toFixed(3)}em) scale(${(0.92 + 0.08 * k).toFixed(3)})`;
    });
    if (world) {
      world.render(t);
      for (const m of marks) {
        const o = m.shot === s ? fade(u, m.a, m.b) : 0;
        const at = o > 0 ? world.project(m.name) : null;
        const show = Boolean(at?.visible) && o > 0;
        m.el.style.opacity = !show ? '0' : o >= 1 ? '1' : o.toFixed(3);
        if (show) m.el.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
      }
    }
    seek.value = String(Math.round(seconds * 10));
    seek.setAttribute('aria-valuetext', `${clock(seconds)} of ${clock(DURATION)}`);
    time.textContent = `${clock(seconds)} / ${clock(DURATION)}`;
  }

  function setState(state) {
    frame.dataset.state = state;
    const icon = state === 'playing' ? PAUSE : state === 'ended' ? REPLAY : PLAY;
    const label = state === 'playing' ? 'Pause' : state === 'ended' ? 'Replay' : 'Play';
    toggle.innerHTML = icon;
    toggle.setAttribute('aria-label', label);
    big.querySelector('.jx-play').innerHTML = state === 'ended' ? REPLAY : PLAY;
    big.setAttribute('aria-label', `${label} the video`);
  }

  function tick() {
    raf = 0;
    if (!playing) return;
    if (!root.isConnected || document.hidden) { pause(); return; }
    // One clock (performance.now) for both ends: a frame's own timestamp can predate the click
    // that started playback, and a negative step once sent the film to "shot -1" and stalled it.
    const now = performance.now();
    seconds = Math.min(DURATION, seconds + Math.min(0.1, Math.max(0, now - last) / 1000));
    last = now;
    if (seconds >= DURATION) { playing = false; setState('ended'); }
    else raf = requestAnimationFrame(tick);
    draw();
  }

  function play() {
    if (failed) return;
    if (seconds >= DURATION) seconds = 0;
    playing = true;
    setState('playing');
    last = performance.now();
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function pause() {
    playing = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (frame.dataset.state === 'playing') setState('paused');
  }
  const flip = () => (playing ? pause() : play());

  big.addEventListener('click', play);
  toggle.addEventListener('click', flip);
  canvas.addEventListener('click', flip);
  seek.addEventListener('input', () => {
    seconds = Number(seek.value) / 10;
    if (frame.dataset.state === 'poster' || frame.dataset.state === 'ended') setState('paused');
    draw();
  });
  chapterButtons.forEach((b) => b.addEventListener('click', () => {
    seconds = Number(b.dataset.chapter) * SHOT_SECONDS;
    draw();
    play();
    frame.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }));
  // Full screen: the browser's own where it exists; otherwise (iPhone Safari only allows it for
  // <video>) the frame fills the window instead. Escape leaves either. The app passes `fillOnly`:
  // it moves this node on every shell re-render, and moving a fullscreen element ends fullscreen.
  const fullButton = frame.querySelector('[data-full]');
  const nativeFull = !fillOnly && typeof frame.requestFullscreen === 'function' && document.fullscreenEnabled !== false;
  const isFull = () => document.fullscreenElement === frame || frame.hasAttribute('data-fill');
  function syncFull() {
    const on = isFull();
    fullButton.innerHTML = on ? SHRINK : EXPAND;
    fullButton.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
    fullButton.setAttribute('aria-pressed', String(on));
    document.documentElement.toggleAttribute('data-jx-fill', frame.hasAttribute('data-fill'));
    if (!playing) draw();
  }
  const fill = (on) => { frame.toggleAttribute('data-fill', on); syncFull(); };
  function setFull(on) {
    if (on === isFull()) return;
    if (!on) {
      if (frame.hasAttribute('data-fill')) fill(false);
      else document.exitFullscreen?.().catch(() => {});
      return;
    }
    if (nativeFull) frame.requestFullscreen().catch(() => fill(true));
    else fill(true);
  }
  const onEscape = (e) => { if (e.key === 'Escape' && frame.hasAttribute('data-fill')) fill(false); };
  fullButton.addEventListener('click', () => setFull(!isFull()));
  canvas.addEventListener('dblclick', () => setFull(!isFull()));
  document.addEventListener('fullscreenchange', syncFull);
  document.addEventListener('keydown', onEscape);

  frame.addEventListener('keydown', (e) => {
    if (e.target === seek) return;
    if (e.key === ' ' || e.key === 'k') { e.preventDefault(); flip(); }
    if (e.key === 'f') { e.preventDefault(); setFull(!isFull()); }
  });
  const onVisibility = () => { if (document.hidden) pause(); };
  document.addEventListener('visibilitychange', onVisibility);
  const resize = new ResizeObserver(() => { if (!playing) draw(); });
  resize.observe(frame);

  import('./journey-world.js').then(({ createWorld }) => {
    if (disposed) return;
    world = createWorld(canvas);
    root.dataset.film = 'ready';
    size = '';
    draw();
  }).catch(() => {
    failed = true;
    root.dataset.film = 'unavailable';
    frame.querySelector('.jx-fallback').hidden = false;
    big.hidden = true;
  });

  draw();
  return () => {
    disposed = true;
    pause();
    document.removeEventListener('fullscreenchange', syncFull);
    document.removeEventListener('keydown', onEscape);
    if (frame.hasAttribute('data-fill')) { frame.removeAttribute('data-fill'); document.documentElement.removeAttribute('data-jx-fill'); }
    document.removeEventListener('visibilitychange', onVisibility);
    resize.disconnect();
    world?.dispose();
    world = null;
  };
}
