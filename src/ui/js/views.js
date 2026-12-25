// The middle of the window: tabs, home, lists, artists.
import { cli, cliJson } from './bridge.js';
import { detail, details, enrich, forget, image, inLibrary, kind, library, loadLibrary, meta, tracksOf } from './data.js';
import { colorsOf } from './fx.js';
import { P, playList, playTrack } from './player.js';
import { settings } from './store.js';
import { artistAlbums } from './web.js';
import { $, h, icon, num, span, time, toast } from './ui.js';

const ROW = 54;
let tabs = [{ hist: [{ v: 'home' }], at: 0 }], active = 0, shown = 0;
export let list = null;      // the list on screen: { uri, name, info, all, rows, sort, dir, find, dupes }
const view = () => $('#view');
const route = (t = tabs[active]) => t.hist[t.at];

export const cover = (src, size, cls = '') => `<span class="cover ${cls}">${icon('disc')}${src ? `<img src="${h(image(src, size))}" alt="" loading="lazy" draggable="false">` : ''}</span>`;
export const artistLinks = (m, fallback = '') => m?.artists?.length
  ? m.artists.map(a => a.uri.startsWith('spotify:artist:') ? `<a data-act="open" data-uri="${h(a.uri)}">${h(a.name)}</a>` : h(a.name)).join(', ') : h(fallback);

// ------------------------------------------------------------ tabs
export function open(uri, newTab) {
  const r = uri === 'home' ? { v: 'home' } : uri.startsWith('library:') ? { v: 'library', kind: uri.slice(8) } : { v: kind(uri) === 'artist' ? 'artist' : 'list', uri };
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
export function go(d) { const t = tabs[active]; if (!t.hist[t.at + d]) return; keepScroll(); t.at += d; render(); }
export function pickTab(i) { if (i === active || !tabs[i]) return; keepScroll(); active = i; render(); }
export function closeTab(i = active) {
  if (tabs.length === 1) { open('home'); return; }
  tabs.splice(i, 1);
  if (i < active || active >= tabs.length) active--;
  render();
}
export const newTab = () => open('home', 'front');
export const nextTab = d => pickTab((active + d + tabs.length) % tabs.length);

const LIB = { playlist: 'Playlists', album: 'Albums', artist: 'Artists', show: 'Podcasts' };
const titleOf = r => r.v === 'home' ? 'Home' : r.v === 'library' ? LIB[r.kind] : r.name || meta.get(r.uri)?.name || library.items.find(i => i.uri === r.uri)?.name || (kind(r.uri) === 'liked' ? 'Liked Songs' : '…');
export function drawTabs() {
  $('#tabs').innerHTML = tabs.map((t, i) => {
    const r = route(t), m = meta.get(r.uri);
    const pic = r.v === 'home' ? icon('home') : r.v === 'library' ? icon('disc') : cover(m?.image, 64, kind(r.uri) === 'artist' ? 'round' : '');
    return `<div class="tab ${i === active ? 'on' : ''}" data-act="tab" data-i="${i}" role="tab" aria-selected="${i === active}" title="${h(titleOf(r))}">${pic}<span>${h(titleOf(r))}</span><button data-act="closetab" data-i="${i}" aria-label="Close tab">${icon('x')}</button></div>`;
  }).join('') + `<button class="ib" data-act="newtab" title="New tab (Ctrl+T)" aria-label="New tab">${icon('plus')}</button>`;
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
    else if (r.v === 'library') grid(el, r.kind);
    else if (r.v === 'artist') await artist(el, r, () => mine === shown);
    else await listView(el, r, () => mine === shown);
  } catch (e) {
    if (mine === shown) el.innerHTML = `<div class="sorry"><h2>That did not load</h2><p>${h(e.message)}</p><button class="btn" data-act="reload">Try again</button></div>`;
  }
  if (mine === shown) { drawTabs(); el.scrollTop = r.top || 0; fade(); slice(); }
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
const shelf = (title, items, more = '') => items.length ? `<section class="shelf"><h2>${h(title)}${more}</h2><div class="cards ${title === 'Albums and singles' ? '' : 'one'}">${items.map(card).join('')}</div></section>` : '';

// ------------------------------------------------------------ home
const likedUri = () => settings.user ? `spotify:user:${settings.user.username}:collection` : '';
export const liked = () => ({ uri: likedUri(), name: 'Liked Songs' });
function daily(items, n, salt) {       // the same pick all day, a new one tomorrow
  let s = Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5) * 7919 + salt;
  const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 1 >>> 0) / 4294967296), a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}
