// Peegify without the Spotify app: Spotify's official Web API, answering in the same shapes as Spotify's control tool,
// so the rest of the page does not need to know which of the two is there.
//
// Spotify counts requests per developer app, so whatever an answer says about songs is kept (learn), and long lists are only
// read again when they changed.
import { answerWith, call } from './bridge.js';
import { kind, learn, lookWith, meta, savedList, saveList } from './data.js';
import { settings } from './store.js';

export const self = { id: '' };                      // this Peegify, as a Spotify device
let busy = 0; const line = [];
const pause = ms => new Promise(r => setTimeout(r, ms));
const idOf = uri => uri.split(':').pop();
const q = o => '?' + Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');

export async function api(method, path, body) {
  if (busy >= 3) await new Promise(r => line.push(r)); else busy++;
  try {
    for (let go = 0; ; go++) {
      let r;
      try { r = await call('api', method, path, body === undefined ? null : JSON.stringify(body)); }
      catch (e) {
        if (e.message !== 'signin') throw new Error(e.message.startsWith('Spotify did not') ? e.message : 'Spotify cannot be reached. Check your internet connection.');
        document.dispatchEvent(new Event('signedout'));
        throw new Error('Peegify is signed out of Spotify');
      }
      let d = null; try { d = r.body ? JSON.parse(r.body) : null; } catch { /* some answers have no readable body */ }
      if (r.status < 300) return d;
      const e = d?.error || {}, spent = e.reason === 'QUOTA_EXCEEDED';
      if (r.status === 429 && !spent && go < 3 && r.wait <= 10) { await pause((r.wait || go + 1) * 1000); continue; }
      if (r.status >= 500 && method === 'GET' && go < 2) { await pause(600 * (go + 1)); continue; }
      throw Object.assign(new Error(r.status === 429 ? `Spotify wants a break from requests. Try again in ${r.wait > 90 ? Math.ceil(r.wait / 60) + ' minutes' : 'a minute'}.`
        : r.status === 403 && /premium/i.test(e.reason + e.message) ? 'Playing inside Peegify needs Spotify Premium' : r.status === 403 ? 'Spotify does not allow that: ' + (e.message || 'no reason given') : e.message || 'Spotify had a problem (' + r.status + ')'), { status: r.status });
    }
  } finally { const nextUp = line.shift(); if (nextUp) nextUp(); else busy--; }
}

// ------------------------------------------------------------ Spotify's objects, in Peegify's shape
const by = l => (l || []).map(a => ({ name: a.name, uri: a.uri || '' }));
const text = s => { const t = document.createElement('textarea'); t.innerHTML = String(s || '').replace(/<[^>]*>/g, ''); return t.value; };
const base = (o, more) => ({ uri: o.uri, at: Date.now(), name: o.name, image: o.images?.[0]?.url || '', desc: text(o.description), artists: [], album: null, dur: 0, bpm: 0, key: '', camelot: '', plays: 0, date: '', genres: '', listeners: 0, explicit: !!o.explicit, ...more });
const asArtist = o => base(o, { genres: (o.genres || []).join(', ') });
const asAlbum = o => base(o, { artists: by(o.artists), date: o.release_date || '' });
const asShow = o => base(o, { artists: o.publisher ? [{ name: o.publisher, uri: '' }] : [] });
const asPlaylist = o => base(o, { artists: o.owner ? [{ name: o.owner.display_name || o.owner.id, uri: 'spotify:user:' + o.owner.id }] : [] });
const asTrack = (o, album = o.album) => base(o, { image: album?.images?.[0]?.url || '', artists: by(o.artists), album: album ? { name: album.name, uri: album.uri } : null, dur: o.duration_ms || 0, date: album?.release_date || '' });
const asEpisode = (o, show = o.show) => base(o, { image: o.images?.[0]?.url || show?.images?.[0]?.url || '', album: show ? { name: show.name, uri: show.uri } : null, dur: o.duration_ms || 0, date: o.release_date || '' });
const as = { track: asTrack, album: asAlbum, artist: asArtist, playlist: asPlaylist, show: asShow, episode: asEpisode, audiobook: o => base(o, { artists: by(o.authors) }) };
const know = (type, list) => { const l = list.filter(o => o?.uri); learn(l.map(o => as[type](o))); return l; };

