// The player bar, the queue, the stage and the mini player: everything that shows the current song.
import { details, image, meta } from './data.js';
import { colorsOf, clock, paint } from './fx.js';
import { loadLyrics } from './lyrics.js';
import { dropFlow, flow, jumpFlow, moveFlow, moveQueued, onPlayer, P, playQueued, unqueue } from './player.js';
import { save, settings } from './store.js';
import { $, $$, h, icon } from './ui.js';
import { drawItems } from './side.js';
import { artistLinks, cover, slice } from './views.js';

const REPEAT = { off: 'Repeat is off', context: 'Repeating the list', track: 'Repeating this song' };
let painted = '';
function track() {
  const m = meta.get(P.uri);
  document.body.classList.toggle('idle', !P.uri);
  document.title = P.name ? `${P.name} · ${P.artist}` : 'Peegify';
  $$('[data-title]').forEach(e => { e.textContent = P.name || 'Nothing playing'; e.title = P.name; });
  $$('[data-artist]').forEach(e => { e.innerHTML = P.name ? artistLinks(m, P.artist) : 'Pick something, or roll the dice'; });
  $$('[data-art]').forEach(e => { const src = m?.image || '', size = +e.dataset.art; if (e.dataset.src !== src) { e.dataset.src = src; e.innerHTML = cover(src, size); } });
  const beat = m?.bpm ? 60 / m.bpm * (m.bpm > 140 ? 2 : 1) : 0;
  document.documentElement.style.setProperty('--beat', (beat || 1.500).toFixed(3) + 's');
  $('#chips').innerHTML = [m?.bpm && `${m.bpm} BPM`, m?.key && `Key of ${m.key.replace('m', ' minor')}`, m?.date && m.date.slice(0, 4), m?.plays && `${Number(m.plays).toLocaleString()} plays`].filter(Boolean).map(x => `<span>${h(x)}</span>`).join('');
  $('#stagealbum').innerHTML = m?.album ? `<a data-act="open" data-uri="${h(m.album.uri)}">${h(m.album.name)}</a>` : '';
  const src = settings.artColors ? m?.image || '' : '';
  if (src !== painted || !src) { painted = src; if (src) colorsOf(image(src, 64)).then(c => { if (painted === src) paint(c); }); else paint(null); }
  if ((settings.drawer === 'lyrics' || document.body.classList.contains('stage')) && (m || !P.uri)) loadLyrics();
  slice(true); drawItems(); clock();
}
export const repaint = () => { painted = '-'; track(); };
function state() {
  document.body.classList.toggle('playing', P.playing);
  $$('[data-act=toggle]').forEach(b => { if (b.dataset.on !== String(P.playing)) { b.dataset.on = P.playing; b.innerHTML = icon(P.playing ? 'pause' : 'play'); b.setAttribute('aria-label', P.playing ? 'Pause' : 'Play'); } });
  $$('[data-act=shuffletoggle]').forEach(b => { b.classList.toggle('on', P.shuffle); b.title = P.shuffle ? 'Shuffle is on' : 'Shuffle is off'; });
  $$('[data-act=repeat]').forEach(b => { b.classList.toggle('on', P.repeat !== 'off'); b.classList.toggle('one', P.repeat === 'track'); b.title = REPEAT[P.repeat]; });
  clock();
}
function volume() {
  $$('.volbar').forEach(v => { v.value = P.volume; v.style.setProperty('--v', P.volume + '%'); });
  const d = P.devices.find(x => x.is_active), away = d && !d.is_self;
  $('#devname').textContent = away ? d.name : ''; $('[data-act=devices]').classList.toggle('on', !!away);
}
const likedNow = () => $$('[data-act=like]').forEach(b => { b.classList.toggle('on', P.liked); b.title = P.liked ? 'In your Liked Songs' : 'Add to Liked Songs'; });

