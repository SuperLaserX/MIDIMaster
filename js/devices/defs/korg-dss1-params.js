// The Korg DSS-1: the 80 values and the name of a program, a multisound's settings, and the messages. All of it is read from
// its own system program 3.6 (main program 860336 / 860436 / 860536, voice program 860236) and run there in an emulator;
// docs/devices/korg-dss1.md has the evidence.
//
//   F0 42 4c F7                    -> F0 42 3t 0B F7           which model (c: its receive channel, t: its transmit channel)
//   F0 42 3c 0B 12 F7              -> 42 mm                    its mode (0 Play ... 8 Program Parameter); taken in every mode
//   F0 42 3c 0B 13 F7                                          go to Play mode; it sends a program change when it had to move
// Everything below is taken in Play mode only:
//   F0 42 3c 0B 10 pp F7           -> 40 + 80 values           stored program pp (0-31), without its name
//   F0 42 3c 0B 17 F7              -> 46 + 32 x 8 characters   the names of the 32 programs
//   F0 42 3c 0B 40 (80) (8) F7     -> 23 taken, 24 refused     the program to play: 80 values and the 8 characters of its name.
//                                                              Without the name it is refused, so the unit's own 40 cannot go back as it is
//   F0 42 3c 0B 41 nn vv F7                                    one value (nn: NUMBER below), no answer, NOT checked by the unit;
//   F0 42 3c 0B 41 2E|34 lo hi F7                              a delay time, 7 bits each
//   F0 42 3c 0B 11 pp F7           -> 21 done, 22 refused      writes the program being played into pp
//   F0 42 3c 0B 16 F7              -> 45 nn (name 8, length 6) x nn, sum    the multisounds in memory
//   F0 42 3c 0B 15 mm F7           -> 44 mm name 8, length 6, loop | sounds, highest shift, 36 a sound, sum
//   F0 42 3c 0B 44 ... F7          -> 23 / 24                  a multisound's settings; 45 ... F7 -> 23 / 24: the list
//   F0 42 3c 0B 14 (start 6) (end 6) F7 -> 43 start, end, 2 bytes a word, sum    the wave memory (12 bits a word, 262144 words)
// A byte of 8 bits travels as two: the top seven bits, then the last bit in bit 6. A sum is the low 7 bits of the total of
// the bytes from the function byte's follower up to the sum.
// The unit checks no number it is sent: a multisound above 15, a value number above 77 or more than 16 sounds would write
// outside its tables. Nothing here builds such a message (M throws).
import { programList } from '../generic/program-list.js';

export const MODEL = 0x0b, PROGRAMS = 32, VALUES = 80, NAME_AT = 80, NAME_LEN = 8, SIZE = VALUES + NAME_LEN;
export const MULTISOUNDS = 16, SOUNDS = 16, SOUND_AT = 13, SOUND_SIZE = 21, MS_SIZE = SOUND_AT + SOUNDS * SOUND_SIZE, WORDS = 0x40000;
export const MODES = ['Play', 'Sample', 'Edit Sample', 'Create Waveform', 'Multi Sound', 'MIDI', 'System', 'Disk Utility', 'Program Parameter'];
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const texts = (...t) => t.map((x, i) => [i, x]);
const two = (v) => String(v).padStart(2, '0');
const to = (max, more) => ({ min: 0, max, ...more });

