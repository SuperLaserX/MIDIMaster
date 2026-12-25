// Yamaha RM1x: the fields of a song's setup (1936 bytes), a style's (3232 bytes) and the UTILITY settings of a .R1A file. Offsets,
// ranges and texts from its operating system 1.13: its screens and its disk files, run in the project's SH-2 interpreter. What is not
// listed is kept as it is. Fields as in yamaha-qy700-setup.js, whose getField and setField read and write them.
//
// A style holds what a song does, 310h or 510h bytes higher, and besides it which phrases its 16 sections play.

import { deliveredSettings } from './yamaha-rm1x-empty.js';

export { getField, setField } from './yamaha-qy700-setup.js';

const f = (at, { size = 1, n = 1, step = size, min = 0, max = 127, zero = 0, text = false, signed = false } = {}) => ({ at, size, n, step, min, max, zero, text, signed });
const each = (at, o = {}) => f(at, { n: 16, ...o });

/** Where the parameters of a part (XG 08 pp xx) lie in a song: xx -> offset of track 1. The RM1x has no part number of its own: track 1 is part 1. */
export const PART_AT = { 0x01: 0x20, 0x02: 0x30, 0x03: 0x40, 0x07: 0x50, 0x0b: 0x60, 0x0e: 0x70, 0x11: 0x80, 0x12: 0x90, 0x13: 0xa0, 0x14: 0xb0, 0x18: 0xc0, 0x19: 0xd0,
  0x1a: 0xe0, 0x1b: 0xf0, 0x1c: 0x100, 0x23: 0x110, 0x67: 0x140, 0x68: 0x150, 0x15: 0x160, 0x50: 0x170, 0x51: 0x180, 0x52: 0x190 };
/** The same for the effects (XG 02 01 xx). */
export const EFFECT_AT = { 0x00: 0x1a0, 0x01: 0x1a1, 0x02: 0x1a2, 0x03: 0x1a3, 0x04: 0x1a4, 0x05: 0x1a5, 0x06: 0x1a6, 0x20: 0x1a7, 0x21: 0x1a8, 0x22: 0x1a9, 0x23: 0x1aa, 0x24: 0x1ab, 0x25: 0x1ac,
  0x2e: 0x1ae, 0x40: 0x1af, 0x41: 0x1b0, 0x58: 0x1be, 0x59: 0x1bf, 0x5a: 0x1c0, 0x5b: 0x1c1, 0x0d: 0x1c2, 0x2d: 0x1c3, 0x57: 0x1c4, 0x0c: 0x1c5, 0x2c: 0x1c6, 0x56: 0x1c7 };
/** Variation parameters 1-5 and 10: words here, two 7 bit bytes over MIDI. */
export const VARIATION_AT = 0x1b2, VARIATION_PARAMS = [0, 1, 2, 3, 4, 9];

/** What a song and a style both hold, by the song's offsets. */
const SHARED = {
  pitchBend: each(0x120, { size: 2, max: 0x3fff, zero: 0x2000 }), portamento: each(0x140, { max: 1 }),
  beatStretch: each(0x1c8, { max: 10 }), clockShift: each(0x1d8, { min: -96, max: 96, signed: true }), gateTime: each(0x1e8, { max: 200 }), velocity: each(0x1f8, { min: -127, max: 127, signed: true }),
  unison: each(0x208, { max: 7 }), octaver: each(0x218, { min: -10, max: 10, signed: true }), harmonize1: each(0x228, { min: -99, max: 99, signed: true }), harmonize2: each(0x238, { min: -99, max: 99, signed: true }),
  // 16 steps of a measure, 16 tracks: entry step + 16 x track
  grooveNote: f(0x248, { n: 256, min: -99, max: 99, signed: true }), grooveClock: f(0x348, { n: 256, min: -120, max: 120, signed: true }),
  grooveGate: f(0x448, { n: 256, min: -120, max: 120, signed: true }), grooveVelocity: f(0x548, { n: 256, min: -127, max: 127, signed: true }),
  delayTime: each(0x648, { size: 2, max: 1920 }), delayLevel: each(0x668), delayRepeats: each(0x678, { max: 64 }),
  delayVelocity: each(0x688, { min: -127, max: 127, signed: true }), delayNote: each(0x698, { min: -24, max: 127, signed: true }), delayGate: each(0x6a8, { min: -100, max: 100, signed: true }), delayClock: each(0x6b8, { min: -100, max: 100, signed: true }),
  arpType: f(0x6c8, { max: 5 }), arpSort: f(0x6c9, { max: 1 }), arpHold: f(0x6ca, { max: 1 }), arpOctave: f(0x6cb, { min: 1, max: 4 }),
  lowBoostGain: f(0x6cc, { min: 0x28, max: 0x58, zero: 0x40 }), lowBoostFreq: f(0x6cd, { min: 8, max: 40 }),
  knobTemplate: f(0x6ce, { max: 5 }), knobAParam: f(0x6cf, { n: 8, max: 255 }), knobATrack: f(0x6d7, { n: 8, max: 128 }), knobBParam: f(0x6df, { n: 8, max: 255 }), knobBTrack: f(0x6e7, { n: 8, max: 128 }),
  midiOut: each(0x6ef, { max: 15 }), toTg: each(0x6ff, { max: 15 }),
};
/** How much higher a style holds the byte a song has at `o`. */
export const styleShift = (o) => (o < 0x6c8 ? 0x310 : 0x510);
const higher = (fields) => Object.fromEntries(Object.entries(fields).map(([k, d]) => [k, { ...d, at: d.at + styleShift(d.at) }]));

