// Korg Prophecy: SysEx messages and records, from its own program (OS 2.0; docs/devices/korg-prophecy.md).
//
// F0 42 3n 41 <function> ... F7, n the Global Channel. Dumps are 7-bit packed: one byte with the top bits of the seven behind it.

export const MODEL_ID = 0x41;
export const FN = {
  editReq: 0x10, programReq: 0x1c, globalReq: 0x0e, patternReq: 0x34, allReq: 0x0f, modeReq: 0x12,
  edit: 0x40, program: 0x4c, global: 0x51, pattern: 0x69, all: 0x50, mode: 0x42,
  store: 0x11, change: 0x41, written: 0x21, writeError: 0x22, ok: 0x23, error: 0x24, format: 0x26,
};
export const SIZE = { program: 535, global: 574, pattern: 128 };
export const COUNT = { banks: 2, programs: 64, patterns: 10 };
export const BANKS = ['A', 'B'];
/** Bytes between the function and the packed data. */
const HEAD = { [FN.edit]: 1, [FN.program]: 3, [FN.global]: 1, [FN.pattern]: 2, [FN.all]: 2 };
const EDIT_HEAD = 1; // the byte after 40: always 1
const ALL_PATTERNS = 0x10, BANK = 0x10, BOTH = 0x20;

export const frame = (ch, fn, ...bytes) => Uint8Array.from([0xf0, 0x42, 0x30 | (ch & 15), MODEL_ID, fn, ...bytes, 0xf7]);
export function pack(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 7) { const p = d.slice(i, i + 7); let top = 0; p.forEach((v, k) => { top |= (v >> 7) << k; }); out.push(top, ...Array.from(p, (v) => v & 127)); }
  return out;
}
export function unpack(b) {
  const out = [];
  for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) out.push(b[i + k] | (((b[i] >> (k - 1)) & 1) << 7));
  return Uint8Array.from(out);
}
const dump = (ch, fn, head, d) => { const p = pack(d), out = new Uint8Array(5 + head.length + p.length + 1); out.set([0xf0, 0x42, 0x30 | (ch & 15), MODEL_ID, fn, ...head]); out.set(p, 5 + head.length); out[out.length - 1] = 0xf7; return out; };
export const slices = (d, size) => Array.from({ length: Math.floor(d.length / size) }, (_, i) => d.slice(size * i, size * (i + 1)));
export const join = (a) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of a) { out.set(x, at); at += x.length; } return out; };

/** Messages. A change: group 0 global, 1 program, 2 pattern; the number of the setting; its byte. */
export const M = {
  req: (ch, fn, ...b) => frame(ch, fn, ...b),
  editReq: (ch) => frame(ch, FN.editReq, 0), programReq: (ch, b, n) => frame(ch, FN.programReq, b, n, 0), bankReq: (ch, b) => frame(ch, FN.programReq, BANK | b, 0, 0),
  globalReq: (ch) => frame(ch, FN.globalReq, 0), patternReq: (ch, n) => frame(ch, FN.patternReq, n, 0), patternsReq: (ch) => frame(ch, FN.patternReq, ALL_PATTERNS, 0), allReq: (ch) => frame(ch, FN.allReq, 0),
  change: (ch, group, no, v) => frame(ch, FN.change, group, no & 127, no >> 7, v & 127, (v >> 7) & 1),
  edit: (ch, d) => dump(ch, FN.edit, [EDIT_HEAD], d), store: (ch, b, n) => frame(ch, FN.store, b, n),
  program: (ch, b, n, d) => dump(ch, FN.program, [b, n, 0], d), bank: (ch, b, recs) => dump(ch, FN.program, [BANK | b, 0, 0], join(recs)),
  global: (ch, d) => dump(ch, FN.global, [0], d), pattern: (ch, n, d) => dump(ch, FN.pattern, [n, 0], d), patterns: (ch, recs) => dump(ch, FN.pattern, [ALL_PATTERNS, 0], join(recs)),
  all: (ch, { global, programs, patterns }) => dump(ch, FN.all, [0, 0], join([global, ...programs, ...patterns])),
};

/**
 * null for a message of another device, else { ch, fn } with
 *   a change: group, no, value (a byte)      a dump: data and what it holds: programs [{ bank, n, d }], patterns [{ n, d }], global
 * good: false for a dump of another length.
 */
export function parse(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 0x42 || (raw[2] & 0xf0) !== 0x30 || raw[3] !== MODEL_ID || raw.length < 6 || raw[raw.length - 1] !== 0xf7) return null;
  const m = { ch: raw[2] & 15, fn: raw[4] };
  if (m.fn === FN.change) {
    if (raw.length !== 11) return m;
    m.group = raw[5]; m.no = raw[6] | (raw[7] << 7);
    m.value = (raw[8] | (raw[9] << 7)) & 255;
    return m;
  }
  const n = HEAD[m.fn];
  if (n === undefined) { m.head = [...raw.slice(5, -1)]; return m; }
  m.head = [...raw.slice(5, 5 + n)];
  m.data = unpack(raw.slice(5 + n, -1));
  const [a, b] = m.head, P = SIZE.program, bank = (at, from, count) => slices(m.data.slice(at, at + P * count), P).map((d, i) => ({ bank: from + (i >> 6), n: i & 63, d }));
  const size = { [FN.edit]: P, [FN.global]: SIZE.global, [FN.pattern]: SIZE.pattern * (a & ALL_PATTERNS ? 10 : 1), [FN.program]: P * (a & BOTH ? 128 : a & BANK ? 64 : 1), [FN.all]: SIZE.global + 128 * P + 10 * SIZE.pattern }[m.fn];
  m.good = m.data.length === size;
  if (!m.good) return m;
  if (m.fn === FN.program) m.programs = a & (BANK | BOTH) ? bank(0, a & BOTH ? 0 : a & 1, a & BOTH ? 128 : 64) : [{ bank: a & 1, n: b & 63, d: m.data }];
  if (m.fn === FN.edit) m.program = m.data;
  if (m.fn === FN.global) m.global = m.data;
  if (m.fn === FN.pattern) m.patterns = slices(m.data, SIZE.pattern).map((d, i) => ({ n: a & ALL_PATTERNS ? i : a, d }));
  if (m.fn === FN.all) { m.global = m.data.slice(0, SIZE.global); m.programs = bank(SIZE.global, 0, 128); m.patterns = slices(m.data.slice(SIZE.global + 128 * P), SIZE.pattern).map((d, n) => ({ n, d })); }
  return m;
}
export const identity = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x42 && raw[6] === MODEL_ID;

export const text = (d, at = 0, n = 16) => String.fromCharCode(...d.slice(at, at + n)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export const putText = (d, s, at = 0, n = 16) => { for (let i = 0; i < n; i++) { const c = String(s).charCodeAt(i); d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; };
