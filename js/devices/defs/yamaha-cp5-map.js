// Yamaha CP5 and CP50: the blocks of their SysEx objects and their effects, from "MIDI Data Table" and the effect lists of their Data List,
// checked value by value with their own programs in the emulator (docs/devices/yamaha-cp5.md). A row: [offset, value layout (yamaha-motif-format.js), least, most, default, label, group, value text, more];
// no label: the document calls the byte reserved.
import { EFFECTS as MOX, EFFECT_LABELS as MOX_LABELS, EFFECT_TEXTS as MOX_TEXTS } from './yamaha-mox6-map.js';
import { STARTS, PHASER_RATES } from './yamaha-cp5-starts.js';

const M = 64, range = (n) => Array.from({ length: n }, (_, i) => i), reserved = (from, n, v = 0) => range(n).map((i) => [from + i, 0, v, v, v]);
const amount = (at, def, label, group, f, more) => [at, 0, 0, 127, def, label, group, f, more], on = (at, def, label, group, more) => [at, 0, 0, 1, def, label, group, 'on', more];
const CP5 = { cp5: true };

// ------------------------------------------------------------------ system
const system = [
  ...reserved(0, 2), [2, 4, 0, 2047, 1024, 'Tune', 'Tuning', 'tune'], ...reserved(6, 1), [7, 0, 52, 76, M, 'Transpose', 'Tuning', '64'], ...reserved(8, 1), on(9, 1, 'Local control', 'MIDI'),
  [10, 0, 0, 127, 0, 'Receive channel', 'MIDI', 'rxChannel'], [11, 0, 0, 127, 0, 'Transmit channel', 'MIDI', 'txChannel'], ...reserved(12, 2), [14, 0, 0, 1, 1, 'Piano tuning curve', 'Tuning', 'curve'], ...reserved(15, 1),
  [16, 0, 0, 4, 0, 'Velocity curve', 'Keyboard', 'velocity'], [17, 0, 1, 127, M, 'Fixed velocity', 'Keyboard', null, { fixed: true }], on(18, 1, 'Bank select', 'MIDI'), on(19, 1, 'Program change', 'MIDI'), ...reserved(20, 1),
  [21, 0, 0, 1, 0, 'MIDI connection', 'MIDI', 'port'], ...reserved(22, 8), on(30, 0, 'Load a file at power on', 'Power on'), [31, 0, 0, 8, 0, 'Bank', 'Power on', 'memory'], [32, 0, 0, 39, 0, 'Performance', 'Power on', 'program'], ...reserved(33, 3),
  [36, 0, 0, 100, 88, 'Foot switch', 'Pedals', 'switchCc'], [37, 0, 0, 95, 4, 'Foot controller 2', 'Pedals', 'pedalCc', CP5], [38, 0, 0, 95, 11, 'Foot controller 1', 'Pedals', 'pedalCc'], [39, 0, 0, 2, 0, 'Sustain pedal', 'Pedals', 'sustain'],
];
const masterEq = [[0, 4, 40, 12, 'Low', 1], [4, 14, 54, 20, 'Low mid'], [8, 14, 54, 28, 'Mid'], [12, 14, 54, 44, 'High mid'], [16, 28, 58, 52, 'High', 1]].flatMap(([at, min, max, def, w, shelf]) => [
  [at, 0, 52, 76, M, `${w} gain`, 'Master EQ', 'gain12'], [at + 1, 0, min, max, def, `${w} frequency`, 'Master EQ', 'bandFreq', { lowBand: at === 0 }], [at + 2, 0, 1, 120, 7, `${w} Q`, 'Master EQ', 'tenth'],
  shelf ? [at + 3, 0, 0, 1, 0, `${w} shape`, 'Master EQ', 'shelf', { lowShape: at === 0 }] : at === 4 ? [at + 3, 0, 1, 1, 1] : [at + 3, 0, 0, 0, 0]]);
