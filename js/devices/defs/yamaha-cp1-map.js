// Yamaha CP1: the blocks of its SysEx objects, its effects and its pre-amplifiers, read from its own program 1.21 in the emulator (docs/devices/yamaha-cp1.md).
// A row: [offset, value layout (yamaha-motif-format.js), least, most, default, label, group, value text, more]; no label: a byte without a function on the screens.
import { FX as CP5 } from './yamaha-cp5-map.js';
import { STARTS } from './yamaha-cp1-data.js';

const M = 64, range = (n) => Array.from({ length: n }, (_, i) => i), reserved = (from, n, v = 0) => range(n).map((i) => [from + i, 0, v, v, v]);
const amount = (at, def, label, group, f, more) => [at, 0, 0, 127, def, label, group, f, more], on = (at, def, label, group, more) => [at, 0, 0, 1, def, label, group, 'on', more];

// ------------------------------------------------------------------ system
const system = [
  ...reserved(0, 2), [2, 4, 0, 2047, 1024, 'Tune', 'Tuning', 'tune'], ...reserved(6, 1), [7, 0, 52, 76, M, 'Transpose', 'Tuning', '64'], ...reserved(8, 1), on(9, 1, 'Local control', 'MIDI'),
  [10, 0, 0, 127, 0, 'Receive channel', 'MIDI', 'rxChannel'], [11, 0, 0, 127, 0, 'Transmit channel', 'MIDI', 'txChannel'], ...reserved(12, 4), [16, 0, 0, 1, 1, 'Piano tuning curve', 'Tuning', 'curve'], ...reserved(17, 1),
  [18, 0, 0, 4, 0, 'Velocity curve', 'Keyboard', 'velocity'], [19, 0, 1, 127, M, 'Fixed velocity', 'Keyboard', null, { fixed: true }], ...reserved(20, 5), [25, 0, 0, 1, 0, 'MIDI connection', 'MIDI', 'port'], ...reserved(26, 6),
  [32, 0, 0, 6, 0, 'Micro tuning', 'Tuning', 'micro'], [33, 0, 0, 11, 0, 'Tuning root', 'Tuning', 'root', { root: true }], ...reserved(34, 1),
  [35, 0, 0, 100, 66, 'Center pedal', 'Pedals send', 'switchCc1'], [36, 0, 0, 100, 67, 'Left pedal', 'Pedals send', 'switchCc1'], [37, 0, 0, 8, 0, 'Bank', 'Power on', 'memory'], [38, 0, 0, 15, 0, 'Performance', 'Power on', 'number16'],
  [39, 0, 0, 1, 0, 'Damper resonance', 'Keyboard', 'resonance'], ...reserved(40, 9), [49, 0, 0, 100, 88, 'Foot switch', 'Pedals send', 'switchCc1'], ...reserved(50, 7),
  [57, 0, 0, 95, 4, 'Foot controller 2', 'Pedals send', 'pedalCc'], [58, 0, 0, 95, 11, 'Foot controller 1', 'Pedals send', 'pedalCc'], [59, 0, 0, 3, 0, 'Sustain pedal', 'Pedals', 'sustainPedal'],
];
const masterEq = [...[[0, 4, 40, 12, 'Low', 1], [4, 14, 54, 20, 'Low mid'], [8, 14, 54, 28, 'Mid'], [12, 14, 54, 44, 'High mid'], [16, 28, 58, 52, 'High', 1]].flatMap(([at, min, max, def, w, shelf]) => [
  [at, 0, 52, 76, M, `${w} gain`, 'Master EQ', 'gain12'], [at + 1, 0, min, max, def, `${w} frequency`, 'Master EQ', 'bandFreq', { lowBand: at === 0 }], [at + 2, 0, 1, 120, 7, `${w} Q`, 'Master EQ', 'tenth'],
  shelf ? [at + 3, 0, 0, 1, 0, `${w} shape`, 'Master EQ', 'shelf', { lowShape: at === 0 }] : [at + 3, 0, 0, 0, 0]]), on(20, 1, 'Master EQ', 'Master EQ'), ...reserved(21, 1)];
/** Three values of the piano engine for each step of "Hammer stiffness": on no screen of the unit. */
export const STIFFNESS = ['Soft 2', 'Soft 1', 'Normal', 'Hard 1', 'Hard 2'];
const stiffness = [37, 74, 97, 49, 74, 97, 64, 67, 96, 76, 67, 96, 96, 67, 96].map((v, i) => amount(i, v, `${STIFFNESS[Math.floor(i / 3)]}, value ${i % 3 + 1}`, STIFFNESS[Math.floor(i / 3)]));

