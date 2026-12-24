// Roland S-10 and MKS-100 (1986): four banks of 32,768 words of 12 bits, one program in both, read from their own ROMs
// (S-10 2.07, MKS-100 1.04; SAB8032A) and checked by running them (tools/roland/s10); docs/devices/roland-s10.md.
// roland-s10.js and roland-mks100.js are made here.
//
//   F0 41 ch 10 11 / 12 ...            RQ1 / DT1, three address bytes. ch: its MIDI channel (0-15). One parameter a message
//     00 bb pp   the sample in edit buffer bb (0-3), 56 bytes     00 08 pp   performance, 25 bytes
//     00 09 00   which bank each buffer holds (RQ1 size 0)        00 10 00   ENTER; 01 arpeggio, 02 sample dump, 03 assign mode
//   sample dump (after 00 10 02): 40 WSD, 41 RQD, 42 DAT, 43 ACK, 45 EOD, 4E send again, 4F stop
//     02/06/0A/0E 00 00  the words from bank A/B/C/D   01 00 00  the samples' settings   01 08 00  performance
//
// Found in its code, and allowed for here:
//   - a stop (4F) or an error leaves it at "Cancel" until a button is pressed on it: nothing here sends 4F;
//   - AB/CD: it sends the settings of AB twice. Its two halves are read as AB and CD, which gives the right ones;
//   - One shot: it keeps the last 4 words silent and holds a copy, taken at the old End when a new sample comes.
//     The settings go first by themselves (a dump without words), then all of it: the words read back are then exact;
//   - a DT1 of Start, End or Loop leaves bits 16-17 as they are (ABCD: a point cannot cross the middle).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { rq1, dt1, checksum } from '../../core/midi/roland.js';
import { byteName, charRange } from '../generic/namefield.js';
import { hashBytes, paramIO, clamp, tidy } from './translate-helpers.js';
import { ask, wireMs, sleep, waveCard, peakOf } from './akai-sampler-common.js';
import { importSamples, saveSamples } from './roland-s10-wav.js';

export const MODEL = [0x10], BANK_WORDS = 32768, WAVE = 57, PERF = 28, PACK = 64;
const FAMILY = 'roland-s10', LEN = 56; // LEN: the byte of a wave object that says how long its bank is (0-2)
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i)), plus = (v) => (v > 0 ? `+${v}` : String(v));
const LETTERS = ['A', 'B', 'C', 'D'];
/** The eleven ways its memory is shared out: the banks of each sample in it, and the size byte of its dump. */
export const STRUCTURES = [
  ['A', [[0]]], ['B', [[1]]], ['C', [[2]]], ['D', [[3]]], ['AB', [[0, 1]]], ['CD', [[2, 3]]], ['ABCD', [[0, 1, 2, 3]]],
  ['A/B', [[0], [1]]], ['C/D', [[2], [3]]], ['AB/CD', [[0, 1], [2, 3]]], ['A/B/C/D', [[0], [1], [2], [3]]],
].map(([name, parts], id) => ({ id, name, parts, banks: parts.flat(), words: parts.flat().length * BANK_WORDS, per: parts[0].length * BANK_WORDS }));
const lenCode = (words) => Math.log2(words / BANK_WORDS);

// ------------------------------------------------------------------ the sounds a program change selects (its table at F600h)
const DUAL = 'A-B A-C A-D A-CD A-C/D B-C B-D B-CD B-C/D C-D C-AB C-A/B D-AB D-A/B AB-CD AB-C/D CD-A/B A/B-C/D'.split(' ');
const PAIRS = 'A-B A-C A-D A-CD A-C/D B-A B-C B-D B-CD B-C/D C-A C-B C-D C-AB C-A/B D-A D-B D-C D-AB D-A/B AB-C AB-D AB-CD AB-C/D CD-A CD-B CD-AB CD-A/B A/B-C A/B-D A/B-CD A/B-C/D C/D-A C/D-B C/D-AB C/D-A/B'.split(' ');
export const PLAY = [...STRUCTURES.map((s) => s.name), ...STRUCTURES.map((s) => `Detune ${s.name}`), ...STRUCTURES.map((s) => `Delay ${s.name}`), ...DUAL.map((p) => `Dual ${p}`), ...PAIRS.map((p) => `Velocity mix ${p}`), ...PAIRS.map((p) => `Velocity switch ${p}`)];

// ------------------------------------------------------------------ messages
const HANDSHAKE = { 0x40: 'WSD', 0x41: 'RQD', 0x42: 'DAT', 0x43: 'ACK', 0x45: 'EOD', 0x4e: 'ERR', 0x4f: 'RJC' };
export const isUnit = (b) => b?.[0] === 0xf0 && b[1] === 0x41 && b[2] < 16 && b[3] === 0x10 && ((b.length === 6 && [0x43, 0x45, 0x4e, 0x4f].includes(b[4])) || (b.length > 9 && [0x11, 0x12, 0x40, 0x41, 0x42].includes(b[4])));
const full = (ch, cmd, addr, data) => Uint8Array.from([0xf0, 0x41, ch, 0x10, cmd, ...addr, ...data, checksum([...addr, ...data]), 0xf7]);
const short = (ch, cmd) => Uint8Array.from([0xf0, 0x41, ch, 0x10, cmd, 0xf7]);
/** The address and data of a DT1 or DAT, null when it does not add up. */
export function dataOf(b) {
  if (!isUnit(b) || (b[4] !== 0x12 && b[4] !== 0x42)) return null;
  const addr = Array.from(b.slice(5, 8)), data = b.slice(8, -2);
  return checksum([...addr, ...data]) === b[b.length - 2] ? { addr, data } : null;
}
const set1 = (ch, addr, data) => Uint8Array.from(dt1(MODEL, ch, addr, Array.from(data)));
const get1 = (ch, addr, size) => Uint8Array.from(rq1(MODEL, ch, addr, size));

