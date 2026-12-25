// What Peegify knows about songs, albums, artists and playlists. Details are looked up 100 at a time and kept for a month.
import { call, cliJson } from './bridge.js';
import { settings } from './store.js';

export const meta = new Map();
const KEEP = 30 * 864e5;
const KNOWS = ['bpm', 'key', 'camelot', 'plays', 'genres', 'listeners'];      // only the Spotify app tells these
const FIELDS = 'duration,content_ratings,genres,total_plays,release_date,bpm,key,mode,camelot_key,monthly_listeners';
let db = null;

export function openCache() {
  return new Promise(done => {
    const r = indexedDB.open('peegify', 2);
    r.onupgradeneeded = () => { for (const n of ['meta', 'lists']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'uri' }); };
    r.onerror = () => done();                         // no cache, only slower
    r.onsuccess = () => {
      db = r.result;
      const all = db.transaction('meta').objectStore('meta').getAll();
      all.onerror = () => done();
      all.onsuccess = () => {
        const old = [];
        for (const e of all.result) if (Date.now() - e.at < KEEP || (settings.engine === 'web' && e.bpm)) meta.set(e.uri, e); else old.push(e.uri);
        if (old.length) { const s = db.transaction('meta', 'readwrite').objectStore('meta'); old.forEach(u => s.delete(u)); }
        done();
      };
    };
  });
}

const decoder = document.createElement('textarea');
export const plain = s => { decoder.innerHTML = String(s || '').replace(/<[^>]*>/g, ''); return decoder.value; };

export const image = (src, size = 300) => {
  if (!src) return '';
  let u = src.startsWith('spotify:image:') ? 'https://i.scdn.co/image/' + src.slice(14) : src;
  if (!u.startsWith('https://')) return '';
  // the same picture exists in several sizes, told apart by this code
  u = u.replace(/ab67616d0000(4851|1e02|b273)/, 'ab67616d0000' + (size > 300 ? 'b273' : size > 64 ? '1e02' : '4851'));
  return u.replace(/ab6761610000(f178|5174|e5eb)/, 'ab6761610000' + (size > 320 ? 'e5eb' : size > 160 ? '5174' : 'f178'));
};

function tidy(e) {
  const m = Object.fromEntries((e.metadata || []).map(x => [x.field, x.value]));
  return {
    uri: e.uri, at: Date.now(), name: e.name, image: e.image_url || '', desc: plain(e.description),
    artists: (e.contributors || []).map(c => ({ name: c.name, uri: c.uri || '' })), album: e.parent || null,
    dur: +m.duration || 0, bpm: Math.round(+m.bpm) || 0, key: m.key ? m.key + (m.mode === 'minor' ? 'm' : '') : '', camelot: m.camelot_key || '',
    plays: +m.total_plays || 0, date: m.release_date || '', genres: m.genres || '', listeners: +m.monthly_listeners || 0,
    explicit: /explicit/i.test(m.content_ratings || ''),
  };
}

// remember what an answer said about songs, albums and so on, without losing what only the Spotify app knows
export function learn(list) {
  const fresh = list.filter(e => e?.uri && e.name);
  for (const e of fresh) { const old = meta.get(e.uri); if (old) for (const k of KNOWS) e[k] ||= old[k]; meta.set(e.uri, e); }
  if (db && fresh.length) { const s = db.transaction('meta', 'readwrite').objectStore('meta'); fresh.forEach(e => s.put(e)); }
}
export const savedList = uri => new Promise(done => { if (!db) { done(null); return; } const r = db.transaction('lists').objectStore('lists').get(uri); r.onsuccess = () => done(r.result || null); r.onerror = () => done(null); });
export const saveList = l => { if (db) db.transaction('lists', 'readwrite').objectStore('lists').put(l); };

const asked = new Map();
const unknown = new Set();                            // Spotify answered, but does not know these: no use asking again
let look = null;                                      // web.js puts its own way of looking things up here
export const lookWith = fn => { look = fn; };
export async function details(uris, onBatch) {
  const want = [...new Set(uris)].filter(u => u && !meta.has(u) && !unknown.has(u));
  const news = want.filter(u => !asked.has(u));
  const jobs = new Set(want.map(u => asked.get(u)).filter(Boolean));
  for (let i = 0; i < news.length; i += 100) {
    const part = news.slice(i, i + 100);
    const job = (look ? look(part) : cliJson('lookup', ...part, '--fields', FIELDS).then(r => (r.entities || []).map(tidy))).then(found => {
      learn(found);
      part.forEach(u => { if (!meta.has(u) && !found.partial) unknown.add(u); });
      onBatch?.();
    }).catch(() => { /* rows keep the basics they came with */ }).finally(() => part.forEach(u => asked.delete(u)));
    part.forEach(u => asked.set(u, job));
    jobs.add(job);
  }
  await Promise.all(jobs);
}
// Tempo, key and plays only come from the Spotify app. While Peegify plays by itself, it asks the app for them if that happens to be open.
let appOpen = { at: 0, is: false };
const tried = new Set();
export async function enrich(uris) {
  if (!look) return;
  const want = [...new Set(uris)].filter(u => kind(u) === 'track' && !meta.get(u)?.bpm && !tried.has(u));
  if (!want.length) return;
  if (Date.now() - appOpen.at > 20000) appOpen = { at: Date.now(), is: await call('spotify.running').catch(() => false) };
  if (!appOpen.is) return;
  for (let i = 0; i < want.length; i += 100) {
    const part = want.slice(i, i + 100);
    try {
      const r = await call('cli', 'lookup', ...part, '--fields', FIELDS, '--format', 'json');
      if (r.code) return;
      learn((JSON.parse(r.out).entities || []).map(tidy)); part.forEach(u => tried.add(u));
    } catch { return; }                               // the app is starting or closing; asked again next time
  }
}
export const detail = async uri => { await details([uri]); return meta.get(uri) || null; };
export const forget = uri => { meta.delete(uri); unknown.delete(uri); if (db) db.transaction('meta', 'readwrite').objectStore('meta').delete(uri); };

// ------------------------------------------------------------ lists and library
export const kind = uri => /:collection$/.test(uri) ? 'liked' : (uri || '').split(':')[1] || '';
export async function tracksOf(uri) {
  const r = await cliJson('playlist', 'get', uri, '--limit', 10000);
  r.tracks = (r.tracks || []).map((t, i) => ({
    uri: t.uri, name: t.name, artist: (t.artists || []).join(', ') || t.show_name || '', album: t.album || t.show_name || '', pos: t.position ?? i, desc: t.description || '',
  }));
  r.description = plain(r.description);
  return r;
}

export const library = { items: [], tree: [], ready: false };
export async function loadLibrary() {
  const [list, tree] = await Promise.all([cliJson('library', 'list', '--limit', 5000), cliJson('folder', 'list', '--recursive')]);
  // playlists their owner deleted stay in the library without a name; there is nothing left to show
  library.items = (list.items || []).filter(i => i.type !== 'folder' && i.name);
  library.tree = (tree.items || []).filter(i => i.name);
  if (!look) localStorage.setItem('peegify.tree', JSON.stringify(library.tree));   // the Web API does not know playlist folders
  library.ready = true;
  await details(library.items.map(i => i.uri));
}
export const inLibrary = uri => library.items.some(i => i.uri === uri);
