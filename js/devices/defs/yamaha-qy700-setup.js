// Yamaha QY700: the fields of a song's setup (4904 bytes), a style's setup (2448 bytes) and the UTILITY settings of a
// .Q7A file. Offsets and ranges come from the v1.10 operating system: its screens, its edit routines and its MIDI
// receiver, run in the project's SH-1 interpreter. Everything not listed is kept as it is.
//
// field = { at, size (1, 2 or a text length), n: how many, step: bytes between them, min, max, zero: the stored value shown as 0 }.

const f = (at, { size = 1, n = 1, step = size, min = 0, max = 127, zero = 0, text = false, signed = false } = {}) => ({ at, size, n, step, min, max, zero, text, signed });
const arr = (at, n, o = {}) => f(at, { n, ...o });

/** Where the parameters of a part (XG 08 pp xx) sit in a song's setup: xx -> offset of part 1 (then one byte a part). */
export const PART_AT = { 0x00: 0x1c4, 0x01: 0x1e4, 0x02: 0x204, 0x03: 0x224, 0x05: 0x244, 0x07: 0x264, 0x08: 0x284, 0x09: 0x2a4, 0x0b: 0x2c4, 0x0c: 0x2e4,
  0x0d: 0x304, 0x0e: 0x324, 0x11: 0x344, 0x12: 0x364, 0x13: 0x384, 0x14: 0x3a4, 0x15: 0x3c4, 0x16: 0x3e4, 0x17: 0x404, 0x18: 0x424, 0x19: 0x444, 0x1a: 0x464,
  0x1b: 0x484, 0x1c: 0x4a4, 0x20: 0x4c4, 0x21: 0x4e4, 0x22: 0x504, 0x23: 0x524, 0x67: 0x544, 0x68: 0x564 };
/** Where the parameters of a drum note (XG 3n rr xx) sit: xx -> offset of note 13 in drum setup 1 (2 x 79 bytes). */
export const DRUM_AT = Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f].map((x, i) => [x, 0x588 + i * 0x9e]));
/** The same in a style's setup: one drum setup of its own (XG 32 rr xx inside the unit), without mute group and filters. */
export const STYLE_DRUM_AT = Object.fromEntries([0, 1, 2, 4, 5, 6, 7, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f].map((x, i) => [x, 0x148 + i * 0x4f]));
export const DRUM_LOW = 13, DRUM_NOTES = 79;
/** Where the effect parameters (XG 02 01 xx) sit in a song's setup; a style's are the same bytes 9CEh lower. */
export const EFFECT_AT = { 0x00: 0xeca, 0x01: 0xecb, 0x02: 0xecc, 0x03: 0xecd, 0x04: 0xece, 0x05: 0xecf, 0x06: 0xed0, 0x0c: 0xed1, 0x0d: 0xed2,
  0x20: 0xed3, 0x21: 0xed4, 0x22: 0xed5, 0x23: 0xed6, 0x24: 0xed7, 0x25: 0xed8, 0x26: 0xed9, 0x2c: 0xeda, 0x2d: 0xedb, 0x2e: 0xedc,
  0x40: 0xedd, 0x41: 0xede, 0x56: 0xeec, 0x57: 0xeed, 0x58: 0xeee, 0x59: 0xeef, 0x5a: 0xef0, 0x5b: 0xef1, 0x5f: 0xef2 };
/** Six variation parameters (1-5 and 10, the ones with a screen): words here, two 7 bit bytes over MIDI (XG 02 01 42 up). */
export const VARIATION_AT = 0xee0, VARIATION_PARAMS = [0, 1, 2, 3, 4, 9];
export const STYLE_EFFECTS = 0x9ce;

