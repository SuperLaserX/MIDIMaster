// Parameter controls: rotary knob, select, note field, toggle, panel switch, raw hex row.
// Every control calls onChange(value) continuously while dragging; the caller
// coalesces the resulting LOAD messages so only the latest value is sent.

import { h, svg } from './dom.js';
import { noteName, parseNoteName } from '../music.js';
import { parseShown } from '../model/memmap.js';

const onOff = (v) => (v ? 'On' : 'Off');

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
 * opts: {label, value, min, max, format(v)->string, conf, onChange(v), title, readOnly,
 *        parse(text, current) -> value | null (default: parseShown over the shown texts),
 *        scale: {pos(v) -> 0..1, value(t) -> v} (turn by the shown number; core/model/memmap.js shownScale)}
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
  const track = svg('path', { class: 'k-track', d: arcPath(23, 23, 19, A0, A1), fill: 'none', 'stroke-width': 3.5, 'stroke-linecap': 'round' });
  const arc = svg('path', { class: 'k-arc', fill: 'none', 'stroke-width': 3.5, 'stroke-linecap': 'round' });
  const disc = svg('circle', { class: 'k-disc', cx: 23, cy: 23, r: 13 });
  const pointer = svg('line', { class: 'k-ptr', 'stroke-width': 2.2, 'stroke-linecap': 'round' });
  const icon = svg('svg', { viewBox: '0 0 46 46' }, track, arc, disc, pointer);
  const valueEl = h('div.k-value');
  const el = h('div.knob.' + (opts.conf || 'confirmed'), { title: opts.title || `${opts.label}${opts.conf ? ' - ' + CONF_TITLE[opts.conf] : ''}` },
    opts.conf === 'guess' ? h('span.k-conf', '?') : null,
    icon, h('div.k-label', opts.label), valueEl);

  const zero = min < 0 && max > 0 ? 0 : min;
  function draw() {
    const t = pos(value);
    const tz = pos(zero);
    const a = A0 + (A1 - A0) * t;
    const az = A0 + (A1 - A0) * tz;
    arc.setAttribute('d', Math.abs(a - az) < 0.01 ? '' : arcPath(23, 23, 19, Math.min(a, az), Math.max(a, az)));
    pointer.setAttribute('x1', 23 + 4 * Math.cos(a)); pointer.setAttribute('y1', 23 + 4 * Math.sin(a));
    pointer.setAttribute('x2', 23 + 11 * Math.cos(a)); pointer.setAttribute('y2', 23 + 11 * Math.sin(a));
    valueEl.textContent = opts.format ? opts.format(value) : String(value);
  }
  function set(v, notify = true) {
    v = Math.max(min, Math.min(max, Math.round(v)));
    if (v === value) return;
    value = v;
    draw();
    if (notify) opts.onChange?.(v);
  }

  // Dragging: a full turn in about 160 pixels (Shift: fine). Knobs turning by the shown number (scale) move
  // their position and take the value showing the number there.
  let dragY = null;
  let dragV = 0;
  icon.addEventListener('pointerdown', (e) => {
    if (opts.readOnly) return;
    icon.setPointerCapture(e.pointerId);
    dragY = e.clientY; dragV = scale ? pos(value) : value;
  });
  icon.addEventListener('pointermove', (e) => {
    if (dragY === null) return;
    const dy = dragY - e.clientY;
    if (scale) { set(scale.value(dragV + dy * (e.shiftKey ? 1 / 1600 : 1 / 160))); return; }
    const range = max - min;
    const speed = e.shiftKey ? Math.max(0.15, range / 1600) : range > 64 ? Math.max(0.5, range / 160) : Math.max(0.12, range / 120);
    set(dragV + dy * speed);
  });
  icon.addEventListener('pointerup', () => { dragY = null; });
  icon.addEventListener('pointercancel', () => { dragY = null; });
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

  function edit() {
    if (opts.readOnly) return;
    const inp = h('input', { type: 'text', value: shown(value), spellcheck: false, title: `Type a value as shown (${shown(min)} to ${shown(max)}); Enter sets it, Esc cancels` });
    valueEl.replaceWith(inp);
    inp.focus(); inp.select();
    let finished = false;
    const done = (commit) => {
      if (finished) return; // Enter removes the input, which fires blur again
      finished = true;
      if (commit && inp.value.trim() !== '' && inp.value.trim() !== shown(value)) {
        const v = parse(inp.value, value);
        if (v == null) {
          el.classList.add('error');
          setTimeout(() => el.classList.remove('error'), 1200);
        } else set(v);
      }
      inp.replaceWith(valueEl);
      draw();
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(true));
  }

  draw();
  el.setValue = (v) => { value = v; draw(); };
  el.setState = (state) => { el.classList.toggle('pending', state === 'pending'); el.classList.toggle('error', state === 'error'); };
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
  const track = h('div.f-track', { tabIndex: opts.readOnly ? -1 : 0 }, h('div.f-slot'), fill, cap);
  const valueEl = h('div.f-value');
  const el = h('div.fader' + (opts.readOnly ? '.readonly' : ''), { title: opts.title || opts.label }, valueEl, track, h('div.f-label', opts.label));

  const zero = min < 0 && max > 0 ? 0 : min;
  function draw() {
    const t = Math.max(0, Math.min(1, pos(value)));
    const tz = Math.max(0, Math.min(1, pos(zero)));
    cap.style.bottom = `calc(${(t * 100).toFixed(2)}% - 6px)`;
    fill.style.bottom = `${(Math.min(t, tz) * 100).toFixed(2)}%`;
    fill.style.height = `${(Math.abs(t - tz) * 100).toFixed(2)}%`;
    valueEl.textContent = shown(value);
  }
  function set(v, notify = true) {
    v = Math.max(min, Math.min(max, Math.round(v)));
    if (v === value) return;
    value = v;
    draw();
    if (notify) opts.onChange?.(v);
  }
  // the pointer's height on the track (0 at the bottom, 1 at the top)
  const tOf = (e) => { const r = track.getBoundingClientRect(); return r.height ? (r.bottom - e.clientY) / r.height : pos(value); };
  // dragging the cap keeps its offset (no jump); a click on the track jumps there; Shift: fine
  let drag = null;
  track.addEventListener('pointerdown', (e) => {
    if (opts.readOnly) return;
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
  });
  track.addEventListener('dblclick', () => edit());
  valueEl.addEventListener('click', () => edit());

  function edit() {
    if (opts.readOnly) return;
    const inp = h('input', { type: 'text', value: shown(value), spellcheck: false, title: `Type a value as shown (${shown(min)} to ${shown(max)}); Enter sets it, Esc cancels` });
    valueEl.replaceWith(inp);
    inp.focus(); inp.select();
    let finished = false;
    const done = (commit) => {
      if (finished) return;
      finished = true;
      if (commit && inp.value.trim() !== '' && inp.value.trim() !== shown(value)) {
        const v = parse(inp.value, value);
        if (v == null) {
          el.classList.add('error');
          setTimeout(() => el.classList.remove('error'), 1200);
        } else set(v);
      }
      inp.replaceWith(valueEl);
      draw();
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(true));
  }

  draw();
  el.setValue = (v) => { value = v; draw(); };
  el.setState = (state) => { el.classList.toggle('pending', state === 'pending'); el.classList.toggle('error', state === 'error'); };
  return el;
}

