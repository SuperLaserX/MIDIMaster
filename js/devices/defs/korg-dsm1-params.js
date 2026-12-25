// The Korg DSM-1: the 48 values and the name of a program, the 78 bytes of a combination, a multisound's settings, and the
// messages. All of it is read from its own programs 1.3 (main processor and voice processor) and run there in an emulator;
// docs/devices/korg-dsm1.md has the evidence.
//
//   F0 42 4c F7                    -> F0 42 3c 15 F7           which model (c: its SYSTEM COMMON MIDI channel)
//   F0 42 3c 15 12 F7              -> 42 mm cc pp ff           its mode, combination and edit program; taken in every mode
//   F0 42 3c 15 42 mm cc pp ff F7  -> 23                       mm 00: Play mode, from every mode. In Play mode cc below 20h selects a
//                                                              combination and pp below 20h the program to edit (7F: none)
// Everything below is taken in Play mode (and MIDI REMOTE EDIT) only; in another mode the answer is 24:
//   10 -> 40 name 8, 48 values     the program being edited;  40 ... -> 23;  11 pp -> 21: writes it into program pp
//   41 nn vv                       one value (nn: its place among the 48), no answer, NOT checked by the unit
//   19 -> 49 + 78 bytes            the combination being played;  49 ... -> 23;  1A cc -> 21: writes it into combination cc
//   17 01 / 17 02 -> 46 + 32 x 8   the names of the combinations / of the programs
//   16 bb -> 45 bb nn (name 8, length 3, start 3) x nn, sum    the multisounds of bank bb;  45 ... -> 23
//   15 mm -> 44 mm name 8, length 3, sounds, highest shift, 18 a sound, sum    a multisound's settings;  44 ... -> 23
//   14 bank start end -> 43 bank start end words sum    wave memory, four banks of 262144 words; end is the first word behind; a word is
//                                  two bytes, (v & 1F) << 2 and v >> 5;  43 ... -> 23. Each word is written as it comes, before the sum is known
//   1E 1 bank to, bank from, length / 1E 3 bank start length -> 25    copies / reverses in the wave memory (1E 2 fills)
// A number of 21 bits travels as three bytes of 7 bits, low first. A sum is the low 7 bits of the total of the bytes behind
// the function byte. The unit checks no value it is sent: nothing here builds a message outside its tables (M throws, tidy).
import { programList } from '../generic/program-list.js';

export const MODEL = 0x15, PROGRAMS = 32, COMBIS = 32, VALUES = 48, NAME_AT = 48, NAME_LEN = 8, SIZE = VALUES + NAME_LEN;
export const BANKS = 4, PER_BANK = 8, SOUNDS = 16, SOUND_AT = 13, SOUND_SIZE = 18, MS_SIZE = SOUND_AT + SOUNDS * SOUND_SIZE, WORDS = 0x40000;
/** 1E works in blocks of so many words. */
export const BLOCK = 512;
export const COMBI_SIZE = 78, TIMBRES = 4, TIMBRE_AT = 10, TIMBRE_SIZE = 17, VOICES = 16;
export const MODES = ['Play', 'System', 'Combination', 'Edit System', 'Edit M.Sound', 'Program', 'Sample', 'Harmonic Synth', 'Edit Sound', 'Make M.Sound', 'Disk Utility', 'MIDI Remote Edit'];
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const texts = (...t) => t.map((x, i) => [i, x]);
const two = (v) => String(v).padStart(2, '0');
const to = (max, more) => ({ min: 0, max, ...more });
const clampTo = (v, max) => Math.min(max, Math.max(0, v | 0));

// ------------------------------------------------------------------ multisound numbers
/** A multisound's number in the messages: bank x 16 + its place in the bank. */
export const codeOf = (bank, index) => bank * 16 + index;
export const slotOf = (code) => [Math.min(BANKS - 1, (code >> 4) & 7), code & 7];
export const msLabel = (code) => { const [b, i] = slotOf(code); return `B${b + 1}-MS${i + 1}`; };
export const MS_CODES = upTo(BANKS).flatMap((b) => upTo(PER_BANK).map((i) => codeOf(b, i)));
const tidyCode = (v) => codeOf(...slotOf(v));

