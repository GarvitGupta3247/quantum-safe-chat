// Six line-art illustrations for the "Built in" cards, drawn in DESIGN.md's palette: ink lines,
// signal-orange fills, paper highlights. Each is drawn on a 400×500 canvas and coloured only
// through classes (.a-bg, .a-fill, .a-paper, .a-line, .a-ink, .a-squig, .a-text), so the same
// drawing can appear twice in a card: once plain, once in the inverted "painted" palette that the
// hover brush reveals. No inline styles (CSP).

const n = (v) => Math.round(v * 10) / 10;

/** A closed wobbly circle: hand-drawn rather than geometric. */
function wobble(cx, cy, r, { waves = 9, depth = 0.05, steps = 72 } = {}) {
  const pts = [];
  for (let i = 0; i < steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    const rr = r * (1 + depth * Math.sin(a * waves));
    pts.push(`${n(cx + rr * Math.cos(a))} ${n(cy + rr * Math.sin(a))}`);
  }
  return `M ${pts.join(' L ')} Z`;
}

/** Ratchet wheel: sawtooth teeth that only lean one way. */
function ratchet(cx, cy, outer, inner, teeth) {
  const pts = [];
  for (let i = 0; i < teeth; i += 1) {
    const a0 = (i / teeth) * Math.PI * 2;
    const a1 = ((i + 0.85) / teeth) * Math.PI * 2;
    pts.push(`${n(cx + inner * Math.cos(a0))} ${n(cy + inner * Math.sin(a0))}`);
    pts.push(`${n(cx + outer * Math.cos(a1))} ${n(cy + outer * Math.sin(a1))}`);
    pts.push(`${n(cx + inner * Math.cos(a1))} ${n(cy + inner * Math.sin(a1))}`);
  }
  return `M ${pts.join(' L ')} Z`;
}

/** A key pointing right, bow centred on the origin. `bow` picks the bow's colour class. */
const key = (transform, bow = 'a-fill', scale = 1) => `
  <g transform="${transform} scale(${scale})">
    <path class="a-paper a-line" d="M30 -13 H168 V13 H152 V40 H134 V13 H118 V32 H100 V13 H30 Z"/>
    <circle class="${bow} a-line" r="44"/>
    <circle class="a-bg a-line" cx="-6" r="15"/>
  </g>`;

const bg = '<rect class="a-bg" width="400" height="500"/>';

