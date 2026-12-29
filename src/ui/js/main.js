// Start-up, clicks and keys.
import { call, cli, cliJson, on } from './bridge.js';
import { detail, image, isUser, kind, library, loadLibrary, meta, openCache, tracksOf } from './data.js';
import { moving, rest, season, wake, wave, xmas } from './fx.js';
import * as disco from './discover.js';
import * as home from './home.js';
import * as lyrics from './lyrics.js';
import { drawDrawer, drawer, queueAct, repaint, stage, startPanels, startQueueDrag } from './panels.js';
import { newPlaylist } from './newlist.js';
import { cycleRepeat, enqueue, loadDevices, moveTo, next, P, playNext, playUri, position, previous, seek, setLiked, setShuffle, setVolume, startPlayer, toggle } from './player.js';
import { layout, startResize } from './resize.js';
import { addTo, deleteFolder, drawItems, drawSide, folder, myPlaylists, owned, startDrops } from './side.js';
import * as spot from './spotlight.js';
import { save, settings } from './store.js';
import { startTabDrag } from './tabs.js';
import { checkNow, startUpdates, updateClick, updates } from './updates.js';
import { $, $$, closeMenu, h, held, icon, mac, menu, pc, toast } from './ui.js';
import * as V from './views.js';

const bad = e => toast(e.message, 'bad');
const link = uri => { const [, t, id] = uri.split(':'); return `https://open.spotify.com/${t}/${id}`; };
const copy = uri => (mac ? call('copy', link(uri)) : navigator.clipboard.writeText(link(uri))).then(() => toast('Link copied'), bad);
const everything = async uri => (await tracksOf(uri)).tracks.map(t => t.uri);

// ------------------------------------------------------------ menus
async function songMenu(x, y, uri, name, row) {
  const [m, has] = await Promise.all([detail(uri), cliJson('library', 'contains', uri).then(r => !!r.contains?.[uri], () => false)]);
  const song = kind(uri) === 'track', lists = myPlaylists();
  menu(x, y, [
    { label: 'Play next', icon: 'next', run: () => playNext(uri, name) },
    { label: 'Add to queue', icon: 'queue', run: () => enqueue(uri, name) },
    song && { label: has ? 'Remove from Liked Songs' : 'Add to Liked Songs', icon: 'heart', run: () => setLiked(uri, !has, name) },
    song && { label: 'Add to playlist', icon: 'plus', sub: [{ label: 'New playlist', icon: 'plus', run: () => newPlaylist([uri]) }, '-', ...lists.slice(0, 40).map(p => ({ label: p.name, icon: 'disc', run: () => addTo(p.uri, uri, name) }))] },
    '-',
    m?.album?.uri && { label: song ? 'Go to album' : 'Go to podcast', icon: 'disc', run: () => leave(m.album.uri) },
    ...(m?.artists || []).filter(a => a.uri.startsWith('spotify:artist:')).slice(0, 3).map(a => ({ label: 'Go to ' + a.name, icon: 'fwd', run: () => leave(a.uri) })),
    { label: 'Copy link', icon: 'mini', run: () => copy(uri) },
    row >= 0 && V.list?.info?.is_owned && kind(V.list.uri) === 'playlist' && { label: 'Remove from this playlist', icon: 'trash', run: () => V.removeRow(row).catch(bad) },
  ]);
}
const askDelete = (uri, name) => spot.confirm(`Delete “${name}”?`, 'It goes away in Spotify too, on all your devices. Right after, you can still undo it.', 'Delete', () => V.deletePlaylist(uri, name).catch(bad));
const askFolder = (uri, name) => spot.confirm(`Delete the folder “${name}”?`, 'The playlists inside stay in your library.', 'Delete folder', () => deleteFolder(uri, name).catch(bad));
const removal = (uri, name) => owned(uri) ? { label: 'Delete playlist', icon: 'trash', run: () => askDelete(uri, name) }
  : library.items.some(i => i.uri === uri) && { label: 'Remove from your library', icon: 'trash', run: () => V.toggleSaved(uri).catch(bad) };