// ------------------------------------------------------------------ program
export const G = {
  osc: 'OSC', oscMg: 'OSC MG', bend: 'Auto Bend', vcf: 'VCF', vcfEg: 'VCF EG', vcfMg: 'VCF MG', vcfTouch: 'VCF Init Touch', vcfAfter: 'VCF After Touch',
  vca: 'VCA', vcaEg: 'VCA EG', vcaTouch: 'VCA Init Touch', joy: 'Bend',
};
const WAVES = texts('Sine', 'Triangle', 'Square');
const MS_LIST = programList({ object: 'multisound', values: MS_CODES, label: msLabel, slot: slotOf });
const eg = (e, group, at, page) => ['Attack', 'Decay', 'Break Point', 'Slope', 'Sustain', 'Release'].map((label, k) => [at + k, `${e}${'adbsur'[k]}`, group, label, to(63, k === 2 ? { help: 'The level the decay goes to.' } : k === 3 ? { help: 'The time from the break point to the sustain level.' } : {}), page]);
/** -64..+63 in 7 bits. */
const signed = (at) => ({ min: -64, max: 63, get: (d) => (d[at] & 64 ? (d[at] & 127) - 128 : d[at] & 127), set: (d, v) => { d[at] = v & 127; } });
// place among the 48 values (the number of message 41), key, card, label, range and texts, the unit's page (PROGRAM MODE)
const ROWS = [
  [0, 'ms', G.osc, 'Multisound', { ...MS_LIST }, 11], [1, 'tune', G.osc, 'Tune', { min: -32, max: 32, bias: 32 }, 12],
  [2, 'mgFreq', G.oscMg, 'Frequency', to(31), 13], [3, 'mgDelay', G.oscMg, 'Delay', to(15), 13], [4, 'mgInt', G.oscMg, 'Intensity', to(63), 13], [47, 'mgWave', G.oscMg, 'Waveform', { options: WAVES }, 14],
  [5, 'atMg', G.oscMg, 'After Touch', to(15, { help: 'After touch on the intensity.' }), 15],
  [6, 'abPolarity', G.bend, 'Polarity', { options: texts('Down', 'Up') }, 16], [7, 'abTime', G.bend, 'Time', to(31), 16], [8, 'abInt', G.bend, 'Intensity', to(127), 16],
  [9, 'abTouch', G.bend, 'Init Touch Intensity', to(63, { help: 'Velocity on the intensity.' }), 17],
  [10, 'cutoff', G.vcf, 'Cutoff', to(127), 21], [11, 'track', G.vcf, 'Keyboard Track', to(63), 21], [12, 'vcfPolarity', G.vcf, 'EG Polarity', { options: texts('-', '+') }, 22], [13, 'egInt', G.vcf, 'EG Intensity', to(63), 22],
  ...eg('f', G.vcfEg, 14, 23),
  [20, 'fmgFreq', G.vcfMg, 'Frequency', to(63), 24], [21, 'fmgDelay', G.vcfMg, 'Delay', to(63), 24], [22, 'fmgInt', G.vcfMg, 'Intensity', to(63), 24], [43, 'fmgWave', G.vcfMg, 'Waveform', { options: WAVES }, 25],
  [23, 'velCutoff', G.vcfTouch, 'Cutoff', to(63), 26], [24, 'velFa', G.vcfTouch, 'Attack', to(63), 27], [25, 'velFd', G.vcfTouch, 'Decay', to(63), 27], [26, 'velFs', G.vcfTouch, 'Slope', to(63), 27],
  // the unit uses one of the two amounts: its page shows ** for the other
  [27, 'atVcfMode', G.vcfAfter, 'To', { options: texts('Cutoff', 'MG Intensity') }, 28],
  [28, 'atCutoff', G.vcfAfter, 'Cutoff', to(15, { dynamic: (d) => ({ hidden: d[27] !== 0 }) }), 28], [29, 'atFmg', G.vcfAfter, 'MG Intensity', to(15, { dynamic: (d) => ({ hidden: d[27] === 0 }) }), 28],
  [30, 'level', G.vca, 'Total Level', to(63), 31],
  [37, 'decayTrack', G.vca, 'Decay Keyboard Track', signed(37), 33], [42, 'releaseTrack', G.vca, 'Release Keyboard Track', signed(42), 34],
  ...eg('a', G.vcaEg, 31, 32),
  [38, 'velAa', G.vcaTouch, 'Attack', to(63), 35], [39, 'velAd', G.vcaTouch, 'Decay', to(63), 35], [40, 'velAs', G.vcaTouch, 'Slope', to(63), 35], [41, 'velLevel', G.vcaTouch, 'Total Level', to(63), 36],
  [44, 'atVca', G.vca, 'After Touch Total Level', to(15), 37],
  [46, 'bendRange', G.joy, 'Pitch Bend Range', to(12, { help: 'Semitones. The DSM-1 shows ":W" when the multisound cannot bend that far.' }), 41], [45, 'bendVcf', G.joy, 'VCF Sweep', to(63), 42],
];
export const PARAMS = ROWS.map(([offset, key, group, label, more, page]) => ({ key, group, label, offset, size: 1, page, ...more, help: `${more.help ? `${more.help} ` : ''}Page F${page}.` }));
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
/** The value message 41 stores without telling the sound: VCA Init Touch Total Level. The voice processor works out a value from it only
 *  when a whole program arrives (its tables at 706D + 56h x timbre keep the old one). The editor sends the whole program for it. */
