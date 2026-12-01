// Generates the app icon (a dotted post-quantum globe with a spectrum orbit), web-app icons, iOS
// launch screens for every current iPhone and iPad in both orientations, and the Android launcher
// icons used by android/build.sh.
//   node scripts/make-icons.mjs            write everything
//   node scripts/make-icons.mjs --preview out.png
// Borrows sharp from the CINEPHILE install (same approach as SHOWUP), so it is not a dependency.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LAND_BITS, LAND_HEIGHT, LAND_WIDTH } from '../src/ui/landmask.js';

const require = createRequire(resolve(import.meta.dirname, '../../cinephile/package.json'));
const sharp = require('sharp');
const root = resolve(import.meta.dirname, '..');
const DEG = Math.PI / 180;

const land = Buffer.from(LAND_BITS, 'base64');
const isLand = (lat, lon) => {
  const row = Math.min(LAND_HEIGHT - 1, Math.max(0, Math.floor(90 - lat)));
  const col = Math.min(LAND_WIDTH - 1, Math.max(0, Math.floor(lon + 180)));
  const i = row * LAND_WIDTH + col;
  return (land[i >> 3] >> (i & 7)) & 1;
};

// Orthographic projection centred on (lat0, lon0): India and the Indian Ocean face the viewer.
function globeDots(cx, cy, r, { lat0 = 14, lon0 = 72, step = 2.4 } = {}) {
  const dots = [];
  const sinLat0 = Math.sin(lat0 * DEG);
  const cosLat0 = Math.cos(lat0 * DEG);
  for (let lat = -84; lat <= 84; lat += step) {
    const ring = Math.max(1, Math.round((360 * Math.cos(lat * DEG)) / step));
    for (let i = 0; i < ring; i += 1) {
      const lon = -180 + (i + 0.5) * (360 / ring);
      if (!isLand(lat, lon)) continue;
      const phi = lat * DEG;
      const dl = (lon - lon0) * DEG;
      const z = sinLat0 * Math.sin(phi) + cosLat0 * Math.cos(phi) * Math.cos(dl);
      if (z <= 0.02) continue;
      const x = Math.cos(phi) * Math.sin(dl);
      const y = cosLat0 * Math.sin(phi) - sinLat0 * Math.cos(phi) * Math.cos(dl);
      dots.push([cx + x * r, cy - y * r, z]);
    }
  }
  return dots;
}

const project = (cx, cy, r, lat, lon, { lat0 = 14, lon0 = 72, lift = 1 } = {}) => {
  const phi = lat * DEG;
  const dl = (lon - lon0) * DEG;
  const x = Math.cos(phi) * Math.sin(dl);
  const y = Math.cos(lat0 * DEG) * Math.sin(phi) - Math.sin(lat0 * DEG) * Math.cos(phi) * Math.cos(dl);
  return [cx + x * r * lift, cy - y * r * lift];
};

