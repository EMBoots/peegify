// Search, Spotlight style: Space, Ctrl+K or /. Your library answers at once, Spotify a moment later.
import { cliJson } from './bridge.js';
import { details, kind, library, meta } from './data.js';
import { stage } from './panels.js';
import { enqueue, playTrack } from './player.js';
import { $, $$, h, held, icon, toast } from './ui.js';
import { cover, open } from './views.js';

const TYPES = [['', 'All'], ['track', 'Songs'], ['album', 'Albums'], ['artist', 'Artists'], ['playlist', 'Playlists'], ['show', 'Podcasts'], ['episode', 'Episodes']];
const NAMES = { track: 'Song', album: 'Album', artist: 'Artist', playlist: 'Playlist', show: 'Podcast', episode: 'Episode', audiobook: 'Audiobook', liked: 'Playlist' };
let type = '', items = [], sel = 0, run = 0, timer = 0, back = null;

export const isOpen = () => !$('#spot').hidden;
// any window in the middle of the screen; one with a form does not close from a click next to it
export function box(html) {
  const el = $('#spot');
  if (el.hidden) back = document.activeElement;
  el.hidden = false; el.onpointerdown = null; el.innerHTML = html;
}
export function confirm(title, text, label, run) {
  box(`<form class="spot make" role="alertdialog" aria-label="${h(title)}"><h2>${h(title)}</h2><p>${h(text)}</p>
    <footer><span></span><button type="button" class="btn">Cancel</button><button class="btn bad">${h(label)}</button></footer></form>`);
  const el = $('#spot');
  $('.btn', el).onclick = hide; $('.btn', el).focus();
  $('form', el).onsubmit = e => { e.preventDefault(); hide(); run(); };
}
export function show(text) {
  const el = $('#spot');
  if (!$('#q')) {                                         // closed, or showing the list of shortcuts
    if (el.hidden) back = document.activeElement;
    el.hidden = false;
    el.innerHTML = `<div class="spot" role="dialog" aria-label="Search"><label>${icon('search')}<input id="q" placeholder="Songs, albums, artists, podcasts…" spellcheck="false" autocomplete="off"></label>
      <div class="chips">${TYPES.map(([t, n]) => `<button data-t="${t}">${n}</button>`).join('')}</div><div id="hits"></div>
      <footer><kbd>↵</kbd> open or play <kbd>Shift ↵</kbd> add to queue <kbd>Tab</kbd> next filter</footer></div>`;
    $('#q').addEventListener('input', ask);
    $('#q').addEventListener('keydown', keys);
    el.onpointerdown = e => { if (e.target === el) hide(); };
    $('.chips', el).onclick = e => { const b = e.target.closest('button'); if (b) { type = b.dataset.t; ask(); $('#q').focus(); } };
  }
  if (text !== undefined) $('#q').value = text;
  $('#q').focus(); $('#q').select();
  ask();
}
export function hide() { $('#spot').hidden = true; $('#spot').innerHTML = ''; run++; back?.focus?.({ preventScroll: true }); }

