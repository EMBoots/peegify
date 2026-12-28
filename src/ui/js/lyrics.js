// Lyrics from lrclib.net, a free community library. Off until you turn it on, because it means telling that site what you play.
import { meta } from './data.js';
import { moving } from './fx.js';
import { P, position, seek } from './player.js';
import { settings } from './store.js';
import { $$, h } from './ui.js';

const known = new Map();
let now = { uri: '', lines: null, text: '', state: 'none' };
const parse = s => s.split('\n').flatMap(l => {
  const t = [...l.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)], words = l.replace(/\[[^\]]*\]/g, '').trim();
  return t.map(m => ({ at: (+m[1] * 60 + +m[2]) * 1000, words }));
}).sort((a, b) => a.at - b.at);

async function fetchFor(uri) {
  const m = meta.get(uri), q = new URLSearchParams({ track_name: P.name, artist_name: m?.artists?.[0]?.name || P.artist.split(',')[0] });
  if (m?.album) q.set('album_name', m.album.name);
  if (P.duration) q.set('duration', Math.round(P.duration / 1000));
  let r = await fetch('https://lrclib.net/api/get?' + q);
  if (r.status === 404) {                                 // another release of the same song will do, if it is as long
    q.delete('album_name'); q.delete('duration');
    r = await fetch('https://lrclib.net/api/search?' + q);
    if (!r.ok) throw new Error();
    const d = P.duration / 1000, near = (await r.json()).filter(x => Math.abs(x.duration - d) < 4);
    return near.find(x => x.syncedLyrics) || near[0] || null;
  }
  if (!r.ok) throw new Error();
  return r.json();
}
export async function loadLyrics() {
  const uri = P.uri;
  if (!settings.lyrics) { now = { uri, state: 'off' }; draw(); return; }
  if (!uri || uri.startsWith('spotify:episode')) { now = { uri, state: 'none' }; draw(); return; }
  if (now.uri === uri && now.state !== 'error') { draw(); return; }
  if (!known.has(uri)) {
    now = { uri, state: 'wait' }; draw();
    try {
      const r = await fetchFor(uri);
      known.set(uri, !r ? { state: 'none' } : r.instrumental ? { state: 'instrumental' } : r.syncedLyrics ? { state: 'ok', lines: parse(r.syncedLyrics) } : r.plainLyrics ? { state: 'ok', text: r.plainLyrics } : { state: 'none' });
    } catch { if (P.uri === uri) { now = { uri, state: 'error' }; draw(); } return; }
  }
  if (P.uri === uri) { now = { uri, ...known.get(uri) }; draw(); }
}
const SAY = { wait: '<div class="wait small"><i></i><i></i><i></i></div>', none: '<p class="none">No lyrics for this one</p>', instrumental: '<p class="none">Instrumental. Just enjoy it.</p>', error: '<p class="none">lrclib.net did not answer. It will be asked again on the next song.</p>',
  off: '<div class="ask"><b>Lyrics that follow the song</b><p>They come from lrclib.net, a free community library. Turning this on sends it the title, artist, album and length of the songs you play. Nothing else.</p><button class="btn go" data-act="lyricson">Turn on lyrics</button></div>' };
export function draw() {
  $$('[data-lyrics]').forEach(el => {
    const key = now.uri + ' ' + now.state; if (el.dataset.shows === key) return;      // stay where you scrolled to
    el.dataset.shows = key;
    el.innerHTML = now.state !== 'ok' ? SAY[now.state] : now.lines ? now.lines.map((l, i) => `<p data-l="${i}">${h(l.words) || '♪'}</p>`).join('') : `<div class="plainlyrics">${h(now.text)}</div>`;
    el.scrollTop = 0; el.dataset.at = '-1'; el.classList.toggle('synced', !!now.lines);
  });
  follow();
}
export function follow() {
  if (!now.lines) return;
  const t = position() + 250; let i = -1;
  while (i + 1 < now.lines.length && now.lines[i + 1].at <= t) i++;
  $$('[data-lyrics]').forEach(el => {
    if (!el.offsetParent || +el.dataset.at === i) return;
    el.dataset.at = i;
    [...el.children].forEach((p, k) => { p.classList.toggle('on', k === i); p.classList.toggle('past', k < i); });
    const p = el.children[Math.max(0, i)];
    if (p && Date.now() - (el.touched || 0) > 4000) el.scrollTo({ top: p.offsetTop - el.clientHeight * .38, behavior: moving() ? 'smooth' : 'auto' });
  });
}
document.addEventListener('wheel', e => { const el = e.target.closest?.('[data-lyrics]'); if (el) el.touched = Date.now(); }, { passive: true });
document.addEventListener('click', e => { const p = e.target.closest?.('[data-l]'); if (p && now.lines) seek(now.lines[+p.dataset.l].at); });
setInterval(() => { if (P.playing && !document.documentElement.hasAttribute('data-away')) follow(); }, 200);
