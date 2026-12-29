// Siel DK-70: the 22 bytes of a program, its messages and the sequencer memory, as the unit's own program (ROM C000) reads and writes
// them (docs/devices/siel-dk70.md). One set of waves and one filter; in Double mode two oscillators, each with its own amplifier.
import { sequencer } from './siel-sequencer.js';
export const NAME = 'DK-70', SIZE = 22, PROGRAMS = 100, SEQ_SIZE = 1625, SEQ_AT = 0x21a7, SEQ = 100, SEQ_OUT = 96;
export const progName = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ messages
const ID = 0x21, DATA = 4;
/** Programs 0-99, and 100: the sequencer memory. */
export const request = (n) => [0xf0, ID, 0x00, n, 0xf7];
export const isOurs = (b) => b[0] === 0xf0 && b[1] === ID && (b[2] === 0 || b[2] === DATA) && b[b.length - 1] === 0xf7;
export const isRequest = (b) => isOurs(b) && b[2] === 0 && b.length === 5 && b[3] <= SEQ;
const isData = (b, size) => isOurs(b) && b[2] === DATA && b.length === 6 + 2 * size && b.subarray(5, -1).every((x) => x < 16);
export const isProgram = (b) => isData(b, SIZE) && b[3] < PROGRAMS;
export const isSequence = (b) => isData(b, SEQ_SIZE) && b[3] === SEQ;
const wrap = (n, flag, bytes) => { const m = new Uint8Array(6 + 2 * bytes.length); m.set([0xf0, ID, DATA, n, flag]); bytes.forEach((v, i) => { m[5 + 2 * i] = v & 15; m[6 + 2 * i] = v >> 4; }); m[m.length - 1] = 0xf7; return m; };
const unwrap = (m) => Uint8Array.from({ length: (m.length - 6) / 2 }, (_, i) => m[5 + 2 * i] | (m[6 + 2 * i] << 4));
export const programMessage = (n, d) => wrap(n, 0, d.subarray(0, SIZE));
export const programOf = (m) => unwrap(m);
// the unit sends its sequencer memory from the last byte to the first; here it runs from the first
export const sequenceMessage = (d) => wrap(SEQ, 1, Uint8Array.from(d).reverse());
export const sequenceOf = (m) => unwrap(m).reverse();
export { PPQ, LOW, HIGH, HEAD, keyName } from './siel-sequencer.js';
export const { readSequence, writeSequence, emptySequence } = sequencer(NAME, SEQ_AT, SEQ_SIZE);

// ------------------------------------------------------------------ places in the program
const lo = (i) => [(d) => d[i] & 15, (d, v) => { d[i] = (d[i] & 0xf0) | v; }];
const hi = (i) => [(d) => d[i] >> 4, (d, v) => { d[i] = (d[i] & 15) | (v << 4); }];
const bits = (i, at, n = 1, plus = 0) => { const m = (1 << n) - 1; return [(d) => ((d[i] >> at) & m) + plus, (d, v) => { d[i] = (d[i] & ~(m << at)) | (((v - plus) & m) << at); }]; };
const not = ([get, set]) => [(d) => 1 - get(d), (d, v) => set(d, 1 - v)];
/** Cutoff: 0 to 75 in steps of 2, 76 to 99 in steps of 4. */
const cutoff = [(d) => (d[18] <= 0x96 ? d[18] >> 1 : Math.min(99, 75 + ((d[18] - 0x96) >> 2))), (d, v) => { d[18] = v <= 75 ? 2 * v : 0x9a + 4 * (v - 76); }];
const SAW = [[0xbf, 0x47], [0xf0, 0x7b], [0x00, 0xbf]]; // what the unit puts in the place of the square levels for saw 16', 8', 4'
const waveBits = bits(20, 2, 2), footBits = bits(20, 4, 2, 1), fill = (d, pair) => { [d[0], d[1]] = pair; };
/** The unit puts new values into the levels when the wave changes. */
const wave = [(d) => Math.min(2, waveBits[0](d)), (d, v) => { waveBits[1](d, v); if (v === 2) { const f = Math.min(3, footBits[0](d)); footBits[1](d, f); fill(d, SAW[f - 1]); } else fill(d, [0xff, 0xff]); }];
const foot = [(d) => Math.min(3, footBits[0](d)), (d, v) => { footBits[1](d, v); fill(d, SAW[v - 1]); }];

