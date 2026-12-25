// What Peegify knows about your taste: which songs and artists you already have, what you played lately, and where to find more like it.
import { cliJson } from './bridge.js';
import { detail, details, kind, library, meta, recall, store, tracksOf } from './data.js';
import { flow, onPlayer, P, remember } from './player.js';
import { liked, settings } from './store.js';

const subs = new Set();
export const onTaste = fn => subs.add(fn);
const draw = () => subs.forEach(fn => fn());

const DAY = 864e5, HOUR = 36e5;
const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / DAY);
export function daily(items, n, salt) {       // the same pick all day, a new one tomorrow
  let s = today() * 7919 + salt;
  const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 1 >>> 0) / 4294967296), a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}
export async function each(items, fn, lanes = 2) {       // two at a time, so playing and searching never have to wait for this
  const left = [...items];
  await Promise.all(Array.from({ length: lanes }, async () => { while (left.length) await fn(left.shift()).catch(() => { /* one less */ }); }));
}
export const bySpotify = uri => uri.startsWith('spotify:playlist:37i9dQZ');
export const of = t => library.items.filter(i => i.type === t);

// ------------------------------------------------------------ what you already know
// Spotify does not reliably give out your listening history. So "known" is every song and artist in your likes, playlists, albums and
// followed artists, plus what you play in Peegify. It is read in the background once and then kept up to date. Nothing is ever taken out.
export const known = { songs: new Set(), artists: new Set(), lists: {} };
let ready = null, learning = false, todo = [], done = 0;
export const progress = () => Math.round(done / Math.max(1, todo.length) * 100);
export const load = () => ready ||= Promise.all([recall('known'), recall('home')]).then(([k, d]) => {
  if (k) { known.songs = new Set(k.songs); known.artists = new Set(k.artists); known.lists = k.lists; }
  if (d) Object.assign(found, d);
});
const keepKnown = () => store('known', { songs: [...known.songs], artists: [...known.artists], lists: known.lists });
export const learnt = () => [liked().uri, ...mine()].every(u => known.lists[u]);
const mine = () => of('playlist').map(i => i.uri).filter(u => !bySpotify(u));
export async function learn() {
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
export function know(song) { known.songs.add(song.uri); song.artists.forEach(a => known.artists.add(a.toLowerCase())); keepKnown(); draw(); }

// Half a minute counts as listened to. This also sees what you start in Spotify itself or on your phone, as long as Peegify is open.
let timer = 0, timed = '';
onPlayer(what => {
  if (what !== 'track' || P.uri === timed) return;
  timed = P.uri; clearTimeout(timer);
  timer = setTimeout(() => { if (P.uri === timed && P.playing) load().then(() => { if (kind(timed) === 'track') heard(timed); return played(timed); }).catch(() => { /* nothing to remember */ }); }, 30000);
});
async function played(uri) {
  if (flow.on) return;                 // that list was remembered when it started
  const from = P.context?.name, m = await detail(uri);
  let it = null;
  if (from) {
    it = [...library.items, ...found.made].find(i => i.name === from) || (m?.album?.name === from ? m.album : m?.artists.find(a => a.name === from))
      || (await cliJson('search', from, '--type', 'playlist', '--limit', 10)).playlists.find(p => p.name === from && bySpotify(p.uri));
  } else it = m?.album;
  if (it?.uri && P.uri === uri) { remember({ uri: it.uri, name: it.name }); draw(); }
}

// ------------------------------------------------------------ what Spotify suggests
export const found = { day: 0, at: 0, made: [], songs: [], albums: [], repeat: [] };
let looking = false;
export const busy = () => looking;
export const ORDER = ['Discover Weekly', 'Release Radar', 'daylist', 'On Repeat', 'Repeat Rewind'];
async function personal() {
  const all = new Map();
  await each(['Discover Weekly', 'Release Radar', 'daylist', 'On Repeat', 'Repeat Rewind', 'Daily Mix', 'Mix'], async q => {
    // these beginnings are the playlists Spotify makes for each person
    for (const p of (await cliJson('search', q, '--type', 'playlist', '--limit', 30)).playlists) if (/^spotify:playlist:37i9dQZ(EVX|F1E[3IVQpP])/.test(p.uri)) all.set(p.uri, { uri: p.uri, name: p.name, image: p.image });
  });
  const rank = p => { const i = ORDER.indexOf(p.name); return i >= 0 ? i : /^Daily Mix/.test(p.name) ? 10 : 20; };
  return [...all.values()].sort((a, b) => rank(a) - rank(b) || (rank(a) === 10 ? a.name.localeCompare(b.name) : 0));
}
// Spotify keeps your history to itself, but On Repeat is made from what you played lately. It fills "Recently played" until there is enough.
async function onRepeat() {
  const p = found.made.find(x => x.name === 'On Repeat');
  if (!p) return;
  const songs = (await tracksOf(p.uri, 100)).tracks.map(t => t.uri), albums = new Map();
  await details(songs);
  for (const u of songs) { const a = meta.get(u)?.album; if (a?.uri) albums.set(a.uri, { uri: a.uri, name: a.name }); }
  await details([...albums.keys()]);
  if (albums.size) found.repeat = [...albums.values()];
}
export async function look() {
  if (looking || !library.ready || (found.day === today() && found.repeat.length && Date.now() - found.at < 4 * HOUR)) return;
  looking = true;
  try {
    const made = await personal();
    if (made.length) { found.made = made; draw(); }
    await onRepeat(); draw();
    if (found.day !== today() || !found.songs.length) {
      const likes = daily(of('artist'), 8, 5), from = made.filter(p => /^(Discover Weekly|Release Radar|Daily Mix)/.test(p.name)).map(p => ({ uri: p.uri, why: 'From ' + p.name }));
      await each(likes, async a => {
        const r = (await cliJson('search', a.name + ' Radio', '--type', 'playlist', '--limit', 8)).playlists.find(p => bySpotify(p.uri) && p.name === a.name + ' Radio');
        if (r) from.push({ uri: r.uri, why: 'Like ' + a.name });
      });
      const songs = new Map();
      await each(from, async f => { for (const t of (await tracksOf(f.uri, 100)).tracks) if (kind(t.uri) === 'track' && !songs.has(t.uri)) songs.set(t.uri, { uri: t.uri, name: t.name, artists: t.artists, why: f.why }); });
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

// an artist you have in none of your lists
let names = new Set(), counted = 0;
export function isNew(song) {
  if (counted !== library.items.length) {
    counted = library.items.length;
    names = new Set([...of('artist').map(i => i.name), ...of('album').flatMap(i => (meta.get(i.uri)?.artists || []).map(a => a.name))].map(n => n.toLowerCase()));
  }
  return song.artists.length > 0 && !known.songs.has(song.uri) && !song.artists.some(a => known.artists.has(a.toLowerCase()) || names.has(a.toLowerCase()))
    && !(meta.get(song.uri)?.artists || []).some(a => known.songs.has(a.uri));
}

// ------------------------------------------------------------ music like something
// Spotify makes a "radio" playlist for every artist. The more radios a song or artist turns up on, the closer it is.
const radios = new Map();
function radio(name, uri) {
  const key = uri || name.toLowerCase();
  if (!radios.has(key)) radios.set(key, (async () => {
    const all = (await cliJson('search', name + ' Radio', '--type', 'playlist', '--limit', 10)).playlists.filter(p => p.uri.startsWith('spotify:playlist:37i9dQZF1E4') && p.name.toLowerCase() === name.toLowerCase() + ' radio');
    let first = null;
    for (const p of all) {             // several artists can have the same name; the right radio has this one in it
      const t = (await tracksOf(p.uri, 100)).tracks;
      first ||= t;
      if (all.length === 1 || !uri) return t;
      const own = t.filter(x => x.artists.some(a => a.toLowerCase() === name.toLowerCase())).slice(0, 5).map(x => x.uri);
      await details(own);
      if (own.some(u => meta.get(u)?.artists.some(a => a.uri === uri))) return t;
    }
    return uri && all.length > 1 ? [] : first || [];
  })().catch(e => { radios.delete(key); throw e; }));
  return radios.get(key);
}
const middle = a => { a = a.filter(Boolean).sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };
const year = m => +(m?.date || '').slice(0, 4) || 0;
function vibeOf(uris) {
  const ms = uris.map(u => meta.get(u)).filter(Boolean), keyed = ms.filter(m => m.camelot);
  return { bpm: middle(ms.map(m => m.bpm)), year: middle(ms.map(year)), plays: middle(ms.map(m => m.plays)), minor: keyed.length ? keyed.filter(m => m.camelot.endsWith('A')).length / keyed.length : .5 };
}
function closeness(m, v) {             // 0 to 1: tempo, age, popularity and mood compared with where it started
  if (!m) return .4;
  const near = (d, far) => Math.max(0, 1 - Math.abs(d) / far), tempo = m.bpm && v.bpm ? Math.max(...[.5, 1, 2].map(x => near(m.bpm * x - v.bpm, 40))) : .5;
  return .4 * tempo + .25 * (year(m) && v.year ? near(year(m) - v.year, 20) : .5) + .15 * (m.plays && v.plays ? near(Math.log10(m.plays / v.plays), 3) : .5) + .2 * (m.camelot ? (m.camelot.endsWith('A') ? v.minor : 1 - v.minor) : .5);
}
export async function similar(seed, still, onSome) {
  const songs = new Map(), skip = new Set(), own = new Set(), artist = kind(seed.uri) === 'artist';
  let vibe = null, from = [];
  const add = (tracks, name, weight) => tracks.forEach((t, i) => {
    if (kind(t.uri) !== 'track' || own.has(t.uri) || !t.artists.length || t.artists.some(a => skip.has(a.toLowerCase()))) return;
    const s = songs.get(t.uri) || { uri: t.uri, name: t.name, artists: t.artists, near: [], points: 0 };
    s.points += weight * (1 - i / 120); s.near.push(name); songs.set(t.uri, s);
  });
  const result = () => {
    const by = new Map();              // an artist on many radios lifts all of their songs
    for (const s of songs.values()) { const k = s.artists[0].toLowerCase(), set = by.get(k) || new Set(); s.near.forEach(n => set.add(n)); by.set(k, set); }
    const list = [...songs.values()].map(s => { const near = by.get(s.artists[0].toLowerCase()); return { ...s, score: (s.points + near.size) * (.5 + closeness(meta.get(s.uri), vibe)), why: 'Near ' + [...near].slice(0, 2).join(' and ') }; });
    return list.sort((a, b) => b.score - a.score);
  };
  if (artist) {
    skip.add(seed.name.toLowerCase());
    const t = await radio(seed.name, seed.uri);
    await details(t.map(x => x.uri));
    const mine = t.filter(x => x.artists.some(a => a.toLowerCase() === seed.name.toLowerCase()));
    vibe = vibeOf((mine.length > 2 ? mine : t).map(x => x.uri));
    add(t, seed.name, 3);
    from = [...new Set(t.map(x => x.artists[0]))].filter(a => a && a.toLowerCase() !== seed.name.toLowerCase()).slice(0, 9).map(name => ({ name, weight: 1 }));
  } else {
    const t = (await tracksOf(seed.uri)).tracks.filter(x => kind(x.uri) === 'track'), count = new Map();
    t.forEach(x => { own.add(x.uri); x.artists.forEach(a => skip.add(a.toLowerCase())); if (x.artists[0]) count.set(x.artists[0], (count.get(x.artists[0]) || 0) + 1); });
    const some = daily(t.map(x => x.uri), 300, 11);
    await details(some); vibe = vibeOf(some);
    const most = [...count].sort((a, b) => b[1] - a[1]);
    from = [...most.slice(0, 7), ...daily(most.slice(7), 5, 12)].map(([name, n]) => ({ name, weight: 1 + Math.log2(n) / 2 }));
  }
  if (!still()) return null;
  if (songs.size) onSome(result());
  let n = 0, failed = 0;
  await each(from, async f => {
    if (!still()) return;
    try {
      const t = await radio(f.name);
      add(t, f.name, f.weight * (artist && t.some(x => x.artists.some(a => skip.has(a.toLowerCase()))) ? 2 : 1));
    } catch { failed++; }
    if (still() && ++n % 3 === 0 && songs.size) onSome(result());
  }, 3);                               // you are waiting for this one
  // tempo, year and popularity come last: a hundred songs at a time is much faster than one radio at a time
  if (still()) await details([...songs.keys()], () => { if (still()) onSome(result()); });
  if (!songs.size && failed) throw new Error('Spotify did not answer. Try again.');
  return still() ? result() : null;
}
