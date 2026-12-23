// Korg Trinity series: every parameter of programs, combinations, multis, drum kits and global settings. Places, ranges and change
// numbers from the TR-Rack's own parameter table (OS 1.04), its display texts where it has a page; the program's voice has none
// on the TR-Rack, so its value names are those of the Trinity's screens (OS 2.41).

import { programList } from '../generic/program-list.js';
import { charRange } from '../generic/namefield.js';
import { noteName } from '../../core/music.js';
import { SIZE, BANKS, COUNT, KITS, slotName, kitName, text, putText } from './korg-trinity-codec.js';
import * as F from './korg-trinity-fx.js';
import { MULTISAMPLES, DRUM_SAMPLES } from './korg-trinity-data.js';

const list = (...t) => t.map((x, i) => [i, x]);
const more = (n, what) => Array.from({ length: n }, (_, i) => `${what} ${i + 1}`);
/** What differs between the units: the banks a part's program can be in, and the samples (`set`, `drumSet`: how many are in the
 *  first bank of a sample word; the Trinity's second bank is its own flash memory, whose names it does not tell). */
export const TRRACK = { banks: 4, samples: MULTISAMPLES, set: 375, drums: DRUM_SAMPLES, drumSet: 259 };
export const TRINITY = { trinity: true, banks: 5, samples: [...MULTISAMPLES.slice(0, 375), ...more(100, 'Flash multisample')], set: 375, drums: [...DRUM_SAMPLES.slice(0, 258), ...more(200, 'Flash drum sample')], drumSet: 259 };
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const three = (v) => String(v).padStart(3, '0');

// ------------------------------------------------------------------ value names
export const AMS = ['OFF', 'OSC EG', 'Filter EG', 'Amp EG', 'OSC LFO', 'Filter LFO', 'Velocity', 'Note Number', 'Poly After', 'After Touch', 'Joy Stick(X)', 'Joy Stick(+Y)', 'Joy Stick(-Y)', 'Ribbon(X)', 'Ribbon(Z)',
  'Pedal(CC#04)', 'Value Slider(CC#18)', 'MIDI CC#19', 'SW1(CC#80)', 'SW2(CC#81)', 'Pedal SW(CC#82)', 'MIDI CC#83', 'Tempo', 'Filter EG 1', 'Amp EG 1', 'OSC LFO 1', 'Filter LFO 1'];
export const WAVES = ['Triangle 0', 'Triangle 90', 'Triangle 180', 'Triangle 270', 'Up Saw 0', 'Up Saw 180', 'Down Saw 0', 'Down Saw 180', 'Rectangle 0', 'Rectangle 180', 'Sine 0', 'Sine 180', 'Guitar', 'Random1', 'Random2', 'Random3', 'Random4', 'Random5', 'Random6'];
export const SCALES = ['Equal Temperament', 'Pure Major', 'Pure Minor', 'Arabic', 'Pythagoras', 'Werkmeister', 'Kirnberger', 'Slendro', 'Pelog', 'Octave User Scale', 'Stretch', 'All Range User Scale'];
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FILTERS = ['Low Pass', 'High Pass', 'Band Pass', 'Band Reject'];
export const SLOPES = [0, 1, 2, 3, 4, 6, 8, 10, 12, 18, 24, 30, 36, 48, 60, 72];
/** Note delay: the place in the unit's list <-> the byte (97 / 255: at note off). */
export const delayText = (v) => { if (v >= 97) return 'KEY OFF'; return `${v < 26 ? 2 * v : v < 41 ? 50 + 10 * (v - 25) : v < 57 ? 200 + 50 * (v - 40) : 1000 + 100 * (v - 56)} ms`; };
/** Pitch depths in semitones: fine steps in the middle. */
export function pitchText(v) {
  const a = Math.abs(v);
  const c = a <= 50 ? a : a <= 60 ? 50 + 5 * (a - 50) : 100 + 20 * (a - 60);
  return `${v < 0 ? '-' : v ? '+' : ''}${(c / 100).toFixed(2)}`;
}
/** Tune as the unit shows it: +00 [440.00Hz]. */
export const tuneText = (v) => `${v < 0 ? '-' : '+'}${String(Math.abs(v)).padStart(2, '0')} [${(440 * 2 ** (v / 1200)).toFixed(2)} Hz]`;

const S99 = { min: -99, max: 99, signed: true, format: signed };
const U99 = { min: 0, max: 99 };
const SRC = { options: list(...AMS), min: 0, max: 26 };
const PITCH = { min: -115, max: 115, signed: true, format: pitchText };
const KEY = { min: 0, max: 127, format: noteName };
const U127 = { min: 0, max: 127 };
const VEL = { min: 1, max: 127 };
const ONOFF = (shift) => ({ shift, bits: 1, options: list('OFF', 'ON') });
const OPT = (shift, bits, ...t) => ({ shift, bits, options: list(...t) });

// ------------------------------------------------------------------ names and categories
const chars = charRange(32, 126);
export const nameField = (at, more = {}) => ({
  length: 16, chars, help: '16 characters: letters, digits and signs', get: (d) => text(d, at, 16), set: (d, t) => putText(d, at, 16, t), ...more,
});
/** The category names the global settings hold, once read: [programs A, B, combinations A, B]. */
const CATEGORY_AT = [148, 404, 660, 916];
export const categories = { names: null };
export const readCategories = (global) => { categories.names = CATEGORY_AT.map((at) => Array.from({ length: 16 }, (_, i) => text(global, at + 16 * i, 16))); };
const categoryOptions = (which) => Array.from({ length: 16 }, (_, i) => { const n = categories.names?.[which]?.[i]; return [i, n ? `${String(i + 1).padStart(2, '0')}: ${n}` : String(i + 1).padStart(2, '0')]; });
export const category = (key, label, offset, shift, which, more) => ({ key, label, offset, shift, bits: 4, options: categoryOptions(which), dynamic: () => ({ options: categoryOptions(which) }), ...more });

// ------------------------------------------------------------------ program
export const OSC2 = 137; // the second oscillator's block after the first's
const mode = (d) => d[17] & 3;
/** Drums take the multisample's number as the kit's, at most the last. */
function setMode(d, v) {
  if (v === 2 && mode(d) !== 2) { const kit = Math.min(KITS - 1, ((d[33] & 0x7f) << 8) | d[34]); d[33] = 0; d[34] = kit; }
  d[17] = (d[17] & ~3) | v;
}
export const isDrums = (d) => mode(d) === 2;
/** A multisample's number in the unit's list <-> its word (375, then the rest in a bank of their own). */
export const FIRST_SET = 375;
export const toWord = (n) => (n < FIRST_SET ? n : 0x1000 | (n - FIRST_SET));
export const fromWord = (w, count = MULTISAMPLES.length) => { const n = w & 0xfff; return Math.max(0, Math.min(count - 1, (w >> 12) & 7 ? n + FIRST_SET : n)); };
const kitOptions = Array.from({ length: KITS }, (_, i) => [i, kitName(i)]);