/** The master compressor and the microphone effect are fixed types with settings of their own. */
const fixed = (type, rows) => [[0, 6, type, type, type], ...reserved(2, 2), ...rows];
const starts = (code) => new Map(MOX.ins[code][2].map((r) => [r[0], r]));
const fixedRow = (of, i, label, group) => { const [, , min, max, start, f] = of.get(i); return [4 + 2 * i, 1, min, max, start, label, group, typeof f === 'number' ? `mox${f}` : f ?? null]; };
const comp = starts('8.32'), gate = starts('13.112');
const masterComp = fixed(0x820, [
  ...['Low', 'Mid', 'High'].flatMap((w, b) => ['attack', 'threshold', 'ratio', 'gain'].map((x, i) => fixedRow(comp, 4 * b + i, x[0].toUpperCase() + x.slice(1), `${w} band`))),
  fixedRow(comp, 12, 'Low to mid frequency', 'Master compressor'), fixedRow(comp, 13, 'Mid to high frequency', 'Master compressor'), fixedRow(comp, 14, 'Release', 'Master compressor'), [34, 1, 0, 0, 0],
  ...reserved(36, 2), on(38, 1, 'Compressor', 'Master compressor'), ...reserved(39, 1),
]);
const micEffect = fixed(0xd70, [
  ...['Attack', 'Release', 'Threshold', 'Ratio', 'Output level'].map((l, i) => fixedRow(gate, i, l, 'Microphone compressor')), ...['Low frequency', 'Low gain', 'High frequency', 'High gain'].map((l, i) => fixedRow(gate, 5 + i, l, 'Microphone EQ')), [22, 1, 0, 0, 0],
  ...['Attack', 'Release', 'Threshold'].map((l, i) => fixedRow(gate, 10 + i, l, 'Microphone noise gate')), ...['Mid frequency', 'Mid gain', 'Mid Q'].map((l, i) => fixedRow(gate, 13 + i, l, 'Microphone EQ')),
  on(36, 1, 'Noise gate', 'Microphone noise gate'), on(37, 1, 'Compressor', 'Microphone compressor'), ...reserved(38, 2),
]);

