// The window that makes a new playlist: name, description, picture and who can see it.
import { call, cli } from './bridge.js';
import { loadLibrary, meta } from './data.js';
import { box, hide } from './spotlight.js';
import { $, h, icon, toast } from './ui.js';
import { cover, open } from './views.js';

const today = () => new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const count = n => `${n} ${n === 1 ? 'song' : 'songs'}`;
let last = 0;

export function newPlaylist(uris = [], name = 'New playlist ' + today(), saved) {
  const mine = ++last, art = [...new Set(uris.map(u => meta.get(u)?.image).filter(Boolean))], four = art.length > 3;
  // made: the playlist once Spotify has it, added: how many songs are in. Trying again after an error goes on from there.
  let picture = '', busy = false, made = '', added = 0;
  box(`<form class="spot make" role="dialog" aria-label="New playlist"><h2>New playlist</h2>
    <div class="m-row"><button type="button" class="m-pic" title="Choose a picture"><span class="m-art4 ${four ? 'four' : ''}">${(four ? art.slice(0, 4) : [art[0]]).map(a => cover(a, 300)).join('')}</span><i>Choose a picture</i></button>
      <input type="file" id="mfile" accept="image/png,image/jpeg,image/webp" hidden>
      <div class="m-fields"><label>Name<input id="mname" maxlength="100" value="${h(name)}" spellcheck="false" autocomplete="off"></label>
        <label>Description<textarea id="mdesc" maxlength="300" rows="3" placeholder="Optional"></textarea></label></div></div>
    <label class="m-check"><input type="checkbox" id="mpublic"><span>Show it on my Spotify profile</span></label>
    <p class="m-err" role="alert" hidden></p>
    <footer><span>${uris.length ? count(uris.length) : 'Empty for now'}</span><button type="button" class="btn" id="mno">Cancel</button><button class="btn go" id="mgo">${uris.length ? 'Save' : 'Create'}</button></footer></form>`);
  const form = $('.make'), file = $('#mfile'), title = $('#mname'), go = $('#mgo'), here = () => mine === last && form.isConnected;
  const say = text => { const p = $('.m-err', form); p.textContent = text; p.hidden = !text; };
  const check = () => { go.disabled = busy || !title.value.trim(); };
  title.focus(); title.select();
  title.oninput = check;
  $('#mno').onclick = hide;
  $('.m-pic').onclick = () => file.click();
  file.onchange = async () => {
    if (!file.files[0]) return;
    try { picture = await square(file.files[0]); say(''); } catch { say('That picture could not be opened. Try a JPG or PNG.'); return; }
    $('.m-art4', form).className = 'm-art4'; $('.m-art4', form).innerHTML = `<img src="${picture}" alt="">`;
  };
  $('#mdesc').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); if (!go.disabled) form.requestSubmit(); } };    // Spotify's descriptions are one line
  form.onsubmit = async e => {
    e.preventDefault();
    const called = title.value.trim(), about = $('#mdesc').value.replace(/\s+/g, ' ').trim();
    if (busy || !called) return;
    busy = true; check(); say(''); go.textContent = 'Saving…';
    try {
      const extra = about ? ['--description', about] : [];
      if (picture) extra.push('--image-file', await call('cover.keep', picture.split(',')[1]));
      if ($('#mpublic').checked) extra.push('--public');
      if (made) await cli('playlist', 'update', made, '--name', called, ...extra);
      else {
        // answers "Created: name  spotify:playlist:id", in plain words even when asked for JSON
        made = (await cli('playlist', 'create', called, ...extra)).match(/spotify:playlist:\w+(?=\s*$)/)?.[0] || '';
        if (!made) throw new Error('Spotify did not say which playlist it made. Look in your library before you try again.');
      }
      while (added < uris.length) { const part = uris.slice(added, added + 400); await cli('playlist', 'add', made, ...part); added += part.length; }
      if (here()) hide();
      toast(uris.length ? `Saved ${count(uris.length)} to “${called}”` : `Created “${called}”`, '', uris.length ? { label: 'Open', run: () => open(made) } : null);
      if (!uris.length) open(made);
      saved?.();
      await loadLibrary().then(() => document.dispatchEvent(new Event('library')), () => {});
    } catch (err) {
      const text = made && added < uris.length ? `“${called}” was made, but not all songs are in it yet: ${err.message}` : err.message;
      if (here()) say(text); else toast(text, 'bad');
    }
    if (picture) call('cover.drop').catch(() => {});
    busy = false;
    if (here()) { go.textContent = made ? 'Try again' : uris.length ? 'Save' : 'Create'; check(); }
  };
}

// cut to a square and made small enough for Spotify
async function square(file) {
  const b = await createImageBitmap(file), n = Math.min(b.width, b.height), c = document.createElement('canvas');
  c.width = c.height = 640;
  const x = c.getContext('2d'); x.fillStyle = '#161616'; x.fillRect(0, 0, 640, 640); x.imageSmoothingQuality = 'high';
  x.drawImage(b, (b.width - n) / 2, (b.height - n) / 2, n, n, 0, 0, 640, 640);
  return c.toDataURL('image/jpeg', .85);
}
