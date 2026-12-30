// Yamaha CP4 STAGE and CP40 STAGE: the blocks of their SysEx objects and their effects, read from their own program 1.01 in the emulator (docs/devices/yamaha-cp4-stage.md).
// A row: [offset, value layout (yamaha-motif-format.js), least, most, default, label, group, value text, more]; no label: a byte without a function on the screens.
import { EFFECTS as MOX } from './yamaha-mox6-map.js';
import { FX as CP5 } from './yamaha-cp5-map.js';
import { FX as CP1 } from './yamaha-cp1-map.js';
import { STARTS, CHORUS_STARTS, PHASER_RATES } from './yamaha-cp4-data.js';

const M = 64, range = (n) => Array.from({ length: n }, (_, i) => i), kept = (from, n, v = 0) => range(n).map((i) => [from + i, 0, 0, 127, v]); // kept: on no screen, left as it is
const amount = (at, def, label, group, f, more) => [at, 0, 0, 127, def, label, group, f, more], on = (at, def, label, group, more) => [at, 0, 0, 1, def, label, group, 'on', more], cc = (at, last, label, group, f, more) => [at, 0, 0, last, 0, label, group, f, more];

// ------------------------------------------------------------------ effects
// Most are those of the CP5, the CP1 and the MOX, compared value by value with the program.
const LABELS = [...CP1.EFFECT_LABELS], TEXTS = [...CP1.EFFECT_TEXTS], label = (t) => { const i = LABELS.indexOf(t); return i < 0 ? LABELS.push(t) - 1 : i; }, text = (list, from = 0) => TEXTS.push([from, list]) - 1;
const own = (name, ...rows) => ['', name, rows.map(([i, l, ...r]) => [i, label(l), ...r]), []], signed = (v, n = 1) => `${v > 0 ? '+' : ''}${v.toFixed(n)}`;
const UP = text(range(51).map((v) => (v / 5).toFixed(1))), BOTH = text(range(51).map((v) => signed((v - 25) * 0.4))), HALVES = text(range(49).map((v) => `${signed((v - 24) / 2)} dB`), 40), GAIN = text(range(45).map((v) => `${signed((v - 36) / 2)} dB`), 28);
const Q = text(range(61).map((v) => (0.5 * 2 ** (v / 12)).toFixed(2))), BRILLIANCE = text(['low', 'medium', 'high']);
const FORTIETHS = '100 106 112 118 125 132 140 150 160 170 180 190 200 212 224 236 250 265 280 300 315 335 355 375 400 425 450 475 500 530 560 600 630 670 710 750 800 850 900 950'.split(' ').map(Number);
const hertz = (v) => { const f = FORTIETHS[(v + 8) % 40] * 10 ** (Math.floor((v + 8) / 40) - 1); return f < 1000 ? `${Number(f.toPrecision(4))} Hz` : `${Number((f / 1000).toPrecision(4))} kHz`; }, HERTZ = text(range(121).map((i) => hertz(4 + i)), 4);
const up = (i, l) => [i, l, 0, 50, 0, UP], tone = (i, l) => [i, l, 0, 50, 0, BOTH], db = (i, l) => [i, l, 40, 88, M, HALVES], q = (i, l) => [i, l, 0, 60, 0, Q], hz = (i, l, min, max) => [i, l, min, max, min, HERTZ], volume = (i = 4) => [i, 'Volume', 0, 127, 0], gain = [14, 'Input gain', 28, 72, M, GAIN];
const switched = (l) => [15, l, 0, 1, 0, 'on'], VIBRATO = [up(2, 'Vibrato depth'), up(3, 'Vibrato speed')], CP = [up(0, 'Bass'), up(1, 'Middle'), up(2, 'Treble'), [3, 'Brilliance', 0, 2, 0, BRILLIANCE], volume(), gain];
const rd = (n) => own(`Pre-amp: ${n}`, tone(0, 'Bass'), tone(1, 'Treble'), ...VIBRATO, volume(), gain, switched('Vibrato')), wr = (n) => own(`Pre-amp: ${n}`, tone(0, 'Bass'), up(1, 'Mid boost'), tone(2, 'Treble'), up(3, 'Vibrato depth'), volume(), gain, switched('Vibrato'));
const mic2 = (n) => own(`Microphone, 2 bands: ${n}`, q(0, 'Peak 1 Q'), hz(1, 'Peak 1 frequency', 24, 90), db(2, 'Peak 1 gain'), q(3, 'Peak 2 Q'), hz(4, 'Peak 2 frequency', 56, 122), db(5, 'Peak 2 gain'), volume(6), gain, switched('Microphone amplifier'));
const mic3 = (n) => own(`Microphone, 3 bands: ${n}`, hz(0, 'Bass frequency', 4, 72), db(1, 'Bass gain'), q(2, 'Mid Q'), hz(3, 'Mid frequency', 32, 122), db(4, 'Mid gain'), hz(5, 'Treble frequency', 60, 124), db(6, 'Treble gain'), volume(7), gain, switched('Microphone amplifier'));
const PRE = { '16.0': rd('71Rd I'), '16.1': rd('73Rd I'), '16.2': rd('75Rd I'), '17.0': rd('78Rd II'), '18.0': own('Pre-amp: Dyno', up(0, 'Bass boost'), up(1, 'Normal'), up(2, 'Overtone'), volume(), gain), '19.0': wr('69Wr'), '19.1': wr('77Wr'), '20.0': own('Pre-amp: CP80', ...CP), '20.1': own('Pre-amp: CP88', ...CP),
  '21.5': mic2('CF'), '21.6': mic2('S6'), '21.7': mic2('CFX'), '21.8': mic3('CF'), '21.9': mic3('S6'), '21.10': mic3('CFX'), '22.0': own('Pre-amp: line', db(0, 'Low'), db(1, 'Low mid'), db(2, 'High mid'), db(3, 'High'), volume(), gain, switched('Line amplifier')) };