async function pages(path, limit, most = Infinity, first) {
  const at = offset => api('GET', path + (path.includes('?') ? '&' : '?') + `limit=${limit}&offset=${offset}`);
  const a = first || await at(0), rest = [];
  for (let o = limit; o < Math.min(a.total, most); o += limit) rest.push(at(o));
  return [a, ...await Promise.all(rest)].flatMap(p => p.items || []);
}

// ------------------------------------------------------------ looking things up by address
async function look(uris) {
  const g = {}, out = [];
  uris.forEach(u => (g[kind(u)] ||= []).push(u));
  const many = { track: ['/tracks', 100, 'tracks'], album: ['/albums', 20, 'albums'], artist: ['/artists', 50, 'artists'], episode: ['/episodes', 50, 'episodes'], show: ['/shows', 50, 'shows'] };
  const jobs = [];
  for (const [k, l] of Object.entries(g)) {
    if (k === 'liked') l.forEach(uri => out.push(base({ uri, name: 'Liked Songs', images: [{ url: 'https://misc.scdn.co/liked-songs/liked-songs-300.jpg' }] })));
    else if (k === 'playlist') l.forEach(u => jobs.push(api('GET', '/playlists/' + idOf(u) + q({ fields: 'uri,name,description,images,owner(id,display_name)' })).then(o => out.push(asPlaylist(o)), e => { if (e.status !== 404 && e.status !== 403) throw e; })));
    else if (many[k]) for (let i = 0; i < l.length; i += many[k][1]) {
      const part = l.slice(i, i + many[k][1]);
      // Spotify may answer with another release of the same song; it is still the one that was asked for
      jobs.push(api('GET', many[k][0] + q({ ids: part.map(idOf).join(',') })).then(r => r[many[k][2]].forEach((o, n) => { if (o) out.push({ ...as[k](o), uri: part[n] }); })));
    }
  }
  const done = await Promise.allSettled(jobs);
  const bad = done.find(j => j.status === 'rejected');
  out.partial = !!bad;
  if (bad && !out.length) throw bad.reason;
  return out;
}

