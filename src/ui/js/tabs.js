// Dragging the tabs at the top into another order.
import { $, $$ } from './ui.js';
import { moveTab } from './views.js';

export function startTabDrag() {
  const bar = $('#tabs');
  bar.addEventListener('pointerdown', e => {
    const tab = e.target.closest('.tab');
    if (!tab || e.button || e.target.closest('button') || bar.classList.contains('moving')) return;
    const all = $$('.tab', bar), from = all.indexOf(tab), x0 = e.clientX, scroll0 = bar.scrollLeft;
    const spots = all.map(t => ({ left: t.offsetLeft, width: t.offsetWidth })), me = spots[from], gap = all[1] ? spots[1].left - spots[0].left - spots[0].width : 0;
    const low = spots[0].left - me.left, last = spots.at(-1), high = last.left + last.width - me.left - me.width;
    let x = x0, to = from, on = false, frame = 0;
    const place = () => {
      const edge = bar.getBoundingClientRect(), push = x < edge.left + 24 ? -7 : x > edge.right - 24 ? 7 : 0;
      if (push) bar.scrollLeft += push;
      const d = Math.max(low, Math.min(high, x - x0 + bar.scrollLeft - scroll0)), left = me.left + d;
      to = from;
      spots.forEach((s, i) => { const mid = s.left + s.width / 2; if (i > from && left + me.width > mid) to = i; else if (i < from && left < mid) to = Math.min(to, i); });
      all.forEach((t, i) => { t.style.transform = i === from ? `translateX(${d}px)` : i > from && i <= to ? `translateX(${-me.width - gap}px)` : i < from && i >= to ? `translateX(${me.width + gap}px)` : ''; });
      frame = push ? requestAnimationFrame(place) : 0;
    };
    const move = ev => {
      x = ev.clientX;
      if (!on) { if (Math.abs(x - x0) < 5 || all.length < 2) return; on = true; bar.setPointerCapture(e.pointerId); bar.classList.add('moving'); tab.classList.add('held'); }
      cancelAnimationFrame(frame); place();
    };
    const end = ev => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
      cancelAnimationFrame(frame);
      if (!on) return;
      const stop = c => { c.stopPropagation(); c.preventDefault(); };                    // letting go is not a click
      addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => removeEventListener('click', stop, true));
      bar.classList.remove('moving');
      moveTab(from, ev.type === 'pointerup' ? to : from);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  });
}