// ------------------------------------------------------------ queue
export function queue() {
  if (settings.drawer !== 'queue' || document.body.classList.contains('dragging')) return;
  const box = $('#drawerbody'), row = (t, what, i) => {
    const m = meta.get(t.uri);
    return `<div class="q" data-uri="${h(t.uri)}" data-name="${h(m?.name || t.name)}" data-q="${what}" data-i="${i}" draggable="true">${cover(m?.image, 64)}<span><b>${h(m?.name || t.name)}</b><small>${h(m ? m.artists.map(a => a.name).join(', ') : t.artist)}</small></span>${what === 'ctx' ? '' : `<button data-act="unqueue" aria-label="Remove">${icon('x')}</button>`}</div>`;       // Spotify does not let anyone change its own list
  };
  const first = P.next.map((t, i) => [t, i]).filter(([t]) => t.provider === 'queue');
  const later = flow.on ? flow.list.slice(flow.fed, flow.fed + 60).map((uri, i) => [{ uri, name: '…', artist: '' }, flow.fed + i]) : P.next.map((t, i) => [t, i]).filter(([t]) => t.provider !== 'queue');
  const m = meta.get(P.uri), top = box.scrollTop;
  box.innerHTML = !P.uri ? '<p class="none">Nothing is playing</p>' : `<div class="mp-h">Now</div><div class="q now">${cover(m?.image, 64)}<span><b>${h(P.name)}</b><small>${h(P.artist)}</small></span><i class="eq"><s></s><s></s><s></s></i></div>
    ${first.length ? '<div class="mp-h">Up next</div>' + first.map(([t, i]) => row(t, 'queue', i)).join('') : ''}
    ${later.length ? `<div class="mp-h">${P.context?.name ? 'Then, from ' + h(P.context.name) : 'Then'}</div>` + later.map(([t, i]) => row(t, flow.on ? 'flow' : 'ctx', i)).join('') : ''}`;
  box.scrollTop = top;
  if (flow.on) { const miss = later.map(x => x[0].uri).filter(u => !meta.has(u)); if (miss.length) details(miss).then(() => { if (miss.some(u => meta.has(u))) queue(); }); }
}
export function queueAct(el, what) {
  const q = el.closest('.q'), i = +q.dataset.i, f = q.dataset.q === 'flow';
  if (what === 'remove') { q.remove(); if (f) dropFlow(i); else unqueue(i); }
  else if (f) jumpFlow(i); else if (q.dataset.q === 'queue') playQueued(i);
}
export function startQueueDrag() {
  let from = null; const box = $('#drawerbody'), clear = () => $$('.q.drop', box).forEach(x => x.classList.remove('drop', 'under'));
  box.addEventListener('dragstart', e => { from = e.target.closest('.q[data-q]:not([data-q=ctx])'); });
  box.addEventListener('dragend', () => { from = null; clear(); });
  box.addEventListener('dragover', e => { const t = e.target.closest('.q[data-q]'); clear(); if (from && t && t !== from && t.dataset.q === from.dataset.q) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; const r = t.getBoundingClientRect(); t.classList.add('drop'); t.classList.toggle('under', e.clientY > r.top + r.height / 2); } });
  box.addEventListener('drop', e => {
    const t = e.target.closest('.q.drop'); if (!from || !t) return;
    e.preventDefault();
    const a = +from.dataset.i, line = +t.dataset.i + (t.classList.contains('under') ? 1 : 0), b = line > a ? line - 1 : line;      // it lands where the line is
    if (a === b) return;
    if (from.dataset.q === 'flow') { moveFlow(a, b); } else moveQueued(a, b);
  });
}
export function drawer(which) {
  save({ drawer: settings.drawer === which ? '' : which });
  drawDrawer();
}
export function drawDrawer() {
  const d = settings.drawer, box = $('#drawerbody');
  delete box.dataset.shows;
  document.body.classList.toggle('drawer', !!d);
  $$('[data-act=drawer]').forEach(b => b.classList.toggle('on', b.dataset.d === d));
  if (d === 'lyrics') { box.setAttribute('data-lyrics', ''); loadLyrics(); } else { box.removeAttribute('data-lyrics'); box.classList.remove('synced'); if (d) queue(); else box.innerHTML = ''; }
  requestAnimationFrame(() => slice(true));
}
export function stage(on = !document.body.classList.contains('stage')) {
  document.body.classList.toggle('stage', on);
  $('#stage').inert = !on;
  if (on) loadLyrics();
  clock();
}
export function startPanels() {
  onPlayer(what => ({ track() { track(); queue(); }, state, volume, liked: likedNow, queue }[what]?.()));
  track(); state(); volume(); drawDrawer();
}