// goes to the page first, so the window opens on it
const showSpotify = () => mac ? call('spotify.show') : cli('open');
const profile = async uri => { await cli('navigate', uri); await showSpotify(); };
function thingMenu(x, y, uri, name) {
  if (isUser(uri)) { menu(x, y, [{ label: 'Open in a new tab', icon: 'plus', run: () => V.open(uri, true) }, { label: 'Full profile in Spotify', icon: 'max', run: () => profile(uri).catch(bad) }, { label: 'Copy link', icon: 'mini', run: () => copy(uri) }]); return; }
  const k = kind(uri);
  menu(x, y, [
    k !== 'artist' && { label: 'Play', icon: 'play', run: () => playUri(uri, name).catch(bad) },
    k !== 'artist' && { label: 'Play shuffled', icon: 'shuffle', run: () => playUri(uri, name, true).catch(bad) },
    ['playlist', 'album', 'liked'].includes(k) && { label: 'Smooth mix', icon: 'mix', run: () => everything(uri).then(u => V.playSmooth(u, { uri, name })).catch(bad) },
    ['artist', 'playlist', 'liked'].includes(k) && { label: 'Find music like this', icon: 'compass', run: () => disco.pickSeed(uri, name) },
    { label: 'Open in a new tab', icon: 'plus', run: () => V.open(uri, true) },
    '-',
    k !== 'liked' && { label: 'Copy link', icon: 'mini', run: () => copy(uri) },
    k !== 'liked' && (removal(uri, name) || { label: 'Add to your library', icon: 'plus', run: () => V.toggleSaved(uri).catch(bad) }),
  ]);
}
// Mac: only a Spotify that Peegify started has no Dock icon
const docked = () => mac && settings.tuck ? call('spotify.icon').catch(() => false) : false;
const askUndock = () => spot.confirm('Take Spotify out of the Dock?', 'Spotify restarts for that, so the music stops. Press play again afterwards.', 'Restart Spotify', async () => {
  save({ undock: 2 });
  await call('spotify.restart'); location.reload();
});
async function offerUndock() {
  const tried = settings.undock === 2, still = await docked();
  if (tried) save({ undock: still ? 1 : 0 });
  if (!still || settings.undock === 1 && !tried) return;           // 1: a restart did not help here, so it stops asking
  if (tried) toast('Spotify put itself back in the Dock'); else toast('Spotify is still in your Dock', '', { label: 'Take it out', run: askUndock });
}
async function settingsMenu(x, y) {
  const inDock = await docked();
  const flip = (key, then) => () => { save({ [key]: !settings[key] }); then?.(); };
  menu(x, y, [
    { head: 'Look' },
    { label: 'Colors from the cover', on: settings.artColors, run: flip('artColors', repaint) },
    { label: 'Moving background', on: settings.motion, run: flip('motion', look) },
    season() && { label: 'Christmas theme', on: settings.xmas, run: flip('xmas', xmas) },
    '-',
    { label: 'Lyrics from lrclib.net', on: settings.lyrics, run: flip('lyrics', lyrics.loadLyrics) },
    '-',
    { label: mac ? 'Keep Spotify hidden' : 'Keep Spotify off the taskbar', on: settings.tuck, run: flip('tuck', () => call('spotify.tuck', settings.tuck, true)) },
    inDock && { label: 'Take Spotify out of the Dock', icon: 'x', run: askUndock },
    '-',
    { label: 'New playlist', icon: 'plus', run: () => newPlaylist() },
    { label: 'Reload library', icon: 'repeat', run: () => refreshLibrary().then(() => toast('Library is up to date'), bad) },
    { label: 'Show the Spotify window', icon: 'max', run: () => showSpotify().catch(bad) },
    { label: 'Keyboard shortcuts', icon: 'more', sc: '?', run: help },
    '-',
    { label: updates.installed ? 'Check for updates' : 'Open the releases page', icon: 'next', sc: updates.version, run: checkNow },
  ]);
}
async function devicesMenu(el) {
  const r = el.getBoundingClientRect();
  await loadDevices().catch(bad);
  menu(r.left - 60, r.top - 8, [{ head: 'Play on' }, ...P.devices.map(d => ({ label: d.is_self ? `This ${pc} (${d.name})` : d.name, on: d.is_active, run: () => moveTo(d) }))], { up: true });
}
function help() {
  const k = [['Space', 'Search'], ['K  or  Ctrl Space', 'Play or pause'], ['Ctrl → / ←', 'Next / previous song'], ['Ctrl ↑ / ↓', 'Volume'], ['→ / ←', 'Skip 5 seconds'], ['F', 'Stage'], ['Q', 'Queue'], ['L', 'Lyrics'], ['M', 'Mini player'], ['S', 'Shuffle'],
    ['Ctrl T / Ctrl W', 'New tab / close tab'], ['Ctrl Tab', 'Next tab'], ['Ctrl Shift PgUp / PgDn', 'Move the tab'], ['Alt ← / →', 'Back / forward'], ['Middle click', 'Open in a new tab']];
  if (mac) for (const x of k) {
    if (x[1] === 'Play or pause') x[0] = 'K'; else if (x[1] !== 'Next tab') x[0] = x[0].replace(/Ctrl Shift /, '⇧⌘ ').replace(/Ctrl /g, '⌘').replace('Alt ', '⌥');
  }
  const el = $('#spot');
  el.hidden = false; el.onpointerdown = e => { if (e.target === el) spot.hide(); };
  el.innerHTML = `<div class="spot help" role="dialog" aria-label="Keyboard shortcuts"><h2>Keyboard shortcuts</h2>${k.map(([a, b]) => `<div><kbd>${h(a)}</kbd><span>${h(b)}</span></div>`).join('')}</div>`;
}
const search = () => { if (document.body.classList.contains('mini')) call('win.mini', false); spot.show(); };
const leave = uri => { stage(false); if (document.body.classList.contains('mini')) call('win.mini', false); V.open(uri); };

