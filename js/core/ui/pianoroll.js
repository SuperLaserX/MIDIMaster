// Piano roll: notes as bars (start, pitch, length) over a keyboard, snapped to a grid, with a velocity lane. Generic:
// it knows no device (intdocs/GROOVEBOX_CONTROLS.md 4.3).
//
//   pianoRoll({ notes: [{ tick, note, gate, vel, ... }], length (ticks), snap (ticks), beat (ticks), bar (ticks),
//               range: [lo, hi], zoom (px a tick, at least: the roll fills the width it has), rowH, defaultVel, noteLabel(n), overlap: false,
//               onChange(notes), onAudition(note, vel), onPick(note | null) })
//
// Double-click an empty place to add a note (one snap long); drag a note to move it (snapped), its right edge to
// stretch it; right-click or Delete removes the picked note; the velocity lane under it sets the picked note's
// velocity (or, without one, the velocity of every note starting in that column). overlap: false refuses two notes
// on one key at once (a new or moved note is cut to end where the next starts). Each note object passed in is kept
// (fields the roll does not know stay); onChange gets the new list.
// The element has setNotes(notes) and setPos(tick | null).

import { h, clear } from './dom.js';
import { noteName } from './stepgrid.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** A tick snapped down (or to the nearest with `round`) to the grid. */
export const snapTick = (t, snap, round = false) => (snap > 1 ? (round ? Math.round(t / snap) : Math.floor(t / snap)) * snap : Math.round(t));

/** Notes with no two on one key sounding at once: a note ends where the next on its key starts. */
export function fixOverlaps(notes) {
  // two notes starting on one key at one tick: the later in the list wins
  const last = new Map();
  notes.forEach((n, i) => last.set(`${n.note}:${n.tick}`, i));
  const kept = notes.filter((n, i) => last.get(`${n.note}:${n.tick}`) === i);
  const starts = new Map(); // key -> sorted starts
  for (const n of kept) { if (!starts.has(n.note)) starts.set(n.note, []); starts.get(n.note).push(n.tick); }
  for (const s of starts.values()) s.sort((a, b) => a - b);
  return kept.map((n) => {
    const next = starts.get(n.note).find((t) => t > n.tick);
    return next !== undefined && n.tick + n.gate > next ? { ...n, gate: Math.max(1, next - n.tick) } : n;
  });
}

/** Add a note (snapped), move one, stretch one: each returns the new list (the edited note is a new object). */
export function addNote(notes, { tick, note, snap = 1, vel = 100, gate, length = Infinity, overlap = true }) {
  const t = snapTick(tick, snap);
  if (t >= length) return notes;
  const n = { tick: t, note, vel, gate: Math.max(1, Math.min(gate ?? snap, length - t)) };
  const list = [...notes, n];
  return overlap ? list : fixOverlaps(list);
}
export function moveNote(notes, n, { dt = 0, dn = 0, snap = 1, length = Infinity, range = [0, 127], overlap = true }) {
  const t = clamp(snapTick(n.tick + dt, snap, true), 0, Math.max(0, length - 1));
  const m = { ...n, tick: t, note: clamp(n.note + dn, range[0], range[1]) };
  const list = notes.map((x) => (x === n ? m : x));
  return overlap ? list : fixOverlaps(list);
}
export function stretchNote(notes, n, { gate, snap = 1, length = Infinity, overlap = true }) {
  const g = Math.max(1, Math.min(snap > 1 ? Math.max(snap, snapTick(gate, snap, true)) : Math.round(gate), length - n.tick));
  const list = notes.map((x) => (x === n ? { ...n, gate: g } : x));
  return overlap ? list : fixOverlaps(list);
}

