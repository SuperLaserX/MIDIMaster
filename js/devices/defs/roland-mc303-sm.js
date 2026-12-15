// Roland MC-303: the sound module section (model 00 03, device 10h): system, voice reserve and effects, the 16 parts,
// the two drum maps. Addresses, ranges and texts from the owner's manual's MIDI implementation (pp. 107-112); the bulk
// part image's layout (48 01 10 + n x 01 60, nibbles) found on the unit (tools/roland/mc303/mc303probe.py bulkdiff:
// one parameter changed at a time). See docs/devices/roland-mc303.md.
//
// Object data (this editor's own layout, one byte per address):
//   system: SYS_LAYOUT below (40 00 00-06 and 7F, 40 01 00-0F name, 10-1F voice reserve, 30-3F effects)
//   parts:  16 blocks x 256 bytes: block b at b * 256: 40 1b 00-7F, then 40 2b 00-7F at + 128
//   drums:  2 maps x 8 parameters x 128 notes: map m, parameter k (41 m(k+1) rr) at (m * 8 + k) * 128 + note

import { addrToInt, intToAddr } from '../../core/midi/roland.js';
import { TONES, toneLabel, RHYTHM_SETS } from './roland-mc303-lists.js';

export const MODEL = [0x00, 0x03];

// ------------------------------------------------------------------ tones (the Tone List; roland-mc303-lists.js)
const TONE_OPTIONS = TONES.map((t) => [t.cc0 * 256 + t.pc - 1, toneLabel(t)]);
const RHYTHM_OPTIONS = RHYTHM_SETS.map((s) => [0x40 * 256 + s.pc - 1, `${String(s.n).padStart(2, '0')} ${s.name} (${s.text})`]);
/** The tone list for a part (a rhythm part: the rhythm sets), with the value it holds when that is not in the list. */
export function toneChoices(v, rhythm) {
  const list = rhythm ? RHYTHM_OPTIONS.map(([x, l]) => [(v & 0xff00) | (x & 0xff), l]) : TONE_OPTIONS;
  return list.some(([x]) => x === v) ? list : [...list, [v, `CC#0 ${v >> 8} / PC ${(v & 0xff) + 1}`]];
}
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (v) => `${NOTE_NAMES[v % 12]}${Math.floor(v / 12) - 1}`;
const named = (list, from = 0) => list.map((l, i) => [i + from, l]);
const signed = (centre, unit = '') => (v) => `${v - centre > 0 ? '+' : ''}${v - centre}${unit}`;
const PAN = (v) => (v === 64 ? '0 (center)' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const PART_PAN = (v) => (v === 0 ? 'RANDOM' : PAN(v));
const OFFON = named(['OFF', 'ON']);

// ------------------------------------------------------------------ blocks and parts
// Normal mode (the groovebox): blocks 0-7 the RPS parts, block 9 Pattern part R (the rhythm part: MAP1, channel 10 on
// the unit), block 8 Pattern part 1 (channel 9), blocks A-F Pattern parts 2-7. The manual's table prints x=8 for part R
// and x=9 for part 1; the unit (OS 1.03) answers the other way round (40 19 15 = MAP1, 40 19 02 = channel 10, assign
// mode SINGLE). Sound Module mode: block 0 = part 10, blocks 1-9 = parts 1-9, A-F = parts 11-16 (GS).
export const PATTERN_BLOCKS = [9, 8, 10, 11, 12, 13, 14, 15]; // parts R, 1-7
export const RPS_BLOCKS = [0, 1, 2, 3, 4, 5, 6, 7];
export const BLOCK_ORDER = [...PATTERN_BLOCKS, ...RPS_BLOCKS];
export function blockLabel(b, soundModule = false) {
  if (soundModule) return `Part ${b === 0 ? 10 : b <= 9 ? b : b + 1}`;
  if (b === 9) return 'Part R';
  if (b === 8) return 'Part 1';
  if (b >= 10) return `Part ${b - 8}`;
  return `RPS part ${b + 1}`;
}
/** The bulk's part images are in part order: index 8 holds block 9 and index 9 block 8 (found on the unit). */
export const bulkIndexOf = (b) => (b === 8 ? 9 : b === 9 ? 8 : b);

// ------------------------------------------------------------------ system, voice reserve, effects
const REVERB_MACROS = ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate', 'Delay', 'Panning Delay'];
const CHORUS_MACROS = ['Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Feedback Chorus', 'Flanger', 'Short Delay', 'Short Delay (FB)'];

// [key, label, address, data offset, extra]
const SYS_LAYOUT = [
  ['tune', 'Master tune', '40 00 00', 0, { nibbles: 4, min: 0x18, max: 0x7e8, format: (v) => `${v - 0x400 > 0 ? '+' : ''}${((v - 0x400) / 10).toFixed(1)} cent`, group: 'System' }],
  ['volume', 'Master volume', '40 00 04', 4, { min: 0, max: 127, group: 'System' }],
  ['keyShift', 'Master key-shift', '40 00 05', 5, { min: 0x28, max: 0x58, format: signed(64, ' semitones'), group: 'System' }],
  ['pan', 'Master pan', '40 00 06', 6, { min: 1, max: 127, format: PAN, group: 'System' }],
  ['mode', 'Mode', '40 00 7F', 7, { options: [[0x00, 'Sound Module mode'], [0x7f, 'Normal mode']], group: 'System', help: 'Sound Module mode makes the MC-303 a 16-part sound module (the sequencer off); Normal mode is the groovebox and restarts the MC-303. Sound Module mode sets the MC-303\'s own Sync Mode to INT and Sync Out to OFF and keeps them so: MC-303 plays then ignores Start until you set them again at the unit (SHIFT + pad 16: 5y1 to rEt, 5y2 to on if you use Sync Out).' }],
  ['revMacro', 'Reverb macro', '40 01 30', 40, { options: named(REVERB_MACROS), group: 'Reverb', help: 'Sets every reverb parameter to suit the type.' }],
  ['revChar', 'Reverb character', '40 01 31', 41, { min: 0, max: 7, group: 'Reverb', help: 'The reverb algorithm: each value is the macro of the same number.' }],
  ['revLpf', 'Reverb pre-LPF', '40 01 32', 42, { min: 0, max: 7, group: 'Reverb' }],
  ['revLevel', 'Reverb level', '40 01 33', 43, { min: 0, max: 127, group: 'Reverb' }],
  ['revTime', 'Reverb time', '40 01 34', 44, { min: 0, max: 127, group: 'Reverb' }],
  ['revFb', 'Reverb delay feedback', '40 01 35', 45, { min: 0, max: 127, group: 'Reverb' }],
  ['revToCho', 'Reverb send level to chorus', '40 01 36', 46, { min: 0, max: 127, group: 'Reverb' }],
  // 40 01 20 (OS 1.03, address table FA6086): a byte of the system block (A1:30BC, the 48 bulk's system 2 byte 20h)
  // between the voice reserve and the reverb; a DT1 there is dropped (F88F89 only steps on to 40 01 30), an RQ1 answers
  // the byte (F885DA), no other code reads it. Kept at offset 47 (the place of 40 01 37, which has no parameter).
  ['sys20', '40 01 20 (not used)', '40 01 20', 47, { min: 0, max: 127, input: 'number', readOnly: true, group: 'Not used by the MC-303', help: 'A byte the MC-303 answers at 40 01 20 but never uses: it drops what is sent there (OS 1.03). Shown as read.' }],
  ['choMacro', 'Chorus macro', '40 01 38', 48, { options: named(CHORUS_MACROS), group: 'Chorus', help: 'Sets every chorus parameter to suit the type.' }],
  ['choLpf', 'Chorus pre-LPF', '40 01 39', 49, { min: 0, max: 7, group: 'Chorus' }],
  ['choLevel', 'Chorus level', '40 01 3A', 50, { min: 0, max: 127, group: 'Chorus' }],
  ['choFb', 'Chorus feedback', '40 01 3B', 51, { min: 0, max: 127, group: 'Chorus' }],
  ['choDelay', 'Chorus delay', '40 01 3C', 52, { min: 0, max: 127, group: 'Chorus' }],
  ['choRate', 'Chorus rate', '40 01 3D', 53, { min: 0, max: 127, group: 'Chorus' }],
  ['choDepth', 'Chorus depth', '40 01 3E', 54, { min: 0, max: 127, group: 'Chorus' }],
  ['choToRev', 'Chorus send level to reverb', '40 01 3F', 55, { min: 0, max: 127, group: 'Chorus' }],
];
const A = (s) => s.split(' ').map((x) => parseInt(x, 16));

export const SYS_SIZE = 56;
export const SYS_NAME = { offset: 8, length: 16, addr: [0x00, 0x40, 0x01, 0x00] };

export function systemParams() {
  const ps = SYS_LAYOUT.map(([key, label, addr, offset, extra]) => ({ key, label, offset, addr: [0, ...A(addr)], ...extra }));
  // VOICE RESERVE (40 01 10-1F), in block order: voices kept for each part (the sum at most 28)
  for (let b = 0; b < 16; b++) {
    ps.push({ key: `reserve${b}`, label: `Voice reserve ${blockLabel(b)}`, offset: 24 + b, addr: [0, 0x40, 0x01, 0x10 + b], min: 0, max: 28, group: 'Voice reserve', reserve: true });
  }
  return ps;
}

/** RQ1 reads of the system object: [address, size, data offset] (the unit answers one parameter per request). */
export const SYSTEM_READS = [
  [[0, 0x40, 0, 0], 4, 0], [[0, 0x40, 0, 4], 1, 4], [[0, 0x40, 0, 5], 1, 5], [[0, 0x40, 0, 6], 1, 6], [[0, 0x40, 0, 0x7f], 1, 7],
  [[0, 0x40, 1, 0], 16, 8], [[0, 0x40, 1, 0x10], 16, 24],
  ...[0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x3d, 0x3e, 0x3f].map((a) => [[0, 0x40, 1, a], 1, 40 + a - 0x30]),
  [[0, 0x40, 1, 0x20], 1, 47],
];

export function systemDefaults() {
  const d = new Uint8Array(SYS_SIZE);
  d.set([0, 4, 0, 0, 0x7f, 0x40, 0x40, 0x7f], 0);
  d.set([...'MC Sound Source '].map((c) => c.charCodeAt(0)), 8);
  d.set([0, 0, 0, 0, 0, 0, 0, 0, 3, 3, 3, 3, 3, 3, 3, 3], 24);
  d.set([4, 4, 0, 0x40, 0x40, 0, 0, 0, 2, 0, 0x40, 8, 0x50, 3, 0x13, 0], 40);
  return d;
}

// ------------------------------------------------------------------ parts
const RX = [
  [0x03, 'Rx. pitch bend', 3, 6], [0x04, 'Rx. channel pressure (CAf)', 3, 5], [0x05, 'Rx. program change', 3, 4],
  [0x06, 'Rx. control change', 3, 3], [0x07, 'Rx. poly pressure (PAf)', 3, 2], [0x08, 'Rx. note message', 3, 1],
  [0x09, 'Rx. RPN', 2, 0], [0x0a, 'Rx. NRPN', 3, 7], [0x0b, 'Rx. modulation', 2, 1], [0x0c, 'Rx. volume', 2, 2],
  [0x0d, 'Rx. panpot', 2, 3], [0x0e, 'Rx. expression', 2, 4], [0x0f, 'Rx. hold 1', 2, 5], [0x10, 'Rx. portamento', 2, 6],
  [0x11, 'Rx. sostenuto', 2, 7], [0x12, 'Rx. soft', 3, 0],
]; // [address, label, bulk byte, bulk bit]
const TONE_MODIFY = ['Vibrato rate', 'Vibrato depth', 'TVF cutoff freq', 'TVF resonance', 'TVF&TVA env. attack', 'TVF&TVA env. decay', 'TVF&TVA env. release', 'Vibrato delay'];
export const LFO_WAVES = ['SINE', 'RANDOM1', 'RANDOM2', 'SQUARE', 'SAW', 'TRIANGLE'];
const LFO_BULK = [0, 1, 2, 4, 5, 6]; // the bulk's code of each wave (3 unused)
const CONTROLLERS = [['MOD', 0x00], ['BEND', 0x10], ['CAf', 0x20], ['PAf', 0x30], ['CC1', 0x40], ['CC2', 0x50]];
const CTL_PARAMS = [
  ['Pitch control', { min: 0x28, max: 0x58, format: signed(64, ' semitones') }],
  ['TVF cutoff control', { min: 0, max: 127, format: (v) => `${Math.round(((v - 64) * 9600) / 64)} cent` }],
  ['Amplitude control', { min: 0, max: 127, format: (v) => `${(((v - 64) * 100) / 64).toFixed(1)}%` }],
  ['LFO1 rate control', { min: 0, max: 127, format: (v) => `${(((v - 64) * 10) / 64).toFixed(1)} Hz` }],
  ['LFO1 pitch depth', { min: 0, max: 127, format: (v) => `${Math.round((v * 600) / 127)} cent` }],
  ['LFO1 TVF depth', { min: 0, max: 127, format: (v) => `${Math.round((v * 2400) / 127)} cent` }],
  ['LFO1 TVA depth', { min: 0, max: 127, format: (v) => `${((v * 100) / 127).toFixed(1)}%` }],
  ['LFO2 rate control', { min: 0, max: 127, format: (v) => `${(((v - 64) * 10) / 64).toFixed(1)} Hz` }],
  ['LFO2 pitch depth', { min: 0, max: 127, format: (v) => `${Math.round((v * 600) / 127)} cent` }],
  ['LFO2 TVF depth', { min: 0, max: 127, format: (v) => `${Math.round((v * 2400) / 127)} cent` }],
  ['LFO2 TVA depth', { min: 0, max: 127, format: (v) => `${((v * 100) / 127).toFixed(1)}%` }],
];
// where each controller parameter lies in the bulk's controller group of 12 bytes. Byte 3 has no address: the OS's
// controller DT1 handler (F8975E) stores dd 0-2 at +0-2 and dd 3-A at +4-B, its RQ1 handler (F888B4) the same, and
// the evaluator of a group (F87614) reads +0, 1, 2, 4-11, never +3; only the 48 bulk carries it (the OS's default part
// image FECAF0 holds 00, 00, 40h, 40h, 00, 00 for MOD, BEND, CAf, PAf, CC1, CC2). The editor keeps it at the group's
// offset 0Bh (40 2x 0B-0F have no parameter), read-only.
const CTL_BULK = [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11];
export const CTL_SPARE = 0x0b; // the editor's place of a controller group's byte 3
export const MAP_BITS = 0x24; // the editor's place of part byte 05's bits 5-6 (40 1x 24 has no parameter)

/** The parameters of one block (b): [{ key, label, offset (in the block's 256 bytes), addr, ... }]. */
function blockParams() {
  const ps = [];
  const p = (a, label, extra, ctl = false) => ps.push({ key: `${ctl ? 'c' : ''}${a.toString(16).padStart(2, '0')}`, label, offset: (ctl ? 128 : 0) + a, a, ctl, ...extra });
  // TONE NUMBER (40 1x 00, two bytes sent together: 40 1x 01 is not a starting address): the bank select (CC#0) value
  // and the program change number; one list of the Tone List's tones (a rhythm part: the rhythm sets)
  p(0x00, 'Tone', { size: 2, options: TONE_OPTIONS, group: 'Part', tone: true, help: 'The tone the part plays (the Tone List: bank-number and name; the MC-303 shows the bank-number). On a rhythm part the program number picks the rhythm set.' });
  p(0x02, 'Rx. channel', { options: [...Array.from({ length: 16 }, (_, i) => [i, `${i + 1}`]), [16, 'OFF']], group: 'Part' });
  p(0x13, 'Mono/poly mode', { options: [[0, 'Mono'], [1, 'Poly']], group: 'Part', control: 'switch' });
  p(0x14, 'Assign mode', { options: named(['SINGLE', 'LIMITED-MULTI', 'FULL-MULTI']), group: 'Part', help: 'How notes repeated on one key are voiced. Set to suit each part.' });
  p(0x15, 'Use for rhythm part', { options: named(['OFF', 'MAP1', 'MAP2']), group: 'Part', help: 'The drum map this part plays as a rhythm part.', mapBits: true });
  p(0x16, 'Pitch key shift', { min: 0x28, max: 0x58, format: signed(64, ' semitones'), group: 'Part' });
  p(0x17, 'Pitch offset fine', { nibbles: 2, min: 0x08, max: 0xf8, format: (v) => `${v - 128 > 0 ? '+' : ''}${((v - 128) / 10).toFixed(1)} Hz`, group: 'Part', help: 'Moves the pitch by a number of Hz, the same for every note (a celeste effect over parts playing one note).' });
  p(0x19, 'Part level', { min: 0, max: 127, group: 'Level and pan' });
  p(0x1a, 'Velocity sense depth', { min: 0, max: 127, group: 'Level and pan' });
  p(0x1b, 'Velocity sense offset', { min: 0, max: 127, group: 'Level and pan' });
  p(0x1c, 'Part panpot', { min: 0, max: 127, format: PART_PAN, group: 'Level and pan' });
  p(0x1d, 'Key range low', { min: 0, max: 127, format: noteText, group: 'Level and pan' });
  p(0x1e, 'Key range high', { min: 0, max: 127, format: noteText, group: 'Level and pan' });
  p(0x21, 'Chorus send level', { min: 0, max: 127, group: 'Level and pan' });
  p(0x22, 'Reverb send level', { min: 0, max: 127, group: 'Level and pan' });
  p(0x1f, 'CC1 controller number', { min: 0, max: 95, control: 'cc', group: 'Receive' });
  p(0x20, 'CC2 controller number', { min: 0, max: 95, control: 'cc', group: 'Receive' });
  p(0x23, 'Rx. bank select', { options: OFFON, group: 'Receive', control: 'switch' });
  for (const [a, label] of RX) p(a, label, { options: OFFON, group: 'Receive', control: 'switch' });
  TONE_MODIFY.forEach((label, i) => p(0x30 + i, label, { min: 0x0e, max: 0x72, format: signed(64), group: 'Tone modify' }));
  p(0x39, 'LFO wave form', { options: named(LFO_WAVES), group: 'Tone modify' });
  NOTE_NAMES.forEach((n, i) => p(0x40 + i, `Scale tuning ${n}`, { min: 0, max: 127, format: signed(64, ' cent'), group: 'Scale tuning' }));
  for (const [c, base] of CONTROLLERS) CTL_PARAMS.forEach(([label, extra], i) => p(base + i, `${c} ${label}`, { ...extra, group: `Controller ${c}` }, true));
  // kept as read: bytes of the part the OS holds but never uses (see CTL_BULK and partFromBulk)
  p(MAP_BITS, 'Last drum map (kept while OFF)', { options: [[0, 'none'], [1, 'MAP1'], [2, 'MAP2'], [3, 'MAP1 + MAP2']], readOnly: true, group: 'Not used by the MC-303', noAddr: true, help: 'Bits 5 and 6 of the part in the MC-303\'s bulk: set with MAP1 or MAP2, left as they were when the part is set to OFF. The MC-303 reads them only while the part is a rhythm part.' });
  for (const [c, base] of CONTROLLERS) p(base + CTL_SPARE, `${c} byte without an address`, { min: 0, max: 127, input: 'number', readOnly: true, group: 'Not used by the MC-303', noAddr: true, help: `A byte of the ${c} controller group in the MC-303's bulk that no address reaches and the MC-303 never reads. Shown as read.` }, true);
  return ps;
}

/** Every part parameter (16 blocks), with its block (b), section key and the DT1 address. */
export function partParams() {
  const base = blockParams();
  const out = [];
  for (let b = 0; b < 16; b++) {
    for (const x of base) {
      const q = { ...x, key: `b${b.toString(16)}_${x.key}`, offset: b * 256 + x.offset, section: `b${b.toString(16)}`, block: b, addr: [0, 0x40, (x.ctl ? 0x20 : 0x10) | b, x.a] };
      if (x.tone) q.dynamic = (d) => ({ options: toneChoices(d[b * 256] * 256 + d[b * 256 + 1], d[b * 256 + 0x15] > 0) });
      // the OS's setter (F809C6): MAP1 sets bit 5 and clears 6, MAP2 the reverse, OFF clears bit 4 only
      if (x.mapBits) q.after = (d, v) => { if (v === 1 || v === 2) d[b * 256 + MAP_BITS] = v; };
      if (x.noAddr) delete q.addr;
      out.push(q);
    }
  }
  return out;
}
export const PARTS_SIZE = 16 * 256;

/** GS-style defaults (the manual's default values; Normal mode). */
export function partsDefaults() {
  const d = new Uint8Array(PARTS_SIZE);
  for (let b = 0; b < 16; b++) {
    const o = b * 256;
    const rhythm = b === 9;
    d.set([0x40, 0x00, b], o);
    for (let a = 0x03; a <= 0x13; a++) d[o + a] = 1;
    d.set([rhythm ? 0 : 1, rhythm ? 1 : 0, 0x40, 0x08, 0x00, 100, 0x40, 0x40, 0x40, 0, 127, 0x10, 0x11, 0, 0x28, 1], o + 0x14);
    for (let a = 0x30; a <= 0x37; a++) d[o + a] = 0x40;
    for (let a = 0x40; a <= 0x4b; a++) d[o + a] = 0x40;
    d[o + MAP_BITS] = rhythm ? 1 : 0;
    for (const [c, base] of CONTROLLERS) {
      d[o + 128 + base + CTL_SPARE] = c === 'CAf' || c === 'PAf' ? 0x40 : 0;
      d.set([0x40, 0x40, 0x40, 0x40, c === 'MOD' ? 0x0a : 0, 0, 0, 0x40, 0, 0, 0], o + 128 + base);
      if (c === 'BEND') d[o + 128 + base] = 0x42;
    }
  }
  return d;
}

/** One block's data (256 bytes, this editor's layout) from the bulk's 112-byte part image. */
export function partFromBulk(img) {
  const d = new Uint8Array(256);
  d[0x00] = img[0x00]; d[0x01] = img[0x01];
  for (const [a, , byte, bit] of RX) d[a] = (img[byte] >> bit) & 1;
  d[0x02] = img[0x04];
  d[0x13] = (img[0x05] >> 7) & 1;
  d[0x14] = img[0x05] & 3;
  // use for rhythm part (OS 1.03: the RQ1 handler F886DB, the map choice F80BBB): bit 4 on, then bit 6 MAP2, else
  // MAP1; bit 5 is set with MAP1 and never read; bits 5-6 stay as they were when the part is set OFF (setter F809C6)
  d[0x15] = !(img[0x05] & 0x10) ? 0 : img[0x05] & 0x40 ? 2 : 1;
  d[MAP_BITS] = (img[0x05] >> 5) & 3;
  d[0x16] = img[0x06];
  d[0x17] = img[0x07] >> 4; d[0x18] = img[0x07] & 15;
  d[0x19] = img[0x08]; d[0x1c] = img[0x09]; d[0x1a] = img[0x0a]; d[0x1b] = img[0x0b];
  d[0x1d] = img[0x0c]; d[0x1e] = img[0x0d]; d[0x21] = img[0x0e]; d[0x22] = img[0x0f];
  for (let i = 0; i < 8; i++) d[0x30 + i] = img[0x10 + i];
  d[0x23] = img[0x18] ? 0 : 1; // the bulk keeps 1 for OFF
  d[0x39] = Math.max(0, LFO_BULK.indexOf(img[0x19]));
  for (let i = 0; i < 12; i++) d[0x40 + i] = img[0x1a + i];
  d[0x1f] = img[0x26]; d[0x20] = img[0x27];
  CONTROLLERS.forEach(([, base], g) => {
    CTL_BULK.forEach((k, i) => { d[128 + base + i] = img[0x28 + g * 12 + k]; });
    d[128 + base + CTL_SPARE] = img[0x28 + g * 12 + 3];
  });
  return d;
}

/** The 112-byte bulk part image of one block's data (the inverse of partFromBulk, every byte). */
export function partToBulk(d, keep = null) {
  const img = keep ? Uint8Array.from(keep) : new Uint8Array(112);
  img[0x00] = d[0x00]; img[0x01] = d[0x01];
  img[0x02] = 0; img[0x03] = 0;
  for (const [a, , byte, bit] of RX) img[byte] |= (d[a] & 1) << bit;
  img[0x04] = d[0x02];
  img[0x05] = ((d[0x13] & 1) << 7) | (d[0x14] & 3) | (d[0x15] === 1 ? 0x30 : d[0x15] === 2 ? 0x50 : (d[MAP_BITS] & 3) << 5);
  img[0x06] = d[0x16]; img[0x07] = ((d[0x17] & 15) << 4) | (d[0x18] & 15);
  img[0x08] = d[0x19]; img[0x09] = d[0x1c]; img[0x0a] = d[0x1a]; img[0x0b] = d[0x1b];
  img[0x0c] = d[0x1d]; img[0x0d] = d[0x1e]; img[0x0e] = d[0x21]; img[0x0f] = d[0x22];
  for (let i = 0; i < 8; i++) img[0x10 + i] = d[0x30 + i];
  img[0x18] = d[0x23] ? 0 : 1;
  img[0x19] = LFO_BULK[d[0x39]] ?? 0;
  for (let i = 0; i < 12; i++) img[0x1a + i] = d[0x40 + i];
  img[0x26] = d[0x1f]; img[0x27] = d[0x20];
  CONTROLLERS.forEach(([, base], g) => {
    CTL_BULK.forEach((k, i) => { img[0x28 + g * 12 + k] = d[128 + base + i]; });
    img[0x28 + g * 12 + 3] = d[128 + base + CTL_SPARE];
  });
  return img;
}

// ------------------------------------------------------------------ bulk 48 (system and parts, nibbles)
export const BULK48 = { addr: [0x00, 0x48, 0x00, 0x00], size: [0x00, 0x00, 0x1d, 0x10] };
const B48 = addrToInt(BULK48.addr);
/** The byte image a 48 bulk's nibbles hold: { sys1: 8 bytes, sys2: 128, parts: [16 x 112] (bulk order) }. */
export function decodeBulk48(msgs, parse) {
  const nib = new Map();
  for (const m of msgs) {
    const p = parse(m);
    if (!p?.ok) continue;
    const a = addrToInt(p.addr);
    p.data.forEach((x, i) => nib.set(a + i - B48, x));
  }
  return bulk48Image(nib);
}
/** The same from the nibbles as one array (a read of the whole bulk: raw[i] = the nibble at 48 00 00 + i). */
export const decodeBulk48Raw = (raw) => bulk48Image(new Map(Array.from(raw, (x, i) => [i, x])));
function bulk48Image(nib) {
  const bytes = (off, n) => { const out = new Uint8Array(n); for (let k = 0; k < n; k++) { const hi = nib.get(off + 2 * k), lo = nib.get(off + 2 * k + 1); if (hi === undefined || lo === undefined) return null; out[k] = ((hi & 15) << 4) | (lo & 15); } return out; };
  return { sys1: bytes(0, 8), sys2: bytes(0x10, 128), parts: Array.from({ length: 16 }, (_, n) => bytes(0x90 + n * 0xe0, 112)) };
}
export const bulk48PartAddr = (n) => intToAddr(B48 + 0x90 + n * 0xe0);

// ------------------------------------------------------------------ drum setup (41 m1-m8 rr)
export const DRUM_PARAMS = [
  ['Play note number', { min: 0, max: 127, format: noteText, help: 'PLAY NOTE NUMBER: the pitch the instrument sounds at, as a note number (each kit sets its own).' }],
  ['Level', { min: 0, max: 127, help: 'LEVEL: the instrument\'s level in the kit.' }],
  ['Assign group number', { min: 0, max: 127, format: (v) => (v ? String(v) : 'OFF'), help: 'ASSIGN GROUP NUMBER: instruments of one group cut each other off (closed and open hi-hat); OFF: none.' }],
  ['Panpot', { min: 0, max: 127, format: PART_PAN, help: 'PANPOT: where the instrument sits left to right; 0 = RANDOM.' }],
  ['Reverb send level', { min: 0, max: 127, help: 'REVERB SEND LEVEL: how much of the instrument goes to the reverb (delay); the part\'s reverb send scales it.' }],
  ['Chorus send level', { min: 0, max: 127, help: 'CHORUS SEND LEVEL: how much of the instrument goes to the chorus (flanger); the part\'s chorus send scales it.' }],
  ['Rx. note off', { options: OFFON, control: 'switch', help: 'Rx. NOTE OFF: ON, the instrument stops when its key is released; OFF, it plays to its end (as most drums).' }],
  ['Rx. note on', { options: OFFON, control: 'switch', help: 'Rx. NOTE ON: OFF, the instrument does not play.' }],
];
export const DRUMS_SIZE = 2 * 8 * 128;
export const drumOffset = (m, k, note) => (m * 8 + k) * 128 + note;
export const drumAddr = (m, k, note) => [0x00, 0x41, (m << 4) | (k + 1), note];

/** The drum setup's parameters: 2 maps x 8 parameters x 128 notes (map m, parameter k: key `m${m}_${k}_${note}`; the
 *  page shows them as the Drum kit table, roland-mc303.js DRUM_KIT and views/kit.js). */
export function drumParams() {
  const out = [];
  for (let m = 0; m < 2; m++) {
    DRUM_PARAMS.forEach(([label, extra], k) => {
      for (let n = 0; n < 128; n++) {
        out.push({ key: `m${m}_${k}_${n}`, label: `${label}, note ${n} (${noteText(n)})`, lane: label, note: n, map: m, k, offset: drumOffset(m, k, n), addr: drumAddr(m, k, n), group: `MAP${m + 1}`, ...extra });
      }
    });
  }
  return out;
}

/** Defaults: every note plays itself, level 100, centre, sends 40 / 0, note on received (GS defaults). */
export function drumsDefaults() {
  const d = new Uint8Array(DRUMS_SIZE);
  for (let m = 0; m < 2; m++) for (let n = 0; n < 128; n++) {
    d[drumOffset(m, 0, n)] = n; d[drumOffset(m, 1, n)] = 100; d[drumOffset(m, 3, n)] = 64;
    d[drumOffset(m, 4, n)] = 64; d[drumOffset(m, 7, n)] = 1;
  }
  return d;
}

// The 49 bulk (OS 1.03: the sender F88CD0, the receiver F89BAD; checked on the unit with mc303probe.py drum49). The OS
// keeps each note of a map as a 9-byte record (MAP1 at A1:30DC, MAP2 at A1:355C): +2 LEVEL, +3 PLAY NOTE, +4 ASSIGN
// GROUP, +5 PANPOT, +6 REVERB SEND, +7 CHORUS SEND, +8 the Rx bits (bit 0 note off, bit 1 note on).
// - Receiving, it takes the manual's order from 49 m0 00: one array of 128 bytes (256 nibbles, two address pages) each
//   for PLAY NOTE, LEVEL, GROUP, PANPOT, REVERB, CHORUS and the Rx bits, then the 12-character map name at 49 mE 00,
//   which it takes and drops (as 41 m0 00 and 40 1x 50). A DT1 starts at 49 m(2k) 00 or goes on from the one before.
// - Sending, it starts at the record field the address names (m0 PLAY NOTE = +3, m2 LEVEL = +2, m4 GROUP = +4 ...) and
//   walks the record upward (+4, +5 ... +8), then the memory after the map tables (name buffers, the message buffer,
//   the system block): from 49 m0 00 the LEVEL array (+2, below PLAY NOTE) never comes and every later array lands one
//   place off for the receiver; from 49 m2 00 all seven come (LEVEL, PLAY NOTE, GROUP, PANPOT, REVERB, CHORUS, Rx).
export const BULK49_FIELDS = [3, 2, 4, 5, 6, 7, 8]; // the record field of the manual's array k (49 m(2k) 00)
const FIELD_PARAM = { 2: 1, 3: 0, 4: 2, 5: 3, 6: 4, 7: 5 }; // record field -> DRUM_PARAMS index (8: the Rx bits)
export const BULK49_READ = { k: 1, size: 7 * 256 }; // the editor reads from 49 m2 00: every array, 1792 nibbles
const fieldOf = (d, m, f, n) => (f === 8 ? (d[drumOffset(m, 6, n)] & 1) | ((d[drumOffset(m, 7, n)] & 1) << 1) : d[drumOffset(m, FIELD_PARAM[f], n)]);
function setField(d, m, f, n, v) {
  if (f === 8) { d[drumOffset(m, 6, n)] = v & 1; d[drumOffset(m, 7, n)] = (v >> 1) & 1; } else d[drumOffset(m, FIELD_PARAM[f], n)] = v;
}
const NAME49 = 0x20; // the map name the OS answers: 12 spaces (its name buffers at A1:3040 / 304D, from the start-up image)

/** The nibbles the OS sends for a 49 bulk request at 49 m(2k) 00 of `size` nibbles (the memory past the arrays as
 *  spaces, then zeros: what the unit sends there is not drum data). */
export function bulk49Sent(d, m, k = 0, size = BULK49_READ.size) {
  const raw = new Uint8Array(size);
  let i = 0;
  const put = (v) => { if (i + 1 < size) { raw[i] = v >> 4; raw[i + 1] = v & 15; } i += 2; };
  if (k < 7) for (let f = BULK49_FIELDS[k]; f <= 8; f++) for (let n = 0; n < 128; n++) put(fieldOf(d, m, f, n));
  for (let c = 0; c < 12; c++) put(NAME49);
  return raw;
}
/** The drum data of map m from a 49 bulk read at 49 m(2k) 00 (raw nibbles, as bulk49Sent), into d. */
export function drumsFromBulk49(raw, m, d, k = BULK49_READ.k) {
  const at = (i) => ((raw[2 * i] & 15) << 4) | (raw[2 * i + 1] & 15);
  for (let f = BULK49_FIELDS[k], j = 0; f <= 8 && (j + 1) * 256 <= raw.length; f++, j++) for (let n = 0; n < 128; n++) setField(d, m, f, n, at(j * 128 + n));
  return d;
}
/** The 49 bulk the OS takes for map m (nibbles from 49 m0 00): the seven arrays in the manual's order, then the name. */
export function drumsToBulk49(d, m) {
  const raw = new Uint8Array(7 * 256 + 24);
  const put = (i, v) => { raw[2 * i] = v >> 4; raw[2 * i + 1] = v & 15; };
  BULK49_FIELDS.forEach((f, k) => { for (let n = 0; n < 128; n++) put(k * 128 + n, fieldOf(d, m, f, n)); });
  for (let c = 0; c < 12; c++) put(7 * 128 + c, NAME49);
  return raw;
}
/**
 * The drum data from nibbles sent to 49 m.. in the order the OS takes (nib: Map of nibble index from 49 m0 00 ->
 * value), into d. Returns false when the Rx bits hold anything over 3: a stream as the OS sends it from 49 m0 00 (its
 * arrays one place off and memory where the Rx bits belong), which the editor does not read as drum data.
 */
export function drumsFromBulk49Taken(nib, m, d) {
  const byte = (i) => (nib.has(2 * i) && nib.has(2 * i + 1) ? ((nib.get(2 * i) & 15) << 4) | (nib.get(2 * i + 1) & 15) : null);
  for (let n = 0; n < 128; n++) { const v = byte(6 * 128 + n); if (v != null && v > 3) return false; }
  BULK49_FIELDS.forEach((f, k) => { for (let n = 0; n < 128; n++) { const v = byte(k * 128 + n); if (v != null) setField(d, m, f, n, v); } });
  return true;
}
