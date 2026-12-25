// The drawbar of a tone wheel organ, for units whose panel has real drawbars (a parameter with control: 'drawbar',
// views/editor.js). A drawbar is pulled towards the player: pushed in (the lowest value) its handle is at the top,
// pulled out (the highest) at the bottom, and the rod shows the numbers that came out of the housing, as on the
// instrument. The handle has the colour of its footage: brown for 16' and 5 1/3', white for 8' and its octaves,
// black for the other harmonics (drawbarColour, or opts.colour).
//
// In every other respect it is a fader (core/ui/controls.js fader()): the same options and methods, and the same
// parts (css .fader .f-value / .f-track / .f-cap / .f-label). So rows of drawbars, typed values, the line that names
// the control under the pointer, the marks of "Changed only" and the sound generator treat it as they treat a fader.
//
//   Pointer (mouse, pen, touch): drag the handle, or click under or over it to bring it there. Shift: fine.
//                                Ctrl + click (Command on a Mac): the default value.
//   Wheel: down pulls out, up pushes in (the handle goes the way the wheel turns).
//   Keys:  Arrow down / right pull out one step, Arrow up / left push in; Page Down / Page Up a larger step;
//          Home pushed in, End pulled out; Delete or Backspace the default value.
//          (No digit keys: 2, 3, 5, 6 and 7 play notes on the computer keyboard, and a person listens while pulling.)
//   The number above it: click it (or double-click the drawbar) to type a value as it is shown.
//
// For a screen reader it is a vertical slider named opts.name (the whole name: "Upper 16'"), called a drawbar, whose
// value text says "pushed in" and "pulled out" at the two ends.

import { h } from '../../core/ui/dom.js';
import { typeOver, putTyped, resetClick, resetOf, TYPE_TITLE } from '../../core/ui/controls.js';
import { parseShown } from '../../core/model/memmap.js';

export const DRAWBAR_COLOURS = ['brown', 'white', 'black'];

