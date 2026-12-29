// Polyend Synth, OS 2.0.1: the files of a scene. A scene is a folder in Scenes: settings (tempo, mixer, pads, program changes), 0.seq to
// 2.seq (arpeggiator and sequence of each synthesizer), 0.patch to 5.patch (the three sounds, then modulation effect, delay, reverb),
// chordpack.palette, and pads.grid, which the unit works out itself. /globalSettings: the settings of the unit. Read and written as the
// unit does it (tools/polyend/check_synth.mjs). docs/devices/polyend-synth.md.
import { CHORDS, SCALES, GRIDS, GROOVES, ENGINES } from './polyend-synth-data.js';
import { define, valueAt, setAt, isThere } from './polyend-records.js';

export { CHORDS, SCALES, GRIDS, GROOVES };
const ZONE = define({ mode: [1, 'i32'], step: [2, 'i32'], base: [3, 'i32'], notes: [4, 'b16'] });
const ZONES = define({ zone: [1, ZONE, { n: 3 }] });
export const SETTINGS = define({
  name: [1, 32], folder: [2, 256], tempo: [13, 'f32'],
  slot: [14, define({ name: [1, 32], engine: [2, 'i32'], voices: [6, 'i32'], pads: [7, define({ mapping: [1, 'i32'], base: [2, 'i32'] })] }), { n: 6 }],
  mixer: [15, define({ volume: [1, 'f32'], pan: [2, 'f32'], send: [3, 'f32', { n: 3 }] }), { n: 3 }],
  layout: [17, 'i32'], old: [18, ZONES, { n: 5 }], swing: [19, 'i32'], ownSwing: [20, 'i32', { n: 3 }],
  program: [21, define({ name: [1, 32], engine: [2, 'i32', { opt: true }] }), { n: 8 }], pack: [22, 32, { opt: true }],
  root: [23, 'i32'], scale: [24, 'i32'], fx: [25, define({ send: [1, 'f32', { n: 3 }] }), { n: 3 }], zones: [26, ZONES],
});
export const STEPS = 64, ROWS = 8, PADS = 12;
export const SEQ = define({
  head: [1, define({ mode: [1, 'i32'], arp: [2, define({ order: [1, 'i32'], range: [2, 'i32'] })], swing: [4, 'i32'], human: [5, 'i32'], gate: [6, 'i32'], rate: [7, 'i32'] })],
  seq: [2, define({ count: [1, 'i32'], step: [2, define({ base: [1, 'i32'], notes: [2, 'b16'], length: [3, 'i32'], velocity: [4, 'i32'], shift: [5, 'i32'] }), { n: STEPS }], root: [3, 'i32'], scale: [4, 'i32'] })],
  groove: [3, define({ count: [1, 'i32'], row: [2, define({ rest: [1, 'i32'], velocity: [2, 'i32'], shift: [3, 'i32'] }), { n: ROWS }] })],
});
const SCALE = define({ root: [1, 'i32'], mask: [2, 'b8'] });
export const PACK = define({ name: [1, 257], base: [2, SCALE], chord: [3, define({ notes: [1, 'b16'], base: [2, 'i32'], scale: [3, SCALE] }), { n: PADS }], count: [4, 'i32', { opt: true }] });
export const GLOBALS = define({
  sensitivity: [1, 'i32'], unused: [3, 'i32'], volume: [5, 'f32'], layout: [7, 'i32'], idle: [8, 'i32', { opt: true }], bend: [9, 'i32', { opt: true }], bendSpeed: [10, 'i32', { opt: true }], touch: [11, 'i32', { opt: true }],
  midi: [12, define({ clockIn: [1, 'i32'], transport: [2, 'i32'], clockOut: [3, 'i32'], wait: [4, 'i32'], synth: [5, define({ local: [1, 'i32'], port: [2, 'i32'] }), { n: 3 }] })],
  dim: [13, 'i32'], coloured: [14, 'i32'], colour: [15, 'i32', { n: 3 }], touchType: [16, 'i32', { opt: true }], order: [17, 33, { n: 60 }],
});
export { valueAt, setAt, isThere };

