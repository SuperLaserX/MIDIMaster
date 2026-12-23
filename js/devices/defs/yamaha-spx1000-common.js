// Yamaha SPX1000 (effects unit, OS V1.1 '8908'): its MIDI messages and data layouts, as its parser takes them (the SysEx
// handler D90Fh). Shared by the editor (yamaha-spx1000.js), the generator of yamaha-spx1000-fw.js and the emulator check
// (tools/yamaha/spx1000/).
//
// SysEx is taken when ((byte 2) ^ (channel - 1)) & 7Fh is 00h (bulk) or 20h (request); with the channel at OMNI any n is
// taken, with OFF nothing. There is no parameter change message. The unit sends with n = its channel (0 with OMNI).
//   F0 43 2n 7E "LM  8378" k m F7                request: k 'M' memory m (1-99), 'T' bank m (1-4 = A-D), 'E' user early
//                                                reflections m (1-4), 'S' 20 the system settings
//   F0 43 2n 7E "LM  8378" U b F7                select bank b (1-4)
//   F0 43 0n 7E hh ll "LM  8378" k m <data> cs F7   a dump; hh ll = the count (7 bits each) of the bytes from "LM" to
//                                                the last data byte, cs = -(their sum) & 7Fh:
//     'M' (02 0A) the 128 bytes of a memory as high / low nybbles; taken for 41-99, stored, not played
//     'T' (01 0A) the memory (0-99, 0 none) of program change 1-128
//     'E' (01 6E) 19 reflections of 6 bytes as nybbles: delay (0.1 ms), level (%), pan, each a word
//     'S' (00 1C) 01 00, the MIDI channel of banks A-D (0 OMNI, 1-16, 17 OFF), the bank (1-4), the controls of ASS1 and
//                 ASS2 (0 OFF, 1-121 = control 0-120), the foot switch's first and last memory, the digital input /
//                 output, clock and input settings (complemented), DIGITAL IN ATT. (a word in dB, as nybbles)
// The unit takes no dump with MEMORY PROTECT on. Program change n plays the memory entry n of the current bank gives.

export const HEADER = [0x4c, 0x4d, 0x20, 0x20, 0x38, 0x33, 0x37, 0x38]; // "LM  8378"
export const SIZE = 128; // a memory: title 16, data 112 (byte 129, a check byte, never travels)
export const O = { title: 0, data: 16, bypass: 126, type: 127 };
export const TITLE = 16;
export const MEMORIES = 99;
export const ROM = 40; // memories 1-40 are the EPROM's
export const DATA = 112;
export const ER = { taps: 19, size: 114, patterns: 4 };
export const PROGRAMS = 128;
/** The editor's system object: the four tables, then the settings of the 'S' dump in its order. */
export const S = { tables: 0, channel: 512, bank: 516, assign: 517, range: 519, ad: 521, clock: 522, input: 523, att: 524 };
export const SYS_SIZE = 526;

const sum7 = (bytes) => (-bytes.reduce((a, x) => a + x, 0)) & 0x7f;
const nybbles = (d) => Array.from(d).flatMap((x) => [x >> 4, x & 15]);
const joined = (r, at, n) => Uint8Array.from({ length: n }, (_, i) => ((r[at + 2 * i] & 15) << 4) | (r[at + 2 * i + 1] & 15));
const code = (k) => k.charCodeAt(0);

/** A request ('M' 1-99, 'T' 1-4, 'E' 1-4, 'S') or the bank select ('U' 1-4). */
export const request = (ch, kind, n = 0x20) => [0xf0, 0x43, 0x20 | (ch & 15), 0x7e, ...HEADER, code(kind), n, 0xf7];
export const selectBank = (ch, b) => request(ch, 'U', b);
const dump = (ch, kind, n, data) => {
  const body = [...HEADER, code(kind), n, ...data];
  return [0xf0, 0x43, ch & 15, 0x7e, body.length >> 7, body.length & 0x7f, ...body, sum7(body), 0xf7];
};
export const memoryDump = (ch, m, d) => dump(ch, 'M', m, nybbles(d.subarray(0, SIZE)));
export const bankDump = (ch, b, table) => dump(ch, 'T', b, Array.from({ length: PROGRAMS }, (_, i) => table[i] & 0x7f));
export const erDump = (ch, n, d) => dump(ch, 'E', n, nybbles(d.subarray(0, ER.size)));
/** The settings of a system object (its bytes from S.channel). */
export const settingsDump = (ch, d) => dump(ch, 'S', 0x20, [1, 0, ...d.subarray(S.channel, S.bank), d[S.bank] + 1, ...d.subarray(S.assign, S.att), ...nybbles(d.subarray(S.att, S.att + 2))]);

const COUNT = { M: 266, T: 138, E: 238, S: 28 };
/**
 * An SPX1000 message: {kind: 'memory', ch, m, data, ok} | {kind: 'bank', ch, b, table, ok} | {kind: 'er', ch, n, data, ok}
 * | {kind: 'settings', ch, data (the bytes from S.channel), ok} | {kind: 'request', ch, what, n}; null for anything else.
 */
