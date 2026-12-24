// Kurzweil PC2 and PC1X objects as the editor keeps them, and the forms they travel in. Read from the PC2's OS 4.00 and the PC1X's
// OS 2.02 (docs/devices/kurzweil-pc2.md); tests/kurzweil-pc2-emu.test.js puts what this file writes into the units' own OS.
//
// An editor object is a fixed-length Uint8Array: HEAD bytes of our own (as in kurzweil-k2500-model.js: name, ID, length), then the
// object as READ sends it. Programs: 120h bytes of head and E8h a layer, in the K2500's segments. Setups: four zones of 130h bytes
// and 34h bytes of common settings. The Master, stored effects and category memories are kept as they are.

import { HEAD, NAME, nameOf, setName, idOf, lengthOf, label, spec, put16, s16, hexBytes } from './kurzweil-k2500-model.js';

export { HEAD, NAME, nameOf, setName, idOf, lengthOf, label, spec, put16, s16, hexBytes };
export const T = { MASTER: 100, PRESSURE: 105, VELOCITY: 104, CATEGORY: 120, STOREDFX: 121, PANTABLE: 122, EXCLUSIVE: 123, REMAP: 124, KEYMAP: 133, PROGRAM: 138, SETUP: 155 };
export const P = { HEAD: 0x120, LAYER: 0xe8, LAYERS: 4, FX: 0x28, MODS: 0x50 };
export const S = { ZONE: 0x130, ZONES: 4, COMMON: 0x4c0, FX: 0x4d0, SIZE: 1268 };
export const F = { ENTRY: 18, ENTRIES: 128 };
export const SIZE = { [T.PROGRAM]: HEAD + P.HEAD + P.LAYERS * P.LAYER, [T.SETUP]: HEAD + S.SIZE, [T.MASTER]: HEAD + 512, [T.STOREDFX]: HEAD + F.ENTRY * F.ENTRIES, [T.CATEGORY]: HEAD + 16, [T.VELOCITY]: HEAD + 8, [T.PRESSURE]: HEAD + 8 };
/** Where a Global and MIDI object keeps what the unit holds outside its Master: past the 476 bytes that are sent. 0: not read, else the value + 1. */
export const PANEL = { AT: HEAD + 500, 1: 0, 5: 1, 12: 2 };

const SEG = { 0x08: 16, 0x09: 16, 0x68: 8, 0x69: 8, 0x6a: 8, 0x40: 32, 0x41: 32, 0x78: 32, 0x79: 32, 0x7a: 32 };
const segLength = (t) => SEG[t] ?? (t >= 0x10 && t < 0x18 ? 8 : t >= 0x18 && t < 0x20 ? 4 : (t >= 0x20 && t < 0x28) || (t >= 0x50 && t < 0x53) ? 16 : 0);
const placed = (tags) => { let a = 0; return tags.map((t) => { const x = [a, t]; a += segLength(t); return x; }); };
const HEAD_SEGS = placed([0x08, 0x11, 0x19, 0x15, 0x1b, 0x41, 0x68, ...Array(8).fill(0x69), 0x10, 0x11, 0x18, 0x19, 0x14, 0x15, 0x1a, 0x1b, 0x78, 0x79, 0x7a]);
const LAYER_SEGS = placed([0x09, 0x6a, 0x10, 0x11, 0x18, 0x19, 0x14, 0x15, 0x1a, 0x1b, 0x20, 0x27, 0x21, 0x22, 0x23, 0x40, 0x50, 0x51, 0x52]);
/** What the OS puts in for the KB3 segments of a program that has none. */
const BLANK = { 0x78: hexBytes('7801244f500001f407000c13181c1f24'), 0x79: hexBytes('79000000000034') };
export const layersOf = (d) => Math.max(1, Math.min(P.LAYERS, d[HEAD + 2]));
export const layerAt = (n) => HEAD + P.HEAD + n * P.LAYER;
export const zoneAt = (n) => HEAD + n * S.ZONE;
export const isKb3 = (d) => !!(d[HEAD + 3] & 0x40);

/** A program, whole or with the empty segments left out as a unit's memory keeps it, as an editor object, or null. */
export function readProgram(b, like = null) {
  if (b[0] !== 0x08 || b.length < 34) return null;
  const d = new Uint8Array(SIZE[T.PROGRAM]), blank = (at, segs) => { for (const [o, t] of segs) { d[at + o] = t; if (BLANK[t]) d.set(BLANK[t], at + o); } };
  blank(HEAD, HEAD_SEGS);
  let i = 0, layer = -1, next = 0;
  while (i < b.length && b[i]) {
    const t = b[i], n = segLength(t);
    if (!n || i + n > b.length) return null;
    if (t === 0x09) { layer++; next = 0; if (layer >= P.LAYERS) return null; blank(layerAt(layer), LAYER_SEGS); }
    const segs = layer < 0 ? HEAD_SEGS : LAYER_SEGS, at = layer < 0 ? HEAD : layerAt(layer);
    const k = t === 0x69 ? (b[i + 1] >= 1 && b[i + 1] <= 8 ? 6 + b[i + 1] : Math.max(7, next)) : segs.findIndex(([, x], j) => j >= next && x === t);
    if (k < 0 || k >= segs.length || segs[k][1] !== t) return null;
    d.set(b.subarray(i, i + n), at + segs[k][0]);
    next = k + 1; i += n;
  }
  if (layer < 0) return null;
  d[HEAD + 2] = layer + 1;
  if (like) d.set(like.subarray(0, HEAD), 0);
  return d;
}
/** The program as the unit sends and takes it. */
export function programForm(d) { const n = layersOf(d), out = new Uint8Array(P.HEAD + n * P.LAYER + 2); out.set(d.subarray(HEAD, HEAD + out.length - 2), 0); return out; }

const LEAST = { [T.MASTER]: 0x1dc, [T.SETUP]: 0x4f0 }; // some setups in ROM end after the effects
/** Any object the unit sends as an editor object, or null when it is not laid out as this editor knows it. */
export function readObject(type, b, like = null) {
  if (type === T.PROGRAM) return readProgram(b, like);
  if (!SIZE[type] || !b.length || b.length > SIZE[type] - HEAD || b.length < (LEAST[type] ?? SIZE[type] - HEAD)) return null;
  const d = new Uint8Array(SIZE[type]);
  d.set(b, HEAD);
  if (like) d.set(like.subarray(0, 20), 0);
  put16(d, 20, b.length);
  return d;
}
export const objectForm = (type, d) => (type === T.PROGRAM ? programForm(d) : d.slice(HEAD, HEAD + lengthOf(d)));

// ------------------------------------------------------------------ banks: 8 of 128 numbers; ID = bank * 128 + number + 1
export const slotId = (bank, i) => bank * 128 + i + 1;
export const slotOf = (id) => [id - 1 >> 7, id - 1 & 127];
export const number3 = (id) => { const [b, i] = slotOf(id); return `${b}:${String(i).padStart(3, '0')}`; };