export const G = {
  osc1: 'OSC 1', osc2: 'OSC 2', osc: 'OSC', oscMg: 'OSC MG', bend: 'Auto Bend', noise: 'Noise', vcf: 'VCF', vcfMg: 'VCF MG', vcfEg: 'VCF EG', vca: 'VCA', vcaEg: 'VCA EG',
  vel: 'Velocity', touch: 'After Touch', joy: 'Joystick', kbd: 'Keyboard', eq: 'EQ', ddlMg: 'DDL MG', ddl1: 'DDL-1', ddl2: 'DDL-2',
};
const OCT = texts("16'", "8'", "4'"), WHICH = texts('Off', 'OSC 1', 'OSC 2', 'Both'), OFF_ON = texts('Off', 'On');
const MS_LIST = programList({ object: 'multisound', count: MULTISOUNDS, label: (v) => two(v + 1) });
const SW = { options: OFF_ON, control: 'switch' };
const eg = (e, group, at, page) => ['Attack', 'Decay', 'Break Point', 'Slope', 'Sustain', 'Release'].map((label, k) => [at + k, `${e}${'adbsur'[k]}`, group, label, to(63, k === 2 ? { help: 'The level the decay goes to.' } : k === 3 ? { help: 'The time from the break point to the sustain level.' } : {}), page]);
/** A delay time: two bytes of seven bits, low first. */
const time = (at) => ({ min: 0, max: 500, unit: ' ms', size: 2, get: (d) => Math.min(500, (d[at] & 127) | ((d[at + 1] & 127) << 7)), set: (d, v) => { d[at] = v & 127; d[at + 1] = (v >> 7) & 127; } });
// offset in the dump, key, card, label, range and texts, the unit's page (PROGRAM PARAMETER, two digits)
const ROWS = [
  [65, 'oct1', G.osc1, 'Octave', { options: OCT }, 11], [60, 'ms1', G.osc1, 'Multisound', { ...MS_LIST }, 12],
  [0, 'mix', G.osc1, 'Mix', { min: 0, max: 100, unit: '%', get: (d) => Math.min(100, d[0]), set: (d, v) => { d[0] = v; d[1] = 100 - v; }, help: 'The level of OSC 1. OSC 2 gets the rest of 100%.' }, 14],
  [66, 'oct2', G.osc2, 'Octave', { options: OCT }, 11], [61, 'ms2', G.osc2, 'Multisound', { ...MS_LIST }, 13],
  [67, 'detune', G.osc2, 'Detune', to(63), 15], [68, 'interval', G.osc2, 'Interval', to(11, { help: 'Semitones above OSC 1.' }), 15],
  [63, 'sync', G.osc, 'Sync', SW, 16], [64, 'resolution', G.osc, 'Resolution', { options: texts('6 bit', '7 bit', '8 bit', '10 bit', '12 bit') }, 16],
  [69, 'mgSelect', G.oscMg, 'Select', { options: WHICH, help: 'The oscillators with vibrato.' }, 17], [70, 'mgFreq', G.oscMg, 'Frequency', to(31), 17], [71, 'mgInt', G.oscMg, 'Intensity', to(15), 17], [72, 'mgDelay', G.oscMg, 'Delay', to(15), 17],
  [73, 'abSelect', G.bend, 'Select', { options: WHICH, help: 'The oscillators that slide into their pitch.' }, 18], [74, 'abPolarity', G.bend, 'Polarity', { options: texts('Down', 'Up') }, 18],
  [2, 'abInt', G.bend, 'Intensity', to(127, { help: 'Two steps are a semitone. Down above the range limit shows ":W" on the unit.' }), 19], [75, 'abTime', G.bend, 'Time', to(31), 19],
  [3, 'noise', G.noise, 'Level', to(63), 21],
  [4, 'vcfMode', G.vcf, 'Mode', { options: texts('12 dB', '24 dB') }, 31], [5, 'vcfPolarity', G.vcf, 'EG Polarity', { options: texts('-', '+') }, 31],
  [6, 'cutoff', G.vcf, 'Cutoff', to(127), 32], [7, 'egInt', G.vcf, 'EG Intensity', to(63), 32], [8, 'reso', G.vcf, 'Resonance', to(63), 33], [9, 'track', G.vcf, 'Keyboard Track', to(63), 33],
  [10, 'fmgFreq', G.vcfMg, 'Frequency', to(63), 34], [12, 'fmgInt', G.vcfMg, 'Intensity', to(63), 34], [11, 'fmgDelay', G.vcfMg, 'Delay', to(63), 34],
  ...eg('f', G.vcfEg, 13, 35),
  [20, 'level', G.vca, 'Total Level', to(63), 36],
  // bit 6 is the sign: 64 shows as 00 too
  [19, 'decayTrack', G.vca, 'Decay Keyboard Track', { min: -63, max: 63, get: (d) => (d[19] & 64 ? -(d[19] & 63) : d[19] & 63), set: (d, v) => { d[19] = v < 0 ? 64 - v : v; }, help: 'Below 0, high keys decay more slowly.' }, 37],
  ...eg('a', G.vcaEg, 21, 38),
  [27, 'velBend', G.vel, 'Auto Bend Intensity', to(63), 41], [28, 'velCutoff', G.vel, 'VCF Cutoff', to(63), 42],
  [29, 'velFa', G.vel, 'VCF EG Attack', to(63), 43], [30, 'velFd', G.vel, 'VCF EG Decay', to(63), 43], [31, 'velFs', G.vel, 'VCF EG Slope', to(63), 43],
  [32, 'velLevel', G.vel, 'VCA Level', to(63), 44], [33, 'velAa', G.vel, 'VCA EG Attack', to(63), 45], [34, 'velAd', G.vel, 'VCA EG Decay', to(63), 45], [35, 'velAs', G.vel, 'VCA EG Slope', to(63), 45],
  [77, 'velSwitch', G.vel, 'Multisound Change', { options: [[0, 'Off'], ...upTo(31).map((i) => [i + 1, two(i + 1)])], control: 'list', help: 'From this velocity up, OSC 1 plays the multisound of OSC 2.' }, 46],
  [36, 'atMg', G.touch, 'OSC MG', to(15, { help: 'Vibrato.' }), 51], [38, 'atVcfMode', G.touch, 'VCF Mode', { options: texts('MG Mod', 'Cutoff') }, 52], [37, 'atVcf', G.touch, 'VCF', to(15), 52], [39, 'atVca', G.touch, 'VCA Level', to(15), 53],
  [40, 'bendRange', G.joy, 'Pitch Bend Range', to(12, { help: 'Semitones.' }), 61], [41, 'bendVcf', G.joy, 'VCF Sweep', SW, 62],
  [62, 'bendLimit', G.joy, 'Range Limit', to(127, { readOnly: true, generator: false, help: 'Semitones. Set by the DSS-1 from the two multisounds. A range above it shows ":Warning" on the unit.' }), 61],
  [78, 'assign', G.kbd, 'Assign Mode', { options: texts('Poly 2', 'Poly 1', 'Unison') }, 63],
  [76, 'uniDetune', G.kbd, 'Unison Detune', to(7, { format: (v) => two(v + 1), parse: (t) => Number.parseInt(t, 10) - 1 }), 64], [79, 'uniVoices', G.kbd, 'Unison Voices', { options: texts('2', '4', '6', '8') }, 64],
  [42, 'bass', G.eq, 'Bass', { min: -4, max: 8, bias: 4 }, 65], [43, 'treble', G.eq, 'Treble', { min: -4, max: 8, bias: 4 }, 65],
  [44, 'mgA', G.ddlMg, 'MG-A Frequency', to(63), 71], [45, 'mgB', G.ddlMg, 'MG-B Frequency', to(63), 71],
  [46, 'time1', G.ddl1, 'Time', time(46), 81], [48, 'feedback1', G.ddl1, 'Feedback', to(15), 82], [49, 'fx1', G.ddl1, 'Effect Level', to(15), 83], [50, 'mgA1', G.ddl1, 'MG-A', to(63), 84], [51, 'mgB1', G.ddl1, 'MG-B', to(63), 84],
  [52, 'input2', G.ddl2, 'Input', { options: texts('Direct', 'DDL-1') }, 91], [53, 'time2', G.ddl2, 'Time', time(53), 92], [55, 'feedback2', G.ddl2, 'Feedback', to(15), 93], [56, 'fx2', G.ddl2, 'Effect Level', to(15), 94],
  [57, 'mgA2', G.ddl2, 'MG-A', to(63), 95], [58, 'mgB2', G.ddl2, 'MG-B', to(63), 95], [59, 'invert2', G.ddl2, 'Mod Invert', SW, 96],
];
export const PARAMS = ROWS.map(([offset, key, group, label, more, page]) => ({ key, group, label, offset, size: 1, page, ...more, help: `${more.help ? `${more.help} ` : ''}Page F${page}.` }));
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
/** The number of a value in message 41: the dump's place, less the second byte of the two delay times. */
export const numberOf = (offset) => (offset < 47 ? offset : offset < 54 ? offset - 1 : offset - 2);
/** The values message 41 stores without telling the sound: DDL-2 Time (the unit sends its voices DDL-2 Feedback in its place: bank 1 3BD6 counts
 * the number up before it keeps it), DDL-2 Mod Invert and Unison Detune (no branch at 3C29). The editor sends the whole program for these. */