export const DEAF = new Set([41]);
/** The highest value of each of the 48 bytes that the unit's own pages give. */
export const TOP = (() => {
  const t = new Array(VALUES).fill(0);
  for (const p of PARAMS) t[p.offset] = p.options ? Math.max(...p.options.map(([v]) => v)) : p.bias ? p.max + p.bias : p.min < 0 ? 127 : p.max;
  return t;
})();
// Names: the display's own characters (an HD44780: 5C is the yen sign, 7E and 7F are arrows). The unit's rename pages go through all 96.
const SHOWN = { 0x5c: '¥', 0x7e: '→', 0x7f: '←' }, BACK = new Map(Object.entries(SHOWN).map(([c, ch]) => [ch, Number(c)]));
const NAME_OK = (c) => (c >= 32 && c < 128 ? c : 32);
const textOf = (bytes) => Array.from(bytes, (c) => SHOWN[c] ?? String.fromCharCode(NAME_OK(c))).join('').trimEnd();
const codesOf = (text) => { const t = [...String(text ?? '')]; return Array.from({ length: NAME_LEN }, (_, i) => (i < t.length ? NAME_OK(BACK.get(t[i]) ?? t[i].charCodeAt(0)) : 32)); };
export const CHARS = Array.from({ length: 96 }, (_, i) => SHOWN[32 + i] ?? String.fromCharCode(32 + i)).join('');
export const NAME_HELP = 'Up to 8 characters.';
/** The 48 values the unit's pages can hold and 8 characters: it checks nothing it is sent. */
export function tidy(d) {
  const e = new Uint8Array(SIZE);
  for (let i = 0; i < VALUES; i++) e[i] = Math.min(d[i] ?? 0, TOP[i]);
  e[0] = tidyCode(d[0] ?? 0);
  for (let i = 0; i < NAME_LEN; i++) e[NAME_AT + i] = NAME_OK(d[NAME_AT + i] ?? 32);
  return e;
}
export const nameOf = (d) => textOf(Array.from(d).slice(NAME_AT, SIZE));
export const withName = (d, text) => { const e = Uint8Array.from(d); e.set(codesOf(text), NAME_AT); return e; };
const put = (d, o, by = BY_KEY) => { for (const [k, v] of Object.entries(o)) { const p = by.get(k); if (p.set) p.set(d, v); else d[p.offset] = v + (p.bias || 0); } return d; };
/** A plain sound of our own. */
export const initProgram = () => withName(put(new Uint8Array(SIZE), { tune: 0, mgFreq: 18, cutoff: 127, fb: 63, fs: 63, fu: 63, level: 63, ad: 63, ab: 63, as: 63, au: 63, fmgFreq: 40, mgWave: 1, fmgWave: 1, velLevel: 20, bendRange: 2 }), 'INIT');
export const sameSound = (a, b) => !!a && !!b && a.length >= SIZE && b.length >= SIZE && upTo(SIZE).every((i) => a[i] === b[i]);
export const progName = (n) => `P${two(n + 1)}`;

