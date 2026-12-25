// Playing without the Spotify app. Peegify keeps the whole order itself: your queue (P.next) and the list you started (flow).
// Spotify only ever knows the current song and, for the last seconds of it, the one that follows. So anything can be changed at any
// moment, and one song still runs into the next without a gap.
import { call, cliJson, on } from './bridge.js';
import { detail, details, enrich, meta } from './data.js';
import { flow, keep, loadDevices, mixUp, onPlayer, P, checkLiked, position, setClock, showNow, tell } from './player.js';
import { save, settings } from './store.js';
import { toast } from './ui.js';
import * as W from './webplayer.js';

const LEAD = 12000;                  // hand over the next song this long before the end
let cold = false;                    // the last song from last time is on show, but Spotify has not been asked to play it yet
let want = null;                     // { uri, at }: asked for, not confirmed yet
let fed = null;                      // { uri, from, idx }: handed over, plays when this song ends
let leftovers = [];                  // handed over, but then something else was picked: skipped when they come up
const passing = new Map();           // songs on their way out, until when: news about them may still arrive late
const going = uri => Date.now() < (passing.get(uri) || 0), out = (uri, ms) => { if (uri) passing.set(uri, Date.now() + ms); };
let last = { uri: '', pos: 0 }, flops = 0, over = 0, shownOn = '', feeding = false, unfeedable = '';

const bad = e => toast(e.message, 'bad');
// Spotify may play another release of the same song, under another address
const isSong = (uri, s) => { const m = meta.get(uri); return !!uri && (uri === s.uri || uri === s.alt || (!!m && !!s.name && m.name === s.name && (!m.artists[0] || s.artist.includes(m.artists[0].name)))); };
function pass(s) {                   // true: this is a song that should not play, and it is on its way out
  if (going(s.uri)) return true;
  const i = leftovers.findIndex(u => isSong(u, s));
  if (i < 0) return false;
  leftovers.splice(i, 1); out(s.uri, 5000);
  return true;
}
const row = uri => { const m = meta.get(uri); return { uri, name: m?.name || '', artist: (m?.artists || []).map(a => a.name).join(', '), provider: 'queue' }; };

// ------------------------------------------------------------ what comes next
function following(byItself) {
  if (byItself && P.repeat === 'track') return { uri: P.uri, from: 'again' };
  if (P.next.length) return { uri: P.next[0].uri, from: 'queue' };
  if (!flow.on) return byItself && P.repeat === 'context' ? { uri: P.uri, from: 'again' } : null;
  if (flow.idx + 1 >= flow.list.length) {
    if (P.repeat !== 'context' || !flow.natural.length) return null;
    flow.list.push(...(flow.shuffle ? mixUp(flow.natural) : flow.natural));
  }
  return { uri: flow.list[flow.idx + 1], from: 'flow' };
}
function take(it) {                  // it plays now
  if (it.from === 'queue') { const i = P.next.findIndex(t => t.uri === it.uri); if (i >= 0) P.next.splice(i, 1); }
  if (it.from === 'flow') { const i = flow.list.indexOf(it.uri, flow.idx + 1); if (i >= 0) flow.idx = i; flow.fed = flow.idx + 1; }
  remember();
}
function remember() {
  if (flow.on) keep(); else localStorage.removeItem('peegify.flow');
  place();
}
export function place() {            // where in which song, for the next start
  localStorage.setItem('peegify.now', JSON.stringify({ uri: P.uri, name: P.name, artist: P.artist, dur: P.duration, pos: position(), queue: P.next.map(t => t.uri) }));
}

// ------------------------------------------------------------ starting a song
function start(uri, pos = 0) {
  cold = false; unfeedable = ''; const ask = want = { uri, at: Date.now() };
  if (fed) { leftovers.push(fed.uri); fed = null; }
  if (P.uri !== uri) out(P.uri, 3000);
  passing.delete(uri);
  showNow(uri); setClock(pos); last = { uri, pos };
  remember(); tell('queue');
  W.play(uri, pos).catch(e => { if (want !== ask) return; want = null; cold = true; P.playing = false; tell('state'); bad(e); });
  about(uri);
}
async function about(uri) {           // name and cover, if they are not known yet, then tempo and key
  const knew = meta.get(uri);
  await detail(uri); await enrich([uri]);
  if (P.uri === uri && (!knew || !knew.bpm && meta.get(uri)?.bpm)) { showNow(uri, true); tell('queue'); }
}
function arrived() {                 // Spotify went on by itself. Is that song still the one that should come next?
  const it = fed, due = following(true);
  if (due?.uri === it.uri) { moveOn(due); return true; }
  fed = null; out(it.uri, 5000);
  if (due) { take(due); start(due.uri); } else { W.pause().catch(() => {}); stop(); }
  return false;
}
function stop() { want = null; P.playing = false; cold = true; setClock(0); last = { uri: P.uri, pos: 0 }; tell('state'); remember(); }
function moveOn(it) {                // that one plays now
  fed = null; want = null; take(it);
  if (P.uri !== it.uri) out(P.uri, 3000);
  passing.delete(it.uri);
  showNow(it.uri); last = { uri: it.uri, pos: 0 }; tell('queue');
  about(it.uri);
}
export const begin = () => { flow.on = true; flow.fed = flow.idx + 1; flow.gen++; P.shuffle = flow.shuffle; P.context = flow.ctx; start(flow.list[flow.idx]); };
export function playTrack(uri) { flow.on = false; flow.gen++; P.context = null; start(uri); }

