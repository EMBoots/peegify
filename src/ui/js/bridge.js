// The page's line to Peegify.exe: call() asks it to do something, on() hears what it pushes.
const host = window.chrome?.webview;
const waiting = new Map(), listeners = {};
let last = 0;

host?.addEventListener('message', ({ data }) => {
  if (data.event) { (listeners[data.event] || []).forEach(fn => fn(data.data)); return; }
  const w = waiting.get(data.id);
  if (!w) return;
  waiting.delete(data.id);
  if (data.error) w.no(new Error(data.error)); else w.ok(data.result);
});

export const on = (event, fn) => { (listeners[event] ||= []).push(fn); };
export const call = (method, ...args) => new Promise((ok, no) => {
  if (!host) { no(new Error('Open this page with Peegify.exe')); return; }
  const id = ++last;
  waiting.set(id, { ok, no });
  host.postMessage({ id, method, args });
});

// Playing inside Peegify: web.js answers the same questions as Spotify's control tool, from the Web API.
let stand = null;
export const answerWith = fn => { stand = fn; };

export async function cli(...args) {
  if (stand) return stand(args.map(String));
  const r = await call('cli', ...args.map(String));
  if (r.code) throw new Error(r.err || r.out.trim() || 'Spotify said no');
  return r.out;
}
export async function cliJson(...args) {
  if (stand) return stand(args.map(String));
  const out = await cli(...args, '--format', 'json');
  try { return JSON.parse(out); } catch { throw new Error('Spotify gave an answer Peegify could not read'); }
}
