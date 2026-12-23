// Yamaha SPX990 (effects unit, OS V1.4 '94.02.25'): its MIDI messages and data layouts, as its parser takes them (the
// SysEx handlers F39Fh-FD40h). Shared by the editor (yamaha-spx990.js), the generator of yamaha-spx990-fw.js and the
// emulator check (tools/yamaha/spx990/).
//
// SysEx is taken when ((byte 2) ^ (channel - 1)) & 7Fh is 00h (bulk) or 20h (request); with the channel at OMNI any n is
// taken, with OFF nothing. There is no parameter change message. The unit sends with n = its channel (0 with OMNI).
//   F0 43 2n 7E "LM  8A21" k m F7                request: k 'M' user memory m (1-100), 'T' program change table m (1-4 =
//                                                A-D), 'S' 20 the system settings, 'I' 20 the user scales and the tuning
//   F0 43 0n 7C 00 0D "LM  8A21" "U " 01 00 b cs F7   select bank b (1-4)
//   F0 43 0n 7E hh ll "LM  8A21" k m <data> cs F7   a dump; hh ll = the count (7 bits each) of the bytes from "LM" to
//                                                the last data byte, cs = -(their sum) & 7Fh:
//     'M' (02 34) the 149 bytes of a memory as high / low nybbles; stored, not played
//     'T' (02 0A) what program changes 1-128 play, each as two 7-bit bytes: 0 nothing, 1-80 the presets, 81-180 the user
//                 memories, 181-280 the card's
//     'S' (00 1E) 01 00, the MIDI channel of banks A-D (0 OMNI, 1-16, 17 OFF), the bank (1-4), the input mode and the
//                 memory protect (both sent only: the unit ignores them), the controls of MIDI Controller 1 and 2, the
//                 foot switch function, its first and last memory (words, as nybbles; numbers as in 'T')
//     'I' (03 3B) the tuning (A = 438 + n Hz), then six scales of 36 bytes as nybbles: twelve notes of three pitches
// The memory protect refuses 'M' only. Program change n plays what entry n of the current bank's table gives.
import { hex, unhex, word, setWord, lcdChar as plainChar, tidy, unfold, FACTOR, number, parseText, shape } from './yamaha-spx1000-common.js';

export { hex, unhex, word, setWord, tidy, unfold, FACTOR, number, parseText, shape };

export const HEADER = [0x4c, 0x4d, 0x20, 0x20, 0x38, 0x41, 0x32, 0x31]; // "LM  8A21"
export const SIZE = 149; // a memory: title 16, data 133 (byte 150, a check byte, never travels)
export const TITLE = 16;
/** Places in a memory. The data starts at 16; the unit's page tables count from there. */
export const O = { title: 0, data: 16, pre: 0x38 + 16, post: 0x53 + 16, on: 0x6e + 16, balance: 0x6f + 16, balance2: 0x71 + 16, control: [0x77 + 16, 0x7d + 16], bypass: 0x83 + 16, type: 0x84 + 16 };
export const TYPES = 38;
export const PRESETS = 80;
export const MEMORIES = 100; // user memories, and as many on a card
export const NUMBERS = PRESETS + 2 * MEMORIES; // what a program change can play
export const PROGRAMS = 128;
export const BANKS = 4;
/** The number of preset / user / card memory m, and back: {area 0-2, m}, null for 0. */
export const numberOf = (area, m) => [0, PRESETS, PRESETS + MEMORIES][area] + m;
export const placeOf = (n) => (n < 1 || n > NUMBERS ? null : n <= PRESETS ? { area: 0, m: n } : n <= PRESETS + MEMORIES ? { area: 1, m: n - PRESETS } : { area: 2, m: n - PRESETS - MEMORIES });

/** The editor's system object: the four tables of words, then the settings of the 'S' dump in its order. */
export const S = { tables: 0, channel: 1024, bank: 1028, input: 1029, protect: 1030, control: 1031, foot: 1033, range: 1034 };
export const SYS_SIZE = 1038;
/** The scales object: the tuning, then six scales: the two of MonoPit, DualPit, TripPit; note x 3 + pitch, signed. */
export const SCALE = { tune: 0, scales: 1, size: 36, count: 6 };
export const SCALES_SIZE = 1 + SCALE.count * SCALE.size;

const sum7 = (bytes) => (-bytes.reduce((a, x) => a + x, 0)) & 0x7f;
const nybbles = (d) => Array.from(d).flatMap((x) => [x >> 4, x & 15]);
const joined = (r, at, n) => Uint8Array.from({ length: n }, (_, i) => ((r[at + 2 * i] & 15) << 4) | (r[at + 2 * i + 1] & 15));
const code = (k) => k.charCodeAt(0);

