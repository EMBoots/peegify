// The home screen: where you left off, songs by artists you do not know yet, Spotify's own mixes for you, and your library.
import { cliJson } from './bridge.js';
import { details, kind, library, meta, recall, store, tracksOf } from './data.js';
import { onPlayer, P, playList } from './player.js';
import { settings } from './store.js';
import { $, $$, h, icon } from './ui.js';
import { card, cover, liked } from './views.js';

const DAY = 864e5, HOUR = 36e5;
const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / DAY);
function daily(items, n, salt) {       // the same pick all day, a new one tomorrow
  let s = today() * 7919 + salt;
  const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 1 >>> 0) / 4294967296), a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}
async function each(items, fn) {       // two at a time, so playing and searching never have to wait for this
  const left = [...items];
  await Promise.all([1, 2].map(async () => { while (left.length) await fn(left.shift()).catch(() => { /* one less */ }); }));
}
const bySpotify = uri => uri.startsWith('spotify:playlist:37i9dQZ');
const of = t => library.items.filter(i => i.type === t);

// ------------------------------------------------------------ what you already know
// Spotify does not reliably give out your listening history. So "known" is every song and artist in your likes, playlists, albums and
// followed artists, plus what you play in Peegify. It is read in the background once and then kept up to date. Nothing is ever taken out.
const known = { songs: new Set(), artists: new Set(), lists: {} };
let ready = null, learning = false, todo = [], done = 0;
const load = () => ready ||= Promise.all([recall('known'), recall('home')]).then(([k, d]) => {
  if (k) { known.songs = new Set(k.songs); known.artists = new Set(k.artists); known.lists = k.lists; }
  if (d) Object.assign(found, d);
});
const keepKnown = () => store('known', { songs: [...known.songs], artists: [...known.artists], lists: known.lists });
const learnt = () => [liked().uri, ...mine()].every(u => known.lists[u]);
const mine = () => of('playlist').map(i => i.uri).filter(u => !bySpotify(u));
async function learn() {
  if (learning || !library.ready || !settings.user) return;
  learning = true;
  const old = (u, age) => Date.now() - (known.lists[u] || 0) > age;
  todo = [...[liked().uri].filter(u => old(u, HOUR)), ...mine().filter(u => old(u, 3 * DAY))]; done = 0;
  try {
    if (todo.length) await history();
    await each(todo, async uri => {
      try {
        for (const t of (await tracksOf(uri)).tracks) { known.songs.add(t.uri); t.artists.forEach(a => known.artists.add(a.toLowerCase())); }
        known.lists[uri] = Date.now();
      } catch { known.lists[uri] = Date.now() - 3 * DAY + HOUR; }        // try this one again in an hour
      done++;
      if (done % 25 === 0) keepKnown();
      if (!learnt() || done === todo.length) draw();
    });
    if (todo.length) keepKnown();
  } finally { learning = false; }
}
async function history() {
  for (const a of [['recent'], ['top', '--type', 'track'], ['top', '--type', 'artist']]) {
    try { for (const u of JSON.stringify(await cliJson('history', ...a, '--limit', 50)).match(/spotify:(track|artist):\w+/g) || []) known.songs.add(u); }
    catch { return; }                  // Spotify's server often refuses this
  }
}
function heard(uri) {
  known.songs.add(uri);
  meta.get(uri)?.artists.forEach(a => known.artists.add(a.name.toLowerCase()));
  keepKnown();
}
let timer = 0, timed = '';
onPlayer(what => {                     // half a minute counts as listened to
  if (what !== 'track' || P.uri === timed) return;
  timed = P.uri; clearTimeout(timer);
  timer = setTimeout(() => { if (P.uri === timed && P.playing && kind(timed) === 'track') load().then(() => heard(timed)); }, 30000);
});

