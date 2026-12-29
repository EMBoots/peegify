// Runs inside the page of a test build (src/mac/Test.swift) and uses Peegify the way a person would.
const waiting = new Map(); let id = 1e6;
chrome.webview.addEventListener('message', ({ data }) => { const w = waiting.get(data.id); if (w) { waiting.delete(data.id); data.error ? w.no(new Error(data.error)) : w.ok(data.result); } });
const call = (method, ...args) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); chrome.webview.postMessage({ id, method, args }); });
const $ = s => document.querySelector(s), nap = ms => new Promise(r => setTimeout(r, ms)), text = s => $(s)?.textContent.trim() || '';
const until = async (fn, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await nap(60)) { try { if (await fn()) return true; } catch { /* not there yet */ } } return false; };
const check = (name, ok, more) => call('test.check', name + (ok || more === undefined ? '' : ': ' + JSON.stringify(more)), !!ok);
const click = async (s, flags = 0) => { const el = typeof s === 'string' ? $(s) : s, r = el?.getBoundingClientRect(); if (!r) { await check('there is something to click at ' + s, false); return; } await call('test.click', r.left + r.width / 2, r.top + r.height / 2, flags); };
const key = (c, code, flags = 0) => call('test.key', c, code, flags), CMD = 1 << 20, shot = n => call('test.shot', `${SHOTS}/${n}.png`);
const errors = []; addEventListener('error', e => errors.push(e.message)); addEventListener('unhandledrejection', e => errors.push(String(e.reason)));
const log = async () => (await call('cli', 'version')).out;

await check('starts and signs in', await until(() => !$('#splash'), 20000), text('#splash'));
await check('knows it is on a Mac', document.documentElement.hasAttribute('data-mac') && getComputedStyle($('.win')).display === 'none');
await check('the library is there', await until(() => document.querySelectorAll('#sidelist .li').length > 5), document.querySelectorAll('#sidelist .li').length);
const w = await call('test.window');
await check('window buttons sit in the top bar, left of the logo', Math.abs(w.closeY - 25) < 3 && w.closeX + 50 < $('.logo').getBoundingClientRect().left, w);
await nap(1200); await shot('home');
// the stand-in is an app with a window and a Dock icon, like Spotify. The Dock cannot always be read, macOS's own word has to do then
// macOS calls an app without a Dock icon never hidden, so what counts is whether a window of it is on the screen
const gone = s => s.running && !s.icon && !s.windows;
const dock = async (name, want) => { let s; await check(name, await until(async () => { s = await call('test.spotify'); return want(s) && (s.dock === 'unreadable' || s.dock === (s.icon ? 'yes' : 'no')); }, 12000), s); return s; };
await call('test.say', 'the Dock says: ' + (await dock('Peegify starts Spotify hidden and without a Dock icon', gone)).dock);

await click('#sidelist .li[data-uri*="playlist:p1"]');
await check('a click opens a playlist', await until(() => document.querySelectorAll('#view .row').length > 5), text('#view h1'));
await click('#view [data-act=play]');
await check('Play starts its first song', await until(() => text('#player [data-title]') === 'Feather Road 100'.replace('Feather', ['Amber', 'Bicycle', 'Copper', 'Daylight', 'Echo'][100 % 12])), text('#player [data-title]'));
await check('Spotify\'s announcement arrives', await until(async () => (await call('media.state')).playing === true), await call('media.state'));
await check('the clock runs', await until(() => /0:0[1-9]/.test(text('#player [data-now]'))), text('#player [data-now]'));
await click('#player [data-act=drawer][data-d=queue]');
await check('the queue shows what comes next', await until(() => document.querySelectorAll('#drawerbody .q[data-q=queue]').length === 3), text('#drawerbody').slice(0, 200));
await nap(1500); await shot('playing');
const now = text('#player [data-title]');
await click('#player [data-act=next]');
await check('Next plays the next song', await until(() => text('#player [data-title]') !== now && document.querySelectorAll('#drawerbody .q[data-q=queue]').length === 3), text('#player [data-title]'));
await click('#player [data-act=toggle]');
await check('Pause', await until(() => !document.body.classList.contains('playing')));
await click('#player [data-act=toggle]');
await check('and on again', await until(() => document.body.classList.contains('playing')));
await click('#player [data-act=repeat]');
await check('Repeat is remembered', await until(async () => (await call('media.state')).repeat === 'context'), await call('media.state'));