// ------------------------------------------------------------ what a click does, by data-act
const acts = {
  open: (el, e) => { if (held(e)) V.open(el.dataset.uri, true); else leave(el.dataset.uri); },
  home: () => { stage(false); V.open('home'); },
  tab: el => V.pickTab(+el.dataset.i), closetab: el => V.closeTab(+el.dataset.i), newtab: () => V.newTab(), back: () => V.go(-1), fwd: () => V.go(1), reload: () => V.render(),
  play: () => V.playShown(-1), row: el => clickRow(+el.dataset.i),
  mix: () => V.playSmooth(V.list.rows.map(t => t.uri), V.ctx()).catch(bad),
  profile: el => profile(el.dataset.uri).catch(bad),
  sort: el => V.sortBy(el.dataset.s), save: el => V.toggleSaved(el.dataset.uri).catch(bad),
  rowmenu: el => { const r = el.getBoundingClientRect(), row = el.closest('.row'); songMenu(r.left, r.bottom, row.dataset.uri, row.dataset.name, +row.dataset.i); },
  listmenu: el => {
    const r = el.getBoundingClientRect(), l = V.list;
    menu(r.left, r.bottom + 4, [
      { label: 'Find duplicates', on: l.dupes, run: () => { l.dupes = !l.dupes; V.arrange(); if (l.dupes && !l.rows.length) { toast('No duplicates in here'); l.dupes = false; V.arrange(); } } },
      l.info.is_owned && kind(l.uri) === 'playlist' && { label: 'Rename', icon: 'lyrics', run: renameHere },
      kind(l.uri) !== 'liked' && { label: 'Copy link', icon: 'mini', run: () => copy(l.uri) },
      ...(kind(l.uri) !== 'liked' && removal(l.uri, l.name) ? ['-', removal(l.uri, l.name)] : []),
    ]);
  },
  playuri: el => playUri(el.dataset.uri, el.dataset.name).catch(bad),
  showall: home.showAll,
  discover: disco.show, discoclose: disco.hide, dmode: el => disco.setMode(el.dataset.m), dtoggle: el => disco.toggleFilter(el.dataset.k), dfilter: disco.pickFilter, dmore: disco.more, dfurther: disco.further, dclear: disco.clearSeed,
  dseed: el => disco.pickSeed(el.dataset.uri, el.dataset.name), dplay: el => disco.play(+el.dataset.i), dsave: () => disco.saveList(), knowit: disco.knowIt,
  toggle, next, prev: previous, shuffletoggle: () => setShuffle(!P.shuffle), repeat: cycleRepeat,
  like: () => P.uri && setLiked(P.uri, !P.liked, P.name),
  drawer: el => drawer(el.dataset.d), stage: () => stage(), mini: () => call('win.mini', !document.body.classList.contains('mini')),
  devices: devicesMenu, search, settings: el => { const r = el.getBoundingClientRect(); settingsMenu(r.left, r.bottom + 6); },
  kind: el => { if (settings.side === el.dataset.k) V.open('library:' + el.dataset.k); save({ side: el.dataset.k }); drawSide(); },
  folder: el => folder(el.dataset.f), unqueue: el => queueAct(el, 'remove'),
  lyricson: () => { save({ lyrics: true }); lyrics.loadLyrics(); },
  update: updateClick,
  min: () => call('win.min'), max: () => call('win.max'), close: () => call('win.close'),
};
const clickRow = i => { const t = V.list.rows[i]; if (t.uri === P.uri && P.context?.uri === V.list.uri) toggle(); else V.playShown(i); };
function renameHere() {
  const el = $('.head h1'), old = V.list.name, uri = V.list.uri;
  el.contentEditable = 'plaintext-only'; el.focus(); getSelection().selectAllChildren(el);
  const end = keep => { el.onblur = el.onkeydown = null; el.contentEditable = 'false'; const n = el.textContent.trim(); if (!keep || !n || n === old) { el.textContent = old; return; } V.rename(uri, n).catch(bad); };
  el.onblur = () => end(true);
  el.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); end(true); } if (e.key === 'Escape') end(false); };
}

