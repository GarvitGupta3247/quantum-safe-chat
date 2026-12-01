// "Letter portal" intro: a giant headline whose first letter is a hole in an ink veil. The live app
// is already rendered underneath, so it is visible through the letter. Scrolling scrubs a zoom into
// the thickest part of that letter's stroke until the letter's interior fills the screen; a click,
// Enter, or a long enough scroll/swipe completes it with a slow, eased flight.
//
// Timing is driven by elapsed time (not frame counts), so it is equally smooth on 60, 90 or 120 Hz
// screens. The layout is recomputed on resize/rotation, so it fits phones, tablets and desktops.

const SVG_NS = 'http://www.w3.org/2000/svg';
const FONT = '"Fraunces Variable", Georgia, serif';
const WEIGHT = 900;
const SEEN_KEY = 'qsc:portal-seen';
const FADE_FROM = 0.72;     // the veil dissolves over the last 28% of the flight
const FLIGHT_MS = 3800;     // full flight from 0%; shorter when the user has already scrubbed in

const svg = (name, attrs = {}) => {
  const el = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
};

function storageGet(key) { try { return globalThis.sessionStorage?.getItem(key); } catch { return null; } }
function storageSet(key, value) { try { globalThis.sessionStorage?.setItem(key, value); } catch { /* private mode */ } }

export function portalAlreadySeen() {
  return storageGet(SEEN_KEY) === '1';
}

// Finds the point inside the glyph that is farthest from its edge (a coarse distance transform on
// a canvas rendering of the same font), relative to the glyph's alphabetic origin.
function deepestPoint(char, fontSize) {
  const pad = Math.ceil(fontSize * 0.3);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.font = `${WEIGHT} ${fontSize}px ${FONT}`;
  const metrics = ctx.measureText(char);
  const width = Math.ceil(metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight) + pad * 2;
  const height = Math.ceil(metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent) + pad * 2;
  canvas.width = width;
  canvas.height = height;
  ctx.font = `${WEIGHT} ${fontSize}px ${FONT}`;
  ctx.fillStyle = '#000';
  const originX = pad + metrics.actualBoundingBoxLeft;
  const originY = pad + metrics.actualBoundingBoxAscent;
  ctx.fillText(char, originX, originY);
  const { data } = ctx.getImageData(0, 0, width, height);
  const filled = (x, y) => x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3] > 127;
  const step = Math.max(1, Math.round(fontSize / 120));
  let best = { x: originX, y: originY - fontSize * 0.35, d: 1 };
  const maxR = Math.ceil(fontSize * 0.2);
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (!filled(x, y)) continue;
      let d = 1;
      search: for (; d < maxR; d += step) {
        for (let a = 0; a < 16; a += 1) {
          const angle = (a / 16) * Math.PI * 2;
          if (!filled(Math.round(x + Math.cos(angle) * d), Math.round(y + Math.sin(angle) * d))) break search;
        }
      }
      if (d > best.d) best = { x, y, d };
    }
  }
  return { dx: best.x - originX, dy: best.y - originY, depth: best.d };
}

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);

