// The 3rd Wave's program files (.pro, and the values in a .pgdata) as programs for the editor. The files name nothing: which value is
// which setting comes from the MIDI specification's order and the maker's own 1505 factory programs read together, value for value
// (docs/devices/groove-3rdwave.md, "Program files"). What stays unclear keeps the starting value and is named in NOTES.
//
// Values: ints a part, floats a part, single ints, events; then 4 x ints, 4 x floats, the single ints, the events (6 values each).

import * as X from './groove-3rdwave-codec.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const run = (from, count, to, map) => Array.from({ length: count }, (_, i) => [from + i, to + i, map]);
const span = (lo, hi) => (x) => ((x - lo) / (hi - lo)) * 127;
const add = (n) => (x) => x + n;
const times = (n, plus = 0) => (x) => x * n + plus;
const TWO = times(127, 127), ONE = times(127), BYTE = times(255);
/** Effect types as the files number them -> [effect 1, effect 2] as MIDI does; null: not there. 7 and 8 by elimination, see NOTES. */
const EFFECTS = [[0, 0], [1, 1], [3, 4], [4, 5], [6, 7], [7, 8], [8, 9], [null, 10], [null, 12], [null, 11], [2, 2], [5, 6], [null, 3]];
const QUANT = new Map([[0, 0], [2, 1], [4, 2], [7, 3], [10, 4], [12, 5], [13, 6]]);
/** A wavetable number of a file as MIDI gives it. */
export function waveOf(n) {
  const [type, i] = n >= 4000 ? [X.S, n - 4000] : n >= 2000 ? [X.U, n - 1993] : n >= 1000 ? [X.P, n - 966] : n >= 41 ? [X.A, n - 41] : n >= 34 ? [X.U, n - 34] : [X.P, n];
  return (type << 7) | clamp(i, 0, X.LIMITS[type] - 1);
}
/** [place in a part's ints, setting, how] */
const INTS = [
  ...run(0, 3, 102, waveOf), ...run(3, 3, 105), ...run(6, 3, 108), ...run(10, 2, 111), ...run(17, 4, 113), ...run(21, 4, 117), ...run(25, 4, 121), ...run(29, 4, 125), ...run(33, 5, 129, add(127)), ...run(42, 18, 134), ...run(60, 3, 152), ...run(63, 3, 155, (x) => Math.max(1, x)),
  [66, 158], [67, 159], [68, 160], ...run(69, 4, 161), ...run(73, 4, 165, add(4)), ...run(77, 4, 169), ...run(81, 4, 173), ...run(85, 4, 177, (x) => (x ? 1 : 0)), ...run(97, 16, 181), ...run(113, 16, 197), ...run(129, 4, 213), ...run(133, 2, 217), ...run(135, 3, 219),
  [139, 222], [140, 223], [141, 224], [142, 225], ...run(144, 4, 226), ...run(148, 4, 230), [152, 70], [153, 71], [154, 72], [155, 73], ...run(156, 3, 234), ...run(159, 3, 237), [162, 240], [163, 241], [164, 242], ...run(167, 3, 244), [171, 395], [172, 248], ...run(173, 3, 413),
];
const FLOATS = [
  ...run(0, 3, 249, add(64)), ...run(3, 3, 252, times(100, 50)), ...run(6, 3, 255, ONE), ...run(10, 3, 258, ONE), ...run(13, 3, 261, ONE), [17, 264, ONE], ...run(26, 18, 265), [44, 283, span(-0.338, 0.405)], [45, 284, span(-0.702, 0.267121)], [46, 285, span(0, 1.20625)], ...run(47, 3, 286, ONE), [50, 289, span(0, 2)],
  ...run(51, 2, 290, ONE), ...run(54, 4, 292, ONE), ...run(60, 16, 296, TWO), ...run(76, 4, 312, TWO), ...run(82, 3, 316, TWO), ...run(86, 4, 319, TWO), [90, 323, ONE], ...run(91, 3, 324, BYTE), [94, 327, ONE], ...run(95, 3, 328, BYTE), ...run(98, 4, 331, ONE),
  [103, 335, ONE], [104, 336, ONE], ...run(105, 3, 337, ONE), [109, 340, ONE], [111, 341, ONE], [112, 342, ONE], [113, 343, ONE], [114, 344, ONE], ...run(117, 3, 345, BYTE), ...run(120, 3, 348, BYTE), [124, 352, ONE], [125, 353, times(100, 50)],
];
const SINGLES = [
  ...run(12, 4, 51), [18, 55], [19, 56], [20, 57], ...run(21, 3, 58), ...run(24, 4, 61), [33, 460, (x) => QUANT.get(x) ?? 6], [34, 76, add(50)], ...run(37, 4, 65), [47, 77], ...run(48, 24, 78), [72, 41], ...run(84, 4, 365), [88, 369], [89, 370], ...run(90, 24, 371),
  ...run(120, 4, 397), ...run(124, 4, 401), ...run(128, 4, 405), ...run(132, 4, 409), ...run(136, 4, 416), [143, 424], [144, 425], [145, 426], [146, 427], [147, 428], ...run(148, 4, 429),
];
/** The largest value of a setting with fewer than the usual steps. */
const TOP = new Map([[160, 1], [342, 216], [460, 6], ...[129, 130, 131, 132, 133].map((n) => [n, 254]), ...Array.from({ length: 27 }, (_, i) => [296 + i, 254]), ...[161, 162, 163, 164, 324, 325, 326, 328, 329, 330, 344, 345, 346, 347, 348, 349, 350].map((n) => [n, 255]), ...Array.from({ length: 24 }, (_, i) => [371 + i, 16383]), ...[102, 103, 104].map((n) => [n, 1023])]);
export const NOTES = 'Read from the program file. Not found in it, so at their starting values: bend range and its destination, velocity strength, pressure curve, compressor, state-variable filter velocity mode, upper wavetable, MPE. The sequences are not converted. Room and plate reverb may be exchanged.';

