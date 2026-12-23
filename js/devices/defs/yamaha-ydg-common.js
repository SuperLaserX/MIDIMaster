// Yamaha YDG2030 (graphic EQ) and YDP2006 (parametric EQ): the MIDI messages and data layouts of their common OS (V1.1),
// as its parser takes them (38EDFh). Shared by the two editors (yamaha-ydg.js), the generator of yamaha-ydg-fw.js and the
// emulator check (tools/yamaha/ydg/).
//
// SysEx is taken when ((byte 2) ^ (channel - 1)) & 0Fh is 0, on any channel with OMNI; nothing with SOFTWARE PROTECT ON or a
// UTILITY page shown. id = "LM  8A31" (YDG2030) or "LM  8A32" (YDP2006).
//   F0 43 1n 1E mm sl ph pl 00 v3 v2 v1 v0 F7    parameter change, live: mm 1 YDG2030, 2 YDP2006; s the mode, l 1 for both
//                                                channels at once; p 0-36h left, 37h-6Dh right, 6Eh the BYPASS key (bit 7,
//                                                over the mode); v 16 bits in nybbles. Refused when s is not the mode the unit is in
//                                                The panel sends an edit of the selected filter or band as p 70h-81h with its
//                                                number (1-12) in the byte before v: see plain()
//   F0 43 2n 7E id k m F7                        request: k 'M' memory m (1-40), 'T' bank m (1-4 = A-D), 'S' 20 the settings
//   F0 43 2n 7E id U b 00 x 6 F7                 program changes use bank b (1-4); the OS wants these 19 bytes
//   F0 43 0n 7E hh ll id k m <data> cs F7        a dump; hh ll the count from "LM" to the last data byte, cs = -(their sum) & 7Fh
//     'M' (02 0C) the 129 bytes of a memory as high / low nybbles; stored, not played
//     'T' (01 0A) the memory (0 none, 1-40) of program change 1-128
//     'S' (00 1D) 01 00 and the 17 bytes of S.channel ... below; the unit keeps its own Y-485 address (three of them)

export const MODELS = { ydg2030: { code: 1, name: 'YDG2030', header: [...'LM  8A31'].map((c) => c.charCodeAt(0)) }, ydp2006: { code: 2, name: 'YDP2006', header: [...'LM  8A32'].map((c) => c.charCodeAt(0)) } };
export const SIZE = 129, TITLE = 16, SIDE = 56, MEMORIES = 40, PROGRAMS = 128;
export const O = { title: 0, left: 16, right: 72, mode: 128 };
export const BYPASS = 0x80, P_BYPASS = 0x6e, P_RIGHT = 0x37;
/** Parameters of one side (p) and where the 56 bytes hold them. */
export const P = { delay: 0, delayOn: 1, att: 2, eq: 7, hpf: 0x25, hpfOn: 0x27, notch: 0x28, lpf: 0x34, lpfOn: 0x36 };
export const at = (p) => (p ? p + 1 : 0);
/** The editor's system object: the four tables, then the settings in the order of the 'S' dump. */
export const S = { tables: 0, channel: 512, bank: 516, input: 517, emphasis: 520, delayUnit: 521, group: 522, device: 523, localGroup: 524, localDevice: 525, rate: 526, protect: 527, commIo: 528 };
export const SYS_SIZE = 529;

const sum7 = (bytes) => (-bytes.reduce((a, x) => a + x, 0)) & 0x7f;
const code = (k) => k.charCodeAt(0);
const nybbles = (d) => Array.from(d).flatMap((x) => [x >> 4, x & 15]);
export const unhex = (s) => Uint8Array.from(s.match(/../g) || [], (x) => parseInt(x, 16));
export const hex = (d) => Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');

export const request = (model, ch, kind, n = 0x20) => [0xf0, 0x43, 0x20 | (ch & 15), 0x7e, ...MODELS[model].header, code(kind), n, 0xf7];
export const selectBank = (model, ch, b) => [0xf0, 0x43, 0x20 | (ch & 15), 0x7e, ...MODELS[model].header, code('U'), b, 0, 0, 0, 0, 0, 0, 0xf7];
export const param = (model, ch, mode, p, v, both = false) => [0xf0, 0x43, 0x10 | (ch & 15), 0x1e, MODELS[model].code, ((mode & 7) << 4) | (both ? 1 : 0), p >> 4, p & 15, 0, (v >> 12) & 15, (v >> 8) & 15, (v >> 4) & 15, v & 15, 0xf7];
const dump = (model, ch, kind, n, data) => {
  const body = [...MODELS[model].header, code(kind), n, ...data];
  return [0xf0, 0x43, ch & 15, 0x7e, body.length >> 7, body.length & 0x7f, ...body, sum7(body), 0xf7];
};
export const memoryDump = (model, ch, m, d) => dump(model, ch, 'M', m, nybbles(d.subarray(0, SIZE)));
export const bankDump = (model, ch, b, table) => dump(model, ch, 'T', b, Array.from(table.subarray(0, PROGRAMS)));
/** The settings of a system object (bank as 1-4). */
export const settingsDump = (model, ch, d) => dump(model, ch, 'S', 0x20, [1, 0, ...d.subarray(S.channel, S.bank), d[S.bank] + 1, ...d.subarray(S.input, SYS_SIZE)]);

