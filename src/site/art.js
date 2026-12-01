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
