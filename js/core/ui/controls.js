// Parameter controls: rotary knob, select, note field, toggle, panel switch, raw hex row.
// Every control calls onChange(value) continuously while dragging; the caller
// coalesces the resulting LOAD messages so only the latest value is sent.

import { h, svg } from './dom.js';
import { noteName, parseNoteName } from '../music.js';
import { parseShown } from '../model/memmap.js';

const onOff = (v) => (v ? 'On' : 'Off');
// Ctrl + click (the Command key on a Mac, where Ctrl + click opens the menu) sets a knob or fader back to its default
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
// (exported with typeOver for a control of the same kind in a file of its own: devices/generic/drawbar.js)
export const resetClick = (e) => (e.button === 0 || e.button === undefined) && (MAC ? e.metaKey : e.ctrlKey);
export const resetOf = (opts) => { const v = typeof opts.reset === 'function' ? opts.reset() : opts.reset; return typeof v === 'number' && !Number.isNaN(v) ? v : null; };
export const TYPE_TITLE = (lo, hi) => `Type a value as shown (${lo} to ${hi}). Enter sets it. Esc cancels.`;

/**
 * The value of a knob or fader typed in a box that lies over the shown value: the value keeps its place and its size,
 * so nothing on the page moves. box: the value's element (css .k-value / .f-value: .editing hides its text).
 * done(text | null): Enter or leaving the box gives the text, Esc null. Returns the input.
 */