// ------------------------------------------------------------------ notes: 128 bits, bit 64 is the base note
const FIRST = 64, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const notesOf = (bits, base) => { const o = []; for (let i = 0; i < 128; i++) if (bits[i >> 3] >> (i & 7) & 1) o.push(base + i - FIRST); return o; };
export const bitsOf = (notes, base) => { const b = new Uint8Array(16); for (const n of notes) { const i = n - base + FIRST; if (i >= 0 && i < 128) b[i >> 3] |= 1 << (i & 7); } return b; };
const classes = (list) => list.reduce((m, n) => m | 1 << (((n % 12) + 12) % 12), 0), KNOWN = CHORDS.map(([, l]) => classes(l));
/** The chord as the unit names it: by the notes above the base, whatever their octave; -1 when it has no name. */
export const chordOf = (bits, base) => KNOWN.indexOf(classes(notesOf(bits, base).map((n) => n - base)));
export const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTE[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
export const chordText = (bits, base) => { const k = chordOf(bits, base); return k >= 0 ? CHORDS[k][0] : notesOf(bits, base).map(noteName).join(' '); };
const count12 = (m) => { let n = 0; for (let i = 0; i < 12; i++) n += m >> i & 1; return n; };

// ------------------------------------------------------------------ start values, and what the unit does with values it does not know
export const RATES = [[384, '1'], [288, '1/2 D'], [256, '1 T'], [192, '1/2'], [144, '1/4 D'], [128, '1/2 T'], [96, '1/4'], [72, '1/8 D'], [64, '1/4 T'], [48, '1/8'], [36, '1/16 D'], [32, '1/8 T'], [24, '1/16'], [18, '1/32 D'], [16, '1/16 T'], [12, '1/32'], [9, '1/64 D'], [8, '1/32 T'], [6, '1/64']];
export const ORDER = 60, OFF = -120, EFFECT_IDS = [1002, 1000, 1001], SWING_GLOBAL = 24;
const S = SETTINGS.at, put = (R) => (d, v, ...p) => setAt(d, R.at(...p), v);
export function initSettings(name = 'Init scene') {
  const d = new Uint8Array(SETTINGS.size), p = put(SETTINGS); p(d, name, 'name'); p(d, 120, 'tempo'); p(d, 50, 'swing'); p(d, 'Unnamed', 'pack'); p(d, SCALES[1][1], 'scale');
  for (let k = 0; k < 6; k++) { p(d, k < 3 ? 4 : EFFECT_IDS[k - 3], 'slot', k, 'engine'); p(d, k === 2 ? 4 : 1, 'slot', k, 'voices'); p(d, 0, 'slot', k, 'pads', 'mapping'); p(d, 60, 'slot', k, 'pads', 'base'); if (k < 3) p(d, 'Init', 'slot', k, 'name'); }
  for (let k = 0; k < 3; k++) { p(d, SWING_GLOBAL, 'ownSwing', k); for (let j = 0; j < 3; j++) { p(d, OFF, 'mixer', k, 'send', j); p(d, OFF, 'fx', k, 'send', j); } }
  for (let j = 0; j < 6; j++) for (let k = 0; k < 3; k++) { const at = j < 5 ? ['old', j, 'zone', k] : ['zones', 'zone', k]; p(d, 24 + 12 * k, ...at, 'base'); p(d, bitsOf([60, 64, 67], 60), ...at, 'notes'); }
  return d;
}
export function initSeq() {
  const d = new Uint8Array(SEQ.size), p = put(SEQ); p(d, 1, 'head', 'arp', 'range'); p(d, 50, 'head', 'swing'); p(d, 75, 'head', 'gate'); p(d, 24, 'head', 'rate'); p(d, 0, 'seq', 'count'); p(d, 60, 'seq', 'root'); p(d, 0xfff, 'seq', 'scale'); setGroove(d, 0);
  return d;
}
/** A step the unit adds: a length of nearly a 16th, velocity 100. */
export const NEW_STEP = { length: 23, velocity: 100, shift: 0 };
export function setGroove(d, k, base = 0) {
  const rows = GROOVES[k]; if (!rows) return; setAt(d, SEQ.at('groove', 'count'), rows.length, base);
  for (let i = 0; i < ROWS; i++) { const [v, t, r] = rows[i] ?? [0, 0, 0]; setAt(d, SEQ.at('groove', 'row', i, 'velocity'), v, base); setAt(d, SEQ.at('groove', 'row', i, 'shift'), t, base); setAt(d, SEQ.at('groove', 'row', i, 'rest'), r, base); }
}
export const grooveOf = (d, base = 0) => GROOVES.findIndex((rows) => rows.length === valueAt(d, SEQ.at('groove', 'count'), base) && rows.every((r, i) => ['velocity', 'shift', 'rest'].every((f, j) => valueAt(d, SEQ.at('groove', 'row', i, f), base) === r[j])));
export function initPack() {
  const d = new Uint8Array(PACK.size), p = put(PACK), mask = (m) => Uint8Array.of(m & 255, m >> 8, 0, 0, 0, 0, 0, 0); p(d, 'Init', 'name'); p(d, 0, 'base', 'root'); p(d, mask(SCALES[2][1]), 'base', 'mask'); p(d, PADS, 'count');
  const START = [[48, 5], [50, 4], [52, 4], [53, 5], [55, 5], [57, 4], [59, 6], [60, 10], [62, 11], [64, 11], [65, 10], [67, 12]];
  START.forEach(([b, k], i) => { p(d, b, 'chord', i, 'base'); p(d, bitsOf(CHORDS[k][1], 0), 'chord', i, 'notes'); p(d, 0, 'chord', i, 'scale', 'root'); p(d, mask(SCALES[2][1]), 'chord', i, 'scale', 'mask'); });
  return d;
}
export function initGlobals() {
  const d = new Uint8Array(GLOBALS.size), p = put(GLOBALS);
  for (const [k, v] of Object.entries({ sensitivity: 2, unused: 1, idle: 1, bend: 2, bendSpeed: 7, touch: 2, dim: 0, coloured: 1, touchType: 1 })) p(d, v, k);
  p(d, 0, 'midi', 'clockIn'); for (let k = 0; k < 3; k++) { p(d, 1, 'midi', 'synth', k, 'local'); p(d, k, 'midi', 'synth', k, 'port'); p(d, k, 'colour', k); }
  return d;
}
// ------------------------------------------------------------------ the files
/** A settings file; older ones hold the pads in another place, from where the unit takes them. */
export function readSettings(b) {
  const d = SETTINGS.read(b); if (!d) return null;
  const z = S('zones'); if (!isThere(d, z)) setAt(d, z, valueAt(d, S('old', valueAt(d, S('layout')) === 1 ? 1 : 0)));
  const t = valueAt(d, S('tempo')); if (!(t >= 10 && t <= 400)) setAt(d, S('tempo'), 120);
  return d;
}
/** A sequence; the unit leaves whatever was in its memory in the steps after the last: here they are empty. */
export function readSeq(b) {
  const d = SEQ.read(b); if (!d) return null; const at = SEQ.at, get = (...p) => valueAt(d, at(...p)), set = (v, ...p) => setAt(d, at(...p), v);
  for (const x of ['head', 'seq', 'groove']) d[at(x).flags[0]] = 1; d[at('head', 'arp').flags[1]] = 1;
  if (![0, 1, 2].includes(get('head', 'mode'))) set(0, 'head', 'mode');
  set(clamp(get('head', 'arp', 'range'), 1, 8), 'head', 'arp', 'range');
  const n = clamp(get('seq', 'count'), 0, STEPS), blank = at('seq', 'step', 0).size; set(n, 'seq', 'count'); for (let i = n; i < STEPS; i++) set(new Uint8Array(blank), 'seq', 'step', i);
  if (get('groove', 'count') < 1) setGroove(d, 0);
  const r = Math.min(ROWS, get('groove', 'count')), row = at('groove', 'row', 0).size; set(r, 'groove', 'count'); for (let i = r; i < ROWS; i++) set(new Uint8Array(row), 'groove', 'row', i);
  return d;
}
export const writeSeq = (d) => SEQ.write(readSeq(SEQ.write(d))); // the steps after the last are empty
export function readPack(b) {
  const d = PACK.read(b); if (!d) return null; if (!isThere(d, PACK.at('count'))) setAt(d, PACK.at('count'), PADS);
  return packProblem(d) ? null : d;
}
/** The file for a chord pack: the chords after the last are empty. */
export function writePack(d) {
  const o = Uint8Array.from(d), at = PACK.at; for (let i = valueAt(o, at('count')); i < PADS; i++) { const c = at('chord', i), [f] = at('chord', i, 'scale').flags, has = o[f]; o.fill(0, c.at, c.at + c.size); o[f] = has; }
  return PACK.write(o);
}
/** Why the unit would refuse the chord pack, or null. */
export function packProblem(d) {
  const get = (...p) => valueAt(d, PACK.at(...p)), mask = (...p) => { const m = get(...p); return m[0] | (m[1] & 15) << 8; }, n = get('count'), many = (i) => count12(mask('chord', i, 'scale', 'mask'));
  if (n < 1 || n > PADS) return 'A chord pack needs at least one chord.'; if (!count12(mask('base', 'mask'))) return 'The scale of the pack has no notes.';
  for (let i = 0; i < n; i++) {
    if (!notesOf(get('chord', i, 'notes'), 0).length) return `Chord ${i + 1} is empty.`;
    if (many(i) !== many(0)) return `The scales of the chords must all have the same number of notes: chord 1 has ${many(0)}, chord ${i + 1} has ${many(i)}.`;
  }
  return null;
}
export function readGlobals(b) {
  const d = GLOBALS.read(b); if (!d) return null; const s = initGlobals();
  for (const k of ['idle', 'bend', 'bendSpeed', 'touch', 'midi', 'touchType']) if (!isThere(d, GLOBALS.at(k))) setAt(d, GLOBALS.at(k), valueAt(s, GLOBALS.at(k)));
  return d;
}
export const engineName = (id) => ENGINES.find((e) => e.id === id)?.name ?? '';