// ------------------------------------------------------------ what Spotify suggests
const found = { day: 0, at: 0, made: [], songs: [], albums: [] };
let looking = false;
const ORDER = ['Discover Weekly', 'Release Radar', 'daylist', 'On Repeat', 'Repeat Rewind'];
async function personal() {
  const all = new Map();
  await each(['Discover Weekly', 'Release Radar', 'daylist', 'On Repeat', 'Repeat Rewind', 'Daily Mix', 'Mix'], async q => {
    // these beginnings are the playlists Spotify makes for each person
    for (const p of (await cliJson('search', q, '--type', 'playlist', '--limit', 30)).playlists) if (/^spotify:playlist:37i9dQZ(EVX|F1E[3IVQpP])/.test(p.uri)) all.set(p.uri, { uri: p.uri, name: p.name, image: p.image });
  });
  const rank = p => { const i = ORDER.indexOf(p.name); return i >= 0 ? i : /^Daily Mix/.test(p.name) ? 10 : 20; };
  return [...all.values()].sort((a, b) => rank(a) - rank(b) || (rank(a) === 10 ? a.name.localeCompare(b.name) : 0));
}
async function look() {
  if (looking || !library.ready || (found.day === today() && Date.now() - found.at < 4 * HOUR)) return;
  looking = true;
  try {
    const made = await personal();
    if (made.length) { found.made = made; draw(); }
    if (found.day !== today() || !found.songs.length) {
      const likes = daily(of('artist'), 8, 5), from = made.filter(p => /^(Discover Weekly|Release Radar|Daily Mix)/.test(p.name)).map(p => ({ uri: p.uri, why: 'From ' + p.name }));
      await each(likes, async a => {
        const r = (await cliJson('search', a.name + ' Radio', '--type', 'playlist', '--limit', 8)).playlists.find(p => bySpotify(p.uri) && p.name === a.name + ' Radio');
        if (r) from.push({ uri: r.uri, why: 'Like ' + a.name });
      });
      const songs = new Map();
      await each(from, async f => { for (const t of (await tracksOf(f.uri)).tracks) if (kind(t.uri) === 'track' && !songs.has(t.uri)) songs.set(t.uri, { uri: t.uri, name: t.name, artists: t.artists, why: f.why }); });
      if (songs.size) found.songs = [...songs.values()];
      draw();
      const albums = new Map();
      await each(likes, async a => {
        const r = (await cliJson('search', `artist:"${a.name.replace(/"/g, '')}"`, '--type', 'album', '--limit', 20)).albums;
        for (const x of r) if (x.artists.some(n => n.toLowerCase() === a.name.toLowerCase())) albums.set(x.uri, { uri: x.uri, name: x.name, image: x.image, artists: x.artists });
      });
      await details([...albums.keys()]);
      const date = x => meta.get(x.uri)?.date || '';
      if (albums.size) found.albums = [...albums.values()].filter(date).sort((a, b) => date(b).localeCompare(date(a), undefined, { numeric: true })).slice(0, 30);
    }
    if (made.length && found.songs.length) { found.day = today(); found.at = Date.now(); store('home', { ...found }); }
  } catch { /* the shelves from last time stay */ } finally { looking = false; }
  draw();
}

// songs by artists you have never saved, one per artist
let skip = 0, fresh = [];
function unknown() {
  const names = new Set([...of('artist').map(i => i.name), ...of('album').flatMap(i => (meta.get(i.uri)?.artists || []).map(a => a.name))].map(n => n.toLowerCase())), seen = new Set();
  return daily(found.songs, Infinity, 6).filter(s => {
    const by = s.artists.map(a => a.toLowerCase());
    if (!by.length || known.songs.has(s.uri) || by.some(a => known.artists.has(a) || names.has(a) || seen.has(a)) || (meta.get(s.uri)?.artists || []).some(a => known.songs.has(a.uri))) return false;
    by.forEach(a => seen.add(a));
    return true;
  });
}

// ------------------------------------------------------------ drawing
function hello() {
  const d = new Date(), t = d.getHours();
  if (d.getMonth() === 11 && d.getDate() === 25) return 'Merry Christmas';
  if (d.getMonth() === 0 && d.getDate() === 1) return 'Happy New Year';
  return t < 5 ? 'Still up' : t < 12 ? 'Morning' : t < 18 ? 'Afternoon' : 'Evening';
}
const PARTS = ['jump', 'fresh', 'made', 'albums', 'mixes', 'dust', 'artists', 'lists', 'shows'];
const shelf = (title, items, tools = '', rows = 'one') => !items.length ? '' : `<section class="shelf"><header><h2>${title}</h2>${tools || '<button class="all" data-act="showall" hidden>Show all</button>'}</header><div class="cards ${rows}">${items.map(i => typeof i === 'string' ? i : card(i)).join('')}</div></section>`;
const tile = i => `<div class="tile" data-act="open" data-uri="${h(i.uri)}" data-name="${h(i.name)}" tabindex="0" role="link">${cover(meta.get(i.uri)?.image, 64)}<b>${h(i.name)}</b><button class="pop" data-act="playuri" data-uri="${h(i.uri)}" data-name="${h(i.name)}" aria-label="Play ${h(i.name)}">${icon('play')}</button></div>`;
const song = (s, i) => `<div class="card song" data-act="playfresh" data-i="${i}" data-uri="${h(s.uri)}" data-name="${h(s.name)}" draggable="true" tabindex="0" role="button">
    <div class="art">${cover(meta.get(s.uri)?.image, 300)}<button class="nope" data-act="knowit" title="I know this artist" aria-label="I know this artist">${icon('x')}</button><span class="pop">${icon('play')}</span></div>
    <b>${h(s.name)}</b><small>${h(s.artists.join(', '))}</small><small class="why">${h(s.why)}</small></div>`;
