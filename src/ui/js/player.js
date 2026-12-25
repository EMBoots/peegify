// Playback. Windows' media session says what is playing and where; Spotify's CLI does the rest.
//
// The CLI's own "play this list" cannot start at song 7, sometimes does not start at song 1 either, and can throw away your queue
// (all seen on 1.3.14). So Peegify keeps the order itself (the "flow"): it plays one song and always has the next few waiting in
// Spotify's own queue.
import { call, cli, cliJson, on } from './bridge.js';
import { detail, details, kind, meta, tracksOf } from './data.js';
import { save, settings } from './store.js';
import { toast } from './ui.js';

export const P = { uri: '', name: '', artist: '', playing: false, duration: 0, shuffle: false, repeat: 'off', volume: 50, devices: [], next: [], context: null, liked: false, live: false, ready: false };
export const flow = { on: false, list: [], natural: [], idx: 0, fed: 0, ctx: null, shuffle: false, seen: false, since: 0, gen: 0 };
let solo = null;                     // solo.js, when Peegify plays by itself instead of through the Spotify app
export const playSolo = s => { solo = s; };
let fromQueue = '';                  // the current song, if it came out of the queue
let changing = 0;                    // a new list is starting and the queue still holds the old one
let ours = [];                       // songs Peegify put in Spotify's queue that have not played yet
const AHEAD = 3;
const subs = new Set();
export const onPlayer = fn => subs.add(fn);
export const tell = what => subs.forEach(fn => fn(what));

// ------------------------------------------------------------ clock
let anchor = { pos: 0, at: Date.now() }, seen = {};
export const position = () => {
  const p = P.playing ? anchor.pos + Date.now() - anchor.at : anchor.pos;
  return Math.max(0, Math.min(p, P.duration || p));
};

export const setClock = pos => { anchor = { pos, at: Date.now() }; };

function onMedia(d) {
  P.live = d.has;
  if (!d.has) { P.playing = false; tell('state'); return; }
  if (d.position !== seen.position || d.updated !== seen.updated) anchor = { pos: d.position, at: Math.min(d.updated, Date.now()) };
  else if (d.playing !== P.playing) anchor = { pos: position(), at: Date.now() };
  const changed = d.title !== seen.title || d.artist !== seen.artist;
  seen = d;
  P.playing = d.playing; P.duration = d.duration; P.repeat = d.repeat;
  P.shuffle = flow.on ? flow.shuffle : d.shuffle;
  tell('state');
  if (changed) sync();
}

// ------------------------------------------------------------ one thing at a time towards the queue
let chain = Promise.resolve();
const serial = fn => (chain = chain.then(fn).catch(e => toast(e.message, 'bad')));

let syncing = false, again = false;
export function sync() {
  if (solo) return;
  if (syncing) { again = true; return; }
  syncing = true;
  serial(async () => {
    try {
      for (let i = 0; i < 5; i++) {
        const [q, np] = await Promise.all([cliJson('queue', 'list'), cliJson('now-playing')]);
        const cur = q.currently_playing;
        // the media session is a moment ahead of the CLI when a song changes
        if (P.live && cur && seen.title && cur.name !== seen.title && i < 4) { await new Promise(r => setTimeout(r, 350)); continue; }
        await settle(q, np.currently_playing);
        break;
      }
    } finally {
      syncing = false;
      if (again) { again = false; sync(); }
    }
  });
}

async function settle(q, np) {
  const cur = q.currently_playing;
  P.next = q.next_tracks || [];
  P.ready = true;
  if (!P.live) P.playing = !!np?.is_playing;
  if (!cur) { P.uri = P.name = P.artist = ''; tell('track'); return; }
  fromQueue = cur.provider === 'queue' ? cur.uri : '';
  resume(cur.uri); followFlow(cur.uri);
  if (!flow.on) P.context = np?.context_description ? { name: np.context_description, uri: P.context?.name === np.context_description ? P.context.uri : '' } : null;
  const isNew = cur.uri !== P.uri || !P.name;
  Object.assign(P, { uri: cur.uri, name: cur.name || '', artist: cur.artist || '' });
  if (isNew) { tell('track'); checkLiked(cur.uri); detail(cur.uri).then(() => P.uri === cur.uri && tell('track')); }
  tell('queue');
  await topUp();
  details(P.next.slice(0, 50).map(t => t.uri)).then(() => tell('queue'));
}

