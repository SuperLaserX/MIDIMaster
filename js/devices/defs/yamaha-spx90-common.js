// Yamaha SPX90 (V1.1, V1.2) and SPX90II (V1.1): their MIDI messages and data layouts, as their parser takes them (the SysEx
// handler: SPX90II D111h, SPX90 V1.2 D0FEh, V1.1 D0EAh; the same code in all three). Shared by the editor (yamaha-spx90.js)
// and the emulator check (tools/yamaha/spx90/).
//
// SysEx is taken when (byte 2) ^ (channel - 1) is 00h (bulk) or 20h (request); with OMNI any n is taken, with OFF nothing.
// There is no parameter change message. The unit sends with n = its channel (0 with OMNI).
//   F0 43 2n 7E "LM  8332" M m F7        request memory m (1-90)
//   F0 43 2n 7E "LM  8332" T b F7        request the program change table of bank b (1-4 = A-D)
//   F0 43 2n 7E "LM  8332" U b F7        select bank b
//   F0 43 0n 7E 00 58 "LM  8332" M m <38 bytes as high / low nybbles> <type> <bypass> cs F7      taken for 31-90; stored, not played
//   F0 43 0n 7E 01 0B "LM  8332" T b <128 memory numbers, 0 none> <channel> cs F7
// 00 58 / 01 0B: the count (7 bits each) of the bytes from "LM" to the last data byte; cs = -(their sum) & 7Fh.
//
// Two faults of all three programs, which the editor works around or tells:
//   - the receiver leaves out the last of the 38 bytes: the low byte of a ninth parameter stays as it was in the memory
//   - the channel in a table is 0 for OMNI and for 1, 15 for 16, 16 for OFF; the receiver takes 0 as channel 1, never OMNI

export const HEADER = Array.from('LM  8332', (c) => c.charCodeAt(0));
export const TITLE = 16;
export const DATA = 22; // eleven words: BALANCE, OUT LVL, nine parameters
export const SIZE = TITLE + DATA + 1; // the last byte: the type (1-30), bit 7 BYPASS. The unit adds a check byte, which never travels
export const O = { title: 0, data: TITLE, ninth: TITLE + 20, kept: TITLE + 21, type: TITLE + DATA };
export const ROM = 30; // memories 1-30 are the EPROM's
export const MEMORIES = 90;
export const PROGRAMS = 128;
export const BANK = PROGRAMS + 1; // a table: its channel byte as it travels, 128 memory numbers
export const SYS_SIZE = 4 * BANK;

const sum7 = (bytes) => (-bytes.reduce((a, x) => a + x, 0)) & 0x7f;
const code = (k) => k.charCodeAt(0);

/** A request ('M' 1-90, 'T' 1-4) or the bank select ('U' 1-4). */
export const request = (ch, kind, n) => [0xf0, 0x43, 0x20 | (ch & 15), 0x7e, ...HEADER, code(kind), n, 0xf7];
export const selectBank = (ch, b) => request(ch, 'U', b);
const dump = (ch, kind, n, data) => {
  const body = [...HEADER, code(kind), n, ...data];
  return [0xf0, 0x43, ch & 15, 0x7e, body.length >> 7, body.length & 0x7f, ...body, sum7(body), 0xf7];
};
export const memoryDump = (ch, m, d) => dump(ch, 'M', m, [...Array.from(d.subarray(0, O.type)).flatMap((x) => [x >> 4, x & 15]), d[O.type] & 0x1f, d[O.type] >> 7]);
/** table: the channel byte, then the 128 memory numbers. */
export const bankDump = (ch, b, table) => dump(ch, 'T', b, [...Array.from(table.subarray(1, BANK), (x) => x & 0x7f), table[0] & 0x7f]);

const COUNT = { M: 88, T: 139 };
/** {kind: 'memory', ch, m, data, ok} | {kind: 'bank', ch, b, table, ok} | {kind: 'request', ch, what, n}; null for anything else. */
export function parse(r) {
  if (!r || r.length < 15 || r[0] !== 0xf0 || r[1] !== 0x43 || r[3] !== 0x7e || r[r.length - 1] !== 0xf7) return null;
  const ch = r[2] & 15, top = r[2] & 0xf0, at = top === 0x20 ? 4 : 6;
  if ((top !== 0x20 && top !== 0) || !HEADER.every((x, i) => r[at + i] === x)) return null;
  const what = String.fromCharCode(r[at + 8]), n = r[at + 9];
  if (top === 0x20) return r.length === 15 && 'MTU'.includes(what) ? { kind: 'request', ch, what, n } : null;
  const count = (r[4] << 7) | r[5];
  if (COUNT[what] !== count || r.length !== count + 8) return null;
  const ok = sum7(Array.from(r.slice(6, 6 + count))) === r[6 + count];
  if (what === 'T') return { kind: 'bank', ch, b: n, table: Uint8Array.from([r[144], ...r.slice(16, 144)]), ok };
  const data = Uint8Array.from({ length: SIZE }, (_, i) => ((r[16 + 2 * i] & 15) << 4) | (r[17 + 2 * i] & 15));
  data[O.type] = (r[92] & 0x1f) | (r[93] ? 0x80 : 0);
  return { kind: 'memory', ch, m: n, data, ok };
}

/** The check byte the unit keeps after a memory. */
export const checkByte = (d) => (~Array.from(d.subarray(O.data, SIZE)).reduce((a, x) => a + x, 0)) & 0xff;