// ------------------------------------------------------------ the songs of a playlist, album, podcast or Liked Songs
const song = (o, position) => ({ uri: o.uri, name: o.name, artists: (o.artists || []).map(a => a.name), album: o.album?.name || '', show_name: o.show?.name || '', description: text(o.description), position });
function songsOf(items) {                             // removed songs leave a hole: it counts as a position, but there is nothing to show
  const found = items.map((x, i) => [x?.item || x?.track, i]).filter(([o]) => o?.uri && !o.is_local);
  know('track', found.map(f => f[0]).filter(o => o.type !== 'episode')); know('episode', found.map(f => f[0]).filter(o => o.type === 'episode'));
  return found.map(([o, i]) => song(o, i));
}
async function getList(uri) {
  const id = idOf(uri), k = kind(uri);
  if (k === 'liked') {
    const first = await api('GET', '/me/tracks?limit=50&offset=0'), top = songsOf(first.items), old = await savedList(uri);
    let tracks = null;
    if (old?.tracks.length) {                         // new songs come in at the top; the rest is still what it was
      const n = top.findIndex(t => t.uri === old.tracks[0].uri);
      if (n >= 0 && old.total + n === first.total && top.slice(n).every((t, i) => old.tracks[i]?.uri === t.uri)) tracks = [...top.slice(0, n), ...old.tracks];
    }
    tracks ||= songsOf(await pages('/me/tracks', 50, Infinity, first));
    tracks.forEach((t, i) => { t.position = i; });
    saveList({ uri, total: first.total, tracks });
    return { uri, name: 'Liked Songs', description: '', is_owned: true, track_count: tracks.length, tracks };
  }
  if (k === 'album') {
    const a = await api('GET', '/albums/' + id), l = await pages(`/albums/${id}/tracks`, 50, Infinity, { ...a.tracks, total: a.tracks.total });
    know('album', [a]); learn(l.map(t => asTrack(t, a)));
    return { uri, name: a.name, description: '', is_owned: false, track_count: l.length, tracks: l.map((t, i) => song({ ...t, album: a }, i)) };
  }
  if (k === 'show') {
    const s = await api('GET', '/shows/' + id), l = (await pages(`/shows/${id}/episodes`, 50, 500)).filter(Boolean);
    know('show', [s]); learn(l.map(e => asEpisode(e, s)));
    return { uri, name: s.name, description: s.description, is_owned: false, track_count: l.length, tracks: l.map((e, i) => song({ ...e, show: s }, i)) };
  }
  if (k !== 'playlist') throw new Error('Peegify cannot open this kind of list');
  let p;
  try { p = await api('GET', '/playlists/' + id + q({ fields: 'uri,name,description,images,owner(id,display_name),snapshot_id,collaborative,public' })); }
  catch (e) { throw e.status === 404 || e.status === 403 ? new Error('Spotify only opens this playlist in its own app. Playlists made by Spotify, like Discover Weekly, are not available to other apps.') : e; }
  know('playlist', [p]);
  const old = await savedList(uri);
  let tracks = old && old.snapshot === p.snapshot_id && old.tracks.every(t => meta.has(t.uri)) ? old.tracks : null;
  if (!tracks) { tracks = songsOf(await pages(`/playlists/${id}/items?additional_types=track,episode`, 50)); saveList({ uri, snapshot: p.snapshot_id, tracks }); }
  return { uri, name: p.name, description: p.description, owner: p.owner?.id, is_owned: p.owner?.id === settings.user?.username, track_count: tracks.length, tracks: tracks.map(t => ({ ...t })) };
}
async function addSongs(uri, uris, position) {
  for (let i = 0; i < uris.length; i += 100) await api('POST', `/playlists/${idOf(uri)}/items`, { uris: uris.slice(i, i + 100), ...(position >= 0 ? { position: position + i } : {}) });
}
// The Web API removes a song by its address, which takes every copy of it. The copies that should stay go back to where they were.
async function removeAt(uri, position) {
  const l = await getList(uri), t = l.tracks.find(x => x.position === position);
  if (!t) throw new Error('This playlist changed in the meantime. Try again.');
  const stay = l.tracks.filter(x => x.uri === t.uri && x !== t).map(x => x.position > position ? x.position - 1 : x.position);
  await api('DELETE', `/playlists/${idOf(uri)}/items`, { items: [{ uri: t.uri }] });
  for (const at of stay) await addSongs(uri, [t.uri], at);
}

// ------------------------------------------------------------ library
async function libraryList() {
  const artists = async () => { const l = []; let after; do { const r = (await api('GET', '/me/following' + q({ type: 'artist', limit: 50, after }))).artists; l.push(...r.items); after = r.items.length ? r.cursors?.after : ''; } while (after); return l; };
  const [playlists, albums, follows, shows] = await Promise.all([pages('/me/playlists', 50), pages('/me/albums', 50), artists(), pages('/me/shows', 50)]);
  const row = (type, l) => know(type, l).map(o => ({ uri: o.uri, name: o.name, type, artists: (o.artists || []).map(a => a.name) }));
  return { items: [...row('playlist', playlists), ...row('album', albums.map(x => x.album)), ...row('artist', follows), ...row('show', shows.map(x => x.show))] };
}
let lastList = null;
async function folderList() {                         // folders as the Spotify app last showed them, new playlists on top
  const l = (await lastList).items.filter(i => i.type === 'playlist'), have = new Map(l.map(i => [i.uri, i]));
  let tree = []; try { tree = JSON.parse(localStorage.getItem('peegify.tree')) || []; } catch { /* damaged: no folders */ }
  const kept = tree.filter(i => i.type === 'folder' || have.has(i.uri)).map(i => i.type === 'folder' ? i : { ...i, name: have.get(i.uri).name }), seen = new Set(kept.map(i => i.uri));
  return { items: [...l.filter(i => !seen.has(i.uri)).map(i => ({ ...i, depth: 1 })), ...kept] };
}

