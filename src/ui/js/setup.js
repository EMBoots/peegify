// First start: where should the music come from? Peegify itself (your own free Spotify developer app and Premium), or the Spotify app.
import { call } from './bridge.js';
import { save, settings } from './store.js';
import { $, h, icon, toast } from './ui.js';

const box = html => { const s = $('#splash'); s.className = 'setup'; s.innerHTML = `<img src="img/peeg-logo.png" alt=""><div class="card-s">${html}</div>`; };
const pick = sel => new Promise(ok => { $('#splash').onclick = e => { const b = e.target.closest(sel); if (b) ok(b.dataset.s); }; });

async function connect(canGoBack) {
  const s = await call('account.state');
  box(`<h1>Connect Peegify to Spotify</h1>
    <p>Spotify asks everyone who plays music in their own program to register it. It is free, takes a few minutes, and you do it once. You need Spotify Premium.</p>
    <ol>
      <li><b>Open the Spotify dashboard</b>, sign in and choose <b>Create app</b>.<br><button class="btn" data-s="dash">${icon('fwd')}Open the dashboard</button></li>
      <li>Any name and description will do. Paste this as the <b>Redirect URI</b>:<br><button class="btn mono" data-s="copy" title="Copy">${icon('plus')}${h(s.redirect)}</button></li>
      <li>Tick <b>Web API</b> and <b>Web Playback SDK</b>, then save.</li>
      <li>Copy the <b>Client ID</b> of your new app and paste it here:<br>
        <input id="clientid" value="${h(s.client)}" placeholder="Client ID, 32 letters and numbers" spellcheck="false" autocomplete="off" maxlength="80"></li>
    </ol>
    <p class="say" role="status"></p>
    <div class="end"><button class="btn go" data-s="go">Connect</button>${canGoBack ? '<button class="btn" data-s="back">Back</button>' : ''}</div>
    <p class="fine">You sign in on Spotify's own page in your browser. Peegify never sees your password, and only you can use this connection.</p>`);
  const say = t => { $('#splash .say').textContent = t; };
  let trying = 0;
  const go = async () => {
    const mine = ++trying, b = $('#splash [data-s=go]');
    say('Waiting for you to say yes in your browser…'); b.textContent = 'Open the browser again';
    try { await call('account.connect', $('#clientid').value); return mine === trying; }
    catch (e) { if (mine === trying) { say(e.message === 'signin' ? 'Spotify did not accept that. Try again.' : e.message); b.textContent = 'Connect'; } return false; }
  };
  return new Promise(ok => {
    $('#splash').onclick = async e => {
      const what = e.target.closest('[data-s]')?.dataset.s;
      if (what === 'dash') call('link', 'https://developer.spotify.com/dashboard');
      if (what === 'copy') navigator.clipboard.writeText(s.redirect).then(() => toast('Copied'), () => {});
      if (what === 'back') { trying++; call('account.cancel'); ok(false); }
      if (what === 'go' && await go()) ok(true);
    };
    $('#clientid').onkeydown = async e => { e.stopPropagation(); if (e.key === 'Enter' && await go()) ok(true); };
  });
}

export async function choose() {
  const app = await call('spotify.installed');
  while (true) {
    box(`<h1>Where should the music come from?</h1>
      <button class="way" data-s="web">${icon('disc')}<span><b>Peegify itself</b><small>The Spotify app does not need to be running, or even installed. Needs Premium and a one-time setup. The music stops when you close Peegify.</small></span></button>
      <button class="way" data-s="app" ${app ? '' : 'disabled'}>${icon('max')}<span><b>The Spotify app</b><small>${app ? 'No setup. The Spotify app has to stay open in the background. Songs show their BPM, key and play count.' : 'Not found on this PC. It has to be the one from spotify.com, version 1.3 or newer.'}</small></span></button>
      <p class="fine">You can change this later from the menu behind the logo.</p>`);
    const way = await pick('.way:enabled');
    if (way === 'app') break;
    if ((await call('account.state')).connected || await connect(true)) { save({ engine: 'web' }); return; }
  }
  save({ engine: 'app' });
}
export async function reconnect() {
  if (!await connect(true)) { save({ engine: '' }); await choose(); }
}
export async function change(engine) {
  if (engine === settings.engine) return;
  if (engine === 'web' && !(await call('account.state')).connected) save({ engine: '' }); else save({ engine });
  location.reload();
}