export const SONG_FIELDS = {
  name: f(0, { size: 12, text: true }),
  trackNames: f(0x0c, { size: 8, n: 32, text: true }),
  tempo: f(0x10c, { size: 2, min: 250, max: 3000 }),
  mutes: f(0x110, { size: 4 }), effectsThru: f(0x114, { size: 4 }), patternMutes: f(0x118, { size: 2 }), specialMutes: f(0x11a),
  masterVolume: f(0x11c), masterTranspose: f(0x11f, { min: 0x28, max: 0x58, zero: 0x40 }),
  // where the song was left: style, section, loop, chord, track, transposition
  lastStyle: f(0x11d), lastSection: f(0x11e), loopFrom: f(0x122, { size: 2, max: 998 }), loopTo: f(0x124, { size: 2, max: 998 }), loopOn: f(0x126, { max: 1 }),
  chord: arr(0x12a, 4), lastTrack: f(0x12e, { max: 31 }), playTranspose: f(0x12f, { min: 0x28, max: 0x58, zero: 0x40 }),
  outA: arr(0x134, 48, { max: 15 }), outB: arr(0x164, 48, { max: 15 }), toTg: arr(0x194, 48, { max: 31 }),
  drumKitBank: arr(0x584, 2), drumKit: arr(0x586, 2),
  clockShift: arr(0xef4, 32, { size: 2, min: -999, max: 999, signed: true }),
  gateTime: arr(0xf34, 32, { max: 200 }), velocityRate: arr(0xf54, 32, { max: 200 }), velocityOffset: arr(0xf74, 32, { min: -99, max: 99, signed: true }),
  template: arr(0xf94, 32, { max: 128 }), quantize: arr(0xfb4, 32, { max: 9 }), strength: arr(0xfd4, 32, { max: 100 }),
  grooveTiming: arr(0xff4, 32, { max: 200 }), grooveVelocity: arr(0x1014, 32, { max: 200 }), grooveGate: arr(0x1034, 32, { max: 200 }),
  drumFrom: arr(0x1054, 64), drumTo: arr(0x1094, 64), drumRate: arr(0x10d4, 64, { max: 200 }),
  drumTable: arr(0x1114, 32, { max: 8 }), transpose: arr(0x1134, 32, { min: -99, max: 99, signed: true }),
  userGroove: f(0x1154, { size: 340 }),
};

export const STYLE_FIELDS = {
  name: f(0, { size: 8, text: true }),
  tempo: f(8, { size: 2, min: 250, max: 3000 }), meter: f(0x0a), icon: f(0x0f), chord: arr(0x0b, 4), mutes: f(0x10, { size: 2 }), effectsThru: f(0x12, { size: 2 }),
  measures: arr(0x14, 8, { max: 255 }), sectionNames: f(0x1c, { size: 8, n: 8, text: true }), next: arr(0x5c, 8, { max: 8 }), ownVoice: f(0x64, { size: 2 }),
  bankMsb: arr(0x66, 16), bankLsb: arr(0x76, 16), program: arr(0x86, 16),
  // 0 normal, 1 drum, 2 / 3 the song's drum setups, 4 the style's own drum setup
  partMode: arr(0x96, 16, { max: 4 }),
  volume: arr(0xa6, 16), pan: arr(0xb6, 16), chorus: arr(0xc6, 16), reverb: arr(0xd6, 16), variation: arr(0xe6, 16),
  cutoff: arr(0xf6, 16, { zero: 0x40 }), resonance: arr(0x106, 16, { zero: 0x40 }), attack: arr(0x116, 16, { zero: 0x40 }), decay: arr(0x126, 16, { zero: 0x40 }), release: arr(0x136, 16, { zero: 0x40 }),
  drumKitBank: f(0x146), drumKit: f(0x147),
  clockShift: arr(0x526, 16, { size: 2, min: -999, max: 999, signed: true }),
  gateTime: arr(0x546, 16, { max: 200 }), velocityRate: arr(0x556, 16, { max: 200 }), velocityOffset: arr(0x566, 16, { min: -99, max: 99, signed: true }),
  template: arr(0x576, 16, { max: 128 }), quantize: arr(0x586, 16, { max: 9 }), strength: arr(0x596, 16, { max: 100 }),
  grooveTiming: arr(0x5a6, 16, { max: 200 }), grooveVelocity: arr(0x5b6, 16, { max: 200 }), grooveGate: arr(0x5c6, 16, { max: 200 }),
  drumFrom: arr(0x5d6, 64), drumTo: arr(0x616, 64), drumRate: arr(0x656, 64, { max: 200 }),
  drumTable: arr(0x696, 16, { max: 8 }), transpose: arr(0x6a6, 16, { min: -99, max: 99, signed: true }),
  inversion: arr(0x6b6, 16, { min: -64, max: 63, signed: true }), openHarmony: arr(0x6c6, 16, { min: -15, max: 15, signed: true }),
  scaleTime: arr(0x6d6, 16, { max: 6 }), beatShift: arr(0x6e6, 16, { min: 0x20, max: 0x60, zero: 0x40 }),
  userGroove: f(0x6f6, { size: 340 }),
};

