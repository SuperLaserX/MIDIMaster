// Korg KARMA (OS 2.0): its records on the wire and in the editor. The KARMA is the TRITON with its two arpeggiators taken out
// and its KARMA function put in the middle of each record. The editor keeps every record in the TRITON's layout, so that the
// TRITON's modules read it, with the KARMA part behind it; these functions move the bytes. docs/devices/korg-karma.md.
//
//               on the wire                                          in the editor
//   program      812: 0-191 | KARMA 284 | 476-811                     540 (192-203, the arpeggiator: 0) | KARMA at 540
//   EXB-MOSS     876: the same, 476-875                               604 | KARMA at 604
//   combination 1024: 0-191 | KARMA 596 | 788-797 | 798 799 | 800-    448 (192-211: 0; 212 213; 214-223; 224-) | KARMA at 448
//   song        4952: the same; 4568-4951 the Tone Adjusts            3992 | Tone Adjusts at 3992 | KARMA at 4376
// The KARMA part: 180 bytes for all the modules, 104 for each (a program has one module, the others four).

export const COMMON = 180;
export const MODULE = 104;
export const KARMA_PART = Object.freeze({ program: COMMON + MODULE, mossprogram: COMMON + MODULE, combination: COMMON + 4 * MODULE, multi: COMMON + 4 * MODULE });
export const WIRE = Object.freeze({ program: 812, mossprogram: 876, combination: 1024, multi: 4952 });
export const KARMA_AT = Object.freeze({ program: 540, mossprogram: 604, combination: 448, multi: 4376 });
export const SIZE = Object.freeze({ program: 824, mossprogram: 888, combination: 1044, multi: 4972 });
/** The bytes of the editor's record that the KARMA has no place for (the TRITON's arpeggiators). */
export const NOT_THERE = Object.freeze({ program: [192, 12], mossprogram: [192, 12], combination: [192, 20], multi: [192, 20] });

/** [wire offset, editor's offset, length] of each run of bytes. */
const RUNS = Object.freeze(Object.fromEntries(Object.keys(WIRE).map((o) => {
  const k = KARMA_PART[o];
  const at = 192 + k;
  return [o, o === 'program' || o === 'mossprogram'
    ? [[0, 0, 192], [192, KARMA_AT[o], k], [at, 204, WIRE[o] - at]]
    : [[0, 0, 192], [192, KARMA_AT[o], k], [at, 214, 10], [at + 10, 212, 2], [at + 12, 224, WIRE[o] - at - 12]]];
})));

/** A record as the unit sends it -> the editor's. */
export function fromWire(object, w) {
  const d = new Uint8Array(SIZE[object]);
  for (const [a, b, n] of RUNS[object]) d.set(w.subarray(a, a + n), b);
  return d;
}
/** The editor's record -> as the unit takes it. */
export function toWire(object, d) {
  const w = new Uint8Array(WIRE[object]);
  for (const [a, b, n] of RUNS[object]) w.set(d.subarray(b, b + n), a);
  return w;
}

const GLOBAL_KITS = 858 + 64 * 4112;
/** What a dump's data is made of, [[object or null (as it is), items or bytes]], the rest as it is. f: the function (as
 *  korg-triton-midi.js counts them), a: its data byte (40: EXB-MOSS; 50: bit 0, bank F is in it), kb: its kind and bank. */