// the parameters of the selected filter (NOT1-4, HPF, LPF; right NOT1-4 as 7-10 in the Mono modes) and band, as offsets from
// NOT1 and band 1: the first of each group only selects
const PICKED = { 0x70: [0, 'filter'], 0x74: [0, 'band'], 0x79: [P_RIGHT, 'filter'], 0x7d: [P_RIGHT, 'band'] };
/** The parameter 0-6Eh a message sets: p 70h-81h mean item i's; null when it only moves the panel's cursor. */
export function plain(p, i) {
  if (p < 0x70) return p;
  const start = [0x7d, 0x79, 0x74, 0x70].find((x) => p >= x), [side0, what] = PICKED[start], k = p - start - 1;
  if (k < 0 || i < 1) return null;
  const right = i > 6, n = right ? i - 7 : i - 1, side = right ? P_RIGHT : side0;
  if (what === 'band') return p <= 0x81 && k < 4 ? side + P.eq + 4 * n + k : null;
  if (n < 4) return side + P.notch + 3 * n + k;
  const [f, on] = n === 4 ? [P.hpf, P.hpfOn] : [P.lpf, P.lpfOn];
  return k === 0 ? side + f : k === 2 ? side + on : null;
}

const COUNT = { M: 268, T: 138, S: 29 };
/**
 * A message of either unit, `model` naming which: {kind: 'param', ch, mode, both, p (null: only a cursor on the panel), v (16 bits; the unit sends
 * a gain below 0 dB as its byte 80h-FFh: see valueOf() in yamaha-ydg.js)} | {kind: 'memory', ch, m, data, ok} |
 * {kind: 'bank', ch, b, table, ok} | {kind: 'settings', ch, data (the bytes from S.channel), ok} | {kind: 'select', ch, b} |
 * {kind: 'request', ch, what, n}; null for anything else.
 */
export function parse(r) {
  if (!r || r.length < 14 || r[0] !== 0xf0 || r[1] !== 0x43 || r[r.length - 1] !== 0xf7) return null;
  const ch = r[2] & 15, top = r[2] & 0xf0;
  if (top === 0x10) {
    if (r[3] !== 0x1e || r.length !== 14) return null;
    const model = Object.keys(MODELS).find((k) => MODELS[k].code === r[4]);
    return model ? { kind: 'param', model, ch, mode: r[5] >> 4, both: (r[5] & 1) === 1, p: plain((r[6] << 4) | r[7], r[8]), v: (((r[9] << 12) | (r[10] << 8) | (r[11] << 4) | r[12]) << 16) >> 16 } : null;
  }
  if (r[3] !== 0x7e || (top !== 0 && top !== 0x20)) return null;
  const from = top ? 4 : 6, model = Object.keys(MODELS).find((k) => MODELS[k].header.every((x, i) => r[from + i] === x));
  if (!model) return null;
  const what = String.fromCharCode(r[from + 8]), n = r[from + 9];
  if (top) {
    if (what === 'U') return r.length === 21 ? { kind: 'select', model, ch, b: n } : null;
    return r.length === 15 && 'MTS'.includes(what) ? { kind: 'request', model, ch, what, n } : null;
  }
  const count = (r[4] << 7) | r[5];
  if (COUNT[what] !== count || r.length !== count + 8) return null;
  const ok = sum7(Array.from(r.slice(6, 6 + count))) === r[6 + count];
  if (what === 'M') return { kind: 'memory', model, ch, m: n, data: Uint8Array.from({ length: SIZE }, (_, i) => ((r[16 + 2 * i] & 15) << 4) | (r[17 + 2 * i] & 15)), ok };
  if (what === 'T') return { kind: 'bank', model, ch, b: n, table: Uint8Array.from(r.slice(16, 144)), ok };
  const data = Uint8Array.from(r.slice(18, 35));
  data[S.bank - S.channel] -= 1;
  return { kind: 'settings', model, ch, data, ok };
}

export const word = (d, o) => (d[o] << 8) | d[o + 1];
export const signed = (x) => (x << 24) >> 24;