// ------------------------------------------------------------------ combination
export const TYPES = ['SINGLE', 'SPLIT2', 'LAYER2', 'SPLIT4', 'LAYER4', 'SP.LYR', 'MULTI', 'MANUAL'], OWN_CHANNELS = 6; // from MULTI up each timbre has its own channel
export const ALLOC = ['MODE0: {A} {B} {C} {D}', 'MODE1: {A} {B} {C+D}', 'MODE2: {A+B} {C+D}', 'MODE3: {A} {B+C+D}', 'MODE4: {A+B+C+D}'];
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** A key as the unit shows it: 0 is C-1, 60 is C4. */
export const keyName = (v) => `${KEYS[v % 12]}${Math.floor(v / 12) - 1}`;
const NOTES = upTo(128).map((v) => [v, keyName(v)]);
export const timbreAt = (t) => TIMBRE_AT + TIMBRE_SIZE * t;
/** A timbre that shares its voices with another (Voice Allocation) has no output of its own: the unit's page F16 says "Change VOICE ALLOC." */
export const sharesVoices = (alloc, t) => [[], [2, 3], [0, 1, 2, 3], [1, 2, 3], [0, 1, 2, 3]][alloc]?.includes(t) ?? false;
export const TIMBRE_NAMES = ['A', 'B', 'C', 'D'];
/** Transpose in semitones: the unit keeps an octave (0-10) and a semitone byte (0-11, up to 22 in the top octave); 0 is at 5 and 11. */
const transposeOf = (d, at) => clampTo(12 * Math.min(10, d[at + 4]) + d[at + 5], 142) - 71;
const setTranspose = (d, at, v) => { const n = clampTo(v + 71, 142), o = Math.min(10, Math.floor(n / 12)); d[at + 4] = o; d[at + 5] = n - 12 * o; };
const SW = { options: texts('Off', 'On'), control: 'switch' };
const timbreParams = (t) => {
  const at = timbreAt(t), section = `t${t}`, group = 'Timbre', others = (d) => upTo(TIMBRES).reduce((s, k) => s + (k === t ? 0 : d[timbreAt(k) + 10]), 0);
  return [
    { key: `program${t}`, label: 'Program', offset: at + 16, ...programList({ object: 'program', count: PROGRAMS, label: progName }), help: 'Page F06.' },
    { key: `voices${t}`, label: 'Voices', offset: at + 10, min: 0, max: VOICES, get: (d) => Math.min(VOICES, d[at + 10]), set: (d, v) => { d[at + 10] = clampTo(v, Math.max(0, VOICES - others(d))); }, help: 'The four timbres share 16 voices. Lower one timbre before you raise another. Page F07.' },
    { key: `channel${t}`, label: 'MIDI Channel', offset: at, options: upTo(16).map((v) => [v, String(v + 1)]), help: 'In use with type MULTI or MANUAL. With the other types the timbre uses the system channel. Page F12.' },
    { key: `level${t}`, label: 'Level', offset: at + 12, ...to(63), help: 'Page F09.' },
    { key: `tune${t}`, label: 'Tune', offset: at + 15, min: -32, max: 32, bias: 32, help: 'Page F08.' },
    { key: `transpose${t}`, label: 'Transpose', offset: at + 4, size: 2, min: -71, max: 71, get: (d) => transposeOf(d, at), set: (d, v) => setTranspose(d, at, v), help: 'Semitones. The DSM-1 shows octaves and semitones. Page F04.' },
    { key: `keyLow${t}`, label: 'Key Window Bottom', offset: at + 6, options: NOTES, help: 'Page F15.' }, { key: `keyHigh${t}`, label: 'Key Window Top', offset: at + 8, options: NOTES, help: 'Page F15.' },
    { key: `velLow${t}`, label: 'Velocity Window Bottom', offset: at + 7, ...to(63), help: 'Page F14.' }, { key: `velHigh${t}`, label: 'Velocity Window Top', offset: at + 9, ...to(63), help: 'Page F14.' },
    { key: `velPol${t}`, label: 'Level Velocity Polarity', offset: at + 14, options: texts('-', '+'), help: 'Page F13.' },
    { key: `assign${t}`, label: 'Key Assign Mode', offset: at + 11, options: texts('POLY 1', 'POLY 2'), help: 'Page F05.' },
    { key: `output${t}`, label: 'Output', offset: at + 13, options: texts('UNIVERSAL M.SND OUT', 'INDIVIDUAL SND OUT'), dynamic: (d) => ({ hidden: sharesVoices(d[8], t) }), help: 'Only for a timbre that shares no voices (Voice Allocation). Page F16.' },
    { key: `pgm${t}`, label: 'Program Change', offset: at + 1, ...SW, help: 'Page F03.' }, { key: `mod${t}`, label: 'Modulation', offset: at + 2, ...SW, help: 'Page F03.' }, { key: `aft${t}`, label: 'After Touch', offset: at + 3, ...SW, help: 'Page F03.' },
  ].map((p) => ({ size: 1, group, section, ...p }));
};
export const COMBI_SECTIONS = [{ key: 'common', label: 'Combination' }, ...upTo(TIMBRES).map((t) => ({ key: `t${t}`, label: `Timbre ${TIMBRE_NAMES[t]}` }))];
export const COMBI_PARAMS = [
  { key: 'type', group: 'Combination', section: 'common', label: 'Type', offset: 9, size: 1, options: TYPES.map((x, i) => [i, x]), help: 'MULTI and MANUAL: each timbre has its own MIDI channel. Below MANUAL the DSM-1 hides its pages F11 to F16. Page F00.' },
  { key: 'alloc', group: 'Combination', section: 'common', label: 'Voice Allocation', offset: 8, size: 1, options: ALLOC.map((x, i) => [i, x]), help: 'Timbres in one pair of braces share their voices. Page F11.' },
  ...upTo(TIMBRES).flatMap(timbreParams),
];
export const COMBI_KEY = new Map(COMBI_PARAMS.map((p) => [p.key, p]));
export const combiName = (d) => textOf(Array.from(d).slice(0, NAME_LEN));
export const withCombiName = (d, text) => { const e = Uint8Array.from(d); e.set(codesOf(text), 0); return e; };
const T_TOP = [15, 1, 1, 1, 10, 22, 127, 63, 127, 63, VOICES, 1, 63, 1, 1, 64, PROGRAMS - 1];
/** A combination the unit's pages can hold: it checks nothing it is sent. The 16 voices are shared from timbre A on. */
export function tidyCombi(d) {
  const e = new Uint8Array(COMBI_SIZE); let left = VOICES;
  for (let i = 0; i < NAME_LEN; i++) e[i] = NAME_OK(d[i] ?? 32);
  e[8] = Math.min(d[8] ?? 0, ALLOC.length - 1); e[9] = Math.min(d[9] ?? 0, TYPES.length - 1);
  for (let t = 0; t < TIMBRES; t++) {
    const at = timbreAt(t);
    for (let k = 0; k < TIMBRE_SIZE; k++) e[at + k] = Math.min(d[at + k] ?? 0, T_TOP[k]);
    setTranspose(e, at, transposeOf(e, at));
    e[at + 10] = Math.min(e[at + 10], left); left -= e[at + 10];
  }
  return e;
}
/** A combination of our own: timbre A with all the voices over the whole keyboard. */
export function initCombi() {
  const d = new Uint8Array(COMBI_SIZE);
  for (let t = 0; t < TIMBRES; t++) d.set([0, 1, 1, 1, 5, 11, 0, 0, 127, 63, t ? 0 : VOICES, 0, 63, 0, 1, 32, 0], timbreAt(t));
  return tidyCombi(withCombiName(d, 'INIT'));
}
/** As the unit keeps it: below type MULTI it puts its system channel into every timbre when the combination arrives (the channel our messages go on). */
export function unitCombi(d, channel = 0) {
  const e = tidyCombi(d);
  if (e[9] < OWN_CHANNELS) for (let t = 0; t < TIMBRES; t++) e[timbreAt(t)] = channel & 15;
  return e;
}
const isChannel = (i) => i >= TIMBRE_AT && (i - TIMBRE_AT) % TIMBRE_SIZE === 0;
/** Equal combinations: below type MULTI the channels are the unit's own. */
export const sameCombi = (a, b) => !!a && !!b && a.length >= COMBI_SIZE && b.length >= COMBI_SIZE && upTo(COMBI_SIZE).every((i) => a[i] === b[i] || (isChannel(i) && a[9] < OWN_CHANNELS));
export const combiLabel = (n) => `CMB${two(n + 1)}`;

