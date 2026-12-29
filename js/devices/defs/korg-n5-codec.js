// Korg N1, N1R, N5 and N5EX messages, from Korg's MIDI document: F0 42 3g 4C <function> ... F7. docs/devices/korg-n5.md.
//
// The packing, the check sum and the two kinds of change (08, 12) are the NS5R's (korg-ns5r-codec.js); modes, functions and sizes are not.

import { pack, unpack, text, slices } from './korg-ai2-codec.js';
import { checksum } from './korg-ns5r-codec.js';

export const FAMILY_ID = 0x4c;
export const SIZE = { program: 178, combi: 124, kit: 1358, effect: 38, performance: 1534, part: 92, global: 164 };
/** Where a performance keeps things: 16 parts, the common bytes, the effect. */
export const PERF = { parts: 16, common: 1472, effect: 1496 };
/** effect: bank u, then bank U. */
export const COUNT = { program: 100, combi: 100, kit: 2, effect: 200, performance: 32 };
export const FN = {
  mode: 0x00, map: 0x01, param: 0x08, reply: 0x0e, modeReq: 0x10, mapReq: 0x11, address: 0x12, namesReq: 0x2b, names: 0x3b,
  global: 0x30, program: 0x31, combi: 0x32, kit: 0x33, effect: 0x34, performance: 0x35, programs: 0x36, combis: 0x37, kits: 0x38, effects: 0x39, performances: 0x3a,
};
/** The number that stores an edit buffer; the effect has one for each of its two banks. */
export const STORE = { program: 0x41, combi: 0x42, kit: 0x43, effect: 0x44, effect2: 0x45, performance: 0x46 };
const STORES = { 0x41: ['program', 0], 0x42: ['combi', 0], 0x43: ['kit', 0], 0x44: ['effect', 0], 0x45: ['effect', 100], 0x46: ['performance', 0] };
export const requestOf = (fn) => fn - 0x10;
export const MODE = { global: 0, multi: 1, part: 2, performance: 3, performanceEdit: 4, combi: 5, program: 6, kit: 7, effect: 8 };
export const REPLY = { ok: 0, sum: 1, conditions: 2, value: 3 };
const ONE = { [FN.global]: 'global', [FN.program]: 'program', [FN.combi]: 'combi', [FN.kit]: 'kit', [FN.effect]: 'effect', [FN.performance]: 'performance' };
const ALL = { [FN.programs]: 'program', [FN.combis]: 'combi', [FN.kits]: 'kit', [FN.effects]: 'effect', [FN.performances]: 'performance' };
export const oneKind = (fn) => ONE[fn] ?? null;
export const bankKind = (fn) => ALL[fn] ?? null;
export const sizeOf = (fn) => (ONE[fn] ? SIZE[ONE[fn]] : ALL[fn] ? SIZE[ALL[fn]] * COUNT[ALL[fn]] : 0);
/** The names of a bank: 0-3 CmbU, A, B, C; 4-7 PrgU, A, B, C; 8-11 and 12-15 the effects of the same banks. */
export const nameLength = (bank) => (bank < 8 ? 10 : 8);

export const frame = (ch, fn, ...body) => Uint8Array.from([0xf0, 0x42, 0x30 | (ch & 15), FAMILY_ID, fn, ...body.flat(), 0xf7]);
export const M = {
  setMode: (ch, m) => frame(ch, FN.mode, m),
  request: (ch, fn) => frame(ch, requestOf(fn)),
  modeReq: (ch) => frame(ch, FN.modeReq),
  names: (ch, bank) => frame(ch, FN.namesReq, bank),
  dump: (ch, fn, d) => { const p = pack(d); return frame(ch, fn, p, checksum(p)); },
  /** A change in the mode the unit is in; no: [msb, lsb]. */
  param: (ch, [msb, lsb], v) => frame(ch, FN.param, lsb, msb, v & 0x7f, (v >> 7) & 0x7f),
  address: (ch, a, ...v) => frame(ch, FN.address, a, v),
  loadPerformance: (ch, n) => M.param(ch, [0, 0], n),
  /** The part that the keyboard and the edit modes use, in performance mode. */
  upper: (ch, n) => M.param(ch, [0, 1], n),
  store: (ch, kind, n) => (kind === 'effect' && n > 99 ? frame(ch, STORE.effect2, n - 100) : frame(ch, STORE[kind], n)),
};
/** A part's sound: the three bytes one by one. */
export const selectPart = (ch, part, place) => place.map((v, i) => M.address(ch, [1, part, i], v));

/** A message of this family taken apart, or null. sum: false when its check sum is wrong. */
export function parse(raw) {
  const r = Uint8Array.from(raw || []);
  if (r.length < 6 || r[0] !== 0xf0 || r[1] !== 0x42 || (r[2] & 0xf0) !== 0x30 || r[3] !== FAMILY_ID || r[r.length - 1] !== 0xf7) return null;
  const fn = r[4];
  const body = r.slice(5, -1);
  const m = { ch: r[2] & 15, fn, body };
  if (sizeOf(fn) || fn === FN.names) { const p = body.slice(0, -1); m.data = unpack(p); m.sum = checksum(p) === body[body.length - 1]; }
  if (fn === FN.mode) m.mode = body[0];
  if (fn === FN.reply) Object.assign(m, { code: body[0], of: body[1] });
  if (fn === FN.param) { const v = body[2] | (body[3] << 7); Object.assign(m, { no: [body[1], body[0]], value: v & 0x2000 ? v - 0x4000 : v }); }
  if (fn === FN.address) Object.assign(m, { at: Array.from(body.slice(0, 3)), values: Array.from(body.slice(3)) });
  if (STORES[fn]) Object.assign(m, { store: STORES[fn][0], n: STORES[fn][1] + body[0] });
  return m;
}
/** The record of a whole dump with a right check sum. */
export const dataOf = (m, fn) => (m?.fn === fn && m.sum && m.data.length >= sizeOf(fn) ? m.data.slice(0, sizeOf(fn)) : null);
export function identity(raw) {
  const r = Array.from(raw || []);
  if (r[0] !== 0xf0 || r[1] !== 0x7e || r[3] !== 6 || r[4] !== 2 || r[5] !== 0x42 || r[6] !== FAMILY_ID || r[7]) return null;
  return { channel: r[2] & 15, member: r[8] };
}
export { pack, unpack, text, slices };
