// Haken Audio EaganMatrix: the settings of the preset page. One formula, one point of the matrix and one property set show at a time.
import { noteName, parseNoteName } from '../../core/music.js';
import * as D from './haken-continuum-data.js';
import { AT, FORMULAS, ROWS, COLS, POINTS, MACROS, range, formAt, cellAt, macroName, textOf, putText, TEXT, TUNING } from './haken-continuum-model.js';

const num = (t) => { const m = /-?\d*\.?\d+/.exec(String(t).replace('−', '-').replace(',', '.')); return m ? Number(m[0]) : null; }, clampTo = (lo, hi, v) => (v === null ? null : Math.max(lo, Math.min(hi, Math.round(v))));
const note = { format: noteName, parse: (t) => { const n = parseNoteName(t); return Number.isFinite(n) ? n : num(t); }, control: 'number' }, signed64 = { format: (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), parse: (t) => clampTo(0, 127, num(t) === null ? null : num(t) + 64) };
const pick = (options, more = {}) => ({ options, control: options === D.YESNO ? 'switch' : 'list', ...more }), level = { min: 0, max: 127, control: 'knob' }, sw = pick(D.YESNO);

// ---------------------------------------------------------------- the texts of a preset: control names, kinds, author
const KEYS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'C', 'A'];
/** {i: 'Body_One_Two', …, C: 'WI_RS', A: 'author', rest}: what stands behind each key. */
export function textParts(d) { const t = textOf(d, AT.TEXT, TEXT), at = [...t.matchAll(/(^|[\s])(i{1,3}|iv|v|vi|C|A)=/g)].map((m) => ({ key: m[2], from: m.index + m[1].length, to: m.index + m[0].length })), out = {}; at.forEach((x, i) => { out[x.key] ??= t.slice(x.to, at[i + 1]?.from ?? t.length).trim(); }); return out; }
export function putTextPart(d, key, v) { const parts = { ...textParts(d), [key]: String(v).replace(/[=\n]/g, ' ').trim() }, line = KEYS.slice(0, 6).filter((k) => parts[k]).map((k) => `${k}=${parts[k]}`).join(' '); return putText(d, [line, ...['C', 'A'].filter((k) => parts[k]).map((k) => `${k}=${parts[k]}`)].filter(Boolean).join('\n'), AT.TEXT, TEXT); }
/** The name that a preset gives its control i to vi: "Body_One_Two" is Body, from One to Two. */
export const controlName = (d, i) => { const t = i < 6 ? textParts(d)[KEYS[i]] : ''; return t ? `${macroName(i)} ${t.split(/[_\s]/)[0].slice(0, 16)}` : macroName(i); };
const controlHelp = (d, i) => { const [, a, b] = (textParts(d)[KEYS[i]] || '').split('_'); return a && b ? `From ${a} to ${b}` : undefined; };

