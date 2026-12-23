// Korg NS5R messages, checked against its own system (1.15): F0 42 3g 42 <function> ... F7. docs/devices/korg-ns5r.md.
//
// Records travel as groups of seven bytes behind one byte with their top bits, and a check sum of the packed bytes at the end.
// A change in an edit mode is 08 lsb msb vl vh (low seven bits first); a change to the multi is 12 a1 a2 a3 value, one value each:
// of several values in one message the unit takes the first only, but for tune, fine tune and the effect number.

import { pack, unpack, text, slices } from './korg-ai2-codec.js';

export const FAMILY_ID = 0x42;
/** Identity: the member number its system sends, and the one in its MIDI document. */
export const MEMBERS = [4, 0];
export const SIZE = { program: 158, combi: 126, kit: 1358, effect: 38, multi: 8566, part: 92, common: 152, global: 10 };
/** Where a multi keeps things: 32 parts, the common record, the effect, four modify kits. */
export const MULTI = { parts: 32, common: 2944, effect: 3096, kits: 3134, kitCount: 4 };
export const COUNT = { program: 128, combi: 128, effect: 128, kit: 2, multi: 4 };
export const FN = {
  mode: 0x00, map: 0x01, param: 0x08, reply: 0x0e, modeReq: 0x10, mapReq: 0x11, address: 0x12,
  global: 0x30, program: 0x31, combi: 0x32, kit: 0x33, effect: 0x34, multi: 0x35, programs: 0x36, combis: 0x37, kits: 0x38, effects: 0x39, multis: 0x3a, common: 0x3b, parts: 0x3c,
  store: { program: 0x41, combi: 0x42, kit: 0x43, effect: 0x44, multi: 0x45 },
};
/** The request of a dump is its number less 10h. */
export const requestOf = (fn) => fn - 0x10;
export const MODE = { global: 0, multi: 1, program: 2, combi: 3, kit: 4, effect: 5 };
export const REPLY = { ok: 0, sum: 1, conditions: 2, value: 3 };
const ONE = { [FN.global]: SIZE.global, [FN.program]: SIZE.program, [FN.combi]: SIZE.combi, [FN.kit]: SIZE.kit, [FN.effect]: SIZE.effect, [FN.multi]: SIZE.multi, [FN.common]: SIZE.common, [FN.parts]: SIZE.part * MULTI.parts };
const ALL = { [FN.programs]: 'program', [FN.combis]: 'combi', [FN.kits]: 'kit', [FN.effects]: 'effect', [FN.multis]: 'multi' };
/** The bytes of the record in a dump, and the kind of record that an "all" dump holds. */
export const sizeOf = (fn) => ONE[fn] ?? (ALL[fn] ? SIZE[ALL[fn]] * COUNT[ALL[fn]] : 0);
export const bankKind = (fn) => ALL[fn] ?? null;
const STORES = Object.fromEntries(Object.entries(FN.store).map(([k, v]) => [v, k]));

export const checksum = (b) => -Array.from(b).reduce((a, x) => a + x, 0) & 0x7f;
export const frame = (ch, fn, ...body) => Uint8Array.from([0xf0, 0x42, 0x30 | (ch & 15), FAMILY_ID, fn, ...body.flat(), 0xf7]);
export const M = {
  setMode: (ch, m) => frame(ch, FN.mode, m),
  request: (ch, fn) => frame(ch, requestOf(fn)),
  modeReq: (ch) => frame(ch, FN.modeReq),
  dump: (ch, fn, d) => { const p = pack(d); return frame(ch, fn, p, checksum(p)); },
  /** A change in the mode the unit is in; no: [msb, lsb]. */
  param: (ch, [msb, lsb], v) => frame(ch, FN.param, lsb, msb, v & 0x7f, (v >> 7) & 0x7f),
  address: (ch, a, ...v) => frame(ch, FN.address, a, v),
  /** The part that the edit modes work on. */
  part: (ch, n) => frame(ch, FN.param, 0, 0, n, 0),
  loadMulti: (ch, n) => frame(ch, FN.param, 1, 0, n, 0),
  store: (ch, kind, n) => frame(ch, FN.store[kind], n),
};
/** A part's sound: the three bytes go one by one. */
export const selectPart = (ch, part, [msb, lsb, n]) => [msb, lsb, n].map((v, i) => M.address(ch, [1, part, i], v));

/** A message of this unit taken apart, or null. sum: false when its check sum is wrong. */
export function parse(raw) {
  const r = Uint8Array.from(raw || []);
  if (r.length < 6 || r[0] !== 0xf0 || r[1] !== 0x42 || (r[2] & 0xf0) !== 0x30 || r[3] !== FAMILY_ID || r[r.length - 1] !== 0xf7) return null;
  const fn = r[4];
  const body = r.slice(5, -1);
  const m = { ch: r[2] & 15, fn, body };
  if (sizeOf(fn)) { const p = body.slice(0, -1); m.data = unpack(p); m.sum = checksum(p) === body[body.length - 1]; }
  if (fn === FN.mode) m.mode = body[0];
  if (fn === FN.reply) Object.assign(m, { code: body[0], of: body[1] });
  if (fn === FN.param) { const v = body[2] | (body[3] << 7); Object.assign(m, { no: [body[1], body[0]], value: v & 0x2000 ? v - 0x4000 : v }); }
  if (fn === FN.address) Object.assign(m, { at: Array.from(body.slice(0, 3)), values: Array.from(body.slice(3)) });
  if (STORES[fn]) Object.assign(m, { store: STORES[fn], n: body[0] });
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