const copy = ([cls, name, rows], keep = () => true) => [cls, name, rows.filter(keep).map((r) => [...r]), []];
const VINTAGE = Object.fromEntries(['32', '33', '34', '35', '36', '37', '38', '39', '41'].map((c) => { const [, name, rows] = copy(CP1.EFFECTS.mod[`${c}.0`]); return [`${c}.0`, ['', `Vintage: ${name}`, rows, []]]; }));
VINTAGE['32.0'][2][0][5] = text(PHASER_RATES.map((v) => `${v} Hz`));
const wave = CP5.EFFECT_TEXTS.findIndex((t) => t[1][0] === 'triangle' && t[1].length === 2), flanger = copy(MOX.ins['4.16']); flanger[2] = flanger[2].map((r) => (r[0] === 2 ? [2, r[1], 0, 1, r[4], wave < 0 ? text(['triangle', 'sine']) : wave] : r));
const CODES = ['2.0', '2.16', '2.32', '2.40', '2.64', '2.72', '2.80', '3.0', '3.16', '3.32', '3.64', '4.16', '4.32', '5.32', '6.0', '6.16', '6.32', '7.0', '7.16', '7.32', '7.48', '8.0', '8.16', '8.32', '11.16', '11.32', '12.0', '12.48', '12.64', '12.96', '13.48', '13.49', '13.0', '13.16', '13.32', '13.64', '13.80'];
const SPECIAL = { '4.16': flanger, '8.0': ['CMP', 'VCM Comp376', copy(CP5.EFFECTS.pow['55.0'])[2].map((r) => (r[0] === 3 || r[0] === 4 ? [r[0], r[1], 0, 200, ...r.slice(4)] : r)), []], '13.48': copy(MOX.ins['13.48']), '13.49': [MOX.ins['13.48'][0], 'Damper Reso 2', copy(MOX.ins['13.48'])[2], []] };
const INSERTION = Object.fromEntries(CODES.map((c) => [c, SPECIAL[c] ?? copy(CP5.EFFECTS.mod[c])])), THRU = (name) => ({ '0.0': own(name) });
// The settings of a chorus that its screen leaves out: the mix (setting 10; the send level is the amount) and the band in the middle.
const chorus = (c) => { const e = copy(INSERTION[c], ([i, l]) => !/^(Dry \/ wet balance|Mid (frequency|gain|width))$/.test(LABELS[l])); if (c === '5.32') e[2] = e[2].map((r) => (r[0] === 10 ? [...r.slice(0, 3), 12, ...r.slice(4)] : r)); return e; };
const hall = (name) => own(name, [0, 'Reverb time', 0, 69, 20, 4], [2, 'Initial delay', 0, 127, 0, 1], [3, 'High damp', 34, 60, 50, 3], [5, 'High ratio', 1, 10, 8, 'tenth'], [12, 'Low frequency', 1, 34, 7, 2], [13, 'Low gain', 52, 76, M, '64dB'], [14, 'High frequency', 28, 59, 58, 3], [15, 'High gain', 52, 76, M, '64dB']);
const REVERBS = Object.fromEntries(range(8).map((i) => [`1.${i}`, copy(CP1.EFFECTS.rev[`1.${i}`])]));
const EFFECTS = {
  rev: { ...REVERBS, '1.8': hall('N hall'), '1.9': hall('N room'), '1.10': hall('N plate') },
  cho: { ...Object.fromEntries(['2.16', '2.32', '2.40', '3.0', '3.16', '3.32', '3.64', '4.32', '5.32'].map((c) => [c, chorus(c)])) },
  ins: { ...THRU('Thru'), ...PRE, ...VINTAGE, ...INSERTION },
};
/** The start values are those of the program: 16 numbers for each type, also of the settings that no screen shows. */
export const startValues = (slot, code) => { const l = ((slot === 'cho' && CHORUS_STARTS[code]) || STARTS[code] || '').split(' ').map(Number); return range(16).map((i) => l[i] ?? 0); };
for (const [slot, l] of Object.entries(EFFECTS)) for (const [code, e] of Object.entries(l)) { const v = startValues(slot, code); e[2] = e[2].map(([i, lab, lo, hi, , ...r]) => [i, lab, lo, hi, v[i], ...r]); }
export const FX = { EFFECTS, EFFECT_LABELS: LABELS, EFFECT_TEXTS: TEXTS };
/** The ready-made settings of an effect type, by name; choosing one loads them. */
export const presetNames = (code) => MOX.ins[code]?.[4] ?? ['Basic'];

