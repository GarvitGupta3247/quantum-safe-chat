// The public landing page, built on the two26 design system (DESIGN.md). Rendered as markup plus a
// few small behaviours: the intro loader, entrances on scroll, read-as-you-scroll text, the feature
// cards' scroll reveal, the drawing path, the development-cycle ribbon, the mobile menu and the FAQ.
// CSP note: no style attributes. Stagger delays are literal Tailwind classes ([--d:120ms]) so
// Tailwind can see them; scroll-linked values are written through the CSSOM.
import { about, algorithms, cycle, faq, features, footer, hero, how, intro, nav, site } from './content.js';
import { algoArt, art, faqArt, heroScene, howIcons } from './art.js';
import { journeyMarkup, mountJourney } from './journey.js';

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Literal class names (Tailwind only generates classes it can read in source).
const D = {
  0: '[--d:0ms]', 60: '[--d:60ms]', 70: '[--d:70ms]', 80: '[--d:80ms]', 90: '[--d:90ms]', 110: '[--d:110ms]',
  120: '[--d:120ms]', 150: '[--d:150ms]', 160: '[--d:160ms]', 180: '[--d:180ms]', 190: '[--d:190ms]', 200: '[--d:200ms]',
  210: '[--d:210ms]', 215: '[--d:215ms]', 220: '[--d:220ms]', 250: '[--d:250ms]', 260: '[--d:260ms]', 280: '[--d:280ms]',
  300: '[--d:300ms]', 320: '[--d:320ms]', 360: '[--d:360ms]', 410: '[--d:410ms]', 420: '[--d:420ms]', 500: '[--d:500ms]', 560: '[--d:560ms]',
};
const TONE = {
  blush: 'bg-blush text-ember-ink',
  sand: 'bg-sand text-ember-ink',
  signal: 'bg-signal-orange text-ink-black',
  ink: 'bg-ink-black text-off-white',
  off: 'bg-off-white text-ember-ink',
  ember: 'bg-ember-ink text-cream',
};

const pad = 'px-16 py-96 md:px-24 lg:px-40 lg:py-160';

// Easings for scroll-scrubbed motion, matching the original's GSAP curves.
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const backOut = (t, s = 1.70158) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
const power1Out = (t) => 1 - (1 - t) ** 2;
const power1InOut = (t) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2);
/** CSS linear() samples of GSAP's elastic.out(amplitude, period), for the footer logo's spring. */
function elasticOut(amplitude = 1.2, period = 0.35, steps = 48) {
  const s = (period / (2 * Math.PI)) * Math.asin(1 / amplitude);
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const y = t === 0 ? 0 : amplitude * 2 ** (-10 * t) * Math.sin(((t - s) * 2 * Math.PI) / period) + 1;
    pts.push(y.toFixed(4));
  }
  return `linear(${pts.join(', ')})`;
}
const eyebrow = 'text-18 font-medium uppercase leading-100';
// Orange scribble that draws in behind a nav pill's label on hover.
const scribble = '<svg class="nav-scribble" viewBox="0 0 80 36" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M4 24 C 10 6, 18 8, 20 18 S 30 34, 38 16 S 52 2, 56 18 S 70 32, 76 10"/></svg>';
const navPill = (item) => `<a href="${item.href}" class="nav-pill">${scribble}<span class="nav-pill-label">${esc(item.label)}</span></a>`;