// ---------------------------------------------------------------- names of the matrix
export const rowName = (d, r) => { const m = (id) => d[AT.MAT + id]; if (r > 0 && r < 6) return `${r}: ${D.SOURCE[m(71 + r)]?.[0] ?? D.ROW_NAMES[r]}`; if (r === 9 || r === 10) return (D.ROWS_1[m(106)] ?? D.ROWS_1[0])[r - 9]; if (r === 11 || r === 12) return (D.ROWS_2[m(107)] ?? D.ROWS_2[0])[r - 11]; return D.ROW_NAMES[r] ?? ''; };
export const bankOf = (d, b) => (b === 2 ? D.BANK_C[d[AT.MAT + 93]] : D.BANK[d[AT.MAT + 91 + b]]), propertiesOf = (d, b, which) => (b < 2 && bankOf(d, b)?.properties === which);
export const bankName = (b) => `Bank ${'ABC'[b]}`;
export function columnName(d, c) {
  if (c < 2) return `Master ${'LR'[c]}`; if (c < 8) return D.MASTER_COLUMN[d[AT.MAT + 25 + c]]?.[1] ?? `Master ${c - 1}`; if (c < 11) return ['Dry mix', 'Dry L', 'Dry R'][c - 8]; if (c === 11) return '';
  if (c < 27) { const i = Math.trunc((c - 12) / 3), s = D.SOURCE[d[AT.MAT + 72 + i]]; return `${i + 1}: ${s ? s[1][(c - 12) % 3] : '-'}`; }
  if (c < 51) { const b = Math.trunc((c - 27) / 8), i = (c - 27) % 8, k = bankOf(d, b); let t = k?.columns[i] ?? '-'; if (typeof t === 'number') t = k.properties === 'modes' ? D.MODE_PROPERTY[d[AT.BIQ + 24 * b + 15 + t]] : D.KINETIC_PROPERTY[d[AT.KIN + 24 * b + 8 + t]]; return `${'ABC'[b]}: ${t ?? '-'}`; }
  return `Shape ${Math.trunc((c - 51) / 2) + 1}: ${c % 2 ? (d[AT.MAT + 100 + Math.trunc((c - 51) / 2)] === 2 ? 'Phase' : 'Rate') : d[AT.MAT + 100 + Math.trunc((c - 52) / 2)] === 3 ? 'Rate b' : 'Trigger'}`;
}
export const COLUMN_NUMBERS = range(COLS).filter((c) => c !== 11);
/** What a point of the matrix holds, in words. */
export const pointText = (d, r, c) => { const at = cellAt(r, c), v = d[at] & 63; return `${v === 49 ? ((d[at + 1] * 100 + d[at + 2]) / 10000).toFixed(d[at + 2] ? 4 : 2) : D.POINT.find(([x]) => x === v)?.[1] ?? '?'}${d[at] & 64 ? ' (muted)' : ''}`; };
/** Where a formula is used: "Osc / filter 1 to Master L". */
export const usesOf = (d, f) => { const out = []; for (const c of COLUMN_NUMBERS) for (const r of range(ROWS)) if ((d[cellAt(r, c)] & 63) === f) out.push(`${rowName(d, r)} to ${columnName(d, c)}`); return out; };

// ---------------------------------------------------------------- builders
const out = [], add = (section, group, key, label, how, more) => { const p = { section, group, key, label, ...how, ...more }; out.push(p); return p; };
const mat = (section, group, id, label, more = {}) => add(section, group, `m${id}`, label, { offset: AT.MAT + id, mat: id }, more), ctl = (section, group, n, label, more = {}) => add(section, group, `c${n}`, label, { offset: AT.CC + n, cc: n }, { ...level, ...more }), part = (section, group, at, label, more = {}) => add(section, group, `b${at}`, label, { offset: at, part: at }, { ...level, ...more });
const here = (d) => Math.max(1, Math.min(FORMULAS, d[AT.FSEL])), noRandom = { noRandom: true, generator: false };

// Play: the controls
for (const i of range(MACROS)) {
  const lo = i < 6 ? 0 : -8192, max = i < 6 ? 16256 : 8191;
  add('play', i < 6 ? 'Controls' : i < 30 ? 'Controls m7 to m30' : i < 48 ? 'Controls m31 to m48' : 'Controls m49 to m90', `x${i}`, macroName(i), { macro: i, get: (d) => (d[AT.HI + i] << 7 | d[AT.LO + i]) + lo, set: (d, v) => { const w = Math.max(0, Math.min(16383, v - lo)); d[AT.HI + i] = w >> 7; d[AT.LO + i] = w & 127; } },
    { min: lo, max, control: 'knob', format: (v) => (i < 6 ? v / 16256 : v / 8192).toFixed(3), parse: (t) => { const n = num(t); return n === null ? null : clampTo(lo, max, n * (i < 6 ? 16256 : 8192)); }, ...(i < 6 ? { dynamic: (d) => ({ label: controlName(d, i), help: controlHelp(d, i) }) } : {}) });
}