// [byte, card, label, kind, page, item(, page and item of oscillator 2 when not page + the usual step)]
const mod = (at, card, page, item, amount = S99) => [[at, card, 'AMS', SRC, page, item], [at + 1, card, 'AMS Intensity', amount, page, item + 1]];
const lfo = (at, card, page, step) => [
  [at, card, 'Waveform', OPT(0, 5, ...WAVES), page, 0], [at + 2, card, 'Frequency', U99, page, 1], [at + 1, card, 'Offset', S99, page, 2], [at, card, 'Start', OPT(5, 2, 'Key On', 'Key Off', 'Both'), page, 3], [at, card, 'Key Sync', ONOFF(7), page, 4],
  [at + 3, card, 'Delay', U99, page, 5], [at + 4, card, 'Fade', S99, page, 6],
  ...(step ? [[at + 5, card, 'Frequency by Keyboard', S99, page, 7], [at + 6, card, 'Frequency by JS +Y', U99, page, 8]] : []),
  ...[[0, 'Frequency AMS', SRC], [1, 'Frequency AMS Intensity', S99]].map(([k, l, x]) => [at + 5 + (step ? 2 : 0) + k, card, l, x, page, (step ? 9 : 7) + k]),
];
const filter = (at, side, x) => {
  const f = `Filter ${side}`;
  const y = 8 * x;
  return [
    [at, f, 'Cutoff', U99, 8, 2 + 5 * x], [at + 1, f, 'Input Gain', U99, 8, 3 + 5 * x], [at + 2, f, 'Resonance', { min: 0, max: 31 }, 8, 4 + 5 * x], [at + 3, f, 'Resonance by Velocity', S99, 8, 5 + 5 * x],
    [at + 4, `${f} modulation`, 'EG Intensity', S99, 9, 18 + x], [at + 5, `${f} modulation`, 'EG Int. by Velocity', S99, 9, 16 + x], [at + 6, `${f} modulation`, 'LFO Intensity', S99, 9, 24 + x],
    [at + 7, `${f} modulation`, 'JS X', S99, 9, 4 + y], [at + 8, `${f} modulation`, 'After Touch', S99, 9, 5 + y],
    [at + 9, `${f} keyboard track`, 'Low Key', KEY, 9, y], [at + 10, `${f} keyboard track`, 'High Key', KEY, 9, 1 + y], [at + 11, `${f} keyboard track`, 'Low Ramp', S99, 9, 2 + y], [at + 12, `${f} keyboard track`, 'High Ramp', S99, 9, 3 + y],
    ...mod(at + 13, `${f} modulation`, 9, 6 + y),
  ];
};
const OSC_ROWS = {
  osc: [
    [36, 'Multisample', 'High Level', U127, 2, 2], [35, 'Multisample', 'Low Level', U127, 2, 5], [37, 'Multisample', 'High from Velocity', VEL, 2, 20],
    [38, 'Pitch', 'Octave', OPT(6, 2, '32\'', '16\'', '8\'', '4\''), 2, 7], [38, 'Pitch', 'Transpose', { shift: 0, bits: 5, signed: true, min: -12, max: 12, format: signed }, 2, 8], [39, 'Pitch', 'Tune', { size: 2, signed: true, min: -1200, max: 1200, format: (v) => `${signed(v)} cent` }, 2, 9],
    [42, 'Pitch', 'Keyboard Slope', { min: -10, max: 20, signed: true, format: (v) => `${v < 0 ? '-' : '+'}${(Math.abs(v) / 10).toFixed(1)}` }, 3, 0],
    [46, 'Pitch by controllers', 'JS +X', { min: -60, max: 12, signed: true, format: signed }, 3, 2], [48, 'Pitch by controllers', 'JS +X Step', OPT(0, 4, 'Continuous', '1/8', '1/4', '1/2', ...Array.from({ length: 12 }, (_, i) => String(i + 1))), 3, 3],
    [47, 'Pitch by controllers', 'JS -X', { min: -60, max: 12, signed: true, format: signed }, 3, 4], [48, 'Pitch by controllers', 'JS -X Step', OPT(4, 4, 'Continuous', '1/8', '1/4', '1/2', ...Array.from({ length: 12 }, (_, i) => String(i + 1))), 3, 5],
    [45, 'Pitch by controllers', 'Ribbon X', { min: -12, max: 12, signed: true, format: signed }, 3, 1], ...mod(49, 'Pitch by controllers', 3, 6, PITCH),
    [43, 'Pitch by OSC EG', 'EG Intensity', PITCH, 3, 8], [51, 'Pitch by OSC EG', 'by Velocity', S99, 3, 9], [52, 'Pitch by OSC EG', 'AMS', SRC, 3, 10], [53, 'Pitch by OSC EG', 'AMS Intensity', PITCH, 3, 11],
    [44, 'Pitch by LFO', 'LFO Intensity', PITCH, 3, 12], [63, 'Pitch by LFO', 'by JS +Y', U99, 3, 13], [64, 'Pitch by LFO', 'by After Touch', U99, 3, 14], [65, 'Pitch by LFO', 'AMS', SRC, 3, 15], [66, 'Pitch by LFO', 'AMS Intensity', PITCH, 3, 16],
    ...lfo(54, 'OSC LFO', 4, true),
  ],
  filter: [
    [67, 'Filter type', 'Routing', OPT(4, 2, 'Parallel', 'Serial', 'Single', 'Through'), 8, 0], [67, 'Filter type', 'Filter A', OPT(0, 2, ...FILTERS), 8, 1], [67, 'Filter type', 'Filter B', OPT(2, 2, ...FILTERS), 8, 6],
    ...filter(103, 'A', 0), ...filter(118, 'B', 1),
    ...['Start Level', 'Attack Time', 'Attack Level', 'Decay Time', 'Break Point', 'Slope Time', 'Sustain Level', 'Release Time', 'Release Level'].map((l, i) => [68 + i, 'Filter EG', l, i % 2 ? U99 : S99, 12, i]),
    ...['Attack', 'Decay', 'Slope', 'Release'].flatMap((l, i) => [[77 + i, 'Filter EG by keyboard and velocity', `${l} by Keyboard`, S99, 12, 9 + i], [81 + i, 'Filter EG by keyboard and velocity', `${l} by Velocity`, S99, 12, 13 + i]]),
    ...['Start', 'Attack', 'Break Point'].map((l, i) => [87 + i, 'Filter EG by keyboard and velocity', `${l} Level by Velocity`, S99, 12, 19 + i]),
    [85, 'Filter EG by AMS', 'Times AMS', SRC, 12, 17], [86, 'Filter EG by AMS', 'Times AMS Intensity', S99, 12, 18], [90, 'Filter EG by AMS', 'Cutoff EG Int. AMS', SRC, 9, 20], [91, 'Filter EG by AMS', 'Cutoff EG Int. AMS Int.', S99, 9, 21],
    ...lfo(92, 'Filter LFO', 13, false),
    [99, 'Filter LFO to cutoff', 'by JS -Y', U99, 9, 22], [100, 'Filter LFO to cutoff', 'by After Touch', U99, 9, 23], [101, 'Filter LFO to cutoff', 'AMS', SRC, 9, 26], [102, 'Filter LFO to cutoff', 'AMS Intensity', S99, 9, 27],
  ],
  amp: [
    [133, 'Amp', 'Level', U127, 16, 0], [138, 'Amp', 'by Velocity', S99, 16, 5], [139, 'Amp', 'by Amp LFO', S99, 16, 6], ...mod(140, 'Amp', 16, 7),
    [134, 'Amp keyboard track', 'Low Key', KEY, 16, 1], [135, 'Amp keyboard track', 'High Key', KEY, 16, 2], [136, 'Amp keyboard track', 'Low Ramp', S99, 16, 3], [137, 'Amp keyboard track', 'High Ramp', S99, 16, 4],
    ...['Start Level', 'Attack Time', 'Attack Level', 'Decay Time', 'Break Point', 'Slope Time', 'Sustain Level', 'Release Time'].map((l, i) => [142 + i, 'Amp EG', l, U99, 17, i]),
    ...['Attack', 'Decay', 'Slope', 'Release'].flatMap((l, i) => [[150 + i, 'Amp EG by keyboard and velocity', `${l} by Keyboard`, S99, 17, 8 + i], [154 + i, 'Amp EG by keyboard and velocity', `${l} by Velocity`, S99, 17, 12 + i]]),
    ...['Start', 'Attack', 'Break Point'].map((l, i) => [160 + i, 'Amp EG by keyboard and velocity', `${l} Level by Velocity`, S99, 17, 18 + i]),
    [158, 'Amp EG by AMS', 'Times AMS', SRC, 17, 16], [159, 'Amp EG by AMS', 'Times AMS Intensity', S99, 17, 17],
    [163, 'Output', 'Pan', { min: -1, max: 127, signed: true, format: F.panText }, 16, 11], [164, 'Output', 'Pan AMS', SRC, 16, 12], [165, 'Output', 'Pan AMS Intensity', S99, 16, 13], [166, 'Output', 'Send 1', U127, 16, 9], [167, 'Output', 'Send 2', U127, 16, 10],
  ],
};
const PAGE2 = { 3: 5, 4: 6, 8: 10, 9: 11, 12: 14, 13: 15, 16: 18, 17: 19 };
/** Sources each field leaves out (its own envelope or LFO and those already wired to it), by ID.SUB: the OS skips them. */
const UPTO = (n, ...more) => [...Array.from({ length: n }, (_, i) => i + 1), ...more];
const HIGH = [23, 24, 25, 26]; // Filter1 EG ... Filter1 LFO: for oscillator 2
const NOT = {
  '6.7': [1, 10], '2.6': [1, 4, 7, 10, 13, ...HIGH], '4.6': [1, 7, 10, 13], '2.10': UPTO(6, ...HIGH), '4.10': UPTO(6, ...HIGH), '2.15': [4, 9, 11, ...HIGH], '4.15': [4, 9, 11, 25], '3.9': [4, 7, 11, ...HIGH], '5.9': [4, 7, 11],
  '8.6': [2, 5, 9, 10, ...HIGH], '8.14': [2, 5, 9, 10, ...HIGH], '10.6': [5, 9, 10], '10.14': [5, 9, 10], '11.17': UPTO(7, 9, ...HIGH), '13.17': UPTO(7, 9, ...HIGH), '8.20': UPTO(6, ...HIGH), '10.20': UPTO(6, ...HIGH), '12.7': [5], '14.7': [5],
  '8.26': [5, 9, 12, ...HIGH], '10.26': [5, 9, 12], '15.7': [3, 6, ...HIGH], '17.7': [3, 6], '16.16': UPTO(7, 9), '18.16': UPTO(7, 9), '15.12': [1, 2, 3, 6, 9, ...HIGH], '17.12': [1, 2, 3, 6, 9, ...HIGH],
};
const sources = (page, item, at) => {
  const options = SRC.options.filter(([v]) => !NOT[`${page - 1}.${item}`].includes(v));
  // a sound may hold one all the same
  return { options, dynamic: (d) => (options.some(([v]) => v === d[at]) ? {} : { options: [...options, [d[at], AMS[d[at]] ?? String(d[at])]] }) };
};
/** Which parameters a drum program leaves to its kit (the unit ignores them). */
const DRUMS_IGNORE = new Set(['High Level|2', 'Low Level|2', 'High from Velocity|2']);

