// Messages of the Korg minilogue family: F0 42 3g 00 01 <product> <function> ... F7, programs and global settings packed seven
// bytes in eight, tunings as plain 7-bit bytes (docs/devices/korg-minilogue.md). A model gives its product byte and sizes.

import { pack, unpack } from './korg-ms2000.js';

export const FN = {
  editReq: 0x10, programReq: 0x1c, globalReq: 0x0e, scaleReq: 0x14, octaveReq: 0x15, edit: 0x40, program: 0x4c, global: 0x51, scale: 0x44, octave: 0x45, liveReq: 0x16, live: 0x46,
  ok: 0x23, busy: 0x24, format: 0x26,
};
const REQUESTS = new Set([FN.editReq, FN.programReq, FN.globalReq, FN.scaleReq, FN.octaveReq]);
export const ANSWERS = new Set([FN.ok, FN.busy, FN.format]);
const DUMPS = new Set([FN.edit, FN.program, FN.global, FN.scale, FN.octave]);
const KIND = { [FN.edit]: 'program', [FN.program]: 'program', [FN.global]: 'global', [FN.scale]: 'scale', [FN.octave]: 'octave', [FN.live]: 'liveset' };
export const TUNINGS = 6, SIZE = { scale: 384, octave: 36 };

/** The codec of a model: { product, programs, size: { program, global } }; a model with live sets gives size.liveset and liveOk, one with end marks footer. */
export function logueCodec(T) {
  const PRODUCT = [0x00, 0x01, T.product], size = { ...T.size, ...SIZE }, live = !!T.size.liveset;
  const requests = new Set([...REQUESTS, ...(live ? [FN.liveReq] : [])]), dumps = new Set([...DUMPS, ...(live ? [FN.live] : [])]);
  const text = (d, at, t) => !t || [...t].every((c, i) => d[at + i] === c.charCodeAt(0)), whole = (kind, d) => (kind === 'liveset' ? T.liveOk(d) : text(d, 0, kind === 'global' ? 'GLOB' : 'PROG') && text(d, d.length - 4, T.footer?.[kind]));
  const msg = (ch, fn, ...x) => Uint8Array.from([0xf0, 0x42, 0x30 | (ch & 15), ...PRODUCT, fn, ...x, 0xf7]), w14 = (n) => [n & 127, (n >> 7) & 127];
  const M = {
    editReq: (c) => msg(c, FN.editReq), programReq: (c, n) => msg(c, FN.programReq, ...w14(n)), globalReq: (c) => msg(c, FN.globalReq),
    scaleReq: (c, n) => msg(c, FN.scaleReq, n), octaveReq: (c, n) => msg(c, FN.octaveReq, n),
    ...(live ? { liveReq: (c) => msg(c, FN.liveReq), live: (c, d) => msg(c, FN.live, ...pack(d)) } : {}),
    edit: (c, d) => msg(c, FN.edit, ...pack(d)), program: (c, n, d) => msg(c, FN.program, ...w14(n), ...pack(d)), global: (c, d) => msg(c, FN.global, ...pack(d)),
    scale: (c, n, d) => msg(c, FN.scale, n, ...d), octave: (c, n, d) => msg(c, FN.octave, n, ...d), answer: (c, fn) => msg(c, fn),
  };
  /** A message taken apart: { ch, fn, good, kind, n, data } or null. good: whole and of the right length. */
  function parse(raw) {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x42 || (raw[2] & 0xf0) !== 0x30 || raw.length < 8 || PRODUCT.some((b, i) => raw[3 + i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
    const fn = raw[6], b = Uint8Array.from(raw).subarray(7, -1), m = { ch: raw[2] & 15, fn, good: false }, kind = fn === FN.live && !live ? undefined : KIND[fn];
    if (kind) {
      const plain = kind === 'scale' || kind === 'octave', skip = fn === FN.program ? 2 : plain ? 1 : 0;
      m.kind = kind; if (skip) m.n = b[0] | (skip > 1 ? b[1] << 7 : 0);
      m.data = Uint8Array.from(plain ? b.subarray(skip) : unpack(b.subarray(skip)));
      m.good = m.data.length === size[kind] && !(m.n >= (plain ? TUNINGS : T.programs)) && (plain || whole(kind, m.data));
    } else if (fn === FN.programReq) { m.n = b[0] | (b[1] << 7); m.good = b.length === 2; } else if (fn === FN.scaleReq || fn === FN.octaveReq) { m.n = b[0]; m.good = b.length === 1; } else m.good = !b.length && (requests.has(fn) || ANSWERS.has(fn));
    return m;
  }
  const identity = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x42 && raw[6] === T.product && raw[7] === 1;
  return { PRODUCT, M, parse, identity, requests, dumps };
}
