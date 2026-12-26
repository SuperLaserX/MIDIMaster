// What the envelope and the EQ graph share (envgraph.js, eqgraph.js): the drawing in real pixels, so that handles stay
// round at any width; the handles (a circle of 5 px in a hit circle of 12 px; each a slider for the keyboard and a
// screen reader); the line that says a value while it changes; the light between a handle and its controls.
//
//   const st = graphFrame({ cls, width, height, name, redraw, press(i, ev), step(i, dx, dy, n), wheel... })
//   st.el, st.root (svg), st.back (what a redraw makes again), st.caption, st.W, st.H (pixels)
//   placeHandles(st, [{ i, x, y, label, text, title, now, min, max, off, readOnly, keys }])   kept between redraws: a
//       drag and the keyboard focus go on
//   sayValue(st, text | null)   at the top of the graph, in place of the stage names: the card does not move
//   st.el.light(key | null)     lights the handle that sets this parameter; el.onLight(fn): fn(keys | null) when the pointer or the
//       focus is on a handle that sets these, and when it leaves

import { h, svg } from './dom.js';

export const HIT = 12;

export function graphFrame({ cls, width, height, redraw, press, step, say }) {
  const back = svg('g', { class: 'env-back' }), front = svg('g', { class: 'env-front' });
  const root = svg('svg', { class: `env-svg ${cls}`, viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', role: 'group' }, back, front);
  const caption = h('div.env-caption.small.muted', { hidden: true }), said = h('div.env-say', { hidden: true, 'aria-hidden': 'true' });
  const el = h('div.env-wrap', h('div.env-box', root, said), caption);
  const st = { el, root, back, front, caption, said, W: width, H: height, handles: [], places: [], drag: null, focus: null, onLight: null };
  const indexOf = (ev) => { for (let n = ev.target; n && n !== root; n = n.parentNode) { const i = n.getAttribute?.('data-pt'); if (i != null) return Number(i); } return null; };
  /** The handle under the pointer: the nearest one where hit circles overlap (of two at one place, the later, but not one that is off). */
  function at(ev) {
    const i = indexOf(ev);
    if (i == null) return null;
    const r = root.getBoundingClientRect?.();
    if (!r?.width) return i;
    const x = ((ev.clientX - r.left) / r.width) * st.W, y = ((ev.clientY - r.top) / r.height) * st.H;
    let best = null, far = HIT + 1;
    for (const p of st.places) { const d = Math.hypot(p.x - x, p.y - y) + (p.off ? 0.01 : 0); if (d <= far) { far = d; best = p.i; } }
    return best ?? i;
  }
  const keysOf = (i) => st.places.find((p) => p.i === i)?.keys ?? null;
  const handle = (i) => st.handles.find((x) => x.i === i)?.g ?? null;
  const show = (i) => { if (i != null) sayValue(st, say(i)); };
  st.show = show;
  root.addEventListener('pointerdown', (ev) => {
    const i = at(ev);
    if (i == null || !press(i, ev)) return;
    ev.preventDefault();
    root.setPointerCapture?.(ev.pointerId);
    handle(i)?.focus?.({ preventScroll: true });
    handle(i)?.classList.add('held');
    show(i);
  });
  const end = () => {
    if (!st.drag) return;
    handle(st.drag.i)?.classList.remove('held');
    st.drag = null;
    show(st.focus); if (st.focus == null) sayValue(st, null);
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  // the page may draw the card again in a drag, which ends the capture: take it again, or end when the button is up
  root.addEventListener('pointermove', (ev) => {
    if (!st.drag) return;
    if (ev.buttons === 0 && ev.pointerType === 'mouse') { end(); return; }
    if (root.hasPointerCapture && !root.hasPointerCapture(ev.pointerId)) { try { root.setPointerCapture(ev.pointerId); } catch { /* the pointer is gone */ } }
  });
  root.addEventListener('pointerover', (ev) => { if (!st.drag) st.onLight?.(keysOf(indexOf(ev))); });
  root.addEventListener('pointerleave', () => { if (!st.drag) st.onLight?.(null); });
  root.addEventListener('focusin', (ev) => { st.focus = indexOf(ev); st.onLight?.(keysOf(st.focus)); if (!st.drag && ev.target?.matches?.(':focus-visible')) show(st.focus); });
  root.addEventListener('focusout', () => { st.focus = null; st.onLight?.(null); if (!st.drag) sayValue(st, null); });
  root.addEventListener('keydown', (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const d = { ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0], ArrowUp: [0, 1, 0], ArrowDown: [0, -1, 0], PageUp: [0, 0, 1], PageDown: [0, 0, -1] }[ev.key];
    const i = d && indexOf(ev);
    if (i == null || !step(i, d, ev.shiftKey ? 10 : 1)) return;
    ev.preventDefault();
    show(i);
  });
  el.onLight = (fn) => { st.onLight = fn; };
  el.light = (key) => { for (const x of st.handles) x.g.classList.toggle('lit', key != null && !!x.keys?.includes(key)); };
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      const r = root.getBoundingClientRect(), w = Math.round(r.width) - 2, hh = Math.round(r.height) - 2; // (its border)
      if (w < 20 || hh < 20 || (w === st.W && hh === st.H)) return;
      st.W = w; st.H = hh; redraw();
    }).observe(root);
  }
  return st;
}