export function parse(r) {
  if (!r || r.length < 15 || r[0] !== 0xf0 || r[1] !== 0x43 || r[3] !== 0x7e || r[r.length - 1] !== 0xf7) return null;
  const ch = r[2] & 15, top = r[2] & 0xf0;
  const at = top === 0x20 ? 4 : 6;
  if ((top !== 0x20 && top !== 0) || !HEADER.every((x, i) => r[at + i] === x)) return null;
  const what = String.fromCharCode(r[at + 8]), n = r[at + 9];
  if (top === 0x20) return r.length === 15 && 'MTESU'.includes(what) ? { kind: 'request', ch, what, n } : null;
  const count = (r[4] << 7) | r[5];
  if (COUNT[what] !== count || r.length !== count + 8) return null;
  const ok = sum7(Array.from(r.slice(6, 6 + count))) === r[6 + count];
  if (what === 'M') return { kind: 'memory', ch, m: n, data: joined(r, 16, SIZE), ok };
  if (what === 'T') return { kind: 'bank', ch, b: n, table: Uint8Array.from(r.slice(16, 144)), ok };
  if (what === 'E') return { kind: 'er', ch, n, data: joined(r, 16, ER.size), ok };
  const data = new Uint8Array(SYS_SIZE - S.channel);
  data.set(r.slice(18, 22), 0); // channels
  data[S.bank - S.channel] = r[22] - 1;
  data.set(r.slice(23, 30), S.assign - S.channel);
  data.set(joined(r, 30, 2), S.att - S.channel);
  return { kind: 'settings', ch, data, ok };
}

/** The check byte the unit keeps after a memory: the complement of the sum of its 112 data bytes. */
export const checkByte = (d) => (~Array.from(d.subarray(O.data, SIZE)).reduce((a, x) => a + x, 0)) & 0xff;

/** A word (big endian), signed when asked. */
export const word = (d, o, signed = false) => { const v = (d[o] << 8) | d[o + 1]; return signed && v > 32767 ? v - 65536 : v; };
export const setWord = (d, o, v) => { d[o] = (v >> 8) & 255; d[o + 1] = v & 255; };

/** The LCD's character for code c (HD44780, the A00 set). */
export function lcdChar(c) {
  if (c === 0x5c) return '¥';
  if (c === 0x7e) return '→';
  if (c === 0x7f) return '←';
  if (c >= 0xa1 && c <= 0xdf) return String.fromCharCode(0xff61 + c - 0xa1);
  if (c === 0xe1) return 'ä';
  if (c === 0xef) return 'ö';
  if (c === 0xf5) return 'ü';
  return c >= 0x20 && c < 0x7e ? String.fromCharCode(c) : ' ';
}
export const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Reads a folded text table (dppro_fit.mjs writes them): runs [first value, text] or [first value, before, first number,
 *  step, decimals, plus sign, after]. */
export function unfold(table, v) {
  let r = table[0];
  for (const x of table) { if (x[0] > v) break; r = x; }
  if (r.length === 2) return r[1];
  const n = r[2] + r[3] * (v - r[0]);
  const s = String(Math.abs(n)).padStart(r[4] + 1, '0');
  return `${r[1]}${n < 0 ? '-' : r[5] ? '+' : ''}${r[4] ? `${s.slice(0, -r[4])}.${s.slice(-r[4])}` : s}${r[6]}`;
}

export const hex = (d) => Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');
export const unhex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));

// ------------------------------------------------------------------ values as texts (shared with the REV5)
export const FACTOR = { hz: 1, khz: 1000, ms: 1e-3, s: 1 };
export const number = (t) => { const m = /^([+-]?\d+(?:\.\d+)?|[+-]?\.\d+)\s*([a-z%]*)/i.exec(String(t).trim()); return m ? { n: parseFloat(m[1]), unit: m[2].toLowerCase() } : null; };
/** The value whose text is nearest to a typed one ("250ms", "1.2 kHz", "THRU"), or null. */
export function parseText(textOf, min, max, typed) {
  const flat = (s) => String(s).toLowerCase().replace(/\s+/g, '').replace(/^\+/, '');
  const want = flat(typed), t = number(typed), scale = (x) => x.n * (FACTOR[x.unit] ?? 1);
  let best = null, off = Infinity;
  for (let v = min; v <= max; v++) {
    const s = textOf(v);
    if (flat(s) === want) return v;
    const x = t && number(s);
    if (!x) continue;
    const e = Math.abs(scale(x) - (t.unit ? scale(t) : scale({ n: t.n, unit: x.unit })));
    if (e < off) { best = v; off = e; }
  }
  return best;
}
/** The controls of a value: a list for names and switches, else a knob that shows and takes the unit's texts. */
export function shape(textOf, min, max) {
  const n = max - min + 1, out = { min, max };
  const texts = n <= 64 ? Array.from({ length: n }, (_, i) => textOf(min + i)) : null;
  const plain = (t) => /^[+-]?\d+(\.\d+)?\s*[a-z%]*$/i.test(t);
  if (texts?.join() === 'Off,On' || texts?.join() === 'OFF,ON') return { options: texts.map((t, i) => [min + i, t]), control: 'switch' };
  if (texts && (n <= 4 || !texts.some(plain))) return { options: texts.map((t, i) => [min + i, t]), control: 'list' };
  if (texts && texts.length > 40 && texts.filter((t) => !plain(t)).length > 40) return { options: texts.map((t, i) => [min + i, t]), control: 'list' };
  return { ...out, format: textOf, parse: (t) => parseText(textOf, min, max, t), control: 'knob', knobScale: 'raw' };
}