document.addEventListener('click', e => {
  if (e.target.closest('.grip')) return;                       // the end of a drag, not a click on the heading
  const el = e.target.closest('[data-act]');
  if (el) { if (!el.disabled) acts[el.dataset.act]?.(el, e); return; }
  const row = e.target.closest('.row');
  if (row && V.list) { V.list.sel = row.dataset.uri + row.dataset.i; $$('.row.sel').forEach(r => r.classList.remove('sel')); row.classList.add('sel'); }
});
document.addEventListener('dblclick', e => {
  if (e.target.closest('button, a')) return;
  const row = e.target.closest('.row'), q = e.target.closest('.q[data-q]');
  if (row) clickRow(+row.dataset.i); else if (q) queueAct(q, 'play');
});
document.addEventListener('auxclick', e => {
  if (e.button !== 1) return;
  const el = e.target.closest('[data-act=open], [data-act=tab]');
  if (el?.dataset.act === 'tab') V.closeTab(+el.dataset.i); else if (el) V.open(el.dataset.uri, true);
});
addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); if (e.button === 3) V.go(-1); if (e.button === 4) V.go(1); });
document.addEventListener('contextmenu', e => {
  if (e.target.closest('input:not([type=range]), [contenteditable=plaintext-only]')) return;      // Windows' own menu, with Paste
  e.preventDefault();
  const dir = e.target.closest('[data-f]');
  if (dir) { menu(e.clientX, e.clientY, [{ label: 'Delete folder', icon: 'trash', run: () => askFolder(dir.dataset.f, dir.dataset.name) }]); return; }
  const el = e.target.closest('[data-uri]') || (e.target.closest('#player, #stage, .q.now') && P.uri ? { dataset: { uri: P.uri, name: P.name } } : null);
  if (!el) return;
  const { uri, name, i } = el.dataset;
  if (['track', 'episode'].includes(kind(uri))) songMenu(e.clientX, e.clientY, uri, name || meta.get(uri)?.name, el.classList?.contains('row') ? +i : -1);
  else thingMenu(e.clientX, e.clientY, uri, name || meta.get(uri)?.name);
});

