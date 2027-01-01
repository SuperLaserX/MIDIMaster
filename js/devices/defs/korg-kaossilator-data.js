// The settings of the Kaossilator Pro and Pro+: a program memory (30 bytes) and the global settings (256 bytes). Both units keep the same
// bytes; only the programs and scales differ. Every place comes from the units' own programs (docs/devices/korg-kaossilator-pro.md).
import { ccName, noteName } from '../../core/music.js';
import { byteName } from '../generic/namefield.js';

export const MEMORY_SIZE = 30, GLOBAL_SIZE = 256, MEMORIES = 8, BANKS = 4;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const list = (l, from = 0) => l.map((x, i) => [i + from, x]);
export const NOTES = list(upTo(128).map((n) => `${n} ${noteName(n)}`)), CCS = list(upTo(128).map((n) => (ccName(n) === `CC ${n}` ? String(n) : `${n} ${ccName(n)}`)));

const FIRST = 'Chromatic,Ionian,Dorian,Phrygian,Lydian,Mixolydian,Aeolian,Locrian', BLUES = 'Major Blues,Minor Blues,Diminish,Combination Diminish,Major Pentatonic,Minor Pentatonic,Raga Bhairav,Raga Gamanasrama,Raga Todi';
const EAST = 'Hawaiian,Bali Island Pelog,Japanese Miyakobushi,Ryukyu', LAST = 'Wholetone,Minor 3rd Interval,3rd Interval,4th Interval,5th Interval,Octave Interval', all = (...l) => ['Off', ...l.join(',').split(',')];
/** The Pro+ has four more, and Arabian in another place; its display says HAr, mEL, Chn and bSS for them. */
export const SCALES = { pro: all(FIRST, BLUES, 'Spanish,Gypsy,Arabian,Egyptian', EAST, LAST), plus: all(FIRST, 'Harmonic Minor,Melodic Minor', BLUES, 'Arabian,Spanish,Gypsy,Egyptian', EAST, 'Chinese,Bass Line', LAST) };
const TONES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Two octaves, as the display marks them: a line below for the lower one, a line above for the upper one. */
export const KEYS = upTo(25).map((i) => [48 + i, `${TONES[i % 12]}${i < 12 ? ' (low)' : i > 12 ? ' (high)' : ''}`]);
export const RANGES = ['Program', '1 octave', '2 octaves', '3 octaves', '4 octaves', 'Full'];

// ---------------------------------------------------------------- program memory
const byte = (key, label, group, offset, more) => ({ key, label, group, offset, size: 1, ...more });
/** U: { programs, scales } of the unit. */
export function memoryParams({ programs, scales }) {
  const kept = { readOnly: true, generator: false };
  return [
    byte('program', 'Program', 'Program', 0, { options: programs.map((p, i) => [i, p.text]) }),
    byte('scale', 'Scale', 'Notes', 7, { options: list(scales), help: 'The notes that the pad plays from left to right.' }),
    byte('key', 'Key', 'Notes', 8, { options: KEYS }),
    byte('range', 'Note Range', 'Notes', 9, { options: list(RANGES), help: 'How many octaves the width of the pad plays. Program: as the program has it.' }),
    byte('x', 'Pad X', 'Also stored', 2, { size: 2, max: 65535, ...kept, control: 'number' }), byte('y', 'Pad Y', 'Also stored', 4, { size: 2, max: 65535, ...kept, control: 'number' }),
    byte('hold', 'Hold', 'Also stored', 1, { options: list(['Off', 'On']), ...kept }), byte('volume', 'Program Volume', 'Also stored', 6, { max: 127, ...kept }),
  ];
}
export function initMemory() { const d = new Uint8Array(MEMORY_SIZE); d[6] = 127; d[8] = 60; return d; }
export const isMemory = (d, programs, scales) => d?.length === MEMORY_SIZE && d[0] < programs.length && d[7] < scales.length && d[8] >= 48 && d[8] <= 72 && d[9] < RANGES.length;