// ------------------------------------------------------------ what the player says
function heard(s) {
  if (!s) { if (!want && !cold) lookElsewhere(); return; }
  if (want) {
    if (!isSong(want.uri, s) && Date.now() - want.at < 8000) {            // still the song before
      if (want.skip && !going(s.uri) && pass(s)) W.skip().catch(() => {});
      return;
    }
    want = null;
  }
  if (cold) { if (s.paused || !W.device.remote) return; cold = false; }   // your phone is playing: show that
  if (s.repeat || s.shuffle) W.plainOrder().catch(() => {});              // left on by another app; Peegify does both itself
  if (!isSong(P.uri, s)) {
    if (fed && isSong(fed.uri, s)) { if (!arrived()) return; }
    else {
      const again = going(s.uri);
      if (pass(s)) {
        if (again) return;
        if (fed) { W.skip().catch(() => {}); return; }
        const it = following(true);
        if (it) { take(it); start(it.uri); } else { W.pause().catch(() => {}); stop(); }
        return;
      }
      flow.on = false; fed = null; P.context = null;                      // started from your phone or another app
      Object.assign(P, { uri: s.uri, name: s.name, artist: s.artist }); tell('track'); tell('queue'); checkLiked(s.uri);
      detail(s.uri).then(() => P.uri === s.uri && tell('track'));
    }
  } else if (last.pos > 3000 && s.position < 1500) {
    if (fed && isSong(fed.uri, s) && !s.paused && last.pos > P.duration - LEAD - 3000) { if (!arrived()) return; }      // the same song once more
    else if (s.paused && s.position === 0 && P.playing) { ended(); return; }
  }
  P.live = true; P.playing = !s.paused; P.duration = s.duration || P.duration; over = 0;
  if (s.volume !== undefined && s.volume !== null) { P.volume = s.volume; tell('volume'); }
  if (P.playing) flops = 0;
  setClock(s.position); last = { uri: P.uri, pos: s.position };
  tell('state');
}
let ending = 0;
function ended() {                   // the song ran out
  const it = fed || following(true), was = P.uri, gen = flow.gen;
  if (!it) { stop(); return; }
  if (ending) return;
  // a song that was handed over may still start by itself; only step in when it does not
  ending = setTimeout(() => {
    ending = 0;
    if (P.uri !== was || flow.gen !== gen || want || last.pos <= 3000 || !P.playing) return;
    const due = following(true);
    if (due) { take(due); start(due.uri); } else stop();
  }, fed ? 1500 : 0);
}
async function lookElsewhere() {
  try {
    const s = await W.elsewhere(), at = W.device.remote?.id || '';
    if (at !== shownOn) { shownOn = at; loadDevices().catch(() => {}); if (!at) { P.volume = settings.volume; tell('volume'); } }
    if (s) heard(s); else if (P.playing && !want) { P.playing = false; cold = true; tell('state'); } }
  catch { /* asked again soon */ }
}
function broke(message) {            // the player could not play something
  if (message) { bad({ message }); P.playing = false; cold = true; want = null; tell('state'); return; }
  toast(`Spotify could not play ${P.name || 'this song'}`, 'bad');
  want = null; const it = ++flops < 4 ? following(false) : null;
  if (it) { take(it); start(it.uri); } else { P.playing = false; cold = true; tell('state'); }
}

let beats = 0;
function tick() {
  beats++;
  if (P.playing && !want) last.pos = Math.max(last.pos, position());
  if (P.playing && !want && !fed && !feeding && P.duration && P.duration - position() < LEAD && unfeedable !== P.uri) {
    const it = following(true), during = P.uri;
    if (it) {
      feeding = true;
      W.feed(it.uri).then(() => { if (P.uri === during && !want) fed = it; else leftovers.push(it.uri); }, () => { unfeedable = during; }).finally(() => { feeding = false; });
    }
  }
  if (W.device.remote ? beats % (P.playing ? 4 : 20) === 0 : beats % 30 === 0 && !P.playing && !document.hidden) lookElsewhere();
  // well past the end and nothing was heard: ask what is going on
  if (P.playing && !want && !W.device.remote && P.duration && position() >= P.duration && ++over % 4 === 0) W.state().catch(() => null).then(s => { if (s) heard(s); else if (P.playing && !want) { P.playing = false; cold = true; setClock(0); tell('state'); } });
  if (P.playing && beats % 2 === 0) place();
}

