// Korg RADIAS messages: F0 42 3g 72 <function> ... F7, data packed seven bytes in eight (docs/devices/korg-radias.md).

import { pack, unpack } from './korg-ms2000.js';

export { pack, unpack };
export const ID = 0x72;
export const SIZE = { program: 1790, kit: 1716, global: 656, timbre: 256, insert: 64, master: 48 };
export const COUNT = { programs: 256, kits: 32, motions: 16, templates: 128, steps: 750 };
export const KINDS = ['timbre', 'insert', 'master']; // of templates, by their number in a message
export const FN = {
  editReq: 0x10, programReq: 0x1c, kitEditReq: 0x01, kitReq: 0x0d, motionEditReq: 0x13, motionReq: 0x18, globalReq: 0x0e, templateReq: 0x7a, modeReq: 0x12,
  edit: 0x40, program: 0x4c, kitEdit: 0x31, kit: 0x52, motionEdit: 0x43, motion: 0x48, global: 0x51, template: 0x7b, mode: 0x42,
  setMode: 0x4e, change: 0x41, kitChange: 0x53, write: 0x11, kitWrite: 0x02, motionWrite: 0x03,
  written: 0x21, writeError: 0x22, ok: 0x23, error: 0x24, format: 0x26,
};
export const REQUESTS = new Set([FN.editReq, FN.programReq, FN.kitEditReq, FN.kitReq, FN.motionEditReq, FN.motionReq, FN.globalReq, FN.templateReq, FN.modeReq]);
export const ANSWERS = new Set([FN.written, FN.writeError, FN.ok, FN.error, FN.format, FN.mode]);
const WHOLE = { [FN.edit]: ['program', 0], [FN.program]: ['program', 2], [FN.kitEdit]: ['kit', 0], [FN.kit]: ['kit', 2], [FN.global]: ['global', 0] };

/** A formant motion as the editor holds it: its number of steps (two bytes), then 750 steps of 16 levels. */
export const MOTION_SIZE = 2 + COUNT.steps * 16;
export const stepsOf = (d) => Math.min(COUNT.steps, d[0] | (d[1] << 8));
export function motionImage(data) {
  const d = new Uint8Array(MOTION_SIZE), n = Math.min(COUNT.steps, data.length >> 4);
  d[0] = n & 255; d[1] = n >> 8; d.set(data.subarray(0, n * 16), 2);
  return d;
}

const w14 = (v) => [v & 127, (v >> 7) & 127];
const msg = (c, f, ...x) => Uint8Array.from([0xf0, 0x42, 0x30 | (c & 15), ID, f, ...x, 0xf7]);
const motionBody = (d, n) => [n, ...w14(stepsOf(d)), 0, ...pack(d.subarray(2, 2 + stepsOf(d) * 16))];
export const M = {
  editReq: (c) => msg(c, FN.editReq), programReq: (c, n) => msg(c, FN.programReq, ...w14(n)), kitEditReq: (c) => msg(c, FN.kitEditReq), kitReq: (c, n) => msg(c, FN.kitReq, n, 0),
  motionReq: (c, n) => msg(c, FN.motionReq, n, 0), globalReq: (c) => msg(c, FN.globalReq), templateReq: (c, k) => msg(c, FN.templateReq, k),
  edit: (c, d) => msg(c, FN.edit, ...pack(d)), program: (c, n, d) => msg(c, FN.program, ...w14(n), ...pack(d)),
  kitEdit: (c, d) => msg(c, FN.kitEdit, ...pack(d)), kit: (c, n, d) => msg(c, FN.kit, n, 0, ...pack(d)),
  motion: (c, n, d) => msg(c, FN.motion, ...motionBody(d, n)), motionEdit: (c, d) => msg(c, FN.motionEdit, ...motionBody(d, 0)),
  global: (c, d) => msg(c, FN.global, ...pack(d)), template: (c, k, d) => msg(c, FN.template, k, ...pack(d)),
  change: (c, id, sub, v) => msg(c, FN.change, ...w14(id), ...w14(sub), ...w14(v)), kitChange: (c, id, sub, v) => msg(c, FN.kitChange, ...w14(id), ...w14(sub), ...w14(v)),
  setMode: (c, m) => msg(c, FN.setMode, m, 0),
};

const s14 = (lo, hi) => { const v = lo | (hi << 7); return v & 0x2000 ? v - 0x4000 : v; };
/** A message of the RADIAS taken apart: { ch, fn, good, n, k, data, id, sub, value } or null. good: whole and of the right length. */
export function parse(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x42 || (raw[2] & 0xf0) !== 0x30 || raw[3] !== ID || raw.length < 6 || raw[raw.length - 1] !== 0xf7) return null;
  const fn = raw[4], b = raw.subarray ? raw.subarray(5, -1) : Uint8Array.from(raw.slice(5, -1)), m = { ch: raw[2] & 15, fn, good: true };
  if (WHOLE[fn]) {
    const [kind, head] = WHOLE[fn]; m.kind = kind; m.data = Uint8Array.from(unpack(b.subarray(head)));
    if (head) m.n = kind === 'program' ? b[0] | (b[1] << 7) : b[0];
    m.good = m.data.length === SIZE[kind] && !(m.n >= (kind === 'program' ? COUNT.programs : COUNT.kits));
  } else if (fn === FN.motion || fn === FN.motionEdit) {
    m.kind = 'motion'; const d = Uint8Array.from(unpack(b.subarray(4))), steps = b[1] | (b[2] << 7);
    m.good = b.length >= 4 && d.length === steps * 16 && steps <= COUNT.steps && b[0] < COUNT.motions; m.data = motionImage(d);
    if (fn === FN.motion) m.n = b[0];
  } else if (fn === FN.template) {
    m.k = b[0]; m.data = Uint8Array.from(unpack(b.subarray(1))); m.good = m.k < 3 && m.data.length === SIZE[KINDS[m.k]] * COUNT.templates;
  } else if (fn === FN.change || fn === FN.kitChange) {
    m.good = b.length === 6; m.id = b[0] | (b[1] << 7); m.sub = b[2] | (b[3] << 7); m.value = s14(b[4], b[5]);
  } else if (fn === FN.programReq || fn === FN.write) m.n = b[0] | (b[1] << 7);
  else if (b.length) { m.n = b[0]; if (fn === FN.templateReq) m.k = b[0]; }
  if (!Object.values(FN).includes(fn)) m.good = false;
  return m;
}
/** The identity reply: family 72 00, member 00 00; the version as its OS sends it. */
export const identity = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x42 && raw[6] === ID && raw[7] === 0 && raw[8] === 0 && raw[9] === 0;