function voiceParams(V) {
  const out = [];
  const sampleOptions = V.samples.map((n, i) => [i, `${three(i)} ${n}`]);
  for (const o of [0, 1]) {
    for (const [part, rows] of Object.entries(OSC_ROWS)) {
      const section = `${part}${o + 1}`;
      const base = { section, osc: o };
      const off = (d) => o === 1 && mode(d) !== 1;
      const hide = (p, drums = false) => { const own = p.dynamic; return { ...p, dynamic: (d, ctx) => (off(d) || (drums && isDrums(d)) ? { hidden: true } : own ? own(d, ctx) : {}) }; };
      if (part === 'osc') {
        for (const [k, side, at, item] of [[0, 'High', 33, 0], [1, 'Low', 31, 3]]) {
          const a = at + o * OSC2;
          const word = (d) => (d[a] << 8) | d[a + 1];
          out.push(hide({
            ...base, key: `o${o + 1}ms${k}`, label: `${side} Multisample`, group: 'Multisample', offset: a, size: 2, options: sampleOptions, min: 0, max: V.samples.length - 1, romWave: true,
            get: (d) => (k === 0 && isDrums(d) ? d[a + 1] : fromWord(word(d) & 0x7fff, V.samples.length)),
            set: (d, v) => { const w = (word(d) & 0x8000) | (k === 0 && isDrums(d) ? v : toWord(v)); d[a] = w >> 8; d[a + 1] = w & 255; }, page: 2, item: item + 10 * o,
            dynamic: (d) => (isDrums(d) ? (k ? { hidden: true } : { label: 'Drum Kit', options: kitOptions, min: 0, max: KITS - 1 }) : {}),
          }));
          out.push(hide({ ...base, key: `o${o + 1}so${k}`, label: `${side} Start Offset`, group: 'Multisample', offset: a, ...ONOFF(7), page: 2, item: item + 1 + 10 * o }, true));
        }
        const a = 41 + o * OSC2;
        out.push(hide({ ...base, key: `o${o + 1}delay`, label: 'Delay', group: 'Multisample', offset: a, min: 0, max: 97, format: delayText, get: (d) => Math.min(97, d[a]), set: (d, v) => { d[a] = v > 96 ? 255 : v; }, page: 2, item: 6 + 10 * o }));
      }
      rows.forEach(([at, group, label, kind, page, item], i) => {
        const p2 = page === 2 ? { page: 2, item: o ? (item === 20 ? 21 : item + 10) : item } : { page: o ? PAGE2[page] : page, item };
        const srcs = kind === SRC ? sources(p2.page, item, at + o * OSC2) : {};
        out.push(hide({ ...base, key: `${section}_${i}`, label, group, offset: at + o * OSC2, ...kind, ...srcs, ...p2 }, page === 2 && DRUMS_IGNORE.has(`${label}|${page}`)));
      });
    }
  }
  return out;
}

