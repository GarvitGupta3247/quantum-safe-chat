// The public landing page, built on the two26-reference design system (DESIGN.md). Rendered as
// markup plus a few small behaviours: entrances on scroll, read-as-you-scroll text, the drawing
// path, the development-cycle ribbon, the mobile menu and the FAQ.
// CSP note: no style attributes. Stagger delays are literal Tailwind classes ([--d:120ms]) so
// Tailwind can see them; scroll-linked values are written through the CSSOM.
import { about, algorithms, cycle, faq, features, footer, hero, how, nav, site } from './content.js';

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
const eyebrow = 'text-18 font-medium uppercase leading-100';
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

function marquee(label, items, { cls = '', speed = 'normal' } = {}) {
  return `<div class="marquee ${cls}" data-speed="${speed}"><span class="sr-only">${esc(label)}</span><div class="marquee-track" aria-hidden="true"><div class="marquee-half">${items}</div><div class="marquee-half">${items}</div></div></div>`;
}

// ---------------------------------------------------------------------------------------------
function navMarkup() {
  return `
  <header class="nav-enter fixed inset-x-0 top-0 z-30 px-16 pt-16 md:px-24 lg:px-40">
    <div class="flex items-center justify-between gap-16">
      <nav aria-label="Primary" class="hidden gap-8 lg:flex">${nav.slice(0, 2).map((item) => `<a href="${item.href}" class="nav-pill">${esc(item.label)}</a>`).join('')}</nav>
      <a href="#top" class="logotype max-lg:rounded-pill max-lg:bg-off-white max-lg:px-16 max-lg:py-12 lg:absolute lg:left-1/2 lg:-translate-x-1/2">${esc(site.name)}</a>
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
  const place = ['md:absolute md:left-0 md:top-1/4 md:-rotate-6', 'md:absolute md:right-0 md:top-1/2 md:rotate-3', 'md:absolute md:bottom-0 md:left-1/3 md:-rotate-3'];
  const delays = [420, 500, 560];
  return `
  <section id="top" class="relative overflow-hidden bg-hero-blush">
    <div data-reveal="hero" class="relative px-16 pt-160 pb-64 md:px-24 lg:min-h-svh lg:px-40 lg:pt-192 lg:pb-96">
      <svg class="draw-in pointer-events-none absolute -left-1/4 top-1/3 w-1/2 md:-left-1/12 md:w-1/3 lg:w-1/4 ${D[200]}" viewBox="0 0 300 420" fill="none" aria-hidden="true"><path pathLength="1" class="stroke-signal-orange" stroke-width="18" stroke-linecap="round" d="M-20 60 C 120 20, 260 90, 230 190 S 60 300, 110 360 S 280 400, 320 330"/></svg>
      <svg class="draw-in pointer-events-none absolute -right-1/4 top-1/12 w-1/2 md:-right-1/12 md:w-1/3 lg:w-1/4 ${D[320]}" viewBox="0 0 300 420" fill="none" aria-hidden="true"><path pathLength="1" class="stroke-signal-orange" stroke-width="18" stroke-linecap="round" d="M330 40 C 160 30, 40 120, 90 210 S 280 260, 240 340 S 60 420, -20 380"/></svg>
      <div class="relative mx-auto w-full md:w-5/6 lg:w-3/4">
        <h1 class="text-center font-display text-52 font-bold uppercase leading-80 text-ember-ink md:text-100 lg:text-128">${maskLines(hero.lines)}</h1>
        <ul class="mt-32 flex flex-wrap justify-center gap-8 md:mt-0" aria-label="About QuantumSafe Chat">
          ${hero.pills.map((pill, i) => `<li class="pop rounded-pill bg-ink-black px-24 py-8 text-14 font-medium leading-120 text-blush ${place[i]} ${D[delays[i]]}">${esc(pill)}</li>`).join('')}
        </ul>
      </div>
      <div class="fade-up relative mt-48 flex flex-wrap items-center justify-center gap-16 md:mt-96 lg:mt-64 ${D[560]}">
        ${cta('Open the app', { id: 'heroCta', size: 'lg' })}
        <a href="#how" class="nav-pill">How it works</a>
      </div>
    </div>
    ${marquee(hero.marquee.join(', '), hero.marquee.map((item) => `<span class="flex items-center gap-24 pr-24 font-headline text-18 uppercase leading-120 text-ink-black">${esc(item)}<span aria-hidden="true">•</span></span>`).join(''), { cls: 'bg-signal-orange py-12' })}
  </section>`;
}

function aboutMarkup() {
  const words = about.text.split(' ');
  return `
  <section id="about" class="bg-cream ${pad}">
    <div data-reveal class="mx-auto flex w-full flex-col items-center gap-32 text-center md:w-5/6 lg:w-3/4 lg:gap-48">
      ${eyebrowEl(about.eyebrow)}
      <p data-scroll-text class="font-headline text-32 leading-105 md:text-52 lg:text-80">${words.map((word, i) => `<span data-word data-lit="false" class="reveal-word">${esc(word)}${i < words.length - 1 ? ' ' : ''}</span>`).join('')}</p>
      <ul class="flex flex-wrap justify-center gap-12">
        ${about.pills.map((pill, i) => `<li class="pop rounded-pill bg-signal-orange px-24 py-12 text-14 font-medium leading-120 text-ink-black ${['-rotate-3', 'rotate-2', '-rotate-1'][i]} ${D[[0, 70, 120][i]]}">${esc(pill)}</li>`).join('')}
      </ul>
    </div>
  </section>`;
}

function showcaseMarkup() {
  const slides = algorithms.map((algo) => `<div class="slide flex aspect-4/5 flex-col justify-between rounded-slide p-24 ${TONE[algo.tone]}"><span class="font-display text-64 font-bold uppercase leading-80">${esc(algo.short)}</span><span class="text-18 font-medium uppercase leading-120">${esc(algo.name)}</span></div>`).join('');
  return `<section aria-label="The algorithms inside" class="bg-cream pb-96 lg:pb-160">${marquee('The algorithms inside: ' + algorithms.map((a) => a.name).join(', '), slides, { speed: 'slow' })}</section>`;
}

function featuresMarkup() {
  const place = ['md:absolute md:left-1/12 md:top-1/4 md:-rotate-6', 'md:absolute md:right-1/12 md:top-1/2 md:rotate-6', 'md:absolute md:bottom-1/4 md:left-1/6 md:rotate-3'];
  return `
  <section id="features" class="bg-cream ${pad}">
    <div data-reveal class="mb-48 flex flex-col gap-16 lg:mb-96">
      ${eyebrowEl(features.eyebrow)}
      <h2 class="font-headline text-52 uppercase leading-85 md:text-100">${maskLines([features.heading])}</h2>
    </div>
    <ul data-reveal class="grid gap-40 md:grid-cols-2 md:gap-32 lg:grid-cols-3">
      ${features.items.map((item, i) => `
      <li class="fade-up ${D[[0, 70, 120, 160, 190, 210][i]]}">
        <div class="grid aspect-4/3 place-items-center rounded-card ${TONE[item.tone]}"><span class="font-display text-80 font-bold uppercase leading-80" aria-hidden="true">${esc(item.glyph)}</span></div>
        <div class="mt-16 flex items-center gap-12">
          <span class="grid size-40 shrink-0 place-items-center rounded-badge bg-off-white font-headline text-18 leading-100 text-ember-ink" aria-hidden="true">${i + 1}</span>
          <div class="min-w-0">
            <h3 class="font-headline text-24 font-medium uppercase leading-100 text-ink-black">${esc(item.title)}</h3>
            <p class="mt-8 text-14 font-medium uppercase leading-120 text-ember-ink">${esc(item.caption)}</p>
          </div>
        </div>
      </li>`).join('')}
    </ul>
    <div data-reveal class="relative mt-96 flex flex-col items-center gap-40 text-center lg:mt-160">
      <p class="font-headline text-52 uppercase leading-85 tracking-stack md:text-80">${maskLines(features.stack, [0, 60, 110, 150, 180, 200, 215])}</p>
      <ul class="flex flex-wrap justify-center gap-8" aria-label="Who cannot read it">
        ${features.pills.map((pill, i) => `<li class="pop rounded-pill bg-ink-black px-24 py-12 text-14 font-medium leading-120 text-off-white ${place[i]} ${D[[300, 360, 410][i]]}">${esc(pill)}</li>`).join('')}
      </ul>
      <div class="fade-up ${D[420]}">${cta('Open the app')}</div>
    </div>
  </section>`;
}

function howMarkup() {
  return `
  <section id="how" class="relative overflow-hidden bg-cream ${pad}">
    <svg class="pointer-events-none absolute inset-0 hidden size-full lg:block" viewBox="0 0 1000 2000" preserveAspectRatio="none" aria-hidden="true">
      <path data-service-path class="service-path stroke-signal-orange" pathLength="1" fill="none" stroke-width="14" stroke-linecap="round" vector-effect="non-scaling-stroke" d="M620 0 C 900 140, 980 300, 760 380 S 300 420, 360 620 S 900 760, 820 900 S 260 1040, 300 1240 S 880 1380, 760 1520 S 340 1660, 420 1820 S 700 1960, 640 2000"/>
    </svg>
    <div data-reveal class="relative mb-64 flex flex-col gap-16 lg:mb-96">
      ${eyebrowEl(how.eyebrow)}
      <h2 class="font-headline text-52 uppercase leading-85 md:text-100">${maskLines([how.heading])}</h2>
    </div>
    <ol class="relative flex flex-col gap-64 lg:gap-96">
      ${how.steps.map((step, i) => `
      <li data-reveal class="flex flex-col gap-16 md:flex-row md:items-center md:gap-24 ${i % 2 ? 'lg:justify-end' : 'lg:justify-start lg:pl-96'}">
        <h3 class="font-headline text-52 uppercase leading-80 text-ember-ink md:text-64">${maskLines([step.title])}</h3>
        <p class="pop w-full rounded-pill hairline border-signal-orange bg-off-white px-16 py-12 text-14 leading-140 text-ink-black md:w-1/2 lg:w-1/4 ${D[180]}">${esc(step.text)}</p>
      </li>`).join('')}
    </ol>
  </section>`;
}

function cycleMarkup() {
  return `
  <section id="timeline" aria-labelledby="cycle-heading" class="bg-cream ${pad}">
    <div data-reveal class="mb-64 flex flex-col gap-16 lg:mb-96 lg:items-center lg:text-center">
      ${eyebrowEl(cycle.eyebrow)}
      <h2 id="cycle-heading" class="font-headline text-52 uppercase leading-85 md:text-100">${maskLines(cycle.heading)}</h2>
      <p class="fade-up text-18 font-medium leading-140 text-ember-ink ${D[200]}">${esc(cycle.range)}</p>
    </div>
    <div data-timeline class="relative">
      <div data-rail class="absolute left-12 w-8 overflow-hidden rounded-pill bg-sand lg:left-1/2 lg:-translate-x-1/2" aria-hidden="true"><div data-fill class="timeline-fill size-full rounded-pill bg-signal-orange"></div></div>
      <ol class="relative flex flex-col gap-64 lg:gap-32">
        ${cycle.stages.map((stage, i) => {
          const right = i % 2 === 1;
          return `
        <li data-reveal data-stage data-reached="false" class="relative pl-48 lg:w-1/2 ${right ? 'lg:ml-auto lg:pl-64' : 'lg:pl-0 lg:pr-64 lg:text-right'}">
          <span class="timeline-dot absolute left-0 top-0 ${right ? 'lg:-translate-x-1/2' : 'lg:left-auto lg:right-0 lg:translate-x-1/2'}" aria-hidden="true">${i + 1}</span>
          <div class="fade-up flex flex-col items-start gap-12 ${right ? '' : 'lg:items-end'} ${D[60]}">
            <time datetime="${stage.date}" class="rounded-pill bg-ink-black px-16 py-8 text-14 font-medium leading-120 text-off-white">${esc(stage.label)}</time>
            <h3 class="font-headline text-32 uppercase leading-95 text-ember-ink md:text-52"><span class="sr-only">Stage ${i + 1}: </span>${esc(stage.title)}</h3>
            <p class="w-full text-18 leading-140 text-ink-black md:w-3/4 lg:w-full">${esc(stage.text)}</p>
          </div>
        </li>`;
        }).join('')}
      </ol>
    </div>
  </section>`;
}

function faqMarkup() {
  return `
  <section id="faq" class="bg-cream ${pad}">
    <div class="grid gap-48 lg:grid-cols-2 lg:gap-64">
      <div data-reveal class="flex flex-col gap-16">
        ${eyebrowEl(faq.eyebrow)}
        <h2 class="font-display text-52 font-bold uppercase leading-85 md:text-100">${maskLines(faq.heading)}</h2>
      </div>
      <div data-reveal><div class="fade-up ${D[120]}"><ul class="flex flex-col gap-16">
        ${faq.items.map((item, i) => `
        <li class="flex flex-col gap-8">
          <button id="faq-q-${i}" type="button" aria-expanded="${i === 0}" aria-controls="faq-a-${i}" data-faq="${i}" class="faq-question flex items-center justify-between gap-16 rounded-bubble-q hairline border-signal-orange bg-sand px-24 py-20 text-left text-18 font-medium leading-140 text-ink-black md:px-32"><span>${esc(item.q)}</span><span class="faq-plus" data-open="${i === 0}" aria-hidden="true"></span></button>
          <div id="faq-a-${i}" role="region" aria-labelledby="faq-q-${i}" data-open="${i === 0}" class="faq-answer ml-24 rounded-bubble-a hairline border-hairline-black bg-cream p-24 text-18 leading-132 text-ink-black md:ml-64 md:px-32">${esc(item.a)}</div>
        </li>`).join('')}
      </ul></div></div>
    </div>
  </section>`;
}

function footerMarkup() {
  return `
  <footer class="overflow-hidden bg-signal-orange px-16 pt-96 text-ink-black md:px-24 lg:px-40 lg:pt-160">
    <div class="grid gap-64 lg:grid-cols-2">
      <div data-reveal class="flex flex-col items-start gap-32">
        <h2 class="font-headline text-52 leading-95">${maskLines(footer.heading)}</h2>
        <div class="fade-up ${D[200]}">${cta('Open the app')}</div>
        <p class="fade-up text-18 font-medium leading-140 ${D[260]}">${esc(footer.note)}</p>
      </div>
      <div data-reveal class="grid grid-cols-2 gap-32 text-18 font-medium leading-140">
        <nav aria-label="Footer" class="fade-up"><p class="mb-12 uppercase">Menu</p><ul class="flex flex-col gap-8">${nav.map((link) => `<li><a href="${link.href}" class="underline-offset-4 hover:underline">${esc(link.label)}</a></li>`).join('')}</ul></nav>
        <div class="fade-up ${D[80]}"><p class="mb-12 uppercase">The app</p><ul class="flex flex-col gap-8"><li><a href="#signin" class="underline-offset-4 hover:underline">Sign in</a></li><li><a href="#signin" data-mode-link="register" class="underline-offset-4 hover:underline">Create account</a></li></ul></div>
      </div>
    </div>
    <div data-reveal class="mt-96 lg:mt-160">
      <svg viewBox="0 0 1000 150" class="fade-up block w-full fill-cream" role="img" aria-label="${esc(site.name)}"><text x="500" y="132" text-anchor="middle" textLength="990" lengthAdjust="spacingAndGlyphs" class="font-display font-bold uppercase" font-size="170">${esc(site.name)}</text></svg>
    </div>
    <p class="py-24 text-12 leading-167">© 2026 QuantumSafe Chat. ${esc(footer.note)}.</p>
  </footer>`;
}

// ---------------------------------------------------------------------------------------------
/** Renders the landing page into `root`; returns a cleanup function. */
export function renderLanding(root) {
  root.innerHTML = `<div class="site">${navMarkup()}<main>${heroMarkup()}${aboutMarkup()}${showcaseMarkup()}${featuresMarkup()}${howMarkup()}${cycleMarkup()}${faqMarkup()}</main>${footerMarkup()}</div>`;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
    if (el.dataset.reveal === 'hero') requestAnimationFrame(() => { el.dataset.inview = 'true'; });
    else observer.observe(el);
  });
  cleanups.push(() => observer.disconnect());

  // Read-as-you-scroll paragraph.
  const text = root.querySelector('[data-scroll-text]');
  if (text) {
    const spans = [...text.querySelectorAll('[data-word]')];
    let lastLit = -1;
    updaters.push(() => {
      const rect = text.getBoundingClientRect();
      const vh = window.innerHeight;
      const start = vh * 0.85;
      const end = vh * 0.45;
      const progress = Math.min(1, Math.max(0, (start - rect.top) / (start - end + rect.height)));
      const lit = Math.round(progress * spans.length);
      if (lit === lastLit) return;
      lastLit = lit;
      spans.forEach((span, i) => { span.dataset.lit = String(i < lit); });
    });
  }

  // The orange path through "How it works", drawn by scroll position.
  const path = root.querySelector('[data-service-path]');
  if (path) {
    const section = path.closest('section');
    if (reduced) path.style.strokeDashoffset = '0';
    else updaters.push(() => {
      const rect = section.getBoundingClientRect();
      const vh = window.innerHeight;
      const progress = Math.min(1, Math.max(0, (vh * 0.7 - rect.top) / (rect.height - vh * 0.2)));
      path.style.strokeDashoffset = String(1 - progress);
    });
  }

  // Development-cycle ribbon: rail spans first to last marker; fill and markers follow scroll.
  const timeline = root.querySelector('[data-timeline]');
  if (timeline) {
    const rail = timeline.querySelector('[data-rail]');
    const fill = timeline.querySelector('[data-fill]');
    const stages = [...timeline.querySelectorAll('[data-stage]')];
    let centres = [];
    const update = () => {
      if (!centres.length) return;
      const length = centres[centres.length - 1] - centres[0];
      const tip = reduced ? length : window.innerHeight * 0.6 - (timeline.getBoundingClientRect().top + centres[0]);
      fill.style.transform = `scaleY(${Math.min(1, Math.max(0, tip / length))})`;
      stages.forEach((stage, i) => {
        const reached = String(tip >= centres[i] - centres[0] - 1);
        if (stage.dataset.reached !== reached) stage.dataset.reached = reached;
      });
    };
    const layout = () => {
      const top = timeline.getBoundingClientRect().top;
      centres = stages.map((stage) => {
        const dot = stage.querySelector('.timeline-dot').getBoundingClientRect();
        return dot.top + dot.height / 2 - top;
      });
      rail.style.top = `${centres[0]}px`;
      rail.style.height = `${centres[centres.length - 1] - centres[0]}px`;
      update();
    };
    const resize = new ResizeObserver(layout);
    resize.observe(timeline);
    cleanups.push(() => resize.disconnect());
    updaters.push(update);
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
      other.querySelector('.faq-plus').dataset.open = String(open);
      root.querySelector(`#${other.getAttribute('aria-controls')}`).dataset.open = String(open);
    });
  }));

  return () => cleanups.forEach((fn) => fn());
}