export const DEAF = new Set([53, 59, 76]);
/** How long the unit is busy with a single change, in ms, by its number (from the emulated unit, with a margin): after Assign Mode and Unison
 * Voices its voice program clears its tables with the serial interrupt masked (D319) and loses the bytes that arrive then; a multisound
 * takes it 80 ms; it mutes a delay for 30 ms when its time, feedback or level changes. */
export const BUSY = { 0x4c: 20, 0x4d: 30, 0x3a: 100, 0x3b: 100, 0x2e: 40, 0x2f: 40, 0x30: 40, 0x35: 40, 0x36: 40 };
/** After-touch to the VCF: the unit's voices hold one amount for each mode, and a single change of either setting clears the other mode's
 * amount (b8 875E). Both settings go, the one that follows the mode last: [first, last] offsets. */
export const touchOrder = (d) => (d[38] ? [37, 38] : [38, 37]);
/** The highest value of each of the 80 bytes that the unit's own pages give. */
export const TOP = (() => {
  const t = new Array(VALUES).fill(0);
  for (const p of PARAMS) t[p.offset] = p.options ? Math.max(...p.options.map(([v]) => v)) : p.bias ? p.max + p.bias : p.key === 'decayTrack' ? 127 : p.size === 2 ? 127 : p.max;
  t[1] = 100; t[47] = t[54] = 3;
  return t;
})();
// Names: the display's own characters (an HD44780: 5C is the yen sign, 7E and 7F are arrows). The unit's name entry (bank 1, 7818 and
// 93F6) reaches 20h-7Fh and turns * ? " into spaces, so the name box leaves those three out; what the unit holds is kept as it is.
const SHOWN = { 0x5c: '¥', 0x7e: '→', 0x7f: '←' }, BACK = new Map(Object.entries(SHOWN).map(([c, ch]) => [ch, Number(c)]));
const NAME_OK = (c) => (c >= 32 && c < 128 ? c : 32);
const textOf = (bytes) => Array.from(bytes, (c) => SHOWN[c] ?? String.fromCharCode(NAME_OK(c))).join('').trimEnd();
const codesOf = (text) => { const t = [...String(text ?? '')]; return Array.from({ length: NAME_LEN }, (_, i) => (i < t.length ? NAME_OK(BACK.get(t[i]) ?? t[i].charCodeAt(0)) : 32)); };
/** The characters of the name box. */
export const CHARS = Array.from({ length: 96 }, (_, i) => 32 + i).filter((c) => !'*?"'.includes(String.fromCharCode(c))).map((c) => SHOWN[c] ?? String.fromCharCode(c)).join('');
export const NAME_HELP = 'Up to 8 characters. The DSS-1 has no * ? and ".';
/** The 80 values the unit's pages can hold and 8 characters: it checks nothing it is sent. */
export function tidy(d) {
  const e = new Uint8Array(SIZE);
  for (let i = 0; i < VALUES; i++) e[i] = Math.min(d[i] ?? 0, TOP[i]);
  e[1] = 100 - e[0];
  for (const at of [46, 53]) if ((e[at] | (e[at + 1] << 7)) > 500) { e[at] = 500 & 127; e[at + 1] = 500 >> 7; }
  for (let i = 0; i < NAME_LEN; i++) e[NAME_AT + i] = NAME_OK(d[NAME_AT + i] ?? 32);
  return e;
}
export const nameOf = (d) => textOf(Array.from(d).slice(NAME_AT, SIZE));
export const withName = (d, text) => { const e = Uint8Array.from(d); e.set(codesOf(text), NAME_AT); return e; };
export function initProgram() {
  const d = new Uint8Array(SIZE), put = (o) => { for (const [k, v] of Object.entries(o)) { const p = BY_KEY.get(k); if (p.set) p.set(d, v); else d[p.offset] = v + (p.bias || 0); } };
  put({ oct1: 1, oct2: 1, mix: 100, resolution: 4, cutoff: 127, fb: 63, fs: 63, fu: 63, level: 63, ad: 63, ab: 63, as: 63, au: 63, mgFreq: 18, fmgFreq: 44, bendRange: 2, bass: 0, treble: 0, mgA: 20, mgB: 20, time1: 200, time2: 200, assign: 1, uniVoices: 3, bendLimit: 12 });
  return withName(d, 'INIT');
}
/** What the unit warns of, from the range limit it keeps in byte 62 (12 less the higher "highest key shift" of the two multisounds):
 *  ":Warning" on page F61 when the pitch bend range is above it, ":W" on F19 when Auto Bend starts above the pitch by more. */