// ---------------------------------------------------------------- global settings
export const bit = (key, label, group, section, offset, n, names, more) => ({ key, label, group, section, offset, size: 1, options: list(names), get: (d) => (d[offset] >> n) & 1, set: (d, v) => { d[offset] = (d[offset] & ~(1 << n)) | (v ? 1 << n : 0); }, ...more });
export const field = (key, label, group, section, offset, more) => ({ key, label, group, section, offset, size: 1, ...more });
export const low7 = (offset) => ({ get: (d) => d[offset] & 127, set: (d, v) => { d[offset] = (d[offset] & 128) | (v & 127); } });
/** A number that can be Off: 128 and up is Off (the units' own programs); the number stays below it. */
export const orOff = (offset, options) => ({ options: [[128, 'Off'], ...options], get: (d) => (d[offset] & 128 ? 128 : d[offset]), set: (d, v) => { d[offset] = v & 128 ? d[offset] | 128 : v; } });
export const numberAt = (g, offset) => (g[offset] & 128 ? null : g[offset]);
export const ENABLED = ['Disabled', 'Enabled'], ON = ['Off', 'On'];

/** The live controllers: where the global settings keep their number, and the number from the factory. */
export const LIVE = { x: [0x25, 12], y: [0x26, 13], touch: [0x27, 92], volume: [0x28, 94], time: [0x29, 93], speed: [0x2a, 91], arp: [0x2b, 90] };
/** null: Off, the unit sends and takes nothing there. */
export const liveCC = (g, what) => (g ? numberAt(g, LIVE[what][0]) : LIVE[what][1]);
export const loopNote = (g, bank) => (g ? numberAt(g, 0x21 + bank) : 36 + bank);