// Matrix
const point = (d) => cellAt(d[AT.RSEL] % ROWS, d[AT.CSEL] % COLS);
add('matrix', 'Matrix', 'row', 'Row', { offset: AT.RSEL, look: true }, pick(range(ROWS).map((r) => [r, D.ROW_NAMES[r]]), { ...noRandom, dynamic: (d) => ({ options: range(ROWS).map((r) => [r, rowName(d, r)]) }) }));
add('matrix', 'Matrix', 'col', 'Column', { offset: AT.CSEL, look: true }, pick(COLUMN_NUMBERS.map((c) => [c, String(c)]), { ...noRandom, dynamic: (d) => ({ options: COLUMN_NUMBERS.map((c) => [c, columnName(d, c)]) }) }));
add('matrix', 'Matrix', 'val', 'Multiply by', { cell: true, get: (d) => d[point(d)] & 63, set: (d, v) => { const at = point(d); d[at] = v ? v | (d[at] & 64) : 0; if (v !== 49) d[at + 1] = d[at + 2] = 0; else if (!d[at + 1] && !d[at + 2]) d[at + 1] = 50; } }, pick(D.POINT, noRandom));
add('matrix', 'Matrix', 'frac', 'Fraction', { cell: true, get: (d) => d[point(d) + 1] * 100 + d[point(d) + 2], set: (d, v) => { const at = point(d); if ((d[at] & 63) !== 49) return; d[at + 1] = Math.trunc(v / 100); d[at + 2] = v % 100; } }, { min: 0, max: 9999, control: 'number', ...noRandom, format: (v) => (v / 10000).toFixed(4), parse: (t) => clampTo(1, 9999, num(t) === null ? null : num(t) * 10000), dynamic: (d) => ({ hidden: (d[point(d)] & 63) !== 49 }) });
add('matrix', 'Matrix', 'mute', 'Mute', { cell: true, get: (d) => d[point(d)] >> 6 & 1, set: (d, v) => { const at = point(d); if (d[at] & 63) d[at] = (d[at] & 63) | (v ? 64 : 0); } }, pick(D.YESNO, { control: 'switch', ...noRandom, help: 'The point stays, but it does nothing', dynamic: (d) => ({ hidden: !(d[point(d)] & 63) }) }));

