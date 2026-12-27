// What Peegify knows about songs, albums, artists and playlists. Details are looked up 100 at a time and kept for a month.
import { cliJson } from './bridge.js';

export const meta = new Map();
const KEEP = 30 * 864e5;
const FIELDS = 'duration,content_ratings,genres,total_plays,formats,release_date,bpm,key,mode,camelot_key,monthly_listeners';
let db = null;

export function openCache() {
  return new Promise(done => {
    const r = indexedDB.open('peegify', 2);
    r.onupgradeneeded = e => { if (e.oldVersion < 1) r.result.createObjectStore('meta', { keyPath: 'uri' }); r.result.createObjectStore('kept'); };
    r.onerror = () => done();                         // no cache, only slower
    r.onsuccess = () => {
      db = r.result;
      const all = db.transaction('meta').objectStore('meta').getAll();
      all.onerror = () => done();
      all.onsuccess = () => {
        const old = [];
        for (const e of all.result) if (Date.now() - e.at < KEEP && 'lossless' in e) meta.set(e.uri, e); else old.push(e.uri);
        if (old.length) { const s = db.transaction('meta', 'readwrite').objectStore('meta'); old.forEach(u => s.delete(u)); }
        done();
      };
    };
  });
}

// bigger things to remember, by name
export const recall = name => new Promise(done => {
  if (!db) { done(null); return; }
  const r = db.transaction('kept').objectStore('kept').get(name);
  r.onsuccess = () => done(r.result || null); r.onerror = () => done(null);
});
export const store = (name, value) => { if (db) db.transaction('kept', 'readwrite').objectStore('kept').put(value, name); };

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
    lossless: /LOSSLESS/.test(m.formats || ''), explicit: /explicit/i.test(m.content_ratings || ''),
  };
}

const asked = new Map();
const unknown = new Set();                            // Spotify answered, but does not know these: no use asking again
export async function details(uris, onBatch) {
  const want = [...new Set(uris)].filter(u => u && !meta.has(u) && !unknown.has(u));
  const news = want.filter(u => !asked.has(u));
  const jobs = new Set(want.map(u => asked.get(u)).filter(Boolean));
  for (let i = 0; i < news.length; i += 100) {
    const part = news.slice(i, i + 100);
    const job = cliJson('lookup', ...part, '--fields', FIELDS).then(r => {
      const found = (r.entities || []).filter(e => e.name).map(tidy);
      found.forEach(e => meta.set(e.uri, e));
      part.forEach(u => { if (!meta.has(u)) unknown.add(u); });
      if (db && found.length) { const s = db.transaction('meta', 'readwrite').objectStore('meta'); found.forEach(e => s.put(e)); }
      onBatch?.();
    }).catch(() => { /* rows keep the basics they came with */ }).finally(() => part.forEach(u => asked.delete(u)));
    part.forEach(u => asked.set(u, job));
    jobs.add(job);
  }
  await Promise.all(jobs);
}
export const detail = async uri => { await details([uri]); return meta.get(uri) || null; };
export const forget = uri => { meta.delete(uri); unknown.delete(uri); if (db) db.transaction('meta', 'readwrite').objectStore('meta').delete(uri); };

// ------------------------------------------------------------ lists and library
export const isUser = uri => /^spotify:user:[^:]+$/.test(uri || '');
export const kind = uri => /:collection$/.test(uri) ? 'liked' : (uri || '').split(':')[1] || '';
export async function tracksOf(uri, limit = 10000) {
  const r = await cliJson('playlist', 'get', uri, '--limit', limit);
  r.tracks = (r.tracks || []).map((t, i) => ({
    uri: t.uri, name: t.name, artists: t.artists || [], artist: (t.artists || []).join(', ') || t.show_name || '', album: t.album || t.show_name || '', pos: t.position ?? i, desc: t.description || '',
  }));
  r.description = plain(r.description);
  return r;
}

export const library = { items: [], tree: [], ready: false };
export async function loadLibrary() {
  const [list, tree] = await Promise.all([cliJson('library', 'list', '--limit', 5000), cliJson('folder', 'list', '--recursive')]);
  // playlists their owner deleted stay in the library without a name; there is nothing left to show
  library.tree = (tree.items || []).filter(i => i.name);
  library.items = (list.items || []).filter(i => i.type !== 'folder' && i.name);
  // the list leaves out what is inside a folder
  const listed = new Set(library.items.map(i => i.uri));
  library.items.push(...library.tree.filter(i => i.type === 'playlist' && !listed.has(i.uri)).map(i => ({ uri: i.uri, name: i.name, type: i.type, artists: [] })));
  library.ready = true;
  await details(library.items.map(i => i.uri));
}
export const inLibrary = uri => library.items.some(i => i.uri === uri);