const COMMON_ROWS = [
  [17, 'Oscillator', 'Oscillator Mode', { ...OPT(0, 2, 'Single', 'Double', 'Drums'), relayout: true, get: mode, set: setMode }, 2],
  [17, 'Oscillator', 'Assign', { ...OPT(3, 1, 'Poly', 'Mono'), relayout: true }, 3], [17, 'Oscillator', 'Legato', ONOFF(2), 4], [17, 'Oscillator', 'Priority', OPT(5, 2, 'Low', 'High', 'Last'), 5],
  [17, 'Oscillator', 'Single Trig', ONOFF(7), 6], [17, 'Oscillator', 'Hold', ONOFF(4), 7],
  [19, 'Scale', 'Scale', OPT(4, 4, ...SCALES), 8], [19, 'Scale', 'Key', OPT(0, 4, ...KEYS), 9], [20, 'Scale', 'Random Pitch', { min: 0, max: 7, random: true }, 10],
];
/** What the two panel switches do (the Trinity's own list; the TR-Rack has no such switches and no page for it). */
const SWITCH = (n) => ['JS(X) Lock', 'JS(+Y) Lock', 'JS(-Y) Lock', 'Ribbon(X) Lock', 'Ribbon(Z) Lock', 'After Touch Lock', 'JS & Ribbon Lock', 'Octave Down', 'Octave Up', 'Portamento Off', `Modulation(CC#${79 + n})`];
const RANDOM = (V) => (V.trinity ? list(...'01234567') : list('0', '1/64', '1/32', '1/16', '1/8', '1/4', '1/2', '1'));
function commonProgram(V) {
  const only = { Legato: (d) => !!(d[17] & 8), Priority: (d) => !!(d[17] & 8), 'Single Trig': (d) => !(d[17] & 8) };
  return [
    category('catA', 'Category A', 16, 0, 0, { group: 'Category', section: 'common', page: 1, item: 0 }),
    category('catB', 'Category B', 16, 4, 1, { group: 'Category', section: 'common', page: 1, item: 1 }),
    ...COMMON_ROWS.map(([offset, group, label, kind, item], i) => ({ key: `c${i}`, section: 'common', label, group, offset, ...kind, ...(kind.random ? { options: RANDOM(V) } : {}), page: 1, item, ...(only[label] ? { dynamic: (d) => (only[label](d) ? {} : { hidden: true }) } : {}) })),
    { key: 'osc2vel', section: 'common', group: 'Oscillator', label: 'OSC 2 from Velocity', offset: 18, ...VEL, page: 2, item: 22, dynamic: (d) => (mode(d) === 1 ? {} : { hidden: true }) },
    ...(V.trinity ? [[1, 4, 11], [2, 0, 12]].map(([n, shift, item]) => ({ key: `sw${n}`, section: 'common', group: 'Panel Switch Assign', label: `SW${n}`, offset: 21, ...OPT(shift, 4, ...SWITCH(n)), page: 1, item }))
      : [{ key: 'kept21', section: 'common', group: 'Oscillator', label: 'Reserved', offset: 21, min: 0, max: 255, hidden: true, readOnly: true, generator: false }]),
    ...['Start Level', 'Attack Time', 'Attack Level', 'Decay Time', 'Release Time', 'Release Level'].map((label, i) => ({ key: `oeg${i}`, section: 'common', group: 'OSC EG', label, offset: 22 + i, ...([1, 3, 4].includes(i) ? U99 : S99), page: 7, item: i })),
    { key: 'oegvel', section: 'common', group: 'OSC EG', label: 'Times by Velocity', offset: 28, ...S99, page: 7, item: 6 },
    { key: 'oegams', section: 'common', group: 'OSC EG', label: 'Times AMS', offset: 29, ...SRC, ...sources(7, 7, 29), page: 7, item: 7 },
    { key: 'oegint', section: 'common', group: 'OSC EG', label: 'Times AMS Intensity', offset: 30, ...S99, page: 7, item: 8 },
  ];
}

export const nameKeys = (at, key = 'name') => Array.from({ length: 16 }, (_, i) => ({ key: `${key}${i + 1}`, label: `Name ${i + 1}`, group: 'Name', section: 'common', offset: at + i, min: 32, max: 126, format: (v) => String.fromCharCode(v), generator: false, hidden: true, name: true }));