const arrow = (cls = 'cta-icon') => `<svg viewBox="0 0 16 16" aria-hidden="true" class="${cls}"><path d="M4 12 12 4M6 4h6v6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export function cta(label, { href = '#signin', id = '', size = '', tag = 'a', type = 'button' } = {}) {
  const attrs = `${id ? ` id="${id}"` : ''}${size ? ` data-size="${size}"` : ''}`;
  const open = tag === 'a' ? `<a href="${href}" class="cta"${attrs}>` : `<button type="${type}" class="cta"${attrs}>`;
  return `${open}<span class="cta-clip" aria-hidden="true"><span class="cta-flood"></span></span><span class="cta-label">${esc(label)}</span><span class="cta-arrow" aria-hidden="true">${arrow()}</span></${tag}>`;
}

function maskLines(lines, delays = [0, 90, 160, 210, 250, 280, 300]) {
  return lines.map((line, i) => `<span class="mask-line"><span class="mask-line-inner ${D[delays[i] ?? 300]}">${esc(line)}</span></span>`).join('');
}

const eyebrowEl = (text) => `<p class="fade-up ${eyebrow}">${esc(text)}</p>`;

function marquee(label, items, { cls = '', speed = 'normal', driven = false } = {}) {
  return `<div class="marquee ${cls}" data-speed="${speed}"${driven ? ' data-scroll-marquee' : ''}><span class="sr-only">${esc(label)}</span><div class="marquee-track" aria-hidden="true"><div class="marquee-half">${items}</div><div class="marquee-half">${items}</div></div></div>`;
}

// ---------------------------------------------------------------------------------------------
function navMarkup() {
  return `
  <header class="nav-enter fixed inset-x-0 top-0 z-30 px-16 pt-20 md:px-24 lg:px-20">
    <div class="flex items-center justify-between gap-16">
      <nav aria-label="Primary" class="hidden gap-8 lg:flex">${nav.slice(0, 2).map(navPill).join('')}</nav>
      <a href="#top" class="logotype nav-logo lg:absolute lg:left-1/2 lg:-translate-x-1/2">${esc(site.name)}</a>
      <div class="hidden items-center gap-24 lg:flex">
        <p class="text-14 font-medium leading-120">${esc(site.status[0])}<br />${esc(site.status[1])}</p>
        ${cta('Open the app')}
      </div>
      <button type="button" class="menu-toggle lg:hidden" aria-expanded="false" aria-controls="mobile-menu" aria-label="Open menu" data-open="false"><i></i><i></i></button>
    </div>
    <div id="mobile-menu" class="menu-drawer lg:hidden" data-open="false" inert>
      <nav aria-label="Mobile" class="flex flex-col gap-8">${nav.map((item, i) => `<a href="${item.href}" class="menu-link font-headline text-52 uppercase leading-95 ${D[[60, 110, 150, 180][i]]}">${esc(item.label)}</a>`).join('')}</nav>
      <div class="menu-link mt-48 ${D[220]}">${cta('Open the app')}</div>
    </div>
  </header>`;
}

function heroMarkup() {
  // Like the original: the headline sits right under the nav with tilted pills across it, thick
  // looping ribbons hang off both edges, and an illustrated scene fills the rest of the screen.
  const place = ['md:absolute md:left-1/12 md:top-1/3 md:-rotate-6', 'md:absolute md:left-1/2 md:-top-8 md:rotate-3', 'md:absolute md:right-1/12 md:bottom-0 md:-rotate-3'];
  const delays = [420, 500, 560];
  return `
  <section id="top" class="relative overflow-hidden bg-hero-blush">
    <div data-reveal="hero" class="relative pt-96 lg:pt-96">
      <svg class="draw-in hero-loop pointer-events-none absolute -left-48 top-1/3 w-1/3 md:w-1/6 ${D[420]}" viewBox="0 0 220 520" fill="none" aria-hidden="true"><path pathLength="1" class="stroke-signal-orange" stroke-width="22" stroke-linecap="round" d="M-40 30 C 120 20, 200 150, 150 250 C 110 330, 10 320, 30 250 C 50 180, 200 200, 190 330 C 180 440, 80 500, -40 500"/></svg>
      <svg class="draw-in hero-loop pointer-events-none absolute -right-48 top-1/12 w-1/3 md:w-1/5 ${D[560]}" viewBox="0 0 300 420" fill="none" aria-hidden="true"><path pathLength="1" class="stroke-signal-orange" stroke-width="22" stroke-linecap="round" d="M340 40 C 180 10, 60 90, 70 200 C 80 300, 220 330, 250 240 C 280 150, 160 110, 110 190 C 60 270, 130 390, 340 400"/></svg>
      <div class="relative z-10 mx-auto w-full px-16 lg:w-11/12">
        <h1 class="text-center font-display text-52 font-bold uppercase leading-80 text-signal-orange md:text-80 lg:text-100">${maskLines(hero.lines)}</h1>
        <ul class="mt-24 flex flex-wrap justify-center gap-8 md:mt-0" aria-label="About QuantumSafe Chat">
          ${hero.pills.map((pill, i) => `<li class="pop rounded-pill bg-ink-black px-24 py-8 text-14 font-medium leading-120 text-blush ${place[i]} ${D[delays[i]]}">${esc(pill)}</li>`).join('')}
        </ul>
      </div>
      <div class="fade-up relative z-10 mt-32 flex flex-wrap items-center justify-center gap-16 md:mt-48 ${D[560]}">
        ${cta('Open the app', { id: 'heroCta', size: 'lg' })}
        ${navPill({ href: '#how', label: 'How it works' })}
      </div>
      <div class="hero-scene fade-up ${D[300]}" aria-hidden="true">
        <svg viewBox="0 0 1440 640" preserveAspectRatio="xMidYMax slice" class="feature-art hero-art">
          <g class="art-base">${heroScene()}</g>
        </svg>
      </div>
    </div>
    ${marquee(hero.marquee.join(', '), hero.marquee.map((item) => `<span class="flex items-center gap-24 pr-24 font-headline text-18 uppercase leading-120 text-ink-black">${esc(item)}<span aria-hidden="true">•</span></span>`).join(''), { cls: 'relative z-10 bg-signal-orange py-12', driven: true })}
  </section>`;
}

function aboutMarkup() {
  // Like the original: the section holds still while a huge centred paragraph is written in letter
  // by letter as you scroll (unread ember, a bright orange pen tip, read black), and three tilted
  // orange pills pop in over the text along the way.
  const words = about.text.split(' ').map((word) => `<span class="about-word">${[...word].map((ch) => `<span class="about-char" data-char>${esc(ch)}</span>`).join('')}</span>`).join(' ');
  return `
  <section id="about" class="bg-cream">
    <div class="about-scroller" data-about>
      <div class="about-stage">
        <p class="${eyebrow}">${esc(about.eyebrow)}</p>
        <div class="about-copy">
          <p class="about-text font-headline leading-105"><span class="sr-only">${esc(about.text)}</span><span aria-hidden="true">${words}</span></p>
          <ul class="about-pills" aria-label="In short">
            ${about.pills.map((pill, i) => `<li class="about-pill rounded-pill bg-signal-orange px-24 py-12 text-14 font-medium leading-120 text-ink-black" data-pill="${i}">${esc(pill)}</li>`).join('')}
          </ul>
        </div>
      </div>
    </div>
  </section>`;
}

function showcaseMarkup() {
  // Like the original's showcase strip: square picture tiles packed almost edge to edge (4px apart),
  // 12px corners, lots of air above and below. Each tile is its algorithm's illustration, with the
  // short label in the corner sliding gently against the strip and the full name along the bottom.
  // The strip moves only when you scroll.
  const slides = algorithms.map((algo, i) => `
    <div class="slide algo-slide rounded-slide ${TONE[algo.tone]}" data-tone="${algo.tone}" data-slide>
      <svg viewBox="0 0 400 360" class="feature-art algo-art" aria-hidden="true"><g class="algo-palette">${algoArt[i]()}</g></svg>
      <span class="algo-short font-display text-52 font-bold uppercase leading-80" data-slide-label>${esc(algo.short)}</span>
      <span class="algo-name text-14 font-medium uppercase leading-120">${esc(algo.name)}</span>
    </div>`).join('');
  // The section also holds the page still while you scroll through it: the scroll moves the strip
  // sideways instead, then lets go once every tile has passed (data-pin; height set by script).
  return `<section aria-label="The algorithms inside" class="bg-cream"><div class="showcase-pin" data-showcase-pin><div class="showcase-stage">${marquee('The algorithms inside: ' + algorithms.map((a) => a.name).join(', '), slides, { speed: 'slow', driven: true })}</div></div></section>`;
}

// The hover brush: a zigzag stroke that, drawn wide, paints the whole 400x500 card.
const BRUSH = 'M-60 40 C 120 -20, 280 60, 460 0 C 300 150, 100 110, -60 200 C 120 250, 280 200, 460 240 C 300 380, 100 340, -60 430 C 120 500, 280 470, 460 520';

function featuresMarkup() {
  // Like the original's "Selected works": eyebrow at the far left, the heading centred, tall
  // picture cards, then a big orange closing line with black pills across it and a small button.
  const place = ['md:absolute md:left-1/3 md:-top-8 md:rotate-3', 'md:absolute md:right-1/6 md:top-1/3 md:-rotate-3', 'md:absolute md:left-1/4 md:top-2/3 md:-rotate-2'];
  return `
  <section id="features" class="bg-cream ${pad}">
    <div data-reveal class="relative mb-48 grid gap-16 lg:mb-96 lg:grid-cols-12">
      <div class="lg:absolute lg:left-0 lg:top-0">${eyebrowEl(features.eyebrow)}</div>
      <h2 class="font-headline text-52 uppercase leading-85 text-ink-black md:text-100 lg:col-span-12 lg:text-center">${maskLines(features.heading)}</h2>
    </div>
    <ul class="grid gap-40 md:grid-cols-2 md:gap-32 lg:grid-cols-3">
      ${features.items.map((item, i) => {
        const drawing = art[i]();
        return `
      <li data-reveal>
        <a href="${item.href}" class="feature-link" data-tone="${item.tone}">
          <div class="feature-clip" data-feature-clip>
            <div class="feature-media" data-feature-media>
              <svg viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice" class="feature-art" aria-hidden="true">
                <defs><mask id="feature-brush-${i}" maskUnits="userSpaceOnUse" x="-100" y="-100" width="600" height="700"><path class="feature-brush" pathLength="1" d="${BRUSH}"/></mask></defs>
                <g class="art-base">${drawing}</g>
                <g class="art-alt" mask="url(#feature-brush-${i})">${drawing}</g>
              </svg>
            </div>
          </div>
          <div class="fade-up mt-16 flex items-center gap-12 ${D[120]}">
            <span class="grid size-48 shrink-0 place-items-center rounded-badge bg-signal-orange font-headline text-18 leading-100 text-ink-black" aria-hidden="true">${esc(item.glyph)}</span>
            <div class="min-w-0 flex-1">
              <h3 class="font-headline text-24 font-medium uppercase leading-100 text-ink-black">${esc(item.title)}</h3>
              <p class="mt-8 text-14 font-medium uppercase leading-120 text-ember-ink">${esc(item.caption)}</p>
            </div>
            <span class="feature-arrow grid size-40 shrink-0 place-items-center rounded-circle bg-signal-orange text-ink-black" aria-hidden="true">${arrow('size-16')}</span>
          </div>
        </a>
      </li>`;
      }).join('')}
    </ul>
    <div data-reveal class="mt-96 flex flex-col items-center gap-32 text-center lg:mt-160">
      <div class="relative">
        <p class="font-display text-52 font-bold uppercase leading-85 text-signal-orange md:text-80">${maskLines(features.stack, [0, 90, 160])}</p>
        <ul class="mt-24 flex flex-wrap justify-center gap-8 md:mt-0" aria-label="Who cannot read it">
          ${features.pills.map((pill, i) => `<li class="pop rounded-pill bg-ink-black px-24 py-8 text-14 font-medium leading-120 text-off-white ${place[i]} ${D[[300, 360, 410][i]]}">${esc(pill)}</li>`).join('')}
        </ul>
      </div>
      <div class="fade-up ${D[420]}">${cta('Open the app')}</div>
    </div>
  </section>`;
}

function howMarkup() {
  // Like the original's services: eyebrow left, heading offset right; a thick orange path draws over
  // a faint track as you scroll; each step is a two-word title with an icon between the words and a
  // tilted pill across it, zig-zagging right, left, centre.
  const PATH = 'M1040 60 C 820 40, 700 160, 760 300 C 800 400, 700 420, 660 340 C 600 220, 380 300, 220 420 C 120 500, 160 640, 300 700 C 460 770, 560 820, 520 980 C 480 1100, 700 1100, 820 1180 C 940 1260, 900 1400, 720 1440 C 520 1480, 220 1500, 200 1640 C 180 1760, 420 1800, 560 1880 C 660 1920, 650 1950, 620 1960';
  return `
  <section id="how" class="relative overflow-hidden bg-cream ${pad}">
    <svg class="how-path pointer-events-none absolute inset-0 hidden size-full lg:block" viewBox="0 0 1000 2000" preserveAspectRatio="none" aria-hidden="true">
      <path class="how-track" fill="none" vector-effect="non-scaling-stroke" d="${PATH}"/>
      <path data-service-path class="service-path how-line" fill="none" vector-effect="non-scaling-stroke" d="${PATH}"/>
    </svg>
    <div data-reveal class="relative mb-96 grid gap-16 lg:mb-160 lg:grid-cols-12 lg:gap-24">
      <div class="lg:col-span-3">${eyebrowEl(how.eyebrow)}</div>
      <h2 class="font-headline text-52 uppercase leading-85 text-ink-black md:text-100 lg:col-span-9">${maskLines(how.heading)}</h2>
    </div>
    <ol class="relative flex flex-col gap-64 lg:gap-160">
      ${how.steps.map((step, i) => `
      <li data-reveal class="how-step" data-pos="${i % 3}">
        <h3 class="how-title font-headline text-52 uppercase leading-85 text-ember-ink md:text-80"><span class="sr-only">Step ${i + 1}: </span>${maskLines([step.title[0]])}<svg viewBox="0 0 80 80" class="feature-art how-icon" data-how-icon aria-hidden="true">${howIcons[i]()}</svg>${maskLines([step.title[1]], [90])}</h3>
        <p class="how-pill rounded-pill hairline border-signal-orange bg-off-white px-16 py-12 text-14 leading-140 text-ember-ink" data-how-pill>${esc(step.text)}</p>
      </li>`).join('')}
    </ol>
    <div data-reveal class="relative mt-96 flex flex-col items-start gap-24 lg:mt-160 lg:items-center lg:text-center">
      <p class="fade-up max-w-[34rem] text-18 leading-140 text-ember-ink">Want the full picture? Follow one message step by step: every key, every algorithm, and what the server can and cannot see.</p>
      <div class="fade-up ${D[120]}">${cta('Follow one message', { href: '#journey' })}</div>
    </div>
  </section>`;
}

function cycleMarkup() {
  const n = cycle.stages.length;
  return `
  <section id="timeline" aria-labelledby="cycle-heading" class="bg-cream">
    <div data-reveal class="grid gap-16 px-16 pt-96 pb-48 md:px-24 lg:grid-cols-12 lg:gap-24 lg:px-20 lg:pt-160 lg:pb-64">
      <div class="lg:col-span-3">${eyebrowEl(cycle.eyebrow)}</div>
      <div class="flex flex-col items-start gap-24 lg:col-span-9">
        <h2 id="cycle-heading" class="font-headline text-52 uppercase leading-85 text-ink-black md:text-100">${maskLines(cycle.heading)}</h2>
        <p class="fade-up rounded-pill bg-ink-black px-16 py-8 text-14 font-medium leading-120 text-off-white ${D[200]}">${esc(cycle.range)}</p>
      </div>
    </div>
    <div class="deck-scroller" data-deck>
      <div class="deck-stage">
        <div class="deck-panel">
          <ol class="deck-cards">
            ${cycle.stages.map((stage, i) => `
            <li class="deck-card" data-card>
              <h3 class="deck-title font-headline uppercase leading-95 text-ember-ink"><span class="sr-only">Stage ${i + 1} of ${n}: </span>${esc(stage.title)}</h3>
              <div class="deck-body">
                <div class="deck-who">
                  <span class="deck-badge font-display font-bold" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>
                  <time datetime="${stage.date}" class="text-18 font-bold leading-120 text-ember-ink">${esc(stage.label)} 2026</time>
                  <span class="text-12 leading-120 text-ink-black" aria-hidden="true">Stage ${i + 1} of ${n}</span>
                </div>
                <p class="deck-text text-18 leading-140 text-ember-ink md:text-24 md:leading-132">${esc(stage.text)}</p>
              </div>
            </li>`).join('')}
          </ol>
          <div class="deck-ticks" role="group" aria-label="Jump to a stage">
            ${cycle.stages.map((stage, i) => `<button type="button" class="deck-tick" data-tick="${i}" data-active="${i === 0}" aria-label="Stage ${i + 1}: ${esc(stage.title)}"></button>`).join('')}
          </div>
        </div>
      </div>
    </div>
  </section>`;
}

function faqMarkup() {
  // Like the original: heading and a sleepy illustration on the left; on the right, questions as
  // full-width sand bubbles. The open one shrinks to its text with an orange outline, and the answer
  // comes back as a reply bubble from the QuantumSafe avatar, like a chat.
  return `
  <section id="faq" class="bg-cream ${pad}">
    <div class="grid gap-48 lg:grid-cols-12 lg:gap-24">
      <div data-reveal class="flex flex-col gap-24 lg:col-span-5 lg:justify-between">
        <div class="flex flex-col gap-24">
          ${eyebrowEl(faq.eyebrow)}
          <h2 class="font-headline text-52 uppercase leading-85 text-ink-black md:text-80">${maskLines(faq.heading)}</h2>
        </div>
        <svg viewBox="0 0 600 420" class="fade-up feature-art faq-art ${D[200]}" aria-hidden="true"><g class="art-base">${faqArt()}</g></svg>
      </div>
      <div data-reveal class="lg:col-span-7"><div class="fade-up ${D[120]}"><ul class="flex flex-col gap-12">
        ${faq.items.map((item, i) => `
        <li class="flex flex-col gap-12">
          <button id="faq-q-${i}" type="button" aria-expanded="${i === 0}" aria-controls="faq-a-${i}" data-faq="${i}" class="faq-question rounded-bubble-q bg-sand text-left text-18 font-medium leading-140 text-ink-black">${esc(item.q)}</button>
          <div id="faq-a-${i}" role="region" aria-labelledby="faq-q-${i}" data-open="${i === 0}" class="faq-answer">
            <p class="faq-bubble rounded-bubble-a hairline border-hairline-black bg-cream text-18 leading-140 text-ink-black">${esc(item.a)}</p>
            <span class="faq-avatar font-headline text-18 leading-100" aria-hidden="true">QS</span>
          </div>
        </li>`).join('')}
      </ul></div></div>
    </div>
  </section>`;
}

/** A footer link whose letters roll up on hover, one after another (as on the original). */
function rollLink({ label, href, mode, external = false }) {
  const chars = [...label].map((ch) => `<span class="roll-char">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('');
  return `<a href="${href}" class="roll-link"${mode ? ` data-mode-link="${mode}"` : ''}><span class="sr-only">${esc(label)}</span><span class="roll" aria-hidden="true">${chars}</span>${external ? `<span class="roll-arrow" aria-hidden="true">${arrow('size-12')}</span>` : ''}</a>`;
}