// ------------------------------------------------------------------ a sample's settings: 56 bytes as DT1 has them, and LEN
/** [offset, bytes] of each parameter: one message a parameter. */
export const WAVE_FIELDS = [[0, 9], ...[9, 10, 11, 12, 13].map((o) => [o, 1]), ...[0x0e, 0x13, 0x18, 0x1d, 0x22].map((o) => [o, 5]), ...range(17, (i) => [0x27 + i, 1])];
const P = { start: 0x0e, end: 0x13, loop: 0x18, autoEnd: 0x1d, autoLoop: 0x22 };
const nib5 = (d, o) => d[o] | (d[o + 1] << 4) | (d[o + 2] << 8) | (d[o + 3] << 12) | (d[o + 4] << 16);
const put5 = (d, o, v) => { for (let i = 0; i < 5; i++) d[o + i] = (v >> (4 * i)) & 15; };
const lengthOf = (d) => BANK_WORDS << d[LEN];
export const points = (d) => ({ start: nib5(d, P.start), end: nib5(d, P.end), loop: nib5(d, P.loop) });
/** Its own rules: Loop is 4 words or more and ends at End, Start is before it. moved: the one that was changed. */
export function setPoints(d, want, moved = 'start') {
  const last = lengthOf(d) - 1, was = points(d); let { start, end, loop } = want;
  if (moved === 'end') { end = clamp(end, 4, last); loop = clamp(loop, 4, end); start = clamp(start, 0, end - loop); }
  else if (moved === 'loop') { end = clamp(end, 4, last); start = clamp(start, 0, end - 4); loop = clamp(loop, 4, end - start); }
  else { end = clamp(end, 4, last); start = clamp(start, 0, end - 4); loop = clamp(loop, 4, end - start); }
  const now = { start, end, loop };
  if (moved !== 'all' && Object.keys(now).some((k) => now[k] >> 16 !== was[k] >> 16)) return false; // no message can set those bits
  for (const k of Object.keys(now)) put5(d, P[k], now[k]);
  return true;
}
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 1}`; // its C4 is note 60
const KEYS = range(80, (i) => [24 + i, `${noteName(24 + i)} (${24 + i})`]);
const CHARS = charRange(32, 125, { 0x5c: '¥' }), LCD = { 0x5c: '¥' };
const NAME = { length: 9, chars: CHARS, help: 'Up to 9 characters', ...byteName({ at: 0, length: 9, map: LCD }) };
const amount = (group, offset, key, label, help) => ({ group, key, label, offset, size: 1, min: 0, max: 127, ...(help ? { help } : {}) });
const onOff = (group, offset, key, label, help) => ({ group, key, label, offset, size: 1, options: [[0, 'OFF'], [1, 'ON']], control: 'switch', ...(help ? { help } : {}) });
const point = (key, label, help) => ({ group: 'Points', key, label, offset: P[key], size: 1, min: 0, max: 131071, control: 'number', input: 'number', generator: false, help, get: (d) => points(d)[key], set: (d, v) => { setPoints(d, { ...points(d), [key]: v }, key); }, dynamic: (d) => ({ max: lengthOf(d) - 1 }) });
const LOOPS = (auto2) => [[0, '1SHOT'], [1, 'MAN'], [2, 'AUTO'], ...(auto2 ? [[3, 'AUTO2']] : [])];
export const waveParams = (auto2) => [
  { group: 'Points', key: 'type', label: 'Loop type', offset: 0x0d, size: 1, options: LOOPS(auto2), help: 'MAN: the loop set here. AUTO: the loop the unit found. 1SHOT keeps the last 4 words before End silent; a change of Loop type or Scan mode to 1SHOT erases them' },
  { group: 'Points', key: 'scan', label: 'Scan mode', offset: 0x0c, size: 1, options: [[0, 'FWD'], [1, 'ALT'], [2, 'BWD']], help: 'Forward, alternating or backward' },
  point('start', 'Start', 'The word the sound starts at. With ABCD, a point cannot cross the middle of the sample over MIDI: do that on the unit'),
  point('end', 'End', 'The last word of the sound and of its loop'),
  point('loop', 'Loop length', 'Counted back from End, at least 4 words'),
  ...[['autoEnd', 'Auto End'], ['autoLoop', 'Auto Loop length']].map(([key, label]) => ({ group: 'Points', key, label, offset: P[key], size: 1, readOnly: true, generator: false, min: 0, max: 262143, control: 'number', help: 'Found by the unit, for the loop type AUTO', get: (d) => nib5(d, P[key]), set: () => {} })),
  { group: 'Pitch', key: 'key', label: 'Recording key', offset: 9, size: 1, options: KEYS, control: 'list', generator: false, help: 'The key that plays the sample at its own pitch' },
  { group: 'Pitch', key: 'tune', label: 'Bank tune', offset: 10, size: 1, min: 14, max: 114, format: (v) => plus(v - 64), help: '-50 to +50' },
  { group: 'Pitch', key: 'loopTune', label: 'Loop tune', offset: 11, size: 1, min: 14, max: 114, format: (v) => plus(v - 64), help: 'The pitch while the sample loops' },
  onOff('Pitch', 0x27, 'follow', 'Key follow', 'OFF: every key plays the same pitch'), onOff('Pitch', 0x28, 'bend', 'Pitch bend'), onOff('Pitch', 0x29, 'vibrato', 'Vibrato'),
  ...[1, 2, 3].flatMap((i) => [amount('Envelope', 0x29 + 2 * i, `rate${i}`, `Rate ${i}`, '127 is the fastest'), amount('Envelope', 0x2a + 2 * i, `level${i}`, `Level ${i}`)]), amount('Envelope', 0x31, 'rate4', 'Rate 4', 'After the key is let go'),
  amount('Velocity', 0x2a, 'velEnv', 'Env V-Sens', 'How much velocity changes the envelope'), amount('Velocity', 0x32, 'dyn', 'Dyn Sense', 'How much velocity changes the level'),
  amount('Auto bend', 0x33, 'abRate', 'Rate'), amount('Auto bend', 0x34, 'abDepth', 'Depth', 'The pitch slides to the note from this far'),
  ...[1, 2, 3].map((i) => ({ group: 'Split', key: `split${i}`, label: `Split ${i}`, offset: 0x34 + i, size: 1, options: KEYS, control: 'list', generator: false, help: ['The first key of the second bank in A/B, C/D, AB/CD and A/B/C/D', 'The first key of the third bank in A/B/C/D', 'The first key of the fourth bank in A/B/C/D'][i - 1] })),
];
export function initWave(words = BANK_WORDS, name = 'INIT') { // as after sampling
  const d = new Uint8Array(WAVE); d[LEN] = lenCode(words); NAME.set(d, name); d.set([60, 64, 64, 0, 0], 9);
  put5(d, P.end, words - 1); put5(d, P.loop, 4); put5(d, P.autoEnd, words - 1); put5(d, P.autoLoop, 4);
  d.set([1, 1, 1], 0x27); d.fill(127, 0x2a, 0x34); d.set([47, 59, 71], 0x35); return d;
}

// ------------------------------------------------------------------ performance: 25 bytes, and three it takes and does not tell
const NOT = 127, not = (options) => [[NOT, 'As on the unit'], ...options];
const COUNT = (n, unit = '') => [[0, '-'], ...range(n, (i) => [i + 1, `${i + 1}${unit}`])];
const GATE = [[23, 'OFF'], ...KEYS];
export const PERF_PARAMS = [
  { group: 'Sound', key: 'play', label: 'Plays', offset: 25, options: not(PLAY.map((t, i) => [i, `${i + 1} ${t}`])), control: 'list', help: 'The banks and how they play together: sent as a program change. The unit does not tell which is on' },
  { group: 'Sound', key: 'assign', label: 'Assign mode', offset: 27, options: not([[0, '0'], [1, '1'], [2, '2']]), help: 'How keys take voices. The unit does not tell which is on' },
  { group: 'Sound', key: 'velMix', label: 'Velocity mix threshold', offset: 11, min: 0, max: 127, help: 'V-MX THRSH: the velocity from which the second sound comes in' },
  { group: 'Sound', key: 'velSwitch', label: 'Velocity switch threshold', offset: 12, min: 0, max: 127, help: 'V-SW THRSH: the velocity from which the second sound plays instead' },
  { group: 'Sound', key: 'keyOffset', label: 'Key offset', offset: 19, min: 52, max: 76, format: (v) => `${plus(v - 64)} st`, help: 'In semitones' },
  { group: 'Detune and delay', key: 'detMode', label: 'Detune mode', offset: 13, options: [[0, 'FIX'], [1, 'VELO']], help: 'VELO: velocity sets the detune' },
  { group: 'Detune and delay', key: 'detune', label: 'Detune range', offset: 14, min: 0, max: 127 },
  { group: 'Detune and delay', key: 'time', label: 'Delay time', offset: 17, min: 0, max: 127 },
  { group: 'Detune and delay', key: 'level', label: 'Delay level', offset: 18, min: 0, max: 127 },
  { group: 'Vibrato', key: 'vibRate', label: 'Rate', offset: 0, min: 0, max: 127 },
  { group: 'Vibrato', key: 'mVib', label: 'By modulation', offset: 1, min: 0, max: 127, help: 'M-VIB DPTH: depth with the modulation lever' },
  { group: 'Vibrato', key: 'dVib', label: 'Delayed depth', offset: 2, min: 0, max: 127, help: 'D-VIB DPTH: depth of the vibrato that comes in by itself' },
  { group: 'Vibrato', key: 'dVibDelay', label: 'Delay', offset: 3, min: 0, max: 127, help: 'D-VIB DLAY: how long after a key it comes in' },
  { group: 'Bend', key: 'bendMode', label: 'Bend mode', offset: 4, options: [[0, 'CONT'], [1, 'CHRM']], help: 'Continuous, or in semitones' },
  { group: 'Bend', key: 'bendDest', label: 'Bend', offset: 16, options: [[0, 'BOTH'], [1, 'HALF']], help: 'HALF: only one of two sounds bends' },
  { group: 'Bend', key: 'abendDest', label: 'Auto bend', offset: 15, options: [[0, 'BOTH'], [1, 'HALF']], help: 'HALF: only one of two sounds has the auto bend' },
  { group: 'Arpeggio', key: 'arp', label: 'Arpeggio', offset: 26, options: not([[0, 'OFF'], [1, 'ON']]), help: 'The unit does not tell whether it is on' },
  { group: 'Arpeggio', key: 'arpSync', label: 'Sync', offset: 5, options: [[0, 'INT'], [1, 'EXT']], help: 'Set MIDI and BOTH on the unit: MIDI cannot set them, and the unit reports them as INT and EXT' },
  { group: 'Arpeggio', key: 'arpRate', label: 'Rate', offset: 6, min: 0, max: 127 },
  { group: 'Arpeggio', key: 'arpMode', label: 'Mode', offset: 7, options: [[0, 'UP'], [1, 'DOWN'], [2, 'U/D'], [3, 'RND']] },
  { group: 'Arpeggio', key: 'arpRange', label: 'Range', offset: 8, options: [[0, '1 oct'], [1, '2 oct'], [2, '3 oct']] },
  { group: 'Arpeggio', key: 'repeat', label: 'Repeat', offset: 9, options: COUNT(15), control: 'list', help: 'How often each note plays' },
  { group: 'Arpeggio', key: 'decay', label: 'Decay', offset: 10, options: COUNT(10), control: 'list', help: 'How fast the repeated notes fade' },
  { group: 'Trigger', key: 'gateTime', label: 'Gate time', offset: 20, min: 0, max: 127, help: 'TRG G-TIME: how long a note of the trigger input sounds' },
  ...range(4, (i) => ({ group: 'Trigger', key: `gate${i + 1}`, label: `Trigger note ${i + 1}`, offset: 21 + i, options: GATE, control: 'list', help: 'Ext Gate Play: a key the trigger input plays' })),
].map((p) => ({ size: 1, ...p }));
export function initPerf() { const d = new Uint8Array(PERF); d.set([64, 64, 0, 0, 0, 0, 64, 0, 0, 0, 0, 64, 64, 0, 32, 0, 0, 64, 64, 64, 32, 23, 23, 23, 23, NOT, NOT, NOT]); return d; }
// its own table (619Ah): [place, first bit, bits, times, zero] in the 20 bytes of a dump
const AT = [[9, 0, 255, 2, 0], [10, 0, 255, 2, 0], [11, 0, 255, 2, 0], [12, 0, 255, 2, 0], [19, 1, 1, 1, 0], [6, 2, 1, 1, 0], [5, 0, 255, 2, 0], [6, 6, 3, 1, 0], [6, 4, 3, 1, 0], [7, 0, 31, 1, 0], [8, 0, 15, 1, 0], [17, 0, 127, 1, 0], [18, 0, 127, 1, 0], [19, 0, 1, 1, 0], [16, 0, 127, 1, 0], [19, 3, 1, 1, 0], [19, 2, 1, 1, 0], [13, 0, 127, 1, 0], [14, 0, 255, 2, 0], [15, 0, 255, 1, 64], [4, 0, 255, 2, 0], ...range(4, (i) => [i, 0, 127, 1, 0])];
/** Performance as the 40 values of a sample dump. */
export function perfRaw(d) { const r = new Uint8Array(20); AT.forEach(([at, bit, , times, zero], i) => { r[at] |= (((d[i] - zero) * times) & 255) << bit; }); return Uint8Array.from([...r].flatMap((v) => [v & 15, v >> 4])); }

// ------------------------------------------------------------------ a sample: structure, performance (40), its settings (73 each), its words
export const BLOCK = 73;
const headOf = (st) => 41 + BLOCK * STRUCTURES[st].parts.length;
export const sampleSize = (st) => headOf(st) + 2 * STRUCTURES[st].words;
export const isSample = (d) => d?.length > 41 && d[0] < 11 && d.length === sampleSize(d[0]);
export const wordsPart = (d) => d.subarray(headOf(d[0]));
export const blockOf = (d, i) => d.subarray(41 + BLOCK * i, 41 + BLOCK * (i + 1));
const rawOf = (block) => Uint8Array.from({ length: 32 }, (_, i) => block[9 + 2 * i] | (block[10 + 2 * i] << 4));
const setRaw = (block, r) => r.forEach((v, i) => { block[9 + 2 * i] = v & 15; block[10 + 2 * i] = v >> 4; });
const home = (bank) => 0x10000 + bank * BANK_WORDS; // where a bank starts in its 18-bit addresses
const ends = (r) => ({ start: (((r[14] >> 6) << 16) | (r[4] << 8) | r[5]), loop: (((r[14] >> 2) & 3) << 16) | (r[6] << 8) | r[7], end: ((r[14] & 3) << 16) | (r[8] << 8) | r[9], autoLoop: ((r[15] >> 6) << 16) | (r[10] << 8) | r[11], autoEnd: (((r[15] >> 4) & 3) << 16) | (r[12] << 8) | r[13] });
function setEnds(r, p) {
  [[4, p.start], [6, p.loop], [8, p.end], [10, p.autoLoop], [12, p.autoEnd]].forEach(([o, v]) => { r[o] = (v >> 8) & 255; r[o + 1] = v & 255; });
  r[14] = (r[14] & 0x30) | ((p.start >> 16) & 3) << 6 | ((p.loop >> 16) & 3) << 2 | ((p.end >> 16) & 3); r[15] = (r[15] & 15) | ((p.autoLoop >> 16) & 3) << 6 | ((p.autoEnd >> 16) & 3) << 4;
}
const s8 = (v) => (v > 127 ? v - 256 : v), RATES8 = [0x2a, 0x2b, 0x2d, 0x2f, 0x31, 0x2c, 0x2e, 0x30];
/** The settings in a dump, as a wave object of the bank `bank` starts at. */
export function waveOfBlock(block, bank, words) {
  const d = initWave(words), r = rawOf(block), e = ends(r), from = (v) => (v - home(bank)) & 0x3ffff;
  d.set(block.subarray(0, 9)); d.set([r[2], (64 + s8(r[16])) & 127, (64 + s8(r[17])) & 127, (r[1] >> 4) & 3, r[1] >> 6], 9);
  put5(d, P.start, from(e.start)); put5(d, P.end, from(e.end)); put5(d, P.loop, e.loop); put5(d, P.autoEnd, from(e.autoEnd)); put5(d, P.autoLoop, e.autoLoop);
  d.set([(r[1] >> 2) & 1, (r[1] >> 3) & 1, (r[1] >> 1) & 1], 0x27); RATES8.forEach((o, i) => { d[o] = r[18 + i] >> 1; });
  d.set([r[29] >> 1, r[30] >> 1, r[31] >> 1, r[26], r[27], r[28]], 0x32); return d;
}
/** The other way: a block for bank `bank` of structure st. half: 15 kHz. */
export function blockOfWave(w, st, bank, half = false) {
  const b = new Uint8Array(BLOCK), r = new Uint8Array(32), p = points(w), twice = (v) => 2 * v + 1; b.set(w.subarray(0, 9));
  r[0] = st | (bank << 4); r[1] = (half ? 1 : 0) | (w[0x29] << 1) | (w[0x27] << 2) | (w[0x28] << 3) | ((w[12] & 3) << 4) | ((w[13] & 3) << 6); r[2] = w[9];
  setEnds(r, { start: home(bank) + p.start, end: home(bank) + p.end, loop: p.loop, autoEnd: home(bank) + nib5(w, P.autoEnd), autoLoop: nib5(w, P.autoLoop) });
  r[16] = (w[10] - 64) & 255; r[17] = (w[11] - 64) & 255; RATES8.forEach((o, i) => { r[18 + i] = twice(w[o]); });
  r.set([w[0x35], w[0x36], w[0x37], twice(w[0x32]), twice(w[0x33]), w[0x34] ? twice(w[0x34]) : 0], 26); setRaw(b, r); return b;
}
/** A block moved to another bank and structure of the same length: only the places in the memory change. */
export function moveBlock(block, st, bank) {
  const b = Uint8Array.from(block), r = rawOf(b), by = home(bank) - home(r[0] >> 4), e = ends(r);
  setEnds(r, { ...e, start: (e.start + by) & 0x3ffff, end: (e.end + by) & 0x3ffff, autoEnd: (e.autoEnd + by) & 0x3ffff });
  r[0] = st | (bank << 4); setRaw(b, r); return b;
}
export const rateOf = (block) => (rawOf(block)[1] & 1 ? 15000 : 30000);
const partWave = (d, i) => { const s = STRUCTURES[d[0]]; return waveOfBlock(blockOf(d, i), s.parts[i][0], s.per); };
const partWords = (d, i) => { const per = 2 * STRUCTURES[d[0]].per; return wordsPart(d).subarray(i * per, (i + 1) * per); };
export function makeSample(st, perf, blocks, words) { const d = new Uint8Array(sampleSize(st)); d[0] = st; d.set(perf, 1); blocks.forEach((b, i) => d.set(b, 41 + BLOCK * i)); d.set(words.subarray(0, 2 * STRUCTURES[st].words), headOf(st)); return d; }
/** Anything the unit could not hold is not sent. */
function checkSample(d, model) { if (!isSample(d) || d.subarray(1, 41).some((v) => v > 15) || wordsPart(d).some((v, i) => v > 127 || (i & 1 && v & 3)) || STRUCTURES[d[0]].parts.some((p, i) => { const b = blockOf(d, i); return b.subarray(9).some((v) => v > 15) || b.subarray(0, 9).some((v) => v > 127) || (b[9] & 15) !== d[0] || b[10] !== p[0]; })) throw new Error(`This is no ${model} sample.`); }
/** Moved to another structure of the same shape (A to C, AB to CD, A/B to C/D). */
export function moveSample(d, st) {
  if (d[0] === st) return d;
  const a = STRUCTURES[d[0]], b = STRUCTURES[st]; if (a.words !== b.words || a.parts.length !== b.parts.length) return null;
  return makeSample(st, d.subarray(1, 41), b.parts.map((p, i) => moveBlock(blockOf(d, i), st, p[0])), wordsPart(d));
}
export const targetsFor = (st) => STRUCTURES.filter((s) => s.words === STRUCTURES[st].words && s.parts.length === STRUCTURES[st].parts.length).map((s) => s.id);
const sampleName = (d) => { const l = STRUCTURES[d[0]].parts.map((_, i) => NAME.get(blockOf(d, i))).filter(Boolean); return l.join(' / '); };
/** The words as the wave picture and the WAV files take them: silence in the middle, low part first. */
const pictured = (w) => { const o = new Uint8Array(w.length); for (let i = 0; i < w.length; i += 2) { o[i] = w[i + 1]; o[i + 1] = w[i] ^ 64; } return o; };
export const valuesOf = (w) => Uint16Array.from({ length: w.length >> 1 }, (_, i) => ((w[2 * i] << 5) | (w[2 * i + 1] >> 2)) ^ 2048);
export const wordsOf = (values, size) => { const w = new Uint8Array(2 * size); values.forEach((v, i) => { const x = v ^ 2048; w[2 * i] = x >> 5; w[2 * i + 1] = (x & 31) << 2; }); return w; };

// ------------------------------------------------------------------ a dump as messages: of a file, and of the demo unit
const spanOf = (st) => { const s = STRUCTURES[st]; return { at: 2 + 4 * s.banks[0], size: 4 * s.banks.length, packs: s.words / PACK }; };
const PAR_SIZE = { 1: [0, 0, 0x49], 2: [0, 1, 0x12], 4: [0, 2, 0x24] };
const place = (at, k) => [at + (k >> 7), k & 127, 0];
const settingsOf = (d) => { const s = d.slice(41, headOf(d[0])), out = []; for (let o = 0; o < s.length; o += 146) out.push([[1, 0, o ? 0x52 : 0], s.slice(o, o + 146)]); return out; }; // the second address is its own
export function sampleMsgs(d, ch = 0) {
  const { at, packs } = spanOf(d[0]), w = wordsPart(d);
  return [...range(packs, (k) => set1(ch, place(at, k), w.subarray(2 * PACK * k, 2 * PACK * (k + 1)))), ...settingsOf(d).map(([a, b]) => set1(ch, a, b)), set1(ch, [1, 8, 0], d.subarray(1, 41))];
}
/** The samples in a list of messages: a one-way or a handshake dump, from here or from the unit. */
export function samplesIn(msgs) {
  const out = []; let wave = new Map(), settings = [], list = [];
  for (const m of msgs) {
    const x = dataOf(m); if (!x) continue;
    if (x.addr[0] >= 2 && x.addr[0] < 0x12 && x.data.length === 2 * PACK) { if (settings.length) { settings = []; wave = new Map(); list = []; } wave.set((x.addr[0] - 2) * 128 + x.addr[1], x.data); list.push(m); }
    else if (x.addr[0] === 1 && x.addr[1] === 0 && x.data.length % BLOCK === 0) { settings.push(...range(x.data.length / BLOCK, (i) => x.data.slice(BLOCK * i, BLOCK * (i + 1)))); list.push(m); }
    else if (x.addr[0] === 1 && x.addr[1] === 8 && x.data.length === 40 && settings.length) {
      const st = settings[0][9]; list.push(m);
      if (st < 11 && settings.length === STRUCTURES[st].parts.length) {
        const { at, packs } = spanOf(st), w = new Uint8Array(2 * STRUCTURES[st].words); let all = true;
        for (let k = 0; k < packs; k++) { const p = wave.get((at - 2) * 128 + k); if (p) w.set(p, 2 * PACK * k); else all = false; }
        if (all) { const d = makeSample(st, x.data, settings, w); out.push({ d, msgs: list }); }
      }
      wave = new Map(); settings = []; list = [];
    }
  }
  return out;
}

// ------------------------------------------------------------------ talking to it
const states = new WeakMap();
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x ?? states;
  if (!states.has(key)) states.set(key, { ch: null, held: null, play: null, before: null });
  return states.get(key);
}
const chan = (ctx) => stateOf(ctx).ch ?? 0;
const SHORT = 200, READY = [0, 9, 0];
const answers = (addr) => (b) => { const x = b[4] === 0x12 && dataOf(b); return !!x && addr.every((v, i) => x.addr[i] === v); };
async function request(api, ch, addr, size, ms = SHORT) { const r = await ask(api, get1(ch, addr, size), answers(addr), wireMs(12 + size) + ms); return r && dataOf(r).data; }
/** What its four edit buffers hold; it also finds its channel. */
async function buffers(api, model) {
  const st = stateOf(api.g);
  for (const ch of new Set([...(st.ch === null ? [] : [st.ch]), ...Array(16).keys()])) { const d = await request(api, ch, READY, 0); if (d?.length === 4) { st.ch = ch; st.held = Array.from(d); return st.held; } }
  throw new Error(`The ${model} does not answer. Set EXCLUSIVE to ON (MIDI pages) and connect MIDI IN and MIDI OUT. If it shows "Cancel" or "Sample Data", press a button on it.`);
}
/** Which structure the buffers show: -1 when it cannot be told (two sounds together). */
export function structureOf(held) { const [a, b, c, d] = held; if (c !== 15 || d !== 15) return a === 0 && b === 0 && c === 0 && d === 0 ? 10 : -1; return b === 15 ? (a < 7 ? a : -1) : { 0: 7, 2: 8, 4: 9 }[a] ?? -1; }
/** The banks in buffer n: { name, words }. words: 0 when it is not told. */
export function bufferInfo(held, n, play) {
  if (!held || held[n] === 15) return null;
  const st = structureOf(held); if (st >= 0) { const s = STRUCTURES[st], p = s.parts[n]; return p ? { name: p.map((b) => LETTERS[b]).join(''), words: s.per } : null; }
  const names = play < PLAY.length ? /(\S+)-(\S+)$/.exec(PLAY[play] ?? '') : null, s = names && STRUCTURES.find((x) => x.name === names[n < 2 ? 1 : 2]);
  if (s?.parts[n & 1]) return { name: s.parts[n & 1].map((b) => LETTERS[b]).join(''), words: s.per };
  return { name: `sound ${n < 2 ? 1 : 2}${n & 1 ? ', second bank' : ''}`, words: 0 };
}
async function readWave(api, n, model) {
  const held = await buffers(api, model), info = bufferInfo(held, n, stateOf(api.g).play);
  if (!info) throw new Error(`The ${model} has no sample in place ${n + 1} now. Select another one.`);
  const d = initWave(info.words || BANK_WORDS);
  for (const [at, size] of WAVE_FIELDS) { const x = await request(api, stateOf(api.g).ch, [0, n, at], size); if (x?.length !== size) throw new Error(`The ${model} stopped answering. Read it again.`); d.set(x, at); }
  if (!info.words) { const top = Math.max(nib5(d, P.end), nib5(d, P.start)); d[LEN] = top < BANK_WORDS ? 0 : top < 2 * BANK_WORDS ? 1 : 2; }
  return d;
}
async function readPerf(api, model) {
  await buffers(api, model); const d = initPerf();
  for (let i = 0; i < 25; i++) { const x = await request(api, stateOf(api.g).ch, [0, 8, i], 1); if (!x) throw new Error(`The ${model} stopped answering. Read it again.`); d[i] = x[0]; }
  return d;
}

const STUCK = (model) => `Press a button on the ${model} if it shows "Cancel" or "Sample Data", then try again.`;
const GO = 1000; // ms: it answers in 5
const isStep = (b) => isUnit(b) && b[4] >= 0x42;
/** One step of a dump: send, and wait for its answer. Asks for a packet again that did not arrive or does not add up. */
async function step(api, bytes, model, reading) {
  const ch = stateOf(api.g).ch; let r = await ask(api, bytes, isStep, GO);
  for (let i = 0; i < 3 && (!r || r[4] === 0x4e || (reading && r[4] === 0x42 && !dataOf(r))); i++) r = await ask(api, reading ? short(ch, 0x4e) : bytes, isStep, GO);
  if (!r) throw new Error(`The ${model} stopped answering. ${STUCK(model)}`);
  if (r[4] === 0x4f) return null; // it refused
  return r;
}
async function dumpMode(api) { await api.g.client.send(set1(stateOf(api.g).ch, [0, 16, 2], [0])); await sleep(300); }
/** Back from a dump: it answers again when it is ready. */
async function ready(api, model) { for (let i = 0; i < 25; i++) if (await request(api, stateOf(api.g).ch, READY, 0)) return; throw new Error(`The ${model} did not finish the dump. ${STUCK(model)}`); }
const say = (api, text) => api.g.setBusy?.(1, text);
async function readDump(api, addr, size, model, total, title) {
  const ch = stateOf(api.g).ch, got = []; let r = await step(api, full(ch, 0x41, addr, size), model, true), n = 0;
  while (r && r[4] === 0x42) { got.push(dataOf(r)); if (title && ++n % 16 === 0) say(api, `${title}: ${Math.floor((100 * n) / total)}%`); r = await step(api, short(ch, 0x43), model, true); }
  if (!r) return null;
  await api.g.client.send(short(ch, 0x43)); await sleep(20); return got;
}
/**
 * One stretch of its memory, whatever it is used for: banks `first` and up, and the settings kept for its first bank.
 * -> { words, blocks, perf }, null when the first bank is empty.
 */
async function readBanks(api, first, count, parts, model, title) {
  await dumpMode(api);
  const at = 2 + 4 * first, packs = (count * BANK_WORDS) / PACK, got = await readDump(api, [at, 0, 0], [4 * count, 0, 0], model, packs, title);
  if (!got) { await sleep(1500); await ready(api, model); return null; }
  const words = new Uint8Array(2 * count * BANK_WORDS); let ok = got.length === packs;
  for (const x of got) { const k = (x.addr[0] - at) * 128 + x.addr[1]; if (k < 0 || k >= packs || x.data.length !== 2 * PACK) ok = false; else words.set(x.data, 2 * PACK * k); }
  const s = await readDump(api, [1, 0, 0], PAR_SIZE[parts], model), p = s && (await readDump(api, [1, 8, 0], [0, 0, 40], model));
  if (!p) throw new Error(`The ${model} stopped the dump. ${STUCK(model)}`);
  await ready(api, model);
  const flat = s.flatMap((x) => [...x.data]), blocks = range(parts, (i) => Uint8Array.from(flat.slice(BLOCK * i, BLOCK * (i + 1))));
  if (!ok || flat.length !== BLOCK * parts || p[0]?.data.length !== 40) throw new Error('The sample arrived with parts missing. Read it again.');
  return { words, blocks, perf: Uint8Array.from(p[0].data) };
}
async function readSample(api, st, model) {
  const s = STRUCTURES[st], title = `Reading ${s.name}`;
  let r;
  if (st === 9) { // see the top
    const a = await readBanks(api, 0, 2, 1, model, 'Reading AB'), c = a && (await readBanks(api, 2, 2, 1, model, 'Reading CD'));
    r = c && { words: Uint8Array.from([...a.words, ...c.words]), blocks: [a.blocks[0], c.blocks[0]], perf: a.perf };
  } else r = await readBanks(api, s.banks[0], s.banks.length, s.parts.length, model, title);
  if (!r) throw new Error(`Bank ${s.banks.length > 1 ? `${s.name} has an empty part` : `${s.name} is empty`}.`);
  const own = r.blocks[0][9]; if (own !== st) throw new Error(own < 11 ? `These banks hold a sample with the structure ${STRUCTURES[own].name}. Select ${STRUCTURES[own].name} and read again.` : 'The sample has settings the editor does not know.');
  const d = makeSample(st, r.perf, r.blocks, r.words); checkSample(d, model); return d;
}
/** One pass of a send: with its words, or only its settings (the unit takes a dump without words). */
async function sendPass(api, d, model, withWords) {
  const ch = stateOf(api.g).ch, { at, size, packs } = spanOf(d[0]), w = wordsPart(d), refuse = () => { throw new Error(`The ${model} refused the sample. ${STUCK(model)}`); };
  const put = async (bytes) => { const r = await step(api, bytes, model, false); if (r?.[4] !== 0x43) refuse(); };
  await dumpMode(api); await put(full(ch, 0x40, [at, 0, 0], [size, 0, 0]));
  if (withWords) for (let k = 0; k < packs; k++) { await put(full(ch, 0x42, place(at, k), w.subarray(2 * PACK * k, 2 * PACK * (k + 1)))); if (k % 16 === 0) say(api, `Sending ${STRUCTURES[d[0]].name}: ${Math.floor((100 * k) / packs)}%`); }
  await put(short(ch, 0x45));
  await put(full(ch, 0x40, [1, 0, 0], PAR_SIZE[STRUCTURES[d[0]].parts.length])); for (const [a, b] of settingsOf(d)) await put(full(ch, 0x42, a, b)); await put(short(ch, 0x45));
  await put(full(ch, 0x40, [1, 8, 0], [0, 0, 40])); await put(full(ch, 0x42, [1, 8, 0], d.subarray(1, 41))); await put(short(ch, 0x45));
  await ready(api, model);
}
export async function sendSample(api, d, model) {
  checkSample(d, model); await buffers(api, model);
  await sendPass(api, d, model, false); await sendPass(api, d, model, true);
  const held = await buffers(api, model); if (structureOf(held) !== d[0]) throw new Error(`The ${model} does not play the new sample. Send it again.`);
}
/** Copies of the samples that use any of these banks, for Put back. */
async function copyBanks(api, banks, model) {
  const got = new Map(), todo = [...banks]; await buffers(api, model);
  while (todo.length) {
    const b = todo.shift(); if (got.has(b)) continue;
    const r = await readBanks(api, b, 1, 1, model, `Copying bank ${LETTERS[b]} first`); got.set(b, r);
    const st = r ? r.blocks[0][9] : 15; if (st < 11) todo.push(...STRUCTURES[st].banks);
  }
  const out = [];
  for (const s of STRUCTURES) {
    const l = s.banks.map((b) => got.get(b)); if (!l.every((r) => r?.blocks[0][9] === s.id)) continue;
    out.push(makeSample(s.id, l[0].perf, s.parts.map((p) => got.get(p[0]).blocks[0]), Uint8Array.from(l.flatMap((r) => [...r.words]))));
  }
  return out;
}
async function busy(api, f) { try { return await f(); } finally { api.g.setBusy?.(0); } }

// ------------------------------------------------------------------ the Head Library
function translators(id, auto2) {
  const params = waveParams(auto2), { get } = paramIO(params), slow = (d, k) => 1 - get(d, k) / 127, lev = (d, k) => get(d, k) / 127;
  const wave = {
    toCommon: (d) => ({
      model: COMMON_MODEL, kind: 'patch', name: NAME.get(d), voice: { mode: 'poly' }, osc: [{ wave: 'sample:roland-s10', coarse: 0, fine: d[10] - 64, keytrack: !!d[0x27] }], mix: { balance: -1 },
      filter: { type: 'lpf', cutoff: 1, resonance: 0, envDepth: 0 }, amp: { level: 1, env: { attack: slow(d, 'rate1'), decay: Math.max(slow(d, 'rate2'), slow(d, 'rate3')), sustain: lev(d, 'level3'), release: slow(d, 'rate4') } },
      velocity: { on: true, depths: { amp: lev(d, 'dyn') } }, extra: { family: `${FAMILY}-wave`, model: id, wave: toBase64(d), match: hashBytes(d.subarray(9, 56)) },
    }),
    fromCommon(c, base) {
      const d = Uint8Array.from(base?.length === WAVE ? base : initWave()), r = emptyReport(), x = c.extra;
      if (x?.family === `${FAMILY}-wave` && x.wave) {
        const o = fromBase64(x.wave); d.set(o.subarray(0, 12)); d.set(o.subarray(0x27, 56), 0x27); d[12] = o[12]; d[13] = Math.min(o[13], auto2 ? 3 : 2);
        if (o[LEN] === d[LEN]) for (const k of Object.values(P)) d.set(o.subarray(k, k + 5), k); else r.dropped.push('the points (the bank has another length)');
        r.mapped.push('the settings of the sample (same family)'); return { data: d, report: r };
      }
      const { set } = paramIO(params, r), v = (k, n, what) => { if (Number.isFinite(n)) set(d, k, clamp(n * 127, 0, 127), what); }, e = c.amp?.env, o = (c.osc || []).find(Boolean) || {};
      if (c.name) { NAME.set(d, [...String(c.name)].filter((ch) => CHARS.includes(ch)).join('').slice(0, 9)); r.mapped.push('name'); }
      set(d, 'tune', clamp(64 + (Number(o.fine) || 0), 14, 114), 'tune');
      if (e) { v('rate1', 1 - (e.attack ?? 0), 'attack'); d[0x2c] = 127; v('rate2', 1 - (e.decay ?? 0), 'decay'); v('level2', e.sustain ?? 1, 'sustain'); v('level3', e.sustain ?? 1, 'sustain'); d[0x2f] = 127; v('rate4', 1 - (e.release ?? 0), 'release'); }
      v('dyn', c.velocity?.on === false ? 0 : Math.abs(c.velocity?.depths?.amp ?? NaN), 'velocity to level');
      r.dropped.push('the waves: it plays the samples it holds');
      if ((Number(o.coarse) || 0) + 12 * (c.voice?.octave || 0)) r.dropped.push('transpose');
      if (c.filter && (c.filter.cutoff < 1 || c.filter.resonance || c.filter.envDepth)) r.dropped.push('the filter (it has none)');
      if (c.pitch?.lfo1) r.dropped.push('vibrato (on the Performance page, for all sounds)');
      if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects');
      if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono');
      return { data: d, report: tidy(r) };
    },
  };
  const sample = {
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: sampleName(d), extra: { family: `${FAMILY}-sample`, model: id, sample: toBase64(d), match: hashBytes(d) } }),
    fromCommon(c, base) {
      const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-sample` && c.extra.sample ? fromBase64(c.extra.sample) : null;
      if (d && isSample(d)) { r.mapped.push('the whole sample'); if (!auto2 && d.slice(0, headOf(d[0])).length && STRUCTURES[d[0]].parts.some((_, i) => blockOf(d, i)[12] >> 2 === 3)) r.approximated.push('loop type AUTO2 (this unit has AUTO only)'); return { data: d, report: r }; }
      r.dropped.push('samples of another model (they do not translate)'); return { data: Uint8Array.from(isSample(base) ? base : initSample()), report: r };
    },
  };
  return { wave, sample };
}