// ------------------------------------------------------------------ performance
const common = [...[...'Init Perf '].map((c, i) => [i, 0, 32, 127, c.charCodeAt(0)]), ...reserved(10, 4), [14, 0, 0, 2, 0, 'Mode', 'Keyboard', 'keyboard'], [15, 0, 1, 127, 60, 'Split point', 'Keyboard', 'note', { split: true }], ...reserved(16, 52)];
const both = (at, last, group, f) => [1, 2].flatMap((n, i) => [[at + 2 * i, 1, 0, last, 0, `To part ${n}`, group, f]]);
const controllers = [
  ...both(0, 1, 'Pitch bend', 'toBend'), ...reserved(4, 1), ...both(5, 2, 'Foot controller 1', 'toPedal'), ...reserved(9, 1), ...both(10, 2, 'Foot controller 2', 'toPedal'), ...reserved(14, 1), ...both(15, 3, 'Foot switch', 'toSwitch1'), [19, 0, 0, 1, 0, 'Mode', 'Foot switch', 'latch'],
  ...both(20, 4, 'Left pedal', 'toLeft'), [24, 0, 0, 1, 0, 'Mode', 'Left pedal', 'latch'], ...both(25, 4, 'Center pedal', 'toCenter'), [29, 0, 0, 1, 0, 'Mode', 'Center pedal', 'latch'],
];
const KNOBS = [[2, 0], [2, 1], [2, 3], [1, 4], [1, 2], [9, 1]];
const knobs = KNOBS.flatMap(([block, setting], k) => [
  ...reserved(5 * k, 1), [5 * k + 1, 0, 0, 9, block, `Knob ${k + 1} block`, 'Assignable knobs', null, { knobBlock: true }], [5 * k + 2, 0, 0, 5, setting, `Knob ${k + 1} setting`, 'Assignable knobs', null, { knobParam: true }], ...reserved(5 * k + 3, 2)]);
const V = 'Voice', P = 'Piano';
const part = [
  [0, 0, 0, 0, 0], [1, 0, 0, 0, 0], [2, 0, 0, 16, 0, 'Voice', V, null, { voice: true }], ...reserved(3, 8), amount(11, M, 'Velocity depth', 'Play'), amount(12, M, 'Velocity offset', 'Play'), ...reserved(13, 1), [14, 0, 1, 127, M, 'Pan', V, 'pan'],
  [15, 0, 0, 12, 0, 'Bend range', 'Pitch'], [16, 3, 0, 255, 128, 'Detune', 'Pitch', 'detune'], amount(18, 21, 'Reverb send', V), ...reserved(19, 2), [21, 0, 40, 88, M, 'Note shift', 'Pitch', '64'], ...reserved(22, 12), on(34, 1, 'Part', V),
  amount(35, M, 'Decay', P, null, { quarter: true }), amount(36, M, 'Release', P, null, { quarter: true }), [37, 0, 48, 80, M, 'Key-off noise', P, '64'], [38, 0, 48, 80, M, 'Damper resonance', P, '64'],
  [39, 0, 61, 67, M, 'Striking position', P, 'strike'], [40, 0, 62, 66, M, 'Attack timbre', P, 'hammer'], [41, 0, 62, 66, M, 'Hammer stiffness', P, 'hammer'], [42, 0, 48, 80, M, 'Oscillator detune', P, '64'], [43, 0, 64, 80, M, 'Release tone', P, 'from64'], ...reserved(44, 4),
];
/** The settings of the block "Piano" that the voices have: the five knobs of its screen (null: none), and the one more that only the screen has. */
export const PIANO_OF = (voice) => (voice < 4 ? [35, 36, 37, 38, 41] : voice < 6 ? [35, 36, 37, null, 41] : voice < 13 ? [35, 36, 37, 39, 41] : [35, 36, 43, 40, 42]);
export const MORE_OF = (voice) => (voice < 4 ? [] : voice < 6 ? [39] : voice < 13 ? [40, 43] : []);
/** An effect block: its type, 17 settings of two bytes, its switch. */
const block = (word, first, setting, start) => [...first, ...range(17).map((i) => [2 + 2 * i, 1, 0, 16383, start[i] ?? 0, ...setting(i)]), on(36, 1, word, word), ...reserved(37, 1)];
const numbers = (s) => s.split(' ').map(Number), effect = (word, type) => block(word, [[0, 6, 0, 0x7f7f, type, `${word} type`, word]], (i) => [`Setting ${i + 1}`, word, null, { fx: i }], numbers(STARTS[`${type >> 8}.${type & 127}`]));
const preAmp = block('Pre-amplifier', [[0, 0, 0, 127, 0x15], [1, 0, 0, 127, 2]], (i) => [`Setting ${i + 1}`, 'Pre-amplifier', null, { pre: i }], [64, 67, 64, 64, 100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 58, 1]);
const raw = (n, values = {}) => range(n).map((i) => [i, 0, 0, 127, values[i] ?? 0]); // on no screen: kept as it is
const Z = 'Zone', zone = [
  [0, 0, 0, 63, 0x30, 'Over MIDI', Z, null, { bit: 4 }], ...reserved(1, 2), amount(3, 0, 'Lowest key', Z, 'note'), amount(4, 127, 'Highest key', Z, 'note'), ...reserved(5, 4), amount(9, 0, 'Bank MSB', 'MIDI sound', null, { number: true }), amount(10, 0, 'Bank LSB', 'MIDI sound', null, { number: true }),
  amount(11, 0, 'Program', 'MIDI sound', null, { program: true }), [12, 0, 0, 127, 0x67, 'Switches', 'Transmit', null, { bits: [[6, 'Pitch bend'], [2, 'Sustain pedal'], [0, 'Foot controller 1']] }], [13, 0, 0, 127, 127, 'Foot controller 2', 'Transmit', null, { bit: 0 }], ...reserved(14, 2),
];