// ------------------------------------------------------------------ system
const system = [
  ...kept(0, 2), [2, 4, 0, 2047, 1024, 'Tune', 'Tuning', 'tune'], ...kept(6, 1), [7, 0, 52, 76, M, 'Transpose', 'Tuning', '64'], ...kept(8, 1), on(9, 1, 'Local control', 'MIDI'), [10, 0, 0, 127, 0, 'Channel', 'MIDI', 'basicChannel'], ...kept(11, 5),
  [16, 0, 0, 4, 0, 'Velocity curve', 'Keyboard', 'velocity4'], [17, 0, 1, 127, M, 'Fixed velocity', 'Keyboard', null, { fixed: true }], on(18, 1, 'Program change', 'MIDI'), on(19, 1, 'Bank select', 'MIDI'), ...kept(20, 1), [21, 0, 0, 1, 1, 'MIDI connection', 'MIDI', 'port'], ...kept(22, 5),
  on(27, 1, 'Sliders', 'Panel'), [28, 0, 0, 7, 2, 'Slider pop-up time', 'Panel', 'popup'], amount(29, 127, 'Audio input volume', 'Audio input'), ...kept(30, 3), amount(33, 0, 'Performance at power on', 'Panel', null, { memory: true }), [34, 0, 0, 7, 6, 'Screen contrast', 'Panel', 'one'],
  ...[['Part buttons', 35], ['Voice buttons', 36], ['Audio buttons', 37], ['Transpose buttons', 38], ['Effect buttons', 39]].map(([l, i]) => on(i, 1, l, 'Panel lock locks')), ...kept(40, 4),
  [44, 0, 0, 100, 88, 'Foot switch', 'Pedals', 'switchCc'], [45, 0, 0, 95, 4, 'Foot controller 2', 'Pedals', 'pedalCc', { cp4: true }], [46, 0, 0, 95, 11, 'Foot controller 1', 'Pedals', 'pedalCc'], [47, 0, 0, 2, 0, 'Sustain pedal', 'Pedals', 'sustain'],
];
const clock = [[0, 0, 0, 2, 2, 'MIDI clock', 'Metronome and clock', 'clock'], ...kept(1, 5), on(6, 1, 'Starts with the clock', 'Metronome and clock'), [7, 0, 0, 8, 1, 'Count-in', 'Metronome and clock', 'countIn'], on(8, 1, 'Sends MIDI clock', 'Metronome and clock'), ...kept(9, 7)];
const masterEq = [[0, 4, 40, 12, 'Low', 1], [4, 14, 54, 20, 'Low mid'], [8, 14, 54, 28, 'Mid'], [12, 14, 54, 44, 'High mid'], [16, 28, 58, 52, 'High', 1]].flatMap(([at, min, max, def, w, shelf]) => [
  ...kept(at, 1), [at + 1, 0, min, max, def, `${w} frequency`, 'Master EQ', 'bandFreq', { lowBand: at === 0, cp4: / mid$/.test(w) }], [at + 2, 0, 1, 120, 7, `${w} Q`, 'Master EQ', 'tenth', shelf ? { peak: true } : { cp4: / mid$/.test(w) }], shelf ? [at + 3, 0, 0, 1, 0, `${w} shape`, 'Master EQ', 'shelf', { lowShape: at === 0 }] : [at + 3, 0, 0, 127, 0]]);