// ------------------------------------------------------------------ demo mode: answers as its program does
export function initSample(st = 0, name = 'INIT') { const s = STRUCTURES[st]; return makeSample(st, perfRaw(initPerf()), s.parts.map((p) => blockOfWave(initWave(s.per, name), st, p[0])), new Uint8Array(2 * s.words)); }
function demoSample(st) {
  const s = STRUCTURES[st], name = ['PLUCK', 'THUMP', 'HAT', 'BELL'][st] ?? 'INIT', v = new Uint16Array(s.words).fill(2048), key = 60, step1 = 440 * 2 ** ((key - 69) / 12) / 30000;
  for (let i = 0; i < s.words; i++) { const t = i * step1, e = Math.min(1, i / 60) * Math.exp(-i / [7000, 3500, 1500, 11000][st]); v[i] = clamp(2048 + 1900 * e * [0.6 * Math.sin(2 * Math.PI * t) + 0.4 * Math.sin(4 * Math.PI * t + i / 5000), Math.sin(0.6 * t + 14 * (1 - Math.exp(-i / 900))), Math.sin(i * i * 12.9898), Math.sin(2 * Math.PI * t + 2 * e * Math.sin(7 * Math.PI * t))][st], 0, 4095); }
  return makeSample(st, perfRaw(initPerf()), s.parts.map((p) => blockOfWave(initWave(s.per, name), st, p[0])), wordsOf(v, s.words));
}
export function simulator(ch = 0) {
  const st = { ch, perf: initPerf(), waves: [], words: new Uint8Array(8 * BANK_WORDS), blocks: [null, null, null, null], now: 0, pair: null, dump: null, perfDump: null, arp: 0, assign: 0, edited: false };
  const load = (d) => { const s = STRUCTURES[d[0]]; s.parts.forEach((p, i) => p.forEach((b) => { st.blocks[b] = Uint8Array.from(blockOf(d, i)); })); st.words.set(wordsPart(d), 2 * BANK_WORDS * s.banks[0]); };
  const pick = () => { const all = [STRUCTURES[st.now], ...(st.pair === null ? [] : [STRUCTURES[st.pair]])]; st.waves = [null, null, null, null]; all.forEach((s, k) => s.parts.forEach((p, i) => { if (st.blocks[p[0]]) st.waves[2 * k + i] = { st: s, bank: p[0], d: waveOfBlock(st.blocks[p[0]], p[0], s.per) }; })); };
  const held = () => range(4, (i) => (st.waves[i] ? structOf(st.waves[i < 2 ? 0 : 2]?.st ?? st.waves[i].st) : 15)), structOf = (s) => ({ 7: 0, 8: 2, 9: 4, 10: 0 }[s.id] ?? s.id);
  range(4, demoSample).forEach(load); pick();
  const say2 = (cmd) => [short(st.ch, cmd)];
  function step1(b) { // sample dump, by handshake or one way
    const d = st.dump, x = b[4] === 0x42 || b[4] === 0x12 ? dataOf(b) : null;
    if (b[4] === 0x41) {
      const a = Array.from(b.slice(5, 8)), size = Array.from(b.slice(8, 11));
      if (a[0] >= 2) { const first = (a[0] - 2) >> 2, n = size[0] >> 2; if (range(n, (i) => st.blocks[first + i]).some((v) => !v)) { st.dump = null; return say2(0x4f); } d.first = first; d.n = n; d.out = range((n * BANK_WORDS) / PACK, (k) => full(st.ch, 0x42, place(a[0], k), st.words.subarray(2 * BANK_WORDS * first + 2 * PACK * k, 2 * BANK_WORDS * first + 2 * PACK * (k + 1)))); }
      else if (a[1] === 0) { const n = { 0x49: 1, 0x92: 2, 0x124: 4 }[size[1] * 128 + size[2]], l = range(n, (i) => Array.from(st.blocks[n === 1 ? d.first : (d.first + i) & 3])); d.out = n === 4 ? [full(st.ch, 0x42, [1, 0, 0], [...l[0], ...l[1]]), full(st.ch, 0x42, [1, 0, 0x52], [...l[2], ...l[3]])] : [full(st.ch, 0x42, [1, 0, 0], l.flat())]; }
      else { d.out = [full(st.ch, 0x42, [1, 8, 0], st.perfDump ?? perfRaw(st.perf))]; d.last = true; }
      return [d.out[0]];
    }
    if (b[4] === 0x43 && d.out) { if (d.ended) { d.out = null; d.ended = false; if (d.last) st.dump = null; return []; } d.out.shift(); if (d.out.length) return [d.out[0]]; d.ended = true; return say2(0x45); }
    if (b[4] === 0x4e && d.out?.length) return [d.out[0]];
    if (b[4] === 0x40) { d.writes = Array.from(b.slice(5, 8)); return say2(0x43); }
    if (x) { d.got ??= []; d.got.push(b); if (x.addr[0] >= 2) { const at = (x.addr[0] - 2) * 128 + x.addr[1]; st.words.set(x.data, 2 * PACK * at); } return b[4] === 0x42 ? say2(0x43) : []; }
    if (b[4] === 0x45) {
      if (d.writes?.[1] === 8) {
        const l = (d.got || []).map(dataOf).filter((v) => v.addr[0] === 1), s = Uint8Array.from(l.filter((v) => v.addr[1] === 0).flatMap((v) => [...v.data])), id = s[9], str = STRUCTURES[id];
        if (str) { str.parts.forEach((p, i) => p.forEach((k) => { st.blocks[k] = s.slice(BLOCK * i, BLOCK * (i + 1)); })); st.now = id; st.pair = null; st.perfDump = Uint8Array.from(l.find((v) => v.addr[1] === 8).data); const raw = range(20, (i) => st.perfDump[2 * i] | (st.perfDump[2 * i + 1] << 4)); AT.forEach(([at, bit, mask, times, zero], i) => { st.perf[i] = (((raw[at] >> bit) & mask) / times + zero) & 127; }); pick(); }
        st.dump = null;
      }
      return say2(0x43);
    }
    if (b[4] === 0x4f) st.dump = null;
    return [];
  }
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) { const p = b[1]; if ((b[0] & 15) !== st.ch || p >= PLAY.length || st.dump) return []; const m = /(\S+)-(\S+)$/.exec(PLAY[p]), of = (n) => STRUCTURES.findIndex((s) => s.name === n); if (m) { st.now = of(m[1]); st.pair = of(m[2]); } else { st.now = p % 11; st.pair = null; } pick(); return []; }
      if (!isUnit(b) || b[2] !== st.ch) return [];
      if (st.dump) return step1(b);
      const a = Array.from(b.slice(5, 8));
      if (b[4] === 0x11) {
        if (a[0]) return [];
        if (a[1] === 9) return [set1(st.ch, READY, held())];
        if (a[1] === 8 && a[2] < 25) return [set1(st.ch, a, [st.perf[a[2]]])];
        const f = WAVE_FIELDS.find(([o]) => o === a[2]), w = a[1] < 4 && st.waves[a[1]]; return f && w ? [set1(st.ch, a, w.d.slice(f[0], f[0] + f[1]))] : [];
      }
      const x = b[4] === 0x12 && dataOf(b); if (!x || a[0]) return [];
      if (a[1] === 8 && a[2] < 25) { st.perf[a[2]] = x.data[0]; st.perfDump = null; }
      if (a[1] < 4 && st.waves[a[1]] && WAVE_FIELDS.some(([o, n]) => o === a[2] && n === x.data.length)) { const w = st.waves[a[1]]; for (let i = 0; i < x.data.length; i++) w.d[a[2] + i] = x.data[i]; }
      if (a[1] === 16) {
        if (a[2] === 0) for (const w of st.waves.filter(Boolean)) { const n = blockOfWave(w.d, w.st.id, w.bank, rateOf(st.blocks[w.bank]) === 15000); w.st.parts.find((p) => p[0] === w.bank).forEach((k) => { st.blocks[k] = n; }); }
        if (a[2] === 1) st.arp = x.data[0]; if (a[2] === 3) st.assign = x.data[0]; if (a[2] === 2 && x.data[0] < 4) st.dump = {};
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition of either model
export function makeDef({ id, model, keyboard, auto2 }) {
  const cur = { place: 0, bank: 0, extra: null, g: null }, tr = translators(id, auto2), WAVE_PARAMS = waveParams(auto2);
  const forget = (...keys) => { for (const k of keys) cur.g?.loadedKeys?.delete(k); };
  const places = (ctx) => { const st = stateOf(ctx), l = range(4, (i) => [i, bufferInfo(st.held, i, st.play)]).filter(([, x]) => x).map(([i, x]) => [i, `${i + 1}: ${x.words ? `bank ${x.name}` : x.name}`]); return l.length ? l : range(4, (i) => [i, String(i + 1)]); };
  const waveMsg = (n, d, at, size, ctx) => set1(chan(ctx), [0, n, at], d.slice(at, at + size));
  const waveAll = (d, ctx) => WAVE_FIELDS.map(([at, size]) => waveMsg(cur.place, d, at, size, ctx));
  const perfMsg = (p, v, ctx) => {
    if (p.offset < 25) return set1(chan(ctx), [0, 8, p.offset], [v]);
    if (v === NOT) return [];
    if (p.offset === 25) { stateOf(ctx).play = v; stateOf(ctx).held = null; cur.place = 0; forget('wave'); return Uint8Array.from([0xc0 | chan(ctx), v]); }
    return set1(chan(ctx), [0, 16, p.offset === 26 ? 1 : 3], [v]);
  };
  const seconds = (banks) => Math.round(banks * 27), about = (s) => (s < 90 ? `${s} seconds` : `${Math.round(s / 60)} minutes`);
  /** Ask where it goes and whether the old samples are copied first, then send. */
  async function sendAction(api) {
    const d = Uint8Array.from(api.data); checkSample(d, model);
    const to = targetsFor(d[0]), n = STRUCTURES[d[0]].banks.length;
    const form = await api.form('Send sample', [
      { key: 'to', label: 'Banks', type: 'select', value: String(d[0]), options: to.map((s) => ({ value: String(s), label: STRUCTURES[s].name })) },
      { key: 'copy', label: 'Old samples', type: 'select', value: 'yes', options: [{ value: 'yes', label: `Copy first, for Put back (${about(seconds(n))} more or longer)` }, { value: 'no', label: 'Do not copy' }] },
    ], 'Send', `Replaces the samples in these banks and the performance settings. Takes about ${about(seconds(n))}. Do not play or touch the ${model} meanwhile.`);
    if (!form) return;
    const out = moveSample(d, Number(form.to));
    await busy(api, async () => {
      await buffers(api, model);
      const old = form.copy === 'yes' ? await copyBanks(api, STRUCTURES[out[0]].banks, model) : null; stateOf(api.g).before = old;
      await sendSample(api, out, model); stateOf(api.g).play = null; forget('wave', 'perf');
      api.toast(`Sent: the ${model} took every part. ${old?.length ? 'Put back sends the old samples again.' : old ? 'The banks were empty before.' : ''} Samples are lost when it is switched off: save them.`, 'good', 8000);
    });
  }
  async function putBack(api) {
    const old = stateOf(api.g).before; if (!old?.length) { api.toast('There is no copy of old samples from this session.', 'info', 4000); return; }
    const names = old.map((d) => `${STRUCTURES[d[0]].name} (${sampleName(d) || 'no name'})`).join(', ');
    if (!(await api.confirm('Put samples back', `Sends ${names} again, with their settings. Takes about ${about(seconds(old.reduce((s, d) => s + STRUCTURES[d[0]].banks.length, 0)))}.`, 'Put back'))) return;
    await busy(api, async () => { for (const d of old) await sendSample(api, d, model); forget('wave', 'perf'); api.toast('The old samples are back.', 'good', 4000); });
  }
  const partLabel = (d, i) => STRUCTURES[d[0]].parts[i].map((b) => LETTERS[b]).join('');
  function saveWav(api) {
    const d = Uint8Array.from(api.data); checkSample(d, model); const s = STRUCTURES[d[0]];
    saveSamples(api, { model, name: `${model} ${s.name.replaceAll('/', '-')} ${sampleName(d).replaceAll('/', '-')}`.trim(), head: d.subarray(0, headOf(d[0])), parts: s.parts.map((_, i) => {
      const w = partWave(d, i), p = points(w); return { label: partLabel(d, i), values: valuesOf(partWords(d, i)), rate: rateOf(blockOf(d, i)), loop: w[13] && p.loop <= p.end ? { start: p.end - p.loop + 1, end: p.end, ...(w[12] === 1 ? { alternate: true } : {}) } : null };
    }) });
  }
  async function importWav(api) {
    const r = await importSamples(api, { model, words: 4 * BANK_WORDS, rates: [{ hz: 30000, text: fits }, { hz: 15000, text: fits }] }); if (!r) return;
    let d; const tell = [r.text];
    if (r.head) {
      const st = r.head[0], s = STRUCTURES[st]; if (!s || r.head.length !== headOf(st) || r.parts.length !== s.parts.length || r.parts.some((v) => v.length !== s.per)) throw new Error('The settings file is damaged.');
      const w = new Uint8Array(2 * s.words); r.parts.forEach((v, i) => w.set(wordsOf(v, s.per), 2 * s.per * i)); d = new Uint8Array(sampleSize(st)); d.set(r.head); d.set(w, headOf(st)); checkSample(d, model);
    } else {
      const x = newSample(r, api.g.loadedKeys?.has('perf') ? api.g.objectData.perf : null); d = x.d; tell.push(...x.tell);
    }
    api.setData(d); api.refresh?.(); api.toast(`Imported "${r.name}". ${tell.join(' ')} Send sample puts it into the ${model}.`, 'good', 12000);
  }
  const fits = (n) => `banks ${n <= BANK_WORDS ? 'A' : n <= 2 * BANK_WORDS ? 'AB' : 'ABCD'}`;
  function newSample({ values, rate, loop, name }, perf) {
    const tell = [], st = values.length <= BANK_WORDS ? 0 : values.length <= 2 * BANK_WORDS ? 4 : 6, s = STRUCTURES[st], w = initWave(s.per, [...name.toUpperCase()].filter((c) => CHARS.includes(c)).join('').slice(0, 9)), size = loop ? loop.end - loop.start + 1 : 0;
    let end = Math.min(s.per, Math.max(values.length, 8)) - 1, long = 4;
    if (loop && size >= 4) { end = loop.end; long = size; w[13] = 1; if (loop.alternate) w[12] = 1; if (end + 1 < values.length) tell.push('It loops: the part after the loop is stored and does not sound.'); } else if (loop) tell.push('Its loop is shorter than 4 words, the shortest of the unit: it becomes 1SHOT.');
    setPoints(w, { start: 0, end, loop: long }, 'all'); if (values.length < s.per) tell.push(`The rest of bank ${s.name} is silent.`);
    return { d: makeSample(st, perfRaw(perf ?? initPerf()), [blockOfWave(w, st, s.banks[0], rate.hz === 15000)], wordsOf(values, s.per)), tell };
  }

  const fact = (key, label, get, help) => ({ key, label, help, group: 'Sample', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, isSample(d) ? String(get(d)) : '-']] }) });
  const each = (d, f) => { const l = STRUCTURES[d[0]].parts.map((_, i) => f(i)); return l.every((v) => v === l[0]) ? l[0] : l.join(' / '); };
  const wave = {
    key: 'wave', page: 'Wave', icon: '♪', label: 'Wave', size: WAVE, init: () => initWave(), params: WAVE_PARAMS, cols: 3, nameField: { ...NAME, send: (d, ctx) => waveMsg(cur.place, d, 0, 9, ctx) },
    target: { label: 'Bank', title: `The sample edited here, one of those the ${model} plays now`, options: places, value: () => cur.place, set: (v) => { cur.place = Number(v); } },
    name: (d) => NAME.get(d),
    fetch: async (api) => {
      cur.g = api.g; const held = await buffers(api, model); if (held[cur.place] === 15) cur.place = Math.max(0, held.findIndex((v) => v !== 15));
      return readWave(api, cur.place, model);
    },
    groupInfo: {
      Points: { wide: true, envelope: false, draw: ({ data, g }) => {
        const s = g?.loadedKeys?.has?.('sample') ? g.objectData.sample : null, info = bufferInfo(stateOf(g).held, cur.place, stateOf(g).play), i = s && isSample(s) && info ? STRUCTURES[s[0]].parts.findIndex((p) => p.map((b) => LETTERS[b]).join('') === info.name) : -1;
        if (i >= 0 && lengthOf(data) === STRUCTURES[s[0]].per) { const p = points(data); return waveCard(pictured(partWords(s, i)), lengthOf(data), [[p.start, 'Start'], [p.end, 'End'], ...(data[13] ? [[p.end - p.loop, 'Loop']] : [])]); }
        const e = document.createElement('p'); e.className = 'muted'; e.textContent = 'Read the sample (Sample page) to see it here with its points.'; return e;
      } },
      Envelope: { envelope: { rates: ['rate1', 'rate2', 'rate3', 'rate4'], levels: ['level1', 'level2', 'level3', 0] } },
    },
    note: 'Changes are heard at once. Write keeps them with the sample until the unit is switched off.',
    sendParam: (p, v, d, ctx) => (p.group === 'Points' && P[p.key] !== undefined ? ['start', 'end', 'loop'].map((k) => waveMsg(cur.place, d, P[k], 5, ctx)) : waveMsg(cur.place, d, p.offset, 1, ctx)),
    receive: (raw, data) => { const x = dataOf(raw); if (raw[4] !== 0x12 || !x || x.addr[0] || x.addr[1] !== cur.place || !WAVE_FIELDS.some(([o, n]) => o === x.addr[2] && n === x.data.length)) return null; const d = Uint8Array.from(data); d.set(x.data, x.addr[2]); return d; },
    sendAll: { memory: false, label: 'Send', title: 'Send all values to the sample selected', build: (d, ctx) => waveAll(d, ctx) },
    actions: [{ label: 'Write', title: 'Keep the settings with the samples that play now (ENTER on the unit)', run: (api) => { api.send(set1(chan(api.g), [0, 16, 0], [0])); api.toast('Written.', 'good', 2000); } }],
    toSyx: (d) => WAVE_FIELDS.map(([at, size]) => set1(0, [0, 0, at], d.slice(at, at + size))), fromSyx: (msgs) => wavesIn(msgs)[0]?.d ?? null,
    generator: { send: 'all', parts: [{ key: 'env', label: 'Envelope', groups: ['Envelope'] }, { key: 'vel', label: 'Velocity', groups: ['Velocity'] }, { key: 'pitch', label: 'Pitch', groups: ['Pitch'] }, { key: 'bend', label: 'Auto bend', groups: ['Auto bend'] }] },
    ...tr.wave,
  };
  const perf = {
    key: 'perf', page: 'Performance', icon: '▤', label: 'Performance', size: PERF, mainlib: false, init: initPerf, params: PERF_PARAMS, cols: 3, name: () => '',
    fetch: async (api) => { cur.g = api.g; const d = await readPerf(api, model), { play } = stateOf(api.g); if (play !== null) d[25] = play; return d; },
    note: 'These settings are for all samples. A sample dump carries them too.',
    sendParam: (p, v, d, ctx) => perfMsg(p, v, ctx),
    receive: (raw, data) => { const x = dataOf(raw); if (raw[4] !== 0x12 || !x || x.addr[0] || x.data.length !== 1) return null; const at = x.addr[1] === 8 && x.addr[2] < 25 ? x.addr[2] : x.addr[1] === 16 ? { 1: 26, 3: 27 }[x.addr[2]] : undefined; if (at === undefined) return null; const d = Uint8Array.from(data); d[at] = x.data[0]; return d; },
    sendAll: { memory: false, label: 'Send', title: 'Send all performance settings', build: (d, ctx) => PERF_PARAMS.filter((p) => p.offset !== 25).flatMap((p) => { const m = perfMsg(p, d[p.offset], ctx); return m.length ? [m] : []; }) },
    toSyx: (d) => range(25, (i) => set1(0, [0, 8, i], [d[i]])), fromSyx: (msgs) => perfIn(msgs)?.d ?? null,
    generator: { send: 'all', parts: [{ key: 'vib', label: 'Vibrato', groups: ['Vibrato'] }, { key: 'arp', label: 'Arpeggio', groups: ['Arpeggio'] }, { key: 'det', label: 'Detune and delay', groups: ['Detune and delay'] }] },
  };
  const sample = {
    key: 'sample', page: 'Sample', icon: '∿', label: 'Sample', autoLoad: false, fetchOnOpen: false, notLive: true, init: () => initSample(), cols: 4,
    target: { label: 'Banks', title: 'What Get reads', options: () => STRUCTURES.map((s) => [s.id, s.name]), value: () => cur.bank, set: (v) => { cur.bank = Number(v); } },
    fetch: (api) => { cur.g = api.g; return busy(api, async () => { await buffers(api, model); return readSample(api, cur.bank, model); }); },
    params: [
      fact('banks', 'Banks', (d) => STRUCTURES[d[0]].name, 'A and B alone, AB as one long sample, A/B side by side on the keys'),
      fact('length', 'Length', (d) => `${STRUCTURES[d[0]].per.toLocaleString('en')} words, 12 bit`, 'Of each sample'),
      fact('rate', 'Sampling rate', (d) => each(d, (i) => `${rateOf(blockOf(d, i)) / 1000} kHz`)), fact('time', 'Lasts', (d) => each(d, (i) => `${(STRUCTURES[d[0]].per / rateOf(blockOf(d, i))).toFixed(2)} s`), 'At its recording key'),
      fact('names', 'Names', (d) => sampleName(d) || '-'), fact('peak', 'Peak', (d) => each(d, (i) => `${peakOf(pictured(partWords(d, i)))}%`), 'The loudest point; 100% is as loud as it stores'),
    ],
    groupInfo: { Sample: { wide: true, envelope: false, draw: ({ data }) => {
      const box = document.createElement('div'); if (!isSample(data)) return box;
      STRUCTURES[data[0]].parts.forEach((_, i) => { const w = partWave(data, i), p = points(w); if (STRUCTURES[data[0]].parts.length > 1) { const h = document.createElement('p'); h.className = 'muted'; h.textContent = `${partLabel(data, i)}: ${NAME.get(w)}`; box.append(h); } box.append(waveCard(pictured(partWords(data, i)), STRUCTURES[data[0]].per, [[p.start, 'Start'], [p.end, 'End'], ...(w[13] ? [[p.end - p.loop, 'Loop']] : [])])); }); return box;
    } } },
    name: (d) => (isSample(d) ? sampleName(d) : ''),
    note: `Get takes about 27 seconds a bank. Samples are lost when the ${model} is switched off: save them in the Branch Library, as WAV or on Quick Disk.`,
    actions: [
      { label: 'Send sample', title: 'Send this sample with its settings to the unit', run: sendAction },
      { label: 'Put back', title: 'Send the samples again that the last send replaced', run: putBack },
      { label: 'Import WAV', title: 'Load a WAV or AIFF file, or a ZIP file of Save as WAV, into this page', run: importWav },
      { label: 'Save as WAV', title: 'Save this sample as WAV with its loop, and its settings beside it', disabled: (g) => (g.loadedKeys?.has('sample') ? null : 'Read or import a sample first'), run: saveWav },
    ],
    toSyx: (d) => sampleMsgs(d), fromSyx: (msgs) => samplesIn(msgs)[0]?.d ?? null,
    ...tr.sample,
  };

  // --------------------------------------------- lists of messages: the library, dumps
  function wavesIn(msgs) {
    const held = msgs.map(dataOf).find((x) => x && x.addr.join() === '0,9,0' && x.data.length === 4)?.data ?? null, out = [];
    for (let n = 0; n < 4; n++) {
      const d = initWave(BANK_WORDS, ''), own = []; let got = 0;
      for (const m of msgs) { const x = dataOf(m); if (!x || m[4] !== 0x12 || x.addr[0] || x.addr[1] !== n || !WAVE_FIELDS.some(([o, k]) => o === x.addr[2] && k === x.data.length)) continue; d.set(x.data, x.addr[2]); own.push(m); got++; }
      if (got < WAVE_FIELDS.length) continue;
      const info = held && bufferInfo(Array.from(held), n, null), top = Math.max(nib5(d, P.end), nib5(d, P.start)); d[LEN] = info?.words ? lenCode(info.words) : top < BANK_WORDS ? 0 : top < 2 * BANK_WORDS ? 1 : 2;
      out.push({ n, d, msgs: own, name: info?.name });
    }
    return out;
  }
  function perfIn(msgs) { const d = initPerf(), own = []; for (const m of msgs) { const x = dataOf(m); if (x && m[4] === 0x12 && !x.addr[0] && x.addr[1] === 8 && x.addr[2] < 25 && x.data.length === 1) { d[x.addr[2]] = x.data[0]; own.push(m); } } return own.length >= 25 ? { d, msgs: own } : null; }
  function libraryItems(msgs) {
    const out = wavesIn(msgs).map((w) => ({ key: `w${w.n}`, label: w.name ? `Settings of bank ${w.name}` : `Settings ${w.n + 1}`, name: NAME.get(w.d), object: 'wave', data: w.d, msgs: w.msgs })), p = perfIn(msgs);
    if (p) out.push({ key: 'perf', label: 'Performance', name: '', object: 'perf', data: p.d, msgs: p.msgs });
    samplesIn(msgs).forEach((s, i) => out.push({ key: `s${i}`, label: `Sample ${STRUCTURES[s.d[0]].name}`, name: sampleName(s.d), object: 'sample', data: s.d, msgs: s.msgs }));
    return out;
  }
  function describe(b) {
    if (!isUnit(b)) return null;
    if (HANDSHAKE[b[4]] && b.length === 6) return `${model}: ${{ 0x43: 'taken', 0x45: 'end of data', 0x4e: 'send that again', 0x4f: 'stop' }[b[4]]}`;
    const a = b.slice(5, 8), what = a[0] === 0 && a[1] < 4 ? `sample ${a[1] + 1}, ${WAVE_PARAMS.find((p) => p.offset === a[2])?.label ?? (a[2] === 0 ? 'Name' : a[2])}` : a[0] === 0 && a[1] === 8 ? `performance, ${PERF_PARAMS.find((p) => p.offset === a[2])?.label ?? a[2]}` : a[0] === 0 && a[1] === 9 ? 'banks in use' : a[0] === 0 && a[1] === 16 ? ['write', 'arpeggio', 'sample dump mode', 'assign mode'][a[2]] : a[0] === 1 ? (a[1] === 8 ? 'performance of a dump' : 'settings of a dump') : `words of bank ${LETTERS[(a[0] - 2) >> 2]}`;
    return `${model}: ${b[4] === 0x11 || b[4] === 0x41 ? 'ask for ' : b[4] === 0x40 ? 'will send ' : ''}${what}`;
  }
  const answer = (addr) => (b) => isUnit(b) && b[4] === 0x12 && addr.every((v, i) => b[5 + i] === v);
  const step0 = (label, addr, size, more = {}) => ({ label, bytes: (ctx) => get1(chan(ctx), addr, size), accept: answer(addr), expect: 1, timeout: 500, seconds: 0.03, ...more });
  const def = {
    coverage: `Edits every setting the ${model} takes over MIDI: its samples' points, pitch, envelope and splits, and the performance settings. Reads and sends the samples of its four banks, WAV files too. Checked with its own program in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x41], model: MODEL }, deviceId: false, identity: false, sds: false, minGap: 5,
    unitSetup: [
      { name: 'EXCLUSIVE', value: 'ON', required: true, need: 'all editing: it is OFF as delivered.', where: 'MIDI pages: EXCLUSIVE', more: 'The editor finds the MIDI channel by itself.' },
      { name: 'PGM CHANGE', value: 'ON', need: 'Plays on the Performance page.', where: 'MIDI pages: PGM CHANGE', more: 'OFF as delivered. A program change selects banks and how they play together, not a stored sound.' },
    ],
    recognise: (b) => { const x = dataOf(b); return !!x && x.addr[0] < 0x12; },
    isOwn: isUnit, isRequest: (b) => isUnit(b) && (b[4] === 0x11 || b[4] === 0x41),
    describe, simulate: () => simulator(), libraryItems,
    sendQuestion: (msgs) => (msgs.some((b) => { const x = dataOf(b); return x && x.addr[0]; }) ? `The ${model} takes a sample only as a dump: load it on the Sample page and use Send sample. Send these messages anyway?` : null),
    fullDump: [
      step0('Banks in use', READY, 0, { seconds: 0.1 }),
      ...range(25, (i) => step0(`Performance ${i + 1}`, [0, 8, i], 1, { entry: 'Performance' })),
      ...range(4, (n) => WAVE_FIELDS.map(([at, size]) => step0(`Settings ${n + 1}`, [0, n, at], size, { entry: 'Sample settings', silentOk: n > 0 }))).flat(),
    ],
    objects: [wave, perf, sample],
    midiNotes: ['Notes, velocity, pitch bend, modulation, hold. Program change 1-123 selects the banks and how they play together.'],
  };
  if (!keyboard) def.midiNotes.push('MONO mode and the global channel are set on its MIDI pages.');
  def._test = { importWav, saveWav, sendAction, putBack, cur, readWave: (api, n) => readWave(api, n, model), readPerf: (api) => readPerf(api, model), readSample: (api, s) => readSample(api, s, model), sendSample: (api, d) => sendSample(api, d, model), copyBanks: (api, b) => copyBanks(api, b, model), buffers: (api) => buffers(api, model), newSample };
  return def;
}