function footerMarkup() {
  const label = 'text-18 font-medium leading-100 text-ink-black';
  return `
  <footer class="relative flex flex-col overflow-hidden bg-signal-orange px-16 pt-96 text-ink-black md:px-24 lg:min-h-svh lg:px-20 lg:pt-96">
    <div class="grid gap-64 lg:grid-cols-12 lg:gap-24">
      <div data-reveal class="flex flex-col items-start gap-32 lg:col-span-6">
        <h2 class="font-headline text-52 leading-105 text-off-white md:text-64">${maskLines(footer.heading)}</h2>
        <div class="fade-up ${D[200]}">${cta('Open the app')}</div>
        <div class="fade-up mt-32 flex flex-col gap-16 ${D[260]}">
          <p class="${label}">${esc(footer.app.label)}</p>
          <ul class="flex flex-col gap-8">${footer.app.links.map((link) => `<li>${rollLink(link)}</li>`).join('')}</ul>
        </div>
      </div>
      <div data-reveal class="grid grid-cols-2 gap-x-24 gap-y-64 lg:col-span-6 lg:grid-cols-6">
        <nav aria-label="Footer" class="fade-up flex flex-col gap-16 lg:col-span-2 lg:col-start-3">
          <p class="${label}">${esc(footer.menuLabel)}</p>
          <ul class="flex flex-col gap-8">${nav.map((link) => `<li>${rollLink(link)}</li>`).join('')}</ul>
        </nav>
        <ul class="fade-up flex flex-col gap-8 lg:col-span-2 lg:col-start-5 ${D[80]}">${footer.more.map((link) => `<li>${rollLink({ ...link, external: true })}</li>`).join('')}</ul>
        <p class="fade-up text-18 font-medium leading-140 lg:col-span-2 lg:col-start-3 ${D[120]}">${footer.wink.map(esc).join('<br />')}</p>
        <p class="fade-up text-18 font-bold leading-140 lg:col-span-2 lg:col-start-5 ${D[160]}">${footer.place.map(esc).join('<br />')}</p>
      </div>
    </div>
    <div class="mt-96 lg:mt-auto">
      <p class="pb-8 text-12 leading-167">© 2026 QuantumSafe Chat · ${esc(footer.note)}</p>
      <svg viewBox="0 0 1000 150" class="footer-wordmark block w-full fill-cream" data-footer-logo role="img" aria-label="${esc(site.name)}"><text x="500" y="146" text-anchor="middle" textLength="1000" lengthAdjust="spacingAndGlyphs" class="font-display font-bold uppercase" font-size="190">${esc(site.name)}</text></svg>
    </div>
  </footer>`;
}