function ask() {
  $$('.chips button', $('#spot')).forEach(b => b.classList.toggle('on', b.dataset.t === type));
  clearTimeout(timer);
  const q = $('#q').value.trim().replace(/^-+/, ''), mine = ++run, lq = q.toLowerCase();
  const own = q ? library.items.filter(i => (!type || i.type === type) && i.name.toLowerCase().includes(lq))
    .sort((a, b) => b.name.toLowerCase().startsWith(lq) - a.name.toLowerCase().startsWith(lq)).slice(0, type ? 8 : 4) : [];
  draw([['In your library', own]], q, !!q);
  if (!q) return;
  timer = setTimeout(async () => {
    let r;
    try { r = await cliJson('search', q, '--limit', type ? 30 : 6, ...(type ? ['--type', type] : [])); }
    catch (e) { if (mine === run) toast(e.message, 'bad'); return; }
    if (mine !== run) return;
    const g = { artists: 'Artists', tracks: 'Songs', albums: 'Albums', playlists: 'Playlists', shows: 'Podcasts', episodes: 'Episodes' };
    const has = new Set(own.map(i => i.uri)), all = Object.keys(g).map(k => [g[k], (r[k] || []).filter(i => !has.has(i.uri))]);
    // the top hit is the first of the kind Spotify itself ranks first, unless your library has that very name
    const flat = all.flatMap(x => x[1]);
    const best = (r.categories_order || []).map(k => r[k]?.[0]).find(Boolean), exact = own[0]?.name.toLowerCase() === lq ? null : best && !has.has(best.uri) ? best : null;
    const groups = [...(exact && !type ? [['Top hit', [exact]]] : []), ['In your library', own], ...all.map(([n, l]) => [n, type ? l : l.filter(i => i !== exact)])];
    draw(groups, q, false);
    details(flat.filter(i => kind(i.uri) === 'track').map(i => i.uri)).then(() => { if (mine === run) draw(groups, q, false, true); });
  }, 200);
}
function draw(groups, q, busy, keep) {
  groups = groups.filter(g => g[1].length);
  items = groups.flatMap(g => g[1]);
  if (!keep) sel = 0;
  let n = 0;
  $('#hits').innerHTML = !q ? '<p class="none">Type to search. Your own library shows up first.</p>'
    : (groups.map(([name, l]) => `<div class="mp-h">${name}</div>` + l.map(i => {
      const m = meta.get(i.uri), k = kind(i.uri), by = (m?.artists || []).map(a => a.name).join(', ') || (i.artists || []).join(', ') || i.author || '';
      return `<div class="hit ${name === 'Top hit' ? 'top' : ''} ${n === sel ? 'on' : ''}" data-n="${n++}" data-uri="${h(i.uri)}" data-name="${h(i.name)}">${cover(m?.image || i.image, name === 'Top hit' ? 300 : 64, k === 'artist' ? 'round' : '')}<div><b>${h(i.name)}</b><small>${NAMES[k] || ''}${by && k !== 'artist' ? ' · ' + h(by) : ''}</small></div>${m?.bpm ? `<small>${m.bpm} BPM</small>` : ''}</div>`;
    }).join('')).join('') || (busy ? '' : `<p class="none">Nothing found for “${h(q)}”</p>`)) + (busy ? '<div class="wait small"><i></i><i></i><i></i></div>' : '');
  $$('.hit').forEach(e => {
    e.onpointermove = () => { if (sel !== +e.dataset.n) mark(+e.dataset.n); };
    e.onclick = ev => pick(+e.dataset.n, ev.shiftKey, held(ev));
    e.onauxclick = ev => { if (ev.button === 1) pick(+e.dataset.n, false, true); };
  });
}
function mark(i, scroll) {
  sel = (i + items.length) % items.length;
  $$('.hit').forEach(e => e.classList.toggle('on', +e.dataset.n === sel));
  if (scroll) $('.hit.on')?.scrollIntoView({ block: 'nearest' });
}
function pick(i, queue, tab) {
  const it = items[i]; if (!it) return;
  const song = ['track', 'episode'].includes(kind(it.uri));
  if (queue && song) { enqueue(it.uri, it.name); return; }
  hide();
  if (!song) stage(false);
  if (song) playTrack(it.uri); else open(it.uri, tab ? 'front' : false);
}
function keys(e) {
  if (e.key === ' ' && e.repeat && !e.target.value.trim()) e.preventDefault();      // still holding the Space that opened this
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) mark(sel + (e.key === 'ArrowDown' ? 1 : -1), true); }
  else if (e.key === 'Enter') { e.preventDefault(); pick(sel, e.shiftKey, held(e)); }
  else if (e.key === 'Tab') { e.preventDefault(); const i = TYPES.findIndex(t => t[0] === type); type = TYPES[(i + (e.shiftKey ? -1 : 1) + TYPES.length) % TYPES.length][0]; ask(); }
  else if (e.key === 'Escape') { e.preventDefault(); hide(); }
  e.stopPropagation();
}