/** Buttons that send something in External Control: [name, place, number from the factory]. */
export const BUTTONS = [...upTo(4).map((i) => [`Loop bank ${'ABCD'[i]}`, 0x50 + 4 * i, 80 + i]), ...upTo(8).map((i) => [`Memory ${i + 1}`, 0x60 + 4 * i, 49 + i]), ['Gate Arp', 0x80, 95], ['Pad Touch', 0x84, 92]];
const TYPES = ['Off', 'Control change', 'Note', 'Start', 'Continue', 'Stop'], CHANNELS = [[0, 'Global'], ...upTo(16).map((i) => [i + 1, String(i + 1)])], OWN = CHANNELS.slice(1);
const typeOf = (d, o) => (!(d[o] & 128) ? 0 : ((d[o] >> 4) & 3) ? ((d[o] >> 4) & 3) + 2 : d[o + 1] & 128 ? 1 : 2);
/** fixed: the unit has no "Global" channel for what it sends (Kaoss Pad KP3+). */
export function button([group, o], i, fixed = false) {
  const say = (more) => (d) => { const t = typeOf(d, o); return t === 1 || t === 2 ? more?.(t) ?? {} : { hidden: true }; }, f = (key, label, at, more) => field(`b${i}${key}`, label, group, 'buttons', o + at, more);
  return [
    f('type', 'Sends', 0, { options: list(TYPES), get: (d) => typeOf(d, o), set: (d, v) => { d[o] = (d[o] & 0x4f) | (v ? 128 : 0) | (v > 2 ? (v - 2) << 4 : 0); if (v === 1 || v === 2) d[o + 1] = (d[o + 1] & 127) | (v === 1 ? 128 : 0); } }),
    f('no', 'Number', 1, { options: CCS, ...low7(o + 1), dynamic: say((t) => ({ options: t === 2 ? NOTES : CCS })) }),
    f('ch', 'Channel', 0, { options: fixed ? OWN : CHANNELS, get: (d) => (!fixed && d[o + 2] & 128 ? 0 : (d[o] & 15) + 1), set: (d, v) => { if (!fixed) d[o + 2] = (d[o + 2] & 127) | (v ? 0 : 128); if (v) d[o] = (d[o] & 0xf0) | (v - 1); }, dynamic: say() }),
    f('mode', 'Button', 0, { options: list(['Momentary', 'Toggle']), get: (d) => (d[o] >> 6) & 1, set: (d, v) => { d[o] = (d[o] & ~64) | (v ? 64 : 0); }, dynamic: say() }),
    f('off', 'Released', 2, { max: 127, control: 'number', ...low7(o + 2), dynamic: say() }), f('on', 'Pressed', 3, { max: 127, control: 'number', ...low7(o + 3), dynamic: say() }),
  ];
}
/** A control that sends its place: enabled, number, channel; ends: where its two end values are. */
export function control(key, group, o, { ends = false, dynamic = null, label = '', fixed = false } = {}) {
  const f = (k, name, at, more) => field(`${key}${k}`, name, group, 'control', o + at, { ...(dynamic ? { dynamic } : {}), ...more }), only = (d) => { const x = dynamic?.(d) ?? {}; return d[o] & 128 ? { ...x, label: undefined } : { hidden: true }; };
  const rest = (more) => ({ ...more, dynamic: (d) => { const { label: _, ...x } = only(d); return x; } });
  return [
    bit(`${key}on`, label || 'Sends', group, 'control', o, 7, ENABLED, dynamic ? { dynamic } : {}), f('cc', 'Controller', 1, rest({ options: CCS, ...low7(o + 1) })),
    f('ch', 'Channel', 0, rest({ options: fixed ? OWN : CHANNELS, get: (d) => (!fixed && d[o] & 16 ? 0 : (d[o] & 15) + 1), set: (d, v) => { d[o] = v ? (d[o] & (fixed ? 0xf0 : 0xe0)) | (v - 1) : d[o] | 16; } })),
    ...(ends ? [f('lo', 'Low end', 2, rest({ max: 127, control: 'number', ...low7(o + 2) })), f('hi', 'High end', 3, rest({ max: 127, control: 'number', ...low7(o + 3) }))] : []),
  ];
}
export const PAD_MODES = ['X and Y', 'Distance from the centre', '64 fields', '8 columns', '4 columns, upper and lower half', '8 rows', '4 rows, left and right half', 'Notes'];
export const PLACES = [
  ['X', 'Y', 'X, right half', 'X, left half', 'Y, upper half', 'Y, lower half', 'X and Y together'], ['Distance'], ['Field'], upTo(8).map((i) => `Column ${i + 1}`),
  upTo(8).map((i) => `Column ${(i & 3) + 1}, ${i < 4 ? 'upper' : 'lower'} half`), upTo(8).map((i) => `Row ${i + 1}`), upTo(8).map((i) => `Row ${(i & 3) + 1}, ${i < 4 ? 'left' : 'right'} half`), [null, 'Y', null, null, 'Y, upper half', 'Y, lower half'],
];
const mode = (d) => Math.min(7, d[0x40]), notes = (more) => (d) => (mode(d) === 7 ? more?.(d) ?? {} : { hidden: true });
const PAD = upTo(8).flatMap((i) => control(`p${i}`, `Assignment ${i + 1}`, 0xc0 + 4 * i, { dynamic: (d) => { const label = PLACES[mode(d)][i]; return label ? { label } : { hidden: true }; } }));
const cc = (what, label) => field(what, label, 'Controllers', 'midi', LIVE[what][0], orOff(LIVE[what][0], CCS));
const CUT = 'This editor needs it: when it is disabled the unit does not answer any more.';
/** The lights of the pad: the same on every unit of the family. */
export const LIGHTS = [
  field('light', 'Illumination', 'Pad lights', 'unit', 0x01, { options: list(['Off', 'Text', ...upTo(8).map((i) => `Type ${i + 1}`), 'Types in turn']), help: 'What the pad shows when nobody touches it. Text runs the text of this page.' }),
  field('scroll', 'Scroll Speed', 'Pad lights', 'unit', 0x0e, { options: list(['Slow', 'Mid', 'Fast']) }),
];
export const GLOBAL = [
  field('channel', 'MIDI Channel', 'MIDI', 'midi', 0x20, { options: list(upTo(16).map((i) => String(i + 1))), get: (d) => d[0x20] & 15, set: (d, v) => { d[0x20] = v; }, help: 'After a change, select the same channel on the Connect page.' }),
  field('clock', 'Clock', 'MIDI', 'midi', 0x11, { options: list(['Internal', 'External', 'Auto']), help: 'Auto follows a clock when one arrives.' }),
  bit('inPc', 'Program change', 'Message filter', 'midi', 0x10, 1, ENABLED), bit('inCc', 'Control change', 'Message filter', 'midi', 0x10, 2, ENABLED), bit('inNote', 'Notes', 'Message filter', 'midi', 0x10, 3, ENABLED), bit('inSys', 'System exclusive', 'Message filter', 'midi', 0x10, 4, ENABLED, { help: CUT }),
  cc('x', 'Pad X'), cc('y', 'Pad Y'), cc('touch', 'Pad Touch'), cc('volume', 'Program Volume'), cc('time', 'Gate Time'), cc('speed', 'Gate Speed'), cc('arp', 'Gate Arp'),
  ...upTo(4).map((i) => field(`loop${i}`, `Loop bank ${'ABCD'[i]}`, 'Notes', 'midi', 0x21 + i, orOff(0x21 + i, NOTES))),
  bit('showName', 'Program Name', 'Pad lights', 'unit', 0x0d, 0, ON, { help: 'The name runs over the pad when a program is selected.' }),
  ...LIGHTS,
  field('start', 'Program Memory', 'Start', 'unit', 0x00, { options: list(upTo(8).map((i) => String(i + 1))), help: 'The program memory that the unit starts with.' }),
  bit('load', 'Program Load', 'Start', 'unit', 0x18, 0, ['Program only', 'All settings'], { help: 'What a program memory button brings back: the program, or also scale, key and note range.' }),
  bit('correct', 'Touch Correction', 'Pad and loops', 'unit', 0x18, 1, ON), bit('sync', 'Loop BPM Sync', 'Pad and loops', 'unit', 0x18, 2, ON, { help: 'On: the loops follow the tempo, and the sound can break off at the start of a loop.' }),
  field('pad', 'Pad', 'Pad', 'control', 0x40, { options: list(PAD_MODES), get: mode, set: (d, v) => { d[0x40] = v; } }), ...PAD,
  bit('noteOn', 'Sends', 'Pad notes', 'control', 0xa0, 7, ENABLED, { dynamic: notes() }),
  field('noteCh', 'Channel', 'Pad notes', 'control', 0xa0, { options: CHANNELS, get: (d) => (d[0xa0] & 16 ? 0 : (d[0xa0] & 15) + 1), set: (d, v) => { d[0xa0] = v ? (d[0xa0] & 0xe0) | (v - 1) : d[0xa0] | 16; }, dynamic: notes() }),
  ...RANGES.map((r, i) => field(`base${i}`, `Lowest note, ${r}`, 'Pad notes', 'control', 0xa1 + i, { options: NOTES, ...low7(0xa1 + i), dynamic: notes() })),
  field('vel', 'Velocity', 'Pad notes', 'control', 0xa8, { max: 127, ...low7(0xa8), dynamic: notes() }), field('velOff', 'Release velocity', 'Pad notes', 'control', 0xa7, { max: 127, ...low7(0xa7), dynamic: notes() }),
  ...control('v', 'Program Volume', 0x88, { ends: true }), ...control('s', 'Gate slider', 0x8c, { ends: true }), ...BUTTONS.flatMap((b, i) => button(b, i)),
];
export const LIGHT_TEXT = { ...byteName({ at: 2, length: 10 }), label: 'Pad text', help: 'The text that runs over the pad when Illumination is Text. Letters, digits, spaces and the usual punctuation.' };