export const SONG_FIELDS = { tempo: f(0, { size: 2, min: 250, max: 3000 }), name: f(0x0a, { size: 8, text: true }), ...SHARED };
export const STYLE_FIELDS = {
  tempo: f(0, { size: 2, min: 250, max: 3000 }), name: f(6, { size: 8, text: true }), meter: each(0x0e), measures: each(0x1e, { max: 255 }),
  // entry track + 16 x section; none: FE
  category: f(0x2e, { n: 256, max: 255 }), phrase: f(0x12e, { n: 256, max: 255 }), noteShift: f(0x22e, { n: 256, min: -99, max: 99, signed: true }),
  ownVoice: f(0x32e, { size: 2 }), // a bit a track, track 1 the lowest
  userTable: f(0x9d8, { size: 2, n: 256, max: 0xffff }), ...higher(SHARED),
};
export const USER = 0xf8, NONE = 0xfe;

// ---- Texts, as on the unit's screens ------------------------------------------------------------------------------
const list = (texts, from = 0) => texts.map((t, i) => [i + from, t]);
export const LISTS = {
  beatStretch: list([25, 33, 50, 66, 75, 100, 125, 150, 200, 300, 400].map((v) => `${v}%`)),
  unison: list(['OFF', ...Array.from({ length: 7 }, (_, i) => `x${i + 2}`)]),
  delayTime: [[30, '64th'], [40, '32nd triplet'], [60, '32nd'], [80, '16th triplet'], [120, '16th'], [160, '8th triplet'], [240, '8th'], [320, 'Quarter triplet'], [360, 'Dotted 8th'], [480, 'Quarter'], [720, 'Dotted quarter'], [960, 'Half'], [1920, 'Whole']],
  delayNote: [[127, 'RND'], ...Array.from({ length: 49 }, (_, i) => [i - 24, i > 24 ? `+${i - 24}` : String(i - 24)])],
  arpType: list(['OFF', 'UP', 'DOWN', 'ALTER1', 'ALTER2', 'RANDOM']), offOn: list(['OFF', 'ON']),
  lowBoostFreq: list(['50', '56', '63', '70', '80', '90', '100', '110', '125', '140', '160', '180', '200', '225', '250', '280', '315', '355', '400', '450', '500', '560', '630', '700', '800', '900', '1.0k', '1.1k', '1.2k', '1.4k', '1.6k', '1.8k', '2.0k'].map((t) => `${t} Hz`), 8),
  knobTemplate: list(['DEFLT', 'VOLUME', 'PAN', 'REVERB', 'CHORUS', 'VARI.']),
};
/** What knobs A1-A8 and B1-B8 do by themselves. */
export const KNOBS = [['BeatStrtch', 'ClockShift', 'GateTime', 'Velocity', 'Cutoff', 'Resonance', 'EGDecay', 'PitchBend'], ['MidiDelay', 'Octaver', 'Harmonize1', 'Harmonize2', 'Variation', 'Chorus', 'Reverb', 'Volume']];
export const KNOB_PARAMS = [[7, 'Volume'], [10, 'Panpot'], [91, 'ReverbSend'], [93, 'ChorusSend'], [94, 'Vari.Send']];

const FILTER = ['Note', 'Pitch Bend', 'Control Change', 'Program Change', 'Poly After Touch', 'Ch.After Touch', 'Exclusive'];
const OFF_ON = ['OFF', 'ON'];
/** The UTILITY settings: [key, name, offset, values, [min, max] or { size, min, max, zero, step } or { bit }]. */
export const UTILITY = [
  { page: 'System', items: [['tune', 'Master Tune', 0, 'tune'], ['foot', 'Foot Switch', 28, ['STAT/STP', 'SEC', 'SUS', 'TAP']], ['patternQuantize', 'Pattern Quantize', 29, ['1 measure', '1/16']], ['led', 'LED Display', 30, ['BPM', 'MEAS']], ['lcd', 'LCD Mode', 17, ['POSI', 'NEGA']], ['editView', 'Edit View', 31, ['NORM', 'RM1x']], ['chase', 'Event Chase', 13, ['OFF', 'PC', 'PC/PB/CTRL', 'ALL']]] },
  { page: 'Click', items: [['recCount', 'Rec Count', 19, ['OFF', '1', '2', '3', '4', '5', '6', '7', '8']], ['clickMode', 'Click Mode', 20, ['OFF', 'REC', 'REC/PLAY', 'ALL']], ['clickBeat', 'Click Beat', 21, ['16', '08', '04', '02', '01']]] },
  { page: 'MIDI', items: [['sync', 'MIDI Sync', 3, ['INTR', 'MIDI', 'MTC']], ['control', 'MIDI Control', 4, ['OFF', 'IN', 'OUT', 'IN/OUT']], ['tgOut', 'TG Param Out', 5, OFF_ON], ['echo', 'Echo Back', 6, ['OFF', 'THRU', 'RecM']], ['interval', 'SysEx Interval', 14, Array.from({ length: 10 }, (_, i) => `${i * 100} ms`)],
    ['voiceTg', 'Voice Setup To TG', 36, OFF_ON], ['voiceMidi', 'Voice Setup To MIDI', 37, OFF_ON],
    ['mtcHour', 'MTC Start Offset: hours', 32, [0, 23]], ['mtcMinute', 'MTC Start Offset: minutes', 33, [0, 59]], ['mtcSecond', 'MTC Start Offset: seconds', 34, [0, 59]], ['mtcFrame', 'MTC Start Offset: frames', 35, [0, 29]]] },
  { page: 'MIDI filter', items: ['IN', 'OUT'].flatMap((port, i) => FILTER.map((n, bit) => [`filter${i}${bit}`, `${n} ${port}`, 8 + i * 2, { bit }])) },
];
export const FILTER_NAMES = FILTER;
export const newSettings = deliveredSettings;