export function pianoRoll(opts) {
  let notes = opts.notes.slice();
  const [lo, hi] = opts.range || [24, 96];
  const rowH = opts.rowH || 16;
  const zoom = opts.zoom || 24 / (opts.beat || 96); // px a tick: 24 px a beat
  const length = opts.length;
  const snap = opts.snap || 1;
  const overlap = opts.overlap !== false;
  const W = Math.max(1, Math.round(length * zoom)); // the least width; places are in % of the width it gets (css .pr-grid)
  const pct = (t) => `${((t / length) * 100).toFixed(3)}%`;
  const px = () => { const r = grid.getBoundingClientRect?.(); return r?.width ? r.width / length : zoom; }; // px a tick now
  const keys = hi - lo + 1;
  let picked = null;
  let drag = null;

  const el = h('div.pianoroll', { tabindex: 0 });
  const kb = h('div.pr-keys', { style: { height: `${keys * rowH}px` } });
  const grid = h('div.pr-grid', { style: { minWidth: `${W}px`, height: `${keys * rowH}px` } });
  const lane = h('div.pr-vel', { style: { minWidth: `${W}px` }, title: 'Velocity: click or drag (the selected note, else the notes starting there)' });
  const posEl = h('div.pr-pos', { style: { display: 'none', height: `${keys * rowH}px` } });
  const label = opts.noteLabel || ((n) => noteName(n));
  for (let n = hi; n >= lo; n--) {
    const black = [1, 3, 6, 8, 10].includes(n % 12);
    kb.append(h(`div.pr-key${black ? '.black' : ''}${n % 12 === 0 ? '.c' : ''}`, { style: { height: `${rowH}px` }, title: label(n), onmousedown: () => opts.onAudition?.(n, opts.defaultVel ?? 100) }, n % 12 === 0 ? label(n) : ''));
    grid.append(h(`div.pr-row${black ? '.black' : ''}`, { style: { top: `${(hi - n) * rowH}px`, height: `${rowH}px` } }));
  }
  for (let t = 0; t < length; t += opts.beat || 96) grid.append(h(`div.pr-line${opts.bar && t % opts.bar === 0 ? '.bar' : ''}`, { style: { left: pct(t) } }));
  grid.append(posEl);
  el.append(h('div.pr-wrap', kb, h('div.pr-scroll', grid, lane)));

  const emit = () => opts.onChange?.(notes);
  const yNote = (y) => clamp(hi - Math.floor(y / rowH), lo, hi);
  function local(ev, box) {
    const r = box.getBoundingClientRect?.();
    return r && r.width ? { x: ev.clientX - r.left, y: ev.clientY - r.top } : { x: ev.offsetX ?? 0, y: ev.offsetY ?? 0 };
  }
  function draw() {
    for (const e of [...grid.childNodes]) if (e.classList?.contains('pr-note')) e.remove();
    clear(lane);
    for (const n of notes) {
      if (n.note < lo || n.note > hi) continue;
      const e = h(`div.pr-note${n === picked ? '.picked' : ''}`, {
        style: { left: pct(n.tick), top: `${(hi - n.note) * rowH}px`, width: `max(3px, ${pct(n.gate)})`, height: `${rowH - 1}px`, opacity: String(0.35 + 0.65 * ((n.vel ?? 100) / 127)) },
        title: `${label(n.note)} · tick ${n.tick} · length ${n.gate} · velocity ${n.vel}`,
        onmousedown: (ev) => {
          ev.stopPropagation?.(); ev.preventDefault?.();
          if (ev.button === 2) return;
          pick(n);
          opts.onAudition?.(n.note, n.vel);
          drag = { kind: 'move', n, x: ev.clientX ?? 0, y: ev.clientY ?? 0 };
        },
        oncontextmenu: (ev) => { ev.preventDefault?.(); ev.stopPropagation?.(); remove(n); },
      }, h('div.pr-edge', { onmousedown: (ev) => { ev.stopPropagation?.(); ev.preventDefault?.(); pick(n); drag = { kind: 'stretch', n, x: ev.clientX ?? 0 }; } }));
      grid.append(e);
      lane.append(h('div.pr-velbar', { style: { left: pct(n.tick), height: `${Math.round(((n.vel ?? 100) / 127) * 100)}%` } }));
    }
  }
  function pick(n) { picked = n; opts.onPick?.(n); draw(); }
  function remove(n) { notes = notes.filter((x) => x !== n); if (picked === n) picked = null; draw(); emit(); }

  grid.addEventListener('dblclick', (ev) => {
    const { x, y } = local(ev, grid);
    const before = new Set(notes);
    notes = addNote(notes, { tick: x / px(), note: yNote(y), snap, vel: opts.defaultVel ?? 100, length, overlap });
    const added = notes.find((n) => !before.has(n) && n.note === yNote(y));
    picked = added ?? null;
    if (added) opts.onAudition?.(added.note, added.vel);
    draw(); emit();
  });
  grid.addEventListener('mousedown', (ev) => { if (ev.target === grid || ev.target?.classList?.contains('pr-row')) { picked = null; opts.onPick?.(null); draw(); } });
  lane.addEventListener('mousedown', (ev) => {
    const { x, y } = local(ev, lane);
    const r = lane.getBoundingClientRect?.();
    const vel = clamp(Math.round((1 - y / ((r && r.height) || 40)) * 127), 1, 127);
    if (picked) notes = notes.map((n) => (n === picked ? (picked = { ...n, vel }) : n));
    else { const t0 = snapTick(x / px(), snap); notes = notes.map((n) => (n.tick >= t0 && n.tick < t0 + snap ? { ...n, vel } : n)); }
    draw(); emit();
  });
  el.addEventListener('keydown', (ev) => { if ((ev.key === 'Delete' || ev.key === 'Backspace') && picked) { ev.preventDefault?.(); remove(picked); } });

  const move = (ev) => {
    if (!drag) return;
    const zoom = px();
    if (drag.kind === 'move') {
      const dt = ((ev.clientX ?? 0) - drag.x) / zoom, dn = -Math.round(((ev.clientY ?? 0) - drag.y) / rowH);
      const next = moveNote(notes, drag.n, { dt, dn, snap, length, range: [lo, hi], overlap: true });
      const m = next.find((x) => !notes.includes(x));
      if (!m || (m.tick === drag.n.tick && m.note === drag.n.note)) return;
      if (m.note !== drag.n.note) opts.onAudition?.(m.note, m.vel);
      notes = next; drag = { ...drag, n: m, x: drag.x + (m.tick - drag.n.tick) * zoom, y: drag.y - (m.note - drag.n.note) * rowH }; picked = m; draw();
    } else if (drag.kind === 'stretch') {
      const next = stretchNote(notes, drag.n, { gate: drag.n.gate + ((ev.clientX ?? 0) - drag.x) / zoom, snap, length, overlap: true });
      const m = next.find((x) => !notes.includes(x));
      if (!m || m.gate === drag.n.gate) return;
      notes = next; drag = { ...drag, n: m, x: drag.x + (m.gate - drag.n.gate) * zoom }; picked = m; draw();
    }
  };
  const up = () => {
    if (!drag) return;
    drag = null;
    if (!overlap) { notes = fixOverlaps(notes); draw(); }
    emit();
  };
  globalThis.addEventListener?.('mousemove', move);
  globalThis.addEventListener?.('mouseup', up);
  el.destroy = () => { globalThis.removeEventListener?.('mousemove', move); globalThis.removeEventListener?.('mouseup', up); };
  el.setNotes = (list) => { notes = list.slice(); picked = null; draw(); };
  el.setPos = (t) => { posEl.style.display = t == null ? 'none' : ''; if (t != null) posEl.style.left = pct(t); };
  el.notes = () => notes;
  draw();
  return el;
}
