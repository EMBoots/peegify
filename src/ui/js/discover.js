// "Never listened to before": the dashboard that unfolds from the top right of the home screen. Without a starting point it shows today's
// suggestions. With an artist or a playlist it shows music like that.
import { cliJson } from './bridge.js';
import { details, kind, library, meta } from './data.js';
import { moving } from './fx.js';
import { newPlaylist } from './newlist.js';
import { playList } from './player.js';
import { settings } from './store.js';
import { around, busy, daily, found, isNew, keepExtra, keepFound, know, learn, learnt, load, look, onTaste, progress, similar } from './taste.js';
import { $, $$, h, icon, menu, num, toast } from './ui.js';
import { cover, go, liked, open } from './views.js';

const FILTERS = {
  tempo: ['Tempo', [['Any tempo'], ['Slow, under 90 BPM', m => m.bpm && m.bpm < 90], ['Medium, 90 to 125 BPM', m => m.bpm >= 90 && m.bpm <= 125], ['Fast, over 125 BPM', m => m.bpm > 125]]],
  age: ['Released', [['Any year'], ['The last two years', m => +m.date.slice(0, 4) >= new Date().getFullYear() - 1], ...[2020, 2010, 2000, 1990, 1980].map(y => [y + 's', m => Math.floor(+m.date.slice(0, 4) / 10) * 10 === y]), ['Before 1980', m => +m.date.slice(0, 4) > 0 && +m.date.slice(0, 4) < 1980]]],
  size: ['Popularity', [['Any popularity'], ['Ultra niche, under 20K plays', m => m.plays < 2e4, 2e4], ['Niche, under 100K plays', m => m.plays < 1e5, 1e5], ['Hidden gems, under 1M plays', m => m.plays < 1e6], ['Known, 1M to 50M plays', m => m.plays >= 1e6 && m.plays <= 5e7], ['Hits, over 50M plays', m => m.plays > 5e7]]],
  // Spotify gives no number for songs with less than 1,000 plays
  key: ['Mood', [['Any mood'], ['Brighter, major keys', m => m.camelot.endsWith('B')], ['Darker, minor keys', m => m.camelot.endsWith('A')]]],
};
const MODES = { songs: 'Songs', artists: 'Artists', albums: 'Albums' }, PAGE = 48;
const S = { seed: null, songs: [], state: '', error: '', mode: 'songs', fresh: true, clean: false, tempo: 0, age: 0, size: 0, key: 0, count: PAGE, run: 0, x: null, day: 0, want: PAGE, tired: false };
const here = () => $('#view').classList.contains('v-discover');
const WAIT = '<div class="wait"><i></i><i></i><i></i></div>';
let shown = [];