export function typeOver(box, text, title, done) {
  const inp = h('input', { type: 'text', value: text, spellcheck: false, title });
  box.classList.add('editing');
  box.appendChild(inp);
  inp.focus(); inp.select();
  let finished = false;
  const end = (commit, key) => {
    if (finished) return; // Enter removes the input, which fires blur again
    finished = true;
    const typed = inp.value;
    inp.remove();
    box.classList.remove('editing');
    done(commit ? typed : null, key);
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') end(true, true); if (e.key === 'Escape') end(false, true); });
  inp.addEventListener('blur', () => end(true, false));
  inp.addEventListener('click', (e) => e.stopPropagation?.()); // a click in the box is not "type a value" again
  // The page is drawn again while the box is open (a read arrived): the box is closed with nothing set, and what was
  // typed goes into the box of the new control (typed() / retype() of a knob or fader). Without this the browser tells
  // the removed box that it lost the focus, and half a value would be set and sent.
  inp.drop = () => {
    if (finished) return null;
    finished = true;
    const state = typedIn(inp);
    inp.remove();
    box.classList.remove('editing');
    return state;
  };
  return inp;
}

/** What a text box holds while the person types in it: {text, start, end} (the caret; null where a box has none). */
export function typedIn(inp) {
  let start = null, end = null;
  if ((inp.type || inp.getAttribute?.('type')) !== 'number') { // (a number box has no caret to read)
    try { start = inp.selectionStart ?? null; end = inp.selectionEnd ?? null; } catch { /* a box without a caret */ }
  }
  return { text: inp.value, start, end };
}

/** Puts what was typed in another box (typedIn) into `inp`, with the focus and the caret; the page does not scroll. */
export function putTyped(inp, state) {
  inp.value = state.text;
  inp.focus?.({ preventScroll: true });
  try { if (state.start != null) inp.setSelectionRange?.(state.start, state.end ?? state.start); } catch { /* a number box has no caret to set */ }
}

const hasFocus = (inp) => typeof document !== 'undefined' && document.activeElement === inp;

const CONF_TITLE = {
  confirmed: 'Confirmed field',
  likely: 'Likely field (matches the K2000 page layout)',
  guess: 'Unconfirmed field',
  user: 'Field labelled by you',
};

function arcPath(cx, cy, r, a0, a1) {
  const p = (a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const [x0, y0] = p(a0);
  const [x1, y1] = p(a1);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/**
 * Rotary knob. Click the value (or double-click the knob) to type one as it is shown: "+90", "-3 dB", "8k".
 * By keyboard (the knob takes the focus; it is a slider for assistive software): the arrow keys one step (Shift: a
 * fine step on wide ranges), Page Up / Page Down a tenth of the range, Home / End the limits, Enter types a value,
 * Delete or Backspace sets opts.reset. Ctrl + click (Command + click on a Mac) sets opts.reset too.
 * opts: {label, value, min, max, format(v)->string, conf, onChange(v), title, readOnly,
 *        parse(text, current) -> value | null (default: parseShown over the shown texts),
 *        scale: {pos(v) -> 0..1, value(t) -> v} (turn by the shown number; core/model/memmap.js shownScale),
 *        reset: value | () -> value | null (the default value, where one is known),
 *        zero: the stored value the arc starts from (default: 0 on a range that crosses it, else min; a pan or a
 *              detune stored as 0-127 names its centre here). A mark on the track shows it when it is not min.
 *        size: 's' (a small dial for strips and table heads; css .knob.s)}
 * el.setValue(v, glide = true): the value from outside (the unit, another control). The arc moves there in a short
 * time (css .knob.k-move); glide false: at once (a graph that is dragged). A turn by the person never glides.
 */
export function knob(opts) {
  const { min, max } = opts;
  let value = opts.value;
  const scale = opts.scale || null;
  const shown = (v) => (opts.format ? opts.format(v) : String(v));
  const parse = opts.parse || ((text, cur) => parseShown(text, { min, max, format: shown, current: cur }));
  const pos = (v) => (scale ? scale.pos(v) : (v - min) / (max - min || 1));
  const A0 = Math.PI * 0.75;
  const A1 = Math.PI * 2.25;
  const whole = arcPath(23, 23, 19, A0, A1);
  const clamp01 = (t) => (t >= 0 ? (t <= 1 ? t : 1) : 0); // (also NaN -> 0)
  const zero = typeof opts.zero === 'number' && opts.zero >= min && opts.zero <= max ? opts.zero : min < 0 && max > 0 ? 0 : min;
  const tz = clamp01(pos(zero));
  const track = svg('path', { class: 'k-track', d: whole, fill: 'none', 'stroke-width': 3.5, 'stroke-linecap': 'round' });
  // The arc is the track's own path, shown from the zero position to the value as one dash, and the pointer is one
  // line turned about the centre: so both can move to a value that arrives (css .knob.k-move).
  const arc = svg('path', { class: 'k-arc', d: whole, pathLength: 1, fill: 'none', 'stroke-width': 3.5, 'stroke-linecap': 'round' });
  const az = A0 + (A1 - A0) * tz;
  const mark = tz > 0.004 ? svg('line', { class: 'k-zero', 'stroke-width': 2, 'stroke-linecap': 'round',
    x1: (23 + 16.5 * Math.cos(az)).toFixed(2), y1: (23 + 16.5 * Math.sin(az)).toFixed(2), x2: (23 + 21.5 * Math.cos(az)).toFixed(2), y2: (23 + 21.5 * Math.sin(az)).toFixed(2) }) : null;
  const disc = svg('circle', { class: 'k-disc', cx: 23, cy: 23, r: 13 });
  const pointer = svg('line', { class: 'k-ptr', x1: 27, y1: 23, x2: 34, y2: 23, 'stroke-width': 2.2, 'stroke-linecap': 'round' });
  pointer.style.transformOrigin = '23px 23px';
  const icon = svg('svg', { viewBox: '0 0 46 46' }, track, mark, arc, disc, pointer);
  const valueText = h('span');
  const valueEl = h('div.k-value', valueText);
  const el = h('div.knob.' + (opts.conf || 'confirmed') + (opts.readOnly ? '.readonly' : '') + (opts.size === 's' ? '.s' : ''), { title: opts.title || `${opts.label}${opts.conf ? ' - ' + CONF_TITLE[opts.conf] : ''}`,
    tabindex: opts.readOnly ? -1 : 0, role: 'slider', 'aria-label': opts.label || null, 'aria-valuemin': min, 'aria-valuemax': max, 'aria-readonly': opts.readOnly ? 'true' : null },
    opts.conf === 'guess' ? h('span.k-conf', '?') : null,
    h('div.k-label', opts.label), icon, valueEl); // the name above the dial, the value under it

  function draw() {
    const t = clamp01(pos(value));
    const len = Math.abs(t - tz);
    arc.style.strokeDasharray = `${len.toFixed(4)} 2`;
    arc.style.strokeDashoffset = (-Math.min(t, tz)).toFixed(4);
    arc.style.visibility = len < 0.0022 ? 'hidden' : ''; // (a dash of no length would still show its round ends)
    pointer.style.transform = `rotate(${(135 + 270 * t).toFixed(2)}deg)`;
    valueText.textContent = opts.format ? opts.format(value) : String(value);
    el.setAttribute('aria-valuenow', value);
    el.setAttribute('aria-valuetext', valueText.textContent);
  }
  function set(v, notify = true) {
    v = Math.max(min, Math.min(max, Math.round(v)));
    if (v === value) return;
    value = v;
    el.classList.remove('k-move'); // the person's own turn is followed at once
    draw();
    if (notify) opts.onChange?.(v);
  }

  // Dragging: a full turn in about 160 pixels (Shift: fine). Knobs turning by the shown number (scale) move
  // their position and take the value showing the number there.
  let dragY = null;
  let dragV = 0;
  icon.addEventListener('pointerdown', (e) => {
    if (opts.readOnly) return;
    if (resetClick(e)) { const v = resetOf(opts); if (v !== null) { e.preventDefault?.(); set(v); } return; } // back to the default
    icon.setPointerCapture(e.pointerId);
    dragY = e.clientY; dragV = scale ? pos(value) : value;
    el.classList.add('dragging');
  });
  icon.addEventListener('pointermove', (e) => {
    if (dragY === null) return;
    const dy = dragY - e.clientY;
    if (scale) { set(scale.value(dragV + dy * (e.shiftKey ? 1 / 1600 : 1 / 160))); return; }
    const range = max - min;
    const speed = e.shiftKey ? Math.max(0.15, range / 1600) : range > 64 ? Math.max(0.5, range / 160) : Math.max(0.12, range / 120);
    set(dragV + dy * speed);
  });
  const dragEnd = () => { dragY = null; el.classList.remove('dragging'); };
  icon.addEventListener('pointerup', dragEnd);
  icon.addEventListener('pointercancel', dragEnd);
  // The wheel: one step (Shift: ten) on ranges up to 255; wider ranges about 1/200 of the turn (Shift: finer)
  icon.addEventListener('wheel', (e) => {
    if (opts.readOnly) return;
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    if (scale) { // the next value that shows another number
      let next = value;
      for (let k = 1; k <= 64 && next === value; k *= 2) next = scale.value(pos(value) + dir * k * (e.shiftKey ? 0.001 : 0.005));
      set(next);
      return;
    }
    const range = max - min;
    const step = range > 255 ? Math.max(1, Math.round(range / (e.shiftKey ? 2000 : 200))) : e.shiftKey ? 10 : 1;
    set(value + dir * step);
  }, { passive: false });
  icon.addEventListener('dblclick', () => edit());
  valueEl.addEventListener('click', () => edit());
  // The keys (the knob has the focus, not the box a value is typed in): each change goes out as a turn does
  el.addEventListener('keydown', (e) => {
    if (opts.readOnly || e.target !== el || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const dir = { ArrowUp: 1, ArrowRight: 1, PageUp: 1, ArrowDown: -1, ArrowLeft: -1, PageDown: -1 }[k];
    const page = k === 'PageUp' || k === 'PageDown';
    if (dir) {
      if (scale) { // the next value that shows another number (Page keys: a tenth of the turn)
        let next = value;
        if (page) next = scale.value(Math.max(0, Math.min(1, pos(value) + dir * 0.1)));
        for (let n = 1; n <= 64 && next === value; n *= 2) next = scale.value(Math.max(0, Math.min(1, pos(value) + dir * n * (e.shiftKey ? 0.001 : 0.005))));
        set(next);
      } else {
        const range = max - min;
        set(value + dir * (page ? Math.max(1, Math.round(range / 10)) : range > 255 && !e.shiftKey ? Math.max(1, Math.round(range / 200)) : 1));
      }
    } else if (k === 'Home') set(min);
    else if (k === 'End') set(max);
    else if (k === 'Enter') edit(true);
    else if (k === 'Delete' || k === 'Backspace') {
      const v = resetOf(opts);
      if (v === null) return;
      set(v);
    } else return;
    e.preventDefault();
    e.stopPropagation?.();
  });

  let typing = null; // the box a value is typed in, while it is open
  function edit(byKey = false, state = null) {
    if (opts.readOnly || typing) return;
    typing = typeOver(valueEl, shown(value), TYPE_TITLE(shown(min), shown(max)), (text, key) => {
      typing = null;
      if (text !== null && text.trim() !== '' && text.trim() !== shown(value)) {
        const v = parse(text, value);
        if (v == null) {
          el.classList.add('error');
          setTimeout(() => el.classList.remove('error'), 1200);
        } else set(v);
      }
      draw();
      if (key && byKey) el.focus?.(); // typed by keyboard: the keys go on at the knob
    });
    if (state) putTyped(typing, state);
  }

  draw();
  // a page drawn again while a value is typed: typed() closes the box with nothing set and gives what it held,
  // retype(state) opens the box of the new control with it
  el.typed = () => { const state = typing?.drop() ?? null; typing = null; return state; };
  el.retype = (state) => edit(true, state);
  el.typeValue = () => edit(true); // (the menu of the control)
  el.setValue = (v, glide = true) => { el.classList.toggle('k-move', !!glide); value = v; draw(); };
  el.setState = (state) => { el.classList.toggle('pending', state === 'pending'); el.classList.toggle('error', state === 'error'); };
  // The value the sound had when it was read, as a tick across the track (css .k-base); null: none. Made only when
  // asked for (views/editor.js marks the settings that differ), so a page of dials does not pay for it.
  let base = null;
  el.setBase = (v) => {
    if (v === null || v === undefined || Number.isNaN(Number(v))) { base?.remove(); base = null; return; }
    const a = A0 + (A1 - A0) * clamp01(pos(Number(v)));
    if (!base) { base = svg('line', { class: 'k-base', 'stroke-width': 2, 'stroke-linecap': 'round' }); icon.insertBefore(base, disc); }
    base.setAttribute('x1', (23 + 15.5 * Math.cos(a)).toFixed(2)); base.setAttribute('y1', (23 + 15.5 * Math.sin(a)).toFixed(2));
    base.setAttribute('x2', (23 + 22.5 * Math.cos(a)).toFixed(2)); base.setAttribute('y2', (23 + 22.5 * Math.sin(a)).toFixed(2));
  };
  return el;
}

/**
 * Vertical slide fader, for units whose panel has slide potentiometers (the Nymphes; the user, 2026-12-07: "I'd
 * like to match that in its editor"). The same options and methods as knob(): drag the cap (or click the track to
 * jump there), the wheel steps, click the value (or double-click the fader) to type one as it is shown.
 */
export function fader(opts) {
  const { min, max } = opts;
  let value = opts.value;
  const scale = opts.scale || null;
  const shown = (v) => (opts.format ? opts.format(v) : String(v));
  const parse = opts.parse || ((text, cur) => parseShown(text, { min, max, format: shown, current: cur }));
  const pos = (v) => (scale ? scale.pos(v) : (v - min) / (max - min || 1));
  const at = (t) => (scale ? scale.value(Math.max(0, Math.min(1, t))) : min + Math.max(0, Math.min(1, t)) * (max - min));
  const fill = h('div.f-fill');
  const cap = h('div.f-cap');
  const track = h('div.f-track', { tabIndex: opts.readOnly ? -1 : 0, role: 'slider', 'aria-orientation': 'vertical', 'aria-label': opts.label || null, 'aria-valuemin': min, 'aria-valuemax': max }, h('div.f-slot'), fill, cap);
  const valueText = h('span');
  const valueEl = h('div.f-value', valueText);
  const el = h('div.fader' + (opts.readOnly ? '.readonly' : ''), { title: opts.title || opts.label }, valueEl, track, h('div.f-label', opts.label));

  const zero = typeof opts.zero === 'number' && opts.zero >= min && opts.zero <= max ? opts.zero : min < 0 && max > 0 ? 0 : min;
  function draw() {
    const t = Math.max(0, Math.min(1, pos(value)));
    const tz = Math.max(0, Math.min(1, pos(zero)));
    cap.style.bottom = `calc(${(t * 100).toFixed(2)}% - 6px)`;
    fill.style.bottom = `${(Math.min(t, tz) * 100).toFixed(2)}%`;
    fill.style.height = `${(Math.abs(t - tz) * 100).toFixed(2)}%`;
    valueText.textContent = shown(value);
    track.setAttribute('aria-valuenow', value);
    track.setAttribute('aria-valuetext', valueText.textContent);
  }
  function set(v, notify = true) {
    v = Math.max(min, Math.min(max, Math.round(v)));
    if (v === value) return;
    value = v;
    el.classList.remove('k-move'); // the person's own move is followed at once
    draw();
    if (notify) opts.onChange?.(v);
  }
  // the pointer's height on the track (0 at the bottom, 1 at the top)
  const tOf = (e) => { const r = track.getBoundingClientRect(); return r.height ? (r.bottom - e.clientY) / r.height : pos(value); };
  // dragging the cap keeps its offset (no jump); a click on the track jumps there; Shift: fine
  let drag = null;
  track.addEventListener('pointerdown', (e) => {
    if (opts.readOnly) return;
    if (resetClick(e)) { const v = resetOf(opts); if (v !== null) { e.preventDefault?.(); set(v); } return; } // back to the default
    track.setPointerCapture?.(e.pointerId);
    const onCap = e.target === cap;
    drag = { y: e.clientY, t: onCap ? pos(value) : tOf(e) };
    if (!onCap) set(at(drag.t));
    e.preventDefault();
  });
  track.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const h0 = track.getBoundingClientRect().height || 120;
    set(at(drag.t + ((drag.y - e.clientY) / h0) * (e.shiftKey ? 0.1 : 1)));
  });
  const stop = () => { drag = null; };
  track.addEventListener('pointerup', stop);
  track.addEventListener('pointercancel', stop);
  // the wheel and the arrow keys: one step (Shift / Page keys: ten) on ranges up to 255; wider ranges 1/200
  const step = (dir, big) => {
    if (scale) {
      let next = value;
      for (let k = 1; k <= 64 && next === value; k *= 2) next = scale.value(pos(value) + dir * k * (big ? 0.02 : 0.005));
      set(next);
      return;
    }
    const range = max - min;
    set(value + dir * (range > 255 ? Math.max(1, Math.round(range / (big ? 20 : 200))) : big ? 10 : 1));
  };
  track.addEventListener('wheel', (e) => {
    if (opts.readOnly) return;
    e.preventDefault();
    step(e.deltaY < 0 ? 1 : -1, e.shiftKey);
  }, { passive: false });
  track.addEventListener('keydown', (e) => {
    if (opts.readOnly) return;
    const dir = { ArrowUp: 1, ArrowRight: 1, PageUp: 1, ArrowDown: -1, ArrowLeft: -1, PageDown: -1 }[e.key];
    if (dir) { e.preventDefault(); step(dir, e.shiftKey || e.key.startsWith('Page')); }
    else if (e.key === 'Home') set(min);
    else if (e.key === 'End') set(max);
    else if (e.key === 'Delete' || e.key === 'Backspace') { const v = resetOf(opts); if (v !== null) { e.preventDefault(); set(v); } }
  });
  track.addEventListener('dblclick', () => edit());
  valueEl.addEventListener('click', () => edit());

  let typing = null; // the box a value is typed in, while it is open
  function edit(state = null) {
    if (opts.readOnly || typing) return;
    typing = typeOver(valueEl, shown(value), TYPE_TITLE(shown(min), shown(max)), (text) => {
      typing = null;
      if (text !== null && text.trim() !== '' && text.trim() !== shown(value)) {
        const v = parse(text, value);
        if (v == null) {
          el.classList.add('error');
          setTimeout(() => el.classList.remove('error'), 1200);
        } else set(v);
      }
      draw();
    });
    if (state) putTyped(typing, state);
  }

  draw();
  el.typed = () => { const state = typing?.drop() ?? null; typing = null; return state; }; // (as the knob's)
  el.retype = (state) => edit(state);
  el.typeValue = () => edit();
  el.setValue = (v, glide = true) => { el.classList.toggle('k-move', !!glide); value = v; draw(); };
  el.setState = (state) => { el.classList.toggle('pending', state === 'pending'); el.classList.toggle('error', state === 'error'); };
  // the value the sound had when it was read, as a tick across the slot (as the knob's setBase)
  let base = null;
  el.setBase = (v) => {
    if (v === null || v === undefined || Number.isNaN(Number(v))) { base?.remove(); base = null; return; }
    if (!base) { base = h('div.f-base'); track.insertBefore(base, cap); }
    base.style.bottom = `calc(${(Math.max(0, Math.min(1, pos(Number(v)))) * 100).toFixed(2)}% - 1px)`;
  };
  return el;
}

function labelRow(label, conf) {
  return h('span.p-label', h('span.conf-dot.' + (conf || 'confirmed'), { title: CONF_TITLE[conf || 'confirmed'] }), label);
}

/** A lazy list (selectField lazy) of more choices than this holds only its choice until it is used. */
export const LAZY_LIST = 3;

/** Select from a list of {value,label}. opts.lazy: see below; the element's fill() puts every choice in. */
export function selectField(opts) {
  const option = (o) => h('option', { value: o.value }, o.label);
  const unlisted = (v) => ({ value: v, label: `${v} (unlisted)` });
  const find = (v) => opts.options.find((o) => String(o.value) === String(v)) || unlisted(v);
  // lazy: the list holds only its choice until it is used. The choices of a page are most of its elements (measured:
  // 3 300 of 6 900 on the largest editor, and half of the time the browser needs to lay the page out). They are put in
  // when the pointer goes down on the list or it gets the focus or a key, before the browser opens it. Only where the
  // list's width does not come from its choices (the control grid), and only in a browser with pointer events.
  let full = !(opts.lazy && opts.options.length > LAZY_LIST && typeof PointerEvent === 'function');
  const sel = h('select', { disabled: opts.readOnly, onchange: () => opts.onChange?.(Number(sel.value)) },
    full ? opts.options.map(option) : option(find(opts.value)));
  if (full && !opts.options.some((o) => o.value === opts.value)) sel.appendChild(option(unlisted(opts.value)));
  sel.value = String(opts.value);
  const put = (list) => { sel.textContent = ''; sel.append(...list.map(option)); };
  const fill = () => {
    if (full) return;
    full = true;
    const v = sel.value;
    put(opts.options.some((o) => String(o.value) === v) ? opts.options : [...opts.options, unlisted(v)]);
    sel.value = v;
  };
  if (!full) for (const type of ['pointerdown', 'mousedown', 'focus', 'keydown']) sel.addEventListener(type, fill);
  const el = h('div.pfield', labelRow(opts.label, opts.conf), sel);
  el.setValue = (v) => {
    if (!full) put([find(v)]);
    sel.value = String(v);
  };
  /** Puts every choice in now (a lazy list that stands where its width comes from its choices). */
  el.fill = fill;
  return el;
}


/** Note number field showing the key name. */
export function noteField(opts) {
  const inp = h('input', { type: 'text', value: noteName(opts.value), size: 5, disabled: opts.readOnly });
  let dropped = false; // typed(): the page is drawn again and the new box goes on with the text; this one sets nothing
  const commit = () => {
    if (dropped) return;
    const v = /^-?[0-9]+$/.test(inp.value.trim()) ? Number(inp.value) : parseNoteName(inp.value);
    if (v === null || v < 0 || v > 127) { inp.value = noteName(opts.value); return; }
    opts.value = v;
    inp.value = noteName(v);
    opts.onChange?.(v);
  };
  inp.addEventListener('change', commit);
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      opts.value = Math.max(0, Math.min(127, opts.value + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1)));
      inp.value = noteName(opts.value);
      opts.onChange?.(opts.value);
    }
  });
  const el = h('div.pfield', labelRow(opts.label, opts.conf), inp);
  el.setValue = (v) => { opts.value = v; inp.value = noteName(v); };
  el.typed = () => { if (!hasFocus(inp) || inp.value === noteName(opts.value)) return null; dropped = true; return typedIn(inp); };
  el.retype = (state) => putTyped(inp, state);
  return el;
}