/** The settings of a slot before its effect's own: what each does, where it is, the item of the config page (+ slot). */
function slotHead({ prefix, group, section, at, config }) {
  const shown = (f) => (d, ctx) => { const b = at(d); return b === null ? { hidden: true } : f(d, b, ctx) || {}; };
  const byte = (key, label, off, item, kind, more = {}) => ({
    key: prefix + key, label, group, section, offset: 0, ...kind, config: item, fxHead: true,
    get: (d) => { const b = at(d); if (b === null) return 0; const v = d[b + off]; return kind.signed && v > 127 ? v - 256 : v; }, set: (d, v) => { const b = at(d); if (b !== null) d[b + off] = v & 255; },
    dynamic: shown((d, b) => (d[b + F.AT.size] & 3 ? {} : { hidden: true })), ...more,
  });
  const flag = (key, label, bit, item, more = {}) => ({
    ...byte(key, label, F.AT.flags, item, { options: list('OFF', 'ON'), min: 0, max: 1 }), get: (d) => { const b = at(d); return b === null ? 0 : (d[b + F.AT.flags] >> bit) & 1; },
    set: (d, v) => { const b = at(d); if (b !== null) d[b + F.AT.flags] = (d[b + F.AT.flags] & ~(1 << bit)) | (v ? 1 << bit : 0); }, ...more,
  });
  return [
    {
      key: `${prefix}size`, label: 'Size', group, section, offset: 0, min: 0, max: 3, options: list(...F.SIZES), config: config.size, relayout: true, fxHead: true,
      get: (d) => { const b = at(d); return b === null ? 0 : d[b + F.AT.size] & 3; }, set: (d, v) => { const b = at(d); if (b !== null && config.sizes(d, b).includes(v)) F.setSize(d, b, v); },
      dynamic: shown((d, b) => ({ options: config.sizes(d, b).map((s) => [s, F.SIZES[s]]) })),
    },
    {
      key: `${prefix}type`, label: 'Effect', group, section, offset: 0, min: 0, max: 63, options: F.INSERTS[2].map((f, i) => [i, `${three(i).slice(1)} ${f[0]}`]), config: 'type', relayout: true, fxHead: true,
      get: (d) => { const b = at(d); return b === null ? 0 : d[b + F.AT.flags] & 0x3f; }, set: (d, v) => { const b = at(d); if (b !== null && F.INSERTS[d[b + F.AT.size] & 3]?.[v]) F.setType(d, b, v); },
      dynamic: shown((d, b) => { const l = F.INSERTS[d[b + F.AT.size] & 3]; return l ? { options: l.map((f, i) => [i, `${String(i).padStart(2, '0')} ${f[0]}`]) } : { hidden: true }; }),
    },
    flag('on', 'On', 6, 'on'), flag('chain', 'Chain to next', 7, 'chain', { dynamic: shown((d, b) => (d[b + F.AT.size] & 3 && config.chain(d) ? {} : { hidden: true })) }),
    byte('pan', 'Pan', F.AT.pan, 'pan', { min: -1, max: 127, signed: true, format: F.panText }), byte('width', 'Width', F.AT.width, 'width', U127),
    byte('send1', 'Send 1', F.AT.send1, 'send1', U127), byte('send2', 'Send 2', F.AT.send2, 'send2', U127),
  ];
}
/** The config page's first item of each setting (4 slots each). */
export const CONFIG = { size: 0, on: 4, type: 8, pan: 12, width: 16, send1: 20, send2: 24, chain: 28 };
export const PROGRAM_FX = 305;
const programSlots = (d) => (isDrums(d) ? 4 : 3);
export function programInserts({ fx = PROGRAM_FX, count = 4, slots = programSlots, chained = true } = {}) {
  return Array.from({ length: count }, (_, i) => i).flatMap((n) => {
    const at = fx + F.SLOT * n;
    const where = (d) => (n < slots(d) ? at : null);
    const others = (d) => { let sum = 0; for (let k = 0; k < slots(d); k++) if (k !== n) sum += F.UNITS[d[fx + F.SLOT * k + F.AT.size] & 3]; return sum; };
    const prefix = `i${n + 1}`;
    const base = { section: 'inserts', group: `Insert ${n + 1}` };
    return [
      ...slotHead({ prefix, ...base, at: where, config: { size: 'size', sizes: (d) => [0, 1, 2, 3].filter((s) => s === (d[at + F.AT.size] & 3) || F.UNITS[s] + others(d) <= 4), chain: (d) => n < slots(d) - 1 } }).filter((p) => chained || p.config !== 'chain').map((p) => ({ ...p, slot: n })),
      ...F.effectParams({ prefix, ...base, where: (d) => (where(d) === null ? null : { base: at, effect: F.effectOf(d, at) }), extra: { slot: n } }),
    ];
  });
}
/** Master effects at `at`: item is the number in the master config page. */
export function masterParams(at) {
  const m = [F.master(at, 0), F.master(at, 1)];
  const of = (n) => ({ section: 'master', group: `Master effect ${n + 1}` });
  const out = [0, 1].flatMap((n) => [
    {
      key: `m${n + 1}type`, label: 'Effect', ...of(n), offset: m[n].flags, shift: 0, bits: 6, options: F.MASTERS[n].map((f, i) => [i, `${i} ${f[0]}`]), relayout: true, masterItem: 3 + n,
      get: (d) => Math.min(F.MASTERS[n].length - 1, d[m[n].flags] & 0x3f), set: (d, v) => F.setMasterType(d, at, n, v),
    },
    { key: `m${n + 1}on`, label: 'On', ...of(n), offset: m[n].flags, ...ONOFF(6), masterItem: 1 + n },
    { key: `m${n + 1}pan`, label: 'Pan to Out 3/4', ...of(n), offset: m[n].pan, min: -1, max: 100, signed: true, format: F.outPanText, masterItem: 5 + n },
    { key: `m${n + 1}ret`, label: 'Return', ...of(n), offset: m[n].ret, ...U127, masterItem: 7 + n },
    ...F.effectParams({ prefix: `m${n + 1}`, ...of(n), where: (d) => ({ base: m[n].base, effect: F.masterEffect(d, at, n) }), extra: { masterSlot: n } }),
  ]);
  return [
    ...out,
    { key: 'mchain', label: 'MFX1 > MFX2', section: 'master', group: 'Master', offset: m[0].flags, ...ONOFF(7), masterItem: 0 },
    { key: 'eqlo', label: 'EQ Low', section: 'master', group: 'Master', offset: at + 38, min: -36, max: 36, signed: true, format: (v) => `${F.halfDb(v)} dB`, masterItem: 9 },
    { key: 'eqhi', label: 'EQ High', section: 'master', group: 'Master', offset: at + 39, min: -36, max: 36, signed: true, format: (v) => `${F.halfDb(v)} dB`, masterItem: 10 },
    { key: 'm2chain', label: 'Master effect 2, bit 7', section: 'master', group: 'Master', offset: m[1].flags, shift: 7, bits: 1, min: 0, max: 1, hidden: true, readOnly: true, generator: false },
  ];
}
export const PROGRAM_MASTER = 393;
export const PROGRAM_SECTIONS = [
  { key: 'common', label: 'Common' }, { key: 'osc1', label: 'OSC 1' }, { key: 'osc2', label: 'OSC 2' }, { key: 'filter1', label: 'Filter 1' }, { key: 'filter2', label: 'Filter 2' }, { key: 'amp1', label: 'Amp 1' }, { key: 'amp2', label: 'Amp 2' },
  { key: 'inserts', label: 'Insert FX' }, { key: 'master', label: 'Master FX' },
];

// ------------------------------------------------------------------ combinations and multis
export const PART = 19;
/** What differs: where the record begins, how many parts, their name. */
export const LAYOUT = {
  combi: { at: 0, parts: 8, name: 'Timbre', scale: 'CMB', section: 't', maxInsert: 12 },
  multi: { at: 84, parts: 16, name: 'Track', scale: 'MLT', section: 't', maxInsert: 20 },
  song: { at: 0, parts: 16, name: 'Track', scale: 'SNG', section: 't', maxInsert: 20 },
};
export const partAt = (L, t) => L.at + 236 + PART * t;
export const POOL = 20;
export const SHARED_MASTER = 196;
const slope = (label, group, off, shift, format) => ({ label, group, off, shift, bits: 4, options: Array.from({ length: 16 }, (_, i) => [i, format(i)]) });

/** The Size list of part t: sizes that still fit the eight slots, and the parts whose own inserts it can share. */
function sizeOptions(L, d, t) {
  const sizeAt = (i) => partAt(L, i) + 18;
  let others = 0;
  for (let i = 0; i < L.parts; i++) if (i !== t) others += F.taken(d[sizeAt(i)]);
  const now = d[sizeAt(t)];
  const out = [];
  F.SIZES.forEach((s, v) => { if (v === now || F.TAKES[v] + others <= 8) out.push([v, s]); });
  if (now === 4) out.push([4, '8']);
  for (let i = 0; i < L.parts; i++) if (i !== t && (d[sizeAt(i)] < 5 || now === 5 + i)) out.push([5 + i, `${L.name[0]}-${i + 1}`]);
  return out;
}

