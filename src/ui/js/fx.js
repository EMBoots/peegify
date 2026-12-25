// The moving parts: colours from the cover, the wave under the song, snow in December.
import { P, position, seek } from './player.js';
import { settings } from './store.js';
import { $, time } from './ui.js';

const still = matchMedia('(prefers-reduced-motion: reduce)');
export const moving = () => settings.motion && !still.matches;

// ------------------------------------------------------------ colours
function toHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  if (!d) return [0, 0, l * 100];
  const hue = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue * 60, d / (1 - Math.abs(2 * l - 1)) * 100, l * 100];
}
export function colorsOf(url) {
  return new Promise(done => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => done(null);
    img.onload = () => {
      const c = document.createElement('canvas'), n = c.width = c.height = 40, g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, n, n);
      let px; try { px = g.getImageData(0, 0, n, n).data; } catch { done(null); return; }
      const bins = Array.from({ length: 24 }, () => ({ w: 0, x: 0, y: 0, s: 0, l: 0 }));
      for (let i = 0; i < px.length; i += 4) {
        const [hue, s, l] = toHsl(px[i], px[i + 1], px[i + 2]);
        const w = s / 100 * (1 - Math.abs(l - 50) / 50);
        if (w < .06) continue;
        const b = bins[Math.floor(hue / 15) % 24], a = hue * Math.PI / 180;
        b.w += w; b.x += Math.cos(a) * w; b.y += Math.sin(a) * w; b.s += s * w; b.l += l * w;
      }
      const top = bins.filter(b => b.w > 4).sort((a, b) => b.w - a.w)
        .map(b => [(Math.atan2(b.y, b.x) * 180 / Math.PI + 360) % 360, b.s / b.w, b.l / b.w]);
      // its light, middle and dark tones: all there is on a grey cover, and what goes with the color on one that has only one
      const all = []; for (let i = 0; i < px.length; i += 4) all.push([px[i], px[i + 1], px[i + 2]]);
      all.sort((a, b) => b[0] + b[1] + b[2] - a[0] - a[1] - a[2]);
      const tone = from => { const l = all.slice(all.length * from, all.length * (from + .25)), m = k => l.reduce((s, p) => s + p[k], 0) / l.length, c = toHsl(m(0), m(1), m(2)); return [c[0], Math.min(top.length ? 60 : 22, c[1] * (1 - Math.abs(c[2] - 50) / 70)), c[2]]; };
      const tones = [tone(.05), tone(.4), tone(.74)];
      if (!top.length) { done(tones); return; }
      const far = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
      const pick = [top[0]];
      for (const t of top) if (pick.length < 3 && pick.every(p => far(p[0], t[0]) > 28)) pick.push(t);
      for (const t of tones) if (pick.length < 3) pick.push(t);
      done(pick);
    };
    img.src = url;
  });
}
// The background: Peeg's plain grey, or rays in the colors of the cover, bursting from behind the middle of the window.
// Drawn once per song into a small picture; turning and fading it then costs next to nothing.
const SIZE = 1100, RAYS = 26;
let front = 0;
function burst(colors, seed) {
  const all = $('#bg').children, c = all[front = 1 - front], g = c.getContext('2d'), mid = SIZE / 2;
  c.width = c.height = SIZE;
  let n = 7; for (const ch of seed) n = Math.imul(n, 31) + ch.charCodeAt(0) >>> 0;
  const rnd = () => (n = Math.imul(n ^ n >>> 15, 2246822519) + 1 >>> 0) / 4294967296;
  const shade = ([a, b, l], light) => `hsl(${a.toFixed(0)} ${Math.min(86, b).toFixed(0)}% ${(light ? Math.max(38, Math.min(62, l * .7 + 24)) : Math.max(13, Math.min(27, l * .45))).toFixed(0)}%)`;
  const wide = Array.from({ length: RAYS }, () => .65 + rnd() * .7), sum = wide.reduce((a, b) => a + b);
  const cone = g.createConicGradient(rnd() * 6, mid, mid);
  let at = -wide[0] / sum / 2;      // the first ray lies across the seam, half at each end
  const first = shade(colors[0], true), stop = (x, col) => cone.addColorStop(Math.max(0, Math.min(1, x)), col);
  wide.forEach((w, i) => {          // bright rays in turn from the three colors, a dark one between each
    const to = at + w / sum, col = shade(colors[(i >> 1) % 3], i % 2 === 0), soft = (to - at) * .16;
    stop(at + soft, col); stop(to - soft, col);
    at = to;
  });
  stop(at + wide[0] / sum * .16, first); stop(1, first);
  g.fillStyle = cone; g.fillRect(0, 0, SIZE, SIZE);
  const fall = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
  const [a, b] = colors[0];
  fall.addColorStop(0, `hsl(${a.toFixed(0)} ${Math.min(90, b).toFixed(0)}% 72% / .75)`); fall.addColorStop(.16, `hsl(${a.toFixed(0)} ${Math.min(90, b).toFixed(0)}% 50% / .12)`);
  fall.addColorStop(.45, 'rgba(22, 22, 22, .05)'); fall.addColorStop(1, 'rgba(22, 22, 22, .72)');
  g.fillStyle = fall; g.fillRect(0, 0, SIZE, SIZE);
  c.classList.add('on'); all[1 - front].classList.remove('on');
}
export function paint(colors, seed = '') {
  const s = document.documentElement.style;
  document.body.classList.toggle('burst', !!colors);
  if (colors) burst(colors, seed); else for (const c of $('#bg').children) c.classList.remove('on');
  const [a, b] = colors?.[0] || [277, 84];                        // Peeg purple
  s.setProperty('--lit', `hsl(${a.toFixed(0)} ${Math.min(90, Math.max(b, 12)).toFixed(0)}% 74%)`);
}