// "16'", "5 1/3'", "5-1/3'", "Upper 2 2/3'": the feet, and the fraction where one is written
const FOOTAGE = /(\d+)(?:[\s-]*(\d)\/(\d))?\s*['\u2032\u2019]/;

/**
 * The colour of a drawbar's handle, from the footage in its name: 16' and 5 1/3' are brown (the sub-octave and its
 * fifth), 8', 4', 2' and 1' white, the fifths and the third above them (2 2/3', 1 3/5', 1 1/3') black. A name
 * without a footage gives white.
 */
export function drawbarColour(label) {
  const m = FOOTAGE.exec(String(label ?? ''));
  if (!m) return 'white';
  const feet = Number(m[1]);
  if (m[2]) return feet >= 5 ? 'brown' : 'black';
  return feet >= 16 ? 'brown' : 'white';
}

/**
 * The whole name of a drawbar for a screen reader: a name that is only a footage ("16'") gets the row or the card it
 * stands in before it ("Upper 16'"); a card that is only called "Drawbars" adds nothing.
 */
export function drawbarName(label, ...around) {
  const text = String(label ?? '').trim();
  if (text.replace(FOOTAGE, '').trim()) return text;
  const where = around.find((a) => typeof a === 'string' && a.trim() && !/^drawbars?$/i.test(a.trim()));
  return where ? `${where.trim()} ${text}` : text;
}

/**
 * A drawbar. opts: {label (the footage under it), name (the whole name, for a screen reader; default: label),
 *   value, min, max, colour: 'brown' | 'white' | 'black' (default: from the label), format(v) -> string,
 *   parse(text, current) -> value | null, scale: {pos(v) -> 0..1, value(t) -> v}, onChange(v), title, readOnly,
 *   reset: value | () -> value | null}: as fader().
 * Methods as a fader's: setValue(v, glide = true), setState(state), typed(), retype(state).
 */
export function drawbar(opts) {
  const { min, max } = opts;
  let value = opts.value;
  const scale = opts.scale || null;
  const shown = (v) => (opts.format ? opts.format(v) : String(v));
  const parse = opts.parse || ((text, cur) => parseShown(text, { min, max, format: shown, current: cur }));
  const clamp = (t) => Math.max(0, Math.min(1, t));
  // how far out it is: 0 pushed in (the top), 1 pulled out (the bottom)
  const pos = (v) => (scale ? scale.pos(v) : (v - min) / (max - min || 1));
  const at = (t) => (scale ? scale.value(clamp(t)) : min + clamp(t) * (max - min));
  const colour = DRAWBAR_COLOURS.includes(opts.colour) ? opts.colour : drawbarColour(opts.label);
  const name = opts.name || opts.label || 'Drawbar';

  // the rod: one mark for each step that can come out of the housing, numbered where the shown values go from 0 to
  // a digit (0 to 8; also a setting stored as 0 to 127 that is shown in eight steps), else eight marks without
  // numbers; the lowest number is next to the handle, so the number at the housing is the value
  const top = shown(max);
  const numbered = !scale && shown(min) === '0' && /^[1-9]$/.test(top);
  const marks = numbered ? Number(top) : 8;
  const rod = h('div.db-rod', { 'aria-hidden': 'true' }, h('div.db-strip', Array.from({ length: marks }, (_, i) => h('span', numbered ? String(marks - i) : ''))));
  const cap = h('div.f-cap');
  const track = h('div.f-track', {
    tabIndex: opts.readOnly ? -1 : 0, role: 'slider', 'aria-orientation': 'vertical', 'aria-roledescription': 'drawbar',
    'aria-label': name, 'aria-valuemin': min, 'aria-valuemax': max, 'aria-readonly': opts.readOnly ? 'true' : null,
  }, rod, cap);
  const valueText = h('span');
  const valueEl = h('div.f-value', valueText);
  const el = h(`div.fader.drawbar.${colour}${opts.readOnly ? '.readonly' : ''}`, { title: opts.title || name }, valueEl, track, h('div.f-label', opts.label));

  function draw() {
    const t = clamp(pos(value));
    // the way of the handle is the height of the slot less the handle (css --db-h, --db-cap: the density sets them)
    const out = `calc(${t.toFixed(4)} * (var(--db-h) - var(--db-cap)))`;
    cap.style.top = out;
    rod.style.height = out;
    valueText.textContent = shown(value);
    track.setAttribute('aria-valuenow', value);
    track.setAttribute('aria-valuetext', value <= min ? `${valueText.textContent}, pushed in` : value >= max ? `${valueText.textContent}, pulled out` : valueText.textContent);
  }
  function set(v, notify = true) {
    v = Math.max(min, Math.min(max, Math.round(v)));
    if (v === value) return;
    value = v;
    el.classList.remove('k-move'); // the person's own move is followed at once
    draw();
    if (notify) opts.onChange?.(v);
  }
  // the way of the handle in pixels, and where the pointer is on it (0 at the top, 1 at the bottom)
  const room = () => { const r = track.getBoundingClientRect(); return Math.max(1, r.height - (cap.getBoundingClientRect().height || 0)); };
  const tOf = (e) => { const r = track.getBoundingClientRect(); return r.height ? (e.clientY - r.top - (cap.getBoundingClientRect().height || 0) / 2) / room() : pos(value); };
  // dragging the handle keeps its offset (no jump); a click on the slot brings the handle there; Shift: fine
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
    set(at(drag.t + ((e.clientY - drag.y) / room()) * (e.shiftKey ? 0.1 : 1)));
  });
  const stop = () => { drag = null; };
  track.addEventListener('pointerup', stop);
  track.addEventListener('pointercancel', stop);
  // one step out (dir 1) or in (dir -1); big: a quarter of the way (two of the eight steps)
  const step = (dir, big) => {
    if (scale) {
      let next = value;
      for (let k = 1; k <= 64 && next === value; k *= 2) next = scale.value(clamp(pos(value) + dir * k * (big ? 0.02 : 0.005)));
      set(next);
      return;
    }
    const range = max - min;
    set(value + dir * (range > 255 ? Math.max(1, Math.round(range / (big ? 20 : 200))) : big ? Math.max(2, Math.round(range / 4)) : 1));
  };
  track.addEventListener('wheel', (e) => {
    if (opts.readOnly) return;
    e.preventDefault();
    step(e.deltaY > 0 ? 1 : -1, e.shiftKey);
  }, { passive: false });
  track.addEventListener('keydown', (e) => {
    if (opts.readOnly) return;
    const dir = { ArrowDown: 1, ArrowRight: 1, PageDown: 1, ArrowUp: -1, ArrowLeft: -1, PageUp: -1 }[e.key];
    if (dir) { e.preventDefault(); step(dir, e.shiftKey || e.key.startsWith('Page')); }
    else if (e.key === 'Home') { e.preventDefault(); set(min); }
    else if (e.key === 'End') { e.preventDefault(); set(max); }
    else if (e.key === 'Enter') { e.preventDefault(); edit(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { const v = resetOf(opts); if (v !== null) { e.preventDefault(); set(v); } }
  });
  track.addEventListener('dblclick', () => edit());
  valueEl.addEventListener('click', () => edit());

  let typing = null; // the box a value is typed in, while it is open
  function edit(state = null) {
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
      if (key) track.focus?.({ preventScroll: true }); // Enter and Esc give the keys back to the drawbar
    });
    if (state) putTyped(typing, state);
  }

  draw();
  el.typed = () => { const state = typing?.drop() ?? null; typing = null; return state; }; // (as the fader's)
  el.retype = (state) => edit(state);
  el.setValue = (v, glide = true) => { el.classList.toggle('k-move', !!glide); value = v; draw(); };
  el.setState = (state) => { el.classList.toggle('pending', state === 'pending'); el.classList.toggle('error', state === 'error'); };
  return el;
}