const COMP = new Map(MOX.ins['8.32'][2].map((r) => [r[0], r])), C = 'Master compressor', compStart = '16 96 3 40 15 90 3 39 4 90 3 39 52 96 6'.split(' ').map(Number);
const compRow = (i, l, group) => { const [, , min, max, , f] = COMP.get(i); return [4 + 2 * i, 1, min, max, compStart[i], l, group, typeof f === 'number' ? `mox${f}` : f ?? null]; };
const masterComp = [...kept(0, 1, 8), ...kept(1, 1, 33), [2, 0, 0, 6, 0, 'Preset', C, 'compPreset', { loads: true }], ...kept(3, 1), ...['Low', 'Mid', 'High'].flatMap((w, b) => ['Attack', 'Threshold', 'Ratio', 'Gain'].map((l, i) => compRow(4 * b + i, l, `${w} band`))),
  compRow(12, 'Low to mid frequency', C), compRow(13, 'Mid to high frequency', C), compRow(14, 'Release', C), [34, 1, 0, 16383, 0], ...kept(36, 2), on(38, 0, 'Compressor', C), ...kept(39, 1)];

// ------------------------------------------------------------------ performance
const K = 'Keyboard', common = [
  ...[...'Init Perf '].map((c, i) => [i, 0, 32, 127, c.charCodeAt(0)]), ...kept(10, 4), on(14, 0, 'Layer', K, { not: 1 }), on(15, 0, 'Split', K, { not: -1 }), [16, 0, 1, 127, 60, 'Split point', K, 'note'], on(17, 0, 'Zones', K), cc(18, 1, 'Foot switch mode', K, 'latch'), ...kept(19, 3),
  [22, 1, 5, 300, 90, 'Tempo', 'Tempo', null], [24, 0, 0, 47, 3, 'Beat', 'Tempo', 'beat'], amount(25, 100, 'Click volume', 'Tempo'), ...kept(26, 3), [29, 0, 0, 6, 3, 'Insertion effects of', K, null, { effectParts: true }],
];
const V = 'Voice', P = 'Play', S = 'Sound', L = 'LFO and modulation wheel', E = 'Controllers to effects', part = [
  ...kept(0, 1, 63), ...kept(1, 1), amount(2, 0, 'Voice', V, null, { voice: true }), ...kept(3, 1), [4, 0, 0, 1, 1, 'Mode', P, 'mono'], ...kept(5, 1), ...kept(6, 1, 127), cc(7, 6, 'Micro tuning', 'Tuning', 'micro'), cc(8, 11, 'Tuning root', 'Tuning', 'root', { root: true }), ...kept(9, 2),
  amount(11, M, 'Velocity depth', P), amount(12, M, 'Velocity offset', P), amount(13, 100, 'Volume', V), [14, 0, 1, 127, M, 'Pan', V, 'pan'], [15, 0, 0, 12, 2, 'Bend range', P], [16, 3, 0, 255, 128, 'Detune', 'Tuning', 'detune'], amount(18, 40, 'Reverb send', V), amount(19, 0, 'Chorus send', V), ...kept(20, 1),
  [21, 0, 40, 88, M, 'Note shift', 'Tuning', '64'], amount(22, M, 'Cutoff', S, '64'), amount(23, M, 'Resonance', S, '64'), ...kept(24, 1), on(25, 0, 'Portamento', P), amount(26, M, 'Portamento time', P), [27, 0, 0, 1, 1, 'Portamento mode', P, 'porta'], ...kept(28, 1),
  amount(29, M, 'LFO speed', L, '64'), amount(30, M, 'LFO pitch depth', L, '64'), amount(31, M, 'LFO delay', L, '64'), ...kept(32, 5), ...['Attack', 'Decay', 'Release'].map((l, i) => amount(37 + i, M, l, S, null, { quarter: true })), [40, 0, 48, 80, M, 'Key-off volume', S, '64', { of: 'keyOff' }], ...kept(41, 1),
  [42, 0, 61, 67, M, 'Striking position', S, 'strike', { of: 'strike' }], amount(43, 127, 'Gain', V), ...kept(44, 2), amount(46, 10, 'Wheel to pitch', L), amount(47, 0, 'Wheel to filter', L), amount(48, 0, 'Wheel to volume', L), ...kept(49, 3),
  cc(52, 4, 'Pitch bend', E, 'toEffect'), cc(53, 4, 'Modulation wheel', E, 'toEffect'), cc(54, 5, 'Foot controller 1', E, 'toEffect'), cc(55, 5, 'Foot controller 2', E, 'toEffect', { cp4: true }), cc(56, 2, 'Foot switch', E, 'toEffectSwitch'), ...kept(57, 4),
  ...['Program change', 'Bank select', 'Controllers', 'Pitch bend', 'Modulation wheel', 'Foot controller 1', 'Foot controller 2', 'Foot switch', 'Sustain pedal', 'Volume', 'Pan'].map((l, i) => on(61 + i, 1, l, 'Receives', i === 6 ? { cp4: true } : undefined)),
];
/** An effect block: type, preset, 16 settings of two bytes, its switch at `sw`. */
const effect = (slot, word, code, size, sw, sound) => {
  const v = startValues(slot, code), [msb, lsb] = code.split('.').map(Number);
  return [[0, 6, 0, 0x7f7f, msb << 8 | lsb, 'Type', word], slot === 'rev' ? kept(2, 1)[0] : [2, 0, 0, 127, 0, 'Preset', word, null, { preset: true }], ...kept(3, 1), ...range(16).map((i) => [4 + 2 * i, 1, 0, 16383, v[i], `Setting ${i + 1}`, word, null, { fx: i }]), ...kept(36, sw - 36), on(sw, sound, word, word), ...kept(sw + 1, size - sw - 1)];
};
const Z = 'Zone', zone = [
  [0, 0, 0, 31, 16, 'Channel', Z, null, { zone: true }], [1, 0, 61, 67, M, 'Octave', Z, '64'], [2, 0, 53, 75, M, 'Transpose', Z, '64'], amount(3, 0, 'Lowest key', Z, 'note'), amount(4, 127, 'Highest key', Z, 'note'), ...kept(5, 2), amount(7, 127, 'Volume', 'MIDI sound'), amount(8, M, 'Pan', 'MIDI sound', 'pan'),
  amount(9, 0, 'Bank MSB', 'MIDI sound', null, { number: true }), amount(10, 0, 'Bank LSB', 'MIDI sound', null, { number: true }), amount(11, 0, 'Program', 'MIDI sound', null, { program: true }), [12, 0, 0, 15, 15, 'Sends', 'Sends', null, { bits: [[0, 'Bank select'], [1, 'Program change'], [2, 'Volume'], [3, 'Pan']] }],
  [13, 0, 0, 63, 63, 'Sends', 'Sends', null, { bits: [[0, 'Pitch bend'], [1, 'Modulation wheel'], [2, 'Foot controller 1'], [3, 'Foot controller 2', true], [4, 'Foot switch'], [5, 'Sustain pedal']] }], cc(14, 3, 'Slider', Z, null, { slider: true }), ...kept(15, 1),
];

/** Every block: the address of its first byte and its rows. */
const ROWS = {
  '000000': system, '000500': clock, '002000': masterEq, '002100': masterComp, 360000: common, 360100: effect('rev', 'Reverb', '1.0', 40, 38, 1), 360200: effect('cho', 'Chorus', '3.16', 41, 39, 0), 370000: part,
  380000: effect('ins', 'Insertion A', '0.0', 40, 38, 1), 390000: effect('ins', 'Insertion B', '0.0', 40, 38, 1), '3a0000': zone,
};
const SIZES = [1, 2, 4, 2, 4, 0, 2], blocks = {}, labels = {};
for (const [base, rows] of Object.entries(ROWS)) {
  const last = rows.at(-1);
  blocks[base] = [1, last[0] + SIZES[last[1]], rows.map(([off, lay, min, max, def, , , f]) => [off, lay, min, max, def, ...(f ? [f] : [])])];
  labels[base] = Object.fromEntries(rows.filter((r) => r[5]).map((r) => [r[0].toString(16), [r[5], r[6], r[8] ?? {}]]));
}
export { blocks as BLOCKS, labels as LABELS };
