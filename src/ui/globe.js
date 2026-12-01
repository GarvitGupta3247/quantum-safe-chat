// Interactive dotted globe drawn on a 2D canvas: land is rendered as a halftone field of dots, the
// sphere can be dragged to spin (with inertia) and slowly rotates on its own. Markers pulse, arcs
// carry travelling "packets". Purely decorative: it never shows real user locations.
//
// CSP note: no inline styles are written into markup; labels are positioned through the CSSOM
// (element.style.transform), which `style-src 'self'` permits.

import { LAND_BITS, LAND_HEIGHT, LAND_WIDTH } from './landmask.js';

const DEG = Math.PI / 180;
let landCache = null;

function landBitmap() {
  if (landCache) return landCache;
  const binary = atob(LAND_BITS);
  landCache = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) landCache[i] = binary.charCodeAt(i);
  return landCache;
}

function isLand(lat, lon) {
  const row = Math.min(LAND_HEIGHT - 1, Math.max(0, Math.floor(90 - lat)));
  const col = Math.min(LAND_WIDTH - 1, Math.max(0, Math.floor(lon + 180)));
  const index = row * LAND_WIDTH + col;
  return (landBitmap()[index >> 3] >> (index & 7)) & 1;
}

export function toVector(lat, lon) {
  const phi = lat * DEG;
  const lambda = lon * DEG;
  return [Math.cos(phi) * Math.sin(lambda), Math.sin(phi), Math.cos(phi) * Math.cos(lambda)];
}

// Equal-area-ish sampling: each latitude ring gets a number of dots proportional to its length.
function buildDots(step) {
  const dots = [];
  for (let lat = -84; lat <= 84; lat += step) {
    const ring = Math.max(1, Math.round((360 * Math.cos(lat * DEG)) / step));
    for (let i = 0; i < ring; i += 1) {
      const lon = -180 + (i + 0.5) * (360 / ring);
      if (isLand(lat, lon)) dots.push(toVector(lat, lon));
    }
  }
  return Float32Array.from(dots.flat());
}

function slerp(a, b, t) {
  const dot = Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const omega = Math.acos(dot);
  if (omega < 1e-6) return a;
  const s = Math.sin(omega);
  const wa = Math.sin((1 - t) * omega) / s;
  const wb = Math.sin(t * omega) / s;
  return [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb];
}