function freshShelf() {
  const title = 'Never listened to before', head = text => `<section class="shelf"><header><h2>${title}</h2></header>${text}</section>`;
  if (!library.ready) return '';
  if (!learnt()) return head(`<p class="note">Reading your playlists to find out what you already know. This takes a few minutes, once.</p><div class="bar"><i style="width:${Math.round(done / Math.max(1, todo.length) * 100)}%"></i></div>`);
  if (!found.songs.length) return looking ? head('<div class="wait small"><i></i><i></i><i></i></div>') : '';
  fresh = unknown();
  if (!fresh.length) return head('<p class="note">You know everyone Spotify suggested today. There are new songs tomorrow.</p>');
  skip %= fresh.length;
  fresh = [...fresh.slice(skip), ...fresh.slice(0, skip)];
  const now = fresh.slice(0, 32), miss = now.map(s => s.uri).filter(u => !meta.has(u));
  if (miss.length) details(miss).then(() => { if (miss.some(u => meta.has(u))) draw(); });
  return shelf(`${title} <small>${fresh.length} artists that are not in your likes, playlists or library</small>`, now.map(song), `<button class="btn" data-act="playfresh" data-i="0">${icon('play')}Play all</button><button class="btn" data-act="others">${icon('repeat')}Show others</button>`, 'two');
}
function parts() {
  const recent = settings.recent.filter(r => r.uri !== liked().uri), lists = of('playlist'), rest = lists.filter(i => !recent.some(r => r.uri === i.uri));
  const jump = [...(settings.user ? [liked()] : []), ...recent, ...rest].slice(0, 24), shown = new Set(jump.map(i => i.uri)), mix = found.made.findIndex(p => !ORDER.includes(p.name) && !/^Daily Mix/.test(p.name)), cut = mix < 0 ? found.made.length : mix;
  const have = new Set(library.items.map(i => i.uri));
  return {
    jump: jump.length ? `<section class="shelf"><div class="tiles">${jump.map(tile).join('')}</div></section>` : '',
    fresh: freshShelf(),
    made: shelf('Made for you', found.made.slice(0, cut)),
    albums: shelf('New releases by your artists', found.albums.filter(a => !have.has(a.uri))),
    mixes: shelf('Your mixes', found.made.slice(cut)),
    dust: shelf('Dust these off', daily(of('album'), 24, 1)),
    artists: shelf('Your artists', daily(of('artist'), 24, 2)),
    lists: shelf('Playlists you may have forgotten', daily(lists.slice(24).filter(i => !shown.has(i.uri)), 24, 3)),
    shows: shelf('Your podcasts', of('show')),
  };
}
export function draw() {
  const el = $('#view');
  if (!el.classList.contains('v-home') || document.body.classList.contains('dragging')) return;
  const p = parts();
  for (const k of PARTS) {             // only what changed, so nothing jumps under your mouse
    const box = $(`[data-part=${k}]`, el);
    if (box && box.html !== p[k]) { const all = !!$('.shelf.open', box); box.html = p[k]; box.innerHTML = p[k]; if (all) $('.shelf', box)?.classList.add('open'); }
  }
  fit();
}
export function fit() {                // "Show all" only where something is hidden
  $$('#view .cards.one').forEach(c => { const b = $('.all', c.parentElement); if (b) { const open = c.parentElement.classList.contains('open'); b.hidden = !open && c.lastElementChild.offsetTop === c.firstElementChild.offsetTop; b.textContent = open ? 'Show less' : 'Show all'; } });
}
export function home(el) {
  el.innerHTML = `<div class="hero"><h1>${hello()}${settings.user ? `, <em>${h(settings.user.display_name)}</em>` : ''}</h1></div>${PARTS.map(k => `<div data-part="${k}"></div>`).join('')}${library.ready ? '' : '<div class="wait"><i></i><i></i><i></i></div>'}<div class="end"></div>`;
  draw();
  load().then(() => { draw(); learn(); look(); });
}
export const showAll = el => { el.closest('.shelf').classList.toggle('open'); fit(); };
export const playFresh = i => playList(fresh.map(s => s.uri), i, { uri: '', name: 'Never listened to before' }, { shuffle: false });
export function others() {
  const all = $$('[data-part=fresh] .card'), rows = [...new Set(all.map(c => c.offsetTop))].slice(0, 2);
  skip += all.filter(c => rows.includes(c.offsetTop)).length;
  draw();
}
export function knowIt(el) { const s = fresh[+el.closest('.card').dataset.i]; known.songs.add(s.uri); s.artists.forEach(a => known.artists.add(a.toLowerCase())); keepKnown(); draw(); }