/** The mark: globe of diameter `size` centred in a w×h canvas. `background: false` = transparent. */
function art(w, h, size, { background = true, orbit = true } = {}) {
  const cx = w / 2;
  const cy = h / 2;
  const r = size / 2;
  const dots = globeDots(cx, cy, r * 0.97);
  const dotR = Math.max(0.6, r / 95);
  const circles = dots.map(([x, y, z]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(dotR * (0.7 + 0.45 * z)).toFixed(2)}" fill-opacity="${(0.35 + 0.65 * z).toFixed(2)}"/>`).join('');
  // A great-circle arc from Bengaluru to London, lifted off the surface.
  const arcPts = [];
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const lat = 12.97 + (51.5 - 12.97) * t;
    const lon = 77.6 + (-0.1 - 77.6) * t;
    arcPts.push(project(cx, cy, r * 0.97, lat, lon, { lift: 1 + 0.16 * Math.sin(Math.PI * t) }));
  }
  const arc = `M ${arcPts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L ')}`;
  const [bx, by] = project(cx, cy, r * 0.97, 12.97, 77.6);
  const [lx, ly] = arcPts.at(-1);
  // Orbit: a tilted ellipse; the back half is drawn behind the globe, the front half over it.
  const orx = r * 1.32;
  const ory = r * 0.42;
  const rot = -18;
  const orbitPath = (from, to) => {
    const a0 = from * DEG;
    const a1 = to * DEG;
    const p = (a) => [cx + orx * Math.cos(a), cy + ory * Math.sin(a)];
    const [x0, y0] = p(a0);
    const [x1, y1] = p(a1);
    return `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${orx.toFixed(1)} ${ory.toFixed(1)} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  };
  const satA = 38 * DEG;
  const satX = cx + orx * Math.cos(satA);
  const satY = cy + ory * Math.sin(satA);
  const sw = Math.max(1.2, size * 0.012);
  const glow = size * 0.02;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <radialGradient id="bg" cx="0.5" cy="0.42" r="0.8">
      <stop offset="0" stop-color="#0f2030"/><stop offset="0.55" stop-color="#0a0f19"/><stop offset="1" stop-color="#07080d"/>
    </radialGradient>
    <radialGradient id="halo" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0.62" stop-color="#3de0ff" stop-opacity="0.32"/><stop offset="1" stop-color="#3de0ff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="body" cx="0.36" cy="0.3" r="0.8">
      <stop offset="0" stop-color="#1b4c66"/><stop offset="0.6" stop-color="#0b1d2d"/><stop offset="1" stop-color="#050b14"/>
    </radialGradient>
    <radialGradient id="magenta" cx="0.8" cy="0.85" r="0.6">
      <stop offset="0" stop-color="#e0398f" stop-opacity="0.22"/><stop offset="1" stop-color="#e0398f" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="spectrum" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#3de0ff"/><stop offset="0.55" stop-color="#e0398f"/><stop offset="1" stop-color="#f5a524"/>
    </linearGradient>
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${glow}"/></filter>
    <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${glow * 0.35}"/></filter>
    <clipPath id="sphere"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>
  </defs>
  ${background ? `<rect width="${w}" height="${h}" fill="url(#bg)"/><rect width="${w}" height="${h}" fill="url(#magenta)"/>` : ''}
  <circle cx="${cx}" cy="${cy}" r="${r * 1.3}" fill="url(#halo)"/>
  ${orbit ? `<g transform="rotate(${rot} ${cx} ${cy})" opacity="0.55"><path d="${orbitPath(180, 360)}" fill="none" stroke="url(#spectrum)" stroke-width="${sw}" stroke-linecap="round"/></g>` : ''}
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#body)"/>
  <g clip-path="url(#sphere)" fill="#3de0ff">${circles}</g>
  <path d="${arc}" fill="none" stroke="#e0398f" stroke-width="${sw * 0.8}" stroke-linecap="round" filter="url(#soft)" opacity="0.9"/>
  <path d="${arc}" fill="none" stroke="#ff9fd0" stroke-width="${sw * 0.45}" stroke-linecap="round"/>
  <circle cx="${bx}" cy="${by}" r="${sw * 1.4}" fill="#f5a524"/><circle cx="${lx}" cy="${ly}" r="${sw * 1.1}" fill="#3de0ff"/>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#3de0ff" stroke-width="${sw * 1.6}" filter="url(#glow)" opacity="0.8"/>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#8ff0ff" stroke-width="${sw * 0.55}" opacity="0.9"/>
  ${orbit ? `<g transform="rotate(${rot} ${cx} ${cy})">
    <path d="${orbitPath(0, 180)}" fill="none" stroke="url(#spectrum)" stroke-width="${sw * 2.4}" stroke-linecap="round" filter="url(#glow)" opacity="0.7"/>
    <path d="${orbitPath(0, 180)}" fill="none" stroke="url(#spectrum)" stroke-width="${sw}" stroke-linecap="round"/>
    <circle cx="${satX}" cy="${satY}" r="${sw * 3.2}" fill="#f5a524" filter="url(#glow)"/>
    <circle cx="${satX}" cy="${satY}" r="${sw * 1.7}" fill="#ffe2a8"/>
  </g>` : ''}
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
  const icon = await sharp(Buffer.from(art(1024, 1024, 640))).resize(300).png().toBuffer();
  const splash = await sharp(Buffer.from(art(1179, 2556, 700))).resize(300).png().toBuffer();
  const mask = Buffer.from('<svg width="300" height="300"><rect width="300" height="300" rx="68" fill="#fff"/></svg>');
  const iconR = await sharp(icon).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  await sharp({ create: { width: 680, height: 690, channels: 3, background: '#0b0b0b' } })
    .composite([{ input: splash, left: 20, top: 20 }, { input: iconR, left: 360, top: 40 }])
    .png().toFile(process.argv[preview + 1]);
  console.log('preview written');
} else {
  const pub = resolve(root, 'public');
  mkdirSync(resolve(pub, 'splash'), { recursive: true });
  // Web icons: full-bleed squares (iOS and launchers round the corners themselves).
  const master = await sharp(Buffer.from(art(1024, 1024, 640))).png().toBuffer();
  for (const [size, name] of [[180, 'apple-touch-icon.png'], [192, 'icon-192.png'], [512, 'icon-512.png'], [48, 'favicon-48.png'], [32, 'favicon-32.png']]) {
    await sharp(master).resize(size).png({ compressionLevel: 9 }).toFile(resolve(pub, name));
  }
  // Maskable: the globe stays inside the 80% safe zone Android may crop to any shape.
  await png(art(512, 512, 270)).toFile(resolve(pub, 'icon-maskable-512.png'));

  const links = [];
  for (const [pw, ph, dw, dh] of IOS) {
    const ratio = Math.round(pw / dw);
    for (const [w, h, orientation] of [[pw, ph, 'portrait'], [ph, pw, 'landscape']]) {
      const file = `splash/launch-${w}x${h}.png`;
      await png(art(w, h, Math.round(Math.min(w, h) * 0.46))).toFile(resolve(pub, file));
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
    await png(art(fg, fg, Math.round(fg * 0.5), { background: false })).toFile(resolve(dir, 'ic_launcher_foreground.png'));
  }
  console.log(`web icons, ${links.length} iOS launch screens, Android launcher icons`);
}
