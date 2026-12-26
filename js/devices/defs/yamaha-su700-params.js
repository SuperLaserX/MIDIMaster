// Yamaha SU700: what its values mean and how it shows them: the settings of a track in a scene, the effects and their formats, and the
// functions of recorded events. Ranges and texts read from the operating system 1.03 on its own screen (docs/devices/yamaha-su700.md). No DOM.

import { FN } from './yamaha-su700-files.js';
import { EFFECTS } from './yamaha-su700-effects.js';
export { EFFECTS };

const signed = (v) => (v > 0 ? `+${v}` : String(v));
const panText = (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const FREQ = '32 36 40 45 50 56 63 70 80 90 100 110 125 140 160 180 200 225 250 280 315 355 400 450 500 560 630 700 800 900 1.0k 1.1k 1.2k 1.4k 1.6k 1.8k 2.0k 2.2k 2.5k 2.8k 3.2k 3.6k 4.0k 4.5k 5.0k 5.6k 6.3k 7.0k 8.0k 9.0k 10k 11k 12k 14k 16k'.split(' ');
/** The frequency list of the equalizer: value 4 is 32 Hz, 58 is 16 kHz. */
export const freqText = (v) => { const t = FREQ[v - 4]; return t ? (t.endsWith('k') ? `${t.slice(0, -1)} kHz` : `${t} Hz`) : `(${v})`; };
const freqs = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, freqText(from + i)]);
export const BEATS = [[0, 'Off'], [1, '1/32'], [2, '1/16'], [3, '1/8'], [4, '1/4'], [5, '1/2'], [6, '1/1']];

/** The settings of a track that a scene keeps: { key, label, group, min, max, zero, text or options, fn (its event), cc (its place among CONTROLS) } */
export const PARAMS = [
  { key: 'level', label: 'Level', group: 'Mix', min: 0, max: 127, fn: FN.level, cc: 0 },
  { key: 'pan', label: 'Pan', group: 'Mix', min: 0, max: 127, zero: 64, text: panText, fn: FN.pan, cc: 1 },
  { key: 'cutoff', label: 'Filter cutoff', group: 'Filter', min: 0, max: 127, fn: FN.cutoff, cc: 12 },
  { key: 'resonance', label: 'Resonance', group: 'Filter', min: 0, max: 127, fn: FN.resonance, cc: 13 },
  { key: 'attack', label: 'Attack', group: 'Sound', min: 0, max: 127, fn: FN.attack, cc: 3 },
  { key: 'release', label: 'Release', group: 'Sound', min: 0, max: 127, fn: FN.release, cc: 4 },
  { key: 'pitch', label: 'Pitch', group: 'Sound', min: -128, max: 127, text: signed, fn: FN.pitch, cc: 2, title: 'Raises or lowers the sound; how far a step goes is not in semitones' },
  { key: 'sampleLength', label: 'Sample length', group: 'Sound', min: -64, max: 63, text: signed, fn: FN.sampleLength, cc: 5, only: 'loop', title: 'Loop tracks only' },
  { key: 'timing', label: 'Groove timing', group: 'Groove', min: -100, max: 100, text: signed, fn: FN.timing },
  { key: 'beat', label: 'Groove beat', group: 'Groove', min: 0, max: 6, options: BEATS, title: 'The beat that Groove timing moves' },
  { key: 'velocity', label: 'Groove velocity', group: 'Groove', min: -100, max: 100, text: signed, fn: FN.velocity },
  { key: 'gate', label: 'Groove gate time', group: 'Groove', min: -100, max: 100, text: signed, fn: FN.gate },
  { key: 'lfoSpeed', label: 'LFO speed', group: 'LFO', min: 0, max: 127, fn: FN.lfoSpeed, cc: 6 },
  { key: 'lfoAmp', label: 'LFO amp depth', group: 'LFO', min: 0, max: 127, fn: FN.lfoAmp, cc: 7 },
  { key: 'lfoFilter', label: 'LFO filter depth', group: 'LFO', min: 0, max: 127, fn: FN.lfoFilter, cc: 8 },
  { key: 'lfoPitch', label: 'LFO pitch depth', group: 'LFO', min: 0, max: 127, fn: FN.lfoPitch, cc: 9 },
  { key: 'eqHigh', label: 'EQ high gain', group: 'EQ', min: 0, max: 127, zero: 64, text: (v) => signed(v - 64), fn: FN.eqHigh, cc: 10 },
  { key: 'eqHighFreq', label: 'EQ high frequency', group: 'EQ', min: 28, max: 58, options: freqs(28, 58), fn: FN.eqHighFreq },
  { key: 'eqLow', label: 'EQ low gain', group: 'EQ', min: 0, max: 127, zero: 64, text: (v) => signed(v - 64), fn: FN.eqLow, cc: 11 },
  { key: 'eqLowFreq', label: 'EQ low frequency', group: 'EQ', min: 4, max: 40, options: freqs(4, 40), fn: FN.eqLowFreq },
];
export const GROUPS = [...new Set(PARAMS.map((p) => p.group))];
export const param = (key) => PARAMS.find((p) => p.key === key);
export const paramText = (p, v) => p.options?.find(([x]) => x === v)?.[1] ?? p.text?.(v) ?? String(v);

