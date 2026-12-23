// Yamaha REV5 (digital reverberator, OS V1.0 '8706'): its MIDI messages and data layouts, as its parser takes them (the
// SysEx handler F997h). Shared by the editor (yamaha-rev5.js), the generator of yamaha-rev5-fw.js and the emulator check
// (tools/yamaha/rev5/).
//
// SysEx is taken when ((byte 2) ^ (channel - 1)) & 7Fh is 00h (bulk) or 20h (request); with the channel at OMNI any n is
// taken, with OFF nothing. There is no parameter change message. The unit sends with n = its channel (0 with OMNI).
//   F0 43 2n 7E "LM  8345" k m F7                request: k 'M' memory m (1-99), 'T' program change table m (1-4 = A-D)
//   F0 43 2n 7E "LM  8345" U b F7                select bank b (1-4)
//   F0 43 0n 7E hh ll "LM  8345" k m <data> cs F7   a dump; hh ll = the count (7 bits each) of the bytes from "LM" to
//                                                the last data byte, cs = -(their sum) & 7Fh:
//     'M' (01 72) the 115 bytes of a memory as high / low nybbles, then two 00h; taken for 31-90, stored, not played
//     'T' (01 0A) the memory (0-99, 0 none) of program change 1-128
// Program change n plays the memory entry n of the selected bank's table gives.
import { hex, unhex, word, setWord, lcdChar, tidy, unfold, FACTOR, number, parseText, shape } from './yamaha-spx1000-common.js';

export { hex, unhex, word, setWord, lcdChar, tidy, unfold, FACTOR, number, parseText, shape };

export const HEADER = [0x4c, 0x4d, 0x20, 0x20, 0x38, 0x33, 0x34, 0x35]; // "LM  8345"
export const SIZE = 115; // a memory: title 16, 48 words, 3 bytes (byte 116, a check byte, never travels)
export const O = { title: 0, data: 16, keys: 112, eqOn: 113, type: 114 };
export const TITLE = 16;
export const MEMORIES = 99;
export const USER = [31, 90]; // the memories that can be written; 1-30 and 91-99 are the EPROM's
export const TYPES = 39; // one for each EPROM memory
export const PROGRAMS = 128;
export const BANKS = 4;
export const SYS_SIZE = PROGRAMS * BANKS; // the editor's system object: the four tables

export const isUser = (m) => m >= USER[0] && m <= USER[1];
/** The memory of program type t (its settings from the factory), and back (0: a user memory). */
export const memoryOfType = (t) => (t <= 30 ? t : t + 60);
export const typeOfMemory = (m) => (m >= 1 && m <= 30 ? m : m >= 91 && m <= MEMORIES ? m - 60 : 0);

const sum7 = (bytes) => (-bytes.reduce((a, x) => a + x, 0)) & 0x7f;
const code = (k) => k.charCodeAt(0);
/** A request ('M' 1-99, 'T' 1-4) or the bank select ('U' 1-4). */
export const request = (ch, kind, n) => [0xf0, 0x43, 0x20 | (ch & 15), 0x7e, ...HEADER, code(kind), n, 0xf7];
export const selectBank = (ch, b) => request(ch, 'U', b);
const dump = (ch, kind, n, data) => {
  const body = [...HEADER, code(kind), n, ...data];
  return [0xf0, 0x43, ch & 15, 0x7e, body.length >> 7, body.length & 0x7f, ...body, sum7(body), 0xf7];
};
export const memoryDump = (ch, m, d) => dump(ch, 'M', m, [...Array.from(d.subarray(0, SIZE)).flatMap((x) => [x >> 4, x & 15]), 0, 0]);
export const bankDump = (ch, b, table) => dump(ch, 'T', b, Array.from({ length: PROGRAMS }, (_, i) => table[i] & 0x7f));

const COUNT = { M: 242, T: 138 };
/** A REV5 message: {kind: 'memory', ch, m, data, ok} | {kind: 'bank', ch, b, table, ok} | {kind: 'request', ch, what, n};
 *  null for anything else. */
export function parse(r) {
  if (!r || r.length < 15 || r[0] !== 0xf0 || r[1] !== 0x43 || r[3] !== 0x7e || r[r.length - 1] !== 0xf7) return null;
  const ch = r[2] & 15, top = r[2] & 0xf0;
  const at = top === 0x20 ? 4 : 6;
  if ((top !== 0x20 && top !== 0) || !HEADER.every((x, i) => r[at + i] === x)) return null;
  const what = String.fromCharCode(r[at + 8]), n = r[at + 9];
  if (top === 0x20) return r.length === 15 && 'MTU'.includes(what) ? { kind: 'request', ch, what, n } : null;
  const count = (r[4] << 7) | r[5];
  if (COUNT[what] !== count || r.length !== count + 8) return null;
  const ok = sum7(Array.from(r.slice(6, 6 + count))) === r[6 + count];
  if (what === 'M') return { kind: 'memory', ch, m: n, data: Uint8Array.from({ length: SIZE }, (_, i) => ((r[16 + 2 * i] & 15) << 4) | (r[17 + 2 * i] & 15)), ok };
  return { kind: 'bank', ch, b: n, table: Uint8Array.from(r.slice(16, 144)), ok };
}
/** The check byte the unit keeps after a memory: the complement of the sum of its 99 data bytes. */
export const checkByte = (d) => (~Array.from(d.subarray(O.data, SIZE)).reduce((a, x) => a + x, 0)) & 0xff;
