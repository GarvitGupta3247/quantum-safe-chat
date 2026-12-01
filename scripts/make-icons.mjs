// Generates the app icon (a cream speech bubble with a keyhole on signal orange, the two26 look
// from DESIGN.md), web-app icons, iOS launch screens for every current iPhone and iPad in both
// orientations, and the Android launcher icons used by android/build.sh.
//   node scripts/make-icons.mjs            write everything
//   node scripts/make-icons.mjs --preview out.png
// Borrows sharp from the CINEPHILE install (same approach as SHOWUP), so it is not a dependency.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(resolve(import.meta.dirname, '../../cinephile/package.json'));
const sharp = require('sharp');
const root = resolve(import.meta.dirname, '..');

// DESIGN.md colours.
const ORANGE = '#FF5400';
const CREAM = '#F8EEE8';
const BLUSH = '#FAE3E2';
const INK = '#000000';
const f = (n) => n.toFixed(1);

/** Speech bubble `w` wide centred on (cx, cy): big pill corners, bottom-left corner square (the FAQ bubble). */
function bubble(cx, cy, w) {
  const h = w * 0.8;
  const r = w * 0.36;
  const s = w * 0.05;
  const x0 = cx - w / 2;
  const y0 = cy - h / 2;
  const x1 = x0 + w;
  const y1 = y0 + h;
  return `M ${f(x0 + r)} ${f(y0)} H ${f(x1 - r)} A ${f(r)} ${f(r)} 0 0 1 ${f(x1)} ${f(y0 + r)} V ${f(y1 - r)} `
    + `A ${f(r)} ${f(r)} 0 0 1 ${f(x1 - r)} ${f(y1)} H ${f(x0 + s)} A ${f(s)} ${f(s)} 0 0 1 ${f(x0)} ${f(y1 - s)} `
    + `V ${f(y0 + r)} A ${f(r)} ${f(r)} 0 0 1 ${f(x0 + r)} ${f(y0)} Z`;
}

/** Keyhole for a bubble `w` wide centred on (cx, cy). */
function keyhole(cx, cy, w) {
  const r = w * 0.11;
  const top = cy - w * 0.07;
  const stemTop = top + r * 0.6;
  const stemBottom = cy + w * 0.2;
  const a = w * 0.045;
  const b = w * 0.075;
  return `<circle cx="${f(cx)}" cy="${f(top)}" r="${f(r)}"/>`
    + `<path d="M ${f(cx - a)} ${f(stemTop)} L ${f(cx + a)} ${f(stemTop)} L ${f(cx + b)} ${f(stemBottom - b * 0.4)} `
    + `Q ${f(cx + b)} ${f(stemBottom)} ${f(cx + b * 0.6)} ${f(stemBottom)} L ${f(cx - b * 0.6)} ${f(stemBottom)} `
    + `Q ${f(cx - b)} ${f(stemBottom)} ${f(cx - b)} ${f(stemBottom - b * 0.4)} Z"/>`;
}

/** The mark alone: cream bubble `w` wide with a black keyhole, centred on (cx, cy). */
const mark = (cx, cy, w) => `<path d="${bubble(cx, cy, w)}" fill="${CREAM}"/><g fill="${INK}">${keyhole(cx, cy - w * 0.02, w)}</g>`;

