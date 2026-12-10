// Knob motion lanes: one lane per knob under a drum grid or piano roll, drawn with the mouse; a stroke becomes events
// every `res` ticks with repeats dropped (intdocs/GROOVEBOX_CONTROLS.md 4.11). Generic.
//
//   automationLanes({ controls: [{ key, label, min, max, format }], events (the part's knob events: { tick, ctl,
//                     value }), length, res (ticks a column), zoom (px a tick), onChange(events), height })
//
// A lane shows the value in force at each column (steps between events). Drag to draw; right-click drag clears what
// it passes over; a lane's "Ramp" / "Clear" buttons work on the whole lane. Pure helpers: laneValues, strokeEvents,
// rampEvents, replaceSpan.

import { h, clear } from './dom.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** The value in force at each of `cols` columns of `res` ticks (null before the first event). */
export function laneValues(events, ctl, res, cols) {
  const ev = events.filter((e) => e.ctl === ctl).sort((a, b) => a.tick - b.tick);
  const out = new Array(cols).fill(null);
  let k = 0, cur = null;
  for (let c = 0; c < cols; c++) {
    while (k < ev.length && ev[k].tick < (c + 1) * res) cur = ev[k++].value;
    out[c] = cur;
  }
  return out;
}

/** Events for a run of column values ([col, value] pairs): one event at each column whose value differs from before. */
export function strokeEvents(ctl, points, res, prev = null) {
  const out = [];
  let last = prev;
  for (const [c, v] of [...points].sort((a, b) => a[0] - b[0])) {
    if (v === last) continue;
    out.push({ tick: c * res, ctl, value: v });
    last = v;
  }
  return out;
}

/** Replace the events of `ctl` in [t0, t1) by `add`. */
export function replaceSpan(events, ctl, t0, t1, add = []) {
  return [...events.filter((e) => e.ctl !== ctl || e.tick < t0 || e.tick >= t1), ...add].sort((a, b) => a.tick - b.tick);
}

/** A straight ramp from v0 to v1 over [t0, t1) at `res` ticks a step (repeats dropped). */
export function rampEvents(ctl, t0, t1, v0, v1, res) {
  const n = Math.max(1, Math.round((t1 - t0) / res));
  const pts = Array.from({ length: n }, (_, i) => [Math.round(t0 / res) + i, Math.round(v0 + ((v1 - v0) * i) / Math.max(1, n - 1))]);
  return strokeEvents(ctl, pts, res);
}

export function automationLanes(opts) {
  let events = opts.events.slice();
  const res = opts.res, cols = Math.max(1, Math.ceil(opts.length / res));
  const zoom = opts.zoom || 1;
  const H = opts.height || 40;
  const el = h('div.automation');
  let drag = null;

  function lane(c) {
    const vals = laneValues(events, c.key, res, cols);
    const box = h('div.au-lane', { style: { width: `${Math.round(cols * res * zoom)}px`, height: `${H}px` }, title: `${c.label}: drag to draw, right-drag to clear` });
    vals.forEach((v, i) => {
      if (v == null) return;
      box.append(h('div.au-bar', { style: { left: `${Math.round(i * res * zoom)}px`, width: `${Math.max(1, Math.round(res * zoom))}px`, height: `${Math.round(((v - c.min) / (c.max - c.min || 1)) * 100)}%` } }));
    });
    const at = (ev) => {
      const r = box.getBoundingClientRect?.();
      const x = r && r.width ? ev.clientX - r.left : ev.offsetX ?? 0, y = r && r.height ? ev.clientY - r.top : ev.offsetY ?? 0;
      return { col: clamp(Math.floor(x / (res * zoom)), 0, cols - 1), value: clamp(Math.round(c.min + (1 - y / H) * (c.max - c.min)), c.min, c.max) };
    };
    box.addEventListener('mousedown', (ev) => { ev.preventDefault?.(); drag = { c, erase: ev.button === 2, points: new Map() }; paint(ev); });
    box.addEventListener('mousemove', (ev) => paint(ev));
    box.addEventListener('contextmenu', (ev) => ev.preventDefault?.());
    function paint(ev) {
      if (!drag || drag.c !== c) return;
      const { col, value } = at(ev);
      if (drag.erase) { events = replaceSpan(events, c.key, col * res, (col + 1) * res); render(); return; }
      drag.points.set(col, value);
      const cs = [...drag.points.keys()];
      const t0 = Math.min(...cs) * res, t1 = (Math.max(...cs) + 1) * res;
      const before = laneValues(events.filter((e) => e.tick < t0), c.key, res, Math.max(1, t0 / res)).at(-1) ?? null;
      events = replaceSpan(events, c.key, t0, t1, strokeEvents(c.key, [...drag.points], res, before));
      render();
    }
    const v0 = vals.find((v) => v != null);
    return h('div.au-row',
      h('div.au-label', h('span', c.label), h('span.small.muted', v0 == null ? '' : c.format ? c.format(v0) : String(v0)),
        h('button.btn.small.ghost', { title: `A ramp from the lowest to the highest ${c.label} over the pattern`, onclick: () => { events = replaceSpan(events, c.key, 0, cols * res, rampEvents(c.key, 0, cols * res, c.min, c.max, res)); render(); emit(); } }, 'Ramp'),
        h('button.btn.small.ghost', { title: `Clear the ${c.label} motion`, onclick: () => { events = replaceSpan(events, c.key, 0, Infinity); render(); emit(); } }, 'Clear')),
      box);
  }
  const emit = () => opts.onChange?.(events);
  function render() { clear(el); for (const c of opts.controls) el.append(lane(c)); }
  const up = () => { if (drag) { drag = null; emit(); } };
  globalThis.addEventListener?.('mouseup', up);
  el.destroy = () => globalThis.removeEventListener?.('mouseup', up);
  el.setEvents = (list) => { events = list.slice(); render(); };
  render();
  return el;
}
