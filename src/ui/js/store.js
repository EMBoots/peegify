// Small settings, kept in the web view's local storage (in Peegify's data folder).
const defaults = { artColors: true, motion: true, xmas: true, lyrics: false, drawer: '', side: 'playlist', recent: [], closed: [], user: null, version: '', tuck: true, undock: 0, shuffle: false, side_w: 268, drawer_w: 310, cols: {} };
export const settings = { ...defaults };
try { Object.assign(settings, JSON.parse(localStorage.getItem('peegify')) || {}); } catch { /* damaged: start over with the defaults */ }
export function save(patch) {
  Object.assign(settings, patch);
  localStorage.setItem('peegify', JSON.stringify(settings));
}
export const liked = () => ({ uri: settings.user ? `spotify:user:${settings.user.username}:collection` : '', name: 'Liked Songs' });
