// The device hook for the shared wavetable tools (no DOM). A device definition that takes custom wavetables or user
// waves sets `def.wavetables`; the device then gets the Wavetables page (generic/views/wavetable-page.js) and nothing
// changes for the others. The contract (docs/devices/wavetable-tools.md has it with examples):
//
//   def.wavetables = {
//     page: 'Wavetables',          the page's label (default 'Wavetables'); key: its page key (default 'wavetables')
//     frameLength: 2048,           samples a frame (one cycle) on the device
//     frames: 64 | {min, max},     frames a table: a number when the device takes exactly that many (the Pro 3's 16)
//     depth: 16,                   bits a sample (12, 16 ...), or 32 with float: true (the modwave keeps floats)
//     float: false,
//     rate: null,                  Hz when the device plays at a fixed rate; null: a frame is a cycle at the note's pitch
//     names: {length, chars?, upper?, keep?} | null    a name's room and its characters (a string of the allowed ones,
//                                  or a RegExp); keep(table) true: the table's name stays as it is (a longer name the
//                                  device already holds, unchanged on a round trip; typed or new names are fitted)
//     note: 'one line',            the device's limits in its own words, shown on the page
//     slots: [{id, label, readOnly?}] | (g) => [...]   where tables go on the device (none: files only)
//     init: () => table,           the starting table (default: one sine frame)
//     fit(table) -> table,         the device's own shaping before toDevice (default: fitTable below)
//     toDevice(table, {slot, name}) -> data     a table in the device's own form (bytes or messages)
//     fromDevice(data) -> table | [table]       the device's data as tables (the converse)
//     read: async (g, slot) => table           read a slot from the unit (g: the device context)
//     send: async (g, table, slot) => void     write a (fitted) table into a slot
//     files: [{ext: '.syx', label, read(ArrayBuffer, name) -> [table], write(table, {slot}) -> Uint8Array | ArrayBuffer}]
//     labels: {send: {text, title, ask?(table, slot, g) -> text, done?}, read: {text, title}, slot?}   the words of the
//                                  two buttons where they do not reach the unit itself (the Nina: a bank file); ask: the
//                                  question before send, done: the message after it, slot: the tooltip of the list
//     needs: 'sysex' | [...]       what read / send need from the connection (g.can, def.link); default none
//     help: 'More text for the page's "More" note',
//   }
//
// table = {name, frameLength, frames: [Float32Array], device?} (core/wavetable/table.js). toDevice is given a table
// already fitted (frame length, frame count, depth): fitTable does that, and reports what it changed.

import { resizeFrames, resizeLength, quantizeFrame, peakOf, sineTable, withFrames } from './table.js';

/** The hook with its defaults filled in (and checked). */
export function wavetableHook(def) {
  const w = def?.wavetables;
  if (!w) return null;
  if (!w.frameLength) throw new Error('def.wavetables needs frameLength.');
  const frames = typeof w.frames === 'number' ? { min: w.frames, max: w.frames } : { min: w.frames?.min ?? 1, max: w.frames?.max ?? w.frames?.min ?? 1 };
  return {
    page: 'Wavetables', key: 'wavetables', depth: 16, float: false, rate: null, names: null, files: [],
    ...w,
    frames,
    init: w.init || (() => sineTable(w.frameLength, 'Sine')),
  };
}

/** The limits in a line: "64 frames of 2048 samples, 32-bit float". */
export function limitsText(hook) {
  const f = hook.frames.min === hook.frames.max ? `${hook.frames.max} frame${hook.frames.max > 1 ? 's' : ''}` : `${hook.frames.min}-${hook.frames.max} frames`;
  const d = hook.float ? `${hook.depth}-bit float` : `${hook.depth}-bit`;
  return `${f} of ${hook.frameLength} samples, ${d}${hook.names?.length ? `, names of ${hook.names.length} characters` : ''}`;
}

/** A name as the device keeps it (its length and characters). */
export function fitName(name, names) {
  let s = String(name ?? '');
  if (!names) return s;
  if (names.upper) s = s.toUpperCase();
  if (names.chars) {
    const ok = typeof names.chars === 'string' ? (c) => names.chars.includes(c) : (c) => names.chars.test(c);
    s = [...s].map((c) => (ok(c) ? c : ok(' ') ? ' ' : '')).join('');
  }
  return names.length ? s.slice(0, names.length) : s;
}

/**
 * The table shaped to the device: frames at its length (band-limited), the frame count into its range (more: picked
 * evenly; an exact count: read between frames; fewer than the minimum: read between frames up to it), samples at its
 * depth, the name fitted. {table, notes: ['what changed' ...]}.
 */
export function fitTable(table, hook) {
  const notes = [];
  let t = table;
  if (t.frameLength !== hook.frameLength) { notes.push(`frames resampled from ${t.frameLength} to ${hook.frameLength} samples`); t = resizeLength(t, hook.frameLength); }
  const n = t.frames.length;
  if (hook.frames.min === hook.frames.max && n !== hook.frames.max) {
    notes.push(`${n} frames read as ${hook.frames.max}`); t = resizeFrames(t, hook.frames.max, n > hook.frames.max ? 'pick' : 'blend');
  } else if (n > hook.frames.max) { notes.push(`${n} frames: ${hook.frames.max} picked evenly`); t = resizeFrames(t, hook.frames.max, 'pick'); }
  else if (n < hook.frames.min) { notes.push(`${n} frames spread to ${hook.frames.min}`); t = resizeFrames(t, hook.frames.min, 'blend'); }
  const peak = peakOf(t.frames);
  if (peak > 1 + 1e-6 && !hook.float) notes.push(`peaks over full scale clipped (${(20 * Math.log10(peak)).toFixed(1)} dB over)`);
  if (!hook.float) t = withFrames(t, t.frames.map((f) => quantizeFrame(f, hook.depth)));
  const name = hook.names?.keep?.(t) ? t.name : fitName(t.name, hook.names);
  if (name !== t.name) { if (hook.names) notes.push(`name kept as "${name}"`); t = { ...t, name }; }
  return { table: t, notes };
}

/** The slots of a hook for a device context (a list or a function of it). */
export const slotsOf = (hook, g) => (typeof hook.slots === 'function' ? hook.slots(g) : hook.slots) || [];