// Formulas
const F = 'formula', form = (group, id, label, more = {}) => add(F, group, `f${id}`, label, { form: id, get: (d) => d[formAt(here(d), id)], set: (d, v) => { d[formAt(here(d), id)] = v; } }, more), at = (d, id) => d[formAt(here(d), id)];
/** A value with its sign in a setting of its own: -1.00 to 1.00. */
const slider = (group, id, sign, label, max = 100, more = {}) => add(F, group, `f${id}`, label, { form: id, sign, get: (d) => (at(d, sign) ? -1 : 1) * at(d, id), set: (d, v) => { d[formAt(here(d), sign)] = +(v < 0); d[formAt(here(d), id)] = Math.abs(v); } }, { min: -100, max, control: 'knob', format: (v) => (v / 100).toFixed(2), parse: (t) => clampTo(-100, max, num(t) === null ? null : num(t) * 100), ...more });
const twelfth = { min: 0, max: 12, control: 'number' }, hide = (test) => ({ dynamic: (d) => ({ hidden: !test(d) }) }), shaped = (d) => { const v = at(d, 40); return v > 1 && v < 12; };
add(F, 'Formula', 'fsel', 'Formula', { offset: AT.FSEL, look: true }, pick(D.FORMULA.map((t, i) => [i + 1, t]), noRandom)); form('Formula', 38, 'Combine', pick(D.OPERATOR)); form('Formula', 48, 'Smoothing', { min: 0, max: 127, control: 'knob', help: 'Interpolation: how fast the value goes to a new one. 0: at once' }); form('Formula', 63, 'Persistence', { min: 0, max: 127, control: 'knob', help: 'The value falls more slowly' }); form('Formula', 96, 'Reluctance', { min: 0, max: 127, control: 'knob', help: 'The value rises more slowly' });
const W = 'W: constant, gate or shape', X = 'X: left to right', Y = 'Y: front to back', Z = 'Z: pressure';
form(W, 40, 'Source', pick(D.W_SOURCE)); form(W, 50, 'Shape', pick(D.SHAPE, { dynamic: (d) => (at(d, 40) === 12 ? { label: 'Tap', options: D.TAP } : at(d, 40) === 13 ? { label: 'Row', options: range(ROWS).map((r) => [r, rowName(d, r)]) } : { hidden: !shaped(d) }) })); form(W, 117, 'Phase', pick(D.PHASE, hide(shaped)));
slider(W, 42, 13, 'Height', 127); form(W, 41, 'Times', pick(D.TIMES)); form(W, 66, 'Scale', pick(D.W_SCALE)); form(W, 67, 'Scale control', pick(D.MACRO_INDEX, hide((d) => [1, 2].includes(at(d, 66))))); form(W, 118, 'Lowest note', { min: 0, max: 127, ...note, keyRange: false, help: 'Outside its notes W is 0' }); form(W, 119, 'Highest note', { min: 0, max: 127, ...note, keyRange: false, format: (v) => (v ? noteName(v) : 'Off'), parse: (t) => (/off/i.test(t) ? 0 : note.parse(t)) }); form(W, 125, 'Notes: start pitch only', sw); form(W, 124, 'Notes: every octave', sw);
form(X, 85, 'Curve', pick(D.X_CURVE)); form(X, 4, 'Follows', pick(D.X_MODE)); slider(X, 45, 15, 'Below'); slider(X, 46, 17, 'Above'); form(X, 1, 'Times', pick(D.TIMES)); form(X, 44, 'Zero at', { min: 0, max: 127, ...note, ...hide((d) => at(d, 85) < 2) }); form(X, 43, 'Curve from', { ...twelfth, max: 14, ...hide((d) => at(d, 85) > 1) }); form(X, 49, 'Curve to', { ...twelfth, ...hide((d) => at(d, 85) > 1) }); form(X, 112, 'Quantize', { min: 0, max: 127, control: 'number', format: (v) => (v ? `${v} half steps` : 'Off') }); form(X, 27, 'Control', pick(D.MACRO_PICK));
for (const [g, a, b, na, nb, from, to, curve, mode, modes, times, macro] of [[Y, 51, 52, 19, 21, 53, 54, 55, 5, D.Y_MODE, 2, 28], [Z, 58, 59, 23, 25, 60, 61, 62, 6, D.Z_MODE, 3, 29]]) { form(g, curve, 'Curve', pick(D.YZ_CURVE)); form(g, mode, 'Follows', pick(modes)); slider(g, a, na, 'Lowest'); slider(g, b, nb, 'Highest'); form(g, times, 'Times', pick(D.TIMES)); form(g, from, 'Curve from', twelfth); form(g, to, 'Curve to', twelfth); form(g, macro, 'Control', pick(D.MACRO_PICK)); }
const THEN = 'Then';
form(THEN, 7, 'Applies to', pick(D.DOMAIN)); form(THEN, 56, 'Step 1', pick(D.STEP, { stepName: false })); form(THEN, 57, 'by', pick(D.STEP_VALUE)); form(THEN, 8, 'Look up in', pick(D.LOOKUP)); form(THEN, 100, 'Second step', pick(D.STEP)); form(THEN, 101, 'by the value', pick(D.STEP_VALUE)); form(THEN, 11, 'Touch area / all fingers', pick(D.YESNO, { help: 'Needed in the columns of the master' })); form(THEN, 10, 'kHz to note numbers', sw); form(THEN, 9, 'Limit the column', sw);
const BL = 'Blend with the second values', blends = (d) => at(d, 39) > 0;
form(BL, 39, 'Blend', pick(D.BLEND)); form(BL, 68, 'By', pick(D.MACRO_INDEX, { dynamic: (d) => (at(d, 39) === 2 ? { options: [[0, 'None'], ...D.FORMULA.map((t, i) => [i + 1, t])] } : { hidden: at(d, 39) !== 3 }) })); form(BL, 12, 'Curve', pick(D.YZ_CURVE, hide(blends))); form(BL, 121, 'Curve from', { ...twelfth, ...hide(blends) }); form(BL, 123, 'Curve to', { ...twelfth, ...hide(blends) });
for (const [id, sign, label, max] of [[73, 14, 'W height', 127], [75, 16, 'X below'], [76, 18, 'X above'], [77, 20, 'Y lowest'], [78, 22, 'Y highest'], [79, 24, 'Z lowest'], [80, 26, 'Z highest']]) slider(BL, id, sign, label, max ?? 100, hide(blends));
for (const [id, label] of [[82, 'Smoothing'], [81, 'Persistence'], [97, 'Reluctance']]) form(BL, id, label, { min: 0, max: 127, control: 'knob', ...hide(blends) });

