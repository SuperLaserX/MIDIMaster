// Messages of the KingKORG family: F0 42 3g 00 01 18 <function> ... F7, data packed seven bytes in eight
// (docs/devices/korg-kingkorg.md). A model gives its sizes and counts; see korg-kingkorg.js.

import { pack, unpack } from './korg-ms2000.js';

export { pack, unpack };
export const PRODUCT = [0x00, 0x01, 0x18];
export const FN = {
  editReq: 0x10, programReq: 0x1c, globalReq: 0x0e, edit: 0x40, program: 0x4c, global: 0x51, change: 0x41, write: 0x11,
  written: 0x21, writeError: 0x22, ok: 0x23, error: 0x24, format: 0x26,
};
export const REQUESTS = new Set([FN.editReq, FN.programReq, FN.globalReq]);
export const ANSWERS = new Set([FN.written, FN.writeError, FN.ok, FN.error, FN.format]);
export const DUMPS = new Set([FN.edit, FN.program, FN.global]);
const KNOWN = new Set(Object.values(FN));

const w14 = (n) => [n & 127, (n >> 7) & 127];
const w21 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127];
const msg = (ch, fn, ...x) => Uint8Array.from([0xf0, 0x42, 0x30 | (ch & 15), ...PRODUCT, fn, ...x, 0xf7]);
export const M = {
  editReq: (c) => msg(c, FN.editReq), programReq: (c, n) => msg(c, FN.programReq, ...w14(n)), globalReq: (c) => msg(c, FN.globalReq),
  edit: (c, d) => msg(c, FN.edit, ...pack(d)), program: (c, n, d) => msg(c, FN.program, ...w14(n), ...pack(d)), global: (c, d) => msg(c, FN.global, ...pack(d)),
  change: (c, id, sub, v) => msg(c, FN.change, ...w14(id), ...w14(sub), ...w21(v)), answer: (c, fn) => msg(c, fn),
};

/** The codec of a model: { size: { program, global }, programs, member }. */
export function kingCodec(T) {
  /** A message taken apart: { ch, fn, good, n, kind, data, id, sub, value } or null. good: whole and of the right length. */
  function parse(raw) {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x42 || (raw[2] & 0xf0) !== 0x30 || raw.length < 8 || PRODUCT.some((b, i) => raw[3 + i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
    const fn = raw[6], b = Uint8Array.from(raw).subarray(7, -1), m = { ch: raw[2] & 15, fn, good: KNOWN.has(fn) };
    if (fn === FN.edit || fn === FN.program || fn === FN.global) {
      m.kind = fn === FN.global ? 'global' : 'program';
      if (fn === FN.program) m.n = b[0] | (b[1] << 7);
      m.data = Uint8Array.from(unpack(b.subarray(fn === FN.program ? 2 : 0)));
      m.good = m.data.length === T.size[m.kind] && !(m.n >= T.programs);
    } else if (fn === FN.change) {
      m.good = b.length === 7; m.id = b[0] | (b[1] << 7); m.sub = b[2] | (b[3] << 7);
      const v = b[4] | (b[5] << 7) | (b[6] << 14); m.value = v & 0x100000 ? v - 0x200000 : v;
    } else if (fn === FN.programReq || fn === FN.write) { m.good = b.length === 2; m.n = b[0] | (b[1] << 7); } else if (b.length) m.good = false;
    return m;
  }
  /** The identity reply: family 18 01 and the model's member number. */
  const identity = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x42 && raw[6] === 0x18 && raw[7] === 1 && raw[8] === T.member && raw[9] === 0;
  return { parse, identity };
}