function labelRow(label, conf) {
  return h('span.p-label', h('span.conf-dot.' + (conf || 'confirmed'), { title: CONF_TITLE[conf || 'confirmed'] }), label);
}

/** Select from a list of {value,label}. */
export function selectField(opts) {
  const sel = h('select', { disabled: opts.readOnly, onchange: () => opts.onChange?.(Number(sel.value)) },
    opts.options.map((o) => h('option', { value: o.value }, o.label)));
  if (!opts.options.some((o) => o.value === opts.value)) sel.appendChild(h('option', { value: opts.value }, `${opts.value} (unlisted)`));
  sel.value = String(opts.value);
  const el = h('div.pfield', labelRow(opts.label, opts.conf), sel);
  el.setValue = (v) => { sel.value = String(v); };
  return el;
}


/** Note number field showing the key name. */
export function noteField(opts) {
  const inp = h('input', { type: 'text', value: noteName(opts.value), size: 5, disabled: opts.readOnly });
  const commit = () => {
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
  return el;
}

/** Numeric input with formatted readout. */
export function numberField(opts) {
  const out = h('span.small.muted', opts.format ? opts.format(opts.value) : '');
  const inp = h('input', {
    type: 'number', value: opts.value, min: opts.min, max: opts.max, disabled: opts.readOnly,
    onchange: () => {
      const v = Math.max(opts.min, Math.min(opts.max, Number(inp.value)));
      inp.value = v;
      out.textContent = opts.format ? opts.format(v) : '';
      opts.onChange?.(v);
    },
  });
  const el = h('div.pfield', labelRow(opts.label, opts.conf), h('div.row', inp, out, opts.extra || null));
  el.setValue = (v) => { inp.value = v; out.textContent = opts.format ? opts.format(v) : ''; };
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

/**
 * A panel button with a lamp for a two-way setting: opts.options [[off, label], [on, label]]; the button shows the
 * current choice's label and lights for the second one ("On", "Triangle"). Click toggles.
 */
export function switchField(opts) {
  const [[v0, l0], [v1, l1]] = opts.options;
  const text = (v) => (v === v1 ? l1 : v === v0 ? l0 : String(v));
  const lamp = h('span.lamp');
  const caption = h('span', text(opts.value));
  const btn = h('button.btn.small.toggle.switch' + (opts.value === v1 ? '.on' : ''), {
    disabled: opts.readOnly, title: opts.title || '',
    onclick: () => { el.setValue(opts.value === v1 ? v0 : v1); opts.onChange?.(opts.value); },
  }, lamp, caption);
  const el = h('div.pfield', labelRow(opts.label, opts.conf), btn);
  el.setValue = (v) => { opts.value = v; btn.classList.toggle('on', v === v1); caption.textContent = text(v); };
  return el;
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