export const ON_OFF = [[0, 'Off'], [1, 'On']];
const pick = (...t) => ({ options: t, control: 'list' }), sw = { options: ON_OFF, control: 'switch' }, k15 = { min: 0, max: 15 }, level = { ...k15, twice: true };
const DELAY = { ...pick([1, 'Manual'], [2, 'Auto']), help: 'Auto: the level moves from the initial to the final level in the delay time. Manual: it moves when Depth is on.' };
const SQUARE = { ...k15, when: (d) => wave[0](d) === 1 }, DOUBLE = { ...k15, when: (d) => mode[0](d) === 2 && wave[0](d) > 0 }, SOUNDS = { ...k15, when: (d) => wave[0](d) > 0 }, twice = { twice: true };
const mode = bits(21, 3, 1, 1), chorus = not(bits(19, 0));
/** [number on the panel, label, place, look]; the number also gives the controller. */
const LIST = [
  ['Oscillator', [
    [62, 'Waves', wave, { ...pick([0, 'Off'], [1, 'Square'], [2, 'Saw']), relayout: true, help: 'A new wave sets the levels of the square wave to 15.' }],
    [63, 'Saw foot', foot, { ...pick([1, '16\''], [2, '8\''], [3, '4\'']), when: (d) => wave[0](d) === 2 }],
    [64, 'Square 16\'', lo(0), SQUARE], [65, 'Square 8\'', hi(0), SQUARE], [66, 'Square 4\'', lo(1), SQUARE], [67, 'Square 2\'', hi(1), SQUARE],
    [8, 'DCO mode', mode, { ...pick([1, 'Whole'], [2, 'Double']), relayout: true, help: 'Double: two oscillators for each key. Amplifier B is for the second one.' }],
    [21, 'Interval', [(d) => Math.min(61, d[13]), (d, v) => { d[13] = v; }], { min: 0, max: 61, unit: ' semitones', help: 'Of the second oscillator.' }],
    [22, 'Fine tune', hi(19), { ...k15, when: (d) => !chorus[0](d), help: 'The speed of a slow up and down movement, 0: none. The chorus is the same movement at speed 2, so the unit has this only while the chorus is off.' }],
  ]],
  ['Noise', [[23, 'Level', lo(12), k15], [24, 'Destination', bits(19, 2, 1, 1), pick([1, 'VCA'], [2, 'VCF'])]]],
  ['Amplifier A', [[1, 'Attack', lo(4), SOUNDS], [2, 'Decay', hi(4), SOUNDS], [3, 'Break point', hi(9), { ...SOUNDS, ...twice }], [4, 'Slope', lo(3), SOUNDS], [5, 'Sustain', lo(9), { ...SOUNDS, ...twice }], [6, 'Release', hi(3), SOUNDS], [7, 'Damper pedal', bits(21, 4), sw]]],
  ['Amplifier B', [[11, 'Attack', lo(6), DOUBLE], [12, 'Decay', hi(6), DOUBLE], [13, 'Break point', hi(10), { ...DOUBLE, ...twice }], [14, 'Slope', lo(5), DOUBLE], [15, 'Sustain', lo(10), { ...DOUBLE, ...twice }], [16, 'Release', hi(5), DOUBLE], [17, 'Damper pedal', bits(21, 5), { ...sw, when: (d) => mode[0](d) === 2 }]]],
  ['Filter', [
    [71, 'Cutoff', cutoff, { min: 0, max: 99 }], [72, 'Resonance', lo(14), k15], [75, 'Envelope', hi(12), { ...k15, help: 'How much the filter envelope opens the filter.' }],
    [73, 'Key track', bits(20, 0, 2), pick([0, 'Off'], [1, 'Half'], [2, 'Full'])], [74, 'Trigger', bits(20, 6, 1, 1), { ...pick([1, 'Single'], [2, 'Multi']), help: 'Single: the envelope starts again only after all keys were up. Multi: it starts with every key.' }],
    [31, 'Attack', lo(8), k15], [32, 'Decay', hi(8), k15], [33, 'Break point', hi(11), level], [34, 'Slope', lo(7), k15], [35, 'Sustain', lo(11), level], [36, 'Release', hi(7), k15],
  ]],
  ['LFO 1 to pitch', [[51, 'Frequency', lo(2), k15], [53, 'Initial level', hi(15), k15], [52, 'Final level', hi(16), k15], [54, 'Delay time', hi(17), k15], [55, 'Delay mode', bits(21, 0, 1, 1), DELAY]]],
  ['LFO 2 to filter', [[46, 'Waves', bits(20, 7, 1, 1), pick([1, 'Triangle'], [2, 'Square'])], [41, 'Frequency', hi(2), k15], [43, 'Initial level', lo(15), k15], [42, 'Final level', lo(16), k15], [44, 'Delay time', lo(17), k15], [45, 'Delay mode', bits(21, 1, 1, 1), DELAY]]],
  ['Output', [[81, 'Chorus', chorus, { ...sw, relayout: true }], [82, 'Volume', hi(14), k15]]],
];
/** Controller of a setting, by its number on the panel. */
export const ccOf = (n) => n + (n < 7 ? 11 : n < 10 ? 12 : n < 17 ? 10 : n === 17 ? 11 : [0, 0, 8, 2, -1, -5, -11, -14, -19][Math.floor(n / 10)]);
export const PARAMS = LIST.flatMap(([group, list]) => list.map(([num, label, [get, set], { when, ...look }]) => ({ key: `p${progName(num)}`, label, num, group, offset: 0, get, set, ...look, ...(when ? { visible: when, dynamic: (d) => ({ hidden: !when(d) }) } : {}) })));
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
export const GROUPS = LIST.map(([g]) => g);
export const lowest = (p) => (p.options ? p.options[0][0] : p.min), highest = (p) => (p.options ? p.options.at(-1)[0] : p.max);

