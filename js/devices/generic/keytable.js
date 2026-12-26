// One value for each key (a tuning, a scale for each part) as a table: the twelve notes side by side, a row for each octave or
// part. 128 knobs do not show where a scale differs from equal temperament, and a cent is easier typed than turned.
//
//   findKeyTable(params, rows) -> {rows: [{label, name, cells: [p | null] x 12}], used: Set of params} | null
//     params: the settings of a card, as shown now;  rows: the rows of its layout ({label, keys}), if it has them
//     Their names decide: notes with their octave ("C#4", "Db-1"), or the notes C to B again and again in rows with a name.
//     Or twelve notes C to B and nothing more to say about them: one row.
//   mergeKeyCards([{name, params, info}]) -> [{title, names, rows, used, parts}]: the cards of a tab that are one table together
//     (a scale for each part, a card for each octave); splitNames(names) -> {prefix, rest}: what they have in common, and the rest
//   keyTable(model, { read(p), text(p, v), parse(p, text), change(p, v, input), made(p, input), hint }) -> the element
//
// groupInfo.<card>.keyTable: false keeps a card as it was; switch keyTables in core/ux.js.

import { h } from '../../core/ui/dom.js';
import { controlKind, paramRange } from '../../core/model/memmap.js';

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const LONG = 20; // a table of more rows scrolls by itself, its headings stay
const LEAST = 24; // two rows: a single scale of twelve notes stays as it is