/** App icon: the mark on signal orange. `background: false` = transparent (Android adaptive foreground). */
function art(w, h, size, { background = true } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  ${background ? `<rect width="${w}" height="${h}" fill="${ORANGE}"/>` : ''}
  ${mark(w / 2, h / 2, size)}
</svg>`;
}

/** Launch screen: hero blush paper, a hand-drawn orange line looping behind a rounded orange tile. */
function splash(w, h) {
  const m = Math.min(w, h);
  const cx = w / 2;
  const cy = h / 2;
  const tile = m * 0.3;
  const P = (x, y) => `${f(cx + x * m)} ${f(cy + y * m)}`;
  const left = (cx + m * 0.6) / m;
  const line = `M ${P(-left, 0.3)} C ${P(-0.55, 0.34)} ${P(-0.42, 0.1)} ${P(-0.3, -0.12)} `
    + `C ${P(-0.18, -0.36)} ${P(0.3, -0.4)} ${P(0.34, -0.06)} C ${P(0.38, 0.28)} ${P(-0.08, 0.38)} ${P(-0.22, 0.18)} `
    + `C ${P(-0.32, 0.04)} ${P(-0.1, -0.12)} ${P(0.18, -0.2)} C ${P(0.42, -0.27)} ${P(0.56, -0.3)} ${P(left, -0.36)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="${BLUSH}"/>
  <path d="${line}" fill="none" stroke="${ORANGE}" stroke-width="${f(m * 0.007)}" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="${f(cx - tile / 2)}" y="${f(cy - tile / 2)}" width="${f(tile)}" height="${f(tile)}" rx="${f(tile * 0.23)}" fill="${ORANGE}"/>
  ${mark(cx, cy, tile * 0.6)}
</svg>`;
}

const png = (svg) => sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true, quality: 92, effort: 8 });

// iOS launch screens: [pixel width, pixel height, CSS width, CSS height] in portrait.
const IOS = [
  // iPhones
  [1320, 2868, 440, 956], [1260, 2736, 420, 912], [1206, 2622, 402, 874], [1290, 2796, 430, 932],
  [1179, 2556, 393, 852], [1284, 2778, 428, 926], [1170, 2532, 390, 844], [1125, 2436, 375, 812],
  [1242, 2688, 414, 896], [828, 1792, 414, 896], [1242, 2208, 414, 736], [750, 1334, 375, 667], [640, 1136, 320, 568],
  // iPads
  [2064, 2752, 1032, 1376], [2048, 2732, 1024, 1366], [1668, 2420, 834, 1210], [1668, 2388, 834, 1194],
  [1640, 2360, 820, 1180], [1668, 2224, 834, 1112], [1620, 2160, 810, 1080], [1488, 2266, 744, 1133], [1536, 2048, 768, 1024],
];

const preview = process.argv.indexOf('--preview');
if (preview > 0) {
  const icon = await sharp(Buffer.from(art(1024, 1024, 600))).resize(300).png().toBuffer();
  const phone = await sharp(Buffer.from(splash(1179, 2556))).resize(300).png().toBuffer();
  const land = await sharp(Buffer.from(splash(2732, 2048))).resize(300).png().toBuffer();
  const mask = Buffer.from('<svg width="300" height="300"><rect width="300" height="300" rx="68" fill="#fff"/></svg>');
  const iconR = await sharp(icon).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  await sharp({ create: { width: 680, height: 690, channels: 3, background: '#777777' } })
    .composite([{ input: phone, left: 20, top: 20 }, { input: iconR, left: 360, top: 20 }, { input: land, left: 360, top: 360 }])
    .png().toFile(process.argv[preview + 1]);
  console.log('preview written');
} else {
  const pub = resolve(root, 'public');
  mkdirSync(resolve(pub, 'splash'), { recursive: true });
  // Web icons: full-bleed squares (iOS and launchers round the corners themselves).
  const master = await sharp(Buffer.from(art(1024, 1024, 600))).png().toBuffer();
  for (const [size, name] of [[180, 'apple-touch-icon.png'], [192, 'icon-192.png'], [512, 'icon-512.png'], [48, 'favicon-48.png'], [32, 'favicon-32.png']]) {
    await sharp(master).resize(size).png({ compressionLevel: 9 }).toFile(resolve(pub, name));
  }
  // Maskable: the bubble stays inside the 80% safe zone Android may crop to any shape.
  await png(art(512, 512, 290)).toFile(resolve(pub, 'icon-maskable-512.png'));

  const links = [];
  for (const [pw, ph, dw, dh] of IOS) {
    const ratio = Math.round(pw / dw);
    for (const [w, h, orientation] of [[pw, ph, 'portrait'], [ph, pw, 'landscape']]) {
      const file = `splash/launch-${w}x${h}.png`;
      await png(splash(w, h)).toFile(resolve(pub, file));
      links.push(`    <link rel="apple-touch-startup-image" href="/${file}" media="(device-width: ${dw}px) and (device-height: ${dh}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: ${orientation})" />`);
    }
  }
  // Keep index.html's launch-screen list in sync with the generated files.
  const indexPath = resolve(root, 'index.html');
  const html = readFileSync(indexPath, 'utf8');
  const block = `<!-- splash:start (generated by scripts/make-icons.mjs) -->\n${links.join('\n')}\n    <!-- splash:end -->`;
  writeFileSync(indexPath, html.replace(/<!-- splash:start[\s\S]*?<!-- splash:end -->/, block));

  // Android launcher icons (android/build.sh): legacy squares plus adaptive-icon foregrounds.
  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [density, scale] of Object.entries(densities)) {
    const dir = resolve(root, `android/res/mipmap-${density}`);
    mkdirSync(dir, { recursive: true });
    const legacy = Math.round(48 * scale);
    const rounded = Buffer.from(`<svg width="${legacy}" height="${legacy}"><rect width="${legacy}" height="${legacy}" rx="${legacy * 0.22}" fill="#fff"/></svg>`);
    const square = await sharp(master).resize(legacy).png().toBuffer();
    await sharp(square).composite([{ input: rounded, blend: 'dest-in' }]).png().toFile(resolve(dir, 'ic_launcher.png'));
    const fg = Math.round(108 * scale); // adaptive icons: 108dp canvas, 66dp safe zone
    await png(art(fg, fg, Math.round(fg * 0.48), { background: false })).toFile(resolve(dir, 'ic_launcher_foreground.png'));
  }
  console.log(`web icons, ${links.length} iOS launch screens, Android launcher icons`);
}