/**
 * A typed stored value. opts: {label, value, min, max, readOnly, conf, onChange(v), extra (elements beside the box),
 *   format(v) -> what the value reads as (shown beside the box; under it in the control grid),
 *   unit: text shown inside the box after the number ("ms", "%")}
 * The text is selected when the box gets the focus, so typing replaces it. Up / Down step by 1 (Shift: 10); the wheel
 * steps only while the box has the focus. A number outside the range is set to the limit and the box shows that for a
 * moment (css .num.limited). A box left empty keeps its value.
 */
/**
 * A value that the page only shows: its text, no box and no list (they look as if they could be changed).
 * opts: {label, value, format(v) -> text, conf}
 */
export function readField(opts) {
  const out = h('output.read-value', opts.format(opts.value));
  const name = () => out.setAttribute('aria-label', `${opts.label}: ${out.textContent}`);
  const el = h('div.pfield.read', labelRow(opts.label, opts.conf), out);
  el.setValue = (v) => { out.textContent = opts.format(v); name(); };
  name();
  return el;
}

export function numberField(opts) {
  let value = opts.value;
  // what the value reads as; nothing when that is the number itself
  const reads = (v) => { const t = opts.format ? opts.format(v) : ''; return String(t) === String(v) ? '' : t; };
  const out = h('span.small.muted.num-out', reads(value));
  const inp = h('input', { type: 'number', value, min: opts.min, max: opts.max, disabled: opts.readOnly });
  let flash = 0;
  const take = (n) => {
    const v = Math.max(opts.min, Math.min(opts.max, n));
    if (v !== n) { // outside the range: the limit, and a sign that the number was changed
      el.classList.add('limited');
      clearTimeout(flash);
      flash = setTimeout(() => el.classList.remove('limited'), 600);
    }
    inp.value = v;
    out.textContent = reads(v);
    if (v === value) return;
    value = v;
    opts.onChange?.(v);
  };
  let dropped = false; // typed(): the page is drawn again and the new box goes on with the text; this one sets nothing
  let keepText = false; // retype(): the text typed so far is not selected, the next key adds to it
  const typingNow = () => hasFocus(inp) && String(inp.value) !== String(value);
  inp.addEventListener('change', () => {
    if (dropped) return;
    const text = String(inp.value ?? '').trim();
    if (text === '' || Number.isNaN(Number(text))) { inp.value = value; return; } // nothing typed: the value stays
    take(Number(text));
  });
  inp.addEventListener('focus', () => { if (!keepText) inp.select?.(); });
  inp.addEventListener('keydown', (e) => {
    if (opts.readOnly || !e.shiftKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault(); // Shift: ten at a time (the browser's own step is 1)
    take((Number(inp.value) || 0) + (e.key === 'ArrowUp' ? 10 : -10));
  });
  // the unit stands inside the box, after the number (css .num-in: the box keeps room for it)
  const unit = opts.unit ? h('span.num-unit', { 'aria-hidden': 'true' }, opts.unit) : null;
  const boxed = unit ? h('span.num-in', { style: `--unit-w: ${String(opts.unit).length}ch` }, inp, unit) : inp;
  const el = h('div.pfield.num', labelRow(opts.label, opts.conf), h('div.row.num-box', boxed, opts.extra || null), out);
  if (typeof opts.label === 'string' && opts.label) inp.setAttribute('aria-label', unit ? `${opts.label} (${opts.unit})` : opts.label);
  // (a value that arrives while the person types leaves the text typed so far)
  el.setValue = (v) => { const typing = typingNow(); value = v; if (!typing) inp.value = v; out.textContent = reads(v); };
  el.typed = () => { if (!typingNow()) return null; dropped = true; return typedIn(inp); };
  el.retype = (state) => { keepText = true; try { putTyped(inp, state); } finally { keepText = false; } };
  return el;
}

/**
 * A value typed as it is shown ("-12", "L50", "1.5 ms"), for a table where a dial has no room.
 * opts: {label, value, min, max, format, parse(text, value) -> value | null, readOnly, onChange}. Up and Down step, with Shift by ten.
 */
export function textField(opts) {
  let value = opts.value, from = '', dropped = false, keepText = false;
  const text = (v) => String(opts.format(v)), inp = h('input', { type: 'text', spellcheck: false, autocomplete: 'off', disabled: opts.readOnly, 'aria-label': opts.label });
  const show = () => { inp.value = from = text(value); };
  inp.style.width = `calc(${Math.min(18, Math.max(4, ...[opts.min, opts.max, Math.round((opts.min + opts.max) / 2), value].map((v) => text(v).length)))}ch + 24px)`;
  const take = (v) => { const was = value; value = v; show(); if (v !== was) opts.onChange?.(v); };
  const commit = () => {
    const typed = inp.value.trim();
    if (dropped || !typed || typed === from) { if (!dropped) show(); return; }
    const to = opts.parse(typed, value);
    if (to == null) { inp.classList.add('error'); setTimeout(() => inp.classList.remove('error'), 1200); show(); return; }
    take(to);
  };
  inp.addEventListener('focus', () => { if (!keepText) inp.select?.(); });
  inp.addEventListener('change', commit);
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { commit(); inp.select?.(); return; }
    if (e.key === 'Escape') { if (inp.value !== from) { show(); inp.select?.(); e.stopPropagation?.(); } return; }
    const by = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (!by || opts.readOnly || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    commit();
    take(Math.max(opts.min, Math.min(opts.max, value + by * (e.shiftKey ? 10 : 1))));
    inp.select?.();
  });
  const el = h('div.pfield.typed', labelRow(opts.label, opts.conf), inp);
  const typingNow = () => hasFocus(inp) && inp.value !== from;
  el.setValue = (v) => { value = v; if (!typingNow()) show(); };
  el.typed = () => { if (!typingNow()) return null; dropped = true; return typedIn(inp); };
  el.retype = (state) => { keepText = true; try { putTyped(inp, state); } finally { keepText = false; } };
  show();
  return el;
}