/** The UTILITY settings: the names and values of the unit's screens. [key, name, offset, values or [min, max]]. */
const FILTER = ['Note', 'Pitch Bend', 'Control Change', 'Program Change', 'Polyphonic After Touch', 'Channel After Touch', 'System Exclusive'];
const ECHO = ['Off', 'Thru A', 'Thru B', 'Thru A,B', 'RecMonitor'], OUTS = ['Off', 'Out-A', 'Out-B', 'Out-A,B'];
export const UTILITY = [
  { page: 'System', items: [['fineTune', 'Master Fine Tune', 0, { size: 2, min: 0, max: 2047, zero: 1024 }], ['coarseTune', 'Master Coarse Tune', 2, { min: 0x28, max: 0x58, zero: 0x40 }],
    ['saver', 'Backlite Saver', 3, ['Off', ...Array.from({ length: 8 }, (_, i) => `${i + 1} Hours`)]], ['bendWheel', 'Wheel Pitch Bend', 4, 'wheel'], ['assignWheel', 'Wheel Assignable', 5, 'wheel'],
    ['foot', 'FootSwitch', 6, ['Start/Stop', 'Section', 'Sustain', 'Sostenuto']]] },
  { page: 'MIDI', items: [['sync', 'MIDI Sync', 7, ['Internal', 'MIDI-A', 'MIDI-B', 'MTC:MIDI-A', 'MTC:MIDI-B']], ['controlIn', 'MIDI Control IN', 8, ['Off', 'In-A', 'In-B', 'In-A,B']],
    ['controlOut', 'MIDI Control OUT', 9, OUTS], ['xgOut', 'XG Parameter OUT', 10, OUTS], ['echoA', 'Echo Back IN-A', 11, ECHO], ['echoB', 'Echo Back IN-B', 12, ECHO],
    ['mtcHour', 'MTC Start Offset: hours', 29, [0, 23]], ['mtcMinute', 'MTC Start Offset: minutes', 30, [0, 59]], ['mtcSecond', 'MTC Start Offset: seconds', 31, [0, 59]], ['mtcFrame', 'MTC Start Offset: frames', 32, [0, 29]]] },
  { page: 'MIDI filter', items: ['IN-A', 'IN-B', 'OUT-A', 'OUT-B'].flatMap((port, i) => FILTER.map((n, bit) => [`filter${i}${bit}`, `${n} ${port}`, 13 + i * 2, { size: 2, bit }])) },
  { page: 'Sequencer', items: [['muteLevel', 'Mute Tracks Level', 21, { min: 0, max: 99, unit: '%', off: 'Off' }], ['chase', 'Event Chase', 22, ['Off', 'PC', 'PC,PB,Ctrl', 'ALL']], ['interval', 'Interval Time', 23, { min: 1, max: 9, unit: ' x100' }]] },
  { page: 'Click', items: ['TG', 'MIDI-A', 'MIDI-B'].flatMap((n, i) => [[`click${i}Ch`, `${n} Channel`, 33 + i * 5, 'click'], [`click${i}AccentNote`, `${n} Accent Note`, 34 + i * 5, 'note'], [`click${i}AccentLevel`, `${n} Accent Level`, 35 + i * 5, [0, 127]],
    [`click${i}Note`, `${n} Normal Note`, 36 + i * 5, 'note'], [`click${i}Level`, `${n} Normal Level`, 37 + i * 5, [0, 127]]]) },
  { page: 'Fingered chord zone', items: [['fingered', 'Fingered', 26, ['Off', 'On']], ['zoneLow', 'Zone Low', 24, 'note'], ['zoneHigh', 'Zone High', 25, 'note'], ['fingerPort', 'Port', 27, ['In-A', 'In-B', 'In-A,B']], ['fingerCh', 'Ch.', 28, 'channel']] },
];

const read = (b, o, d) => {
  let v = 0;
  for (let i = 0; i < d.size; i++) v = v * 256 + b[o + i];
  return d.signed && v >= 2 ** (d.size * 8 - 1) ? v - 2 ** (d.size * 8) : v;
};
/** Read a field (entry `i` of it): a text, a number, or the bytes of a long block. */
export function getField(setup, d, i = 0) {
  const o = d.at + i * d.step;
  if (d.text) return String.fromCharCode(...setup.subarray(o, o + d.size)).trimEnd();
  return d.size > 4 ? setup.slice(o, o + d.size) : read(setup, o, d);
}
/** Write a field in place; numbers are held to the range the unit accepts. */
export function setField(setup, d, i, v) {
  const o = d.at + i * d.step;
  if (d.text) { const s = v.padEnd(d.size).slice(0, d.size); for (let k = 0; k < d.size; k++) setup[o + k] = s.charCodeAt(k) & 127; return; }
  if (d.size > 4) { setup.set(v.subarray(0, d.size), o); return; }
  let x = d.size === 1 || d.max !== 127 ? Math.max(d.min, Math.min(d.max, v)) : v;
  if (x < 0) x += 2 ** (d.size * 8);
  for (let k = d.size - 1; k >= 0; k--) { setup[o + k] = x % 256; x = Math.floor(x / 256); }
}
