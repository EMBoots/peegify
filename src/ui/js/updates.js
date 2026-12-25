// The yellow Update button: Update, Updating 42%, Restart to update.
import { call, on } from './bridge.js';
import { save, settings } from './store.js';
import { $, toast } from './ui.js';

export let updates = { phase: 'idle', version: '', latest: '', installed: false };
const TEXT = { available: () => 'Update', downloading: s => `Updating ${s.percent}%`, ready: () => 'Restart to update' };

function show(s) {
  const failed = s.phase === 'error' && updates.phase === 'downloading';
  updates = s;
  const b = $('#update'), text = TEXT[s.phase]?.(s);
  b.hidden = !text;
  if (text) { b.textContent = text; b.title = `Peegify ${s.latest} is out. You have ${s.version}.`; b.disabled = s.phase === 'downloading'; b.style.setProperty('--p', (s.phase === 'downloading' ? s.percent : 100) + '%'); }
  if (failed) toast(s.message, 'bad', { label: 'Try again', run: updateClick });
}
export function updateClick() {
  if (updates.phase === 'ready') call('update.install'); else call('update.download');
}
export async function checkNow() {
  if (!updates.installed) { call('link', 'https://github.com/EMBoots/peegify/releases'); return; }
  if (['available', 'downloading', 'ready'].includes(updates.phase)) { toast('There is an update. Use the yellow button at the top.'); return; }
  const s = await call('update.check');
  show(s);
  toast(s.phase === 'error' ? s.message : s.phase === 'available' ? `Peegify ${s.latest} is out` : `Peegify ${s.version} is the newest version`, s.phase === 'error' ? 'bad' : '');
}
export async function startUpdates() {
  on('update', show);
  show(await call('update.state'));
  if (settings.version && settings.version !== updates.version) toast(`Peegify is now version ${updates.version}`);
  if (settings.version !== updates.version) save({ version: updates.version });
}