export const rangeWarning = (d) => d[40] > d[62];
export const bendWarning = (d) => d[74] === 0 && (d[2] >> 1) > d[62];
/** Equal programs: the range limit is the unit's own. */
export const sameSound = (a, b) => !!a && !!b && a.length >= VALUES && b.length >= VALUES && upTo(VALUES).every((i) => i === 62 || a[i] === b[i]);

// ------------------------------------------------------------------ multisound
export const RATES = [32, 24, 16, 48]; // kHz, by the low two bits of a sound's last byte
const SHIFT = [0, 5, 12, -7]; // semitones the unit allows for each rate when it works out the highest key shift
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** A key as the unit shows it: 60 is C 4. */
export const keyName = (v) => `${KEYS[v % 12]}${Math.floor(v / 12) - 1}`;
const NOTES = upTo(128).map((v) => [v, keyName(v)]);
const word = (at) => ({ min: 0, max: WORDS - 1, input: 'number', get: (d) => d[at] | (d[at + 1] << 8) | (d[at + 2] << 16), set: (d, v) => { d[at] = v & 255; d[at + 1] = (v >> 8) & 255; d[at + 2] = (v >> 16) & 255; } });
/** A number of 3 bytes of a multisound, the low one first. */
export const word24 = (d, at) => d[at] | (d[at + 1] << 8) | (d[at + 2] << 16);
export const putWord24 = (d, at, v) => { d[at] = v & 255; d[at + 1] = (v >> 8) & 255; d[at + 2] = (v >> 16) & 255; };
/** Start and loop start are kept from the multisound's first word; the unit's pages show them from the sound's own (less the sizes of those before it). */
const before = (d, i) => { let n = 0; for (let k = 0; k < i; k++) n += word24(d, SOUND_AT + k * SOUND_SIZE + 5); return n; };
const place = (at, i) => ({ ...word(at), get: (d) => Math.max(0, word24(d, at) - before(d, i)), set: (d, v) => putWord24(d, at, Math.min(0xffffff, v + before(d, i))) });
export const soundsOf = (d) => Math.min(SOUNDS, d[11] & 0x1f);
/** As the unit does when a key assignment is entered (its page F3): the highest shift up of any sound, less what its rate allows. */
export function highestShift(d) {
  let top = 0;
  for (let i = 0; i < soundsOf(d); i++) { const at = SOUND_AT + i * SOUND_SIZE; top = Math.max(top, d[at] - d[at + 1] - SHIFT[d[at + 20] & 3]); }
  return top & 127;
}
const key = (at, label, help) => ({ label, offset: at, options: NOTES, get: (d) => d[at] & 127, set: (d, v) => { d[at] = v; d[12] = highestShift(d); }, help });
const soundParams = (i) => {
  const at = SOUND_AT + i * SOUND_SIZE, group = 'Sound', section = `s${i}`, hide = { dynamic: (d) => ({ hidden: i >= soundsOf(d) }) };
  return [
    { key: `top${i}`, ...key(at, 'Top Key', 'The highest key that plays this sound. Page F3.') },
    { key: `orig${i}`, ...key(at + 1, 'Original Key', 'The key that plays the sound as it was recorded. Page F3.') },
    { key: `transpose${i}`, label: 'Transpose', offset: at + 20, options: texts('TR', 'NT'), shift: 6, bits: 1, help: 'NT: every key plays the recorded pitch. Page F3.' },
    { key: `tune${i}`, label: 'Tune', offset: at + 2, min: -63, max: 63, bias: 64, help: 'Page F2.' },
    { key: `level${i}`, label: 'Level', offset: at + 3, min: 1, max: 64, help: 'Page F2.' },
    { key: `cutoff${i}`, label: 'Cutoff', offset: at + 4, min: 1, max: 64, help: 'Page F2.' },
    { key: `start${i}`, label: 'Sound Start', offset: at + 8, ...place(at + 8, i), help: 'In words, from the first word of the sound. Page F4.' },
    { key: `length${i}`, label: 'Sound Length', offset: at + 11, ...word(at + 11), help: 'In words. Page F4.' },
    { key: `loopStart${i}`, label: 'Loop Start', offset: at + 14, ...place(at + 14, i), help: 'In words, from the first word of the sound. Page F6.' },
    { key: `loopLength${i}`, label: 'Loop Length', offset: at + 17, ...word(at + 17), help: 'In words. Page F6.' },
    { key: `size${i}`, label: 'Memory Size', offset: at + 5, ...word(at + 5), readOnly: true, generator: false, help: 'The words the sound takes in the wave memory. The sounds stand one behind the other.' },
    { key: `rate${i}`, label: 'Sampling Frequency', offset: at + 20, options: RATES.map((r, v) => [v, `${r} kHz`]), shift: 0, bits: 2, readOnly: true, generator: false, help: 'As it was recorded.' },
  ].map((p) => ({ size: 1, group, section, ...p, ...hide }));
};
export const MS_SECTIONS = [{ key: 'ms', label: 'Multisound' }, ...upTo(SOUNDS).map((i) => ({ key: `s${i}`, label: `Sound ${i + 1}` }))];
export const MS_PARAMS = [
  { key: 'loop', group: 'Multisound', section: 'ms', label: 'Loop', offset: 11, size: 1, shift: 6, bits: 1, ...SW, help: 'Page F5.' },
  { key: 'sounds', group: 'Multisound', section: 'ms', label: 'Sounds', offset: 11, size: 1, shift: 0, bits: 5, min: 1, max: SOUNDS, readOnly: true, generator: false, help: 'Sounds are added and removed on the DSS-1.' },
  { key: 'words', group: 'Multisound', section: 'ms', label: 'Length', offset: 8, ...word(8), readOnly: true, generator: false, help: 'Words of the wave memory.' },
  { key: 'shift', group: 'Multisound', section: 'ms', label: 'Highest Key Shift', offset: 12, size: 1, min: 0, max: 127, readOnly: true, generator: false, help: 'Semitones. Follows the keys of the sounds. It lowers the range limit of pitch bend.' },
  ...upTo(SOUNDS).flatMap(soundParams),
];
export const msName = (d) => textOf(Array.from(d).slice(0, NAME_LEN));
export const withMsName = (d, text) => { const e = Uint8Array.from(d); e.set(codesOf(text), 0); return e; };
/** A multisound with one sound across the keyboard: only to show the page before anything is read. */
export function initMultisound() {
  const d = new Uint8Array(MS_SIZE); d.set(withMsName(d, 'NO-NAME').subarray(0, NAME_LEN)); d[11] = 1;
  d.set([127, 60, 64, 64, 64], SOUND_AT); d[12] = highestShift(d);
  return d;
}
/** The bytes of a multisound that count: its head and the sounds it has. */
const msUsed = (d) => SOUND_AT + soundsOf(d) * SOUND_SIZE;
export const sameMultisound = (a, b) => !!a && !!b && a.length === MS_SIZE && b.length === MS_SIZE && msUsed(a) === msUsed(b) && upTo(msUsed(a)).every((i) => a[i] === b[i]);