export async function runPortal({ behind, onEnter } = {}) {
  const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  try { await document.fonts?.load(`${WEIGHT} 200px "Fraunces Variable"`); } catch { /* fallback font */ }

  const overlay = document.createElement('div');
  overlay.className = 'portal';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'Welcome to QuantumSafe Chat');
  overlay.innerHTML = `
    <div class="portal-hud" aria-hidden="true"><i class="hud-cross tl"></i><i class="hud-cross tr"></i><i class="hud-cross bl"></i><i class="hud-cross br"></i></div>
    <p class="portal-eyebrow"><span class="spectrum-dots"><i></i><i></i><i></i></span>POST-QUANTUM · END-TO-END · RESEARCH PROTOTYPE</p>
    <div class="portal-ring" aria-hidden="true"></div>
    <p class="portal-sub" aria-hidden="true"><span class="outline-word">safe</span><b class="dot d1">.</b> <span class="outline-word">chat</span><b class="dot d2">.</b></p>
    <div class="portal-foot">
      <p class="portal-tagline">Step inside the <em>Q</em>.<br/>Your keys never leave this browser.</p>
      <button id="portalEnter" class="portal-enter" type="button"><span>Enter</span><i aria-hidden="true">↓</i></button>
      <p class="portal-counter" aria-hidden="true"><strong>00</strong><small>%</small></p>
    </div>
    <div class="portal-progress" aria-hidden="true"><i></i></div>`;

  const word = 'Quantum';
  const stage = svg('svg', { class: 'portal-svg', 'aria-hidden': 'true' });
  const defs = svg('defs');
  const mask = svg('mask', { id: 'portalMask', maskUnits: 'userSpaceOnUse', x: 0, y: 0 });
  const maskBase = svg('rect', { x: 0, y: 0, fill: '#fff' });
  const textAttrs = { class: 'portal-word', 'font-weight': WEIGHT };
  const zoom = svg('g');
  const maskZoom = svg('g');
  const maskText = svg('text', { ...textAttrs, fill: '#fff' });
  const holeSpan = svg('tspan', { fill: '#000' });
  holeSpan.textContent = word[0];
  const restMaskSpan = svg('tspan', { fill: '#fff' });
  restMaskSpan.textContent = word.slice(1);
  maskText.append(holeSpan, restMaskSpan);
  maskZoom.append(maskText);
  mask.append(maskBase, maskZoom);
  const gradient = svg('linearGradient', { id: 'portalGradient', x1: 0, y1: 0, x2: 1, y2: 0 });
  [['0%', '#3de0ff'], ['55%', '#e0398f'], ['100%', '#f5a524']].forEach(([offset, color]) => gradient.append(svg('stop', { offset, 'stop-color': color })));
  defs.append(mask, gradient);
  const veil = svg('rect', { class: 'portal-veil', x: 0, y: 0, mask: 'url(#portalMask)' });
  const visibleText = svg('text', { ...textAttrs, class: 'portal-word portal-word-visible' });
  const ghost = svg('tspan', { fill: 'transparent', class: 'portal-hole-outline' });
  ghost.textContent = word[0];
  const restSpan = svg('tspan');
  restSpan.textContent = word.slice(1);
  visibleText.append(ghost, restSpan);
  zoom.append(visibleText);
  stage.append(defs, veil, zoom);
  overlay.prepend(stage);
  document.body.append(overlay);
  document.documentElement.classList.add('portal-open');
  behind?.classList.add('portal-behind');

  const ring = overlay.querySelector('.portal-ring');
  const counter = overlay.querySelector('.portal-counter strong');
  const bar = overlay.querySelector('.portal-progress i');
  let geometry = null;
  let progress = 0;

  function apply(p) {
    if (!geometry) return;
    const { focus, endScale } = geometry;
    // Linear in log-scale: equal steps of p feel like equal steps of zoom.
    const scale = Math.exp(Math.log(endScale) * p);
    const transform = `translate(${focus.x} ${focus.y}) scale(${scale.toFixed(5)}) translate(${-focus.x} ${-focus.y})`;
    zoom.setAttribute('transform', transform);
    maskZoom.setAttribute('transform', transform);
    const t = p <= FADE_FROM ? 0 : (p - FADE_FROM) / (1 - FADE_FROM);
    const fade = 1 - t * t * (3 - 2 * t); // smoothstep dissolve
    veil.style.opacity = fade.toFixed(4);
    zoom.style.opacity = fade.toFixed(4);
    overlay.style.setProperty('--p', p.toFixed(4));
    if (counter) counter.textContent = String(Math.round(p * 100)).padStart(2, '0');
    if (bar) bar.style.transform = `scaleX(${p.toFixed(4)})`;
  }

  // Fits the headline to whatever window this is (phone, tablet, laptop, ultrawide; portrait or
  // landscape) and recomputes the zoom target.
  function layout() {
    const W = Math.max(1, window.innerWidth);
    const H = Math.max(1, window.innerHeight);
    stage.setAttribute('width', W);
    stage.setAttribute('height', H);
    stage.setAttribute('viewBox', `0 0 ${W} ${H}`);
    for (const el of [mask, maskBase, veil]) { el.setAttribute('width', W); el.setAttribute('height', H); }
    const probe = 100;
    for (const text of [maskText, visibleText]) text.setAttribute('font-size', probe);
    const perPx = visibleText.getComputedTextLength() / probe || 3.6;
    const fontSize = Math.round(Math.max(40, Math.min((W * 0.88) / perPx, H * 0.36, 460)));
    for (const text of [maskText, visibleText]) text.setAttribute('font-size', fontSize);
    const length = visibleText.getComputedTextLength();
    const x = Math.round((W - length) / 2);
    const y = Math.round(H * 0.46 + fontSize * 0.3);
    for (const text of [maskText, visibleText]) { text.setAttribute('x', x); text.setAttribute('y', y); }
    const deep = deepestPoint(word[0], fontSize);
    const focus = { x: x + deep.dx, y: y + deep.dy };
    // Zoom until the stroke covers the screen, but never past an effective glyph size of ~7000px:
    // browsers stop drawing text beyond a size limit, which would make the hole vanish. The last
    // stretch dissolves the veil instead.
    const cornerDistance = Math.max(...[[0, 0], [W, 0], [0, H], [W, H]].map(([cx, cy]) => Math.hypot(cx - focus.x, cy - focus.y)));
    const endScale = Math.max(2, Math.min((cornerDistance / Math.max(2, deep.depth)) * 1.05, 7000 / fontSize));
    ring?.style.setProperty('--fx', `${focus.x}px`);
    ring?.style.setProperty('--fy', `${focus.y}px`);
    ring?.style.setProperty('--rs', `${Math.round(Math.max(44, Math.min(170, fontSize * 0.42)))}px`);
    overlay.style.setProperty('--fs', `${fontSize}px`);
    overlay.style.setProperty('--sub-top', `${Math.round(y + fontSize * 0.2)}px`);
    geometry = { focus, endScale };
    apply(progress);
  }

  layout();
  let resizeTimer = null;
  const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(layout, 80); };
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  return new Promise((resolve) => {
    let frame = null;
    let target = 0;
    let committed = false;
    let idleTimer = null;
    let last = performance.now();
    let flight = null; // { from, start, duration } once committed

    const finish = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      storageSet(SEEN_KEY, '1');
      overlay.classList.add('is-done');
      document.documentElement.classList.remove('portal-open');
      // The site settles in slowly: the app eases from its pushed-back state while its panels rise.
      behind?.classList.remove('portal-behind');
      behind?.classList.add('portal-arrived');
      setTimeout(() => overlay.remove(), 1400);
      onEnter?.();
      resolve();
    };

    const run = (now) => {
      frame = null;
      const dt = Math.min(64, now - last);
      last = now;
      if (flight) {
        const t = Math.min(1, (now - flight.start) / flight.duration);
        progress = flight.from + (1 - flight.from) * easeInOut(t);
        apply(progress);
        if (t >= 1) return finish();
      } else {
        // Scrubbing: a damped follow of the scroll/swipe target, frame-rate independent.
        progress += (target - progress) * (1 - Math.exp(-dt / 220));
        apply(progress);
        if (Math.abs(target - progress) < 0.0004) return;
      }
      frame = requestAnimationFrame(run);
    };
    const kick = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(run); } };
    const commit = () => {
      if (committed) return;
      committed = true;
      clearTimeout(idleTimer);
      overlay.classList.add('is-entering');
      if (reduce) { overlay.classList.add('is-fading'); setTimeout(finish, 600); return; }
      flight = { from: progress, start: performance.now(), duration: 1400 + (FLIGHT_MS - 1400) * (1 - progress) };
      kick();
    };
    const nudge = (delta) => {
      if (committed) return;
      target = Math.max(0, Math.min(1, target + delta));
      if (target > 0.3) return commit();
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { if (!committed) { target = 0; kick(); } }, 1000); // spring back
      kick();
    };
    const onWheel = (event) => {
      event.preventDefault();
      const pixels = event.deltaMode === 1 ? event.deltaY * 32 : event.deltaY; // lines -> pixels
      nudge(Math.sign(pixels) * Math.min(Math.abs(pixels), 100) / 1100);
    };
    const onKey = (event) => { if (['Enter', ' ', 'ArrowDown', 'PageDown'].includes(event.key)) { event.preventDefault(); commit(); } };
    let touchY = 0;
    const onTouchStart = (event) => { touchY = event.touches[0].clientY; };
    const onTouchMove = (event) => { const y2 = event.touches[0].clientY; nudge((touchY - y2) / 900); touchY = y2; };

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    overlay.querySelector('#portalEnter').addEventListener('click', commit);
    stage.addEventListener('click', commit);
    requestAnimationFrame(() => overlay.classList.add('is-ready'));
    overlay.querySelector('#portalEnter').focus({ preventScroll: true });
  });
}