function hello() {
  const d = new Date(), t = d.getHours();
  if (d.getMonth() === 11 && d.getDate() === 25) return 'Merry Christmas';
  if (d.getMonth() === 0 && d.getDate() === 1) return 'Happy New Year';
  return t < 5 ? 'Still up' : t < 12 ? 'Morning' : t < 18 ? 'Afternoon' : 'Evening';
}
function home(el) {
  const of = t => library.items.filter(i => i.type === t);
  const recent = settings.recent.filter(r => r.uri !== likedUri()), rest = library.items.filter(i => i.type === 'playlist' && !recent.some(r => r.uri === i.uri));
  const jump = [...recent, ...rest].slice(0, 8);
  el.innerHTML = `<div class="hero"><h1>${hello()}${settings.user ? `, <em>${h(settings.user.display_name)}</em>` : ''}</h1>
      <div class="hero-row">
        <button class="big a" data-act="shuffleliked">${icon('heart')}<span><b>Shuffle Liked Songs</b><small>A real shuffle, not Spotify's</small></span></button>
        <button class="big b" data-act="mixliked">${icon('mix')}<span><b>Smooth ride</b><small>Liked Songs, matched by tempo and key</small></span></button>
        <button class="big c" data-act="dice">${icon('dice')}<span><b>Roll the dice</b><small>Something from your library</small></span></button>
      </div><div id="dice"></div></div>
    ${library.ready ? '' : '<div class="wait"><i></i><i></i><i></i></div>'}
    ${shelf('Jump back in', jump)}
    ${shelf('Dust these off', daily(of('album'), 8, 1))}
    ${shelf('Your artists', daily(of('artist'), 8, 2))}
    ${shelf('Playlists you may have forgotten', daily(of('playlist').slice(20), 8, 3))}`;
}
let rolling = false;
export function roll() {
  const pool = library.items.filter(i => ['album', 'playlist'].includes(i.type) && meta.get(i.uri)?.image), box = $('#dice');
  if (!pool.length || !box || rolling) return;
  rolling = true;
  const pick = () => pool[Math.floor(Math.random() * pool.length)];
  let n = 0, wait = 60;
  (function step() {
    if (!box.isConnected) { rolling = false; return; }
    const i = pick(), m = meta.get(i.uri), done = ++n > 13;
    box.innerHTML = `<div class="rolled ${done ? 'landed' : ''}">${cover(m.image, 300)}<div><small>${done ? 'You rolled' : 'Rolling…'}</small><b>${h(i.name)}</b><small>${h(i.type === 'album' ? m.artists.map(a => a.name).join(', ') : m.desc || 'Playlist')}</small>
      ${done ? `<p><button class="btn go" data-act="playuri" data-uri="${h(i.uri)}" data-name="${h(i.name)}">${icon('play')}Play it</button><button class="btn" data-act="open" data-uri="${h(i.uri)}">Open</button><button class="btn" data-act="dice">Roll again</button></p>` : ''}</div></div>`;
    if (done) { rolling = false; return; }
    setTimeout(step, wait *= 1.180);
  })();
}

function grid(el, k) {
  const items = library.items.filter(i => i.type === k);
  el.innerHTML = `<section class="shelf"><h1>${LIB[k]} <small>${items.length}</small></h1><div class="cards">${items.map(card).join('')}</div></section>`;
}

