// Korg 01/W family messages (01/W, FD, Pro, ProX, 01R/W), checked against their own programs (OS 35, 39, 58, 62): the X5 family's
// under the number 2B, with 200 programs and combinations in two banks, changes named by page, line and place on the display,
// four drum kits, and the sequencer's memory. F0 42 3g 2B <function> ... F7.

import { makeCodec, FN as FN5 } from './korg-ai2-codec.js';
import { CONTROL, sizeBytes } from './korg-01w-sequence.js';

export const SIZE = { program: 172, combi: 128, kit: 420, kits: 1680, global: 21, song: 272 };
export const COUNT = 200; // banks A and B
export const BANK = 100;
export const FN = { ...FN5, sequence: 0x48, sequenceReq: 0x18 };
export const MODE = { combi: 0, combiEdit: 1, program: 2, programEdit: 3, global: 4, song: 6, disk: 8 };

/** Bank select and program change: bank 0 (A) or 1 (B), in the program and the combination mode. */
export const select = (ch, bank, n) => [[0xb0 | ch, 0, 0], [0xb0 | ch, 32, bank], [0xc0 | ch, n]].map((m) => Uint8Array.from(m));

const v14 = (v) => [v & 0x7f, (v >> 7) & 0x7f];
const s14 = (l, h) => { const v = (h << 7) | l; return v & 0x2000 ? v - 0x4000 : v; };
/** The number of a change: page, line and place of the value on the display. */
export const place = (page, line, at) => (page << 6) | (line << 3) | at;

const base = makeCodec({ family: 0x2b, SIZE: { ...SIZE, multiFx: 0 }, G_COUNT: 0, select, selected: null });
const { frame, pack, unpack, slices } = base;
export const M = {
  ...base.M,
  param: (ch, no, v) => frame(ch, FN.param, no >> 6, (no >> 3) & 7, no & 7, v14(v)),
  /** The kit is one of the two of the bank that the unit plays a program of: this editor sends the kits whole instead. */
  kitParam: (ch, kit, index, item, v) => frame(ch, FN.kitParam, 0, kit, index, item, v14(v)),
  sequenceReq: (ch) => frame(ch, FN.sequenceReq, 0),
  sequence: (ch, d) => frame(ch, FN.sequence, 0, sizeBytes(d), pack(d)),
  /** A global record or kits, programs, combinations and songs together. */
  all: (ch, a) => frame(ch, FN.all, 0, sizeBytes(a.sequence), pack([...a.global, ...a.kits, ...a.combis.flatMap((d) => [...d]), ...a.programs.flatMap((d) => [...d]), ...a.sequence])),
};
const BODY = SIZE.global + SIZE.kits + COUNT * (SIZE.combi + SIZE.program);
const LEAST = { [FN.program]: SIZE.program, [FN.combi]: SIZE.combi, [FN.programs]: COUNT * SIZE.program, [FN.combis]: COUNT * SIZE.combi, [FN.kits]: SIZE.kits, [FN.global]: SIZE.global };
/** Is the record of this message all there: its size is known, or said in the message. */
export function complete(m) {
  if (!m?.data) return false;
  if (m.steps !== undefined) return m.data.length >= CONTROL + 4 * m.steps + (m.fn === FN.all ? BODY : 0);
  return m.data.length >= (LEAST[m.fn] ?? 0);
}
/** A message of this family taken apart, or null. */
export function parse(raw) {
  const m = base.parse(raw);
  if (!m) return null;
  const b = m.body;
  if (m.fn === FN.param) Object.assign(m, { no: place(b[0], b[1], b[2]), value: s14(b[3], b[4]) });
  if (m.fn === FN.kitParam) Object.assign(m, { kit: b[1], index: b[2], item: b[3], value: s14(b[4], b[5]) });
  if (m.fn === FN.sequence || m.fn === FN.all) { m.steps = 4 * (b[1] | (b[2] << 7)); m.data = unpack(b.slice(3)); }
  return m;
}
/** A long dump whose first bytes are wrong: the unit sends one in forty like that (its own slip, at the right length). */
export function damaged(raw, fn) {
  const size = { [FN.programs]: 39322, [FN.combis]: 29265 }[fn];
  return raw?.[0] === 0xf0 && !parse(raw) && (size ? raw.length === size : fn === FN.sequence && raw.length > 3900);
}
export function splitAll(d) {
  let at = 0;
  const take = (n) => { const x = d.slice(at, at + n); at += n; return x; };
  return { global: take(SIZE.global), kits: take(SIZE.kits), combis: slices(take(COUNT * SIZE.combi), SIZE.combi), programs: slices(take(COUNT * SIZE.program), SIZE.program), sequence: d.slice(at) };
}
export const X = { ...base, SIZE, COUNT, FN, MODE, M, parse, splitAll, complete, damaged };
export const { FAMILY_ID, text, identity } = base;
export { frame, pack, unpack, slices };