// Space opens the search from anywhere, also right after a click on a button. Only when you walk through the buttons with Tab does it press them.
let walking = false;
addEventListener('pointerdown', () => { walking = false; }, true);
addEventListener('keydown', e => {
  if (e.key === 'Tab' && !e.ctrlKey) walking = true;
  const typing = e.target.matches('input:not([type=range]), textarea, [contenteditable=plaintext-only]'), c = held(e), k = e.key.toLowerCase();
  const did = fn => { e.preventDefault(); fn(); };
  if ($('#splash:not(.done)')) return;                          // still starting, or being set up
  if (c && k === 'k') return did(search);
  if (e.key === 'Escape') { if ($('.menupop')) return did(closeMenu); if (spot.isOpen()) return did(spot.hide); if (typing) return e.target.blur(); if (document.body.classList.contains('stage')) return did(() => stage(false)); if (disco.hide()) e.preventDefault(); return; }
  if (c && k === 't') return did(V.newTab);
  if (c && k === 'w') return did(() => V.closeTab());
  if (e.ctrlKey && k === 'tab') return did(() => V.nextTab(e.shiftKey ? -1 : 1));
  if (c && e.shiftKey && (k === 'pageup' || k === 'pagedown')) return did(() => V.shiftTab(k === 'pageup' ? -1 : 1));
  if (c && k === 'f') return did(() => ($('#find') || $('#sidefind')).focus());
  if (e.altKey && k === 'arrowleft') return did(() => V.go(-1));
  if (e.altKey && k === 'arrowright') return did(() => V.go(1));
  if (typing || e.altKey || spot.isOpen()) return;
  if (c) {
    const f = { ' ': toggle, arrowright: next, arrowleft: previous, arrowup: () => setVolume(P.volume + 5), arrowdown: () => setVolume(P.volume - 5) }[k];
    if (f) did(f);
    return;
  }
  if (e.key === 'Enter' && e.target.matches('[data-act]:not(button)')) return did(() => e.target.click());
  if (k === ' ' && walking && e.target.matches('button, [role=button], [role=link]')) return e.target.matches('button') ? undefined : did(() => e.target.click());
  const mini = document.body.classList.contains('mini');
  const f = { ' ': mini ? toggle : search, k: toggle, '/': search, '?': help, f: () => stage(), q: () => drawer('queue'), l: () => drawer('lyrics'), m: acts.mini, s: () => setShuffle(!P.shuffle), arrowright: () => seek(position() + 5000), arrowleft: () => seek(position() - 5000) }[k];
  if (!f || $('.menupop') || (k.startsWith('arrow') && e.target.matches('input[type=range]'))) return;
  did(e.repeat && !k.startsWith('arrow') ? () => {} : f);
});

// ------------------------------------------------------------ on a Mac the page has to say where the window can be dragged
if (mac) {
  const bar = e => e.target.closest('#top, #splash, #mini') && !e.target.closest('button, a, input, .tab, .wave, .m-art');
  addEventListener('mousedown', e => { if (e.button === 0 && e.detail < 2 && bar(e)) { e.preventDefault(); call('win.drag'); } });
  addEventListener('dblclick', e => { if (bar(e) && e.target.closest('#top')) call('win.max'); });
}

