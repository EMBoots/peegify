// Dragging the borders: the library, the queue, and the columns of a song list. Double-click puts one back.
import { save, settings } from './store.js';
import { $, $$ } from './ui.js';
import { slice } from './views.js';

const AREAS = { side: { key: 'side_w', el: '#side', normal: 268, min: 190, max: 560, dir: 1 }, drawer: { key: 'drawer_w', el: '#drawer', normal: 310, min: 230, max: 720, dir: -1 } };
const MIDDLE = 330;                  // what the middle always keeps
export const COLS = { album: 60, bpm: 44, camelot: 46, plays: 46, dur: 46 };

function fit(which, w) {
  const a = AREAS[which], other = which === 'side' ? $('#drawer') : $('#side');
  const free = $('#main').clientWidth - 32 - MIDDLE - (other.offsetParent && getComputedStyle(other).visibility !== 'hidden' ? other.offsetWidth : 0);
  return Math.round(Math.max(a.min, Math.min(a.max, Math.max(a.min, free), w)));
}
export function layout() {           // also when the window changes size: a wide sidebar must not squeeze out the middle
  for (const k in AREAS) document.body.style.setProperty('--' + k, fit(k, settings[AREAS[k].key]) + 'px');
}
export function columns() {
  const v = $('#view').style;
  for (const c in COLS) { const w = settings.cols[c]; if (w) v.setProperty('--c-' + c, w + 'px'); else v.removeProperty('--c-' + c); }
}

function drag(e, move, done) {
  const el = e.target, from = e.clientX;
  el.setPointerCapture(e.pointerId); document.body.classList.add('sizing');
  const go = ev => move(ev.clientX - from), end = () => {
    el.removeEventListener('pointermove', go); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end);
    document.body.classList.remove('sizing'); done();
  };
  el.addEventListener('pointermove', go); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
export function startResize() {
  layout(); columns();
  addEventListener('resize', layout);
  $$('.split').forEach(s => {
    const which = s.dataset.split, a = AREAS[which];
    const set = w => { settings[a.key] = fit(which, w); layout(); s.setAttribute('aria-valuenow', settings[a.key]); };
    s.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); const w = $(a.el).offsetWidth; drag(e, d => set(w + d * a.dir), () => { save({}); slice(true); }); });
    s.addEventListener('dblclick', () => { set(a.normal); save({}); });
    s.addEventListener('keydown', e => { const d = { ArrowLeft: -16, ArrowRight: 16 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); set($(a.el).offsetWidth + d * a.dir); save({}); } });
  });
  // the border left of a column takes from one neighbor and gives to the other; the title takes whatever is left
  $('#view').addEventListener('pointerdown', e => {
    const g = e.target.closest('.grip'); if (!g || e.button) return;
    e.preventDefault(); e.stopPropagation();
    const right = g.dataset.col, heads = $$('.cols [data-s]').filter(b => b.offsetParent && b.dataset.s in COLS), i = heads.findIndex(b => b.dataset.s === right), left = heads[i - 1]?.dataset.s;
    const title = $('.cols [data-s=name]').offsetWidth, w = Object.fromEntries(heads.map(b => [b.dataset.s, b.offsetWidth]));
    drag(e, d => {
      const least = left ? COLS[left] - w[left] : 120 - title, most = w[right] - COLS[right];
      d = Math.max(Math.min(least, 0), Math.min(Math.max(most, 0), d));
      const cols = { ...settings.cols, [right]: Math.round(w[right] - d) };
      if (left) cols[left] = Math.round(w[left] + d);
      settings.cols = cols; columns();
    }, () => save({}));
  });
  $('#view').addEventListener('dblclick', e => { const g = e.target.closest('.grip'); if (g) { const cols = { ...settings.cols }; delete cols[g.dataset.col]; save({ cols }); columns(); } });
}