export function toggleField(opts) {
  const btn = h('button.btn.small.toggle' + (opts.value ? '.on' : ''), {
    disabled: opts.readOnly,
    onclick: () => { opts.value = opts.value ? 0 : 1; btn.classList.toggle('on', !!opts.value); btn.textContent = onOff(opts.value); opts.onChange?.(opts.value); },
  }, onOff(opts.value));
  const el = h('div.pfield', labelRow(opts.label, opts.conf), btn);
  el.setValue = (v) => { opts.value = v; btn.classList.toggle('on', !!v); btn.textContent = onOff(v); };
  return el;
}

// the words of a true off / on pair, as a firmware shows them (signs around them are left out: "-OFF-", "--ON--")
const OFF_WORDS = new Set(['off', 'dis', 'disable', 'disabled']);
const ON_WORDS = new Set(['on', 'ena', 'enable', 'enabled', 'active']);
const pairWord = (o) => String(Array.isArray(o) ? o[1] ?? '' : o ?? '').toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
/**
 * The two choices of a list when they are a true off / on pair, as [off choice, on choice] (the list may hold them in
 * either order); null for anything else. Pairs: Off / On, Disable / Enable (also "Dis" / "Ena", "Disabled" /
 * "Enabled", "Off" / "Active") and No / Yes. Two-value choices are no switches: Saw / Pulse, Poly / Mono, 0 / 1 (which is
 * as often a format or a shape as a switch), "-" / On.
 */