// ------------------------------------------------------------ the flow
function followFlow(uri) {
  if (!flow.on) return;
  const queued = P.next.filter(t => t.provider === 'queue').map(t => t.uri);
  const left = [...queued];
  ours = ours.filter(u => { const i = left.indexOf(u); if (i < 0) return false; left.splice(i, 1); return true; });
  if (uri === flow.list[flow.idx]) { flow.seen = true; return; }
  const at = flow.list.indexOf(uri, flow.idx + 1);
  if (at > 0 && at < flow.fed) { flow.idx = at; flow.seen = true; return; }
  if (!flow.seen && Date.now() - flow.since < 8000) return;   // still changing over
  if (ours.length) return;                                    // a song you queued yourself is playing in between
  stopFlow();                                                 // something was started from another app or device
}
function stopFlow() {
  localStorage.removeItem('peegify.flow');
  flow.on = false; flow.gen++;
  P.shuffle = !!seen.shuffle;
  call('upcoming');
}
// Right after something new starts, Spotify's answer about the queue is incomplete for a moment. Wait until it says the same thing twice.
async function calmQueue(uri) {
  let before = -1, q = {};
  for (let i = 0; i < 8; i++) {
    q = await cliJson('queue', 'list');
    const n = (q.next_tracks || []).filter(t => t.provider === 'queue').length;
    if (n === before && (!uri || q.currently_playing?.uri === uri)) break;
    before = n;
    await new Promise(r => setTimeout(r, 300));
  }
  return q.next_tracks || [];
}
async function clearOurs(uri) {
  if (fromQueue) ours.push(fromQueue);                      // a queued song you cut short can come back to the front of the queue
  fromQueue = '';
  if (!ours.length) return;
  const q = await calmQueue(uri);
  for (let i = q.length - 1; i >= 0; i--) {
    const at = q[i].provider === 'queue' ? ours.indexOf(q[i].uri) : -1;
    if (at >= 0) { ours.splice(at, 1); await cli('queue', 'remove', i); }
  }
  ours = [];
}
async function topUp() {
  const gen = flow.gen;
  let added = false;
  while (flow.on && gen === flow.gen && ours.length < AHEAD) {
    if (flow.fed >= flow.list.length) {
      if (P.repeat !== 'context' || !flow.natural.length) break;
      flow.list.push(...(flow.shuffle ? mixUp(flow.natural) : flow.natural));
    }
    const uri = flow.list[flow.fed++];
    ours.push(uri);
    await cli('queue', 'add', uri);
    added = true;
  }
  if (flow.on && gen === flow.gen) call('upcoming', ...flow.list.slice(flow.fed, flow.fed + 25));
  if (added) { P.next = (await cliJson('queue', 'list')).next_tracks || []; tell('queue'); }
}

// A real shuffle: every order equally likely, then songs by the same artist are pulled apart where possible.
export function mixUp(uris) {
  const a = [...uris];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  const by = u => meta.get(u)?.artists?.[0]?.name;
  for (let i = 1; i < a.length; i++) {
    if (!by(a[i]) || by(a[i]) !== by(a[i - 1])) continue;
    for (let j = i + 1; j < Math.min(a.length, i + 40); j++) if (by(a[j]) !== by(a[i - 1])) { [a[i], a[j]] = [a[j], a[i]]; break; }
  }
  return a;
}

// closing Peegify leaves the music running; opening it again picks the same list back up
export const keep = () => localStorage.setItem('peegify.flow', JSON.stringify({ list: flow.list, natural: flow.natural, idx: flow.idx, ctx: flow.ctx, shuffle: flow.shuffle }));
let resumed = false;
function resume(uri) {
  if (resumed) return;
  resumed = true;
  let f; try { f = JSON.parse(localStorage.getItem('peegify.flow')); } catch { /* damaged: nothing to pick up */ }
  if (!f || flow.on) return;
  const queued = P.next.filter(t => t.provider === 'queue').map(t => t.uri), at = f.list.indexOf(uri, f.idx);
  ours = queued.filter(u => f.list.includes(u));          // whatever is left over gets cleared by the next thing you play
  if (at < 0) return;
  let fed = at + 1; for (const u of queued) if (u === f.list[fed]) fed++;
  Object.assign(flow, f, { on: true, idx: at, fed, seen: true, since: Date.now(), gen: flow.gen + 1 });
  P.context = f.ctx; P.shuffle = f.shuffle;
  tell('state');
}

