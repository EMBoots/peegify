// Playback. Windows' media session (on a Mac, Spotify's own announcements) says what is playing and where; Spotify's CLI does the rest.
//
// The CLI's own "play this list" cannot start at song 7, sometimes does not start at song 1 either, and can throw away your queue
// (all seen on 1.3.14). So Peegify keeps the order itself (the "flow"): it plays one song and always has the next few waiting in
// Spotify's own queue.
import { call, cli, cliJson, on } from './bridge.js';
import { detail, details, kind, meta, tracksOf } from './data.js';
import { save, settings } from './store.js';
import { pc, toast } from './ui.js';

export const P = { uri: '', name: '', artist: '', playing: false, duration: 0, shuffle: settings.shuffle, repeat: 'off', volume: 50, setting: -1, devices: [], next: [], context: null, liked: false, live: false, ready: false };
export const flow = { on: false, list: [], natural: [], idx: 0, fed: 0, ctx: null, shuffle: false, seen: false, since: 0, gen: 0 };
let changing = 0;                    // a new list is starting and the queue still holds the old one
let starts = 0;                      // counts what you started, so only the newest one goes through
let ours = [];                       // songs Peegify put in Spotify's queue that have not played yet
// Both survive a restart. `mine`: songs you queued yourself, which stay when something new starts. `fed`: every song Peegify ever put in
// the queue; whatever is still there of those when something new starts is left over. Missing after an update from 0.4.3: then all of it is.
const stored = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
let mine = stored('peegify.mine') || [], fed = stored('peegify.fed'), guest = '';      // guest: the current song, if you queued it yourself
const keepMine = () => localStorage.setItem('peegify.mine', JSON.stringify(mine));
function feed(...uris) {
  const all = new Set(fed || []);
  for (const u of uris) { all.delete(u); all.add(u); }
  if (fed) localStorage.setItem('peegify.fed', JSON.stringify(fed = [...all].slice(-600)));
}
const drop = (list, uri) => { const i = list.indexOf(uri); if (i >= 0) list.splice(i, 1); return i >= 0; };
const inQueue = tracks => tracks.filter(t => t.provider === 'queue').map(t => t.uri);
const AHEAD = 3;
const subs = new Set();
export const onPlayer = fn => subs.add(fn);
const tell = what => subs.forEach(fn => fn(what));

// ------------------------------------------------------------ clock
let anchor = { pos: 0, at: Date.now() }, seen = {};
export const position = () => {
  const p = P.playing ? anchor.pos + Date.now() - anchor.at : anchor.pos;
  return Math.max(0, Math.min(p, P.duration || p));
};

function onMedia(d) {
  P.live = d.has;
  if (!d.has) { P.playing = false; tell('state'); return; }
  if (d.position !== seen.position || d.updated !== seen.updated) anchor = { pos: d.position, at: Math.min(d.updated, Date.now()) };
  else if (d.playing !== P.playing) anchor = { pos: position(), at: Date.now() };
  const changed = d.title !== seen.title || d.artist !== seen.artist, shuffled = seen.shuffle;
  seen = d;
  P.playing = d.playing; P.duration = d.duration; P.repeat = d.repeat;
  if (!flow.on && (shuffled === undefined ? d.playing : shuffled !== d.shuffle)) P.shuffle = d.shuffle;
  tell('state');
  if (changed) sync();
}

// ------------------------------------------------------------ one thing at a time towards the queue
let chain = Promise.resolve();
const serial = fn => (chain = chain.then(fn).catch(e => toast(e.message, 'bad')));

