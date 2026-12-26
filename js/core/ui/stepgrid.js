// Pattern editor: lanes of steps shown as a step grid or as a tracker (one row per step, one column
// per lane, values typed by number). Generic: it knows nothing of any device. The caller describes
// the pattern and supplies read/write/format for its step values.
//
//   patternEditor({ model, read(step) -> value, write(step, value), format(step, value) -> text,
//                   header(lane | group, 'lane' | 'group') -> Element | null, view: 'grid' | 'tracker', onView(view), state })
//   state: an object the caller keeps across redraws (the folded groups are kept in it; without it they
//          are kept until the editor is drawn again)
//   model: {
//     length,                      steps per lane
//     end,                         steps in use (1-based count); later ones are dimmed
//     stepLabel(i) -> text,        column / row label (default i + 1)
//     column,                      what a column is when it is no step in time: 'key', 'note' (default 'step')
//     groups: [{                   optional: the lanes in blocks (a sequencer's tracks), each block under
//                                  a header row in the grid and a header cell over its columns in the tracker
//       key, label,                lane.group = key
//       title,                     secondary text in the header (e.g. the track's destination)
//       header: [step],            handles shown as controls in the header (opts.header(group)), e.g. its length
//       folded,                    folded at first; a click on its header opens / folds it (kept in opts.state)
//     }],
//     lanes: [{
//       label,                     lane name (row in the grid, column in the tracker)
//       kind: 'bar' | 'note',      bar: a value drawn from `zero` up or down; note: a cell that is
//                                  empty (rest), a tie, or on with a level
//       steps: [step],             opaque step handles passed to read/write/format
//       min, max, zero,            value range; zero = the bar's base line (bar lanes)
//       rest, tie, on,             note lanes: the values for rest and tie, and the level a click sets
//       muted,                     the lane is switched off (drawn faint)
//       end,                       steps in use in this lane (else model.end); a number, or () -> number,
//                                  read again by refresh()
//       offset,                    the tracker shows and takes value + offset (e.g. -64: 1-127 as -63..+63)
//       names,                     bar lanes: short text per value (array indexed by value - min, or
//                                  { value: text }), e.g. step kinds Norm/Tie/Rest/Glide: shown in the
//                                  grid cell and the tracker, and typed in the tracker; patterns of
//                                  more than 32 steps show the first letter in the grid
//       shortNames,                bar lanes: the same, for the grid cells only (overrides the cut)
//       group,                     the group (key) the lane is drawn in (model.groups)
//       view: 'grid' | 'tracker',  the lane shows in that view only (e.g. raw lanes in the grid and
//                                  merged columns in the tracker)
//       height,                    grid: the cells' height in px (bar lanes 72 by default; ~24 suits an
//                                  on / off lane)
//       input: 'note', octave,     tracker: value + offset is a MIDI note number, typed as a number (60), in
//                                  hex (3C, 0x3C, $3C, 3Ch) or as a name (C4, C#4, Db4); octave: the octave
//                                  number of note 0 (default -1: middle C is C4; 0 names it C5); the name is
//                                  shown beside the number
//       parse(text, value, i) -> value | null, show(value, i) -> text
//                                  tracker: the lane's own reading and writing of its text (value: the
//                                  step's value now; i: the step), e.g. a column that merges several stored
//                                  states
//       blank(i) -> bool,          the step has no value now (a rest has no velocity): an empty cell that takes none
//       hint,                      tracker: the column title's tooltip (what to type)
//       width,                     tracker: the input's width in characters
//     }],
//   }
// Grid: click or drag on a bar lane to set values (vertical position); a bar lane of two values (an on / off lane:
// max = min + 1) toggles on a click instead, and a drag across steps gives them the value the first click set (row 78,
// the user on the microX's arpeggio Tones: "I'd like to make those a click toggle, since there are only two options");
// on a note lane a click toggles rest/on, Shift+click sets a tie, a vertical drag changes the level, right-click rests.
// A lane's hint is the tooltip of its name in the grid too.
// Tracker: type a number, or a lane name (bar lanes with names), or "-" / "." for a rest, "=" for a
// tie on note lanes; Enter or the arrow keys move between cells.
// The element returned has refresh(): the dimmed steps follow the lanes' `end` again (the editor
// calls it after a change, e.g. of a length shown in a header).
// Step entry (the tracker's cursor, for notes played on a MIDI input: groove-record.js): el.cursor() -> { step,
// lane } (the cell last focused in the tracker; the first note column at first) or null in the grid;
// el.setCursor(step) moves it down the same column (the cell focused when the tracker had focus) and scrolls it
// into view; el.repaint() draws every cell again from read() after writes made outside the editor. opts.tabs:
// false leaves out the Step grid / Tracker buttons (the caller offers the views itself).
//
// parseNote(text, {octave, max}) / noteName(n, {octave}): the note helpers the tracker uses, for
// callers that read notes in their own parse().

