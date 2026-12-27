// A whole table of one value for each key (keytable.js) at once: copied and pasted as a table of a spreadsheet, and tunings
// from and to Scala files (.scl). Nothing here draws or sends; views/editor.js keysTable does.
//
//   tuningOf(model, text) -> null | {pitch, min, max, step, cents(p, v), value(p, cents), says}
//     a table of tunings: values in cents from each key's own pitch, whatever the unit holds. text(p, v): what the unit shows.
//     null: another kind of value (a scaling, a length): those are copied and pasted as they are shown
//   tableText(model, cell) / readTable(text) / placeTable(model, table, at) -> {cells: [[p, text]], left}
//   parseScl(text) -> {name, cents}   (cents: the notes after the first; the last is where the scale repeats)
//   makeScl(name, cents, remarks);  sclCells(model, scale, opts) -> [[p, cents]];  sclFrom(model, get, opts) -> {cents, keys}
//   fit(tuning, cells) -> {values: [[p, v]], rounded, cut: [names]};  saying(result, tuning) -> what the person must know

import { paramRange } from '../../core/model/memmap.js';
import { noteOf } from './keytable.js';

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const keyName = (n) => `${NOTES[((n % 12) + 12) % 12]}${Math.floor(n / 12)}`;
const allCells = (model) => model.rows.flatMap((row, r) => row.cells.map((p, c) => ({ p, r, c, row })).filter((x) => x.p));
/** The key a cell stands for, as octave * 12 + note with the octave numbers of the unit; without octaves the note alone. */
const keyOf = (x) => (x.row.octave !== undefined ? x.row.octave * 12 : 0) + x.c;
const num = (text) => { const m = /[+-]?\d+(?:\.\d+)?/.exec(String(text).replace(/[−–]/g, '-')); return m ? Number(m[0]) : NaN; };
const mod = (a, b) => ((a % b) + b) % b;
const short = (x, digits = 2) => String(Number(x.toFixed(digits)));
const signed = (x) => (x > 0 ? `+${short(x)}` : short(x));
const NOT_CENTS = /voicing|velocity|volume|level|pan\b|length|scaling|character/i;
/** The steps of units that hold a pitch: 1/16384 of a semitone (MIDI Tuning Standard) and 1/1024 of an octave. */
const PITCH_STEPS = [100 / 16384, 1200 / 1024];