// ------------------------------------------------------------ search
async function search(words, limit, type) {
  const types = type ? [type] : ['track', 'album', 'artist', 'playlist', 'show', 'episode'], size = Math.min(10, limit), out = { categories_order: [] };
  const get = offset => api('GET', '/search' + q({ q: words.slice(0, 250), type: types.join(','), limit: size, offset, best_match: offset ? undefined : true }));
  const all = [await get(0)];
  if (type) { const total = all[0][type + 's']?.total || 0, more = []; for (let o = size; o < Math.min(limit, total, 30); o += size) more.push(get(o)); all.push(...await Promise.all(more)); }
  for (const t of types) out[t + 's'] = know(t, all.flatMap(r => r[t + 's']?.items || [])).map(o => ({ uri: o.uri, name: o.name, artists: (o.artists || []).map(a => a.name), author: o.owner?.display_name || o.publisher || '', image: meta.get(o.uri)?.image || '' }));
  const best = all[0].best_match?.items?.[0], l = best && out[best.type + 's'];
  if (l) { const i = l.findIndex(x => x.uri === best.uri); if (i > 0) l.unshift(l.splice(i, 1)[0]); if (i >= 0) out.categories_order = [best.type + 's']; }
  return out;
}
export async function artistAlbums(uri) {
  const l = know('album', await pages(`/artists/${idOf(uri)}/albums?include_groups=album,single`, 10, 40));
  return l.map(o => ({ uri: o.uri, name: o.name, artists: o.artists.map(a => a.name) }));
}

// ------------------------------------------------------------ the control tool's commands
const flag = (a, name) => { const i = a.indexOf(name); return i < 0 ? undefined : a[i + 1]; };
async function answer(a) {
  const [cmd, sub, x] = a;
  switch (cmd + ' ' + (['library', 'playlist', 'folder', 'devices'].includes(cmd) ? sub : '')) {
    case 'me ': { const u = await api('GET', '/me'); return { username: u.id || idOf(u.uri), display_name: u.display_name }; }
    case 'search ': return search(sub, +flag(a, '--limit') || 10, flag(a, '--type'));
    case 'library list': return lastList = libraryList();
    case 'folder list': return folderList();
    case 'library contains': { const r = await api('GET', '/me/library/contains' + q({ uris: x })); return { contains: { [x]: !!r?.[0] } }; }
    case 'library add': return api('PUT', '/me/library' + q({ uris: x }));
    case 'library remove': return api('DELETE', '/me/library' + q({ uris: x }));
    case 'playlist get': return getList(x);
    case 'playlist create': return api('POST', '/me/playlists', { name: x, public: false });
    case 'playlist update': return api('PUT', '/playlists/' + idOf(x), { name: flag(a, '--name') });
    case 'playlist add': { const p = flag(a, '--position'); return addSongs(x, a.slice(3).filter(u => u.startsWith('spotify:')), p === undefined ? -1 : +p); }
    case 'playlist remove': return removeAt(x, +flag(a, '--positions'));
    case 'devices list': { const r = await api('GET', '/me/player/devices'); return { devices: r.devices.filter(d => d.id && !d.is_restricted).map(d => ({ device_id: d.id, name: d.name, volume: d.volume_percent ?? 100, is_active: d.is_active, is_self: d.id === self.id })) }; }
    case 'devices transfer': return api('PUT', '/me/player', { device_ids: [x], play: true });
  }
  throw new Error('Peegify cannot do that without the Spotify app');
}
export function useWeb() { answerWith(answer); lookWith(look); }
