// Yamaha DEQ7 (digital equalizer, firmware v1.6 '8907'): its MIDI messages and memory layout, as its parser takes them
// (BF4Ah; the SysEx handler C0CCh). Shared by the editor (yamaha-deq7.js), the generator of yamaha-deq7-fw.js and the
// emulator check (tools/yamaha/deq7/).
//
// SysEx is taken when ((byte 2) ^ channel) & mask is 00h (bulk), 10h (parameter change) or 20h (request): with the
// MIDI CONTROL CHANNEL at OMNI (the default) any n, else n must be the channel - 1. The unit sends with n = its channel.
//   F0 43 1n g p vh vl F7                         parameter change: g 0 = L DELAY, R DELAY, L OUT LEVEL, R OUT LEVEL
//                                                 (p 0-3); g 1 = EQ parameter p (0-41) of the memory's type. The value
//                                                 is vh << 4 | vl (8 bits, two's complement for dB). Ignored with
//                                                 PROTECT on or a utility page shown. The unit sends the same on a
//                                                 panel edit.
//   F0 43 2n 7E "LM  8356" M m F7                 request memory m (1-90): the unit answers with its memory dump
//   F0 43 2n 7E "LM  8356" T b F7                 request bank b (1-4 = A-D): the unit answers with its bank dump
//   F0 43 2n 7E "LM  8356" U b F7                 select bank b (1-4) for program changes
//   F0 43 0n 7E 01 08 "LM  8356" M m <126> cs F7  memory m (31-90 taken): bytes 0-61 as high / low nibbles, then the
//                                                 type (byte 62 bits 0-4) and EQ BYPASS (bit 7) as two bytes; the unit
//                                                 writes it into memory m and recalls it
//   F0 43 0n 7E 01 0A "LM  8356" T b <128> cs F7  bank b: the memory (0-90, 0 none) of each program change 1-128
//   cs = (-(sum of the counted bytes)) & 7Fh, the count (01 08 = 136, 01 0A = 138) in two 7-bit bytes.
// The unit sends its memory dump when a memory is recalled from its panel. Program change n recalls the memory of
// entry n in the current bank's table (none for 0). Control change 4 is the foot controller (dynamic types).

export const HEADER = [0x4c, 0x4d, 0x20, 0x20, 0x38, 0x33, 0x35, 0x36]; // "LM  8356"
export const SIZE = 63; // memory bytes 0-62 (byte 63, a check byte, never travels)
export const O = { title: 0, lDelay: 16, rDelay: 17, lOut: 18, rOut: 19, eq: 20, type: 62 };
export const TITLE = 16;
export const MEMORIES = 90;
export const ROM = 30; // memories 1-30 are the EPROM's
export const BYPASS = 0x80;

const M = 0x4d;
const T = 0x54;
const U = 0x55;
const sum7 = (bytes) => (-bytes.reduce((a, x) => a + x, 0)) & 0x7f;

/** Parameter change: group g (0 delays / out levels, 1 EQ), parameter p, value v (-128..255). */
export const param = (ch, g, p, v) => [0xf0, 0x43, 0x10 | (ch & 15), g, p, (v & 0xff) >> 4, v & 15, 0xf7];
/** A request ('M' memory 1-90, 'T' bank 1-4) or the bank select ('U' 1-4). */
export const request = (ch, kind, n) => [0xf0, 0x43, 0x20 | (ch & 15), 0x7e, ...HEADER, kind.charCodeAt(0), n, 0xf7];
export const requestMemory = (ch, m) => request(ch, 'M', m);
export const requestBank = (ch, b) => request(ch, 'T', b);
export const selectBank = (ch, b) => request(ch, 'U', b);

/** The memory dump of memory m (1-90) holding `d` (63 bytes). */
export function memoryDump(ch, m, d) {
  const body = [...HEADER, M, m];
  for (let i = 0; i < 62; i++) body.push(d[i] >> 4, d[i] & 15);
  body.push(d[62] & 0x1f, d[62] & BYPASS ? 1 : 0);
  return [0xf0, 0x43, ch & 15, 0x7e, 0x01, 0x08, ...body, sum7(body), 0xf7];
}
/** The bank dump of bank b (1-4): the memory of each program change 1-128 (0 none). */
export function bankDump(ch, b, table) {
  const body = [...HEADER, T, b, ...Array.from({ length: 128 }, (_, i) => table[i] & 0x7f)];
  return [0xf0, 0x43, ch & 15, 0x7e, 0x01, 0x0a, ...body, sum7(body), 0xf7];
}

const hasHeader = (r, at) => HEADER.every((x, i) => r[at + i] === x);
/**
 * A DEQ7 message: {kind: 'param', ch, g, p, v (0-255)} | {kind: 'memory', ch, m, data, ok} | {kind: 'bank', ch, b,
 * table, ok} | {kind: 'request', ch, what: 'M' | 'T' | 'U', n}; null for anything else.
 */
export function parse(raw) {
  const r = raw;
  if (!r || r.length < 8 || r[0] !== 0xf0 || r[1] !== 0x43 || r[r.length - 1] !== 0xf7) return null;
  const kind = r[2] & 0xf0;
  const ch = r[2] & 15;
  if (kind === 0x10 && r.length === 8 && r[3] <= 1) return { kind: 'param', ch, g: r[3], p: r[4], v: ((r[5] & 15) << 4) | (r[6] & 15) };
  if (r[3] !== 0x7e) return null;
  if (kind === 0x20 && r.length === 15 && hasHeader(r, 4)) {
    const what = String.fromCharCode(r[12]);
    return 'MTU'.includes(what) ? { kind: 'request', ch, what, n: r[13] } : null;
  }
  if (kind !== 0x00 || !hasHeader(r, 6)) return null;
  const count = (r[4] << 7) | r[5];
  const body = Array.from(r.subarray ? r.subarray(6, 6 + count) : r.slice(6, 6 + count));
  const ok = r.length === 6 + count + 2 && sum7(body) === r[6 + count];
  if (r[14] === M && count === 136 && r.length === 144) {
    const data = new Uint8Array(SIZE);
    for (let i = 0; i < 62; i++) data[i] = ((r[16 + 2 * i] & 15) << 4) | (r[17 + 2 * i] & 15);
    data[62] = (r[140] & 0x1f) | (r[141] & 1 ? BYPASS : 0);
    return { kind: 'memory', ch, m: r[15], data, ok };
  }
  if (r[14] === T && count === 138 && r.length === 146) return { kind: 'bank', ch, b: r[15], table: Uint8Array.from(r.slice(16, 144)), ok };
  return null;
}

/** The check byte the unit keeps after a memory (byte 63): the complement of the sum of bytes 16-62. */
export const checkByte = (d) => (~Array.from(d.subarray(16, 63)).reduce((a, x) => a + x, 0)) & 0xff;

export const hex = (d) => Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');
export const unhex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