await key('t', 17, CMD); await check('⌘T opens a tab', await until(() => document.querySelectorAll('#tabs .tab').length === 2), document.querySelectorAll('#tabs .tab').length);
await click('#tabs .tab:first-child'); await check('a tab in the top bar can be clicked', await until(() => $('#tabs .tab:first-child').classList.contains('on')));
await click('#tabs .tab:nth-child(2)'); await key('w', 13, CMD); await check('⌘W closes the tab, not the window', await until(() => document.querySelectorAll('#tabs .tab').length === 1) && (await call('test.window')).visible);
await click('#view'); await key(' ', 49); await check('Space opens the search', await until(() => $('#q')));
for (const [c, n] of [['e', 14], ['c', 8], ['h', 4], ['o', 31]]) await key(c, n);
await check('typing in it finds songs', $('#q')?.value === 'echo' && await until(() => document.querySelectorAll('#hits .hit').length > 3), $('#q')?.value);
await nap(500); await shot('search'); await key('\u001b', 53); await check('Esc closes it', await until(() => $('#spot').hidden));

const row = $('#view .row')?.getBoundingClientRect(); if (row) { $('#view .row').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: row.left + 200, clientY: row.top + 10 }));
  const item = () => [...document.querySelectorAll('.mp-item')].find(b => /Copy link/.test(b.textContent)); await until(item); await nap(300); await click(item()); }
await check('Copy link', await until(async () => /^https:\/\/open\.spotify\.com\/track\/t\d+$/.test(await call('test.pasteboard'))), await call('test.pasteboard'));

await click('#player [data-act=stage]'); await check('the stage opens', await until(() => document.body.classList.contains('stage'))); await nap(1200); await shot('stage'); await key('\u001b', 53); await nap(400);
await click('#player [data-act=mini]'); await check('the mini player', await until(async () => { const m = await call('test.window'); return m.w === 400 && m.floating && m.closeHidden && document.body.classList.contains('mini'); }), await call('test.window'));
await nap(700); await shot('mini'); await click('#mini [data-act=mini]:not(.m-art)');
await check('and back to the same size', await until(async () => { const m = await call('test.window'); return m.w === w.w && m.h === w.h && !m.floating && !m.closeHidden; }), await call('test.window'));

await call('win.close'); await check('closing the window rests it', await until(async () => (await call('win.rest')).away && document.documentElement.hasAttribute('data-away')));
await nap(8000); const t0 = Date.now(); for (let i = 0; i < 20; i++) await nap(100); await check('its clocks run on time while it is away', Date.now() - t0 < 3500, Date.now() - t0);
await call('test.reopen'); await check('and it wakes up again', await until(async () => !(await call('win.rest')).away));
const s = await call('test.screens'); await check('only a window over the whole screen counts as full screen', !s.before.includes(true) && s.during.includes(true), s);
await check('the picture for a playlist is kept', /cover\.jpg$/.test(await call('cover.keep', btoa('x')))); await call('cover.drop');
await check('settings stay', JSON.parse(localStorage.getItem('peegify')).drawer === 'queue');
await check('the cache works', await new Promise(r => { const q = indexedDB.open('peegify'); q.onsuccess = () => { const a = q.result.transaction('meta').objectStore('meta').count(); a.onsuccess = () => r(a.result > 0); }; q.onerror = () => r(false); }));
await check('the page can talk to nobody it should not', await fetch('https://example.com').then(() => false, () => true));

const labels = async () => { await click('.logo'); await until(() => $('.mp-item')); const t = [...document.querySelectorAll('.mp-item')].map(b => b.textContent).join(); await key('\u001b', 53); await nap(200); return t; };
await check('nothing to take out of the Dock', !/out of the Dock/.test(await labels()));
await call('spotify.show'); await dock('opening Spotify makes it a normal app', s => s.active && !s.hidden && s.icon && s.windows === 1);
await call('test.front'); await nap(1500); await dock('which stays open next to Peegify', s => !s.active && !s.hidden && s.icon);
await call('test.spotify.hide'); await check('the menu offers to take it out of the Dock', /Take Spotify out of the Dock/.test(await labels()), await labels());
await call('spotify.restart'); await nap(4500); await dock('a restart takes it out, and its late window stays away', gone);
await call('spotify.tuck', false, true); await call('spotify.restart'); await dock('with the setting off it starts as a normal app', s => s.running && !s.hidden && s.icon && s.windows === 1);
await call('spotify.tuck', true, true); await call('spotify.restart'); await dock('and with it on again it does not', gone);
const stray = (await call('test.spotify')).stray; await call('test.spotify.bare');
await dock('a window that shows up without an icon is put away, and the icon comes back', s => !stray && s.stray && s.icon && s.hidden && !s.windows);
await check('no errors in the page', !errors.length, errors);
