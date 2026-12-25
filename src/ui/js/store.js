// Small settings, kept in the web view's local storage (in Peegify's data folder).
const defaults = { artColors: true, motion: true, xmas: true, lyrics: false, drawer: '', side: 'playlist', recent: [], closed: [], user: null, version: '', engine: '', volume: 60, shuffle: false, repeat: 'off', side_w: 268, drawer_w: 310, cols: {} };
export const settings = { ...defaults };
try { Object.assign(settings, JSON.parse(localStorage.getItem('peegify')) || {}); } catch { /* damaged: start over with the defaults */ }
export function save(patch) {
  Object.assign(settings, patch);
  localStorage.setItem('peegify', JSON.stringify(settings));
}