// ------------------------------------------------------------------ effects
// The CP5 has the same reverbs and modulation effects, compared value by value; some show their values otherwise here.
const LABELS = [...CP5.EFFECT_LABELS], TEXTS = [...CP5.EFFECT_TEXTS], label = (t) => { const i = LABELS.indexOf(t); return i < 0 ? LABELS.push(t) - 1 : i; }, text = (list, from = 0) => TEXTS.push([from, list]) - 1;
const SPEED = text(range(128).map((v) => `${(0.1 * 100 ** (v / 127)).toFixed(3)} Hz`)), CAB = ['71Rd I', '73Rd I', '75Rd I', '78Rd II', '69Wr', '77Wr'], SPEAKER = text(CAB);
const BALANCE = text(range(127).map((i) => (i === 63 ? 'L=S' : i < 63 ? `L${63 - i}>S` : `L<S${i - 63}`)), 1), own = (name, ...rows) => ['', name, rows.map(([i, l, ...r]) => [i, label(l), ...r]), []];
const from = (slot, code) => { const [cls, name, rows] = CP5.EFFECTS[slot][code]; return [cls, name, rows.map(([i, l, min, max, start, f]) => [i, l, min, max, start, ...((code === '33.0' || code === '34.0' || code === '40.0') && !i ? [SPEED] : LABELS[l] === 'Mix' ? [] : [f])]), []]; };
const take = (slot, codes) => Object.fromEntries(codes.map((c) => [c, from(slot, c)]));
const EFFECTS = {
  rev: take('rev', range(8).map((i) => `1.${i}`)), mod: take('mod', range(10).map((i) => `${32 + i}.0`)),
  pow: { ...Object.fromEntries(CAB.map((n, i) => [`${48 + i}.0`, own(`Power amp ${n}`, [0, 'Drive', 0, 100, 0], [1, 'Speaker type', 0, 5, i, SPEAKER], [2, 'Line / speaker balance', 1, 127, M, BALANCE], [4, 'Output', 0, 127, 100])])), ...take('pow', ['54.0', '55.0']) },
};
/** The start values are those of the program, 17 numbers for each type. */
export const startValues = (code) => { const l = numbers(STARTS[code] ?? '0'); return range(17).map((i) => l[i] ?? 0); };
for (const l of Object.values(EFFECTS)) for (const [code, e] of Object.entries(l)) { const v = startValues(code); e[2] = e[2].map(([i, lab, lo, hi, , ...r]) => [i, lab, lo, hi, v[i], ...r]); }
export const FX = { EFFECTS, EFFECT_LABELS: LABELS, EFFECT_TEXTS: TEXTS };

/** Every block: the address of its first byte and its rows. */
const ROWS = {
  '000000': system, '002000': masterEq, '005000': stiffness, 300000: common, 300100: effect('Reverb', 0x100), 300500: controllers, 300600: knobs, 310000: part, 311000: preAmp, 312000: effect('Modulation effect', 0x2000), 313000: effect('Power amplifier', 0x3600),
  314000: raw(38), 315000: raw(38, { 0: 0x0d, 1: 0x30, 21: 26 }), 320000: zone,
};
const SIZES = [1, 2, 4, 2, 4, 0, 2], blocks = {}, labels = {};
for (const [base, rows] of Object.entries(ROWS)) {
  const last = rows.at(-1);
  blocks[base] = [1, last[0] + SIZES[last[1]], rows.map(([off, lay, min, max, def, , , f]) => [off, lay, min, max, def, ...(f ? [f] : [])])];
  labels[base] = Object.fromEntries(rows.filter((r) => r[5]).map((r) => [r[0].toString(16), [r[5], r[6], r[8] ?? {}]]));
}
export { blocks as BLOCKS, labels as LABELS };