function parts(f, a, kb, bankF) {
  const kind = kb >> 4;
  const programs = bankF ? [['program', 640], ['mossprogram', 128]] : [['program', 640]];
  if (f === 0x40) return [[a ? 'mossprogram' : 'program', 1]];
  if (f === 0x49) return [['combination', 1]];
  if (f === 0x4c) return kind ? [[(kb & 15) === 5 ? 'mossprogram' : 'program', kind === 2 ? 1 : 128]] : programs;
  if (f === 0x4d) return [['combination', kind === 2 ? 1 : kind ? 128 : 768]];
  if (f === 0x50) return [[null, GLOBAL_KITS], ['combination', 768], ...(a & 1 ? programs : programs.slice(0, 1))];
  return null;
}
function convert(d, list, from, turn) {
  if (!list) return d;
  const out = [];
  let at = 0;
  for (const [object, n] of list) {
    if (!object) { out.push(d.subarray(at, at + n)); at += n; continue; }
    for (let i = 0; i < n && at + from[object] <= d.length; i++, at += from[object]) out.push(turn(object, d.subarray(at, at + from[object])));
  }
  if (list.length > 1 && list[0][0] === null) out.push(d.subarray(at));
  const whole = new Uint8Array(out.reduce((s, x) => s + x.length, 0));
  let o = 0;
  for (const x of out) { whole.set(x, o); o += x.length; }
  return whole;
}
/** A dump's data as it came -> with the editor's records, and back. */
export const dumpFromWire = (f, a, kb, d) => convert(d, parts(f, a, kb, d.length >= 640 * WIRE.program + 128 * WIRE.mossprogram), WIRE, fromWire);
export const dumpToWire = (f, a, kb, d) => convert(d, parts(f, a, kb, d.length >= 640 * SIZE.program + 128 * SIZE.mossprogram), SIZE, toWire);

// ------------------------------------------------------------------ the functions
/** The KARMA's SysEx functions that do a TRITON's work under another number: the editor's code keeps the TRITON's. */
const TRITON_FN = Object.freeze({ 0x72: 0x4c, 0x73: 0x4d, 0x74: 0x48, 0x75: 0x50 });
/** Its own functions, and TRITON numbers it does not have: from 100h, so that nothing takes them for the TRITON's. */
const OWN = 0x100;
const OWN_FNS = new Set([0x34, 0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x48, 0x4c, 0x4d, 0x50, 0x69, 0x6d, 0x6e, 0x6f, 0x71]);
const WIRE_FN = new Map(Object.entries(TRITON_FN).map(([w, f]) => [f, Number(w)]));
export const fnFromWire = (f) => TRITON_FN[f] ?? (OWN_FNS.has(f) ? OWN | f : f);
export const fnToWire = (f) => (f >= OWN ? f & 0x7f : WIRE_FN.get(f) ?? f);
// ------------------------------------------------------------------ user GEs
/** A GE: its 32-character name, then its data. A bank: 32 of them. The templates: one block. */
export const GE = Object.freeze({ size: 2132, name: 32, bank: 32, banks: 10, templates: 59520, first: 1190 });
/** The checksum the OS (0x0C0B9D60, 0x0C0B9D92, 0x0C0B9DB0) puts behind a GE, a bank of them and the templates: the sum of
 *  the data bytes (the names not counted), scrambled as often as its low byte says. */
export function geChecksum(d, templates = false) {
  let v = 0;
  if (templates) for (const x of d) v += x;
  else for (let g = 0; g + GE.size <= d.length; g += GE.size) for (let i = GE.name; i < GE.size; i++) v += d[g + i];
  for (let n = v & 255; n > 0; n--) v = (Math.imul(v, 0x41c7d8f5) + 0xcc75) | 0;
  return v >>> 0;
}
/** The data with its checksum as the MIDI dump carries it, and the dump's data without it (null: the checksum is wrong,
 *  and the unit would refuse it). */
export function withGeChecksum(d, templates = false) {
  const v = geChecksum(d, templates);
  const out = new Uint8Array(d.length + 4);
  out.set(d);
  out.set([(v >>> 8) & 255, v & 255, (v >>> 16) & 255, v >>> 24], d.length);
  return out;
}
export function geDataOf(d, kind) {
  const size = kind === 2 ? GE.templates : kind === 1 ? GE.size : GE.size * GE.bank;
  if (d.length < size + 4) return null;
  const data = d.slice(0, size);
  return withGeChecksum(data, kind === 2).every((x, i) => x === d[i]) ? data : null;
}

/** User GEs: request and dump; a track as MIDI file data; the names of a GE or a template: request and answer. */
export const FN = Object.freeze({ geRequest: OWN | 0x38, geDump: OWN | 0x6e, smfRequest: OWN | 0x39, smf: OWN | 0x6f, nameRequest: OWN | 0x3a, names: OWN | 0x71 });