// ------------------------------------------------------------------ multisound
export const RATES = [32, 24, 16, 48]; // kHz, by the low two bits of a sound's last byte
const SHIFT = [0, 5, 12, -7]; // semitones the unit allows for each rate when it works out the highest key shift
const word = (at) => ({ min: 0, max: WORDS - 1, input: 'number', get: (d) => d[at] | (d[at + 1] << 8) | (d[at + 2] << 16), set: (d, v) => { d[at] = v & 255; d[at + 1] = (v >> 8) & 255; d[at + 2] = (v >> 16) & 255; } });
const word24 = (d, at) => d[at] | (d[at + 1] << 8) | (d[at + 2] << 16);
/** Start and loop start are kept from the multisound's first word; the unit's page F5 shows them from the sound's own (less the lengths of those before it). */
const before = (d, i) => { let n = 0; for (let k = 0; k < i; k++) n += word24(d, SOUND_AT + k * SOUND_SIZE + 5); return n; };
const place = (at, i) => { const w = word(at); return { ...w, get: (d) => Math.max(0, w.get(d) - before(d, i)), set: (d, v) => w.set(d, Math.min(0xffffff, v + before(d, i))) }; };
export const soundsOf = (d) => Math.min(SOUNDS, d[11] & 0x1f);
/** As the unit does when a key is set on its page: the highest shift up of any sound, less what its rate allows. */
export function highestShift(d) {
  let top = 0;
  for (let i = 0; i < soundsOf(d); i++) { const at = SOUND_AT + i * SOUND_SIZE; top = Math.max(top, d[at] - d[at + 1] - SHIFT[d[at + 17] & 3]); }
  return top & 127;
}
const key = (at, label, help) => ({ label, offset: at, options: NOTES, get: (d) => d[at] & 127, set: (d, v) => { d[at] = v; d[12] = highestShift(d); }, help });
const soundParams = (i) => {
  const at = SOUND_AT + i * SOUND_SIZE, group = 'Sound', section = `s${i}`, hide = { dynamic: (d) => ({ hidden: i >= soundsOf(d) }) };
  return [
    { key: `top${i}`, ...key(at, 'Top Key', 'The highest key that plays this sound. Page F4.') },
    { key: `orig${i}`, ...key(at + 1, 'Original Key', 'The key that plays the sound as it was recorded. Page F4.') },
    { key: `transpose${i}`, label: 'Transpose', offset: at + 17, options: texts('TRNS', 'NTRN'), shift: 6, bits: 1, help: 'NTRN: every key plays the recorded pitch. Page F4.' },
    { key: `tune${i}`, label: 'Tune', offset: at + 2, min: -63, max: 63, bias: 64, help: 'Page F3.' },
    { key: `level${i}`, label: 'Level', offset: at + 3, min: 1, max: 64, help: 'Page F3.' },
    { key: `cutoff${i}`, label: 'Cutoff', offset: at + 4, min: 1, max: 64, help: 'Fc on the DSM-1. Page F3.' },
    { key: `start${i}`, label: 'Sound Start', offset: at + 8, ...place(at + 8, i), help: 'In words, from the first word of the sound. Page F5.' },
    { key: `loopStart${i}`, label: 'Loop Start', offset: at + 11, ...place(at + 11, i), help: 'In words, from the first word of the sound. The sound ends at loop start + loop length. Page F5.' },
    { key: `loopLength${i}`, label: 'Loop Length', offset: at + 14, ...word(at + 14), help: 'In words. Page F5.' },
    { key: `length${i}`, label: 'Sound Length', offset: at + 5, ...word(at + 5), readOnly: true, generator: false, help: 'In words, as it was recorded.' },
    { key: `rate${i}`, label: 'Sampling Frequency', offset: at + 17, options: RATES.map((r, v) => [v, `${r} kHz`]), shift: 0, bits: 2, readOnly: true, generator: false, help: 'As it was recorded.' },
  ].map((p) => ({ size: 1, group, section, ...p, ...hide }));
};
export const MS_SECTIONS = [{ key: 'ms', label: 'Multisound' }, ...upTo(SOUNDS).map((i) => ({ key: `s${i}`, label: `Sound ${i + 1}` }))];
export const MS_PARAMS = [
  { key: 'sounds', group: 'Multisound', section: 'ms', label: 'Sounds', offset: 11, size: 1, shift: 0, bits: 5, min: 1, max: SOUNDS, readOnly: true, generator: false, help: 'Sounds are added and removed on the DSM-1.' },
  { key: 'words', group: 'Multisound', section: 'ms', label: 'Length', offset: 8, ...word(8), readOnly: true, generator: false, help: 'Words of the wave memory.' },
  { key: 'shift', group: 'Multisound', section: 'ms', label: 'Highest Key Shift', offset: 12, size: 1, min: 0, max: 127, readOnly: true, generator: false, help: 'Semitones. Follows the keys of the sounds. It limits the pitch bend range.' },
  ...upTo(SOUNDS).flatMap(soundParams),
];
export const msName = (d) => textOf(Array.from(d).slice(0, NAME_LEN));
export const withMsName = (d, text) => { const e = Uint8Array.from(d); e.set(codesOf(text), 0); return e; };
/** A multisound with one sound across the keys: only to show the page before anything is read. */
export function initMultisound() {
  const d = new Uint8Array(MS_SIZE); d.set(codesOf('NO-NAME')); d[11] = 1;
  d.set([127, 60, 64, 64, 64], SOUND_AT); d[12] = highestShift(d);
  return d;
}
const msUsed = (d) => SOUND_AT + soundsOf(d) * SOUND_SIZE;
/** Equal settings: the head and the sounds a multisound has (the unit keeps a mark in the upper bits of the count). */
export const sameMultisound = (a, b) => !!a && !!b && a.length === MS_SIZE && b.length === MS_SIZE && msUsed(a) === msUsed(b) && upTo(msUsed(a)).every((i) => (i === 11 ? (a[i] & 0x1f) === (b[i] & 0x1f) : a[i] === b[i]));