export function tuningOf(model, text, title = '') {
  const cells = allCells(model), p0 = cells[0]?.p;
  if (!p0 || NOT_CENTS.test(title)) return null;
  const { min, max } = paramRange(p0), lo = String(text(p0, min)), hi = String(text(p0, max));
  if (cells.some(({ p }) => { const r = paramRange(p); return r.min !== min || r.max !== max; })) return null;
  const pitch = (t) => { const m = /^([A-G]#?-?\d)(?: ([+-]\d+(?:\.\d+)?))?/.exec(t), n = m && noteOf(m[1]); return n ? n.octave * 12 + n.note : null; };
  if (pitch(lo) !== null && pitch(hi) !== null) {
    if (model.rows[0].octave === undefined) return null;
    const about = ((pitch(hi) - pitch(lo)) * 100) / (max - min), step = PITCH_STEPS.find((s) => Math.abs(s - about) / s < 0.02);
    if (!step) return null;
    const own = new Map(cells.map((x) => [x.p, 100 * (keyOf(x) - pitch(lo))]));
    return { pitch: true, min, max, step, cents: (p, v) => (v - min) * step - own.get(p), value: (p, c) => (c + own.get(p)) / step + min, says: `This unit has steps of ${short(step, step < 0.01 ? 3 : 2)} cents, from ${lo.replace(/ \+0(\.0+)?$/, '')} to ${keyName(pitch(lo) + Math.floor(((max - min) * step) / 100 + 1e-6))}.` };
  }
  const a = num(lo), b = num(hi), step = (b - a) / (max - min), mid = Math.round((min + max) / 2);
  if (!(a < 0) || !(b > 0) || !(step > 0) || Math.abs(num(text(p0, mid)) - (a + (mid - min) * step)) > Math.max(step, 0.11)) return null;
  // (the text can be rounded: -100.0 to +99.8 in 1023 steps)
  return { pitch: false, min, max, step, cents: (p, v) => num(text(p, v)), value: (p, c) => (c - a) / step + min, says: `This unit has steps of ${short(step)} ${Number(short(step)) === 1 ? 'cent' : 'cents'}, from ${signed(a)} to ${signed(b)}.` };
}

// ------------------------------------------------------------------ copy and paste
export const cellCents = (tuning, p, v) => short(tuning.cents(p, v), tuning.step < 0.01 ? 3 : 2).replace(/^-0$/, '0');
/** The table with its headings, tab between the cells: what a spreadsheet takes and gives. */
export function tableText(model, cell) {
  const byOctave = model.rows[0].octave !== undefined;
  return [[byOctave ? 'Octave' : 'Part', ...NOTES], ...model.rows.map((row) => [byOctave ? row.octave : row.name, ...row.cells.map((p) => (p ? cell(p) : ''))])].map((l) => l.join('\t')).join('\n');
}
/** Pasted text: {heads: [note | null] | null, rows: [{label, cells}]}. */
export function readTable(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
  const split = lines.some((l) => l.includes('\t')) ? (l) => l.split('\t') : lines.some((l) => l.includes(';')) ? (l) => l.split(';') : (l) => [l];
  const rows = lines.map((l) => split(l).map((x) => x.trim().replace(/^"(.*)"$/, '$1')));
  const notes = (rows[0] || []).map((x) => { const n = noteOf(x); return n && n.octave === null ? n.note : null; }), found = notes.filter((n) => n !== null).length;
  const heads = found > 1 && notes.slice(1).every((n, i) => n !== null || !rows[0][i + 1]) ? notes : null;
  const named = !!heads && heads[0] === null;
  return { heads: heads && (named ? heads.slice(1) : heads), rows: (heads ? rows.slice(1) : rows).map((r) => ({ label: named ? r[0] : null, cells: named ? r.slice(1) : r })) };
}
/** at: {r, c}: the cell the block begins at (a paste in a cell); without it the whole table. One row alone fills every row then. */
export function placeTable(model, table, at = null) {
  const cells = []; let left = 0;
  const label = (row) => String(row.octave ?? row.name), byLabel = !at && table.rows.length > 0 && table.rows.every((r) => r.label && model.rows.some((row) => label(row) === r.label));
  const put = (row, r) => r.cells.forEach((text, i) => { if (!text) return; const c = table.heads && !at ? table.heads[i] : (at?.c ?? 0) + i, p = row?.cells[c]; if (p) cells.push([p, text]); else left++; });
  if (!at && table.rows.length === 1 && model.rows.length > 1 && !(byLabel && model.rows[0].octave !== undefined)) for (const row of model.rows) put(row, { cells: table.rows[0].cells.map((t, i) => (row.cells[table.heads ? table.heads[i] : i] ? t : '')) });
  else table.rows.forEach((r, i) => put(byLabel ? model.rows.find((row) => label(row) === r.label) : model.rows[(at?.r ?? 0) + i], r));
  return { cells, left };
}
/** A typed or pasted value of a tuning in cents: "-12", "+3.5 ct", or a pitch, "C#4 +12.5". */
export function centsIn(model, p, text) {
  const t = String(text).trim().replace(/[−–]/g, '-').replace(/(\d),(\d)/, '$1.$2'), n = /^([+-]?\s*\d*\.?\d+)\s*(c|ct|cents?)?$/i.exec(t);
  if (n) return Number(n[1].replace(/\s/g, ''));
  const m = /^([A-G][#♯b♭]?-?\d)(?:\s*([+-]\d+(?:\.\d+)?))?$/.exec(t), note = m && noteOf(m[1]), x = note && allCells(model).find((y) => y.p === p);
  return x && x.row.octave !== undefined ? (note.octave * 12 + note.note - keyOf(x)) * 100 + Number(m[2] || 0) : null;
}

/** The values nearest to the cents wanted, and what the unit cannot hold. */
export function fit(tuning, cells) {
  const names = new Map(), out = { values: [], rounded: 0, cut: [] };
  for (const [p, c, name] of cells) {
    const want = tuning.value(p, c), v = Math.max(tuning.min, Math.min(tuning.max, Math.round(want))), off = Math.abs(want - v) * tuning.step;
    out.values.push([p, v]);
    if (want < tuning.min - 0.5 || want > tuning.max + 0.5) { if (!names.has(p)) { names.set(p, 1); out.cut.push(name ?? p.label); } } else if (off > 0.0051) out.rounded++;
  }
  return out;
}
export function saying(result, tuning, { left = 0, unread = 0 } = {}) {
  const n = result.values.length, cut = result.cut ?? [], many = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
  const parts = [`${many(n, 'value')} set.`];
  if (result.rounded) parts.push(`${result.rounded} rounded to the nearest step.`);
  if (cut.length) parts.push(`${cut.length} cut to the limit: ${cut.slice(0, 8).join(', ')}${cut.length > 8 ? ' and others' : ''}.`);
  if (tuning && (result.rounded || cut.length)) parts.push(tuning.says);
  if (left) parts.push(`${many(left, 'value')} had no place in this table.`);
  if (unread) parts.push(`${many(unread, 'cell')} held no value.`);
  return parts.join(' ');
}
export const nameOfCell = (model, p) => { const x = allCells(model).find((y) => y.p === p); return x.row.octave !== undefined ? `${NOTES[x.c]}${x.row.octave}` : model.rows.length > 1 ? `${x.row.label} ${NOTES[x.c]}` : NOTES[x.c]; };

// ------------------------------------------------------------------ Scala scale files
export function parseScl(text) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r\n?|\n/).filter((l) => !l.startsWith('!'));
  const count = /^\s*(\d+)/.exec(lines[1] ?? '');
  if (!count) throw new Error('This is not a Scala scale file: it has no number of notes.');
  const n = Number(count[1]), cents = [];
  if (!n) throw new Error('This scale has no notes.');
  for (const line of lines.slice(2)) {
    if (cents.length === n) break;
    const t = line.trim();
    if (!t) continue;
    const m = /^(-?\d+)\s*\/\s*(-?\d+)|^(-?\d*\.\d*)|^(-?\d+)/.exec(t);
    const c = !m ? NaN : m[3] !== undefined ? (/\d/.test(m[3]) ? Number(m[3]) : NaN) : 1200 * Math.log2(Number(m[1] ?? m[4]) / Number(m[2] ?? 1));
    if (!Number.isFinite(c)) throw new Error(`Note ${cents.length + 1} of the scale cannot be read: "${t.slice(0, 40)}".`);
    cents.push(c);
  }
  if (cents.length < n) throw new Error(`The file says ${n} notes, but it holds ${cents.length}.`);
  return { name: (lines[0] ?? '').trim(), cents };
}
export function makeScl(name, cents, remarks = []) {
  const clean = String(name).replace(/[\r\n]+/g, ' ').trim() || 'Scale';
  return ['!', ...remarks.map((r) => `! ${r}`), '!', clean.startsWith('!') ? ` ${clean}` : clean, ` ${cents.length}`, '!', ...cents.map((c) => (Math.abs(c - 1200) < 1e-6 ? ' 2/1' : ` ${c.toFixed(5)}`))].join('\r\n') + '\r\n';
}
/** The keys a scale can begin on: the twelve notes, or the keys of a table with octaves. */
export const rootsOf = (model) => (model.rows[0].octave === undefined ? NOTES.map((label, value) => ({ value, label })) : allCells(model).map(keyOf).sort((a, b) => a - b).map((value) => ({ value, label: keyName(value) })));
/** Middle C where the table has it. low: the unit's lowest octave number is -2: middle C is C3 there. */
export function middleOf(model) {
  if (model.rows[0].octave === undefined) return 0;
  const want = Math.min(...model.rows.map((r) => r.octave)) === -2 ? 36 : 48, keys = rootsOf(model).map((x) => x.value);
  return keys.includes(want) ? want : keys.find((k) => mod(k, 12) === 0) ?? keys[0];
}
/** opts: {root: key of the first note, keep: 'root' | 'a' (which key stays at its normal pitch), row: a row, or null for all}. */
export function sclCells(model, scale, { root = 0, keep = 'root', row = null } = {}) {
  const n = scale.cents.length, period = scale.cents[n - 1], octaves = model.rows[0].octave !== undefined;
  if (!octaves && (n !== 12 || Math.abs(period - 1200) > 0.05)) throw new Error(`This table holds the twelve notes of an octave. The scale has ${n} notes and repeats after ${short(period)} cents.`);
  const away = (k) => { const d = octaves ? k - root : mod(k - root, 12), i = mod(d, n); return Math.floor(d / n) * period + (i ? scale.cents[i - 1] : 0) - 100 * d; };
  const shift = keep === 'a' ? away(root + mod(9 - root, 12)) : 0;
  return allCells(model).filter((x) => row === null || x.r === row).map((x) => [x.p, away(keyOf(x)) - shift]);
}
/** The scale of a table: 12 notes where every octave is alike, else a note for every key from the lowest. get(p): its cents. */
export function sclFrom(model, get, { root = 0, row = 0, near = 0.01 } = {}) {
  const octaves = model.rows[0].octave !== undefined, cells = allCells(model).filter((x) => octaves || x.r === row), at = new Map(cells.map((x) => [keyOf(x), get(x.p)])), keys = [...at.keys()].sort((a, b) => a - b);
  const twelve = NOTES.map((_, i) => at.get(octaves ? keys.find((k) => k >= root && mod(k, 12) === mod(root + i, 12)) ?? keys.find((k) => mod(k, 12) === mod(root + i, 12)) : mod(root + i, 12)));
  const alike = keys.every((k) => Math.abs(at.get(k) - twelve[mod(k - root, 12)]) <= near);
  if (alike) return { cents: [...twelve.slice(1).map((c, i) => 100 * (i + 1) + c - twelve[0]), 1200], from: null };
  if (keys.some((k, i) => i && k !== keys[i - 1] + 1)) throw new Error('Some keys of this table are not shown.');
  return { cents: keys.slice(1).map((k) => 100 * (k - keys[0]) + at.get(k) - at.get(keys[0])), from: keyName(keys[0]) };
}
