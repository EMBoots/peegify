// The sound, when Peegify plays by itself: Spotify's web player in a frame of its own, or another device it hands over to.
import { call } from './bridge.js';
import { settings } from './store.js';
import { api, self } from './web.js';

const ENGINE = 'https://player.peegify.example';
const asks = new Map();
let broken = false, frame = null, last = 0, ready = null, isReady, failed, stale = null, hear = () => {}, fail = () => {};
export const device = { remote: null };               // another device { id, name }, while the music plays there

const send = (what, value, id) => frame.contentWindow.postMessage({ what, value, id }, ENGINE);
const ask = (what, value) => new Promise((ok, no) => {
  const id = ++last, t = setTimeout(() => { asks.delete(id); no(new Error('The player did not answer')); }, 8000);
  asks.set(id, r => { clearTimeout(t); if (r.error) no(new Error(r.error)); else ok(r.value); });
  send(what, value, id);
});

const SAY = {
  account: 'Playing inside Peegify needs Spotify Premium. You can use the Spotify app instead, from the menu behind the logo.',
  initialization: 'This PC cannot play Spotify inside Peegify. You can use the Spotify app instead, from the menu behind the logo.',
  load: 'Spotify\'s player did not load. Check your internet connection.',
};
addEventListener('message', async e => {
  if (e.origin !== ENGINE || e.source !== frame?.contentWindow) return;
  const m = e.data;
  if (m.t === 'token') {
    try { const t = await call('account.token', stale); stale = null; frame.token = t; send('token', t); }
    catch (x) { if (x.message === 'signin') document.dispatchEvent(new Event('signedout')); else failed(new Error('Spotify cannot be reached. Check your internet connection.')); }
  } else if (m.t === 'ready') { self.id = m.id; isReady(); }
  else if (m.t === 'gone') { self.id = ''; fresh(); }
  else if (m.t === 'state') { if (m.s) device.remote = null; hear(m.s); }
  else if (m.t === 'done') { asks.get(m.id)?.(m); asks.delete(m.id); }
  else if (m.t === 'error') {
    if (m.kind === 'authentication') { stale = frame.token; load(); return; }
    if (SAY[m.kind]) { failed(new Error(SAY[m.kind])); fail(SAY[m.kind]); } else if (m.kind === 'playback') fail('');
  }
});
let logins = 0;
const fresh = () => { broken = false; ready = new Promise((ok, no) => { isReady = () => { logins = 0; ok(); }; failed = e => { broken = true; no(e); }; }); ready.catch(() => {}); };
function load() {
  frame?.remove(); fresh(); self.id = '';
  if (++logins > 3) { failed(new Error('Spotify did not accept Peegify\'s sign-in. Sign in again from the menu behind the logo.')); return; }
  frame = document.createElement('iframe');
  frame.id = 'engine'; frame.allow = 'autoplay *; encrypted-media *'; frame.title = 'Player';
  frame.src = ENGINE + '/index.html?v=' + settings.volume / 100;
  document.body.append(frame);
}
export function startEngine(onState, onFail) { hear = onState; fail = onFail; load(); }
async function here() {
  if (!frame || broken) { logins = 0; load(); }
  await Promise.race([ready, new Promise((_, no) => setTimeout(() => no(new Error('Spotify\'s player is not ready yet. Try again in a moment.')), 15000))]);
  return self.id;
}

export async function play(uri, position = 0) {
  const to = device.remote?.id || await here(), body = { uris: [uri], position_ms: Math.round(position) };
  try { await api('PUT', '/me/player/play?device_id=' + to, body); }
  catch (e) {
    if (e.status !== 404) throw e;                    // the device is gone, for example after the PC slept: start over here
    device.remote = null; logins = 0; load();
    await api('PUT', '/me/player/play?device_id=' + await here(), body);
  }
}
const on = () => '?device_id=' + (device.remote?.id || self.id);
export const feed = uri => api('POST', '/me/player/queue' + on() + '&uri=' + encodeURIComponent(uri));
export const pause = () => device.remote ? api('PUT', '/me/player/pause' + on()) : ask('pause');
export const state = () => ask('state');
// false: the player lost the song (the PC slept, or another device took over), so it has to be started again
export async function resume() {
  if (device.remote) { await api('PUT', '/me/player/play' + on()); return true; }
  if (broken || !self.id || !(await state())) return false;
  await ask('resume');
  return true;
}
export const skip = () => device.remote ? api('POST', '/me/player/next' + on()) : ask('next');
export const seekTo = ms => device.remote ? api('PUT', '/me/player/seek' + on() + '&position_ms=' + ms) : ask('seek', ms);
export const volumeTo = v => device.remote ? api('PUT', '/me/player/volume' + on() + '&volume_percent=' + v) : self.id ? ask('volume', v / 100) : null;
export const plainOrder = () => Promise.all([api('PUT', '/me/player/repeat' + on() + '&state=off'), api('PUT', '/me/player/shuffle' + on() + '&state=false')]);

// what another device is playing, in the same words as the player's own state
export async function elsewhere() {
  const r = await api('GET', '/me/player?additional_types=track,episode');
  if (!r?.device || !r.item || r.device.id === self.id || !(r.is_playing || device.remote)) { if (!r?.device || r.device.id === self.id) device.remote = null; return null; }
  device.remote = { id: r.device.id, name: r.device.name };
  return { uri: r.item.uri, alt: r.item.linked_from?.uri || '', name: r.item.name, artist: (r.item.artists || []).map(a => a.name).join(', ') || r.item.show?.name || '', paused: !r.is_playing, position: r.progress_ms || 0, duration: r.item.duration_ms, volume: r.device.volume_percent, repeat: 0, shuffle: false };
}