/** Both slopes of a zone fit between its bottom and top: the unit ignores a change that would not. at: top, bottom, slopes. */
function zoneLimits(at, role, kind, width) {
  const slopes = (d) => [d[at + 2] & 15, d[at + 2] >> 4];
  const room = (d) => { const [t, b] = slopes(d); return width(t) + width(b); };
  if (role === 'top') return { get: (d) => d[at], set: (d, v) => { if (v >= d[at + 1] + room(d)) d[at] = v; }, dynamic: (d) => ({ min: Math.min(d[at], d[at + 1] + room(d)) }) };
  if (role === 'bottom') return { get: (d) => d[at + 1], set: (d, v) => { if (v <= d[at] - room(d)) d[at + 1] = v; }, dynamic: (d) => ({ max: Math.max(d[at + 1], d[at] - room(d)) }) };
  const k = role === 'topSlope' ? 0 : 1;
  const fits = (d, v) => width(v) + width(slopes(d)[1 - k]) <= d[at] - d[at + 1];
  return {
    get: (d) => slopes(d)[k], set: (d, v) => { if (fits(d, v)) d[at + 2] = k ? (d[at + 2] & 15) | (v << 4) : (d[at + 2] & 0xf0) | v; },
    dynamic: (d) => ({ options: kind.options.filter(([v]) => v === slopes(d)[k] || fits(d, v)) }),
  };
}

/** A part's program: the unit's banks; bank S or M (the Solo or MOSS option) has names of its own. */
function programPick(V) {
  const values = Array.from({ length: V.banks * COUNT }, (_, v) => v);
  const base = programList({ object: 'program', values, label: (v) => slotName(v >> 7, v & 127), slot: (v) => [v >> 7, v & 127] });
  if (V.banks < 5) return base;
  const own = (ctx) => { const names = ctx?.names; const map = new Map([...(names?.solo ?? []), ...(names?.moss ?? [])]); return map.size ? map : null; };
  return { ...base, dynamic: (d, ctx) => { const o = base.dynamic(d, ctx).options; const map = own(ctx); return { options: map ? o.map(([v, t]) => { const n = v >= 512 && map.get(`4:${v & 127}`); return [v, n ? `${t} ${String(n).trim()}` : t]; }) : o }; } };
}
function partParams(L, V) {
  const pick = programPick(V);
  const flag = (label, bit, zero, one, items) => ({ label, group: 'MIDI filter', off: 11, shift: bit, bits: 1, options: [[0, zero], [1, one]], ...items });
  const rows = [
    { label: 'Status', group: 'Part', off: 2, shift: 5, bits: 2, options: V.trinity ? list('INT', 'OFF', 'EXT') : list('ON', 'OFF'), id: [2, 2] },
    { label: 'Channel', group: 'Part', off: 2, shift: 0, bits: 5, options: [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), [16, 'Global']], id: [2, 3] },
    { label: 'Level', group: 'Part', off: 3, ...U127, id: [3, 1] },
    { label: 'Pan', group: 'Part', off: 8, min: -1, max: 128, signed: false, format: F.panText, id: [3, 0], special: 'pan' },
    { label: 'Send 1', group: 'Part', off: 9, min: 0, max: 128, format: (v) => (v > 127 ? 'PRG' : three(v)), id: [3, 2] },
    { label: 'Send 2', group: 'Part', off: 10, min: 0, max: 128, format: (v) => (v > 127 ? 'PRG' : three(v)), id: [3, 3] },
    { label: 'Transpose', group: 'Pitch', off: 5, min: -24, max: 24, signed: true, format: signed, id: [5, 1] },
    { label: 'Detune', group: 'Pitch', off: 6, min: -99, max: 99, signed: true, format: signed, id: [5, 2] },
    { label: 'Bend Range', group: 'Pitch', off: 4, min: -25, max: 24, signed: true, format: (v) => (v < -24 ? 'PRG' : signed(v)), id: [5, 3] },
    { label: 'Delay', group: 'Pitch', off: 7, min: 0, max: 97, format: delayText, id: [4, 2], special: 'delay' },
    { label: 'Scale', group: 'Pitch', off: 11, shift: 4, bits: 1, options: list(L.scale, 'PRG'), id: [5, 0] },
    { label: 'Hide OSC2', group: 'Pitch', off: 11, shift: 5, bits: 1, options: list('NO', 'YES'), id: [4, 0] },
    { label: 'Force Poly', group: 'Pitch', off: 11, shift: 6, bits: 1, options: list('NO', 'YES'), id: [4, 1] },
    { label: 'Key Top', group: 'Key zone', off: 12, ...KEY, id: [6, 0], zone: 'top' }, { ...slope('Top Slope', 'Key zone', 14, 0, (i) => String(SLOPES[i]).padStart(2, '0')), id: [6, 1], zone: 'topSlope' },
    { label: 'Key Bottom', group: 'Key zone', off: 13, ...KEY, id: [6, 3], zone: 'bottom' }, { ...slope('Bottom Slope', 'Key zone', 14, 4, (i) => String(SLOPES[i]).padStart(2, '0')), id: [6, 2], zone: 'bottomSlope' },
    { label: 'Velocity Top', group: 'Velocity zone', off: 15, ...VEL, id: [7, 0], zone: 'top' }, { ...slope('Velocity Top Slope', 'Velocity zone', 17, 0, (i) => three(8 * i)), id: [7, 1], zone: 'topSlope' },
    { label: 'Velocity Bottom', group: 'Velocity zone', off: 16, ...VEL, id: [7, 3], zone: 'bottom' }, { ...slope('Velocity Bottom Slope', 'Velocity zone', 17, 4, (i) => three(8 * i)), id: [7, 2], zone: 'bottomSlope' },
    flag('Program Change', 0, 'DIS', 'ENA', { id: [8, 2, 0] }), flag('Control Change', 3, 'DIS', 'ENA', { id: [8, 2, 1] }), flag('After Touch', 2, 'DIS', 'ENA', { id: [8, 2, 2] }), flag('Sustain Pedal', 1, 'DIS', 'ENA', { id: [8, 2, 3] }),
  ];
  return Array.from({ length: L.parts }, (_, t) => {
    const a = partAt(L, t);
    const section = `${L.section}${t}`;
    const sizeAt = (i) => partAt(L, i) + 18;
    return [
      {
        key: `t${t}program`, label: 'Program', group: 'Part', section, part: t, offset: a, size: 2, min: 0, max: V.banks * COUNT - 1, picks: true, generator: false, ...pick,
        get: (d) => (Math.min(d[a + 1] & 7, V.banks - 1) << 7) | (d[a] & 127), set: (d, v) => { d[a] = v & 127; d[a + 1] = v >> 7; },
      },
      ...rows.map(({ label, group, off, special, id, zone, ...kind }) => ({
        key: `t${t}${label.replace(/ /g, '')}`, label, group, section, part: t, offset: a + off, ...kind, page: 59 + id[0], item: id.length === 3 ? id[1] + 4 * t + id[2] : id[1] + (id[0] === 5 ? 3 + 4 * t : id[0] === 4 ? 3 * t : 4 * t),
        ...(zone ? zoneLimits(a + (group === 'Key zone' ? 12 : 15), zone, kind, group === 'Key zone' ? (i) => SLOPES[i] : (i) => 8 * i) : {}),
        ...(special === 'pan' ? { get: (d) => (d[a + 8] > 128 ? -1 : d[a + 8]), set: (d, v) => { d[a + 8] = v & 255; } } : {}),
        ...(special === 'delay' ? { get: (d) => Math.min(97, d[a + 7]), set: (d, v) => { d[a + 7] = v > 96 ? 255 : v; } } : {}),
      })),
      {
        key: `t${t}inserts`, label: 'Insert Size', group: 'Part', section, part: t, offset: a + 18, min: 0, max: L.maxInsert, options: [...F.SIZES, '8', ...Array.from({ length: L.parts }, (_x, i) => `${L.name[0]}-${i + 1}`)].map((x, i) => [i, x]), relayout: true, page: 68, item: t, generator: false,
        help: `How many of the 8 insert slots it takes, or a ${L.name.toLowerCase()} whose inserts it shares`,
        get: (d) => d[a + 18], set: (d, v) => { if (sizeOptions(L, d, t).some(([x]) => x === v)) F.setPartSize(d, L.at + POOL, sizeAt, t, v); }, dynamic: (d) => ({ options: sizeOptions(L, d, t) }),
      },
    ];
  }).flat();
}
function sharedParams(L, which, V) {
  const at = L.at;
  const sizeAt = (i) => partAt(L, i) + 18;
  const pool = at + POOL;
  const inserts = Array.from({ length: 8 }, (_, n) => {
    const base = pool + F.SLOT * n;
    const owner = (d) => F.slotOwner(d, sizeAt, L.parts, n);
    // the fourth place of a part is heard with a drum program only
    const where = (d) => { const o = owner(d); return o && o.k < 4 ? base : null; };
    const head = { section: 'inserts', group: `Insert ${n + 1}` };
    const others = (d) => { const o = owner(d); let sum = 0; for (let k = 0; k < F.taken(d[sizeAt(o.t)]); k++) { const s = F.poolSlot(d, sizeAt, o.t, k); if (s !== null && s !== n) sum += F.UNITS[d[pool + F.SLOT * s + F.AT.size] & 3]; } return sum; };
    const room = (d) => { const o = owner(d); return F.taken(d[sizeAt(o.t)]); };
    return [
      {
        key: `i${n + 1}owner`, label: 'Used by', ...head, offset: base, min: 0, max: 255, readOnly: true, generator: false, get: (d) => { const o = owner(d); return o ? 16 * o.t + o.k : 255; }, set: () => {},
        format: (v) => (v === 255 ? 'nobody' : `${L.name} ${(v >> 4) + 1}, insert ${(v & 15) + 1}`), dynamic: (d) => (owner(d) ? {} : { hidden: true }),
      },
      ...slotHead({ prefix: `i${n + 1}`, ...head, at: where, config: { size: 'size', sizes: (d) => [0, 1, 2, 3].filter((s) => s === (d[base + F.AT.size] & 3) || F.UNITS[s] + others(d) <= room(d)), chain: (d) => { const o = owner(d); return !!o && o.k < room(d) - 1; } } }).map((p) => ({ ...p, pool: n, owner })),
      ...F.effectParams({ prefix: `i${n + 1}`, ...head, where: (d) => (where(d) === null ? null : { base, effect: F.effectOf(d, base) }), extra: { pool: n, owner } }),
    ];
  }).flat();
  const cat = (key, label, shift, w, item) => category(key, label, at + 16, shift, w, { group: 'Category', section: 'common', page: 60, item });
  return [
    ...nameKeys(at),
    cat('catA', 'Category A', 0, 2, 0), cat('catB', 'Category B', 4, 3, 1),
    { key: 'scale', label: 'Scale', group: 'Scale', section: 'common', offset: at + 17, ...OPT(4, 4, ...SCALES), page: 64, item: 0 },
    { key: 'scalekey', label: 'Key', group: 'Scale', section: 'common', offset: at + 17, ...OPT(0, 4, ...KEYS), page: 64, item: 1 },
    { key: 'random', label: 'Random Pitch', group: 'Scale', section: 'common', offset: at + 18, min: 0, max: 7, options: RANDOM(V), page: 64, item: 2 },
    ...(V.trinity ? [[1, 4, 0], [2, 0, 1]].map(([n, shift, item]) => ({ key: `sw${n}`, label: `SW${n}`, group: 'Panel Switch Assign', section: 'common', offset: at + 19, ...OPT(shift, 4, ...SWITCH(n)), page: 67, item }))
      : [['A', 0, 1], ['B', 4, 0]].map(([k, shift, item]) => ({ key: `ctl${k}`, label: `Control ${k}`, group: 'Kept', section: 'common', offset: at + 19, shift, bits: 4, min: 0, max: 10, page: 67, item, hidden: true, readOnly: true, generator: false }))),
    ...inserts, ...masterParams(at + SHARED_MASTER).map((p) => ({ ...p, which })),
  ];
}
const SEQ = 84 + 540;
export const partSections = (L) => [{ key: 'parts', label: 'MIDI channels' }, { key: 'common', label: 'Common' }, ...Array.from({ length: L.parts }, (_, t) => ({ key: `${L.section}${t}`, label: `${L.name} ${t + 1}` })), { key: 'inserts', label: 'Insert FX' }, { key: 'master', label: 'Master FX' }];
export const MULTI_SEQUENCER = SEQ;