// ---------------------------------------------------------------------------------------------
// Intro loader: an orange ribbon snakes in and draws the speech-bubble mark, the keyhole and the
// wordmark pop in, then a blush sweep and an orange sweep wipe away to reveal the page. Plays on
// a fresh load of the landing page only; a click or key press skips ahead to the wipe.
const MARK_BUBBLE = 'M370 391 V 289.6 A 93.6 93.6 0 0 1 463.6 196 H 536.4 A 93.6 93.6 0 0 1 630 289.6 V 310.4 A 93.6 93.6 0 0 1 536.4 404 H 383 A 13 13 0 0 1 370 391 Z';
const MARK_RIBBON = 'M-60 440 C 60 320, 150 540, 240 446 S 330 330, 370 391';

function introMarkup() {
  const letters = [...intro.word].map((ch) => `<span class="intro-letter">${esc(ch)}</span>`).join('');
  return `
  <div class="intro" data-intro aria-hidden="true">
    <svg class="intro-wipe" viewBox="0 0 1500 1093" preserveAspectRatio="xMidYMid slice">
      <path data-wipe="orange" pathLength="1" class="stroke-signal-orange" d="M1500 0C687.4 32 767.5 1069.1 0 1093"/>
      <path data-wipe="blush" pathLength="1" class="stroke-hero-blush" d="M0 0C812.6 32 732.5 1069.1 1500 1093"/>
    </svg>
    <div class="intro-logo" data-intro-logo>
      <svg class="intro-mark" viewBox="180 150 640 300">
        <path data-ribbon pathLength="1" class="intro-stroke" d="${MARK_RIBBON}"/>
        <path data-bubble-fill class="fill-signal-orange" d="${MARK_BUBBLE}"/>
        <path data-bubble pathLength="1" class="intro-stroke" d="${MARK_BUBBLE}"/>
        <g data-keyhole class="intro-keyhole fill-cream"><circle cx="500" cy="276.6" r="28.6"/><path d="M488.3 291.8 H 511.7 L 519.5 339 Q 519.5 346.8 511.7 346.8 H 488.3 Q 480.5 346.8 480.5 339 Z"/></g>
      </svg>
      <p class="intro-word whitespace-nowrap font-display text-32 font-bold uppercase leading-80 text-ember-ink md:text-80">${letters}</p>
    </div>
  </div>`;
}