function begin() {
  if (solo) { solo.begin(); return; }
  resumed = true; keep();
  const gen = ++flow.gen, uri = flow.list[flow.idx];
  Object.assign(flow, { on: true, seen: false, since: Date.now(), fed: flow.idx + 1 });
  P.shuffle = flow.shuffle; P.context = flow.ctx;
  showNow(uri);
  changing++;
  serial(async () => {
    if (gen !== flow.gen) return;                             // you already picked something else
    await cli('play', uri);
    await clearOurs(uri);
    await topUp();
  }).then(() => { changing--; sync(); });
}
export function showNow(uri, late) {
  const m = meta.get(uri);
  if (!m && !solo) return;
  Object.assign(P, { uri, name: m?.name || '…', artist: (m?.artists || []).map(a => a.name).join(', '), duration: m?.dur || 0 });
  if (!late) { P.playing = true; anchor = { pos: 0, at: Date.now() }; }
  tell('track'); tell('state');
  checkLiked(uri);
}

// ------------------------------------------------------------ starting things
export function playList(uris, index, ctx, opts = {}) {
  if (!uris.length) { toast('Nothing to play here'); return; }
  const shuffle = opts.shuffle ?? P.shuffle;
  remember(ctx);
  let list = [...uris], idx = Math.max(0, index);
  if (shuffle) { const first = index >= 0 ? list.splice(index, 1) : []; list = [...first, ...mixUp(list)]; idx = 0; }
  Object.assign(flow, { list, natural: [...uris], idx, ctx, shuffle });
  begin();
}
export function playTrack(uri) {
  if (solo) { solo.playTrack(uri); return; }
  localStorage.removeItem('peegify.flow');
  flow.on = false; const gen = ++flow.gen;
  P.context = null; call('upcoming');
  showNow(uri);
  serial(async () => { if (gen !== flow.gen) return; await cli('play', uri); await clearOurs(uri); }).then(sync);
}
export async function playUri(uri, name, shuffle) {
  if (['track', 'episode'].includes(kind(uri))) { playTrack(uri); return; }
  const r = await tracksOf(uri);
  await details(r.tracks.slice(0, 100).map(t => t.uri));
  playList(r.tracks.map(t => t.uri), shuffle ? -1 : 0, { uri, name: name || r.name }, { shuffle });
}
function remember(ctx) {
  if (!ctx?.uri) return;
  save({ recent: [{ uri: ctx.uri, name: ctx.plain || ctx.name }, ...settings.recent.filter(r => r.uri !== ctx.uri)].slice(0, 24) });
}

// ------------------------------------------------------------ transport
const media = async (what, value) => { if (!(await call('media', what, value ?? 0))) throw new Error('Spotify is not playing on this PC right now'); };
const quiet = p => p.catch(e => toast(e.message, 'bad'));

export function toggle() {
  if (solo) { solo.toggle(); return; }
  if (P.live) { quiet(media('toggle')); return; }
  quiet(cli(P.playing ? 'pause' : 'play').then(sync));
}
export function next() {
  if (solo) { solo.next(); return; }
  if (flow.on && (changing || !ours.length) && flow.idx + 1 < flow.list.length) { flow.idx++; begin(); return; }
  quiet(P.live ? media('next') : cli('next').then(sync));
}
export function previous() {
  if (solo) { solo.previous(); return; }
  if (position() > 3000 || (flow.on && flow.idx === 0)) { seek(0); return; }
  if (flow.on) { flow.idx--; begin(); return; }
  quiet(P.live ? media('previous') : cli('previous').then(sync));
}
export function seek(ms) {
  if (!P.uri) return;
  ms = Math.round(Math.max(0, Math.min(ms, P.duration || ms)));
  if (solo) { solo.seek(ms); return; }
  anchor = { pos: ms, at: Date.now() };
  tell('state');
  quiet(cli('seek', ms));
}
export function setShuffle(on) {
  if (solo) { solo.shuffle(on); return; }
  if (!flow.on) { quiet(P.live ? media('shuffle', on ? 1 : 0) : cli('shuffle', on ? 'on' : 'off')); P.shuffle = on; tell('state'); return; }
  const now = flow.list[flow.idx];
  flow.shuffle = P.shuffle = on;
  if (on) flow.list = [now, ...mixUp(flow.natural.filter(u => u !== now))]; else flow.list = [...flow.natural];
  flow.idx = Math.max(0, flow.list.indexOf(now));
  flow.fed = flow.idx + 1; flow.gen++;
  keep(); tell('state'); tell('queue');
  serial(async () => { await clearOurs(); await topUp(); });
}
export function cycleRepeat() {
  const order = ['off', 'context', 'track'], to = order[(order.indexOf(P.repeat) + 1) % 3];
  P.repeat = to; tell('state');
  if (solo) { solo.repeat(to); return; }
  quiet(cli('repeat', to));
}

