// The library on the left. Songs can be dropped on your own playlists.
import { cli } from './bridge.js';
import { kind, library, loadLibrary, meta } from './data.js';
import { P } from './player.js';
import { save, settings } from './store.js';
import { $, h, icon, toast } from './ui.js';
import { cover, currentUri, keepScroll, liked, list, render, slice } from './views.js';
import { queue } from './panels.js';

const KINDS = [['playlist', 'Playlists'], ['album', 'Albums'], ['artist', 'Artists'], ['show', 'Podcasts']];
export const owned = uri => meta.get(uri)?.artists?.some(a => a.uri === 'spotify:user:' + settings.user?.username) && kind(uri) === 'playlist';
export const myPlaylists = () => library.items.filter(i => i.type === 'playlist' && owned(i.uri));

export function drawSide() {
  $('#kinds').innerHTML = KINDS.map(([k, n]) => `<button class="${settings.side === k ? 'on' : ''}" data-act="kind" data-k="${k}">${n}</button>`).join('');
  drawItems();
}
export function drawItems() {
  const q = $('#sidefind').value.trim().toLowerCase(), k = settings.side, here = currentUri(), box = $('#sidelist');
  const row = (i, depth = 0) => {
    const m = meta.get(i.uri), by = i.type === 'album' ? (m?.artists || []).map(a => a.name).join(', ') : '';
    const playing = P.context?.uri === i.uri || (!P.context?.uri && P.context?.name === i.name && i.type !== 'artist');
    return `<div class="li ${here === i.uri ? 'on' : ''} ${playing && P.uri ? 'playing' : ''}" style="--d:${depth}" data-act="open" data-uri="${h(i.uri)}" data-name="${h(i.name)}" ${owned(i.uri) ? 'data-drop' : ''} tabindex="0" role="link">
      ${cover(m?.image, 64, i.type === 'artist' ? 'round' : '')}<span><b>${h(i.name)}</b>${by ? `<small>${h(by)}</small>` : ''}</span>${playing && P.playing ? '<i class="eq"><s></s><s></s><s></s></i>' : ''}</div>`;
  };
  if (!library.ready) { box.innerHTML = '<div class="wait"><i></i><i></i><i></i></div>'; return; }
  let out = '';
  if (k === 'playlist' && !q) {
    if (settings.user) out += row({ ...liked(), type: 'playlist' });
    let shut = Infinity;
    for (const i of library.tree) {
      if (i.depth > shut) continue;
      shut = Infinity;
      if (i.type === 'folder') {
        const closed = settings.closed.includes(i.uri);
        if (closed) shut = i.depth;
        out += `<div class="li folder ${closed ? '' : 'open'}" style="--d:${i.depth - 1}" data-act="folder" data-f="${h(i.uri)}" data-name="${h(i.name)}" tabindex="0" role="button" aria-expanded="${!closed}">${icon('fwd', 'tw')}${icon('folder')}<span><b>${h(i.name)}</b></span></div>`;
      } else if (i.type === 'playlist') out += row(i, i.depth - 1);
    }
  } else out = library.items.filter(i => i.type === k && (!q || (i.name + ' ' + (meta.get(i.uri)?.artists || []).map(a => a.name).join(' ')).toLowerCase().includes(q))).map(i => row(i)).join('');
  const top = box.scrollTop;
  box.innerHTML = out || `<p class="none">${q ? 'Nothing here by that name' : 'Nothing saved yet'}</p>`;
  box.scrollTop = top;
}
export function folder(uri) {
  save({ closed: settings.closed.includes(uri) ? settings.closed.filter(u => u !== uri) : [...settings.closed, uri] });
  drawItems();
}
// the playlists inside always stay, they only move out of the folder
export async function deleteFolder(uri, name) {
  await cli('folder', 'remove', uri, '--keep-contents');
  await loadLibrary(); drawItems();
  toast(`Deleted the folder “${name}”`);
}
export async function addTo(playlist, uri, name) {
  const p = library.items.find(i => i.uri === playlist);
  try { await cli('playlist', 'add', playlist, uri); toast(`Added ${name} to ${p?.name || 'the playlist'}`); if (list?.uri === playlist) { keepScroll(); render(); } } catch (e) { toast(e.message, 'bad'); }
}
export function startDrops() {
  let song = null;
  document.addEventListener('dragstart', e => {
    const r = e.target.closest?.('[draggable][data-uri]'); if (!r) return;
    song = { uri: r.dataset.uri, name: r.dataset.name };
    e.dataTransfer.effectAllowed = 'copyMove'; e.dataTransfer.setData('text/plain', song.name);
    const g = $('#ghost'); g.textContent = '♪ ' + song.name; e.dataTransfer.setDragImage(g, 12, 12);
    document.body.classList.add('dragging');
  });
  const over = () => { if (!song) return; song = null; document.body.classList.remove('dragging'); document.querySelectorAll('.over').forEach(x => x.classList.remove('over')); slice(true); queue(); };
  document.addEventListener('dragend', over); addEventListener('pointerdown', over);
  const box = $('#sidelist');
  box.addEventListener('dragover', e => {
    const t = e.target.closest('[data-drop]');
    document.querySelectorAll('.li.over').forEach(x => x !== t && x.classList.remove('over'));
    if (t && song) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; t.classList.add('over'); }
  });
  box.addEventListener('drop', e => { const t = e.target.closest('[data-drop]'); if (t && song) { e.preventDefault(); addTo(t.dataset.uri, song.uri, song.name); } });
}