export const art = [
  // 1. Post-quantum handshake: a classical key and a lattice key meet in one shared secret,
  //    on a lattice of points (ML-KEM is lattice-based).
  () => {
    const dots = [];
    for (let y = 60; y <= 450; y += 56) for (let x = 48; x <= 360; x += 52) dots.push(`<circle class="a-ink" cx="${x}" cy="${y}" r="3.5"/>`);
    return `${bg}${dots.join('')}
      <path class="a-squig" d="M-10 430 C 60 380, 130 480, 210 430 S 330 350, 410 400"/>
      <path class="a-line" d="M128 292 C 128 230, 150 196, 168 186 M 272 292 C 272 230, 250 196, 232 186" stroke-dasharray="2 14"/>
      <path class="a-fill a-line" d="${wobble(200, 166, 42, { waves: 8, depth: 0.08 })}"/>
      <path class="a-line" d="M200 146 V 186 M 180 166 H 220"/>
      ${key('translate(66 320)', 'a-fill', 0.72)}
      ${key('translate(334 320) rotate(180)', 'a-paper', 0.72)}`;
  },
  // 2. Hybrid signatures: a signed letter with two overlapping seals.
  () => `${bg}
      <path class="a-squig" d="M-10 110 C 80 40, 160 150, 240 90 S 360 40, 410 70"/>
      <g transform="rotate(-5 200 240)">
        <rect class="a-paper a-line" x="78" y="78" width="244" height="320" rx="12"/>
        <path class="a-line" d="M112 136 H288 M112 170 H270 M112 204 H288 M112 238 H230"/>
        <path class="a-line" d="M112 316 C 126 280, 140 330, 156 304 S 176 276, 186 310 S 214 300, 236 290"/>
      </g>
      <path class="a-paper a-line" d="${wobble(236, 392, 40, { waves: 10, depth: 0.07 })}"/>
      <path class="a-fill a-line" d="${wobble(292, 374, 50, { waves: 12, depth: 0.06 })}"/>
      <path class="a-line" d="M272 374 L 288 390 L 314 358"/>`,
  // 3. Password-blind login: a closed eye over a password field the server never reads.
  () => `${bg}
      <path class="a-squig" d="M410 440 C 330 470, 280 390, 200 430 S 60 480, -10 440"/>
      <circle class="a-fill a-line" cx="200" cy="176" r="96"/>
      <path class="a-paper a-line" d="M112 168 Q 200 236 288 168 Q 200 120 112 168 Z"/>
      <path class="a-line" d="M112 168 Q 200 236 288 168"/>
      <path class="a-line" d="M138 194 L 124 218 M 170 210 L 162 236 M 200 214 V 242 M 230 210 L 238 236 M 262 194 L 276 218"/>
      <rect class="a-paper a-line" x="46" y="304" width="308" height="84" rx="42"/>
      ${[100, 140, 180, 220, 260].map((x) => `<circle class="a-ink" cx="${x}" cy="346" r="9"/>`).join('')}
      <path class="a-line" d="M300 322 V 370"/>`,
  // 4. Forward secrecy: a ratchet that only turns one way, shedding a new key per message.
  () => `${bg}
      <path class="a-squig" d="M-10 60 C 80 20, 140 110, 220 60 S 340 10, 410 40"/>
      <path class="a-fill a-line" d="${ratchet(186, 210, 120, 92, 14)}"/>
      <circle class="a-paper a-line" cx="186" cy="210" r="36"/>
      <circle class="a-ink" cx="186" cy="210" r="9"/>
      <path class="a-paper a-line" d="M352 92 L 318 104 L 292 150 L 306 156 Z"/>
      <path class="a-line" d="M190 64 C 250 60, 300 100, 314 150" stroke-dasharray="2 14"/>
      ${key('translate(70 420) rotate(-12)', 'a-fill', 0.42)}
      ${key('translate(176 432) rotate(-4)', 'a-paper', 0.42)}
      ${key('translate(282 420) rotate(8)', 'a-fill', 0.42)}`,
  // 5. Safety numbers: two phones showing the same 60-digit number, and a tick.
  () => {
    const phone = (x, rot, digits) => `
      <g transform="rotate(${rot} ${x + 66} 220)">
        <rect class="a-paper a-line" x="${x}" y="80" width="132" height="268" rx="24"/>
        <path class="a-line" d="M${x + 48} 102 H ${x + 84}"/>
        ${digits.map((d, i) => `<text class="a-text" x="${x + 66}" y="${158 + i * 44}" text-anchor="middle">${d}</text>`).join('')}
      </g>`;
    const digits = ['37281', '04456', '91830', '62207'];
    return `${bg}
      <path class="a-squig" d="M-10 300 C 70 250, 110 360, 200 320 S 330 250, 410 290"/>
      ${phone(46, -7, digits)}${phone(222, 7, digits)}
      <circle class="a-fill a-line" cx="200" cy="404" r="48"/>
      <path class="a-line" d="M178 404 L 194 420 L 224 386"/>`;
  },
  // 6. Research lab: a benchmark chart and a bubbling flask.
  () => `${bg}
      <path class="a-squig" d="M410 470 C 320 430, 270 500, 190 460 S 60 410, -10 450"/>
      <path class="a-line" d="M64 62 V 204 H 340"/>
      <path class="a-line" d="M64 180 L 120 150 L 170 166 L 226 104 L 280 120 L 330 72"/>
      ${[[120, 150], [226, 104], [330, 72]].map(([x, y]) => `<circle class="a-fill a-line" cx="${x}" cy="${y}" r="10"/>`).join('')}
      <path class="a-paper a-line" d="M168 236 H 232 V 290 L 318 420 Q 330 446 302 446 H 98 Q 70 446 82 420 L 168 290 Z"/>
      <path class="a-fill a-line" d="M128 360 Q 164 344 200 360 T 272 360 L 318 420 Q 330 446 302 446 H 98 Q 70 446 82 420 Z"/>
      <path class="a-line" d="M156 236 H 244"/>
      ${[[176, 404, 9], [222, 392, 13], [196, 322, 7], [210, 280, 6]].map(([x, y, r]) => `<circle class="a-paper a-line" cx="${x}" cy="${y}" r="${r}"/>`).join('')}`,
];

