// Event list: one row per event of a pattern (bar : beat : tick, part, note or knob, velocity / value, length),
// typed edits, filtered by part. Generic (intdocs/GROOVEBOX_CONTROLS.md 4.5).
//
//   eventList({ events, ppq, beats (per bar), parts: [{ key, label }], part (filter key | null), noteLabel(n),
//               ctlLabel(ctl, event), ctlRange(ctl) -> [min, max] (default 0-127; e.g. pitch bend 0-16383),
//               onChange(events), maxTick, noteFields, offset })
// offset: ticks added to the positions shown and typed (a window of a long pattern shows its bars as in the song).
//
// Typed values: position as "bar:beat:tick" (1-based bar and beat) or a tick number; a note as a name or number;
// velocity, length (ticks) and knob values as numbers. A row's ✕ removes the event. Each event object is kept (its
// other fields stay); onChange gets the new list.
// noteFields: [{ key, label, min, max, default, help }]: more numbers a device keeps with each note (def.groove.patterns
// .noteFields, e.g. the MC-303's note-off velocity `offVel`): a column each, typed; a note without the field shows its
// default. With options: [[value, text]] the column is a dropdown.

import { h, clear } from './dom.js';
import { icon } from './icons.js';
import { noteName, parseNote } from './stepgrid.js';

/** "bar:beat:tick" (1-based bar and beat) for a tick. */
export function posText(tick, ppq, beats = 4) {
  const bar = Math.floor(tick / (ppq * beats)), beat = Math.floor((tick % (ppq * beats)) / ppq), t = tick % ppq;
  return `${bar + 1}:${beat + 1}:${String(t).padStart(String(ppq - 1).length, '0')}`;
}

/** A position typed as "bar:beat:tick", "bar:beat" or a tick number; null when not readable. */
export function parsePos(text, ppq, beats = 4) {
  const s = String(text).trim();
  if (/^\d+$/.test(s)) return Number(s);
  const m = /^(\d+)[:.](\d+)(?:[:.](\d+))?$/.exec(s);
  if (!m) return null;
  const [bar, beat, t] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  if (bar < 1 || beat < 1 || beat > beats || t >= ppq) return null;
  return (bar - 1) * ppq * beats + (beat - 1) * ppq + t;
}

export function eventList(opts) {
  let events = opts.events.slice();
  const ppq = opts.ppq, beats = opts.beats || 4;
  const el = h('div.eventlist');
  const nl = opts.noteLabel || ((n) => noteName(n, { octave: opts.octave ?? -1 }));
  const partLabel = (k) => opts.parts?.find((p) => p.key === k)?.label ?? String(k);
  const fields = opts.noteFields ?? [];
  const off = opts.offset ?? 0;
  const range = (ctl) => opts.ctlRange?.(ctl) ?? [0, 127];
  const emit = () => opts.onChange?.(events);
  const replace = (i, patch) => { events = events.map((x, k) => (k === i ? { ...x, ...patch } : x)); };
  const input = (value, width, commit) => {
    const inp = h('input', { type: 'text', value, size: width });
    inp.addEventListener('change', () => { if (commit(inp.value) === false) inp.value = value; });
    return inp;
  };

  const pick = (f, value, commit) => {
    const list = f.options.some(([v]) => v === value) ? f.options : [[value, String(value)], ...f.options];
    return h('select', { title: f.help ?? '', onchange: (ev) => commit(list[ev.target.selectedIndex]?.[0] ?? value) },
      ...list.map(([v, text]) => h('option', { value: String(v), selected: v === value }, text)));
  };

  function render() {
    clear(el);
    const shown = events.map((e, i) => ({ e, i })).filter(({ e }) => opts.part == null || e.part === opts.part)
      .sort((a, b) => a.e.tick - b.e.tick || a.i - b.i);
    const rows = shown.map(({ e, i }) => {
      const note = e.note !== undefined && e.ctl === undefined;
      return h('tr',
        h('td', input(posText(e.tick + off, ppq, beats), 9, (t) => { const v0 = parsePos(t, ppq, beats); const v = v0 == null ? null : v0 - off; if (v == null || v < 0 || (opts.maxTick != null && v >= opts.maxTick)) return false; replace(i, { tick: v }); emit(); render(); })),
        opts.part == null ? h('td.muted', partLabel(e.part)) : null,
        h('td', note
          ? input(nl(e.note), 6, (t) => { const v = parseNote(t, { octave: opts.octave ?? -1 }); if (v == null) return false; replace(i, { note: v }); emit(); render(); })
          : h('span', opts.ctlLabel ? opts.ctlLabel(e.ctl, e) : `CC ${e.ctl}`)),
        h('td', input(String(note ? e.vel : e.value), 5, (t) => { const v = Number(t); const [lo, hi] = note ? [1, 127] : range(e.ctl); if (!Number.isInteger(v) || v < lo || v > hi) return false; replace(i, note ? { vel: v } : { value: v }); emit(); })),
        h('td', note ? input(String(e.gate), 5, (t) => { const v = Number(t); if (!Number.isInteger(v) || v < 1) return false; replace(i, { gate: v }); emit(); }) : ''),
        ...fields.map((f) => h('td', note ? f.options ? pick(f, e[f.key] ?? f.default ?? f.options[0]?.[0], (v) => { replace(i, { [f.key]: v }); emit(); }) : input(String(e[f.key] ?? f.default ?? ''), 4, (t) => { const v = Number(t); if (!Number.isInteger(v) || v < (f.min ?? 0) || v > (f.max ?? 127)) return false; replace(i, { [f.key]: v }); emit(); }) : '')),
        h('td', h('button.btn.small.ghost', { title: 'Remove this event', 'aria-label': 'Remove this event', onclick: () => { events = events.filter((_x, k) => k !== i); emit(); render(); } }, icon('xmark'))));
    });
    el.append(h('table.evtable',
      h('thead', h('tr', h('th', 'Position'), opts.part == null ? h('th', 'Part') : null, h('th', 'Note / knob'), h('th', 'Velocity / value'), h('th', 'Length'), ...fields.map((f) => h('th', { title: f.help ?? '' }, f.label)), h('th', ''))),
      h('tbody', rows)),
    rows.length ? null : h('div.small.muted', 'No events.'));
  }
  el.setEvents = (list) => { events = list.slice(); render(); };
  el.events = () => events;
  render();
  return el;
}