/** Plays the intro inside `host`; resolves when the page is revealed. */
function playIntro(host) {
  host.insertAdjacentHTML('beforeend', introMarkup());
  const el = host.querySelector('[data-intro]');
  const $ = (sel) => el.querySelector(sel);
  const ease = { out: 'cubic-bezier(0.23, 1, 0.32, 1)', inOut: 'cubic-bezier(0.45, 0, 0.55, 1)', back: 'cubic-bezier(0.34, 1.7, 0.64, 1)' };
  const at = (node, keyframes, delay, duration, easing = ease.out) => node.animate(keyframes, { delay, duration, easing, fill: 'both' });
  document.documentElement.classList.add('intro-lock');

  const logo = [
    at($('[data-ribbon]'), [{ strokeDasharray: '0.16 2', strokeDashoffset: 0.16, strokeWidth: 0 }, { strokeWidth: 16, offset: 0.3 }, { strokeDasharray: '0.16 2', strokeDashoffset: -0.84, strokeWidth: 16 }], 150, 900, ease.inOut),
    at($('[data-ribbon]'), [{ opacity: 1 }, { opacity: 0 }], 1000, 120),
    at($('[data-bubble]'), [{ strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDasharray: '1 1', strokeDashoffset: 0 }], 900, 650),
    at($('[data-bubble-fill]'), [{ opacity: 0 }, { opacity: 1 }], 1450, 220),
    at($('[data-keyhole]'), [{ opacity: 0, transform: 'scale(0.4)' }, { opacity: 1, transform: 'scale(1)' }], 1500, 520, ease.back),
    ...[...el.querySelectorAll('.intro-letter')].map((letter, i) => at(letter, [{ opacity: 0, transform: 'translateY(40%) scale(0.6) rotate(-10deg)' }, { opacity: 1, transform: 'none' }], 1560 + i * 40, 480, ease.back)),
  ];

  return new Promise((resolve) => {
    let leaving = false;
    const leave = (hold = 0) => {
      if (leaving) return;
      leaving = true;
      el.removeEventListener('pointerdown', skip);
      window.removeEventListener('keydown', skip);
      logo.forEach((animation) => animation.finish());
      const sweep = (path, x, delay) => at(path, [
        { strokeDasharray: '1 1', strokeDashoffset: 0, strokeWidth: 3000, transform: 'translate(0px, 0px)' },
        { strokeDasharray: '1 1', strokeDashoffset: -0.5, strokeWidth: 1000, transform: `translate(${x}px, 1800px)` },
      ], delay, 650, ease.inOut);
      at($('[data-intro-logo]'), [{ opacity: 1 }, { opacity: 0 }], hold + 260, 150);
      sweep($('[data-wipe="blush"]'), 900, hold + 130);
      sweep($('[data-wipe="orange"]'), -900, hold + 290).finished.then(() => {
        el.remove();
        document.documentElement.classList.remove('intro-lock');
        resolve();
      });
    };
    const skip = () => leave(0);
    Promise.all(logo.map((animation) => animation.finished)).then(() => leave(200), () => {});
    el.addEventListener('pointerdown', skip);
    window.addEventListener('keydown', skip);
  });
}