// ---------------------------------------------------------------------------------------------
// Hero scene (1440×640): two speech-bubble characters walk in place carrying the signs "QUANTUM"
// and "SAFE"; an atom in the corner squints through a magnifier and a sealed envelope flies past.
// Legs and bodies carry classes the CSS walk cycle animates.

/** Speech-bubble body w×h with its bottom-left corner square, top-left at (x, y). */
function bubbleBody(x, y, w, h) {
  const r = Math.min(w, h) * 0.42;
  const s = 10;
  return `M ${x + r} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${y + r} V ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} `
    + `H ${x + s} A ${s} ${s} 0 0 1 ${x} ${y + h - s} V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
}

/** A walking bubble character, feet at the origin. `lead` offsets its step so the two never sync. */
function walker({ x, body, sign, word, lean, lead }) {
  const legs = [[-34, 'hero-leg-a'], [34, 'hero-leg-b']].map(([lx, cls]) => `
      <g class="hero-leg ${cls}"><path class="a-line hero-limb" d="M${lx} -236 L ${lx} -24"/><path class="a-ink" d="M${lx - 6} -30 h 44 a 16 16 0 0 1 0 32 h -44 z"/></g>`).join('');
  return `
    <g transform="translate(${x} 632)" class="hero-walker ${lead}">
      ${legs}
      <g class="hero-bob">
        <path class="${body} a-line" d="${bubbleBody(-118, -430, 236, 210)}"/>
        <circle class="a-ink" cx="-30" cy="-350" r="8"/><circle class="a-ink" cx="34" cy="-350" r="8"/>
        <path class="a-line" d="M-26 -312 Q 4 -290 34 -312"/>
        <g transform="rotate(${lean} 0 -196)">
          <rect class="${sign} a-line" x="-176" y="-262" width="352" height="132" rx="6"/>
          <text class="hero-sign-text" x="0" y="-168" text-anchor="middle" textLength="300" lengthAdjust="spacingAndGlyphs">${word}</text>
        </g>
        <path class="a-line" d="M-118 -300 C -150 -270, -168 -240, -150 -212 M 118 -300 C 150 -270, 168 -240, 150 -212"/>
        <circle class="a-paper a-line" cx="-150" cy="-206" r="14"/><circle class="a-paper a-line" cx="150" cy="-206" r="14"/>
      </g>
    </g>`;
}

export function heroScene() {
  return `
    <g class="hero-ground"><path class="a-line" d="M60 634 H 1380" stroke-dasharray="2 22"/></g>
    ${walker({ x: 540, body: 'a-fill', sign: 'a-paper', word: 'QUANTUM', lean: -4, lead: 'hero-lead-a' })}
    ${walker({ x: 930, body: 'a-paper', sign: 'a-fill', word: 'SAFE', lean: 3, lead: 'hero-lead-b' })}
    <g class="hero-atom"><g transform="translate(150 470)">
      <ellipse class="a-line" rx="92" ry="34" transform="rotate(30)"/>
      <ellipse class="a-line" rx="92" ry="34" transform="rotate(-30)"/>
      <circle class="a-fill a-line" r="40"/>
      <path class="a-line" d="M-18 -6 h 12 M 8 -6 h 12"/>
      <path class="a-line" d="M-12 16 q 12 -8 24 0"/>
      <circle class="a-paper a-line" cx="92" cy="58" r="34"/>
      <path class="a-line" d="M116 82 L 150 120"/>
      <text class="hero-q" x="92" y="70" text-anchor="middle">?</text>
    </g></g>
    <g class="hero-plane">
      <g transform="translate(1250 200) rotate(-12)">
        <rect class="a-paper a-line" x="-70" y="-46" width="140" height="92" rx="8"/>
        <path class="a-line" d="M-70 -42 L 0 10 L 70 -42"/>
        <circle class="a-fill a-line" cy="20" r="18"/>
        <path class="a-line" d="M-90 -10 h -60 M -96 16 h -40"/>
      </g>
    </g>`;
}

// ---------------------------------------------------------------------------------------------
// FAQ illustration (600×420): a bubble character asleep on a pillow ("ask away, I'll wait"), with a
// big orange arrow pointing across at the questions, drawn with an ink drop-shadow like the
// original's sleeping cat.
export function faqArt() {
  const arrow = 'M0 0 H 70 V 120 H 120 L 35 220 L -50 120 H 0 Z';
  return `
    <path class="a-line" d="M20 396 C 140 380, 300 404, 580 386"/>
    <rect class="a-paper a-line" x="40" y="250" width="190" height="96" rx="44" transform="rotate(-6 135 298)"/>
    <path class="a-paper a-line" d="${bubbleBody(120, 214, 330, 170)}"/>
    <path class="a-line" d="M196 286 q 16 12 32 0 M 258 286 q 16 12 32 0"/>
    <path class="a-line" d="M232 326 q 12 -8 24 0"/>
    <path class="a-line" d="M310 384 C 330 330, 400 330, 420 384"/>
    <g class="a-ink">
      <text class="faq-z" x="236" y="190" font-size="40">Z</text>
      <text class="faq-z" x="270" y="146" font-size="54">Z</text>
      <text class="faq-z" x="316" y="92" font-size="70">Z</text>
    </g>
    <g transform="translate(420 34) rotate(-38)">
      <path class="a-ink" d="${arrow}" transform="translate(12 12)"/>
      <path class="a-fill a-line" d="${arrow}"/>
    </g>`;
}

// ---------------------------------------------------------------------------------------------
// "How it works" step icons (80×80), set between the two words of each step title like the
// original's little bulb and letter-dice. Order matches content.how.steps.
const icon = (body) => `<g class="art-base">${body}</g>`;
export const howIcons = [
  // Sign in: a key.
  () => icon(key('translate(18 50) rotate(-34)', 'a-fill', 0.3)),
  // Unlock: an open padlock.
  () => icon(`<path class="a-line" d="M28 38 V 26 a 12 12 0 0 1 24 0 V 22"/><rect class="a-fill a-line" x="16" y="36" width="48" height="36" rx="8"/><circle class="a-ink" cx="40" cy="50" r="5"/><path class="a-line" d="M40 54 V 62"/>`),
  // Handshake: two linked rings, one classical, one post-quantum.
  () => icon(`<circle class="a-paper a-line" cx="30" cy="40" r="18"/><circle class="a-fill a-line" cx="50" cy="40" r="18"/><path class="a-line" d="M38 25 A 18 18 0 0 1 38 55"/>`),
  // Ratchet: the one-way wheel.
  () => icon(`<path class="a-fill a-line" d="${ratchet(40, 40, 32, 24, 10)}"/><circle class="a-paper a-line" cx="40" cy="40" r="9"/>`),
  // Sign: a pen nib.
  () => icon(`<path class="a-fill a-line" d="M40 8 L 62 36 L 48 70 H 32 L 18 36 Z"/><path class="a-line" d="M40 40 V 70"/><circle class="a-paper a-line" cx="40" cy="38" r="6"/>`),
  // Relay: a sealed envelope.
  () => icon(`<rect class="a-paper a-line" x="10" y="20" width="60" height="42" rx="6"/><path class="a-line" d="M10 24 L 40 46 L 70 24"/><circle class="a-fill a-line" cx="40" cy="48" r="9"/>`),
  // Verify: a badge with a tick.
  () => icon(`<path class="a-fill a-line" d="${wobble(40, 40, 28, { waves: 10, depth: 0.08 })}"/><path class="a-line" d="M28 40 L 37 49 L 54 30"/>`),
];