/** Master and audio in have their level, pan and EQ in the effect record: [label, byte, lowest, highest, text, options] */
export const BUS = [
  { label: 'Level', at: 6, min: 0, max: 127 }, { label: 'Pan', at: 5, min: 0, max: 127, text: panText },
  { label: 'EQ high gain', at: 7, min: 0, max: 127, text: (v) => signed(v - 64), master: true }, { label: 'EQ high frequency', at: 9, options: freqs(28, 58), master: true },
  { label: 'EQ low gain', at: 8, min: 0, max: 127, text: (v) => signed(v - 64), master: true }, { label: 'EQ low frequency', at: 10, options: freqs(4, 40), master: true },
];

// ---- Settings of a track that all scenes share ------------------------------------------------------------------------
export const FILTERS = [[0, 'Low pass'], [1, 'Band pass'], [2, 'High pass'], [3, 'Band eliminate']];
export const WAVES = [[0, 'Saw down'], [1, 'Saw up'], [2, 'Triangle'], [3, 'Square']];
export const MODES = { loop: [[0, 'Slice'], [1, 'Change pitch']], other: [[0, 'Normal'], [1, 'Change pitch']] };
export const OUTPUTS = [[0, 'Stereo out'], ...[1, 2, 3, 4, 5, 6].map((n) => [n, `Assignable ${n}`]), [7, 'Assignable 1+2'], [8, 'Assignable 3+4'], [9, 'Assignable 5+6']];
export const ASSIGN = [[0, 'Multi'], [1, 'Single']];
export const PADS = [[0x3c, 'Play'], [0x12, 'On / mute'], [0x13, 'Loop restart']];
export const CHANNELS = [[16, 'Off'], ...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)])];

// ---- Effects ------------------------------------------------------------------------------------------------------------
const two = (v) => String(v).padStart(2, '0');
const side = (a, b) => (v) => (v === 64 ? `${a} = ${b}` : v < 64 ? `${a}${two(64 - v)} > ${b}` : `${a} < ${b}${two(v - 64)}`);
const DIVIDE = ['1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/64', '1/128', '1/256'], ABC = ['A', 'B', 'C', 'D'];
const ms = (list) => list.map((v) => `${v} ms`);
/** How the unit shows a value, by the format number of its tables; a list where it shows words. */
const LISTS = {
  0x4d: ABC, 0x4f: DIVIDE, 0x4a: ['Normal', 'Inverse'], 0x50: ['Off', 'Wet', 'Dry'], 0x3f: ['Off', 'Stack', 'Combo', 'Tube'], 0x49: ['L <> R', 'L > R', 'L < R', 'Turn left', 'Turn right', 'L / R'], 0x44: ['Mono', 'Stereo'], 0x4b: ['L', 'R', 'L/R'],
  0x6a: ms([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 23, 26, 30, 35, 40]), 0x40: ms([10, 15, 25, 35, 45, 55, 65, 75, 85, 100, 115, 140, 170, 230, 340, 680]), 0x41: ['1.0', '1.5', '2.0', '3.0', '5.0', '7.0', '10.0', '20.0'],
};
const SHOWN = { 0x06: String, 0x04: (v) => signed(v - 64), 0x45: (v) => signed(v - 64), 0x3e: side('D', 'W'), 0x4c: side('E', 'R'), 0x42: (v) => `${v - 127} dB`, 0x43: (v) => `${signed((v - 64) * 3)}°` };
export const effectOptions = ([, , min, max, fmt]) => (LISTS[fmt] ? LISTS[fmt].slice(min, max + 1).map((t, i) => [min + i, t]) : null);
export const effectText = ([, , , , fmt], v) => LISTS[fmt]?.[v] ?? SHOWN[fmt]?.(v) ?? String(v);
/** The 13 bytes of an effect slot: +1 the type, +3 five values, +8 level, +9 pan, +11 and +12 sends to the slots behind it. */
export const SLOT = { type: 1, values: 3, level: 8, pan: 9, sends: [11, 12] };
export function setEffect(slot, type) { slot[SLOT.type] = type; slot.set(EFFECTS[type][2], SLOT.values); }
export { panText };

// ---- Events -------------------------------------------------------------------------------------------------------------
/** Its eight scenes, as its screen names them. */
export const SCENES = [...'TABCDEFG'].map((l, i) => [i, `Scene ${l}`]);
/** Pieces of a beat (1024) that a roll repeats after. */
export const ROLLS = ['1/32 a', '1/32', '1/16', '1/8', '1/4', '1/2', '1/1', '1/48', '1/24', '1/12', '1/6', '1/3', '2/3', '3/64', '3/32', '3/16', '3/8', '3/4', '3/2'];
const RIBBON_EFFECT = [0, 1, 2].map((i) => [0x80 + i, `Effect ${i + 1}`]);
/** What the ribbon of a track can do: a function, by its number. */
export const RIBBON = [...PARAMS.filter((p) => p.fn).map((p) => [p.fn, p.label]), [FN.roll, 'Roll'], [0x20, 'Scratch'], ...RIBBON_EFFECT];
const s8 = (v) => (v << 24) >> 24, s16 = (v) => (v << 16) >> 16;
/** The number an event holds for a setting of the unit, and back. */
export function eventValue(fn, value) {
  if (fn === FN.timing) return s8(value >> 8);
  if (fn === FN.pitch || fn === FN.gate || fn === FN.velocity) return s8(value);
  if (fn === FN.sampleLength) return s16(value);
  return value & 127;
}
export function toEvent(fn, v, old = 2) {
  if (fn === FN.timing) return ((v & 255) << 8) | (old & 255);
  if (fn === FN.pitch || fn === FN.gate || fn === FN.velocity) return v & 255;
  return v & 0xffff;
}
