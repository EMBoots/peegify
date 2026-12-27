// The home screen: what you played lately, Spotify's own mixes for you, and your library.
import { details, kind, library, meta } from './data.js';
import { settings } from './store.js';
import { busy, daily, found, isNew, learn, learnt, load, look, of, onTaste, ORDER, progress } from './taste.js';
import { $, $$, h, icon } from './ui.js';
import { card, cover } from './views.js';

function hello() {
  const d = new Date(), t = d.getHours();
  if (d.getMonth() === 11 && d.getDate() === 25) return 'Merry Christmas';
  if (d.getMonth() === 0 && d.getDate() === 1) return 'Happy New Year';
  return t < 5 ? 'Still up' : t < 12 ? 'Morning' : t < 18 ? 'Afternoon' : 'Evening';
}
const PARTS = ['door', 'recent', 'made', 'albums', 'mixes', 'dust', 'artists', 'lists', 'shows'];
const shelf = (title, items) => !items.length ? '' : `<section class="shelf"><header><h2>${title}</h2><button class="all" data-act="showall" hidden>Show all</button></header><div class="cards one">${items.map(card).join('')}</div></section>`;
const tile = i => { const m = meta.get(i.uri), name = library.items.find(x => x.uri === i.uri)?.name || i.name, by = kind(i.uri) === 'album' ? (m?.artists || []).map(a => a.name).join(', ') : ''; return `<div class="tile" data-act="open" data-uri="${h(i.uri)}" data-name="${h(name)}" tabindex="0" role="link">${cover(m?.image, 64)}<div><b>${h(name)}</b>${by ? `<small>${h(by)}</small>` : ''}</div><button class="pop" data-act="playuri" data-uri="${h(i.uri)}" data-name="${h(name)}" aria-label="Play ${h(name)}">${icon('play')}</button></div>`; };

// the way into the discovery dashboard, at the top right
let miss = '';
function door() {
  if (!library.ready) return '';
  let sub = 'Find music by artist or playlist', pics = [];
  if (!learnt()) sub = `Reading your playlists, ${progress()}%`;
  else if (found.songs.length) {
    const seen = new Set(), fresh = [...daily(found.songs, Infinity, 6), ...found.extra].filter(s => isNew(s) && !seen.has(s.artists[0]) && seen.add(s.artists[0]));
    if (fresh.length) sub = `${fresh.length} artists to find out about`;
    pics = fresh.slice(0, 3).map(s => s.uri); want(pics);
  } else if (busy()) sub = 'Looking for new music…';
  return `<button class="door" data-act="discover">${pics.some(u => meta.get(u)?.image) ? `<span class="fan">${pics.map(u => cover(meta.get(u)?.image, 64)).join('')}</span>` : icon('compass')}<span><b>Never listened to before</b><small>${sub}</small></span>${icon('stage')}</button>`;
}
function want(uris) {
  const need = uris.filter(u => !meta.has(u)), key = need.join();
  if (!need.length || key === miss) return;
  miss = key; details(need).then(draw);
}
function parts() {
  const seen = new Set(), recent = [...settings.recent, ...found.repeat].filter(r => !seen.has(r.uri) && seen.add(r.uri)).slice(0, 24), lists = of('playlist');
  want(recent.map(r => r.uri));
  const mix = found.made.findIndex(p => !ORDER.includes(p.name) && !/^Daily Mix/.test(p.name)), cut = mix < 0 ? found.made.length : mix;
  const have = new Set(library.items.map(i => i.uri));
  return {
    door: door(),
    recent: recent.length ? `<section class="shelf"><header><h2>Recently played</h2></header><div class="tiles">${recent.map(tile).join('')}</div></section>` : '',
    made: shelf('Made for you', found.made.slice(0, cut)),
    albums: shelf('New releases by your artists', found.albums.filter(a => !have.has(a.uri))),
    mixes: shelf('Your mixes', found.made.slice(cut)),
    dust: shelf('Dust these off', daily(of('album'), 24, 1)),
    artists: shelf('Your artists', daily(of('artist'), 24, 2)),
    lists: shelf('Playlists you may have forgotten', daily(lists.slice(4).filter(i => !seen.has(i.uri)), 24, 3)),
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
onTaste(draw);
export function fit() {                // "Show all" only where something is hidden
  $$('#view .cards.one').forEach(c => { const b = $('.all', c.parentElement); if (b) { const open = c.parentElement.classList.contains('open'); b.hidden = !open && c.lastElementChild.offsetTop === c.firstElementChild.offsetTop; b.textContent = open ? 'Show less' : 'Show all'; } });
}
export function home(el) {
  el.innerHTML = `<div class="hero"><h1>${hello()}${settings.user ? `, <em>${h(settings.user.display_name)}</em>` : ''}</h1><div data-part="door"></div></div>${PARTS.slice(1).map(k => `<div data-part="${k}"></div>`).join('')}${library.ready ? '' : '<div class="wait"><i></i><i></i><i></i></div>'}<div class="end"></div>`;
  draw();
  load().then(() => { draw(); learn(); look(); });
}
export const showAll = el => { el.closest('.shelf').classList.toggle('open'); fit(); };