// ------------------------------------------------------------ artist
async function artist(el, r, still) {
  el.innerHTML = '<div class="wait"><i></i><i></i><i></i></div>';
  const m = await detail(r.uri);
  if (!m) throw new Error('Spotify does not know this artist');
  const by = `artist:"${m.name.replace(/"/g, '')}"`, web = settings.engine === 'web';
  const [songs, albums, about] = await Promise.all([
    cliJson('search', by, '--type', 'track', '--limit', 40), web ? artistAlbums(r.uri).then(albums => ({ albums })) : cliJson('search', by, '--type', 'album', '--limit', 50), cliJson('search', m.name, '--type', 'playlist', '--limit', 8)]);
  if (!still()) return;
  const mine = x => x.artists.some(a => a.toLowerCase() === m.name.toLowerCase());
  const tracks = songs.tracks.filter(mine), albs = albums.albums.filter(mine);
  if (web) await enrich(tracks.map(t => t.uri));
  await details([...tracks.map(t => t.uri), ...albs.map(a => a.uri)]);
  if (!still()) return;
  tracks.sort((a, b) => (meta.get(b.uri)?.plays || 0) - (meta.get(a.uri)?.plays || 0));
  albs.sort((a, b) => (meta.get(b.uri)?.date || '').localeCompare(meta.get(a.uri)?.date || '', undefined, { numeric: true }));
  tint(el, m.image);
  list = { uri: r.uri, name: m.name, info: {}, all: tracks.slice(0, 10).map(t => ({ uri: t.uri, name: t.name, artist: t.artists.join(', '), album: '' })) };
  list.rows = list.all; columnsFor(list.all);
  const has = inLibrary(r.uri);
  el.innerHTML = `<header class="head">${cover(m.image, 640, 'round huge')}<div><small>Artist</small><h1>${h(m.name)}</h1>
      <p class="facts">${[m.listeners && num(m.listeners) + ' monthly listeners', h(m.genres.split(/[,|]/).slice(0, 3).join(', '))].filter(Boolean).join(' · ')}</p>
      <p class="desc">${h(m.desc)}</p></div></header>
    <div class="tools"><button class="btn go" data-act="play">${icon('play')}Play</button><button class="btn" data-act="shuffle">${icon('shuffle')}Shuffle</button>
      <button class="btn" data-act="save" data-uri="${h(r.uri)}">${icon(has ? 'check' : 'plus')}${has ? 'Following' : 'Follow'}</button></div>
    ${list.all.length ? `<h2 class="lone">${tracks.some(t => meta.get(t.uri)?.plays) ? 'Most played' : 'Popular'}</h2><div class="rows" id="rows"></div>` : ''}
    ${shelf('Albums and singles', albs)}${shelf('Playlists', about.playlists.filter(p => p.name))}`;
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
      <p class="facts"><span>${k === 'album' || pod ? artistLinks(m) : h(m?.artists?.[0]?.name || '')}</span><span id="facts"></span></p></div></header>
    <div class="tools"><button class="btn go" data-act="play">${icon('play')}Play</button><button class="btn" data-act="shuffle">${icon('shuffle')}Shuffle</button>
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
  details(info.tracks.map(t => t.uri), soon).then(() => enrich(info.tracks.map(t => t.uri))).then(() => { if (list === mine) { if (list.sort) arrange(); soon(); } });
  facts();
}
function facts() {
  const el = $('#facts'); if (!el || !list) return;
  const ms = list.all.map(t => meta.get(t.uri)).filter(Boolean), len = ms.reduce((s, m) => s + m.dur, 0), b = ms.filter(m => m.bpm);
  const full = ms.length === list.all.length;
  el.textContent = [list.m?.date && kind(list.uri) === 'album' ? list.m.date.slice(0, 4) : '', `${list.all.length} ${kind(list.uri) === 'show' ? 'episodes' : 'songs'}`, full && len ? span(len) : '', full && b.length ? `around ${Math.round(b.reduce((s, m) => s + m.bpm, 0) / b.length)} BPM` : '']
    .filter(Boolean).join(' · ');
  if (el.previousElementSibling?.textContent) el.textContent = ' · ' + el.textContent;
  columnsFor(list.all);
}
// playing by itself, Peegify often does not know tempo, key and plays; then their columns are left out
const columnsFor = songs => view().classList.toggle('nodata', settings.engine === 'web' && !songs.some(t => { const m = meta.get(t.uri); return m?.bpm || m?.plays; }));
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
  await details(uris); await enrich(uris);
  if (settings.engine === 'web' && uris.filter(u => meta.get(u)?.bpm).length < uris.length / 2) toast('Tempo and key are not known for most of these. Peegify picks them up from the Spotify app whenever that is open.');
  playList(smooth(uris), 0, { uri: ctx.uri, name: ctx.name + ', smooth', plain: ctx.name }, { shuffle: false });
}
export async function likedUris() { return (await tracksOf(likedUri())).tracks.map(t => t.uri); }

// ------------------------------------------------------------ list actions
export const ctx = () => ({ uri: list.uri, name: list.name });
export function playShown(i, shuffle) {
  playList(list.rows.map(t => t.uri), i, ctx(), { shuffle });
}
export async function removeRow(i) {
  const t = list.rows[i], l = list;
  // Spotify leaves out songs it no longer has and numbers the rest as if they were not there. Then a position can point at the wrong song.
  const real = await tracksOf(l.uri);
  if (settings.engine !== 'web' && real.track_count !== real.tracks.length) throw new Error('This playlist has songs Spotify hides, so Peegify cannot safely tell which one to remove. Remove it in the Spotify window.');
  if (real.tracks.find(x => x.pos === t.pos)?.uri !== t.uri) { render(); throw new Error('This playlist changed in the meantime. Try again.'); }
  await cli('playlist', 'remove', l.uri, '--positions', t.pos);
  l.all = l.all.filter(x => x !== t); l.all.forEach(x => { if (x.pos > t.pos) x.pos--; });
  if (list === l) { arrange(); facts(); }
  toast(`Removed ${t.name}`, '', { label: 'Undo', run: async () => {
    try { await cli('playlist', 'add', l.uri, t.uri, '--position', t.pos); if (list === l) render(); } catch (e) { toast(e.message, 'bad'); }
  } });
}
export async function toggleSaved(uri) {
  const has = inLibrary(uri);
  await cli('library', has ? 'remove' : 'add', uri);
  await loadLibrary();
  document.dispatchEvent(new Event('library'));
  toast(has ? 'Removed from your library' : 'Added to your library');
  keepScroll(); render();
}
export async function newPlaylist(uris = []) {
  const name = 'New playlist ' + new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const r = await cliJson('playlist', 'create', name);
  const uri = r.uri || r.playlist_uri || JSON.stringify(r).match(/spotify:playlist:\w+/)?.[0];
  if (uri && uris.length) await cli('playlist', 'add', uri, ...uris);
  await loadLibrary(); document.dispatchEvent(new Event('library'));
  toast(`Created “${name}”`);
  if (uri && !uris.length) open(uri);
}
export async function rename(uri, name) { await cli('playlist', 'update', uri, '--name', name); forget(uri); await loadLibrary(); document.dispatchEvent(new Event('library')); render(); }