// ------------------------------------------------------------ what to show
const niche = () => FILTERS.size[1][S.size][2] || 0;
function pool() { return S.seed ? S.songs : [...daily(found.songs, Infinity, 6), ...found.extra]; }
function filtered() {
  const on = Object.keys(FILTERS).filter(k => S[k]);
  return pool().filter(s => {
    const m = meta.get(s.uri);
    return (!S.fresh || isNew(s)) && (!S.clean || !m?.explicit) && (!on.length || (m && on.every(k => FILTERS[k][1][S[k]][1](m))));
  });
}
function results() {
  const songs = filtered(), per = new Map(), most = S.seed || niche() ? 2 : 1;
  if (S.mode === 'songs') {
    const once = new Set(), second = [];  // one version of a song is enough, and an artist's second song comes after everyone's first
    return songs.filter(s => {
      const a = s.artists[0].toLowerCase(), n = per.get(a) || 0, t = a + '|' + s.name.replace(/\s*(?:- |[(\[]).*$/, '').toLowerCase();
      if (n >= most || once.has(t)) return false;
      once.add(t); per.set(a, n + 1);
      if (n) second.push(s);
      return !n;
    }).concat(second);
  }
  const out = new Map();
  for (const s of songs) {
    const m = meta.get(s.uri), it = S.mode === 'artists' ? m?.artists[0] : m?.album;
    if (!it?.uri || kind(it.uri) !== S.mode.slice(0, -1)) continue;
    if (S.mode === 'albums' && it.name.toLowerCase() === m.name.toLowerCase()) continue;        // most likely a single
    const x = out.get(it.uri) || { uri: it.uri, name: it.name, by: s.artists[0], why: s.why, score: 0, date: m.date };
    x.score += (s.score || 1) / (1 + (x.n = (x.n || 0) + 1) * .5); out.set(it.uri, x);
  }
  const all = [...out.values()];
  if (S.mode === 'albums') { const one = new Set(); if (S.seed) all.sort((a, b) => b.score - a.score); return all.filter(x => !one.has(x.by) && one.add(x.by)); }
  return S.seed ? all.sort((a, b) => b.score - a.score) : all;
}

// When little is left, because you saved it all or picked narrow filters, it goes looking further out. S.tired: it just tried.
const page = () => S.mode === 'songs' ? PAGE : PAGE / 2;
async function refill() {
  if (S.seed ? !S.x : !found.songs.length) return;
  if (!S.seed && (!S.x || S.day !== found.day)) { S.x = around(); S.day = found.day; }
  const x = S.x, run = S.run, seed = S.seed, still = () => run === S.run && x === S.x && here();
  if (x.digging) return;
  const work = x.dig({ still, enough: () => results().length >= S.want, niche, onSome: all => { if (seed) S.songs = all; else keepExtra(all); draw(); } });
  draw();
  try { await work; } catch (e) { if (still()) toast(e.message, 'bad'); }
  if (!seed) keepFound();
  if (still()) { S.tired = true; draw(); }
}
const again = () => { if (S.x?.digging) S.x.rounds = 8; S.count = S.want = page(); S.tired = false; draw(); };

// ------------------------------------------------------------ drawing
const small = (...x) => x.filter(Boolean).map(h).join(' · ');
function songCard(s, i) {
  const m = meta.get(s.uri);
  return `<div class="card song" data-act="dplay" data-i="${i}" data-uri="${h(s.uri)}" data-name="${h(s.name)}" draggable="true" tabindex="0" role="button">
    <div class="art">${cover(m?.image, 300)}${isNew(s) ? `<button class="nope" data-act="knowit" title="I know this artist" aria-label="I know this artist">${icon('x')}</button>` : ''}<span class="pop">${icon('play')}</span></div>
    <b>${h(s.name)}</b><small>${h(s.artists.join(', '))}</small><small class="why">${small(m?.bpm && m.bpm + ' BPM', m?.date.slice(0, 4)) || '&nbsp;'}</small><small class="why" title="${h(s.why)}">${h(s.why)}</small></div>`;
}
function thingCard(x) {
  const m = meta.get(x.uri), artist = S.mode === 'artists';
  return `<div class="card" data-act="open" data-uri="${h(x.uri)}" data-name="${h(x.name)}" tabindex="0" role="link">
    <div class="art">${cover(m?.image, 300, artist ? 'round' : '')}${artist ? `<button class="pop" data-act="dseed" data-uri="${h(x.uri)}" data-name="${h(x.name)}" title="Music like ${h(x.name)}" aria-label="Music like ${h(x.name)}">${icon('compass')}</button>` : `<button class="pop" data-act="playuri" data-uri="${h(x.uri)}" data-name="${h(x.name)}" aria-label="Play ${h(x.name)}">${icon('play')}</button>`}</div>
    <b>${h(x.name)}</b><small>${artist ? (m?.listeners ? num(m.listeners) + ' monthly listeners' : 'Artist') : small(x.by, (m?.date || x.date || '').slice(0, 4))}</small><small class="why">${h(x.why || '')}</small></div>`;
}
let asked = '', checked = '';
function draw() {
  if (!here() || document.body.classList.contains('dragging')) return;
  const all = results(), part = shown = all.slice(0, S.count), seed = S.seed;
  $('#dtitle').textContent = seed ? 'Like ' + seed.name : 'Never listened to before';
  const wait = !learnt() && S.fresh, dig = !!S.x?.digging, loading = seed ? S.state === 'busy' : busy() && !found.songs.length, what = MODES[S.mode].toLowerCase();
  $('#dsub').textContent = seed ? (S.state === 'busy' ? 'Listening around…' : dig && !all.length ? 'Looking further out…' : `${all.length} ${what}${S.fresh ? ' that are not in your likes, playlists or library' : ''}`)
    : wait ? '' : dig && !all.length ? 'Looking further out…' : `${all.length} ${what} picked today from your Spotify mixes and the radios of your artists`;
  const pill = $('#dseed'); pill.hidden = !seed;
  if (seed) pill.innerHTML = `${cover(meta.get(seed.uri)?.image, 64, kind(seed.uri) === 'artist' ? 'round' : '')}<b>${h(seed.name)}</b><button data-act="dclear" aria-label="Back to today's picks">${icon('x')}</button>`;
  $$('#dmodes button').forEach(b => b.classList.toggle('on', b.dataset.m === S.mode));
  $('#dfilters').innerHTML = `<button class="pick ${S.fresh ? 'on' : ''}" data-act="dtoggle" data-k="fresh" aria-pressed="${S.fresh}" title="Only artists that are not in your likes, playlists or library">New to me</button>`
    + Object.entries(FILTERS).map(([k, [name, opts]]) => `<button class="pick ${S[k] ? 'on' : ''}" data-act="dfilter" data-k="${k}">${h(S[k] ? opts[S[k]][0].split(',')[0] : name)}${icon('fwd', 'down')}</button>`).join('')
    + `<button class="pick ${S.clean ? 'on' : ''}" data-act="dtoggle" data-k="clean" aria-pressed="${S.clean}">No explicit</button>`;
  $('#dtools').hidden = S.mode !== 'songs' || !part.length;
  const further = S.x?.dry ? '<p class="note end">That is everything Spotify has around here.</p>' : '<button class="btn mid" data-act="dfurther">Find more</button>';
  const out = $('#dout'), html = S.error ? `<p class="note">${h(S.error)}</p>`
    : wait ? `<p class="note">Reading your playlists to find out what you already know. This takes a few minutes, once. Turn off “New to me” to look around already.</p><div class="bar"><i style="width:${progress()}%"></i></div>`
      : part.length ? `<div class="cards">${part.map(S.mode === 'songs' ? songCard : thingCard).join('')}</div>${all.length > part.length ? '<button class="btn mid" data-act="dmore">Show more</button>' : dig ? WAIT : loading ? '' : further}`
        : loading || dig ? WAIT : `<p class="note">Nothing fits yet. ${S.clean || Object.keys(FILTERS).some(k => S[k]) ? 'Look further, or try fewer filters.' : 'Look further, or try another artist or playlist.'}</p>${further}`;
  if (out.html !== html) { out.html = html; out.innerHTML = html; }
  // the filters need to know every song; pictures only what is on screen
  const need = [...pool().map(s => s.uri), ...part.map(x => x.uri), seed?.uri].filter(u => u && !meta.has(u)), key = need.length + need[0];
  if (need.length && key !== asked) { asked = key; details(need).then(() => { checked = key; draw(); }); }
  if (!S.tired && !dig && !wait && !loading && !busy() && !S.error && all.length < S.want && (all.length < page() / 2 || S.want > page()) && (!need.length || key === checked)) refill();
}
onTaste(draw);

export function discover(el) {
  el.innerHTML = `<div class="disco"><header><div><h1 id="dtitle"></h1><p id="dsub"></p></div><button class="btn sq" data-act="discoclose" title="Close (Esc)" aria-label="Close">${icon('x')}</button></header>
    <div class="d-find"><div id="dseed" hidden></div><label class="find">${icon('search')}<input id="dq" placeholder="Music like an artist, or like one of your playlists" spellcheck="false" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="dhits"></label><div id="dhits" role="listbox" hidden></div></div>
    <div class="d-bar"><div id="dmodes">${Object.entries(MODES).map(([k, n]) => `<button data-act="dmode" data-m="${k}">${n}</button>`).join('')}</div><div id="dfilters"></div>
      <div id="dtools"><button class="btn go" data-act="dplay" data-i="0">${icon('play')}Play all</button><button class="btn" data-act="dsave">${icon('plus')}Save as playlist</button></div></div>
    <div id="dout"></div></div>`;
  const q = $('#dq');
  q.addEventListener('input', suggest); q.addEventListener('focus', suggest);
  q.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== q) hits([]); }, 150));
  q.addEventListener('keydown', e => {
    const rows = $$('#dhits .hit'), at = rows.findIndex(r => r.classList.contains('on'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mark(rows, (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length); }
    else if (e.key === 'Enter') { e.preventDefault(); (rows[at] || rows[0])?.click(); }
  });
  draw();
  load().then(() => { draw(); learn(); look(); });
}

// ------------------------------------------------------------ choosing a starting point
let typed = 0;
const mark = (rows, i) => rows.forEach((r, n) => { r.classList.toggle('on', n === i); r.setAttribute('aria-selected', n === i); if (n === i) r.scrollIntoView({ block: 'nearest' }); });
function hits(groups) {
  const box = $('#dhits'); if (!box) return;
  const full = groups.filter(g => g[1].length);
  box.hidden = !full.length; $('#dq').setAttribute('aria-expanded', !!full.length);
  box.innerHTML = full.map(([name, items]) => `<div class="mp-h">${name}</div>` + items.map(i => `<div class="hit" role="option" data-act="dseed" data-uri="${h(i.uri)}" data-name="${h(i.name)}">${cover(meta.get(i.uri)?.image || i.image, 64, kind(i.uri) === 'artist' ? 'round' : '')}<div><b>${h(i.name)}</b></div></div>`).join('')).join('');
  if (full.length && $('#dq').value.trim()) mark($$('.hit', box), 0);
}
async function suggest() {
  const q = $('#dq').value.trim(), low = q.toLowerCase(), mine = ++typed;
  const lists = [...(settings.user ? [liked()] : []), ...library.items.filter(i => i.type === 'playlist')], artists = library.items.filter(i => i.type === 'artist');
  const link = /(?:open\.spotify\.com\/(?:intl-\w+\/)?|spotify:)(playlist|artist)[/:](\w{22})/.exec(q);
  if (link) {
    const uri = `spotify:${link[1]}:${link[2]}`; await details([uri]);
    if (mine === typed) hits([['From your link', meta.has(uri) ? [{ uri, name: meta.get(uri).name }] : []]]);
    return;
  }
  const near = l => l.filter(i => i.name.toLowerCase().includes(low)).sort((a, b) => b.name.toLowerCase().startsWith(low) - a.name.toLowerCase().startsWith(low));
  if (!q) { hits([['Your playlists', lists.slice(0, 6)], ['Your artists', daily(artists, 5, 9)]]); return; }
  const own = near(lists).slice(0, 5), known = near(artists).slice(0, 3);
  hits([['Your playlists', own], ['Artists', known]]);
  await new Promise(r => setTimeout(r, 220));
  if (mine !== typed) return;
  try {
    const r = (await cliJson('search', q, '--type', 'artist', '--limit', 7)).artists.filter(a => a.name && !known.some(k => k.uri === a.uri));
    if (mine === typed && document.activeElement === $('#dq')) { const all = [...known, ...r], exact = all.findIndex(a => a.name.toLowerCase() === low); if (exact > 0) all.unshift(...all.splice(exact, 1)); hits(exact >= 0 ? [['Artists', all], ['Your playlists', own]] : [['Your playlists', own], ['Artists', all]]); }
  } catch { /* your own ones are there */ }
}
export async function pickSeed(uri, name) {
  if (!here()) open('discover');
  const run = ++S.run, still = () => run === S.run;
  Object.assign(S, { seed: { uri, name }, songs: [], state: 'busy', error: '', count: page(), want: page(), x: null, tired: false });
  typed++;
  const q = $('#dq'); if (q) { q.value = ''; q.blur(); hits([]); }
  $('#view').scrollTop = 0; draw();
  try {
    const all = await similar(S.seed, still, some => { S.songs = some; draw(); });
    if (!still()) return;
    if (all) { S.x = all; S.songs = all.result(); }
    if (!S.songs.length) S.error = `Spotify has nothing to go on for ${name}.`;
  } catch (e) { if (!still()) return; S.error = e.message; }
  S.state = ''; draw();
}
export function clearSeed() { S.run++; Object.assign(S, { seed: null, songs: [], state: '', error: '', x: null }); again(); }

// ------------------------------------------------------------ buttons
export const setMode = m => { S.mode = m; again(); };
export const toggleFilter = k => { S[k] = !S[k]; again(); };
export function pickFilter(el) {
  const k = el.dataset.k, r = el.getBoundingClientRect();
  menu(r.left, r.bottom + 6, FILTERS[k][1].map(([name], i) => ({ label: name, on: S[k] === i, run: () => { S[k] = i; again(); } })));
}
export const more = () => { S.count += PAGE; draw(); };
export const further = () => { S.want = results().length + page(); S.count = S.want; S.tired = false; draw(); };
const label = () => S.seed ? 'Like ' + S.seed.name : 'Never listened to before';
export const play = i => playList((S.mode === 'songs' ? results() : []).map(s => s.uri), i, { uri: '', name: label() }, { shuffle: false });
export function saveList() {               // everything that fits the filters, like Play all, not only what is on screen
  const songs = results();
  // what you saved is not new anymore, so the next set can come
  if (songs.length) newPlaylist(songs.map(s => s.uri), S.seed ? label() : 'New to me, ' + new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), () => { know(...songs); again(); });
}
export function knowIt(el) { const s = shown[+el.closest('.card').dataset.i]; S.tired = false; know(s); toast(`${s.artists[0]} will not come up again`); }

// It unfolds from the button and folds back into it.
let spot = null;
function fold(how, change) {
  const v = $('#view').getBoundingClientRect(), root = document.documentElement;
  if (!document.startViewTransition || !moving() || !spot) { change(); return; }
  root.style.setProperty('--fold', `inset(${Math.max(0, spot.top - v.top)}px ${Math.max(0, v.right - spot.right)}px ${Math.max(0, v.bottom - spot.bottom)}px ${Math.max(0, spot.left - v.left)}px round 16px)`);
  root.dataset.fold = how;
  document.startViewTransition(change).finished.finally(() => { delete root.dataset.fold; });
}
export function show(el) { spot = el.getBoundingClientRect(); fold('out', () => open('discover')); }
export function hide() { if (!here()) return false; fold('in', () => { if (!go(-1)) open('home'); }); return true; }
