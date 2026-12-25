// Small settings, kept in the web view's local storage (in the data folder next to Peegify.exe).
const defaults = { artColors: true, motion: true, xmas: true, lyrics: false, drawer: '', side: 'playlist', recent: [], closed: [], user: null, version: '' };
export const settings = { ...defaults };
try { Object.assign(settings, JSON.parse(localStorage.getItem('peegify')) || {}); } catch { /* damaged: start over with the defaults */ }
export function save(patch) {
  Object.assign(settings, patch);
  localStorage.setItem('peegify', JSON.stringify(settings));
}