/** The handles as they are now; the elements stay, so that a drag and the focus go on. */
export function placeHandles(st, places) {
  st.places = places;
  while (st.handles.length > places.length) st.front.removeChild(st.handles.pop().g);
  places.forEach((p, n) => {
    let x = st.handles[n];
    if (!x) {
      const g = svg('g', { class: 'env-h', role: 'slider' }), hit = svg('circle', { class: 'env-hit', r: HIT }), dot = svg('circle', { class: 'env-dot', r: 5 }), title = svg('title', {});
      g.append(title, hit, dot);
      x = st.handles[n] = { g, hit, dot, title, was: {} };
      st.front.appendChild(g);
    }
    x.i = p.i; x.keys = p.keys;
    const set = (el, name, v) => { const k = `${el === x.g ? '' : el === x.hit ? 'h ' : 'd '}${name}`, t = v == null ? null : String(v); if (x.was[k] === t) return; x.was[k] = t; if (t == null) el.removeAttribute(name); else el.setAttribute(name, t); };
    const cx = p.x.toFixed(1), cy = p.y.toFixed(1);
    for (const c of [x.hit, x.dot]) { set(c, 'cx', cx); set(c, 'cy', cy); }
    set(x.g, 'data-pt', p.i);
    set(x.g, 'tabindex', p.readOnly ? -1 : 0);
    set(x.g, 'aria-label', p.label); set(x.g, 'aria-valuetext', p.text);
    set(x.g, 'aria-valuemin', p.min); set(x.g, 'aria-valuemax', p.max); set(x.g, 'aria-valuenow', p.now);
    set(x.g, 'aria-readonly', p.readOnly ? 'true' : null);
    x.g.classList.toggle('off', !!p.off); x.g.classList.toggle('fixed', !!p.readOnly);
    if (x.was.title !== p.title) { x.was.title = p.title; x.title.textContent = p.title; }
  });
}

/** Say a value over the graph (null: nothing). */
export function sayValue(st, text) {
  st.said.textContent = text || '';
  st.said.hidden = !text;
  st.el.classList.toggle('saying', !!text);
}

/** The caption under the graph (the name of one of several graphs). */
export function captionOf(st, text) {
  if (st.caption.textContent !== text) st.caption.textContent = text;
  st.caption.hidden = !text;
}

/** One key press: x (get(key)) moved by n steps toward more (dir 1) or less (-1) of fn(v); true when it was set. */
export function stepValue(x, key, dir, n, fn, set) {
  if (!x || x.readOnly) return false;
  const sign = Math.sign(fn(x.max) - fn(x.min)) || 1, v = Math.max(x.min, Math.min(x.max, x.v + sign * dir * n));
  if (v !== x.v) set(key, v);
  return true;
}