// ------------------------------------------------------------------ global
export const GLOBAL_PARAMS = [
  { key: 'tune', label: 'Master Tune', group: 'Pitch', section: 'system', offset: 0, min: -50, max: 50, signed: true, format: tuneText },
  { key: 'transpose', label: 'Key Transpose', group: 'Pitch', section: 'system', offset: 1, min: -12, max: 12, signed: true, format: signed },
  { key: 'velcurve', label: 'Velocity Curve', group: 'Curves', section: 'system', offset: 2, options: Array.from({ length: 8 }, (_, i) => [i, String(i + 1)]) },
  { key: 'atcurve', label: 'After Touch Curve', group: 'Curves', section: 'system', offset: 3, options: Array.from({ length: 8 }, (_, i) => [i, String(i + 1)]) },
  ...[4, 5, 6, 7].map((offset) => ({ key: `kept${offset}`, label: `Byte ${offset}`, group: 'Kept', section: 'system', offset, min: 0, max: 255, hidden: true, readOnly: true, generator: false })),
  ...KEYS.map((k, i) => ({ key: `oct${i}`, label: k, group: 'Octave User scale', section: 'scales', offset: 8 + i, ...S99, control: 'number' })),
  ...Array.from({ length: 128 }, (_, n) => ({ key: `all${n}`, label: noteName(n), group: `All Range User scale, ${noteName(12 * Math.floor(n / 12))} up`, section: 'scales', offset: 20 + n, ...S99, control: 'number' })),
  ...CATEGORY_AT.flatMap((at, w) => Array.from({ length: 16 }, (_, i) => nameKeys(at + 16 * i, `cat${w}_${i}_`)).flat().map((p) => ({ ...p, section: 'categories' }))),
];
/** The Trinity's: what its pedals do. */
const pedal = (key, label, offset, more) => ({ key, label, group: 'Pedals', section: 'system', offset, ...more });
export const TRINITY_GLOBAL_PARAMS = [
  ...GLOBAL_PARAMS.filter((p) => !/^kept[467]$/.test(p.key)),
  { key: 'position', label: 'Position', group: 'Pitch', section: 'system', offset: 4, ...OPT(2, 1, 'PostKBD', 'PreTG') },
  pedal('footswitch', 'Foot Switch', 6, { options: list('OFF', 'Program Up', 'Program Down', 'Song Start/Stop', 'Song Punch In/Out', 'Mod.(CC#82)') }),
  pedal('switchpol', 'Foot Switch Polarity', 4, OPT(0, 1, '+', '-')),
  pedal('footpedal', 'Foot Pedal', 7, { options: list('OFF', 'Volume', 'Expression', 'Master Volume', 'Tempo Offset', 'Data Entry', 'Foot Pedal(CC#04)', 'Fx Cnt1(CC#12)', 'Fx Cnt2(CC#13)') }),
  pedal('sustainpol', 'Sustain Pedal Polarity', 4, OPT(1, 1, '+', '-')),
  { key: 'kept4', label: 'Byte 4', group: 'Kept', section: 'system', offset: 4, shift: 3, bits: 5, min: 0, max: 31, hidden: true, readOnly: true, generator: false },
];
export const CATEGORY_SETS = ['Program category A', 'Program category B', 'Combination category A', 'Combination category B'];
export const CATEGORY_FIELDS = CATEGORY_SETS.flatMap((card, w) => Array.from({ length: 16 }, (_, i) => nameField(CATEGORY_AT[w] + 16 * i, { label: String(i + 1).padStart(2, '0'), section: 'categories', card, keys: Array.from({ length: 16 }, (_x, k) => `cat${w}_${i}_${k + 1}`) })));
export const GLOBAL_SECTIONS = [{ key: 'system', label: 'System' }, { key: 'scales', label: 'User scales' }, { key: 'categories', label: 'Categories' }];