const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export class Globe {
  constructor({
    density = 2.2, autoRotate = 0.0016, tilt = 0.32, startLon = 60, scale = 0.92,
    dotColor = [61, 224, 255], rimColor = [61, 224, 255], arcColors = ['#3de0ff', '#e0398f', '#f5a524'],
    markers = [], arcs = [], labels = true, className = '',
  } = {}) {
    this.options = { autoRotate, scale, dotColor, rimColor, arcColors, labels };
    this.dots = buildDots(density);
    this.phi = -startLon * DEG;
    this.theta = tilt;
    this.velocity = 0;
    this.thetaVelocity = 0;
    this.dragging = false;
    this.markers = [];
    this.arcs = [];
    this.packets = [];
    this.time = 0;

    this.root = document.createElement('div');
    this.root.className = `globe ${className}`.trim();
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'globe-canvas';
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'Decorative globe. Drag to spin.');
    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'globe-labels';
    this.labelLayer.setAttribute('aria-hidden', 'true');
    this.root.append(this.canvas, this.labelLayer);
    this.ctx = this.canvas.getContext('2d');

    this.setMarkers(markers);
    this.setArcs(arcs);
    this.#bindPointer();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.root);
    this.visible = true;
    this.intersection = new IntersectionObserver((entries) => {
      this.visible = entries.some((entry) => entry.isIntersecting);
      if (this.visible) this.#loop();
    });
    this.intersection.observe(this.root);
    this.frame = null;
    this.last = performance.now();
    this.#loop();
  }

  setMarkers(markers) {
    this.labelLayer.replaceChildren();
    this.markers = markers.map((marker) => {
      let label = null;
      if (this.options.labels && marker.label) {
        label = document.createElement('span');
        label.className = `globe-label ${marker.tone ?? ''}`.trim();
        const dot = document.createElement('i');
        label.append(dot, document.createTextNode(marker.label));
        this.labelLayer.append(label);
      }
      return { ...marker, v: toVector(marker.lat, marker.lon), labelEl: label, phase: Math.random() * Math.PI * 2 };
    });
  }

  setArcs(arcs) {
    this.arcs = arcs.map((arc, index) => ({
      ...arc,
      a: toVector(arc.from[0], arc.from[1]),
      b: toVector(arc.to[0], arc.to[1]),
      color: arc.color ?? this.options.arcColors[index % this.options.arcColors.length],
      offset: Math.random(),
    }));
  }

  // Sends one bright packet along an arc (used to echo real send/receive events).
  pulse(index = 0, { reverse = false } = {}) {
    if (!this.arcs.length) return;
    this.packets.push({ arc: this.arcs[index % this.arcs.length], start: this.time, reverse });
    if (!this.frame) this.#loop();
  }

  // Re-attaches the globe after the surrounding markup was re-rendered.
  mount(parent) {
    if (!parent) return;
    if (this.root.parentElement !== parent) parent.append(this.root);
    this.resize();
  }

  resize() {
    const rect = this.root.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.#draw();
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.frame = null;
    this.resizeObserver.disconnect();
    this.intersection.disconnect();
    this.root.remove();
  }

  #bindPointer() {
    let lastX = 0;
    let lastY = 0;
    let lastT = 0;
    this.canvas.addEventListener('pointerdown', (event) => {
      this.dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      lastT = performance.now();
      this.velocity = 0;
      this.thetaVelocity = 0;
      this.canvas.setPointerCapture(event.pointerId);
      this.root.classList.add('is-dragging');
    });
    this.canvas.addEventListener('pointermove', (event) => {
      if (!this.dragging) return;
      const now = performance.now();
      const radius = this.radius || 200;
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      const dt = Math.max(1, now - lastT);
      this.phi += dx / radius;
      this.theta = Math.max(-1.1, Math.min(1.1, this.theta + dy / radius));
      this.velocity = (dx / radius) / dt * 16;
      this.thetaVelocity = (dy / radius) / dt * 16;
      lastX = event.clientX;
      lastY = event.clientY;
      lastT = now;
      if (!this.frame) this.#loop();
    });
    const end = () => {
      this.dragging = false;
      this.root.classList.remove('is-dragging');
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  #loop() {
    if (this.frame) return;
    const tick = (now) => {
      this.frame = null;
      const dt = Math.min(50, now - this.last);
      this.last = now;
      this.time += dt;
      const still = reducedMotion();
      if (!this.dragging) {
        // Inertia, then ease back to the gentle auto-rotation.
        this.velocity *= 0.95;
        this.thetaVelocity *= 0.9;
        this.phi += this.velocity + (still ? 0 : this.options.autoRotate * (dt / 16));
        this.theta = Math.max(-1.1, Math.min(1.1, this.theta + this.thetaVelocity));
      }
      this.#draw();
      const moving = !still || this.dragging || Math.abs(this.velocity) > 1e-4 || this.packets.length;
      if (this.visible && moving && !document.hidden) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  #project(v) {
    const cp = Math.cos(this.phi);
    const sp = Math.sin(this.phi);
    const ct = Math.cos(this.theta);
    const st = Math.sin(this.theta);
    const x = v[0] * cp + v[2] * sp;
    const z1 = -v[0] * sp + v[2] * cp;
    const y = v[1] * ct - z1 * st;
    const z = v[1] * st + z1 * ct;
    return [this.cx + x * this.radius, this.cy - y * this.radius, z];
  }

  #draw() {
    const { ctx, width, height } = this;
    if (!width || !height) return;
    const [dr, dg, db] = this.options.dotColor;
    const [rr, rg, rb] = this.options.rimColor;
    this.cx = width / 2;
    this.cy = height / 2;
    this.radius = (Math.min(width, height) / 2) * this.options.scale;
    const { cx, cy, radius } = this;
    ctx.clearRect(0, 0, width, height);

    // Atmosphere and body.
    const halo = ctx.createRadialGradient(cx, cy, radius * 0.85, cx, cy, radius * 1.25);
    halo.addColorStop(0, `rgba(${rr},${rg},${rb},0.22)`);
    halo.addColorStop(1, `rgba(${rr},${rg},${rb},0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.25, 0, Math.PI * 2);
    ctx.fill();
    const body = ctx.createRadialGradient(cx - radius * 0.35, cy - radius * 0.4, radius * 0.1, cx, cy, radius);
    body.addColorStop(0, 'rgba(22, 64, 84, 0.95)');
    body.addColorStop(0.6, 'rgba(10, 26, 40, 0.96)');
    body.addColorStop(1, 'rgba(6, 12, 22, 0.98)');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();

    // Land dots, bucketed by depth so each bucket is one fill call.
    const dots = this.dots;
    const size = Math.max(0.7, radius / 210);
    const buckets = [[], [], [], []];
    const back = [];
    const cp = Math.cos(this.phi);
    const sp = Math.sin(this.phi);
    const ct = Math.cos(this.theta);
    const st = Math.sin(this.theta);
    for (let i = 0; i < dots.length; i += 3) {
      const vx = dots[i];
      const vy = dots[i + 1];
      const vz = dots[i + 2];
      const x = vx * cp + vz * sp;
      const z1 = -vx * sp + vz * cp;
      const y = vy * ct - z1 * st;
      const z = vy * st + z1 * ct;
      const px = cx + x * radius;
      const py = cy - y * radius;
      if (z > 0) buckets[Math.min(3, Math.floor(z * 4))].push(px, py);
      else if (z > -0.35 && (i % 9 === 0)) back.push(px, py);
    }
    ctx.fillStyle = `rgba(${dr},${dg},${db},0.06)`;
    ctx.beginPath();
    for (let i = 0; i < back.length; i += 2) ctx.rect(back[i] - size * 0.4, back[i + 1] - size * 0.4, size * 0.8, size * 0.8);
    ctx.fill();
    buckets.forEach((points, bucket) => {
      if (!points.length) return;
      ctx.fillStyle = `rgba(${dr},${dg},${db},${0.22 + bucket * 0.22})`;
      ctx.beginPath();
      const s = size * (0.75 + bucket * 0.12);
      for (let i = 0; i < points.length; i += 2) {
        ctx.moveTo(points[i] + s, points[i + 1]);
        ctx.arc(points[i], points[i + 1], s, 0, Math.PI * 2);
      }
      ctx.fill();
    });

    // Rim light.
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = `rgba(${rr},${rg},${rb},0.55)`;
    ctx.shadowColor = `rgba(${rr},${rg},${rb},0.8)`;
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;

    this.#drawArcs();
    this.#drawMarkers();
  }

  #arcPoint(arc, t) {
    const lift = 1 + (arc.height ?? 0.22) * Math.sin(Math.PI * t);
    const p = slerp(arc.a, arc.b, t);
    return this.#project([p[0] * lift, p[1] * lift, p[2] * lift]);
  }

  #drawArcs() {
    const { ctx } = this;
    const steps = 48;
    for (const arc of this.arcs) {
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = arc.color;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      let drawing = false;
      for (let i = 0; i <= steps; i += 1) {
        const [x, y, z] = this.#arcPoint(arc, i / steps);
        if (z > -0.08) {
          if (drawing) ctx.lineTo(x, y); else ctx.moveTo(x, y);
          drawing = true;
        } else drawing = false;
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      // Ambient packet looping along the arc.
      if (!reducedMotion()) this.#drawPacket(arc, ((this.time / 2600) + arc.offset) % 1, 0.75, 2.2);
    }
    this.packets = this.packets.filter((packet) => {
      const t = (this.time - packet.start) / 1200;
      if (t > 1) return false;
      this.#drawPacket(packet.arc, packet.reverse ? 1 - t : t, 1, 3.6);
      return true;
    });
  }

  #drawPacket(arc, t, alpha, size) {
    const { ctx } = this;
    for (let k = 0; k < 6; k += 1) {
      const tt = t - k * 0.018;
      if (tt < 0) break;
      const [x, y, z] = this.#arcPoint(arc, tt);
      if (z <= -0.08) continue;
      ctx.globalAlpha = alpha * (1 - k / 6);
      ctx.fillStyle = arc.color;
      ctx.beginPath();
      ctx.arc(x, y, size * (1 - k / 8), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  #drawMarkers() {
    const { ctx } = this;
    for (const marker of this.markers) {
      const [x, y, z] = this.#project(marker.v);
      const visible = z > 0.05;
      if (marker.labelEl) {
        marker.labelEl.classList.toggle('hidden', !visible);
        if (visible) marker.labelEl.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      }
      if (!visible) continue;
      const pulse = reducedMotion() ? 0.5 : (Math.sin(this.time / 500 + marker.phase) + 1) / 2;
      const color = marker.color ?? '#3de0ff';
      ctx.globalAlpha = 0.35 * (1 - pulse);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(x, y, 4 + pulse * 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(x, y, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }
}
