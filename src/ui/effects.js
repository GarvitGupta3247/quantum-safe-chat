// Small interaction effects shared by every screen. All styling goes through CSS classes or CSS
// custom properties set via the CSSOM, which the strict CSP allows.

const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

// Cursor-following highlight on any element with the .spotlight class (event delegation, so it
// keeps working across re-renders).
export function installSpotlight() {
  document.addEventListener('pointermove', (event) => {
    const target = event.target instanceof Element ? event.target.closest('.spotlight') : null;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    target.style.setProperty('--mx', `${event.clientX - rect.left}px`);
    target.style.setProperty('--my', `${event.clientY - rect.top}px`);
  }, { passive: true });
}

// "Decrypting" headline: characters resolve from random glyphs to the final text. Runs once per
// element (marked with data-scrambled) so re-renders do not replay it.
const GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*+=<>/\\';
export function scrambleIn(root) {
  if (reducedMotion()) return;
  for (const el of root.querySelectorAll('[data-scramble]:not([data-scrambled])')) {
    el.dataset.scrambled = '1';
    const finalText = el.textContent;
    const started = performance.now();
    const duration = 650 + finalText.length * 18;
    const step = (now) => {
      const t = Math.min(1, (now - started) / duration);
      const reveal = Math.floor(t * finalText.length);
      el.textContent = [...finalText].map((char, i) => (i < reveal || char === ' ' ? char : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join('');
      if (t < 1) requestAnimationFrame(step); else el.textContent = finalText;
    };
    requestAnimationFrame(step);
  }
}

// Activity waveform: a calm baseline that spikes when real protocol events happen (send, receive,
// verify). It visualises *activity*, not entropy or key material.
export class ActivityWave {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'activity-wave';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.ctx = this.canvas.getContext('2d');
    this.energy = 0.15;
    this.t = 0;
    this.frame = null;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.canvas);
    this.#loop();
  }

  mount(parent) {
    if (parent && this.canvas.parentElement !== parent) parent.append(this.canvas);
    this.resize();
    this.#loop();
  }

  bump(amount = 1) {
    this.energy = Math.min(1.4, this.energy + amount);
    this.#loop();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width) return;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    this.w = rect.width;
    this.h = rect.height;
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.#draw();
  }

  #loop() {
    if (this.frame) return;
    const tick = () => {
      this.frame = null;
      this.t += reducedMotion() ? 0 : 1;
      this.energy += (0.15 - this.energy) * 0.02;
      this.#draw();
      if (!document.hidden && this.canvas.isConnected && !reducedMotion()) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  #draw() {
    const { ctx, w, h } = this;
    if (!w) return;
    ctx.clearRect(0, 0, w, h);
    const gradient = ctx.createLinearGradient(0, 0, w, 0);
    gradient.addColorStop(0, '#3de0ff');
    gradient.addColorStop(0.55, '#e0398f');
    gradient.addColorStop(1, '#f5a524');
    const bars = Math.floor(w / 4);
    ctx.fillStyle = gradient;
    for (let i = 0; i < bars; i += 1) {
      const x = i * 4;
      const envelope = Math.sin((i / bars) * Math.PI);
      const wave = Math.sin(i * 0.35 + this.t * 0.08) * 0.5 + Math.sin(i * 0.13 - this.t * 0.05) * 0.5;
      const height = Math.max(1.5, Math.abs(wave) * envelope * this.energy * h * 0.9);
      ctx.globalAlpha = 0.35 + envelope * 0.6;
      ctx.fillRect(x, (h - height) / 2, 2, height);
    }
    ctx.globalAlpha = 1;
  }
}
