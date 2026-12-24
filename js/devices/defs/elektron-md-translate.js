// Machinedrum kits <-> the shared model (core/mainlib/common.js): a kit is its 16 tracks as rhythm notes on the keys of
// the default key map (machine, level, pan, sends, pitch); everything else travels in `extra`, so another Machinedrum
// gets every byte.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import { KIT } from './elektron-md-format.js';
import { MACHINES } from './elektron-md-data.js';
import { NOTES, TRACKS, machineOf, machineText, nameOf, newKit, putName, setMachine } from './elektron-md-params.js';

const FAMILY = 'elektron-md', num = (v) => typeof v === 'number' && Number.isFinite(v);
const value = (d, t, i) => d[KIT.params + 24 * t + i];
// what each kind of machine plays, in words another instrument's list has, by the last two letters of its name
const WORDS = { BD: 'Bass Drum', B2: 'Bass Drum 2', SD: 'Snare Drum', XT: 'Tom', HT: 'High Tom', MT: 'Mid Tom', LT: 'Low Tom', ML: 'Mallet', CP: 'Hand Clap', RS: 'Rim Shot', CB: 'Cowbell', CH: 'Closed Hi-Hat', OH: 'Open Hi-Hat', HH: 'Hi-Hat', CY: 'Cymbal', RC: 'Ride Cymbal', CC: 'Crash Cymbal', MA: 'Maracas', CL: 'Claves', XC: 'Conga', BR: 'Brush Snare', TA: 'Tambourine', TR: 'Triangle', SH: 'Shaker', BC: 'Bongo' };
const wordsOf = (id) => { const t = machineText(id); return id && id < 0x50 && WORDS[t.slice(4)] ? `${t} ${WORDS[t.slice(4)]}` : t; };
const empty = (id) => id === 0;

export function kitToCommon(d) {
  const notes = TRACKS.map((label, t) => {
    const id = machineOf(d, t);
    return empty(id) ? null : { note: NOTES[t], label, name: wordsOf(id), level: (d[KIT.level + t] / 127) * (id >= 0x60 && id < 0x80 ? 1 : value(d, t, 17) / 127), pan: Math.max(-1, (value(d, t, 18) - 64) / 63), sends: { delay: value(d, t, 19) / 127, reverb: value(d, t, 20) / 127 } };
  }).filter(Boolean);
  return { model: COMMON_MODEL, kind: 'rhythm', name: nameOf(d), notes, extra: { family: FAMILY, model: FAMILY, what: 'kit', data: toBase64(d), match: hashBytes(d) } };
}

// a General MIDI drum: [the track it belongs to, the machine that plays it]
const GM = { 35: [0, 16], 36: [0, 16], 37: [6, 20], 38: [1, 17], 40: [1, 17], 39: [5, 19], 41: [4, 18], 43: [4, 18], 45: [4, 18], 47: [3, 18], 48: [3, 18], 50: [2, 18], 42: [8, 22], 44: [8, 22], 46: [9, 23], 49: [11, 24], 57: [11, 24], 55: [11, 24], 52: [11, 24], 51: [10, 57], 53: [10, 57], 59: [10, 57], 54: [12, 60], 56: [7, 21], 60: [13, 63], 61: [14, 63], 62: [13, 27], 63: [13, 27], 64: [14, 27], 69: [15, 25], 70: [15, 25], 75: [12, 26], 80: [15, 61], 81: [15, 61] };
export function kitFromCommon(c) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.what === 'kit') { const d = fromBase64(c.extra.data); if (d.length === KIT.size) { r.mapped.push('the whole kit'); return { data: d, report: r }; } }
  const d = newKit(), taken = new Set(), waiting = [];
  putName(d, String(c?.name ?? 'KIT'));
  const put = (t, id, n) => {
    taken.add(t); setMachine(d, t, id, 2);
    if (num(n.level)) d[KIT.level + t] = clamp(n.level * 127, 0, 127);
    const o = KIT.params + 24 * t;
    if (num(n.pan)) d[o + 18] = clamp(64 + n.pan * 63, 0, 127);
    if (num(n.sends?.delay)) d[o + 19] = clamp(n.sends.delay * 127, 0, 127);
    if (num(n.sends?.reverb)) d[o + 20] = clamp(n.sends.reverb * 127, 0, 127);
  };
  const names = MACHINES.filter(([id]) => id && id < 0x50).map(([id, n]) => [id, n]);
  let exact = 0, near = 0, lost = 0;
  for (const n of (c?.notes ?? []).filter((x) => num(x?.note))) {
    const text = String(n.name || n.sound || n.wave || n.label || '').replace(/^rom:/, ''), own = names.find(([, m]) => text.toUpperCase().startsWith(m));
    const gm = GM[gmNoteOf(text) ?? -1] ?? GM[n.note] ?? null, id = own?.[0] ?? gm?.[1] ?? null;
    if (id === null) { lost++; continue; }
    const t = NOTES.includes(n.note) && own ? NOTES.indexOf(n.note) : gm?.[0] ?? 12;
    if (own) exact++; else near++;
    if (taken.has(t)) waiting.push([id, n]); else put(t, id, n);
  }
  for (const [id, n] of waiting) { const t = [12, 13, 14, 15, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].find((x) => !taken.has(x)); if (t === undefined) lost++; else put(t, id, n); }
  if (exact) r.mapped.push(`${exact} machine(s) by name`);
  if (near) r.approximated.push(`${near} drum(s) by a machine that plays the same instrument: its sound is the machine's own`);
  if (exact + near) r.mapped.push('level, pan, delay and reverb send');
  if (lost) r.dropped.push(`${lost} drum(s) without a machine or a free track`);
  if (!(c?.notes ?? []).length) r.dropped.push('no drum notes in the source sound');
  return { data: d, report: tidy(r) };
}