// Sources
for (const i of range(5)) { const g = `Oscillator / filter ${i + 1}`, type = (d) => D.SOURCE[d[AT.MAT + 72 + i]]; mat('source', g, 72 + i, 'Type', pick(D.SOURCE_TYPES)); mat('source', g, 77 + i, 'Kind', pick(D.SOURCE[5][2], { dynamic: (d) => (type(d)?.[2] ? { label: D.isFilter(d[AT.MAT + 72 + i]) && d[AT.MAT + 72 + i] !== 19 ? 'Filters in a row' : 'Kind', options: type(d)[2] } : { hidden: true }) })); mat('source', g, 82 + i, 'Follows audio', pick(D.YESNO, { help: 'The filter follows changes of its columns at each sample', ...hide((d) => D.isFilter(d[AT.MAT + 72 + i])) })); }
for (const i of range(5)) mat('source', 'Shape generators', 100 + i, `Shape generator ${i + 1}`, pick(D.SHAPE_MODE)); mat('source', 'Rows of the matrix', 106, 'Audio in rows', pick(D.ROW_TYPE_1)); mat('source', 'Rows of the matrix', 107, 'Submix rows', pick(D.ROW_TYPE_2));

// Banks
for (const b of range(3)) {
  const g = bankName(b), k = (d) => bankOf(d, b), twin = b ? 1 : 0; mat('bank', g, 91 + b, 'Type', pick(Object.entries(b === 2 ? D.BANK_C : D.BANK).filter(([n]) => b || n !== '8').map(([n, x]) => [Number(n), x.name]).sort((x, y) => x[0] - y[0])));
  if (b === 2) { mat('bank', g, 105, 'Longest delay', pick(D.DELAY_TIME)); mat('bank', g, 108, 'No filter at a low rate', pick(D.YESNO, { help: 'A long delay with many voices works at a lower rate. Its filter is then left out' })); continue; }
  for (const [n, id] of [['cm1', 95 - twin], ['cm2', 97 - twin]]) mat('bank', g, id, n, pick(D.YESNO, { dynamic: (d) => { const m = k(d)?.[n] ?? (b === 1 && !k(d)?.[n] ? bankOf(d, 2)?.[n] : null); return m ? { label: m[0], options: m[1] } : { hidden: true }; } }));
  const both = (d) => [k(d), ...(b ? [bankOf(d, 2)] : [])]; mat('bank', g, 99 - twin, 'Wave', pick(D.WAVE, { dynamic: (d) => (both(d).some((x) => x?.wave) ? {} : k(d)?.limit ? { label: 'Limit', options: D.LIMIT, help: 'Keeps the resonances from growing too loud. The largest number that does not change the sound is best' } : { hidden: true }) }));
  mat('bank', g, 64 + twin, 'Sound set', pick(D.SPECTRAL_SET, { dynamic: (d) => (both(d).some((x) => x?.set) ? {} : k(d)?.additive ? { options: D.ADDITIVE_SET } : { hidden: true }) })); mat('bank', g, 70 + twin, 'Number of modes', pick(D.MODES, hide((d) => k(d)?.size)));
}
for (const b of range(2)) {
  const g = `${bankName(b)}: properties`, base = AT.BIQ + 24 * b, on = hide((d) => propertiesOf(d, b, 'modes')); D.MODE_PROPERTY.forEach((t, i) => { if (i) part('bank', g, base + i, t, on); }); for (const i of range(6)) part('bank', g, base + 18 + i, `Column ${i + 3}`, pick(D.MODE_PROPERTY.map((t, n) => [n, t]), on));
  const kb = AT.KIN + 24 * b, kin = hide((d) => propertiesOf(d, b, 'kinetic')); for (const i of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) part('bank', g, kb + i, D.KINETIC_PROPERTY[i], kin); part('bank', g, kb + 17, 'Spring, not linear', kin); part('bank', g, kb + 18, 'Viscosity, not linear', kin); part('bank', g, kb + 19, 'Step rate trim, note', { ...signed64, ...kin }); part('bank', g, kb + 20, 'Step rate trim, cents', { ...signed64, ...kin }); for (const i of range(4)) part('bank', g, kb + 13 + i, `Column ${i + 5}`, pick(D.KINETIC_PROPERTY.map((t, n) => [n, t]), kin));
}