export function offOnPair(options) {
  if (!Array.isArray(options) || options.length !== 2 || !options.every(Array.isArray)) return null;
  const [a, b] = options.map(pairWord);
  const is = (off, on) => (OFF_WORDS.has(off) && ON_WORDS.has(on)) || (off === 'no' && on === 'yes');
  return is(a, b) ? [options[0], options[1]] : is(b, a) ? [options[1], options[0]] : null;
}

/**
 * A panel button with a lamp for a two-way setting: opts.options [[off, label], [on, label]]; the button shows the
 * current choice's label and lights for the second one ("On", "Triangle"). Click toggles.
 */
export function switchField(opts) {
  const [[v0, l0], [v1, l1]] = opts.options;
  const text = (v) => (v === v1 ? l1 : v === v0 ? l0 : String(v));
  const lamp = h('span.lamp');
  const caption = h('span', text(opts.value));
  // for a screen reader: the setting's name with the word shown, and whether the lamp is lit
  const said = (v) => { btn.setAttribute('aria-pressed', v === v1 ? 'true' : 'false'); if (opts.label) btn.setAttribute('aria-label', `${opts.label}: ${text(v)}`); };
  const btn = h('button.btn.small.toggle.switch' + (opts.value === v1 ? '.on' : ''), {
    type: 'button', disabled: opts.readOnly, title: opts.title || '',
    onclick: () => { el.setValue(opts.value === v1 ? v0 : v1); opts.onChange?.(opts.value); },
  }, lamp, caption);
  said(opts.value);
  const el = h('div.pfield', labelRow(opts.label, opts.conf), btn);
  el.setValue = (v) => { opts.value = v; btn.classList.toggle('on', v === v1); caption.textContent = text(v); said(v); };
  return el;
}