/** {note: 0-11, octave | null} of a name that is a note and nothing else, or null. */
export function noteOf(label) {
  const m = /^([A-G])([#♯b♭]?)(-?\d)?$/.exec(String(label ?? '').trim());
  if (!m) return null;
  const n = LETTER[m[1]] + (/[#♯]/.test(m[2]) ? 1 : m[2] ? -1 : 0);
  return { note: (n + 12) % 12, octave: m[3] === undefined ? null : Number(m[3]) + (n < 0 ? -1 : n > 11 ? 1 : 0) };
}
const isValue = (p) => { if (!['knob', 'fader', 'number'].includes(controlKind(p))) return false; const { min, max } = paramRange(p); return max - min > 2; };

export function findKeyTable(params, rows = null) {
  if (params.length < 12) return null;
  const notes = new Map();
  for (const p of params) { const n = noteOf(p.label); if (n && isValue(p)) notes.set(p, n); }
  if (notes.size === 12 && !(rows?.length > 1) && [...notes.values()].every((n) => n.octave === null)) {
    const cells = Array(12).fill(null);
    for (const [p, n] of notes) cells[n.note] = p;
    return cells.every(Boolean) ? { rows: [{ label: '', name: 'Scale', cells }], used: new Set(notes.keys()) } : null;
  }
  if (notes.size < LEAST) return null;
  const used = new Set(), out = [];
  const put = (row, p, note) => { if (row.cells[note]) return false; row.cells[note] = p; used.add(p); return true; };
  if ([...notes.values()].every((n) => n.octave !== null)) {
    const by = new Map();
    for (const [p, n] of notes) {
      if (!by.has(n.octave)) by.set(n.octave, { label: String(n.octave), name: `Octave ${n.octave}`, octave: n.octave, cells: Array(12).fill(null) });
      if (!put(by.get(n.octave), p, n.note)) return null;
    }
    out.push(...[...by.values()].sort((a, b) => a.octave - b.octave));
  } else if (rows?.length > 1) {
    const byKey = new Map(params.map((p) => [p.key, p]));
    for (const r of rows) {
      const ps = r.keys.map((k) => byKey.get(k)).filter(Boolean), row = { label: String(r.label ?? ''), name: String(r.label ?? ''), cells: Array(12).fill(null) };
      if (!ps.length) continue;
      if (ps.length !== 12 || !row.label || !ps.every((p) => notes.has(p) && notes.get(p).octave === null && put(row, p, notes.get(p).note))) return null;
      out.push(row);
    }
  }
  return out.length > 1 && used.size >= LEAST ? { rows: out, used } : null;
}

const PITCH = /^([A-G]#?-?\d) ([+-]\d+(?:\.\d+)?)$/;
const semitone = (label) => { const n = noteOf(label); return n && n.octave !== null ? n.octave * 12 + n.note : null; };
const bare = (word) => word.replace(/[,:]$/, '');
/** The words that every name begins with, and what is left of each ("Scale tune part 1", "Scale tune (patch mode)": "Patch mode"). */
export function splitNames(names) {
  const words = names.map((n) => String(n).trim().split(/\s+/)), least = Math.min(...words.map((w) => w.length)) - 1;
  let n = 0;
  while (n < least && words.every((w) => bare(w[n]).toLowerCase() === bare(words[0][n]).toLowerCase())) n++;
  const rest = words.map((w) => w.slice(n).join(' ').replace(/^\((.*)\)$/, '$1').replace(/^[a-z](?=[a-z])/, (c) => c.toUpperCase()));
  return { prefix: bare(words[0].slice(0, n).join(' ')), rest };
}

export function mergeKeyCards(cards) {
  const kinds = { octave: [], scale: [] };
  for (const c of cards) {
    if (c.info && Object.keys(c.info).some((k) => k !== 'wide')) continue; // (a drawing, a note or a pattern of its own)
    const notes = c.params.map((p) => (isValue(p) ? noteOf(p.label) : null));
    if (!notes.length || notes.includes(null)) continue;
    if (notes.every((n) => n.octave !== null)) kinds.octave.push(c);
    else if (notes.length === 12 && new Set(notes.map((n) => n.note)).size === 12 && notes.every((n) => n.octave === null)) kinds.scale.push(c);
  }
  const out = [];
  for (const [kind, list] of Object.entries(kinds)) {
    if (list.length < 2) continue;
    const names = list.map((c) => c.name), { prefix, rest } = splitNames(names), all = list.flatMap((c) => c.params);
    const model = findKeyTable(all, kind === 'scale' ? list.map((c, i) => ({ label: rest[i], keys: c.params.map((p) => p.key) })) : null);
    if (!model || model.used.size !== all.length) continue;
    model.rows.forEach((row) => { const of = list.filter((c) => c.params.some((p) => row.cells.includes(p))); if (of.length === 1) { row.part = of[0].name; if (kind === 'scale') row.name = row.part; } });
    out.push({ ...model, names, title: /^(octaves?|keys?|parts?)?$/i.test(prefix) ? null : prefix.replace(/ part$/i, ''), head: kind === 'scale' ? (/part$/i.test(prefix) ? 'Part' : '') : undefined });
  }
  return out;
}

/** What a cell shows: a pitch near the key's own note as cents from it (C, row 4: "C4 +0.00" is "+0.00", "B3 +95.00" is "-5.00"). */
export function cellText(label, text) {
  const t = String(text), m = PITCH.exec(t), own = semitone(label);
  if (!m || own === null) return t;
  const cents = (semitone(m[1]) - own) * 100 + Number(m[2]);
  return Math.abs(cents) < 100 ? `${cents < 0 ? '-' : '+'}${Math.abs(cents).toFixed(m[2].split('.')[1]?.length ?? 0)}` : t;
}
/** What was typed, for a cell that holds a pitch: a number alone is cents from the key's own note. */
export const cellTyped = (label, text, typed) => (PITCH.test(String(text)) && semitone(label) !== null && /^[+-]?\s*\d+([.,]\d+)?\s*(c|ct|cents?)?$/i.test(typed)
  ? `${label} ${/^[+-]/.test(typed) ? '' : '+'}${typed.replace(',', '.').replace(/[^\d.+-]/g, '')}` : typed);
/** The key plays its own note, or the value is none: shown quiet. */
export const isPlain = (text) => /^[+\-±]?0*(\.0+)?\s*(ct|cents?|c)?$/i.test(text) && /0/.test(text);

export function keyTable(model, { read, text, parse, change, made, hint = '' }) {
  const inputs = [], byOctave = model.rows[0].octave !== undefined, cols = NOTES.map((_, c) => c).filter((c) => model.rows.some((row) => row.cells[c])), heads = model.rows.some((row) => row.label);
  // the values that differ from none stand out only where none is the middle: cents, pitches (not a level of 0 to 255)
  const first = model.rows.flatMap((row) => row.cells).find(Boolean), least = String(text(first, paramRange(first).min)), signed = /^[-−]/.test(least) || PITCH.test(least) || !!noteOf(least);
  const cell = (p, r, c) => {
    if (!p) return h('td');
    let v = read(p);
    const inp = h('input', { type: 'text', spellcheck: false, autocomplete: 'off', inputmode: 'text', 'aria-label': `${model.rows[r].name}, ${NOTES[c]}` });
    const show = () => {
      const t = text(p, v), s = cellText(p.label, t);
      inp.value = s; inp.title = `${byOctave ? p.label : `${model.rows[r].name}, ${p.label}`}: ${s}`;
      inp.classList.toggle('plain', !signed || isPlain(s) || s === p.label);
      inp.style.width = `${Math.max(5.5, s.length + 1)}ch`;
    };
    const commit = () => {
      const typed = inp.value.trim();
      if (!typed || typed === cellText(p.label, text(p, v))) { show(); return true; }
      const to = parse(p, cellTyped(p.label, text(p, v), typed));
      if (to == null) { inp.classList.add('error'); setTimeout(() => inp.classList.remove('error'), 1200); show(); return false; }
      const was = v; v = to; show();
      if (to !== was) change(p, to, inp);
      return true;
    };
    inp.setValue = (x) => { v = x; if (typeof document === 'undefined' || document.activeElement !== inp || inp.value === inp.typedFrom) { show(); inp.typedFrom = inp.value; } };
    inp.addEventListener('focus', () => { inp.typedFrom = inp.value; inp.select?.(); });
    inp.addEventListener('change', commit);
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { if (inp.value !== inp.typedFrom) { show(); inp.select?.(); ev.stopPropagation?.(); } return; }
      const by = { Enter: ev.shiftKey ? -1 : 1, ArrowDown: 1, ArrowUp: -1 }[ev.key];
      if (!by || ev.ctrlKey || ev.altKey || ev.metaKey) return;
      ev.preventDefault();
      if (!commit()) return;
      for (let n = r + by; n >= 0 && n < inputs.length; n += by) if (inputs[n][c]) { inputs[n][c].focus(); return; }
      inp.typedFrom = inp.value; inp.select?.();
    });
    show();
    made(p, inp, v);
    (inputs[r] ??= [])[c] = inp;
    return h(`td${NOTES[c].includes('#') ? '.black' : ''}`, inp);
  };
  return h('div.col', hint && model.rows.length > 2 ? h('div.small.muted', hint) : null, h(`div.table-wrap.key-table${model.rows.length > LONG ? '.long' : ''}`, h('table.list',
    h('thead', h('tr', heads ? h('th', byOctave ? 'Octave' : model.head || '') : null, cols.map((c) => h('th', NOTES[c])))),
    h('tbody', model.rows.map((row, r) => { inputs[r] = []; return h('tr', heads ? h('th', { scope: 'row', 'data-part': row.part || null }, row.label) : null, cols.map((c) => cell(row.cells[c], r, c))); })))));
}