// ---------------------------------------------------------------------------------------------
/** Renders the landing page into `root`; returns a cleanup function. `intro` plays the loader. */
export function renderLanding(root, { intro: withIntro = false, page = 'home' } = {}) {
  const main = page === 'journey'
    ? journeyMarkup({ cta: cta('Open the app') })
    : `${heroMarkup()}${aboutMarkup()}${showcaseMarkup()}${featuresMarkup()}${howMarkup()}${cycleMarkup()}${faqMarkup()}`;
  root.innerHTML = `<div class="site" data-page="${page}">${navMarkup()}<main>${main}</main>${footerMarkup()}</div>`;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ready = withIntro && !reduced ? playIntro(root.querySelector('.site')) : Promise.resolve();
  const cleanups = [];
  const updaters = [];

  // Entrances: one per container, once.
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.dataset.inview = 'true';
      observer.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -12% 0px' });
  root.querySelectorAll('[data-reveal]').forEach((el) => {
    if (el.dataset.reveal === 'hero') ready.then(() => requestAnimationFrame(() => { el.dataset.inview = 'true'; }));
    else observer.observe(el);
  });
  cleanups.push(() => observer.disconnect());

  // About (the original's pinned "a bit about us"): the stage holds for a fixed scroll distance.
  // Each letter takes its turn on the same timeline as the original: it swells, tilts and turns
  // orange, then settles to black, with about twenty letters lit at once so the highlight stays on
  // a line until you scroll past it. The pills spring in at the same points as the original's.
  const aboutBox = root.querySelector('[data-about]');
  if (aboutBox) {
    const chars = [...aboutBox.querySelectorAll('[data-char]')];
    const pills = [...aboutBox.querySelectorAll('[data-pill]')];
    const tilt = chars.map(() => Math.round((Math.random() * 8 - 4) * 10) / 10);
    const SPAN = 85;      // timeline units over which letters start
    const LIFE = 7;       // units each letter spends lit (3.5 up, 3.5 down)
    const END = 116;      // last pill lands at 102; the rest is a short hold on the finished text
    const PILLS = [35, 72, 96];
    if (reduced) {
      aboutBox.dataset.static = 'true';
      chars.forEach((ch) => { ch.dataset.state = 'read'; });
      pills.forEach((pill) => { pill.style.opacity = '1'; });
    } else {
      const pin = () => (window.innerWidth < 480 ? 1150 : window.innerWidth < 992 ? 1550 : 2200);
      const size = () => { aboutBox.style.height = `calc(100svh + ${pin()}px)`; };
      size();
      window.addEventListener('resize', size);
      cleanups.push(() => window.removeEventListener('resize', size));
      const lastU = chars.map(() => NaN);
      updaters.push(() => {
        const rect = aboutBox.getBoundingClientRect();
        const span = rect.height - window.innerHeight;
        const T = (span > 0 ? clamp01(-rect.top / span) : 1) * END;
        chars.forEach((ch, i) => {
          const u = clamp01((T - (i / chars.length) * SPAN) / LIFE);
          if (u === lastU[i]) return;
          lastU[i] = u;
          if (u === 0 || u === 1) {
            ch.dataset.state = u === 1 ? 'read' : 'unread';
            ch.style.color = ''; ch.style.transform = ''; ch.style.textShadow = '';
            return;
          }
          ch.dataset.state = 'lit';
          let glow; let ink;
          if (u < 0.5) { glow = power1Out(u / 0.5); ink = 0; }
          else { glow = 1 - power1InOut((u - 0.5) / 0.5); ink = 1 - glow; }
          const from = ink > 0 ? 'var(--color-ink-black)' : 'var(--color-ember-ink)';
          ch.style.color = `color-mix(in srgb, var(--color-signal-orange) ${Math.round(glow * 100)}%, ${from})`;
          ch.style.transform = `scale(${(1 + 0.12 * glow).toFixed(3)}) rotate(${(tilt[i] * glow).toFixed(2)}deg)`;
          ch.style.textShadow = glow > 0.05 ? `0.6px 0.6px 0 currentColor, -0.6px -0.6px 0 currentColor` : '';
        });
        pills.forEach((pill, i) => {
          const t = clamp01((T - PILLS[i]) / 6);
          const e = t === 0 ? 0 : backOut(t, 2);
          pill.style.opacity = String(clamp01(t * 3));
          pill.style.transform = `translateY(${(24 * (1 - e)).toFixed(1)}px) scale(${(0.6 + 0.4 * e).toFixed(3)})`;
        });
      });
    }
  }

  // Feature cards: the picture opens out of a small clip and settles from a tilt as it scrolls in.
  const cards = [...root.querySelectorAll('[data-feature-clip]')].map((clip) => ({ clip, media: clip.querySelector('[data-feature-media]'), last: -1 }));
  if (!reduced) updaters.push(() => {
    const vh = window.innerHeight;
    for (const card of cards) {
      const top = card.clip.getBoundingClientRect().top;
      const raw = Math.min(1, Math.max(0, (vh * 0.98 - top) / (vh * 0.6)));
      const q = Math.round((1 - (1 - raw) ** 3) * 1000) / 1000;
      if (q === card.last) continue;
      card.last = q;
      const rest = 1 - q;
      card.clip.style.clipPath = q === 1 ? '' : `inset(${(42.5 * rest).toFixed(2)}% round ${Math.round(16 + 20 * rest)}px)`;
      card.media.style.transform = q === 1 ? '' : `perspective(1000px) rotateX(${(22 * rest).toFixed(2)}deg) rotateZ(${(-6 * rest).toFixed(2)}deg) scale(${(1 + 0.4 * rest).toFixed(3)})`;
    }
  });

  // "How it works": the orange thread is drawn so its tip sits exactly on a fixed line on screen
  // (60% down), worked out from the path's own geometry each frame, so it never lags the scroll.
  // As the tip passes a step, the icon pushes the two words apart with an overshoot and the pill
  // springs out and tilts, like the original (back.out(3.5)). Scrolling back reverses it.
  const path = root.querySelector('[data-service-path]');
  const howSection = root.querySelector('#how');
  const steps = [...root.querySelectorAll('.how-step')].map((step) => ({ step, icon: step.querySelector('[data-how-icon]'), pill: step.querySelector('[data-how-pill]'), last: -1 }));
  if (reduced) {
    if (path) path.style.strokeDashoffset = '0';
  } else if (howSection) {
    // The SVG is stretched to the section (preserveAspectRatio="none") and its stroke does not
    // scale, so everything is measured in screen pixels.
    //
    // Loose knots, like the original: level with each step the thread curls back over itself once
    // (a loop that crosses itself, like a handwritten "l"). The loops are built into the path from
    // the base curve on every resize, in screen space, so they stay round however the SVG stretches.
    // Near a loop the thread slows right down (the scroll keeps going, the tip almost waits), draws
    // the loop, and the step's icon and pill pop while it is still resting there.
    const track = howSection.querySelector('.how-track');
    const baseD = path?.getAttribute('d') ?? '';
    const LOOP_R = 34;        // loop radius, px
    const LOOP_DRIFT = 0.9;   // how far the loop moves on while it turns (x radius); >0 makes it cross itself
    const SLOW = 0.9;         // how much the thread slows at a loop (0.9 = to 10% of its speed)
    const SLOW_SPAN = 24;     // width of each slow zone, in units of drawing progress (0–2000)
    const LENGTH_SHARE = 0.25; // how much drawing progress follows path length rather than depth
    let prog = [];   // drawing progress (0–2000, strictly increasing) at each sample
    let along = [];  // on-screen length drawn up to each sample, in px
    let total = 0;
    let loops = [];  // per step: { start, end } in scroll units (0–2000)
    let scrollAt = null; // scrollAt[w] = scroll position (0–2000) at which progress w is reached
    const measure = () => {
      if (!path || !path.getClientRects().length) { prog = []; return; }
      path.setAttribute('d', baseD);
      const box = path.ownerSVGElement.getBoundingClientRect();
      const sx = box.width / 1000;
      const sy = box.height / 2000;
      const sec = howSection.getBoundingClientRect();

      // 1. Sample the base curve in screen px.
      const baseLen = path.getTotalLength();
      const M = 800;
      const base = [];
      for (let k = 0; k <= M; k += 1) {
        const p = path.getPointAtLength((k / M) * baseLen);
        base.push({ x: p.x * sx, y: p.y * sy });
      }
      // 2. Where the curve first comes level with each step.
      const anchors = steps.map((s2) => {
        const r = s2.step.getBoundingClientRect();
        const y = r.top + r.height * 0.35 - sec.top;
        const k = base.findIndex((p) => p.y >= y);
        return k === -1 ? M : k;
      });
      // 3. Rebuild the curve with a loop at each anchor.
      const pts = [];
      const marks = []; // [startIndex, endIndex] of each loop in pts
      let k = 0;
      for (const a of anchors) {
        while (k < a) pts.push(base[k++]);
        if (a >= M - 2) continue;
        const P = base[a];
        const Q = base[Math.min(M, a + 4)];
        const len = Math.hypot(Q.x - P.x, Q.y - P.y) || 1;
        const T = { x: (Q.x - P.x) / len, y: (Q.y - P.y) / len };
        let Nn = { x: -T.y, y: T.x };
        if (Nn.y > 0 || (Nn.y === 0 && Nn.x < 0)) Nn = { x: -Nn.x, y: -Nn.y }; // curl upwards
        const drift = LOOP_DRIFT * LOOP_R;
        const start = pts.length;
        const STEPS = 48;
        for (let i = 0; i <= STEPS; i += 1) {
          const th = (i / STEPS) * 2 * Math.PI;
          const fwd = LOOP_R * Math.sin(th) + (drift * th) / (2 * Math.PI);
          const side = LOOP_R * (1 - Math.cos(th));
          pts.push({ x: P.x + fwd * T.x + side * Nn.x, y: P.y + fwd * T.y + side * Nn.y });
        }
        marks.push([start, pts.length - 1]);
        // Rejoin the curve a drift-length further on.
        let walked = 0;
        k = a;
        while (k < M && walked < drift) { walked += Math.hypot(base[k + 1].x - base[k].x, base[k + 1].y - base[k].y); k += 1; }
      }
      while (k <= M) pts.push(base[k++]);
      const d = `M${pts.map((p) => `${(p.x / sx).toFixed(2)} ${(p.y / sy).toFixed(2)}`).join(' L')}`;
      path.setAttribute('d', d);
      track?.setAttribute('d', d);

      // 4. Drawing progress per point: mostly how far down the thread has got (so the tip follows
      //    the scroll line), plus a share of path length so loops, which go back up, still draw
      //    progressively instead of appearing at once.
      along = []; prog = [];
      let acc = 0; let deepest = -Infinity;
      pts.forEach((p, i) => {
        if (i) acc += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
        deepest = Math.max(deepest, p.y);
        along.push(acc);
        prog.push(deepest);
      });
      total = acc;
      const H = sec.height;
      prog = prog.map((y, i) => (1 - LENGTH_SHARE) * (y / H) * 2000 + LENGTH_SHARE * (along[i] / total) * 2000);
      path.style.strokeDasharray = `${total} ${total}`;

      // 5. Speed profile in progress units: slow across each loop, faster in between. scrollAt maps
      //    progress -> scroll; the update inverts it.
      const centres = marks.map(([s, e]) => (prog[s] + prog[e]) / 2);
      const halfWidths = marks.map(([s, e]) => (prog[e] - prog[s]) / 2);
      const pace = (w) => {
        let slow = 0;
        centres.forEach((c, i) => {
          const dist = Math.max(0, Math.abs(w - c) - halfWidths[i]);
          slow += Math.exp(-((dist / SLOW_SPAN) ** 2));
        });
        return 1 - SLOW * Math.min(1, slow);
      };
      scrollAt = new Float64Array(2001);
      for (let w = 1; w <= 2000; w += 1) scrollAt[w] = scrollAt[w - 1] + 1 / pace(w - 0.5);
      const scale = 2000 / scrollAt[2000];
      for (let w = 0; w <= 2000; w += 1) scrollAt[w] *= scale;
      const toScroll = (w) => scrollAt[Math.round(Math.min(2000, Math.max(0, w)))];
      loops = marks.map(([s, e]) => ({ start: toScroll(prog[s]), end: toScroll(prog[e]), after: toScroll(prog[e]) + 130 }));
    };
    measure();
    const resizeThread = new ResizeObserver(measure);
    resizeThread.observe(howSection);
    cleanups.push(() => resizeThread.disconnect());
    // Progress reached at scroll position u (binary search on scrollAt).
    const progressAt = (u) => {
      let lo = 0; let hi = 2000;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (scrollAt[mid] < u) lo = mid + 1; else hi = mid; }
      return lo;
    };
    updaters.push(() => {
      const rect = howSection.getBoundingClientRect();
      const line = window.innerHeight * 0.6;
      const threaded = prog.length && scrollAt;
      const u = ((line - rect.top) / rect.height) * 2000; // scroll position, in viewBox units
      if (threaded) {
        const w = progressAt(u);
        let k = prog.findIndex((v) => v >= w);
        if (k === -1) k = prog.length - 1;
        const drawn = u <= 0 || w <= prog[0] ? 0 : along[k];
        path.style.strokeDashoffset = String(total - drawn);
      }
      steps.forEach((s2, i) => {
        let t;
        if (threaded) {
          // Pops once its loop is drawn, while the thread is still resting there.
          const loop = loops[i];
          t = loop ? clamp01((u - loop.end + 6) / (loop.after - loop.end)) : 0;
        } else {
          const box = s2.step.getBoundingClientRect();
          t = clamp01((line - (box.top + box.height * 0.3)) / (window.innerHeight * 0.14));
        }
        const q = Math.round(t * 1000) / 1000;
        if (q === s2.last) return;
        s2.last = q;
        const e = q === 0 ? 0 : backOut(q, 3.5);
        s2.icon.style.width = `${(0.95 * Math.max(0, e)).toFixed(3)}em`;
        s2.icon.style.transform = `scale(${Math.max(0, e).toFixed(3)})`;
        s2.icon.style.opacity = String(clamp01(q * 3));
        s2.pill.style.transform = `scale(${Math.max(0, e).toFixed(3)}) rotate(${(-5 * e).toFixed(2)}deg)`;
        s2.pill.style.opacity = String(clamp01(q * 3));
      });
    });
  }

  // Development-cycle deck: the panel sticks while you scroll through it and the top card is dealt
  // off for each stage; the white ticks on the right track (and jump to) the current stage.
  const deck = root.querySelector('[data-deck]');
  if (deck) {
    const cardsInDeck = [...deck.querySelectorAll('[data-card]')];
    const ticks = [...deck.querySelectorAll('[data-tick]')];
    const n = cardsInDeck.length;
    const STEP = 55; // svh of scrolling per card
    let last = -1;
    if (reduced) deck.dataset.static = 'true';
    else {
      deck.style.height = `calc(100svh + ${(n - 1) * STEP}svh)`;
      const progress = () => {
        const rect = deck.getBoundingClientRect();
        const span = rect.height - window.innerHeight;
        return span > 0 ? Math.min(1, Math.max(0, -rect.top / span)) * (n - 1) : 0;
      };
      // Each card rests for a moment before the next change (the scroll keeps going, the card waits).
      const HOLD = 0.18;
      const rest = (x) => {
        const whole = Math.floor(x);
        const f = clamp01((x - whole - HOLD) / (1 - 2 * HOLD));
        return whole + f;
      };
      // Card poses: a place in the stack, and "lifted" (picked up off the top, held above it).
      const slot = (depth, side) => ({ x: 0, y: 0, px: depth * 14, r: side * depth * 3.5, s: 1 - depth * 0.03, lift: 0 });
      const LIFTED = { x: -5, y: -64, px: 0, r: -7, s: 1.05, lift: 1 };
      const mix = (a, b, t) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + (b[k] - a[k]) * t]));
      const pose = (c) => `translate(${c.x.toFixed(2)}%, calc(${c.y.toFixed(2)}% + ${c.px.toFixed(1)}px)) rotate(${c.r.toFixed(2)}deg) scale(${c.s.toFixed(3)})`;
      const shadow = (lift) => (lift > 0.01 ? `0 ${(28 * lift).toFixed(1)}px ${(64 * lift).toFixed(1)}px rgb(0 0 0 / ${(0.22 * lift).toFixed(3)})` : '');
      updaters.push(() => {
        const p = Math.round(rest(progress()) * 1000) / 1000;
        if (p === last) return;
        last = p;
        cardsInDeck.forEach((card, i) => {
          const d = i - p;
          const side = i % 2 ? 1 : -1;
          const back = slot(3, side);
          let c;
          let z;
          let opacity = 1;
          if (d <= -1) {
            // Already read: kept at the back of the stack, the most recently read one at the very back.
            c = back; z = 50 - i;
          } else if (d < 0) {
            // The card you just read is picked up and held above the stack, then tucked in behind it.
            const t = -d;
            if (t < 0.5) { c = mix(slot(0, side), LIFTED, power1InOut(t / 0.5)); z = 200; }
            else { c = mix(LIFTED, back, power1InOut((t - 0.5) / 0.5)); z = 50 - i; }
          } else {
            c = slot(Math.min(d, 3), side); z = 100 - i;
            if (d > 3.5) opacity = 0;
          }
          card.style.transform = pose(c);
          card.style.boxShadow = shadow(c.lift);
          card.style.opacity = String(opacity);
          card.style.zIndex = String(z);
          card.dataset.front = String(d > -0.5 && d <= 0.5);
        });
        const active = Math.round(p);
        ticks.forEach((tick, i) => { tick.dataset.active = String(i === active); });
      });
      ticks.forEach((tick, i) => tick.addEventListener('click', () => {
        const top = deck.getBoundingClientRect().top + window.scrollY;
        const span = deck.offsetHeight - window.innerHeight;
        window.scrollTo({ top: top + (span * i) / (n - 1), behavior: 'smooth' });
      }));
    }
  }

  // Marquees marked data-scroll-marquee move only with the page: scrolling down drifts them left,
  // scrolling up drifts them back. Slides swell slightly away from the centre (the original's 0.95
  // to 1 scale) and their short labels slide a touch against the strip.
  // Inside a pinned section (data-showcase-pin) the strip instead travels exactly one full set of
  // tiles over the length of the pin, so scrolling down slides it left, one to one.
  const drivenMarquees = [...root.querySelectorAll('[data-scroll-marquee]')].map((el) => ({
    el, track: el.querySelector('.marquee-track'), half: el.querySelector('.marquee-half'),
    slides: [...el.querySelectorAll('[data-slide]')], factor: el.dataset.speed === 'slow' ? 0.5 : 0.8,
    pin: el.closest('[data-showcase-pin]'),
  }));
  if (!reduced) {
    drivenMarquees.forEach((m) => { m.el.dataset.driven = 'true'; });
    const sizePins = () => drivenMarquees.forEach((m) => {
      if (m.pin) m.pin.style.height = `calc(100svh + ${Math.round(m.half.offsetWidth * 0.85)}px)`;
    });
    sizePins();
    const pinResize = new ResizeObserver(sizePins);
    drivenMarquees.forEach((m) => { if (m.pin) pinResize.observe(m.half); });
    cleanups.push(() => pinResize.disconnect());
    updaters.push(() => {
      for (const m of drivenMarquees) {
        const width = m.half.offsetWidth;
        if (!width) continue;
        const box = m.el.getBoundingClientRect();
        if (box.bottom < -200 || box.top > window.innerHeight + 200) continue;
        let x;
        if (m.pin) {
          const rect = m.pin.getBoundingClientRect();
          const span = rect.height - window.innerHeight;
          const p = span > 0 ? clamp01(-rect.top / span) : 0;
          x = -p * width * 0.85;
        } else x = -((window.scrollY * m.factor) % width);
        m.track.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
        const mid = box.left + box.width / 2;
        for (const slide of m.slides) {
          const r = slide.getBoundingClientRect();
          const off = (r.left + r.width / 2 - mid) / (box.width * 0.45);
          slide.style.scale = (0.95 + 0.05 * Math.min(1, Math.abs(off))).toFixed(3);
          const label = slide.querySelector('[data-slide-label]');
          if (label) label.style.transform = `translateX(${(-off * 12).toFixed(1)}px)`;
        }
      }
    });
  }

  // Footer logo (the original's "TWO 26"): squashed flat until the footer scrolls in, it stretches
  // up with the scroll (a little extra when you scroll fast), then springs to full height with an
  // elastic bounce once you reach the bottom. Scrolling back squashes it again.
  const logo = root.querySelector('[data-footer-logo]');
  const footerEl = root.querySelector('footer');
  if (logo && footerEl && !reduced) {
    // A slow, soft spring: smaller overshoot, longer swings (about 1.2 s each), settling over 2.4 s.
    const spring = elasticOut(1, 0.55, 64);
    let scaleY = 0.15;
    let bounced = false;
    let lastY = window.scrollY;
    let lastTime = performance.now();
    let springAnim = null;
    logo.style.transformOrigin = '50% 100%';
    logo.style.transform = 'scaleY(0.15)';
    updaters.push(() => {
      const now = performance.now();
      const velocity = Math.abs(window.scrollY - lastY) / Math.max(1, now - lastTime) * 1000;
      const down = window.scrollY >= lastY;
      lastY = window.scrollY; lastTime = now;
      const rect = footerEl.getBoundingClientRect();
      const vh = window.innerHeight;
      const progress = clamp01((vh - rect.top) / Math.max(1, rect.height));
      if (progress >= 0.9) {
        if (!bounced) {
          bounced = true;
          springAnim?.cancel();
          springAnim = logo.animate([{ transform: `scaleY(${scaleY})` }, { transform: 'scaleY(1)' }], { duration: 2400, easing: spring, fill: 'forwards' });
          scaleY = 1;
        }
        return;
      }
      if (bounced) { bounced = false; springAnim?.cancel(); springAnim = null; }
      const stretch = Math.min(velocity / 1500, 0.25);
      scaleY = Math.max(0.15, Math.min(down ? 0.15 + progress * 1.15 + stretch : 0.15 + progress * 0.95, 1.4));
      logo.style.transform = `scaleY(${scaleY.toFixed(3)})`;
    });
  }

  let frame = 0;
  const run = () => { frame = 0; updaters.forEach((fn) => fn()); };
  const onScroll = () => { if (!frame) frame = requestAnimationFrame(run); };
  run();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  cleanups.push(() => {
    cancelAnimationFrame(frame);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
  });

  // Mobile menu: drawer with focus management and Escape.
  const toggle = root.querySelector('.menu-toggle');
  const drawer = root.querySelector('#mobile-menu');
  const setMenu = (open, { focusToggle = false } = {}) => {
    toggle.dataset.open = String(open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    drawer.dataset.open = String(open);
    drawer.inert = !open;
    document.documentElement.classList.toggle('menu-open', open);
    if (open) drawer.querySelector('a')?.focus({ preventScroll: true });
    else if (focusToggle) toggle.focus();
  };
  toggle.addEventListener('click', () => setMenu(toggle.dataset.open !== 'true'));
  drawer.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => setMenu(false)));
  const onKey = (event) => { if (event.key === 'Escape' && toggle.dataset.open === 'true') setMenu(false, { focusToggle: true }); };
  window.addEventListener('keydown', onKey);
  cleanups.push(() => { window.removeEventListener('keydown', onKey); document.documentElement.classList.remove('menu-open'); });

  // FAQ: one answer open at a time.
  const questions = [...root.querySelectorAll('[data-faq]')];
  questions.forEach((button) => button.addEventListener('click', () => {
    const opening = button.getAttribute('aria-expanded') !== 'true';
    questions.forEach((other) => {
      const open = opening && other === button;
      other.setAttribute('aria-expanded', String(open));
      root.querySelector(`#${other.getAttribute('aria-controls')}`).dataset.open = String(open);
    });
  }));

  if (page === 'journey') cleanups.push(mountJourney(root));

  return () => cleanups.forEach((fn) => fn());
}