// ------------------------------------------------------------ start
function look() { document.documentElement.toggleAttribute('data-still', !moving()); xmas(); wake(); }
async function refreshLibrary() { await loadLibrary(); drawItems(); }
function windowState(s) {
  document.body.classList.toggle('mini', s.mini); document.body.classList.toggle('max', s.max); document.body.classList.toggle('full', !!s.full);
  requestAnimationFrame(() => { layout(); V.slice(true); });
}
const splash = html => { const s = $('#splash'); s.onclick = null; s.className = ''; s.innerHTML = '<img src="img/peeg-logo.png" alt="">' + html; };
async function waitForSpotify() {
  if (!(await call('spotify.installed'))) throw new Error('nospotify');
  for (let i = 0; i < 90; i++) {
    let lost = false;
    const s = await cliJson('status').catch(e => { lost = /connect/i.test(e.message); return {}; });
    if (mac && lost && i > 20) throw new Error('lost');           // seen on a Mac: Spotify runs, but its own tool cannot reach it until Spotify restarts
    if (s.logged_in) { call('spotify.tuck', settings.tuck); return; }
    if (i === 2) await call('spotify.start');
    if (i === 20 && s.running) { await call('spotify.tuck', false); showSpotify().catch(() => {}); }      // you can only sign in where you can see it
    $('#splash p').textContent = s.running ? (i > 20 ? 'Waiting for you to sign in to Spotify' : 'Spotify is waking up') : 'Starting Spotify';
    await new Promise(r => setTimeout(r, 1000));
  }
  throw new Error('Spotify did not sign in');
}
async function start() {
  look();
  $$('[data-icon]').forEach(e => { e.insertAdjacentHTML('afterbegin', icon(e.dataset.icon)); });
  $$('.wave').forEach(e => wave(e, +e.dataset.tall || 4));
  $$('.volbar').forEach(v => { v.addEventListener('input', () => setVolume(+v.value)); v.parentElement.addEventListener('wheel', e => { e.preventDefault(); setVolume(P.volume - Math.sign(e.deltaY) * 4); }, { passive: false }); });
  $('#sidefind').addEventListener('input', drawItems);
  $('#view').addEventListener('scroll', () => { V.slice(); V.fade(); }, { passive: true });
  $('#tabs').addEventListener('wheel', e => { $('#tabs').scrollLeft += e.deltaY; }, { passive: true });
  new ResizeObserver(() => { V.slice(true); home.fit(); }).observe($('#view'));
  $('#edge').addEventListener('mousedown', e => { if (!e.button) call('win.resize', e.clientX < 12 ? 'left' : e.clientX > innerWidth - 12 ? 'right' : 'top'); });
  on('window', windowState); windowState(await call('win.state'));
  const resting = s => { rest(s); look(); }; on('rest', resting); resting(await call('win.rest'));
  document.addEventListener('route', drawItems);
  document.addEventListener('library', drawItems);
  call('spotify.tuck', settings.tuck, true);
  await startUpdates();
  await openCache();
  try { await waitForSpotify(); } catch (e) {
    const lost = e.message === 'lost';
    splash(`<p></p><button class="btn go">${lost ? 'Restart Spotify' : 'Try again'}</button>`); $('#splash').className = 'stuck';
    $('#splash button').onclick = async () => { if (lost) await call('spotify.restart'); location.reload(); };
    $('#splash p').innerHTML = e.message === 'nospotify'
      ? 'Peegify needs the Spotify desktop app from spotify.com, version 1.3 or newer.' + (mac ? '' : ' The Microsoft Store version does not have the part Peegify talks to.')
      : lost ? 'Spotify is open, but it does not answer Peegify. Restarting Spotify helps. The music stops for a moment.'
      : h(e.message) + '. Sign in to the Spotify app, then try again.';
    return;
  }
  settings.user = await cliJson('me').then(u => ({ username: u.username, display_name: u.display_name || u.username })).catch(() => settings.user);
  save({});
  startResize(); startPanels(); startDrops(); startQueueDrag(); startTabDrag(); drawSide(); V.render();
  $('#splash').classList.add('done'); setTimeout(() => $('#splash').remove(), 700);
  await startPlayer();
  offerUndock();
  detail(V.liked().uri).then(drawItems);
  loadLibrary().then(() => { drawItems(); if ($('#view').classList.contains('v-home')) { V.keepScroll(); V.render(); } }).catch(bad);
  setInterval(() => { if (!document.hidden) { loadLibrary().then(drawItems).catch(() => {}); xmas(); } }, 10 * 60000);
}
start().catch(e => { $('#splash').classList.add('stuck'); $('#splash p').textContent = e.message; });
