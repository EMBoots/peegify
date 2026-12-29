// Small shared pieces: escaping, icons, menus, toasts, formatting.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
// The same page runs on Windows and on a Mac. There, ⌘ does what Ctrl does here, and the window has macOS's own buttons.
export const mac = /Mac/.test(navigator.platform), pc = mac ? 'Mac' : 'PC';
export const held = e => mac ? e.metaKey : e.ctrlKey;
document.documentElement.toggleAttribute('data-mac', mac);
const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const h = s => String(s ?? '').replace(/[&<>"']/g, c => map[c]);

const I = {
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>', pause: '<path d="M7 5h3.4v14H7zM13.6 5H17v14h-3.4z" fill="currentColor" stroke="none"/>',
  next: '<path d="M5 5v14l10-7z" fill="currentColor"/><path d="M18.5 5v14"/>', prev: '<path d="M19 5v14L9 12z" fill="currentColor"/><path d="M5.5 5v14"/>',
  shuffle: '<path d="M3 7h3.5c5 0 6 10 11 10H21M3 17h3.5c1.8 0 3-1.200 4-2.700M13.500 9.700c1-1.500 2.200-2.700 4-2.700H21M18.500 4.500 21 7l-2.500 2.500M18.500 14.500 21 17l-2.500 2.500"/>',
  repeat: '<path d="M4 11V9.500A3.500 3.500 0 0 1 7.500 6H20M17 3l3 3-3 3M20 13v1.500a3.500 3.500 0 0 1-3.500 3.500H4M7 21l-3-3 3-3"/>',
  heart: '<path d="M12 20s-7.500-4.600-7.500-10.200A4.300 4.300 0 0 1 12 7.200a4.300 4.300 0 0 1 7.500 2.600C19.500 15.400 12 20 12 20z"/>',
  queue: '<path d="M4 6h16M4 11h16M4 16h9M16 15.500v5l4-2.500z"/>', lyrics: '<path d="M4 5h16v11H11l-4 4v-4H4zM8 9h8M8 12h5"/>',
  stage: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', mini: '<path d="M4 5h16v14H4z"/><path d="M12.500 12.500h5v4h-5z" fill="currentColor"/>',
  device: '<path d="M7 3h10v18H7z"/><circle cx="12" cy="15" r="2.500"/><path d="M12 7.500h.01"/>', vol: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>',
  search: '<circle cx="10.500" cy="10.500" r="6"/><path d="m15 15 5 5"/>', home: '<path d="M4 11 12 4l8 7v9h-5.500v-5.500h-5V20H4z"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  back: '<path d="m14.500 5-7 7 7 7"/>', fwd: '<path d="m9.500 5 7 7-7 7"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>', min: '<path d="M5 12h14"/>', max: '<path d="M6 6h12v12H6z"/>',
  compass: '<circle cx="12" cy="12" r="8.500"/><path d="m15.500 8.500-2 5-5 2 2-5z" fill="currentColor"/>',
  mix: '<path d="M3 12c2.500-7 4.500-7 6 0s3.500 7 6 0 3.500-6 6-2"/>',
  folder: '<path d="M3.500 6h6l2 2.500h9V19h-17z"/>', disc: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="2"/>', check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>', trash: '<path d="M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13"/>',
};
export const icon = (n, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[n] || ''}</svg>`;

export const time = ms => {
  const s = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
};
export const span = ms => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
export const num = n => n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);

export function toast(text, cls = '', action) {
  const box = $('#toasts'), t = document.createElement('div');
  if ([...box.children].some(c => c.dataset.t === text)) return;
  t.className = 'toast ' + cls; t.dataset.t = text;
  t.innerHTML = `<span>${h(text)}</span>`;
  if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = () => { t.remove(); action.run(); }; t.append(b); }
  box.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, action ? 7000 : Math.max(3200, text.length * 55));
}

// items: { label, icon, run, on, sc, sub: [items] } | '-' | { head }
let openMenu = null;
export const closeMenu = () => { openMenu?.remove(); openMenu = null; };
export function menu(x, y, items, opts = {}) {
  closeMenu();
  const m = openMenu = document.createElement('div');
  m.className = 'menupop'; m.setAttribute('role', 'menu');
  const fill = list => {
    m.innerHTML = '';
    for (const it of list.filter(Boolean)) {
      if (it === '-') { m.insertAdjacentHTML('beforeend', '<div class="mp-sep"></div>'); continue; }
      if (it.head) { m.insertAdjacentHTML('beforeend', `<div class="mp-h">${h(it.head)}</div>`); continue; }
      const b = document.createElement('button');
      b.className = 'mp-item'; b.setAttribute('role', 'menuitem');
      b.innerHTML = `${it.on !== undefined ? `<i class="tick">${it.on ? icon('check') : ''}</i>` : icon(it.icon || '')}<span>${h(it.label)}</span>${it.sc ? `<kbd>${h(it.sc)}</kbd>` : it.sub ? icon('fwd', 'arrow') : ''}`;
      b.onclick = e => { e.stopPropagation(); if (it.sub) { fill([{ label: 'Back', icon: 'back', back: true, sub: list }, '-', ...it.sub]); place(); } else { closeMenu(); it.run(); } };
      m.append(b);
    }
  };
  const place = () => {
    const r = m.getBoundingClientRect(), up = opts.up || y + r.height > innerHeight - 8;
    m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
    m.style.top = Math.max(8, up ? Math.min(y, innerHeight - 8) - r.height : y) + 'px';
  };
  fill(items); document.body.append(m); place();
  $('button', m)?.focus({ preventScroll: true });
}
addEventListener('pointerdown', e => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); }, true);
addEventListener('blur', closeMenu); addEventListener('resize', closeMenu);
addEventListener('keydown', e => {
  if (!openMenu || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault(); e.stopPropagation();
  const b = $$('button', openMenu), i = b.indexOf(document.activeElement);
  b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length]?.focus();
}, true);

// pictures that fail to load give way to the record icon behind them
document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.classList.add('broken'); }, true);