// ------------------------------------------------------------------ messages
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const msg = (ctx, ...rest) => [0xf0, 0x42, 0x30 | chOf(ctx), MODEL, ...rest, 0xf7];
/** 21 bits as three bytes of 7, low first, and back. */
export const triple = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127];
export const untriple = (b, at) => b[at] | (b[at + 1] << 7) | (b[at + 2] << 14);
export const sum = (bytes) => bytes.reduce((s, v) => (s + v) & 127, 0);
const inRange = (n, count, what) => { if (!(Number.isInteger(n) && n >= 0 && n < count)) throw new Error(`${what} ${n}: the DSM-1 has ${count}.`); return n; };
const isCode = (c) => Number.isInteger(c) && c >= 0 && (c >> 4) < BANKS && (c & 15) < PER_BANK;
const code = (c) => { if (!isCode(c)) throw new Error(`No multisound ${c}.`); return c; };
const mem3 = (d, at) => d[at] | (d[at + 1] << 8) | (d[at + 2] << 16);
function msBody(n, d) {
  const count = soundsOf(d); if (!count) throw new Error('A multisound has 1 to 16 sounds.');
  const body = [code(n), ...Array.from(d.subarray(0, NAME_LEN), NAME_OK), ...triple(mem3(d, 8)), count, highestShift(d)];
  for (let i = 0; i < count; i++) { const at = SOUND_AT + i * SOUND_SIZE; body.push(...Array.from(d.subarray(at, at + 5), (v) => v & 127), ...[5, 8, 11, 14].flatMap((k) => triple(mem3(d, at + k))), d[at + 17] & 0x43); }
  return [...body, sum(body)];
}
/** A stretch of a bank. The unit checks none of this: an end that is not behind the start keeps it busy for 16 million words. */
const stretch = (bank, from, to) => { inRange(bank, BANKS, 'Bank'); if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to > from && to <= WORDS)) throw new Error(`Words ${from} to ${to}: a bank of the DSM-1 has ${WORDS}.`); };
/** Words of 12 bits on the wire, and back. */
const wire = (values) => { const b = new Array(2 * values.length); values.forEach((v, i) => { b[2 * i] = (v & 31) << 2; b[2 * i + 1] = (v >> 5) & 127; }); return b; };
export const wordsIn = (b) => Uint16Array.from({ length: (b.length - 14) >> 1 }, (_, i) => (b[12 + 2 * i] >> 2) | (b[13 + 2 * i] << 5));
/** Copying to a place that is not lower goes from the end in blocks: the first block must not begin before the bank. */
const copies = (from, to, words) => to < from || !(words % BLOCK) || from + (words % BLOCK) >= BLOCK;
export const M = {
  /** Wave memory: read words from..to - 1 of a bank, or write them. */
  pcm: (ctx, bank, from, to) => { stretch(bank, from, to); return msg(ctx, 0x14, bank, ...triple(from), ...triple(to)); },
  wave: (ctx, bank, from, values) => { const to = from + values.length; stretch(bank, from, to); const body = [bank, ...triple(from), ...triple(to), ...wire(values)]; return msg(ctx, 0x43, ...body, sum(body)); },
  copyWave: (ctx, from, to, words) => {
    stretch(from.bank, from.start, from.start + words); stretch(to.bank, to.start, to.start + words);
    if (!copies(from.start, to.start, words)) throw new Error('The DSM-1 would read before the bank.');
    return msg(ctx, 0x1e, 1, to.bank, ...triple(to.start), from.bank, ...triple(from.start), ...triple(words));
  },
  reverseWave: (ctx, bank, from, words) => { stretch(bank, from, from + words); return msg(ctx, 0x1e, 3, bank, ...triple(from), ...triple(words)); },
  ask: (ctx) => [0xf0, 0x42, 0x40 | chOf(ctx), 0xf7],
  mode: (ctx) => msg(ctx, 0x12),
  /** Play mode, from every mode; nothing is selected. */
  play: (ctx) => msg(ctx, 0x42, 0, 0x7f, 0x7f, 0),
  /** In Play mode: load a stored combination, or the program to edit. */
  selectCombi: (ctx, n) => msg(ctx, 0x42, 0, inRange(n, COMBIS, 'Combination'), 0x7f, 0),
  selectProgram: (ctx, n) => msg(ctx, 0x42, 0, 0x7f, inRange(n, PROGRAMS, 'Program'), 0),
  request: (ctx) => msg(ctx, 0x10),
  dump: (ctx, d) => { const e = tidy(d); return msg(ctx, 0x40, ...e.subarray(NAME_AT, SIZE), ...e.subarray(0, VALUES)); },
  /** One value by its place: the unit takes the place without checking it. */
  value: (ctx, offset, d) => { if (!(Number.isInteger(offset) && offset >= 0 && offset < VALUES)) throw new Error(`No value ${offset}.`); return msg(ctx, 0x41, offset, tidy(d)[offset]); },
  write: (ctx, n) => msg(ctx, 0x11, inRange(n, PROGRAMS, 'Program')),
  combiNames: (ctx) => msg(ctx, 0x17, 1), names: (ctx) => msg(ctx, 0x17, 2),
  requestCombi: (ctx) => msg(ctx, 0x19),
  combi: (ctx, d) => msg(ctx, 0x49, ...unitCombi(d, chOf(ctx))),
  writeCombi: (ctx, n) => msg(ctx, 0x1a, inRange(n, COMBIS, 'Combination')),
  list: (ctx, bank) => msg(ctx, 0x16, inRange(bank, BANKS, 'Bank')),
  /** A bank's list of multisounds: [{name, words, start}], at most 8. It sets how many the bank counts. */
  setList: (ctx, bank, entries) => {
    if (entries.length > PER_BANK) throw new Error('A bank holds 8 multisounds.');
    const body = [inRange(bank, BANKS, 'Bank'), entries.length, ...entries.flatMap((e) => [...codesOf(e.name), ...triple(e.words), ...triple(e.start)])];
    return msg(ctx, 0x45, ...body, sum(body));
  },
  multisound: (ctx, n) => msg(ctx, 0x15, code(n)),
  msDump: (ctx, n, d) => msg(ctx, 0x44, ...msBody(n, d)),
};
/** Ours by maker and model. */
export const isOurs = (b) => !!b && b[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === MODEL && b[b.length - 1] === 0xf7;
const FIXED = { 0x10: 6, 0x11: 7, 0x12: 6, 0x15: 7, 0x16: 7, 0x17: 7, 0x19: 6, 0x1a: 7, 0x21: 6, 0x23: 6, 0x24: 6, 0x25: 6, 0x40: 6 + SIZE, 0x41: 8, 0x42: 10, 0x49: 6 + COMBI_SIZE, 0x46: 7 + PROGRAMS * NAME_LEN };
const clean = (b, from, end) => { for (let i = from; i < end; i++) if (b[i] > 127) return false; return true; };
/** What a message is, by its function, length, numbers and sum; null for anything else (the unit checks few of these: such a
 *  message must never reach it). 0: the answer to "which model". */
export function fnOf(b) {
  if (!isOurs(b)) return null;
  if (b.length === 5) return 0;
  const fn = b[4], n = b.length;
  if (!clean(b, 5, n - 1)) return null;
  if (FIXED[fn]) {
    if (FIXED[fn] !== n) return null;
    if ((fn === 0x11 || fn === 0x1a) && b[5] >= PROGRAMS) return null;
    if (fn === 0x15 && !isCode(b[5])) return null;
    if (fn === 0x16 && b[5] >= BANKS) return null;
    if ((fn === 0x17 || fn === 0x46) && b[5] !== 1 && b[5] !== 2) return null;
    if (fn === 0x41 && (b[5] >= VALUES || (b[5] ? b[6] > TOP[b[5]] : !isCode(b[6])))) return null;
    return fn;
  }
  const summed = () => sum(b.slice(5, n - 2)) === b[n - 2];
  const fits = (bank, from, to) => bank < BANKS && from >= 0 && to > from && to <= WORDS;
  if (fn === 0x14) return n === 13 && fits(b[5], untriple(b, 6), untriple(b, 9)) ? fn : null;
  if (fn === 0x43) { const from = untriple(b, 6), to = untriple(b, 9); return n >= 16 && fits(b[5], from, to) && n === 14 + 2 * (to - from) && summed() ? fn : null; }
  if (fn === 0x1e) {
    if (b[5] === 3) return n === 14 && fits(b[6], untriple(b, 7), untriple(b, 7) + untriple(b, 10)) ? fn : null;
    const to = untriple(b, 7), from = untriple(b, 11), words = untriple(b, 14);
    return b[5] === 1 && n === 18 && fits(b[6], to, to + words) && fits(b[10], from, from + words) && copies(from, to, words) ? fn : null;
  }
  if (fn === 0x45) return n >= 9 && b[5] < BANKS && b[6] <= PER_BANK && n === 9 + 14 * b[6] && summed() ? fn : null;
  if (fn === 0x44) { const c = b[17]; return n >= 21 && isCode(b[5]) && c >= 1 && c <= SOUNDS && n === 21 + 18 * c && summed() ? fn : null; }
  return null;
}
const isFn = (fn) => (b) => fnOf(b) === fn;
export const isDump = isFn(0x40), isCombi = isFn(0x49), isList = isFn(0x45), isMs = isFn(0x44), isMode = isFn(0x42);
export const isNames = (b) => fnOf(b) === 0x46 && b[5] === 2;
export const isCombiNames = (b) => fnOf(b) === 0x46 && b[5] === 1;
/** A program from message 40: the name comes first there, the 48 values after it. */
export const soundOf = (b) => { const d = new Uint8Array(SIZE); d.set(b.slice(5 + NAME_LEN, 5 + SIZE)); d.set(b.slice(5, 5 + NAME_LEN), NAME_AT); return tidy(d); };
export const combiOf = (b) => tidyCombi(b.slice(5, 5 + COMBI_SIZE));
export const namesOf = (b) => upTo(PROGRAMS).map((i) => textOf(Array.from(b).slice(6 + i * NAME_LEN, 6 + (i + 1) * NAME_LEN)));
/** { bank, entries: [{name, words, start}] } from message 45. */
export const listOf = (b) => ({ bank: b[5], entries: upTo(b[6]).map((i) => { const at = 7 + i * 14; return { name: textOf(Array.from(b).slice(at, at + NAME_LEN)), words: untriple(b, at + 8), start: untriple(b, at + 11) }; }) });
/** { number, data } from message 44: the unit's own 301 bytes, blank after the sounds it has. */
export function msOf(b) {
  const d = new Uint8Array(MS_SIZE), count = b[17], w = (at, v) => { d[at] = v & 255; d[at + 1] = (v >> 8) & 255; d[at + 2] = (v >> 16) & 255; };
  for (let i = 0; i < NAME_LEN; i++) d[i] = b[6 + i];
  w(8, untriple(b, 14)); d[11] = count; d[12] = b[18];
  for (let i = 0; i < count; i++) {
    const from = 19 + 18 * i, at = SOUND_AT + i * SOUND_SIZE;
    for (let k = 0; k < 5; k++) d[at + k] = b[from + k];
    for (let k = 0; k < 4; k++) w(at + 5 + 3 * k, untriple(b, from + 5 + 3 * k));
    d[at + 17] = b[from + 17] & 0x43;
  }
  return { number: b[5], data: d };
}
/** The text of a single change, for the monitor. */
export function valueWord(b) { const p = PARAMS.find((q) => q.offset === b[5]); return p ? `${p.group} ${p.label} = ${b[6]}` : `value ${b[5]} = ${b[6]}`; }
