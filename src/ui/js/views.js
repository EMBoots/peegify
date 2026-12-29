// The middle of the window: tabs, home, lists, artists.
import { cli, cliJson } from './bridge.js';
import { detail, details, forget, image, inLibrary, isUser, kind, library, loadLibrary, meta, tracksOf } from './data.js';
import { discover } from './discover.js';
import { colorsOf } from './fx.js';
import { fit, home } from './home.js';
import { P, playList, playTrack } from './player.js';
import { liked, save, settings } from './store.js';
import { $, h, icon, mac, num, span, time, toast } from './ui.js';

const ROW = 54;
let tabs = [{ hist: [{ v: 'home' }], at: 0 }], active = 0, shown = 0;
export let list = null;      // the list on screen: { uri, name, info, all, rows, sort, dir, find, dupes }
const view = () => $('#view');
const route = (t = tabs[active]) => t.hist[t.at];

export const cover = (src, size, cls = '') => `<span class="cover ${cls}">${icon('disc')}${src ? `<img src="${h(image(src, size))}" alt="" loading="lazy" draggable="false">` : ''}</span>`;
export const artistLinks = (m, fallback = '') => m?.artists?.length
  ? m.artists.map(a => a.uri.startsWith('spotify:artist:') || isUser(a.uri) ? `<a data-act="open" data-uri="${h(a.uri)}">${h(a.name)}</a>` : h(a.name)).join(', ') : h(fallback);

// ------------------------------------------------------------ tabs
export function open(uri, newTab) {
  const r = ['home', 'discover'].includes(uri) ? { v: uri } : uri.startsWith('library:') ? { v: 'library', kind: uri.slice(8) } : { v: isUser(uri) ? 'person' : kind(uri) === 'artist' ? 'artist' : 'list', uri };
  if (['track', 'episode'].includes(kind(uri))) { playTrack(uri); return; }
  keepScroll();
  if (newTab) { tabs.splice(active + 1, 0, { hist: [r], at: 0 }); if (newTab === 'front') active++; else { drawTabs(); return; } }
  else {
    const t = tabs[active], now = route(t);
    if (now.v === r.v && now.uri === r.uri && now.kind === r.kind) { view().scrollTo({ top: 0, behavior: 'smooth' }); return; }
    t.hist = [...t.hist.slice(0, t.at + 1), r]; t.at++;
  }
  render();
}
export const keepScroll = () => { route().top = view().scrollTop; };
export function go(d) { const t = tabs[active]; if (!t.hist[t.at + d]) return false; keepScroll(); t.at += d; render(); return true; }
export function pickTab(i) { if (i === active || !tabs[i]) return; keepScroll(); active = i; render(); }
export function closeTab(i = active) {
  if (tabs.length === 1) { open('home'); return; }
  tabs.splice(i, 1);
  if (i < active || active >= tabs.length) active--;
  render();
}
export function moveTab(from, to) {
  const now = tabs[active];
  tabs.splice(to, 0, ...tabs.splice(from, 1));
  active = tabs.indexOf(now);
  drawTabs();
}
export const shiftTab = d => { const to = active + d; if (tabs[to]) moveTab(active, to); };
export const newTab = () => open('home', 'front');
export const nextTab = d => pickTab((active + d + tabs.length) % tabs.length);