// ------------------------------------------------------------ transport
export function toggle() {
  if (!P.uri) { toast('Pick something to play first'); return; }
  if (cold) { start(P.uri, position() < P.duration - 2000 ? position() : 0); return; }
  setClock(position()); P.playing = !P.playing; tell('state'); remember();
  const uri = P.uri, go = P.playing;
  (go ? W.resume() : W.pause()).then(ok => { if (go && !ok && P.uri === uri && P.playing) start(uri, position()); }).catch(e => { P.playing = !go; tell('state'); bad(e); });
}
export function next() {
  const it = following(false);
  if (fed && !want && it?.uri === fed.uri) { moveOn(it); want = { uri: it.uri, at: Date.now(), skip: true }; W.skip().catch(bad); return; }
  if (!it) { toast('That was the last song'); return; }
  take(it); start(it.uri);
}
export function previous() {
  if (position() > 3000 || !flow.on || flow.idx === 0) { seek(0); return; }
  flow.idx--; flow.fed = flow.idx + 1; start(flow.list[flow.idx]);
}
export function seek(ms) { setClock(ms); last.pos = ms; tell('state'); if (!cold) W.seekTo(ms).catch(bad); else remember(); }
export function shuffle(on) {
  save({ shuffle: on }); P.shuffle = on;
  if (flow.on) {
    const now = flow.list[flow.idx], pure = [...flow.natural];
    flow.shuffle = on;
    if (on) { const i = pure.indexOf(now); if (i >= 0) pure.splice(i, 1); flow.list = [now, ...mixUp(pure)]; } else flow.list = pure;
    flow.idx = Math.max(0, flow.list.indexOf(now)); flow.fed = flow.idx + 1;
    remember();
  }
  tell('state'); tell('queue');
}
export const repeat = to => save({ repeat: to });
export const volume = v => { if (!W.device.remote) save({ volume: v }); return W.volumeTo(v); };

// ------------------------------------------------------------ your queue
const changed = () => { remember(); tell('queue'); };
export const enqueue = (uri, first) => {
  if (first) P.next.unshift(row(uri)); else P.next.push(row(uri));
  changed();
  if (!meta.has(uri)) detail(uri).then(() => { P.next = P.next.map(t => t.uri === uri ? row(uri) : t); changed(); }, () => {});
};
export const unqueue = i => { P.next.splice(i, 1); changed(); };
export const moveQueued = (from, to) => { P.next.splice(to, 0, ...P.next.splice(from, 1)); changed(); };
export const playQueued = i => { const [t] = P.next.splice(i, 1); if (t) start(t.uri); };

export async function startSolo() {
  P.shuffle = settings.shuffle; P.repeat = settings.repeat; P.volume = settings.volume;
  // the next and previous keys are only taken while Peegify plays, so they keep working for other programs
  let keys = false; onPlayer(what => { if (what === 'state' && P.playing !== keys) { keys = P.playing; call('keys', keys); } });
  on('key', k => { if (k === 'next') next(); else previous(); });
  W.startEngine(heard, broke);
  let now = null, f = null;
  try { now = JSON.parse(localStorage.getItem('peegify.now')); f = JSON.parse(localStorage.getItem('peegify.flow')); } catch { /* damaged: start with nothing */ }
  if (now?.uri) {
    await details([now.uri, ...now.queue]);
    P.next = now.queue.map(row);
    if (f?.list?.length) { Object.assign(flow, f, { on: true, fed: f.idx + 1, gen: flow.gen + 1 }); P.context = f.ctx; P.shuffle = f.shuffle; }
    Object.assign(P, { uri: now.uri, name: now.name, artist: now.artist, duration: meta.get(now.uri)?.dur || now.dur, playing: false });
    cold = true; setClock(now.pos); last = { uri: now.uri, pos: now.pos };
    tell('track'); tell('state'); tell('queue'); checkLiked(now.uri);
  }
  tell('volume');
  await lookElsewhere();
  setInterval(tick, 1000);
}
export async function moved(d) {     // the music goes to another device, or comes back
  W.device.remote = d.is_self ? null : { id: d.device_id, name: d.name }; shownOn = d.is_self ? '' : d.device_id;
  if (d.is_self) { P.volume = settings.volume; tell('volume'); }
  if (cold || !P.playing) { if (P.uri) start(P.uri, position()); return true; }
  return false;
}
export const devices = () => cliJson('devices', 'list');
