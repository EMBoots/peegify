// The sound quality tag. Spotify does not tell other apps what it is streaming this second. But it does say which songs exist in lossless
// and what each device can play, and its settings file on this PC has the streaming quality you picked. The lowest of the three is what you get.
import { kind, meta } from './data.js';
import { P } from './player.js';
import { $$, pc } from './ui.js';

const LEVELS = [null, ['24 kbps', 'Low'], ['96 kbps', 'Normal'], ['160 kbps', 'High'], ['320 kbps', 'Very high'], ['Lossless', 'Lossless']];
const DEVICE = { low: 1, normal: 2, high: 3, very_high: 4, hifi: 5, hifi_24: 5 };
export function qualityOf(uri, m, device, setting) {
  if (kind(uri) === 'local') return { text: 'Local file', tip: 'This song is a file on your ' + pc };
  if (kind(uri) !== 'track' || !m) return null;
  const can = device?.capabilities || {}, top = can.supports_hifi?.fully_supported === false ? 4 : 5;
  const plays = Math.min(DEVICE[can.supported_audio_quality] || 5, top), best = Math.min(m.lossless ? 5 : 4, plays);
  const limit = !m.lossless ? 'This song has no lossless version.' : plays < 5 ? `${device.name} cannot play lossless.` : '';
  if (device && !device.is_self) return { text: best === 5 ? 'Up to lossless' : 'Up to ' + LEVELS[best][0], good: best === 5, tip: `${device.name} picks the quality itself. ${limit}`.trim() };
  if (!(setting > 0)) return { text: `Up to ${LEVELS[Math.min(best, 4)][0]}`, tip: setting === 0 ? 'Streaming quality is set to Automatic in Spotify, which never picks lossless.' : 'Peegify could not find the streaming quality you picked in Spotify.' };
  const q = Math.min(setting, best);
  return { text: LEVELS[q][0], good: q === 5, tip: q === 5 ? 'Spotify is set to lossless, and this song and device support it. On a slow connection it can be less.'
    : setting > q ? `${LEVELS[q][1]} quality. ${limit}` : `${LEVELS[q][1]} quality, as set in Spotify.${best === 5 ? ' This song also exists in lossless.' : ''}` };
}
export function drawQuality() {
  const q = P.uri ? qualityOf(P.uri, meta.get(P.uri), P.devices.find(d => d.is_active) || P.devices.find(d => d.is_self), P.setting) : null;
  $$('[data-quality]').forEach(e => { e.hidden = !q; if (q) { e.textContent = q.text; e.title = q.tip; e.classList.toggle('good', !!q.good); } });
}
