// Spotify's own player for web pages (the Web Playback SDK), alone in this frame. Peegify's page tells it what to do by message.
const PAGE = 'https://peegify.example';
const up = m => parent.postMessage(m, PAGE);
let player = null, giveToken = null;

window.onSpotifyWebPlaybackSDKReady = () => {
  player = new Spotify.Player({
    name: 'Peegify', volume: Math.max(0, Math.min(1, +new URLSearchParams(location.search).get('v') || 0)), enableMediaSession: true,
    getOAuthToken: cb => { giveToken = cb; up({ t: 'token' }); },
  });
  player.addListener('ready', d => up({ t: 'ready', id: d.device_id }));
  player.addListener('not_ready', () => up({ t: 'gone' }));
  player.addListener('player_state_changed', s => up({ t: 'state', s: brief(s) }));
  player.addListener('autoplay_failed', () => up({ t: 'error', kind: 'autoplay', message: '' }));
  for (const kind of ['initialization', 'authentication', 'account', 'playback']) player.addListener(kind + '_error', e => up({ t: 'error', kind, message: e.message }));
  player.connect();
};
const brief = s => {
  const t = s?.track_window?.current_track;
  return t ? { uri: t.uri, alt: t.linked_from?.uri || '', name: t.name, artist: (t.artists || []).map(a => a.name).join(', '), paused: s.paused, position: s.position, duration: s.duration, repeat: s.repeat_mode, shuffle: s.shuffle } : null;
};
addEventListener('message', async e => {
  if (e.origin !== PAGE || e.source !== parent) return;
  const { id, what, value } = e.data;
  if (what === 'token') { giveToken?.(value); return; }
  const does = { pause: () => player.pause(), resume: () => player.resume(), seek: () => player.seek(value), volume: () => player.setVolume(value), next: () => player.nextTrack(), state: async () => brief(await player.getCurrentState()) }[what];
  try { up({ t: 'done', id, value: await does() }); } catch (x) { up({ t: 'done', id, error: x.message || 'The player did not answer' }); }
});
addEventListener('error', e => { if (e.target?.tagName === 'SCRIPT') up({ t: 'error', kind: 'load', message: '' }); }, true);