/** A request ('M' 1-100, 'T' 1-4, 'S', 'I'). */
export const request = (ch, kind, n = 0x20) => [0xf0, 0x43, 0x20 | (ch & 15), 0x7e, ...HEADER, code(kind), n, 0xf7];
const message = (ch, form, kind, n, data) => {
  const body = [...HEADER, code(kind), n, ...data];
  return [0xf0, 0x43, ch & 15, form, body.length >> 7, body.length & 0x7f, ...body, sum7(body), 0xf7];
};
export const selectBank = (ch, b) => message(ch, 0x7c, 'U', 0x20, [1, 0, b]);
export const memoryDump = (ch, m, d) => message(ch, 0x7e, 'M', m, nybbles(d.subarray(0, SIZE)));
/** table: 256 bytes, a word for each program change. */
export const bankDump = (ch, b, table) => message(ch, 0x7e, 'T', b, Array.from({ length: PROGRAMS }, (_, i) => word(table, 2 * i)).flatMap((v) => [(v >> 7) & 0x7f, v & 0x7f]));
/** The settings of a system object. */
export const settingsDump = (ch, d) => message(ch, 0x7e, 'S', 0x20, [1, 0, ...d.subarray(S.channel, S.bank), d[S.bank] + 1, ...d.subarray(S.input, S.range), ...nybbles(d.subarray(S.range, SYS_SIZE))]);
export const scalesDump = (ch, d) => message(ch, 0x7e, 'I', 0x20, [d[SCALE.tune], ...nybbles(d.subarray(SCALE.scales, SCALES_SIZE))]);

const COUNT = { M: 308, T: 266, S: 30, I: 443 };
/**
 * An SPX990 message: {kind: 'memory', ch, m, data, ok} | {kind: 'bank', ch, b, table (256 bytes), ok} | {kind: 'settings',
 * ch, data (the bytes from S.channel), ok} | {kind: 'scales', ch, data, ok} | {kind: 'select', ch, b, ok} |
 * {kind: 'request', ch, what, n}; null for anything else.
 */
export function parse(r) {
  if (!r || r.length < 15 || r[0] !== 0xf0 || r[1] !== 0x43 || r[r.length - 1] !== 0xf7) return null;
  const ch = r[2] & 15, top = r[2] & 0xf0, form = r[3];
  const at = top === 0x20 ? 4 : 6;
  if ((top !== 0x20 && top !== 0) || (form !== 0x7e && (form !== 0x7c || top)) || !HEADER.every((x, i) => r[at + i] === x)) return null;
  const what = String.fromCharCode(r[at + 8]), n = r[at + 9];
  if (top === 0x20) return r.length === 15 && 'MTSI'.includes(what) ? { kind: 'request', ch, what, n } : null;
  const count = (r[4] << 7) | r[5];
  if ((form === 0x7c ? (what === 'U' ? 13 : -1) : COUNT[what]) !== count || r.length !== count + 8) return null;
  const ok = sum7(Array.from(r.slice(6, 6 + count))) === r[6 + count];
  if (what === 'U') return { kind: 'select', ch, b: r[18], ok };
  if (what === 'M') return { kind: 'memory', ch, m: n, data: joined(r, 16, SIZE), ok };
  if (what === 'T') return { kind: 'bank', ch, b: n, table: Uint8Array.from({ length: 256 }, (_, i) => { const v = (r[16 + 2 * (i >> 1)] << 7) | r[17 + 2 * (i >> 1)]; return i & 1 ? v & 255 : v >> 8; }), ok };
  if (what === 'I') { const data = new Uint8Array(SCALES_SIZE); data[SCALE.tune] = r[16]; data.set(joined(r, 17, SCALES_SIZE - 1), SCALE.scales); return { kind: 'scales', ch, data, ok }; }
  const data = new Uint8Array(SYS_SIZE - S.channel);
  data.set(r.slice(18, 22), 0); // channels
  data[S.bank - S.channel] = r[22] - 1;
  data.set(r.slice(23, 28), S.input - S.channel);
  data.set(joined(r, 28, 4), S.range - S.channel);
  return { kind: 'settings', ch, data, ok };
}
/** The check byte the unit keeps after a memory: the complement of the sum of its 133 data bytes. */
export const checkByte = (d) => (~Array.from(d.subarray(O.data, SIZE)).reduce((a, x) => a + x, 0)) & 0xff;

/** The LCD's characters. The codes below 10h are drawn by the OS: note values, whose lengths its table at E51Ah gives. */
const EXTRA = { 0x1e: '↑', 0x1f: '↓', 0xf3: '∞' };
export const lcdChar = (c) => EXTRA[c] ?? plainChar(c);