// ------------------------------------------------------------------ messages
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const msg = (ctx, ...rest) => [0xf0, 0x42, 0x30 | chOf(ctx), MODEL, ...rest, 0xf7];
/** A byte of 8 bits as the two the unit sends, and back. */
export const split = (b) => [(b >> 1) & 127, (b & 1) << 6];
export const join = (hi, lo) => ((hi << 1) | ((lo >> 6) & 1)) & 255;
export const sum = (bytes) => bytes.reduce((s, v) => (s + v) & 127, 0);
const inRange = (n, count, what) => { if (!(Number.isInteger(n) && n >= 0 && n < count)) throw new Error(`${what} ${n}: the DSS-1 has ${count}.`); return n; };
const word3 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255].flatMap(split);
function msBody(n, d) {
  const count = soundsOf(d); if (!count) throw new Error('A multisound has 1 to 16 sounds.');
  const body = [inRange(n, MULTISOUNDS, 'Multisound'), ...Array.from(d.subarray(0, NAME_LEN), NAME_OK), ...[d[8], d[9], d[10]].flatMap(split), (d[11] & 0x40) | count, d[12] & 127];
  for (let i = 0; i < count; i++) { const s = d.subarray(SOUND_AT + i * SOUND_SIZE, SOUND_AT + (i + 1) * SOUND_SIZE); body.push(...Array.from(s.subarray(0, 5), (v) => v & 127), ...Array.from(s.subarray(5, 20)).flatMap(split), s[20] & 0x43); }
  return [...body, sum(body)];
}
export const M = {
  ask: (ctx) => [0xf0, 0x42, 0x40 | chOf(ctx), 0xf7],
  select: (ctx, n) => [0xc0 | chOf(ctx), inRange(n, PROGRAMS, 'Program')],
  mode: (ctx) => msg(ctx, 0x12), play: (ctx) => msg(ctx, 0x13),
  request: (ctx, n) => msg(ctx, 0x10, inRange(n, PROGRAMS, 'Program')),
  names: (ctx) => msg(ctx, 0x17),
  dump: (ctx, d) => msg(ctx, 0x40, ...tidy(d)),
  /** One value by its place in the dump: the unit takes the number without checking it. */
  value: (ctx, offset, d) => {
    if (!(offset >= 0 && offset < VALUES) || offset === 47 || offset === 54) throw new Error(`No value ${offset}.`);
    return offset === 46 || offset === 53 ? msg(ctx, 0x41, numberOf(offset), d[offset] & 127, d[offset + 1] & 3) : msg(ctx, 0x41, numberOf(offset), Math.min(d[offset], TOP[offset]));
  },
  write: (ctx, n) => msg(ctx, 0x11, inRange(n, PROGRAMS, 'Program')),
  list: (ctx) => msg(ctx, 0x16),
  multisound: (ctx, n) => msg(ctx, 0x15, inRange(n, MULTISOUNDS, 'Multisound')),
  msDump: (ctx, n, d) => msg(ctx, 0x44, ...msBody(n, d)),
  /** The list of multisounds: [{name, words}], at most 16. It sets how many the unit counts. */
  setList: (ctx, entries) => {
    if (entries.length > MULTISOUNDS) throw new Error('The DSS-1 holds 16 multisounds.');
    const body = [entries.length, ...entries.flatMap((e) => [...codesOf(e.name), ...word3(e.words)])];
    return msg(ctx, 0x45, ...body, sum(body));
  },
  /** Words start to end - 1 of the wave memory: at most 262143 a message. */
  pcm: (ctx, start, end) => { if (!(start >= 0 && end >= start && end <= WORDS && end - start < WORDS)) throw new Error('The wave memory is 262144 words.'); return msg(ctx, 0x14, ...word3(start), ...word3(end)); },
  /** Writes words (14 bits each, the unit keeps the upper 12) from `start`. It counts them and checks the sum; beyond the memory is never sent. */
  wave: (ctx, start, values) => {
    const n = values.length; if (!(start >= 0 && n > 0 && n < WORDS && start + n <= WORDS)) throw new Error('The wave memory is 262144 words.');
    const body = [...word3(start), ...word3(start + n)]; for (const v of values) body.push(v & 127, (v >> 7) & 127);
    return msg(ctx, 0x43, ...body, sum(body));
  },
};
/** Ours by maker and model: the unit answers on its transmit channel, which may be another than the one it listens on. */
export const isOurs = (b) => !!b && b[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === MODEL && b[b.length - 1] === 0xf7;
const FIXED = { 0x10: 7, 0x11: 7, 0x12: 6, 0x13: 6, 0x14: 18, 0x15: 7, 0x16: 6, 0x17: 6, 0x21: 6, 0x22: 6, 0x23: 6, 0x24: 6, 0x42: 7, 0x46: 6 + PROGRAMS * NAME_LEN };
const clean = (b, from, to2) => { for (let i = from; i < to2; i++) if (b[i] > 127) return false; return true; };
/** What a message is, by its function, length, numbers and sum; null for anything else (the unit checks none of these: such a
 *  message must never reach it). 0: the answer to "which model". */
export function fnOf(b) {
  if (!isOurs(b)) return null;
  if (b.length === 5) return 0;
  const fn = b[4], n = b.length;
  if (!clean(b, 5, n - 1)) return null;
  if (FIXED[fn]) return FIXED[fn] === n && !((fn === 0x10 || fn === 0x11) && b[5] >= PROGRAMS) && !(fn === 0x15 && b[5] >= MULTISOUNDS) ? fn : null;
  if (fn === 0x40) return n === 6 + VALUES || n === 6 + SIZE ? fn : null;
  if (fn === 0x41) return n === 8 || (n === 9 && (b[5] === 0x2e || b[5] === 0x34)) ? fn : null;
  const summed = () => sum(b.slice(5, n - 2)) === b[n - 2];
  if (fn === 0x45) return b[5] <= MULTISOUNDS && n === 8 + 14 * b[5] && summed() ? fn : null;
  if (fn === 0x44) { const c = b[20] & 0x1f; return n >= 24 && b[5] < MULTISOUNDS && c >= 1 && c <= SOUNDS && n === 24 + 36 * c && summed() ? fn : null; }
  if (fn === 0x43) return n >= 19 && !((n - 19) & 1) && summed() ? fn : null;
  return null;
}
export const isDump = (b) => fnOf(b) === 0x40;
export const isNames = (b) => fnOf(b) === 0x46;
export const isList = (b) => fnOf(b) === 0x45;
export const isMs = (b) => fnOf(b) === 0x44;
/** A program from message 40: the unit's own has no name (blank here), ours has. */
export const soundOf = (b, name = null) => { const d = tidy(b.length === 6 + SIZE ? b.slice(5, 5 + SIZE) : b.slice(5, 5 + VALUES)); return name === null ? d : withName(d, name); };
export const namesOf = (b) => upTo(PROGRAMS).map((i) => textOf(Array.from(b).slice(5 + i * NAME_LEN, 5 + (i + 1) * NAME_LEN)));
export const listOf = (b) => upTo(b[5]).map((i) => { const at = 6 + i * 14, w = [0, 1, 2].map((k) => join(b[at + 8 + 2 * k], b[at + 9 + 2 * k])); return { name: textOf(Array.from(b).slice(at, at + NAME_LEN)), words: w[0] | (w[1] << 8) | (w[2] << 16) }; });
/** { number, data } from message 44: the unit's own 349 bytes, blank after the sounds it has. */
export function msOf(b) {
  const d = new Uint8Array(MS_SIZE), count = b[20] & 0x1f;
  for (let i = 0; i < NAME_LEN; i++) d[i] = b[6 + i];
  for (let k = 0; k < 3; k++) d[8 + k] = join(b[14 + 2 * k], b[15 + 2 * k]);
  d[11] = (b[20] & 0x40) | count; d[12] = b[21];
  for (let i = 0; i < count; i++) {
    const from = 22 + 36 * i, at = SOUND_AT + i * SOUND_SIZE;
    for (let k = 0; k < 5; k++) d[at + k] = b[from + k];
    for (let k = 0; k < 15; k++) d[at + 5 + k] = join(b[from + 5 + 2 * k], b[from + 6 + 2 * k]);
    d[at + 20] = b[from + 35] & 0x43;
  }
  return { number: b[5], data: d };
}
/** The words of message 43, 14 bits each. */
export const wordsIn = (b) => Uint16Array.from({ length: (b.length - 19) >> 1 }, (_, i) => b[17 + 2 * i] | (b[18 + 2 * i] << 7));
/** A file's name as a name of the unit. */
export const plainName = (text) => String(text).normalize('NFKD').toUpperCase().replace(/[^ -~]|[*?"]/g, '').trim().slice(0, NAME_LEN).trim();
export const progName = (n) => two(n + 1);
export const msLabel = (n) => two(n + 1);
/** The text of a single change, for the monitor. */
export function valueWord(b) {
  const no = b[5], offset = no < 47 ? no : no < 53 ? no + 1 : no + 2, p = PARAMS.find((q) => q.offset === offset) ?? (offset === 1 ? BY_KEY.get('mix') : null);
  const v = b.length === 9 ? b[6] | (b[7] << 7) : b[6];
  return p && no <= 77 ? `${p.group} ${offset === 1 ? 'OSC 2 level' : p.label} = ${v}` : `value ${no} = ${v}`;
}