// Graphs
export const GRAPHS = ['Main graph', 'Offset graph 1', 'Offset graph 2']; GRAPHS.forEach((g, n) => { for (const i of range(POINTS)) part('graph', g, AT.GRAPH + n * POINTS + i, `Point ${i + 1}`, { max: 96, ...(n ? { format: (v) => (v > 48 ? `+${v - 48}` : String(v - 48)), parse: (t) => clampTo(0, 96, num(t) === null ? null : num(t) + 48) } : {}) }); });

// Output
ctl('output', 'Level', 26, 'Pre level'); ctl('output', 'Level', 18, 'Post level'); ctl('output', 'Level', 19, 'Audio in level'); mat('output', 'Compressor / tanh', 16, 'Type', pick([[0, 'Compressor'], [1, 'Tanh']])); const comp = (n, a, t) => ctl('output', 'Compressor / tanh', n, a, { dynamic: (d) => (d[AT.MAT + 16] ? (t ? { label: t } : { hidden: true }) : {}) }); comp(90, 'Threshold', 'Drive'); comp(91, 'Attack', null); comp(92, 'Ratio', 'Makeup'); comp(93, 'Mix', 'Mix');
mat('output', 'Recirculator', 62, 'Type', pick(D.RECIRCULATOR)); mat('output', 'Recirculator', 15, 'Off', pick(D.YESNO, { help: 'On: the recirculator does not work' })); [20, 21, 22, 23, 95, 96].forEach((n, i) => ctl('output', 'Recirculator', n, `R${i + 1}`, { dynamic: (d) => { const t = D.RECIRC_NAMES[d[AT.MAT + 62]]?.[i]; return t ? { label: t } : { hidden: true }; } })); ctl('output', 'Recirculator', 24, 'Mix');
ctl('output', 'Tilt EQ', 83, 'Tilt', signed64); ctl('output', 'Tilt EQ', 84, 'Frequency', { format: (v) => { const f = 120 * 125 ** (v / 127); return f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} kHz`; } }); ctl('output', 'Tilt EQ', 85, 'Mix');
range(6).forEach((i) => mat('output', 'Free columns of the master', 27 + i, `Column ${i + 3} adds to`, pick(D.MASTER_COLUMN)));
['Convolution 1, before the recirculator', 'Convolution 2, after it'].forEach((g, i) => { part('output', g, AT.CONV + 2 * i, 'Index', { format: (v) => (v * 3 / 127).toFixed(2), help: 'From response 1 (0) to response 4 (3)' }); part('output', g, AT.CONV + 2 * i + 1, 'Mix'); });
for (const i of range(4)) { const g = `Response ${i + 1}`; part('output', g, AT.CONV + 4 + i, 'Response', pick(D.IMPULSE)); ['Length', 'Tune', 'Width', 'Left level', 'Right level'].forEach((t, n) => part('output', g, AT.CONV + 8 + 4 * n + i, t, n === 1 || n === 2 ? signed64 : {})); } part('output', 'Convolution 1, before the recirculator', AT.CONV + 28, 'Correct the phase', pick(D.YESNO, { help: 'For both convolutions' }));

// Playing
mat('keys', 'Voices', 39, 'Polyphony', { min: 1, max: 16, control: 'number' }); mat('keys', 'Voices', 11, 'More voices, if possible', sw); mat('keys', 'Voices', 5, 'Higher computation rate', pick(D.YESNO, { help: 'Fewer voices' })); mat('keys', 'Voices', 6, 'Voice priority', pick(D.PRIORITY)); mat('keys', 'Voices', 46, 'Mono function', pick(D.MONO)); mat('keys', 'Voices', 48, 'Mono interval', { min: 0, max: 96, control: 'number', format: (v) => (v ? `${v} half steps` : 'Off') }); ctl('keys', 'Voices', 9, 'Mono switch', pick([[0, 'Off'], [127, 'On']], { min: undefined, max: undefined }));
mat('keys', 'Pitch', 44, 'Middle C sounds', { min: 0, max: 127, ...note }); mat('keys', 'Pitch', 38, 'Octaves by front to back', sw); mat('keys', 'Pitch', 9, 'Reverse pitches', sw); ctl('keys', 'Pitch', 10, 'Fine tune', { min: 4, max: 124, format: (v) => `${v > 64 ? '+' : ''}${v - 64} cents`, parse: (t) => clampTo(4, 124, num(t) === null ? null : num(t) + 64) }); ctl('keys', 'Pitch', 65, 'Stretch');
ctl('keys', 'Rounding and tuning', TUNING, 'Tuning', pick(D.TUNING, { min: undefined, max: undefined, tuning: true })); ctl('keys', 'Rounding and tuning', 28, 'Round at the start', pick([[0, 'Off'], [127, 'On']], { min: undefined, max: undefined })); ctl('keys', 'Rounding and tuning', 25, 'Round rate'); mat('keys', 'Rounding and tuning', 10, 'Round', pick(D.ROUND_MODE));
mat('keys', 'Split and touch area', 1, 'Split', pick(D.SPLIT)); mat('keys', 'Split and touch area', 45, 'Split point', { min: 0, max: 127, ...note }); mat('keys', 'Split and touch area', 60, 'Touch area', { min: 0, max: 108, ...note, format: (v) => (v > 16 ? noteName(v) : 'All fingers'), parse: (t) => (/all/i.test(t) ? 0 : note.parse(t)) });
const PEDAL = pick(D.PEDAL), semis = { control: 'number', format: (v) => `${v > 60 ? '+' : ''}${v - 60} semitones`, parse: (t) => clampTo(0, 127, num(t) === null ? null : num(t) + 60) }; for (const i of [1, 2]) { const g = `Pedal ${i}`; mat('keys', g, 51 + i, 'Sets', PEDAL); ctl('keys', g, 74 + 2 * i, 'Lowest'); ctl('keys', g, 75 + 2 * i, 'Highest'); } mat('keys', 'Octave pedal', 54, 'Octave shift', { min: 36, max: 84, ...semis }); ctl('keys', 'Octave pedal', 8, 'Shift now', { ...semis, help: 'What the pedal has set' }); mat('keys', 'Octave pedal', 7, 'Works as', pick(D.OCTAVE_PEDAL));
mat('keys', 'MIDI out', 43, 'Pressure (Z)', pick(D.Z_CC)); mat('keys', 'MIDI out', 41, 'Front to back (Y)', pick(D.Y_CC)); mat('keys', 'MIDI out', 40, 'Bend range', { min: 1, max: 127, control: 'number' }); mat('keys', 'MIDI out', 2, 'Velocity', pick(D.VELOCITY)); [[17, 'Y from'], [18, 'Y to'], [19, 'Z from'], [20, 'Z to']].forEach(([id, t]) => mat('keys', 'MIDI out', id, t, { ...level, help: 'Not with MPE' })); mat('keys', 'MIDI out', 35, 'Program change sent at load', pick(range(128).map((i) => [i, String(i)]), { help: 'The number that goes to other units on MIDI channel 1 when this preset loads' }));
for (const i of [1, 2]) { const g = `Pedal ${i} to MIDI channel 1`; mat('keys', g, 20 + i, 'Sends', PEDAL); mat('keys', g, 21 + 2 * i, 'From', level); mat('keys', g, 22 + 2 * i, 'To', level); }
const bits = (group, id, key, label, shift, width, options) => add('keys', group, key, label, { mat: id, get: (d) => d[AT.MAT + id] >> shift & (1 << width) - 1, set: (d, v) => { const a = AT.MAT + id, m = ((1 << width) - 1) << shift; d[a] = (d[a] & ~m) | v << shift; } }, pick(options));
[['Surface to MIDI out', 0], ['Surface to the sound', 1], ['Surface to CVC', 2], ['MIDI in to MIDI out', 3], ['MIDI in to the sound', 4], ['MIDI in to CVC', 5]].forEach(([t, n]) => bits('Routing', 36, `route${n}`, t, n, 1, D.YESNO)); bits('CVC without the matrix', 63, 'cvcv', 'Voltages', 0, 3, D.CVC); bits('CVC without the matrix', 63, 'cvcz', 'Z squared', 3, 1, D.YESNO); bits('CVC without the matrix', 63, 'cvcl', 'Layers', 4, 1, D.YESNO); bits('CVC without the matrix', 63, 'cvcb', 'First channel', 5, 2, [[0, '1'], [1, '2'], [2, '3'], [3, '4']]);
export const PARAMS = out.slice(); out.length = 0;
export const SECTIONS = [['play', 'Controls'], ['matrix', 'Matrix'], ['formula', 'Formulas'], ['source', 'Sources'], ['bank', 'Banks'], ['graph', 'Graphs'], ['output', 'Output'], ['keys', 'Playing']].map(([key, label]) => ({ key, label }));

// ---------------------------------------------------------------- the unit
const unitP = (group, id, label, more) => add('unit', group, `u${id}`, label, { offset: AT.MAT + id, mat: id }, more);
unitP('Surface', 12, 'Action', pick([[0, 'Classic'], [1, 'Medium'], [2, 'Light']])); unitP('Outputs', 13, 'AES3 clock', pick([[0, '96 kHz, own'], [1, 'From the AES3 input'], [2, '48 kHz, own']])); unitP('Outputs', 111, 'MIDI sockets', pick([[0, 'Music only'], [1, 'All data']], { help: 'All data: also the messages for this editor' })); unitP('Outputs', 61, 'Pedal jack of the ContinuuMini', pick([[0, 'Pedal'], [1, 'Extension (I2C)']]));
[[56, 'Rounding, split, mono'], [57, 'Pedals'], [58, 'MIDI out, routing, CVC']].forEach(([id, t]) => unitP('Kept when another preset loads', id, t, sw)); for (const [n, t] of [[27, 'Attenuation'], [67, 'Headphones level'], [68, 'Line level']]) add('unit', 'Level', `c${n}`, t, { offset: AT.CC + n, cc: n }, level);
export const UNIT_PARAMS = out.slice(); out.length = 0;