// ------------------------------------------------------------ the control grid (css .pgrid; views/editor.js)
// A card's controls stand on columns of one width (--cell). A control takes as many as its widest text needs: two for a
// knob, a number or a list of short words, three for most lists, up to seven for long names. The width of a text is
// reckoned from its characters (13 px text face), near enough to choose a number of columns: nothing is laid out.
const CHAR_W = new Float32Array(128).fill(7.1); // lower case, on average
for (const c of "ijl.,:;'|!") CHAR_W[c.charCodeAt(0)] = 3.4;
for (const c of ' ()[]{}frt-/\\"*`') CHAR_W[c.charCodeAt(0)] = 4.6;
for (const c of 'ABCDEFGHJKLNOPQRSTUVXYZ0123456789#+=<>~&?$_') CHAR_W[c.charCodeAt(0)] = 8.6;
for (const c of 'MWmw@%') CHAR_W[c.charCodeAt(0)] = 11.4;
CHAR_W[73] = 3.6; // I
const CELL = 36, CELL_GAP = 8;
/** The width of a text in the 13 px text face, in px (an estimate from its characters). */
export function textWidth(text) {
  const s = String(text ?? '');
  let w = 0;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); w += c < 128 ? CHAR_W[c] : 9; }
  return w;
}
/**
 * The columns of the control grid that `px` of content need (2 to 7). cell: the least width of a column there in px
 * (css --cell: 36, 32 in the compact density, 28 in the rows of a card).
 */