/** Global settings to start from: the assignments of the owner's manual. */
export function initGlobal() {
  const d = new Uint8Array(GLOBAL_SIZE); LIGHT_TEXT.set(d, 'Hello'); d[0x01] = 10; d[0x0d] = 1; d[0x0e] = 1; d[0x10] = 0x1e; d[0x17] = 6; d[0x18] = 6; d[0x40] = 7;
  for (const [at, no] of Object.values(LIVE)) d[at] = no; upTo(4).forEach((i) => { d[0x21 + i] = 36 + i; }); d[0x2c] = 90; // 2C: a number that nothing uses
  for (const [, o, no] of BUTTONS) d.set([o >= 0x60 && o < 0x80 ? 192 : 128, 128 | no, 128, 127], o); [[0x88, 94], [0x8c, 93]].forEach(([o, no]) => d.set([0x90, no, 0, 127], o));
  d.set([0x90, 48, 60, 48, 48, 36, 12, 64, 100], 0xa0); [70, 117, 72, 73, 118, 119, 76, 77].forEach((no, i) => d.set([0x90, no], 0xc0 + 4 * i)); return d;
}
export const isGlobal = (d) => d?.length === GLOBAL_SIZE && d[0x20] < 16 && d[0x11] < 3 && d[0x40] < 8;
export const LISTS = { CCS, NOTES, TYPES };