const LIB = { playlist: 'Playlists', album: 'Albums', artist: 'Artists', show: 'Podcasts' };
const titleOf = r => r.v === 'home' ? 'Home' : r.v === 'discover' ? 'New to you' : r.v === 'library' ? LIB[r.kind] : r.name || meta.get(r.uri)?.name || library.items.find(i => i.uri === r.uri)?.name || (kind(r.uri) === 'liked' ? 'Liked Songs' : '…');
export function drawTabs() {
  if ($('#tabs').classList.contains('moving')) return;          // you are holding one
  $('#tabs').innerHTML = tabs.map((t, i) => {
    const r = route(t), m = meta.get(r.uri);
    const pic = r.v === 'home' ? icon('home') : r.v === 'discover' ? icon('compass') : r.v === 'library' ? icon('disc') : cover(m?.image, 64, ['artist', 'person'].includes(r.v) ? 'round' : '');
    return `<div class="tab ${i === active ? 'on' : ''}" data-act="tab" data-i="${i}" role="tab" aria-selected="${i === active}" title="${h(titleOf(r))}">${pic}<span>${h(titleOf(r))}</span><button data-act="closetab" data-i="${i}" aria-label="Close tab">${icon('x')}</button></div>`;
  }).join('') + `<button class="ib" data-act="newtab" title="New tab (${mac ? '⌘T' : 'Ctrl+T'})" aria-label="New tab">${icon('plus')}</button>`;
  const t = tabs[active];
  $('#back').disabled = !t.at; $('#fwd').disabled = t.at >= t.hist.length - 1;
  $('#tabs .on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export async function render() {
  const mine = ++shown, r = route(), el = view();
  list = null;
  drawTabs();
  el.className = 'area v-' + r.v;
  el.style.removeProperty('--tint');
  document.dispatchEvent(new Event('route'));
  try {
    if (r.v === 'home') home(el);
    else if (r.v === 'discover') discover(el);
    else if (r.v === 'library') grid(el, r.kind);
    else if (r.v === 'artist') await artist(el, r, () => mine === shown);
    else if (r.v === 'person') await person(el, r, () => mine === shown);
    else await listView(el, r, () => mine === shown);
  } catch (e) {
    if (mine === shown) el.innerHTML = `<div class="sorry"><h2>That did not load</h2><p>${h(e.message)}</p><button class="btn" data-act="reload">Try again</button></div>`;
  }
  if (mine === shown) { drawTabs(); el.scrollTop = r.top || 0; fade(); slice(); if (r.v === 'home') fit(); }
}
export const fade = () => view().style.setProperty('--fade', Math.max(0, 1 - view().scrollTop / 420).toFixed(2));
export const currentUri = () => route().uri || '';

// ------------------------------------------------------------ cards
const LABEL = { playlist: 'Playlist', album: 'Album', artist: 'Artist', show: 'Podcast', liked: 'Playlist', audiobook: 'Audiobook' };
export function card(i) {
  const m = meta.get(i.uri), k = kind(i.uri), by = k === 'album' ? (m?.artists || []).map(a => a.name).join(', ') || (i.artists || []).join(', ') : '';
  return `<div class="card" data-act="open" data-uri="${h(i.uri)}" data-name="${h(i.name)}" tabindex="0" role="link">
    <div class="art">${cover(m?.image || i.image, 300, k === 'artist' ? 'round' : '')}${k === 'artist' ? '' : `<button class="pop" data-act="playuri" data-uri="${h(i.uri)}" data-name="${h(i.name)}" aria-label="Play ${h(i.name)}">${icon('play')}</button>`}</div>
    <b>${h(i.name)}</b><small>${h(by || i.author || LABEL[k] || '')}</small></div>`;
}
const shelf = (title, items, more = '', all = title === 'Albums and singles') => items.length ? `<section class="shelf"><h2>${h(title)}${more}</h2><div class="cards ${all ? '' : 'one'}">${items.map(card).join('')}</div></section>` : '';

// ------------------------------------------------------------ home
export { liked };
function grid(el, k) {
  const items = library.items.filter(i => i.type === k);
  el.innerHTML = `<section class="shelf"><h1>${LIB[k]} <small>${items.length}</small></h1><div class="cards">${items.map(card).join('')}</div></section>`;
}

// ------------------------------------------------------------ artist
async function artist(el, r, still) {
  el.innerHTML = '<div class="wait"><i></i><i></i><i></i></div>';
  const m = await detail(r.uri);
  if (!m) throw new Error('Spotify does not know this artist');
  const by = `artist:"${m.name.replace(/"/g, '')}"`;
  const [songs, albums, about] = await Promise.all([
    cliJson('search', by, '--type', 'track', '--limit', 40), cliJson('search', by, '--type', 'album', '--limit', 50), cliJson('search', m.name, '--type', 'playlist', '--limit', 8)]);
  if (!still()) return;
  const mine = x => x.artists.some(a => a.toLowerCase() === m.name.toLowerCase());
  const tracks = songs.tracks.filter(mine), albs = albums.albums.filter(mine);
  await details([...tracks.map(t => t.uri), ...albs.map(a => a.uri)]);
  if (!still()) return;
  tracks.sort((a, b) => (meta.get(b.uri)?.plays || 0) - (meta.get(a.uri)?.plays || 0));
  albs.sort((a, b) => (meta.get(b.uri)?.date || '').localeCompare(meta.get(a.uri)?.date || '', undefined, { numeric: true }));
  tint(el, m.image);
  list = { uri: r.uri, name: m.name, info: {}, all: tracks.slice(0, 10).map(t => ({ uri: t.uri, name: t.name, artist: t.artists.join(', '), album: '' })) };
  list.rows = list.all;
  const has = inLibrary(r.uri);
  el.innerHTML = `<header class="head">${cover(m.image, 640, 'round huge')}<div><small>Artist</small><h1>${h(m.name)}</h1>
      <p class="facts">${[m.listeners && num(m.listeners) + ' monthly listeners', h(m.genres.split(/[,|]/).slice(0, 3).join(', '))].filter(Boolean).join(' · ')}</p>
      <p class="desc">${h(m.desc)}</p></div></header>
    <div class="tools"><button class="btn go" data-act="play">${icon('play')}Play</button>${shuffleSwitch()}
      <button class="btn" data-act="save" data-uri="${h(r.uri)}">${icon(has ? 'check' : 'plus')}${has ? 'Following' : 'Follow'}</button></div>
    ${list.all.length ? '<h2 class="lone">Most played</h2><div class="rows" id="rows"></div>' : ''}
    ${shelf('Albums and singles', albs)}${shelf('Playlists', about.playlists.filter(p => p.name))}`;
}
const shuffleSwitch = () => `<button class="btn ${P.shuffle ? 'on' : ''}" data-act="shuffletoggle" aria-pressed="${P.shuffle}" title="Shuffle is ${P.shuffle ? 'on' : 'off'}">${icon('shuffle')}Shuffle</button>`;
// ------------------------------------------------------------ the people who make playlists
// Spotify hands Peegify a name and a picture, but no list of their playlists. So this shows the ones in your library and the ones
// its search finds, and the whole profile is one click away in Spotify's own window.
async function person(el, r, still) {
  el.innerHTML = '<div class="wait"><i></i><i></i><i></i></div>';
  const m = await detail(r.uri);
  if (!m) throw new Error('Spotify does not know this profile');
  if (!still()) return;
  const me = r.uri === 'spotify:user:' + settings.user?.username, theirs = p => p.name && meta.get(p.uri)?.artists?.[0]?.uri === r.uri;
  const own = library.items.filter(i => i.type === 'playlist' && theirs(i));
  tint(el, m.image);
  el.innerHTML = `<header class="head">${cover(m.image, 640, 'round huge')}<div><small>Profile</small><h1>${h(m.name)}</h1>
      <p class="facts">${own.length} ${own.length === 1 ? 'playlist' : 'playlists'} in your library</p></div></header>
    <div class="tools"><button class="btn" data-act="profile" data-uri="${h(r.uri)}">${icon('max')}Full profile in Spotify</button></div>
    ${shelf(me ? 'Your playlists' : 'In your library', own, '', true)}<div id="more"></div>`;
  if (me) return;
  const found = await cliJson('search', m.name, '--type', 'playlist', '--limit', 50).then(async s => { await details(s.playlists.map(p => p.uri)); return s.playlists.filter(p => theirs(p) && !inLibrary(p.uri)); }).catch(() => []);
  if (still()) $('#more', el).innerHTML = shelf('More by ' + m.name, found, '', true);
}
async function tint(el, src) {
  const c = src && await colorsOf(image(src, 64));
  if (c && el.isConnected) el.style.setProperty('--tint', `hsl(${c[0][0]} ${Math.min(70, c[0][1])}% 34%)`);
}

// ------------------------------------------------------------ playlists, albums, podcasts
async function listView(el, r, still) {
  el.innerHTML = '<div class="wait"><i></i><i></i><i></i></div>';
  const [info, m] = await Promise.all([tracksOf(r.uri), detail(r.uri)]);
  if (!still()) return;
  r.name = info.name;
  list = { uri: r.uri, name: info.name, info, m, all: info.tracks, rows: info.tracks, sort: '', dir: 1, find: '', dupes: false };
  tint(el, m?.image);
  const k = kind(r.uri), has = inLibrary(r.uri), pod = k === 'show';
  el.innerHTML = `<header class="head">${cover(m?.image, 640, 'huge')}<div><small>${LABEL[k] || ''}</small><h1>${h(info.name)}</h1>
      <p class="desc">${h(info.description || m?.desc || '')}</p>
      <p class="facts"><span>${artistLinks(k === 'album' || pod ? m : { artists: m?.artists?.slice(0, 1) })}</span><span id="facts"></span></p></div></header>
    <div class="tools"><button class="btn go" data-act="play">${icon('play')}Play</button>${shuffleSwitch()}
      ${pod ? '' : `<button class="btn" data-act="mix" title="Plays these songs in an order where tempo and key flow from one to the next">${icon('mix')}Smooth mix</button>`}
      ${k === 'liked' || info.is_owned ? '' : `<button class="btn" data-act="save" data-uri="${h(r.uri)}">${icon(has ? 'check' : 'plus')}${has ? 'Saved' : 'Save'}</button>`}
      <button class="btn sq" data-act="listmenu" aria-label="More">${icon('more')}</button>
      <label class="find">${icon('search')}<input id="find" placeholder="Filter ${info.tracks.length} ${pod ? 'episodes' : 'songs'}" spellcheck="false"></label></div>
    <div class="cols ${pod ? 'pod' : ''}">${[['', '#', 'n'], ['name', 'Title', ''], ['album', 'Album', 'c-album'], ['bpm', 'BPM', 'c-bpm'], ['camelot', 'Key', 'c-key'], ['plays', 'Plays', 'c-plays'], ['dur', 'Length', 'c-dur']]
    .map(([s, t, c]) => `<button class="${c}" data-act="sort" data-s="${s}">${t}${s && s !== 'name' && !pod ? `<i class="grip" data-col="${s}" title="Drag to resize, double-click to reset"></i>` : ''}</button>`).join('')}<span></span></div>
    <div class="rows ${pod ? 'pod' : ''}" id="rows"></div>${info.tracks.length ? '' : '<p class="none">Nothing in here yet. Drag songs onto it in the sidebar.</p>'}`;
  $('#find').addEventListener('input', e => { list.find = e.target.value; arrange(); });
  const mine = list;
  let due = 0;
  const soon = () => { if (list === mine && !due) due = setTimeout(() => { due = 0; if (list === mine) { facts(); slice(true); } }, 120); };
  details(info.tracks.map(t => t.uri), soon).then(() => { if (list === mine) { if (list.sort) arrange(); soon(); } });
  facts();
}
function facts() {
  const el = $('#facts'); if (!el || !list) return;
  const ms = list.all.map(t => meta.get(t.uri)).filter(Boolean), len = ms.reduce((s, m) => s + m.dur, 0), b = ms.filter(m => m.bpm);
  const full = ms.length === list.all.length;
  el.textContent = [list.m?.date && kind(list.uri) === 'album' ? list.m.date.slice(0, 4) : '', `${list.all.length} ${kind(list.uri) === 'show' ? 'episode' : 'song'}${list.all.length === 1 ? '' : 's'}`, full && len ? span(len) : '', full && b.length ? `around ${Math.round(b.reduce((s, m) => s + m.bpm, 0) / b.length)} BPM` : '']
    .filter(Boolean).join(' · ');
  if (el.previousElementSibling?.textContent) el.textContent = ' · ' + el.textContent;
}
const same = t => (t.name.replace(/\s*[-(（[].*$/, '') || t.name).toLowerCase().trim() + '|' + t.artist.split(',')[0].toLowerCase();
export function arrange() {
  const q = list.find.trim().toLowerCase();
  let rows = list.all.filter(t => !q || (t.name + ' ' + t.artist + ' ' + t.album).toLowerCase().includes(q));
  if (list.dupes) {
    const n = {}; rows.forEach(t => { (n[same(t)] ||= []).push(t); });
    rows = Object.values(n).filter(g => g.length > 1).flat();
  }
  if (list.sort) {
    const s = list.sort, val = t => s === 'name' || s === 'album' ? t[s].toLowerCase() : s === 'camelot' ? camelot(meta.get(t.uri)?.camelot)?.v ?? '' : meta.get(t.uri)?.[s] || '';
    // songs without a value stay at the end, whichever way it is sorted
    rows = rows.map(t => [val(t), t]).sort((a, b) => a[0] === '' || b[0] === '' ? (a[0] === '') - (b[0] === '') : (typeof a[0] === 'string' ? a[0].localeCompare(b[0]) : a[0] - b[0]) * list.dir).map(x => x[1]);
  }
  list.rows = rows;
  document.querySelectorAll('.cols button').forEach(b => { b.classList.toggle('up', !!list.sort && b.dataset.s === list.sort && list.dir > 0); b.classList.toggle('down', !!list.sort && b.dataset.s === list.sort && list.dir < 0); });
  slice(true);
}
export function sortBy(s) {
  if (!s) { list.sort = ''; list.dir = 1; }
  else if (list.sort !== s) { list.sort = s; list.dir = s === 'plays' ? -1 : 1; }
  else if (list.dir === (s === 'plays' ? -1 : 1)) list.dir *= -1;
  else { list.sort = ''; list.dir = 1; }
  arrange();
}

// only the rows you can see exist; that keeps a list of thousands smooth
let drawn = '';
export function slice(force) {
  const box = $('#rows'); if (!box || !list || (force && document.body.classList.contains('dragging'))) return;     // a song being dragged must stay in the page
  const v = view(), top = box.offsetTop, from = Math.max(0, Math.floor((v.scrollTop - top) / ROW) - 6), to = Math.min(list.rows.length, Math.ceil((v.scrollTop + v.clientHeight - top) / ROW) + 6);
  const key = from + '-' + to;
  if (!force && key === drawn && box.childElementCount) return;
  drawn = key;
  box.style.height = list.rows.length * ROW + 'px';
  box.innerHTML = list.rows.slice(from, to).map((t, k) => {
    const i = from + k, m = meta.get(t.uri), now = t.uri === P.uri;
    return `<div class="row ${now ? 'now' : ''} ${list.sel === t.uri + i ? 'sel' : ''}" style="transform:translateY(${i * ROW}px)" data-i="${i}" data-uri="${h(t.uri)}" data-name="${h(t.name)}" draggable="true">
      <button class="n" data-act="row" data-i="${i}" aria-label="Play ${h(t.name)}"><i>${i + 1}</i>${icon('play')}<span class="eq"><s></s><s></s><s></s></span></button>
      <div class="t">${cover(m?.image, 64)}<div><b>${h(t.name)}${m?.explicit ? '<em title="Explicit">E</em>' : ''}</b><small>${artistLinks(m, t.artist)}</small></div></div>
      <div class="c-album">${m?.album && t.album ? `<a data-act="open" data-uri="${h(m.album.uri)}">${h(t.album)}</a>` : h(t.album)}</div>
      <div class="c-bpm">${m?.bpm || ''}</div><div class="c-key">${m?.camelot ? `<span class="key" style="--k:${camelot(m.camelot)?.hue ?? 0}" title="Camelot ${h(m.camelot)}">${h(m.key)}</span>` : ''}</div>
      <div class="c-plays">${m?.plays ? num(m.plays) : ''}</div><div class="c-dur">${m?.dur ? time(m.dur) : ''}</div>
      <button class="more" data-act="rowmenu" aria-label="More">${icon('more')}</button></div>`;
  }).join('');
}

// ------------------------------------------------------------ smooth mix
export function camelot(c) {
  const x = /^(\d+)([AB])$/.exec(c || ''); if (!x) return null;
  return { n: +x[1], m: x[2], v: +x[1] * 2 + (x[2] === 'B' ? 1 : 0), hue: (+x[1] - 1) * 30 };
}
export function smooth(uris) {
  const left = uris.map(u => ({ u, b: meta.get(u)?.bpm || 0, k: camelot(meta.get(u)?.camelot), a: meta.get(u)?.artists?.[0]?.name })), out = [];
  const gap = (x, y) => {
    let k = 3; if (x.k && y.k) { const d = Math.abs(x.k.n - y.k.n); k = Math.min(d, 12 - d) + (x.k.m !== y.k.m ? 1 : 0); }
    const t = x.b && y.b ? Math.min(Math.abs(x.b - y.b), Math.abs(x.b - y.b * 2), Math.abs(x.b * 2 - y.b)) : 15;    // double time still lines up
    return k * 5 + t + (x.a && x.a === y.a ? 6 : 0);
  };
  let now = left.splice(Math.floor(Math.random() * left.length), 1)[0];
  while (now) {
    out.push(now.u);
    let best = -1, low = Infinity;
    for (let i = 0; i < left.length; i++) { const g = gap(now, left[i]); if (g < low) { low = g; best = i; } }
    now = best < 0 ? null : left.splice(best, 1)[0];
  }
  return out;
}
export async function playSmooth(uris, ctx) {
  if (uris.some(u => !meta.has(u))) toast('Checking tempo and key…');
  await details(uris);
  playList(smooth(uris), 0, { uri: ctx.uri, name: ctx.name + ', smooth', plain: ctx.name }, { shuffle: false });
}

// ------------------------------------------------------------ list actions
export const ctx = () => ({ uri: list.uri, name: list.name });
export function playShown(i) {
  playList(list.rows.map(t => t.uri), i, ctx());
}
export async function removeRow(i) {
  const t = list.rows[i], l = list;
  // Spotify leaves out songs it no longer has and numbers the rest as if they were not there. Then a position can point at the wrong song.
  const real = await tracksOf(l.uri);
  if (real.track_count !== real.tracks.length) throw new Error('This playlist has songs Spotify hides, so Peegify cannot safely tell which one to remove. Remove it in the Spotify window.');
  if (real.tracks[t.pos]?.uri !== t.uri) { render(); throw new Error('This playlist changed in the meantime. Try again.'); }
  await cli('playlist', 'remove', l.uri, '--positions', t.pos);
  l.all = l.all.filter(x => x !== t); l.all.forEach(x => { if (x.pos > t.pos) x.pos--; });
  if (list === l) { arrange(); facts(); }
  toast(`Removed ${t.name}`, '', { label: 'Undo', run: async () => {
    try { await cli('playlist', 'add', l.uri, t.uri, '--position', t.pos); if (list === l) render(); } catch (e) { toast(e.message, 'bad'); }
  } });
}
async function libraryChanged() { await loadLibrary(); document.dispatchEvent(new Event('library')); }
export async function toggleSaved(uri) {
  const has = inLibrary(uri);
  await cli('library', has ? 'remove' : 'add', uri);
  await libraryChanged();
  toast(has ? 'Removed from your library' : 'Added to your library', '', has ? { label: 'Undo', run: () => toggleSaved(uri).catch(e => toast(e.message, 'bad')) } : null);
  keepScroll(); render();
}
// Spotify deletes a playlist of your own by taking it out of your library. Adding it again brings it back, songs and all.
export async function deletePlaylist(uri, name) {
  const recent = settings.recent, at = library.tree.findIndex(i => i.uri === uri);
  const folder = library.tree.slice(0, Math.max(at, 0)).reverse().find(i => i.type === 'folder' && i.depth === library.tree[at].depth - 1);
  await cli('library', 'remove', uri);
  await libraryChanged();
  save({ recent: recent.filter(x => x.uri !== uri) });
  leaveBehind(uri);
  toast(`Deleted “${name}”`, '', { label: 'Undo', run: async () => {
    try { await cli('library', 'add', uri); if (folder) await cli('folder', 'move', uri, '--to', folder.uri).catch(() => {}); await libraryChanged(); save({ recent }); toast(`“${name}” is back`); keepScroll(); render(); } catch (e) { toast(e.message, 'bad'); }
  } });
}
// no tab goes back to something that is gone
function leaveBehind(uri) {
  if (currentUri() !== uri) keepScroll();
  for (const t of tabs) {
    const before = t.hist.slice(0, t.at + 1).filter(r => r.uri !== uri), after = t.hist.slice(t.at + 1).filter(r => r.uri !== uri);
    if (!before.length) before.push({ v: 'home' });
    t.hist = [...before, ...after]; t.at = before.length - 1;
  }
  render();
}
export async function rename(uri, name) { await cli('playlist', 'update', uri, '--name', name); forget(uri); await libraryChanged(); render(); }