// ------------------------------------------------------------------ performance
const common = [
  ...[...'Init Perf '].map((c, i) => [i, 0, 32, 127, c.charCodeAt(0)]), ...reserved(10, 4), on(14, 0, 'Split', 'Keyboard'), [15, 0, 0, 127, 60, 'Split point', 'Keyboard', 'note', { split: true }], on(16, 0, 'Zones', 'Keyboard'), ...reserved(17, 7),
];
const PARTS = [['left 1'], ['left 2', CP5], ['right 1'], ['right 2', CP5]], each = (at, last, group, f, more) => PARTS.map(([w, only], i) => [at + i, 0, 0, last, 0, `To ${w}`, group, f, { part: true, ...only, ...more }]);
const controllers = [
  ...each(0, 1, 'Pitch bend', 'toBend'), ...reserved(4, 2), ...each(6, 2, 'Foot controller 1', 'toPedal'), ...reserved(10, 2), ...each(12, 2, 'Foot controller 2', 'toPedal', CP5), ...reserved(16, 2), ...each(18, 3, 'Foot switch', 'toSwitch'),
  [22, 0, 0, 1, 0, 'Mode', 'Foot switch', 'latch'], ...reserved(23, 1),
];
const knobs = range(3).flatMap((k) => [...reserved(6 * k, 1), [6 * k + 1, 0, 0, 17, 0, `Knob ${k + 1} block`, 'Assignable knobs', null, { knobBlock: true }], [6 * k + 2, 0, 0, 15, 0, `Knob ${k + 1} setting`, 'Assignable knobs', null, { knobParam: true }], ...reserved(6 * k + 3, 3)]);
const backing = [
  [0, 0, 0, 2, 0, 'Type', 'Backing', 'backing'], [1, 0, 0, 127, 0, 'Phrase', 'Backing', null, { song: true }], [2, 1, 30, 300, 120, 'Tempo', 'Backing'], [4, 0, 0, 47, 3, 'Beat', 'Backing', 'beat'], [5, 1, 0, 128, 128, 'Start key', 'Backing', 'startKey'],
  [7, 0, 0, 13, 0, 'Drum kit', 'Backing', null, { kit: true }], ...range(8).map((i) => [8 + i, 0, 32, 126, 32]), on(16, 0, 'Wait for the start key', 'Backing'), ...reserved(17, 1),
];
const V = 'Voice', EG = 'Envelope', RX = 'Receive';
const part = [
  [0, 0, 0, 0, 0], [1, 0, 0, 9, 0, 'Voice', V, null, { voice: true }], [2, 0, 0, 127, 0], ...reserved(3, 1), [4, 0, 0, 1, 1, 'Mode', 'Play', 'mono'], amount(5, 0, 'Note limit low', 'Play', 'note', { limit: 1 }), amount(6, 127, 'Note limit high', 'Play', 'note', { limit: -1 }),
  [7, 0, 0, 6, 0, 'Micro tuning', 'Pitch', 'micro'], [8, 0, 0, 11, 0, 'Tuning root', 'Pitch', 'root', { root: true }], ...reserved(9, 2), amount(11, M, 'Velocity depth', 'Play'), amount(12, M, 'Velocity offset', 'Play'), amount(13, 100, 'Volume', V), [14, 0, 1, 127, M, 'Pan', V, 'pan'],
  [15, 0, 0, 12, 2, 'Bend range', 'Pitch'], [16, 3, 0, 255, 128, 'Detune', 'Pitch', 'detune'], amount(18, 40, 'Reverb send', V), ...reserved(19, 2), [21, 0, 40, 88, M, 'Note shift', 'Pitch', '64'], amount(22, M, 'Cutoff', 'Filter', '64'), amount(23, M, 'Resonance', 'Filter', '64'), ...reserved(24, 1),
  on(25, 0, 'Portamento', 'Portamento'), amount(26, M, 'Time', 'Portamento'), [27, 0, 0, 1, 1, 'Mode', 'Portamento', 'porta'], ...reserved(28, 1), amount(29, M, 'Attack time', EG, null, { quarter: true }), ...reserved(30, 4), on(34, 1, 'Part', V),
  amount(35, M, 'Decay time', EG, null, { quarter: true }), amount(36, M, 'Release time', EG, null, { quarter: true }), [37, 0, 48, 80, M, 'Key-off noise', 'Piano', '64'], ...reserved(38, 1), [39, 0, 61, 67, M, 'Striking position', 'Piano', 'strike'], ...reserved(40, 1), [41, 0, 62, 66, M, 'Hammer stiffness', 'Piano', 'hammer', CP5], ...reserved(42, 6),
  on(48, 1, 'Control change', RX, { rx: true }), on(49, 1, 'Pitch bend', RX), ...['Foot controller 1', 'Foot controller 2', 'Foot switch', 'Sustain', 'Volume', 'Pan'].map((l, i) => on(50 + i, 1, l, RX, { rxOf: true, ...(i === 1 ? CP5 : {}) })),
];
/** An effect block: its type, two free bytes, 16 settings, its switch. */
const effect = (word, type, values, last) => [[0, 6, 0, 0x7f7f, type, `${word} type`, word], ...reserved(2, 2), ...range(16).map((i) => [4 + 2 * i, 1, 0, 16383, values[i] ?? 0, `Setting ${i + 1}`, word, null, { fx: i }]), ...reserved(36, 2), last ? on(38, 1, word, word) : [38, 0, 0, 0, 0], ...reserved(39, 1)];
/** The pre-amplifier: its type comes with the voice (bytes 0 and 1, not in the document) and decides what its settings are. */
const preAmp = [[0, 0, 0, 127, 0x0d], [1, 0, 0, 127, 0x30], ...reserved(2, 2), ...range(16).map((i) => [4 + 2 * i, 1, 0, 127, { 1: 45, 2: 20, 3: 64, 4: 7, 5: 1, 9: 26 }[i] ?? 0, `Setting ${i + 1}`, 'Pre-amplifier', null, { pre: i }]), ...reserved(36, 2), on(38, 1, 'Pre-amplifier', 'Pre-amplifier'), ...reserved(39, 1)];
const BACK = 'Backing part', backingPart = [on(0, 1, 'Part', BACK), amount(1, 100, 'Volume', BACK), [2, 0, 1, 127, M, 'Pan', BACK, 'pan'], amount(3, 0, 'Reverb send', BACK), ...reserved(4, 8)];
const MIC = 'Microphone', micPart = [on(0, 1, 'Part', MIC), amount(1, 100, 'Volume', MIC), [2, 0, 1, 127, M, 'Pan', MIC, 'pan'], amount(3, 0, 'Reverb send', MIC), ...reserved(4, 2)];
const Z = 'Zone', zone = [
  [0, 0, 0, 63, 0x30, 'Zone', Z, null, { zone: true }], [1, 0, 61, 67, M, 'Octave', Z, 'octave'], [2, 0, 53, 75, M, 'Transpose', Z, '64'], amount(3, 0, 'Note limit low', Z, 'note', { limit: 1 }), amount(4, 127, 'Note limit high', Z, 'note', { limit: -1 }), ...reserved(5, 2),
  amount(7, 127, 'Volume', 'MIDI sound'), amount(8, M, 'Pan', 'MIDI sound', 'pan'), amount(9, 0, 'Bank MSB', 'MIDI sound', null, { number: true }), amount(10, 0, 'Bank LSB', 'MIDI sound', null, { number: true }), [11, 0, 0, 127, 0, 'Program', 'MIDI sound', 'one', { number: true }],
  [12, 0, 0, 15, 15, 'Switches', 'Transmit', null, { bits: [[0, 'Bank select'], [1, 'Program change'], [2, 'Volume'], [3, 'Pan']] }],
  [13, 0, 0, 31, 31, 'Switches', 'Transmit', null, { bits: [[0, 'Pitch bend'], [1, 'Foot controller 1'], [2, 'Foot controller 2', CP5], [3, 'Foot switch'], [4, 'Sustain']] }], ...reserved(14, 2),
];