// ------------------------------------------------------------------ drum kits
export const KIT_FIRST = 21;
export const KIT_KEYS = 88;
export const kitAt = (note) => 18 + 16 * (note - KIT_FIRST);
/** A drum sample's number in the unit's list (0: OFF) <-> its word (259, then the rest in a bank of their own). */
const DRUM_SET = 259;
export const drumWord = (n) => (n < DRUM_SET ? n : 0x1000 | (n - DRUM_SET));
const fromDrumWord = (w, count) => { const n = w & 0xfff; return Math.min(count, (w >> 12) & 7 ? n + DRUM_SET : n); };
const kitTune = { min: -120, max: 48, signed: true, format: (v) => `${v < 0 ? '-' : '+'}${(Math.abs(v) / 2).toFixed(1)}` };
// [column, byte, kind, item of 53]
const KIT_ROWS = [
  ['Assign', 14, ONOFF(6), 0], ['High Sample', 0, 'sample', 1], ['High Offset', 0, ONOFF(7), 2], ['High Tune', 2, kitTune, 3], ['High Level', 3, S99, 4], ['High Decay', 4, S99, 5],
  ['Low Sample', 5, 'sample', 6], ['Low Offset', 5, ONOFF(7), 7], ['Low Tune', 7, kitTune, 8], ['Low Level', 8, S99, 9], ['Low Decay', 9, S99, 10], ['High from Velocity', 15, VEL, 11],
  ['Group', 13, { options: [[0, 'OFF'], ...Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)])], min: 0, max: 16 }, 12], ['Bypass Filter', 14, ONOFF(7), 13], ['Pan', 10, { min: -1, max: 127, signed: true, format: F.panText }, 14],
  ['Send 1', 11, U127, 15], ['Send 2', 12, U127, 16], ['Insert', 14, { shift: 0, bits: 3, options: list('OFF', '1', '2', '3', '4') }, 17],
];
export const KIT_COLUMNS = KIT_ROWS.map(([label]) => ({ key: label, label, ...(label === 'Assign' ? { dims: true, help: 'OFF: the key plays the next higher one that is ON' } : {}) }));
function kitParams(V) {
  const drumOptions = [[0, 'OFF'], ...V.drums.map((n, i) => [i + 1, `${three(i + 1)} ${n}`])];
  return [
  ...nameKeys(0),
  { key: 'keys', label: 'Keys', group: 'Kept', section: 'keys', offset: 16, size: 2, min: 0, max: 65535, hidden: true, readOnly: true, generator: false },
  { key: 'kept14', label: 'Spare bits', group: 'Kept', section: 'keys', offset: kitAt(KIT_FIRST) + 14, shift: 3, bits: 3, min: 0, max: 7, hidden: true, readOnly: true, generator: false },
  ...Array.from({ length: KIT_KEYS }, (_, k) => {
    const note = KIT_FIRST + k;
    return KIT_ROWS.map(([label, off, kind, item]) => {
      const a = kitAt(note) + off;
      return {
        key: `k${note}_${item}`, label, column: label, group: noteName(note), section: 'keys', note, item, offset: a,
        ...(kind === 'sample' ? { size: 2, options: drumOptions, min: 0, max: V.drums.length, get: (d) => fromDrumWord(((d[a] << 8) | d[a + 1]) & 0x7fff, V.drums.length), set: (d, v) => { const w = drumWord(v); d[a] = (d[a] & 0x80) | (w >> 8); d[a + 1] = w & 255; } } : kind),
      };
    });
  }).flat(),
];
}
export { SIZE, BANKS };

// ------------------------------------------------------------------ the pages of a unit
/** Every page's parameters for a unit (TRRACK, TRINITY). */
export const series = (V) => ({
  V,
  PROGRAM_PARAMS: [...nameKeys(0), ...commonProgram(V), ...voiceParams(V), ...programInserts(), ...masterParams(PROGRAM_MASTER)],
  COMBI_PARAMS: [...sharedParams(LAYOUT.combi, 'combi', V), ...partParams(LAYOUT.combi, V)],
  MULTI_PARAMS: [...sharedParams(LAYOUT.multi, 'multi', V), ...partParams(LAYOUT.multi, V)],
  SONG_PARAMS: V.trinity ? [...sharedParams(LAYOUT.song, 'multi', V), ...partParams(LAYOUT.song, V)] : null,
  KIT_PARAMS: kitParams(V),
  drumName: (n) => (n ? V.drums[n - 1] ?? '' : 'OFF'),
});
export const TR = series(TRRACK);
export const { PROGRAM_PARAMS, COMBI_PARAMS, MULTI_PARAMS, KIT_PARAMS, drumName } = TR;
