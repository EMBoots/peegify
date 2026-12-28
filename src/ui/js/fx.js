// The moving parts: colours from the cover, the wave under the song, snow in December.
import { onPlayer, P, position, seek } from './player.js';
import { settings } from './store.js';
import { $, time } from './ui.js';

const still = matchMedia('(prefers-reduced-motion: reduce)');
export const moving = () => settings.motion && !still.matches && !game;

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
// The background: Peeg's plain grey, or a glow in the colors of the cover, from the middle of the window out into that grey.
let front = 0;
function glow(colors) {
  const all = $('#bg').children, el = all[front = 1 - front];
  const at = ([a, b, l], low, high) => `hsl(${a.toFixed(0)} ${Math.min(86, b).toFixed(0)}% ${Math.max(low, Math.min(high, l)).toFixed(0)}%)`;
  el.style.background = `radial-gradient(circle farthest-side in oklab, ${at(colors[0], 40, 58)}, ${at(colors[1], 28, 44)} 36%, ${at(colors[2], 18, 30)} 66%, #161616)`;
  el.classList.add('on'); all[1 - front].classList.remove('on');
}
export function paint(colors) {
  const s = document.documentElement.style;
  document.body.classList.toggle('glow', !!colors);
  if (colors) glow(colors); else for (const c of $('#bg').children) c.classList.remove('on');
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
export function clock() {
  const p = position();
  document.querySelectorAll('[data-now]').forEach(e => { e.textContent = time(p); });
  document.querySelectorAll('[data-len]').forEach(e => { e.textContent = time(P.duration); });
  waves.forEach(w => { w.el.setAttribute('aria-valuetext', `${time(p)} of ${time(P.duration)}`); draw(w); });
}

// ------------------------------------------------------------ one clock for everything that moves
// Every change on the page makes the graphics card draw the window again, so all of it moves together, 30 times a second and not as often
// as the screen can. With nothing to move there is no clock, and while nobody can see the window (or during a game) nothing moves.
const FRAME = 1000 / 30;
let away = false, game = false, run = 0, timer = 0, last = 0, turn = 0, beat = 0;
export function rest(s) { away = s.away; game = s.game; document.documentElement.toggleAttribute('data-away', away); if (!away) clock(); wake(); }
export function wake() { run++; clearTimeout(timer); if (!away) next(0); }
function next(wait) {
  const mine = run, look = now => { if (mine !== run) return; if (now - last < FRAME - 2) requestAnimationFrame(look); else tick(now); };   // works out the same on a 60 and a 240 Hz screen
  timer = setTimeout(() => requestAnimationFrame(look), wait);
}
function tick(now) {
  const go = P.playing && moving(), since = now - last, is = document.body.classList;
  last = now; turn++;
  if (go) { beat += Math.min(.1, since / 1000); pose(is.contains('stage'), is.contains('mini')); }
  for (const w of waves) {
    const was = w.amp, goal = go ? 1 : 0;
    w.amp += (goal - w.amp) * .12; if (Math.abs(goal - w.amp) < .01) w.amp = goal;
    if ((w.amp || was) && (is.contains('stage') || !w.el.closest('#stage'))) draw(w);
  }
  if (flakes && !(turn % 2)) fall(now);
  const s = Math.floor(position() / 1000);
  if (s !== lastSecond) { lastSecond = s; clock(); }
  if (go || flakes || waves.some(w => w.amp)) next(Math.max(0, FRAME - 12 - (performance.now() - now)));
  else if (P.playing) next(1010 - position() % 1000);
}
let lastSecond = -1;
function pose(stage, mini) {
  if (!(turn % 4)) {                                             // the glow is slow and soft: this often is a pixel at a time
    const p = (1 - Math.cos(beat / 24 * Math.PI)) / 2, el = $('#bg .on');
    if (el) el.style.transform = `translate(${(6 * p - 3).toFixed(3)}vmax, ${(1.5 - 3 * p).toFixed(3)}vmax) scale(${(1 + .14 * p).toFixed(4)})`;
  }
  if (mini) return;
  const record = stage ? $('.record > span') : $('.p-art .cover');
  if (record) record.style.rotate = `${(beat * (stage ? 90 : 360 / 7) % 360).toFixed(2)}deg`;
  if (!stage) document.querySelectorAll('.eq s').forEach((e, i) => { e.style.transform = `scaleY(${(.625 + .375 * Math.sin(beat * [3.5, 4.8, 3.9][i % 3] + i % 3 * 2)).toFixed(2)})`; });
}
onPlayer(what => { if (what === 'state' || what === 'track') wake(); });

// ------------------------------------------------------------ Christmas, the same dates as Peeg Garage: from the day after Thanksgiving to New Year's
export function season(d = new Date()) {
  if (d.getMonth() !== 10) return d.getMonth() === 11;
  const first = new Date(d.getFullYear(), 10, 1).getDay();
  return d.getDate() > 22 + (4 - first + 7) % 7;
}
let flakes = null, fell = 0;
export function xmas() {
  const on = season() && settings.xmas, c = $('#snow');
  document.documentElement.toggleAttribute('data-xmas', on);
  if (!on || !moving()) { if (flakes) c.width = c.height = 0; flakes = null; return; }
  if (flakes) return;
  flakes = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), r: .8 + Math.random() * 2.200, v: .02 + Math.random() * .04, s: Math.random() * 7 }));
  wake();
}
function fall(now) {
  const dt = Math.min(.1, (now - fell) / 1000), c = $('#snow'), W = innerWidth, H = innerHeight, g = c.getContext('2d'); fell = now;
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } else g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath();
  for (const f of flakes) {
    f.y += f.v * dt * 1.600; if (f.y > 1.020) { f.y = -.02; f.x = Math.random(); }
    const x = (f.x + Math.sin(now / 1800 + f.s) * .008) * W;
    g.moveTo(x + f.r, f.y * H); g.arc(x, f.y * H, f.r, 0, 7);
  }
  g.fill();
}