// ------------------------------------------------------------------ effects
// The "other" effects have the types, places and ranges of the MOX insertion effects; compared setting by setting. Two of them have no "LFO phase reset".
// Type 0, "Thru", is not in the document; the program has it in every place.
const OTHER = '2.0 2.16 2.32 2.40 2.64 2.80 2.72 3.0 3.16 3.32 3.64 4.16 4.32 4.48 5.32 5.48 6.0 6.16 6.32 7.0 7.16 7.32 7.48 8.16 8.32 11.0 11.16 11.32 12.0 12.16 12.32 12.48 12.64 12.96 13.0 13.16 13.32 13.64 13.80'.split(' ');
const LABELS = [...MOX_LABELS], TEXTS = [...MOX_TEXTS], label = (t) => { const i = LABELS.indexOf(t); return i < 0 ? LABELS.push(t) - 1 : i; }, text = (list, from = 0) => TEXTS.push([from, list]) - 1, RESET = MOX_LABELS.indexOf('LFO phase reset');
/** rows: [place, label, least, most, start, value text]. */
const own = (name, ...rows) => ['', name, rows.map(([i, l, ...r]) => [i, label(l), ...r]), []];
const HZ_FLANGER = 17, HZ_LFO = 13, MS = 14, OFFSET = 55, DRIVE = 58, BAL = text(range(127).map((i) => (i === 63 ? 'L=S' : i < 63 ? `L${63 - i}>S` : `L<S${i - 63}`)), 1);
const DEG = text([0, 30, 45, 60, 90, 120, 135, 150, 180, 210, 225, 240, 270, 300, 315, 330].map((n) => `${n}°`)), type = (n, w = 'type') => text(range(n).map((i) => `${w} ${i + 1}`));
const wah = (first, start) => [[0, first, 0, 127, start], [1, 'Bottom', 0, 127, 0], [2, 'Top', 0, 127, 127], [3, 'Resonance offset', 40, 88, M, OFFSET], [6, 'Drive', 0, 80, 0, DRIVE]];
const HZ = (list) => text(list.map((v) => `${v} Hz`)), RATE = HZ(PHASER_RATES), SPEED = HZ(range(128).map((v) => (0.1 * 100 ** (v / 127)).toPrecision(4).slice(0, 5))), DRY_WET = text(range(127).map((i) => (i === 63 ? 'D=W' : i < 63 ? `D${63 - i}>W` : `D<W${i - 63}`)), 1);
const SWITCH = text(['off', 'on']), SWITCHES = ['Emphasis', 'Switch', 'Low mute', 'Mid mute', 'High mute'].map((t) => MOX_LABELS.indexOf(t)), THRU = { '0.0': own('Thru') };
const others = Object.fromEntries(OTHER.map((code) => { const [cls, name, rows, rest] = MOX.ins[code]; return [code, [cls, name, rows.filter((r) => r[1] !== RESET).map((r) => (SWITCHES.includes(r[1]) && r[3] === 1 ? [...r.slice(0, 5), SWITCH] : r)), rest ?? []]]; }));
const reverbs = ['Rich hall', 'Rich plate', 'Rich room', 'Woody room', 'Room 1', 'Room 2', 'Stage 1', 'Stage 2'];
const EFFECTS = {
  rev: { ...THRU, ...Object.fromEntries(reverbs.map((name, i) => [`1.${i}`, own(name, [0, 'Reverb time', 0, 69, 20, i === 3 ? 6 : 4], [3, 'HPF cutoff', 0, 52, 10, 2], ...(i === 3 ? [] : [[13, 'Feedback high damp', 1, 10, 8, 'tenth']]))])) },
  mod: { ...THRU,
    '32.0': own('Small phaser', [0, 'Rate', 0, 127, 40, RATE], [1, 'Color', 0, 1, 0], [2, 'Drive', 0, 42, 0]), '33.0': own('Max90', [0, 'Speed', 0, 127, 40, SPEED], [1, 'Type', 0, 1, 0, type(2)], [2, 'Drive', 0, 127, 0]),
    '34.0': own('Max100', [0, 'Speed', 0, 127, 40, SPEED], [1, 'Mode', 0, 3, 0, type(4, 'mode')]), '35.0': own('Flanger', [0, 'Speed', 0, 235, 86, HZ_FLANGER], [1, 'Manual', 0, 127, M], [2, 'Depth', 0, 127, 74], [3, 'Feedback', 0, 127, 50], [6, 'Mix', 0, 127, M]),
    '36.0': own('Touch wah', ...wah('Sensitivity', M)), '37.0': own('Pedal wah', ...wah('Pedal control', 0)), '38.0': own('Chorus', [0, 'Speed', 0, 235, 86, HZ_FLANGER], [2, 'Depth', 0, 127, M], [6, 'Mix', 0, 127, M]), '39.0': own('D chorus', [0, 'Type', 0, 4, 0, type(5)]),
    '40.0': own('816 chorus', [0, 'Speed', 0, 127, 20], [1, 'Phase', 0, 15, 8, DEG], [2, 'Depth', 0, 127, M], [3, 'Feedback', 0, 127, 0], [9, 'Mix', 1, 127, M, DRY_WET]), '41.0': own('Symphonic', [0, 'Speed', 0, 127, 11, HZ_LFO], [1, 'Depth', 0, 127, 25], [2, 'Delay', 0, 127, 1, MS], [9, 'Mix', 1, 127, M, DRY_WET]), ...others,
  },
  pow: { ...THRU,
    ...Object.fromEntries(['71Rd I', '73Rd I', '75Rd I', '78Rd II', '69Wr', '77Wr'].map((n, i) => [`${48 + i}.8`, own(`Power amp ${n}`, [0, 'Line / speaker balance', 1, 127, M, BAL], [1, 'Output', 0, 127, 100])])), '54.0': own('Clean amp', [0, 'Output', 0, 127, 100]),
    '55.0': own('Comp376', [0, 'Drive', 0, 100, 20], [1, 'Output', 0, 127, 100], [2, 'Ratio', 0, 4, 1, 48], [3, 'Attack', 21, 200, 101, 49], [4, 'Release', 9, 200, 96, 50]), ...others,
  },
  mic: { ...THRU, ...others },
};
/** The start values are those of the program: 16 numbers for each type, also of the settings that no page shows. */
export const startValues = (code, slot) => { const l = (code === '0.0' && slot === 'rev' ? '' : STARTS[code] ?? '').split(' ').map(Number); return range(16).map((i) => l[i] ?? 0); };
export const LOW_PEAK = 10; // the lowest frequency of the low band when it is a peak
for (const l of Object.values(EFFECTS)) for (const [code, e] of Object.entries(l)) { const v = startValues(code); e[2] = e[2].map(([i, lab, lo, hi, , ...r]) => [i, lab, lo, hi, v[i], ...r]); }
export const FX = { EFFECTS, EFFECT_LABELS: LABELS, EFFECT_TEXTS: TEXTS };
export { MOX_TEXTS };


/** Every block: the address of its first byte and its rows. */
const ROWS = {
  '000000': system, '002000': masterEq, '002100': masterComp, 300000: common, 300100: effect('Reverb', 0x100, startValues('1.0'), true), 300200: controllers, 300300: knobs, 300400: backing,
  310000: part, 320000: preAmp, 330000: effect('Modulation effect', 0x2000, startValues('32.0'), true), 340000: effect('Power amplifier', 0x3600, startValues('54.0'), true), 350000: backingPart,
  360000: micPart, 360100: effect('Microphone insertion', 0x200, startValues('2.0'), false), 360200: micEffect, 370000: zone,
};
const SIZES = [1, 2, 4, 2, 4, 0, 2], blocks = {}, labels = {};
for (const [base, rows] of Object.entries(ROWS)) {
  const last = rows.at(-1);
  blocks[base] = [1, last[0] + SIZES[last[1]], rows.map(([off, lay, min, max, def, , , f]) => [off, lay, min, max, def, ...(f ? [f] : [])])];
  labels[base] = Object.fromEntries(rows.filter((r) => r[5]).map((r) => [r[0].toString(16), [r[5], r[6], r[8] ?? {}]]));
}
export { blocks as BLOCKS, labels as LABELS };