// ------------------------------------------------------------ the wave: a seek bar that ripples while music plays
const waves = [];
export function wave(el, tall = 5) {
  const c = document.createElement('canvas'), w = { el, c, tall, amp: 0, hover: -1, drag: -1 };
  el.append(c); waves.push(w);
  el.setAttribute('role', 'slider'); el.setAttribute('aria-label', 'Position in the song'); el.tabIndex = 0;
  const at = e => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  el.addEventListener('pointerdown', e => { if (e.button) return; el.setPointerCapture(e.pointerId); w.drag = at(e); draw(w); });
  el.addEventListener('pointermove', e => { w.hover = at(e); if (w.drag >= 0) w.drag = w.hover; draw(w); });
  el.addEventListener('pointerleave', () => { w.hover = -1; draw(w); });
  el.addEventListener('pointerup', () => { if (w.drag >= 0) { seek(w.drag * P.duration); w.drag = -1; } });
  el.addEventListener('pointercancel', () => { w.drag = -1; });
  el.addEventListener('keydown', e => {
    const d = { ArrowLeft: -5000, ArrowRight: 5000 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); seek(position() + d); }
  });
  new ResizeObserver(() => draw(w)).observe(el);
}
function draw(w) {
  const W = w.el.clientWidth, H = w.el.clientHeight, k = devicePixelRatio;
  if (!W) return;
  if (w.c.width !== Math.round(W * k) || w.c.height !== Math.round(H * k)) { w.c.width = Math.round(W * k); w.c.height = Math.round(H * k); }
  const g = w.c.getContext('2d'), mid = H / 2, f = w.drag >= 0 ? w.drag : P.duration ? position() / P.duration : 0, x = 7 + f * (W - 14);
  const css = getComputedStyle(document.documentElement);
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, W, H);
  g.lineCap = 'round'; g.lineWidth = 3.500;
  g.strokeStyle = 'rgba(255,255,255,.16)';
  g.beginPath(); g.moveTo(x, mid); g.lineTo(W - 3, mid); g.stroke();
  if (w.hover >= 0 && w.hover > f) { g.strokeStyle = 'rgba(255,255,255,.28)'; g.beginPath(); g.moveTo(x, mid); g.lineTo(w.hover * W, mid); g.stroke(); }
  const grad = g.createLinearGradient(0, 0, Math.max(x, 1), 0);
  grad.addColorStop(0, css.getPropertyValue('--lit') || '#c08af0'); grad.addColorStop(1, '#ffcd05');
  g.strokeStyle = grad; g.beginPath();
  const t = performance.now() / 420, a = w.amp * w.tall;
  for (let i = 3; i <= x; i += 2) {
    const ease = Math.min(1, (x - i) / 26, (i - 3) / 18), y = mid + Math.sin(i / 9 - t) * a * ease;
    if (i === 3) g.moveTo(i, y); else g.lineTo(i, y);
  }
  g.stroke();
  g.fillStyle = '#ffcd05'; g.beginPath(); g.arc(x, mid, w.hover >= 0 || w.drag >= 0 ? 7 : 5, 0, 7); g.fill();
}
let lastFrame = 0, lastSecond = -1;
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden || now - lastFrame < 32) return;
  lastFrame = now;
  const goal = P.playing && moving() ? 1 : 0;
  for (const w of waves) {
    const was = w.amp;
    w.amp += (goal - w.amp) * .12; if (Math.abs(goal - w.amp) < .01) w.amp = goal;
    if (w.amp || was) draw(w);
  }
  const s = Math.floor(position() / 1000);
  if (s !== lastSecond) { lastSecond = s; clock(); }
}
export function clock() {
  const p = position();
  document.querySelectorAll('[data-now]').forEach(e => { e.textContent = time(p); });
  document.querySelectorAll('[data-len]').forEach(e => { e.textContent = time(P.duration); });
  waves.forEach(w => { w.el.setAttribute('aria-valuetext', `${time(p)} of ${time(P.duration)}`); draw(w); });
}
requestAnimationFrame(frame);

// ------------------------------------------------------------ Christmas, the same dates as Peeg Garage: from the day after Thanksgiving to New Year's
export function season(d = new Date()) {
  if (d.getMonth() !== 10) return d.getMonth() === 11;
  const first = new Date(d.getFullYear(), 10, 1).getDay();
  return d.getDate() > 22 + (4 - first + 7) % 7;
}
let flakes = null;
export function xmas() {
  const on = season() && settings.xmas, c = $('#snow');
  document.documentElement.toggleAttribute('data-xmas', on);
  if (!on || !moving()) { flakes = null; c.getContext('2d').clearRect(0, 0, c.width, c.height); return; }
  if (flakes) return;
  flakes = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), r: .8 + Math.random() * 2.200, v: .02 + Math.random() * .04, s: Math.random() * 7 }));
  let last = performance.now();
  (function fall(now) {
    if (!flakes) return;
    requestAnimationFrame(fall);
    if (document.hidden || now - last < 33) return;
    const dt = Math.min(.1, (now - last) / 1000); last = now;
    const W = c.width = innerWidth, H = c.height = innerHeight, g = c.getContext('2d');
    g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath();
    for (const f of flakes) {
      f.y += f.v * dt * 1.600; if (f.y > 1.020) { f.y = -.02; f.x = Math.random(); }
      const x = (f.x + Math.sin(now / 1800 + f.s) * .008) * W;
      g.moveTo(x + f.r, f.y * H); g.arc(x, f.y * H, f.r, 0, 7);
    }
    g.fill();
  })(last);
}