export const cellSpan = (px, cell = CELL) => Math.max(2, Math.min(7, Math.ceil((px + CELL_GAP) / (cell + CELL_GAP))));
const widthOfList = new WeakMap(); // a definition's own list of choices: reckoned once
/**
 * The columns a list of choices needs in the control grid: its longest choice plus the list's own edge and arrow.
 * options: [{label}] or [[value, label]].
 */
export function listSpan(options, cell = CELL) {
  if (!Array.isArray(options) || !options.length) return 3;
  return cellSpan(listWidth(options) + 46, cell);
}
/** The width of the longest choice, in px (no more than the widest cell). */
export function listWidth(options) {
  let w = widthOfList.get(options);
  if (w === undefined) {
    w = 0;
    const top = 7 * (CELL + CELL_GAP); // wider than any cell: no need to go on
    for (let i = 0; i < options.length && w < top; i++) {
      const o = options[i];
      const x = textWidth(Array.isArray(o) ? o[1] : o?.label);
      if (x > w) w = x;
    }
    widthOfList.set(options, w);
  }
  return w;
}

/**
 * Raw byte editor for a segment.
 * opts: {bytes (Uint8Array incl. tag), known:Set(offsets), onChange(index, value)}
 */
export function hexRow(opts) {
  const row = h('div.hexrow');
  row.appendChild(h('div.hx-tag', { title: 'Segment tag' }, opts.bytes[0].toString(16).padStart(2, '0')));
  for (let i = 1; i < opts.bytes.length; i++) {
    const idx = i - 1;
    const inp = h('input' + (opts.known?.has(idx) ? '.known' : ''), {
      value: opts.bytes[i].toString(16).padStart(2, '0'), maxlength: 2,
      title: `data[${idx}] = ${opts.bytes[i]} (signed ${opts.bytes[i] > 127 ? opts.bytes[i] - 256 : opts.bytes[i]})`,
    });
    inp.addEventListener('change', () => {
      const v = parseInt(inp.value, 16);
      if (Number.isNaN(v) || v < 0 || v > 255) { inp.value = opts.bytes[i].toString(16).padStart(2, '0'); return; }
      inp.value = v.toString(16).padStart(2, '0');
      inp.classList.add('changed');
      opts.onChange?.(idx, v);
    });
    inp.addEventListener('wheel', (e) => {
      e.preventDefault();
      const v = (parseInt(inp.value, 16) + (e.deltaY < 0 ? 1 : -1) + 256) & 0xff;
      inp.value = v.toString(16).padStart(2, '0');
      inp.classList.add('changed');
      opts.onChange?.(idx, v);
    }, { passive: false });
    row.appendChild(inp);
  }
  return row;
}