export const channel = (ctx) => (ctx?.channel ?? 0) & 15;
const say = (ctx, p, ...values) => values.map((v) => Uint8Array.from([0xb0 | channel(ctx), ccOf(p.num), v & 127]));
/** One setting. careful: the unit has a 0 there. Break points and sustains: while the unit has a 0 (many of its factory programs do) each
 *  value lands one too high, until a 15 went through. From a controller it makes 1 of a 0: only a program that is stored keeps the 0. */
export const valueMessages = (ctx, p, v, careful = false) => say(ctx, p, ...(!p.twice || !careful ? [v] : v === 15 ? [15, 14, 15] : [15, v]));
/** Settings of a program that hold such a 0. */
export const zeros = (d) => PARAMS.filter((p) => p.twice && !p.get(d)).map((p) => p.key);
/** The whole program as controllers. The unit takes some settings only with a wave, in Double mode or without the chorus: these three come first and last. */
export function editMessages(ctx, d) {
  const gate = ['p62', 'p08', 'p81'].map((k) => BY_KEY.get(k)), open = [gate[0].get(d) || 1, 2, 0], hidden = (p) => /^p6[3-7]$/.test(p.key) && !p.visible(d);
  return [...gate.flatMap((p, i) => say(ctx, p, open[i])), ...PARAMS.filter((p) => !gate.includes(p) && !hidden(p)).flatMap((p) => valueMessages(ctx, p, p.get(d), true)), ...gate.flatMap((p, i) => (p.get(d) === open[i] ? [] : say(ctx, p, p.get(d))))];
}
/** The same sound with only the values that the unit's own settings can make. */
export function tidy(d) { const e = Uint8Array.from(d.subarray(0, SIZE)), w = BY_KEY.get('p62'), pair = [d[0], d[1]], on = w.get(e); w.set(e, on); if (on === 1) fill(e, pair); for (const p of PARAMS) if (p !== w && !/^p6[3-7]$/.test(p.key)) p.set(e, Math.min(highest(p), p.get(e))); return e; }
/** Every setting of both the same? (a cutoff between two steps counts as the nearest one, hidden settings do not count) */
export const sameSound = (a, b) => PARAMS.every((p) => (p.visible && !p.visible(a) && !p.visible(b)) || heard(p, a) === heard(p, b));
const heard = (p, d) => (p.twice ? Math.max(1, p.get(d)) : p.get(d));

/** A plain saw. */
export function initProgram() {
  const d = new Uint8Array(SIZE);
  for (const [k, v] of Object.entries({ 63: 2, 62: 2, '08': 2, 21: 0, 22: 3, 23: 0, 24: 1, '01': 0, '02': 8, '03': 12, '04': 8, '05': 12, '06': 4, '07': 1, 11: 0, 12: 8, 13: 12, 14: 8, 15: 12, 16: 4, 17: 1, 71: 80, 72: 0, 75: 4, 73: 1, 74: 2, 31: 0, 32: 8, 33: 8, 34: 8, 35: 6, 36: 4, 51: 8, 53: 0, 52: 0, 54: 0, 55: 2, 46: 1, 41: 8, 43: 0, 42: 0, 44: 0, 45: 2, 81: 0, 82: 12 })) BY_KEY.get(`p${k}`).set(d, v);
  return d;
}