let syncing = false, again = false;
export function sync() {
  if (syncing) { again = true; return; }
  syncing = true;
  serial(async () => {
    try {
      for (let i = 0; i < 5; i++) {
        const [q, np] = await Promise.all([cliJson('queue', 'list'), cliJson('now-playing')]);
        const cur = q.currently_playing;
        // the media session is a moment ahead of the CLI when a song changes
        if (P.live && cur && seen.title && cur.name !== seen.title && i < 4) { await new Promise(r => setTimeout(r, 350)); continue; }
        if (cur && missing(q)) q.next_tracks = await calm();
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
  if (cur.uri !== guest) guest = '';
  // the song you queued yourself has its turn, unless it is also the next one of the list
  if (cur.uri !== P.uri && cur.provider === 'queue' && cur.uri !== ours[0] && drop(mine, cur.uri)) { guest = cur.uri; keepMine(); }
  resume(cur.uri); followFlow(cur.uri);
  const there = inQueue(P.next), had = mine.length;
  mine = mine.filter(u => drop(there, u)); if (mine.length !== had) keepMine();      // played or taken out somewhere else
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
  const left = inQueue(P.next);
  ours = ours.filter(u => drop(left, u));
  if (guest) return;
  if (uri === flow.list[flow.idx]) { flow.seen = true; return; }
  const at = flow.list.indexOf(uri, flow.idx + 1);
  if (at > 0 && at < flow.fed) { flow.idx = at; flow.seen = true; return; }
  if (!flow.seen && Date.now() - flow.since < 8000) return;   // still changing over
  if (ours.length) return;                                    // a song queued on your phone is playing in between
  stopFlow();                                                 // something was started from another app or device
}
function stopFlow() {
  localStorage.removeItem('peegify.flow');
  flow.on = false; flow.gen++;
  if (P.live) P.shuffle = !!seen.shuffle;
  call('upcoming');
}
// For up to a second after a song changes, Spotify's answer about the queue holds only its first 3 songs. Taking that for the whole queue
// made Peegify forget its own songs and add them again. So an answer without the songs that must be there is not believed until it has
// stayed the same for a while.
function missing(q) {
  const now = q.currently_playing?.uri, left = [...inQueue(q.next_tracks || []), now];
  return [...ours.slice(ours.indexOf(now) + 1), ...mine].some(u => !drop(left, u));
}
async function calm(uri) {
  let before = '', since = Date.now(), q = {};
  const start = starts;
  for (let i = 0; i < 25 && start === starts; i++) {                 // something newer waits for this: stop looking
    q = await cliJson('queue', 'list');
    const next = q.next_tracks || [], now = inQueue(next).join();
    if (now !== before || (uri && q.currently_playing?.uri !== uri)) { before = now; since = Date.now(); }
    else if (Date.now() - since > (next.length <= 10 || missing(q) ? 1500 : uri ? 900 : 250)) break;
    await new Promise(r => setTimeout(r, 150));
  }
  return q.next_tracks || [];
}
// what is left in the queue of something you played before: everything Peegify put there, but not the songs you queued yourself
function leftovers(tracks) {
  const yours = [...mine];
  return tracks.map((t, i) => t.provider === 'queue' && !drop(yours, t.uri) && (!fed || fed.includes(t.uri)) ? i : -1).filter(i => i >= 0);
}
async function clearOld(uri) {
  const start = starts;
  ours = [];
  for (let round = 0; round < 4; round++) {
    const old = leftovers(await calm(uri));
    if (start !== starts) return;                             // the newer one clears everything
    if (!old.length) break;
    for (const i of old.reverse()) await cli('queue', 'remove', i);      // from the back, so the numbers in front stay right
  }
  if (!fed) { fed = []; feed(); }
  flow.fed = flow.idx + 1;                                    // a refresh in between may have fed songs that were just cleared
}
async function topUp(gen = flow.gen) {
  let added = false;
  while (flow.on && gen === flow.gen && ours.length < AHEAD) {
    if (flow.fed >= flow.list.length) {
      if (P.repeat !== 'context' || !flow.natural.length) break;
      flow.list.push(...(flow.shuffle ? mixUp(flow.natural) : flow.natural));
    }
    const uri = flow.list[flow.fed++];
    ours.push(uri); feed(uri);
    await cli('queue', 'add', uri);
    added = true;
  }
  if (flow.on && gen === flow.gen) { const next = flow.list.slice(flow.fed, flow.fed + 25); feed(...next); call('upcoming', ...next); }
  if (added) { P.next = await calm(); tell('queue'); }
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
const keep = () => localStorage.setItem('peegify.flow', JSON.stringify({ list: flow.list, natural: flow.natural, idx: flow.idx, ctx: flow.ctx, shuffle: flow.shuffle }));
let resumed = false;
function resume(uri) {
  if (resumed) return;
  resumed = true;
  let f; try { f = JSON.parse(localStorage.getItem('peegify.flow')); } catch { /* damaged: nothing to pick up */ }
  if (!f || flow.on) return;
  const yours = [...mine], queued = inQueue(P.next).filter(u => !drop(yours, u)), at = f.list.indexOf(uri, f.idx);
  if (at < 0) return;
  ours = [];
  let fed = at + 1; for (const u of queued) if (u === f.list[fed]) { ours.push(u); fed++; }          // the rest is left over: the next thing you play clears it
  Object.assign(flow, f, { on: true, idx: at, fed, seen: true, since: Date.now(), gen: flow.gen + 1 });
  P.context = f.ctx; P.shuffle = f.shuffle;
  tell('state');
}

function begin() {
  resumed = true; keep();
  const start = ++starts, gen = ++flow.gen, uri = flow.list[flow.idx];
  Object.assign(flow, { on: true, seen: false, since: Date.now(), fed: flow.idx + 1 });
  P.shuffle = flow.shuffle; P.context = flow.ctx;
  tidy();
  showNow(uri);
  changing++;
  serial(async () => {
    if (start !== starts) return;                             // you already picked something else
    await cli('play', uri);
    if (start !== starts) return;
    await clearOld(uri);
    await topUp(gen);
  }).then(() => { changing--; sync(); });
}
// the panel shows the new queue at once, while Spotify's is still being cleared
function tidy() { const old = new Set(leftovers(P.next)); guest = ''; P.next = P.next.filter((t, i) => t.provider === 'queue' && !old.has(i)); tell('queue'); }
function showNow(uri) {
  const m = meta.get(uri);
  if (!m) return;
  Object.assign(P, { uri, name: m.name, artist: m.artists.map(a => a.name).join(', '), duration: m.dur, playing: true });
  anchor = { pos: 0, at: Date.now() };
  tell('track'); tell('state');
  checkLiked(uri);
}

// ------------------------------------------------------------ starting things
// index -1: from the top, or anywhere when shuffle is on
export function playList(uris, index, ctx, opts = {}) {
  if (!uris.length) { toast('Nothing to play here'); return; }
  const shuffle = opts.shuffle ?? P.shuffle;
  if (shuffle !== settings.shuffle) save({ shuffle });
  remember(ctx);
  let list = [...uris], idx = Math.max(0, index);
  if (shuffle) { const first = index >= 0 ? list.splice(index, 1) : []; list = [...first, ...mixUp(list)]; idx = 0; }
  Object.assign(flow, { list, natural: [...uris], idx, ctx, shuffle });
  begin();
}
export function playTrack(uri) {
  localStorage.removeItem('peegify.flow');
  flow.on = false; flow.gen++; const start = ++starts;
  P.context = null; call('upcoming');
  tidy();
  showNow(uri);
  serial(async () => { if (start !== starts) return; await cli('play', uri); if (start === starts) await clearOld(uri); }).then(sync);
}
export async function playUri(uri, name, shuffle) {
  if (['track', 'episode'].includes(kind(uri))) { playTrack(uri); return; }
  const r = await tracksOf(uri);
  await details(r.tracks.slice(0, 100).map(t => t.uri));
  playList(r.tracks.map(t => t.uri), -1, { uri, name: name || r.name }, { shuffle });
}
export function remember(ctx) {
  if (!ctx?.uri) return;
  save({ recent: [{ uri: ctx.uri, name: ctx.plain || ctx.name }, ...settings.recent.filter(r => r.uri !== ctx.uri)].slice(0, 24) });
}

// ------------------------------------------------------------ transport
const media = async (what, value) => { if (!(await call('media', what, value ?? 0))) throw new Error('Spotify is not playing on this ' + pc + ' right now'); };
const quiet = p => p.catch(e => toast(e.message, 'bad'));

export function toggle() {
  if (P.live) { quiet(media('toggle')); return; }
  quiet(cli(P.playing ? 'pause' : 'play').then(sync));
}
export function next() {
  if (flow.on && (changing || !ours.length) && flow.idx + 1 < flow.list.length) { flow.idx++; begin(); return; }
  quiet(P.live ? media('next') : cli('next').then(sync));
}
export function previous() {
  if (position() > 3000 || (flow.on && flow.idx === 0)) { seek(0); return; }
  if (flow.on) { flow.idx--; begin(); return; }
  quiet(P.live ? media('previous') : cli('previous').then(sync));
}
export function seek(ms) {
  if (!P.uri) return;
  ms = Math.round(Math.max(0, Math.min(ms, P.duration || ms)));
  anchor = { pos: ms, at: Date.now() };
  tell('state');
  quiet(cli('seek', ms));
}
export function setShuffle(on) {
  save({ shuffle: on });
  // with nothing playing it counts for the next thing you play
  if (!flow.on) { P.shuffle = on; tell('state'); if (P.uri) quiet(P.live ? media('shuffle', on ? 1 : 0) : cli('shuffle', on ? 'on' : 'off')); return; }
  const now = flow.list[flow.idx];
  flow.shuffle = P.shuffle = on;
  if (on) flow.list = [now, ...mixUp(flow.natural.filter(u => u !== now))]; else flow.list = [...flow.natural];
  flow.idx = Math.max(0, flow.list.indexOf(now));
  flow.fed = flow.idx + 1; const gen = ++flow.gen, playing = guest;
  keep(); tidy(); guest = playing; tell('state');
  serial(async () => { if (gen !== flow.gen) return; await clearOld(); await topUp(gen); });
}
export function cycleRepeat() {
  const order = ['off', 'context', 'track'], to = order[(order.indexOf(P.repeat) + 1) % 3];
  P.repeat = to; tell('state');
  quiet(cli('repeat', to));
}

let wanted = null, sending = false;
export async function setVolume(v) {
  P.volume = Math.round(Math.max(0, Math.min(100, v)));
  wanted = P.volume; tell('volume');
  if (sending) return;
  sending = true;
  try { while (wanted !== null) { const w = wanted; wanted = null; await cli('volume', (w / 100).toFixed(2)); } }
  catch (e) { toast(e.message, 'bad'); } finally { sending = false; }
}
export async function loadDevices() {
  const [r, setting] = await Promise.all([cliJson('devices', 'list'), call('spotify.quality', settings.user?.username || '')]);
  P.setting = setting;
  P.devices = r.devices || [];
  const d = P.devices.find(x => x.is_active) || P.devices.find(x => x.is_self);
  if (d && !sending) P.volume = d.volume;
  tell('volume');
}
export const moveTo = d => quiet(cli('devices', 'transfer', d.device_id).then(() => { toast('Playing on ' + d.name); setTimeout(() => { quiet(loadDevices()); sync(); }, 800); }));

// ------------------------------------------------------------ queue and likes
export const enqueue = (uri, name) => serial(async () => { await cli('queue', 'add', uri); mine.push(uri); keepMine(); toast(`Added ${name} to the queue`); }).then(sync);
// While an album or playlist started in Spotify itself plays, taking a song out of the queue or moving one (CLI 1.3.14) turns the whole
// queue into songs of that list, behind its next song. So there the queue is taken out completely and added again in the new order.
const upNext = async () => (await cliJson('queue', 'list')).next_tracks || [];
async function reorder(change) {
  const was = inQueue(await calm()), want = change([...was]);
  let k = 0; while (k < was.length && was[k] === want[k]) k++;
  if (k < was.length) { if (!flow.on) k = 0; await takeOut(was.slice(k), k, was.length + 1); }
  for (const uri of want.slice(k)) await cli('queue', 'add', uri);
}
async function takeOut(uris, from, to) {
  while (uris.length) {
    const q = await upNext(), i = q.slice(0, to).findLastIndex((t, n) => n >= from && uris.includes(t.uri));
    if (i < 0) return;
    uris.splice(uris.indexOf(q[i].uri), 1);
    await cli('queue', 'remove', i);
  }
}
const lift = (from, to) => a => { a.splice(to, 0, ...a.splice(from, 1)); return a; };
export const playNext = (uri, name) => serial(async () => { await reorder(a => [uri, ...a]); mine.push(uri); keepMine(); toast(`${name} plays next`); }).then(sync);
export const unqueue = i => { const [t] = P.next.splice(i, 1); if (drop(mine, t.uri)) keepMine(); else drop(ours, t.uri); return serial(() => reorder(a => a.filter((_, n) => n !== i))).then(sync); };
export const moveQueued = (from, to) => { lift(from, to)(P.next); tell('queue'); return serial(() => reorder(lift(from, to))).then(sync); };
export const playQueued = i => serial(async () => { await reorder(lift(i, 0)); if (P.live) await media('next'); else await cli('next'); }).then(sync);
export function jumpFlow(i) { flow.idx = i; begin(); }
export function moveFlow(from, to) { flow.list.splice(to, 0, ...flow.list.splice(from, 1)); keep(); tell('queue'); }
export function dropFlow(i) { flow.list.splice(i, 1); keep(); tell('queue'); }

async function checkLiked(uri) {
  try { const r = await cliJson('library', 'contains', uri); if (P.uri === uri) { P.liked = !!r.contains?.[uri]; tell('liked'); } } catch { /* the heart stays as it was */ }
}
export async function setLiked(uri, on, name) {
  if (uri === P.uri) { P.liked = on; tell('liked'); }
  try { await cli('library', on ? 'add' : 'remove', uri); toast(on ? `Liked ${name}` : `Removed ${name} from your Liked Songs`); }
  catch (e) { toast(e.message, 'bad'); if (uri === P.uri) { P.liked = !on; tell('liked'); } }
}

export async function startPlayer() {
  on('media', onMedia);
  onMedia(await call('media.state'));
  sync();
  loadDevices().catch(() => { /* asked again on the next focus */ });
  on('focus', () => { loadDevices().catch(() => {}); sync(); });
  // songs queued on your phone, or playing on another device, do not reach the media session
  setInterval(() => { if (document.hidden && !flow.on) return; sync(); loadDevices().catch(() => {}); }, 20000);
}
