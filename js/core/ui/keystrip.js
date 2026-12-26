// Ranges of keys side by side (the samples of a keymap): one bar in parts, the keyboard under it. A click on a part shows
// its settings; the part shown has a handle at each border it shares with a neighbour (drag, or the arrow keys).
//
//   keyStrip({ prev, parts, now, ends, pick(i), drag(on), nameOf }) -> the element
//     prev: the element of the last call: it is kept, so that a drag and the focus go on
//     parts: [{ lo, hi (keys), color, name, title }];  now: the part shown
//     ends: { low, high }: the two borders of the part shown, null for one that cannot move:
//       { at, min, max (places in the steps of the ranges), key(at) -> where that place stands on the keyboard (0 to 128),
//         place(key) -> the nearest place, text (the keys on both sides), set(at) }
//     drag(true) before the first set() of a drag, drag(false) after the last one

import { h, clear } from './dom.js';
import { keyMarks } from './zones.js';

const TOTAL = 128, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const share = (key) => `${((clamp(key, 0, TOTAL) / TOTAL) * 100).toFixed(3)}%`;
const LABEL = { low: 'Border below', high: 'Border above' };

export function keyStrip({ prev, ...opts }) {
  const box = prev?.update ? prev : make();
  box.update(opts);
  return box;
}

function make() {
  const parts = h('div.key-parts'), keys = h('div.zone-keys', { 'aria-hidden': 'true' }), box = h('div.key-strip', parts, keys);
  let o = null, moving = null, drawn = '';
  const move = (end, at) => { const e = o.ends[end], to = e && clamp(at, e.min, e.max); if (e && to !== e.at) e.set(to); };
  const onMove = (ev) => {
    if (!moving || ev.pointerId !== moving.pointer) return;
    ev.preventDefault?.();
    const r = parts.getBoundingClientRect(), e = o.ends[moving.end];
    if (e) move(moving.end, e.place(((ev.clientX - r.left) / (r.width || 1)) * TOTAL));
  };
  const onUp = (ev) => { if (moving && (ev.pointerId === undefined || ev.pointerId === moving.pointer)) stop(); };
  function listen(on) { for (const [t, f] of [['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp], ['blur', onUp]]) window[on ? 'addEventListener' : 'removeEventListener']?.(t, f); }
  function stop() { if (!moving) return; handles[moving.end].classList.remove('moving'); moving = null; listen(false); o.drag?.(false); }
  const handles = Object.fromEntries(['low', 'high'].map((end) => [end, h(`div.zone-end.${end}`, {
    role: 'slider', tabindex: '0', 'aria-orientation': 'horizontal',
    onpointerdown: (ev) => {
      if (ev.button || !o.ends[end]) return;
      ev.preventDefault();
      stop();
      handles[end].focus?.({ preventScroll: true });
      moving = { end, pointer: ev.pointerId };
      handles[end].classList.add('moving');
      o.drag?.(true);
      listen(true);
    },
    onkeydown: (ev) => {
      const e = o.ends[end], d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -12, PageUp: 12 }[ev.key];
      if (!e || ev.ctrlKey || ev.altKey || ev.metaKey) return;
      if (d) move(end, e.at + d); else if (ev.key === 'Home') move(end, e.min); else if (ev.key === 'End') move(end, e.max); else return;
      ev.preventDefault();
      ev.stopPropagation?.();
    },
  })]));
  let buttons = [];
  box.update = (next) => {
    o = next;
    if (buttons.length !== o.parts.length) {
      buttons = o.parts.map((_, i) => h('button.key-part', { type: 'button', onclick: () => o.pick(i) }));
      clear(parts).append(...buttons, handles.low, handles.high);
    }
    o.parts.forEach((p, i) => {
      const b = buttons[i];
      b.style.left = share(p.lo); b.style.width = share(p.hi + 1 - p.lo); b.style.background = p.color;
      b.classList.toggle('current', i === o.now);
      for (const [k, v] of [['aria-label', p.name], ['aria-pressed', String(i === o.now)], ['title', p.title]]) b.setAttribute(k, v);
    });
    for (const [end, el] of Object.entries(handles)) {
      const e = o.ends[end];
      el.hidden = !e;
      if (!e) continue;
      el.style.left = share(e.key(e.at));
      for (const [k, v] of [['aria-label', LABEL[end]], ['aria-valuemin', e.min], ['aria-valuemax', e.max], ['aria-valuenow', e.at], ['aria-valuetext', e.text], ['title', `${LABEL[end]}: ${e.text}`]]) el.setAttribute(k, String(v));
    }
    const sig = o.nameOf(60);
    if (sig !== drawn) { drawn = sig; clear(keys).append(...keyMarks(0, TOTAL - 1, o.nameOf)); }
  };
  box.destroy = stop;
  return box;
}