let wanted = null, sending = false;
export async function setVolume(v) {
  P.volume = Math.round(Math.max(0, Math.min(100, v)));
  wanted = P.volume; tell('volume');
  if (sending) return;
  sending = true;
  try { while (wanted !== null) { const w = wanted; wanted = null; await (solo ? solo.volume(w) : cli('volume', (w / 100).toFixed(2))); } }
  catch (e) { toast(e.message, 'bad'); } finally { sending = false; }
}
export async function loadDevices() {
  const r = await cliJson('devices', 'list');
  P.devices = r.devices || [];
  const d = P.devices.find(x => x.is_active) || P.devices.find(x => x.is_self);
  if (d && !sending && !solo) P.volume = d.volume;
  tell('volume');
}
export const moveTo = d => quiet((solo ? solo.moved(d).then(done => done || cli('devices', 'transfer', d.device_id)) : cli('devices', 'transfer', d.device_id)).then(() => { toast('Playing on ' + d.name); setTimeout(() => { quiet(loadDevices()); sync(); }, 800); }));

// ------------------------------------------------------------ queue and likes
export const enqueue = (uri, name) => solo ? (solo.enqueue(uri), toast(`Added ${name} to the queue`)) : serial(async () => { await cli('queue', 'add', uri); toast(`Added ${name} to the queue`); }).then(sync);
export const playNext = (uri, name) => solo ? (solo.enqueue(uri, true), toast(`${name} plays next`)) : serial(async () => {
  await cli('queue', 'add', uri);
  const q = (await cliJson('queue', 'list')).next_tracks || [];
  const at = q.findLastIndex(t => t.provider === 'queue' && t.uri === uri);
  if (at > 0) await cli('queue', 'move', at, 0);
  toast(`${name} plays next`);
}).then(sync);
export const unqueue = i => solo ? solo.unqueue(i) : serial(() => cli('queue', 'remove', i)).then(sync);
export const moveQueued = (from, to) => solo ? solo.moveQueued(from, to) : serial(() => cli('queue', 'move', from, to)).then(sync);
export const playQueued = i => solo ? solo.playQueued(i) : serial(async () => { if (i) await cli('queue', 'move', i, 0); await media('next'); }).then(sync);
export function jumpFlow(i) { flow.idx = i; begin(); }
export function moveFlow(from, to) { flow.list.splice(to, 0, ...flow.list.splice(from, 1)); keep(); tell('queue'); }
export function dropFlow(i) { flow.list.splice(i, 1); keep(); tell('queue'); }

export async function checkLiked(uri) {
  try { const r = await cliJson('library', 'contains', uri); if (P.uri === uri) { P.liked = !!r.contains?.[uri]; tell('liked'); } } catch { /* the heart stays as it was */ }
}
export async function setLiked(uri, on, name) {
  if (uri === P.uri) { P.liked = on; tell('liked'); }
  try { await cli('library', on ? 'add' : 'remove', uri); toast(on ? `Liked ${name}` : `Removed ${name} from your Liked Songs`); }
  catch (e) { toast(e.message, 'bad'); if (uri === P.uri) { P.liked = !on; tell('liked'); } }
}

export async function startPlayer() {
  if (solo) { await solo.startSolo(); P.ready = true; loadDevices().catch(() => {}); return; }
  on('media', onMedia);
  onMedia(await call('media.state'));
  sync();
  loadDevices().catch(() => { /* asked again on the next focus */ });
  on('focus', () => { loadDevices().catch(() => {}); sync(); });
  // songs queued on your phone, or playing on another device, do not reach the media session
  setInterval(() => { if (document.hidden && !flow.on) return; sync(); loadDevices().catch(() => {}); }, 20000);
}