import { h, clear } from './dom.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const STEP = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

/** A note's name: octave = the octave number of note 0 (-1: 60 is C4; 0: 60 is C5). */
export function noteName(n, { octave = -1 } = {}) {
  return `${NOTES[((n % 12) + 12) % 12]}${Math.floor(n / 12) + octave}`;
}

/**
 * A note typed as text: a number (60), hex (3C, 0x3C, $3C, 3Ch: digits only are read as decimal) or a
 * name (C4, C#4, Db4, c-1; octave as in noteName). Returns the note number (0..max) or null.
 */
export function parseNote(text, { octave = -1, max = 127 } = {}) {
  const t = String(text).trim();
  let n = null, m;
  if ((m = /^(?:0x|\$)([0-9a-f]+)$/i.exec(t)) || (m = /^([0-9][0-9a-f]*)h$/i.exec(t))) n = parseInt(m[1], 16);
  else if (/^[0-9][0-9a-f]*$/i.test(t)) n = /[a-f]/i.test(t) ? parseInt(t, 16) : Number(t);
  else if ((m = /^([a-g])([#♯]|b|♭)?(-?\d+)$/i.exec(t))) {
    const acc = m[2] ? (m[2] === '#' || m[2] === '♯' ? 1 : -1) : 0;
    n = STEP[m[1].toLowerCase()] + acc + 12 * (Number(m[3]) - octave);
  }
  return n != null && Number.isInteger(n) && n >= 0 && n <= max ? n : null;
}

/** A bar lane of two values (on / off): a click toggles it. */
const isToggle = (lane) => lane.kind === 'bar' && lane.max - lane.min === 1;

/** A bar lane's name for value v (lane.names), or null. */
const nameOf = (lane, v) => {
  if (!lane.names) return null;
  const nm = Array.isArray(lane.names) ? lane.names[v - lane.min] : lane.names[v];
  return nm == null ? null : String(nm);
};
/** [[value, name]] of a bar lane's names. */
const namesOf = (lane) => (Array.isArray(lane.names) ? lane.names.map((x, i) => [i + lane.min, String(x)]) : Object.entries(lane.names || {}).map(([k, x]) => [Number(k), String(x)]));

export function patternEditor(opts) {
  const { model } = opts;
  let view = opts.view || 'grid';
  const el = h('div.pattern-editor');
  const body = h('div.pattern-body');
  const viewBtns = ['grid', 'tracker'].map((v) => h('button.btn.small', { dataset: { view: v }, onclick: () => { view = v; opts.onView?.(v); draw(); } }, v === 'grid' ? 'Step grid' : 'Tracker'));
  const tabText = h('span.small.muted.grow', '');
  // opts.tabs === false: the caller offers the views (no buttons); the hint line stays
  const tabs = h('div.row.pattern-tabs', opts.tabs === false ? null : viewBtns, tabText);
  el.append(tabs, body);

  const endOf = (x) => (typeof x === 'function' ? x() : x);
  const inUse = (i, lane) => !lane?.blank?.(i) && i < (endOf(lane?.end) ?? endOf(model.end) ?? model.length);
  const col = model.column || 'step', Col = col[0].toUpperCase() + col.slice(1);
  const stepLabel = (i) => (model.stepLabel ? model.stepLabel(i) : String(i + 1));
  // groups: the folded ones (opts.state.folded keeps them across redraws)
  const groups = model.groups || null;
  const fold = opts.state ? (opts.state.folded ??= {}) : {};
  const folded = (g) => (g.key in fold ? fold[g.key] : !!g.folded);
  const toggle = (g) => { fold[g.key] = !folded(g); draw(); };
  const lanesIn = (v, g) => model.lanes.filter((l) => (!l.view || l.view === v) && (!groups || (g ? l.group === g.key : !groups.some((x) => x.key === l.group))));
  // refresh(): what reads `end` again (cells and rows dimmed past it)
  let dims = [];
  el.refresh = () => { for (const f of dims) f(); };
  // repaint(): every cell from read() again (the view drawn sets it); the tracker's cursor (step entry)
  let repaint = () => {};
  el.repaint = () => repaint();
  let cursor = null; // { r, c } in the tracker
  let cursorApi = null;
  el.cursor = () => (view === 'tracker' && cursorApi ? cursorApi.get() : null);
  el.setCursor = (step) => cursorApi?.set(step);

  function draw() {
    for (const b of viewBtns) b.classList.toggle('primary', b.dataset.view === view);
    const shown = model.lanes.filter((l) => !l.view || l.view === view);
    const notes = shown.some((l) => l.kind === 'note');
    const bars = shown.some((l) => l.kind === 'bar' && !isToggle(l));
    const toggles = shown.some(isToggle);
    tabText.textContent = view === 'grid'
      ? [bars ? (model.column ? `Click or drag to draw a value for each ${col}.` : 'Click or drag to draw step values.') : '', toggles ? `A click switches ${bars ? 'an on / off' : 'a'} ${col} on or off.` : '', notes ? 'Click a step for on/rest, Shift+click for a tie, drag up/down for the level, right-click to rest.' : ''].filter(Boolean).join(' ')
      : `Type a value and press Enter${notes ? '; "-" is a rest and "=" a tie' : ''}. Arrow keys move between cells.${shown.some((l) => l.hint) ? ' Point at a column title for what it takes.' : ''}`;
    dims = [];
    cursorApi = null;
    clear(body).append(view === 'grid' ? grid() : tracker());
  }

  /** A group's header: the fold button, its label and title, its controls (a folded one in the tracker: the button). */
  function groupHead(g, cls, compact = false) {
    const open = !folded(g);
    const title = `${open ? 'Fold' : 'Open'} ${g.label}${compact && g.title ? ` (${g.title})` : ''}`;
    return h(cls,
      h('button.btn.small.pg-fold', { type: 'button', title, 'aria-expanded': String(open), onclick: () => toggle(g) }, `${open ? '▾' : '▸'} ${g.label}`),
      g.title && !compact ? h('span.pg-title', g.title) : null,
      g.header?.length && !compact ? opts.header?.(g, 'group') || null : null);
  }

  // ------------------------------------------------------------------ grid
  function grid() {
    const wrap = h('div.pattern-grid', { style: `--steps: ${model.length}` });
    const nums = Array.from({ length: model.length }, (_, i) => h('div.pg-num' + (inUse(i) ? '' : '.off'), stepLabel(i)));
    dims.push(() => nums.forEach((n, i) => n.classList.toggle('off', !inUse(i))));
    wrap.append(h('div.pg-head'), h('div.pg-steps.pg-numbers', nums));
    // a write to one lane can change another (a step kind that rests also clears the velocity):
    // every lane of the step is repainted
    const painters = [];
    const paintStep = (i) => { for (const p of painters) p(i); };
    const laneRows = (lanes) => {
      for (const lane of lanes) {
        const head = h('div.pg-head', h('div.pg-label', lane.hint ? { title: lane.hint } : null, lane.label), opts.header?.(lane, 'lane') || null);
        const cells = lane.steps.map((s, i) => h('div.pg-cell' + (inUse(i, lane) ? '' : '.off'), { title: `${lane.label}, ${col} ${stepLabel(i)}` }));
        const row = h('div.pg-steps.lane-' + lane.kind + (isToggle(lane) ? '.lane-toggle' : '') + (lane.muted ? '.muted' : ''), lane.height ? { style: `--cell-h: ${lane.height}px` } : null, cells);
        const paint = (i) => { if (i < cells.length) paintCell(lane, i, cells[i]); };
        painters.push(paint);
        const lit = (i) => { if (i < cells.length) cells[i].classList.toggle('off', !inUse(i, lane)); };
        if (lane.end != null || lane.blank || model.end != null) dims.push(() => cells.forEach((_, i) => { if (lane.blank) paint(i); lit(i); }));
        if (lane.blank) painters.push(lit);
        lane.steps.forEach((_, i) => paint(i));
        attachPointer(row, lane, cells, paintStep);
        wrap.append(head, row);
      }
    };
    repaint = () => { for (let i = 0; i < model.length; i++) paintStep(i); };
    if (!groups) laneRows(lanesIn('grid'));
    else {
      for (const g of groups) {
        wrap.append(groupHead(g, 'div.pg-group'));
        if (!folded(g)) laneRows(lanesIn('grid', g));
      }
      laneRows(lanesIn('grid', null));
    }
    return wrap;
  }

  /** The name a grid cell shows: lane.shortNames, else the name, cut to its first letter when the
   *  cells are narrow (more than 32 steps); the cell's tooltip and the tracker give the full name. */
  function gridName(lane, v) {
    if (lane.shortNames) return nameOf({ ...lane, names: lane.shortNames }, v);
    const nm = nameOf(lane, v);
    return nm != null && model.length > 32 ? nm.slice(0, 1) : nm;
  }

  function paintCell(lane, i, cell) {
    const v = opts.read(lane.steps[i]);
    clear(cell);
    if (lane.blank?.(i)) { cell.title = `${lane.label}, ${col} ${stepLabel(i)}: not used`; return; }
    cell.title = `${lane.label}, ${col} ${stepLabel(i)}: ${opts.format(lane.steps[i], v)}`;
    if (lane.kind === 'bar') {
      const span = lane.max - lane.min || 1;
      const z = ((lane.zero ?? lane.min) - lane.min) / span;
      const t = (v - lane.min) / span;
      const lo = Math.min(z, t), hi = Math.max(z, t);
      cell.append(h('div.pg-zero', { style: `bottom: ${(z * 100).toFixed(1)}%` }),
        h('div.pg-bar' + (t < z ? '.neg' : ''), { style: `bottom: ${(lo * 100).toFixed(1)}%; height: ${Math.max(1, (hi - lo) * 100).toFixed(1)}%` }));
      const nm = gridName(lane, v);
      if (nm != null) cell.append(h('span.pg-name', nm));
    } else {
      cell.classList.toggle('on', v !== lane.rest && v !== lane.tie);
      cell.classList.toggle('tie', v === lane.tie);
      if (v === lane.tie) cell.append(h('span', '='));
      else if (v !== lane.rest) {
        const t = (v - lane.min) / ((lane.max - lane.min) || 1);
        cell.style.setProperty('--level', clamp(t, 0, 1).toFixed(2));
        cell.append(h('span', String(v)));
      }
    }
  }

  function attachPointer(row, lane, cells, paint) {
    let drag = null;
    const stepAt = (e) => {
      const r = row.getBoundingClientRect();
      return clamp(Math.floor(((e.clientX - r.left) / r.width) * lane.steps.length), 0, lane.steps.length - 1);
    };
    const valueAt = (e) => {
      const r = row.getBoundingClientRect();
      const t = 1 - clamp((e.clientY - r.top) / r.height, 0, 1);
      return Math.round(lane.min + t * (lane.max - lane.min));
    };
    const set = (i, v) => {
      if (lane.blank?.(i) || opts.read(lane.steps[i]) === v) return;
      opts.write(lane.steps[i], v);
      paint(i);
    };
    row.addEventListener('contextmenu', (e) => {
      if (lane.kind !== 'note') return;
      e.preventDefault();
      set(stepAt(e), lane.rest);
    });
    row.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      row.setPointerCapture?.(e.pointerId);
      const i = stepAt(e);
      if (isToggle(lane)) {
        // on / off: the other value; a drag gives the steps it crosses the same one
        const v = opts.read(lane.steps[i]) === lane.max ? lane.min : lane.max;
        drag = { last: i, v };
        set(i, v);
      } else if (lane.kind === 'bar') {
        drag = { last: i };
        set(i, valueAt(e));
      } else {
        const v = opts.read(lane.steps[i]);
        if (e.shiftKey) set(i, v === lane.tie ? lane.rest : lane.tie);
        else drag = { i, y: e.clientY, start: v, moved: false };
      }
    });
    row.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (lane.kind === 'bar') {
        const i = stepAt(e);
        const v = drag.v ?? valueAt(e);
        const a = Math.min(i, drag.last), b = Math.max(i, drag.last);
        for (let k = a; k <= b; k++) set(k, v);
        drag.last = i;
      } else if (Math.abs(e.clientY - drag.y) > 3) {
        drag.moved = true;
        const base = drag.start === lane.rest || drag.start === lane.tie ? lane.on : drag.start;
        set(drag.i, clamp(Math.round(base + (drag.y - e.clientY) / 2), lane.min, lane.max));
      }
    });
    const end = () => {
      if (drag && lane.kind === 'note' && !drag.moved) {
        const v = opts.read(lane.steps[drag.i]);
        set(drag.i, v === lane.rest ? lane.on : lane.rest);
      }
      drag = null;
    };
    row.addEventListener('pointerup', end);
    row.addEventListener('pointercancel', () => { drag = null; });
  }

  // ------------------------------------------------------------------ tracker
  function tracker() {
    const parse = (lane, text, cur, i) => {
      if (lane.parse) return lane.parse(text, cur, i);
      const t = text.trim();
      if (lane.kind === 'note' && (t === '' || t === '-' || t === '.' || /^rest$/i.test(t))) return lane.rest;
      if (lane.kind === 'note' && (t === '=' || /^tie$/i.test(t))) return lane.tie;
      const hit = namesOf(lane).find(([, x]) => x.toLowerCase() === t.toLowerCase());
      if (hit) return hit[0];
      if (lane.input === 'note') {
        const n = parseNote(t, { octave: lane.octave ?? -1, max: lane.max + (lane.offset || 0) });
        return n == null ? null : clamp(n - (lane.offset || 0), lane.min, lane.max);
      }
      const n = Number(t.replace(/^\+/, ''));
      return Number.isFinite(n) ? clamp(Math.round(n) - (lane.offset || 0), lane.min, lane.max) : null;
    };
    const shown = (lane, s, i) => {
      const v = opts.read(s);
      if (lane.show) return lane.show(v, i);
      if (lane.kind === 'note' && (v === lane.rest || v === lane.tie)) return v === lane.rest ? '-' : '=';
      const nm = nameOf(lane, v);
      if (nm != null) return nm;
      const n = v + (lane.offset || 0);
      return lane.offset < 0 && n > 0 ? `+${n}` : String(n);
    };
    // the text beside a cell: the format when it says more (a note lane: the note's name)
    const side = (lane, s, v) => (lane.input === 'note' && v !== lane.rest && v !== lane.tie ? noteName(v + (lane.offset || 0), { octave: lane.octave ?? -1 }) : opts.format(s, v));
    // the columns: the tracker's lanes in group order; a folded group is one empty column
    const cols = [];
    const layout = []; // [{lane} | {folded: group}] in the order drawn
    const add = (lanes, g) => { lanes.forEach((lane, k) => { layout.push({ lane, first: k === 0 && !!g }); cols.push(lane); }); };
    if (!groups) add(lanesIn('tracker'));
    else {
      for (const g of groups) {
        const lanes = lanesIn('tracker', g);
        if (!lanes.length) continue;
        if (folded(g)) layout.push({ folded: g });
        else add(lanes, g);
      }
      add(lanesIn('tracker', null));
    }
    const inputs = [];
    const rows = [];
    const shows = []; // per row: each lane's redraw (a write to one lane can change another)
    for (let i = 0; i < model.length; i++) {
      inputs[i] = [];
      shows[i] = [];
      const tds = layout.map((x) => {
        if (x.folded) return h('td.tr-gstart.tr-folded', '');
        const lane = x.lane;
        const c = cols.indexOf(lane);
        const s = lane.steps[i];
        const out = h('span.small.muted', '');
        const inp = h('input.tr-cell', { value: shown(lane, s, i), spellcheck: false, 'data-r': i, 'data-c': c, style: lane.width ? `width: ${lane.width + 1}ch` : null });
        const show = () => {
          inp.disabled = !!lane.blank?.(i);
          if (inp.disabled) { inp.value = ''; out.textContent = ''; return; }
          inp.value = shown(lane, s, i);
          const text = side(lane, s, opts.read(s));
          out.textContent = text.replace(/\s+/g, '') === inp.value ? '' : text; // only when it says more
        };
        show();
        shows[i].push(show);
        const commit = () => {
          if (inp.disabled) return;
          const v = parse(lane, inp.value, opts.read(s), i);
          if (v === null) { show(); return; }
          if (v !== opts.read(s)) opts.write(s, v);
          for (const f of shows[i]) f();
        };
        inp.addEventListener('change', commit);
        inp.addEventListener('focus', () => { inp.select(); mark(i, c); });
        inp.addEventListener('keydown', (e) => {
          const move = { ArrowUp: [-1, 0], ArrowDown: [1, 0], Enter: [1, 0] }[e.key]
            ?? (e.key === 'ArrowLeft' && inp.selectionStart === 0 ? [0, -1] : e.key === 'ArrowRight' && inp.selectionEnd === inp.value.length ? [0, 1] : null);
          if (!move) return;
          e.preventDefault();
          commit();
          const r = clamp(i + move[0], 0, model.length - 1), cc = clamp(c + move[1], 0, cols.length - 1);
          inputs[r][cc]?.focus();
        });
        inputs[i][c] = inp;
        const td = h('td' + (x.first ? '.tr-gstart' : '') + (inUse(i, lane) ? '' : '.off'), h('div.row.tr-wrap', inp, out));
        if (lane.end != null || lane.blank || model.end != null) dims.push(() => { td.classList.toggle('off', !inUse(i, lane)); if (lane.blank) show(); });
        return td;
      });
      const tr = h('tr' + (inUse(i) ? '' : '.off'), h('td.mono.muted', stepLabel(i)), tds);
      dims.push(() => tr.classList.toggle('off', !inUse(i)));
      rows.push(tr);
    }
    // the cursor: the row of the cell last focused (step entry writes there and moves it on)
    const first = Math.max(0, cols.findIndex((l) => l.kind === 'note' || l.input === 'note'));
    const mark = (r, c) => {
      if (cursor) rows[cursor.r]?.classList.remove('tr-cursor');
      cursor = { r, c };
      rows[r]?.classList.add('tr-cursor');
    };
    if (cursor && cursor.r < model.length && cursor.c < cols.length) mark(cursor.r, cursor.c); else { cursor = null; if (cols.length) mark(0, first); }
    cursorApi = {
      get: () => (cursor && cols[cursor.c] ? { step: cursor.r, lane: cols[cursor.c] } : null),
      set: (step) => {
        if (!cursor || !cols.length) return;
        const r = clamp(step, 0, model.length - 1);
        const had = inputs[cursor.r]?.[cursor.c] && typeof document !== 'undefined' && document.activeElement === inputs[cursor.r][cursor.c];
        mark(r, cursor.c);
        const inp = inputs[r]?.[cursor.c];
        if (had) inp?.focus(); else inp?.scrollIntoView?.({ block: 'nearest' });
      },
    };
    repaint = () => { for (const list of shows) for (const f of list) f(); };
    const th = (lane, first) => h('th' + (lane.muted ? '.muted' : '') + (first ? '.tr-gstart' : ''), lane.hint ? { title: lane.hint } : null, lane.label);
    let head;
    if (!groups) head = h('thead', h('tr', h('th', Col), layout.map((x) => th(x.lane))));
    else {
      // two header rows: each group over its columns (a folded one over its empty column), then the lanes
      const groupCells = groups.filter((g) => lanesIn('tracker', g).length).map((g) => {
        const cell = groupHead(g, 'th.tr-group.tr-gstart', folded(g));
        if (folded(g)) cell.rowSpan = 2; else cell.colSpan = lanesIn('tracker', g).length;
        return cell;
      });
      const loose = lanesIn('tracker', null).length;
      head = h('thead',
        h('tr', h('th', { rowSpan: 2 }, Col), groupCells, loose ? h('th', { colSpan: loose }, '') : null),
        h('tr', layout.filter((x) => x.lane).map((x) => th(x.lane, x.first))));
    }
    return h('div.table-wrap.tracker-wrap', h('table.list.tracker' + (groups ? '.grouped' : ''), head, h('tbody', rows)));
  }

  draw();
  return el;
}