/** Values of a file: {data: the program, notes: [what did not fit]}, or null when the layout is not one that is known. */
export function programOf(values, name, isWords = false) {
  const [ints, floats, singles, events] = values;
  if (values.length !== 4 + 4 * (ints + floats) + singles + 6 * events || ints < 173 || floats < 126 || singles < 73) return null;
  const at = 4 + 4 * ints, one = at + 4 * floats;
  const f32 = new DataView(new ArrayBuffer(4));
  const float = isWords ? (x) => { f32.setInt32(0, x); return f32.getFloat32(0); } : (x) => x;
  const set = new Map(), notes = [];
  const keep = (part, n, v) => { if (Number.isFinite(v)) set.set(part * 512 + n, clamp(v, 0, TOP.get(n) ?? 127)); };
  for (let p = 0; p < X.PARTS; p++) {
    for (const [i, n, how] of INTS) if (i < ints) { const v = values[4 + p * ints + i]; keep(p, n, how ? how(v) : v); }
    for (const [i, n, how] of FLOATS) { const v = float(values[at + p * floats + i]); keep(p, n, how ? how(v) : v); }
    [227, 231].forEach((n, k) => {
      const type = EFFECTS[values[4 + p * ints + (k ? 149 : 145)]]?.[k];
      if (type === undefined || type === null) { notes.push(`Part ${p + 1}: effect ${k + 1} is one MIDI does not offer there; left off.`); keep(p, n, 0); } else keep(p, n, type);
    });
  }
  for (const [i, n, how] of SINGLES) if (i < singles) keep(0, n, how ? how(values[one + i]) : values[one + i]);
  const bpm = float(values[at + 53]);
  const d = X.build((n, p) => (n === 468 ? clamp(10 * bpm, 200, 2400) : set.get((X.isPart(n) ? p : 0) * 512 + n) ?? X.initial(n)));
  X.setName(d, String(name ?? '').slice(0, X.NAME));
  if (events) notes.push(`Its sequences (${events} events) stay in the file.`);
  return { data: d, notes };
}
