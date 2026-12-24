// Kurzweil K2500 (and K2600, K2661) objects as the editor keeps them, and the forms they travel in. Read from the K2500's OS 5.01
// (docs/devices/kurzweil-k2500.md); tests/kurzweil-k2500-emu.test.js runs the OS's own expand and store routines on every
// factory program against this file.
//
// An editor object is a fixed-length Uint8Array: HEAD bytes of our own, then the object as the OS expands it for editing.
//   0-15 name, 16-17 zero, 18-19 object ID, 20-21 length in use, 22 (keymaps) bit n: level n shares the table of the level below it
// Programs, expanded: a head of 158h bytes, then F0h bytes a layer. Setups: 42h bytes, C2h a zone, and the KDFX block of C8h
// bytes, here always behind eight zones. Keymaps: 28 bytes and eight tables, one a level. The rest is kept as it is.

import { extId, intId, shortIds, validId } from '../kurzweil-k2000/model/types.js';

export const HEAD = 24;
export const T = { MASTER: 100, INTONATION: 103, VELOCITY: 104, PRESSURE: 105, QA: 111, SONG: 112, EFFECT: 113, PROGRAM: 132, KEYMAP: 133, SAMPLE: 134, OLDSETUP: 135, SETUP: 137, STUDIO: 140, PRESET: 141 };
export const P = { HEAD: 0x158, LAYER: 0xf0, LAYERS: 32, KDFX: 0x30 };
export const S = { HEAD: 0x42, ZONE: 0xc2, ZONES: 8, ARP: 0x28 };
export const KDFX_SIZE = 0xc8;
const TABLE = 0x300, KEYS = 128;
export const K = { HEAD: 28, TABLE, LEVELS: 8, KEYS };
export const SIZE = {
  [T.PROGRAM]: HEAD + P.HEAD + P.LAYERS * P.LAYER, [T.SETUP]: HEAD + S.HEAD + S.ZONES * S.ZONE + KDFX_SIZE, [T.KEYMAP]: HEAD + K.HEAD + 8 * TABLE,
  [T.STUDIO]: HEAD + 372, [T.PRESET]: HEAD + 96, [T.EFFECT]: HEAD + 64, [T.INTONATION]: HEAD + 32, [T.VELOCITY]: HEAD + 16, [T.PRESSURE]: HEAD + 16, [T.QA]: HEAD + 64, [T.MASTER]: HEAD + 768,
};
const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
export const hexBytes = (s) => Uint8Array.from(s.match(/../g) || [], (x) => parseInt(x, 16));
const s16 = (d, a) => ((d[a] << 24) | (d[a + 1] << 16)) >> 16;
const put16 = (d, a, v) => { d[a] = v >> 8 & 255; d[a + 1] = v & 255; };

// ------------------------------------------------------------------ name and ID
export const NAME = { length: 16, help: 'Printable ASCII' };
export const nameOf = (d) => { let s = ''; for (let i = 0; i < 16 && d[i]; i++) s += String.fromCharCode(d[i]); return s; };
export function setName(d, name) { d.fill(0, 0, 17); [...String(name)].slice(0, 16).forEach((c, i) => { const v = c.charCodeAt(0); d[i] = v >= 32 && v < 127 ? v : 32; }); return d; }
export const idOf = (d) => d[18] << 8 | d[19];
export const lengthOf = (d) => d[20] << 8 | d[21];
export function label(d, name, id = 0) { setName(d, name); put16(d, 18, id); return d; }

// ------------------------------------------------------------------ programs
const SEG = { 0x08: 16, 0x09: 16, 0x0f: 8, 0x68: 8, 0x69: 8, 0x40: 32, 0x78: 32, 0x79: 32, 0x7a: 32 };
const segLength = (t) => SEG[t] ?? (t >= 0x10 && t < 0x18 ? 8 : t >= 0x18 && t < 0x20 ? 4 : (t >= 0x20 && t < 0x28) || (t >= 0x50 && t < 0x54) ? 16 : 0);
/** [offset, tag] of every segment of the expanded head and of a layer, in the OS's order. */
const placed = (tags) => { let a = 0; return tags.map((t) => { const x = [a, t]; a += segLength(t); return x; }); };
const HEAD_SEGS = placed([0x08, 0x11, 0x19, 0x15, 0x1b, 0x0f, 0x68, ...Array(18).fill(0x69), 0x10, 0x11, 0x18, 0x19, 0x14, 0x15, 0x1a, 0x1b, 0x78, 0x79, 0x7a]);
const LAYER_SEGS = placed([0x09, 0x10, 0x11, 0x18, 0x19, 0x14, 0x15, 0x1a, 0x1b, 0x20, 0x27, 0x21, 0x22, 0x23, 0x40, 0x50, 0x51, 0x52, 0x53]);
/** What the OS puts in for the KB3 segments of a program that has none. */
const KB3_START = { 0x78: hexBytes('7801244f500001f407000c13181c1f24'), 0x79: hexBytes('79000000000034') };
export const FXMODS = 18;
export const layersOf = (d) => Math.min(P.LAYERS, d[HEAD + 2]);
export const layerAt = (n) => HEAD + P.HEAD + n * P.LAYER;
export const isKb3 = (d) => !!(d[HEAD + 3] & 0x40);
export const hasKdfx = (d) => isKb3(d) || d.subarray(HEAD + 0x31, HEAD + 0x38).some(Boolean);
/** Where a layer stands in a K2600's or K2661's triple: 1, 2 or 3; 0 for a layer of its own. */
export const tripleAt = (d, n) => d[layerAt(n) + 6] >> 6;
const hasTriple = (d) => range(0, layersOf(d)).some((n) => tripleAt(d, n));
const EARLY = new Set([0x68, 0x69, 0x78, 0x79, 0x7a]);

/** A program in any form the unit or a file holds it (stored, READ or DUMP form) as an editor object, or null. */
export function readProgram(b, like = null) {
  if (b[0] !== 0x08 || b.length < 34) return null;
  const d = new Uint8Array(SIZE[T.PROGRAM]);
  const blank = (at, segs) => { for (const [o, t] of segs) { d[at + o] = t; if (KB3_START[t]) d.set(KB3_START[t], at + o); } };
  blank(HEAD, HEAD_SEGS);
  let i = 0, layer = -1, next = 0;
  while (i < b.length && b[i]) {
    const t = b[i], n = segLength(t);
    if (!n || i + n > b.length) return null;
    if (t === 0x09) { layer++; next = 0; if (layer >= P.LAYERS) return null; blank(layerAt(layer), LAYER_SEGS); }
    const segs = layer < 0 ? HEAD_SEGS : LAYER_SEGS, at = layer < 0 ? HEAD : layerAt(layer);
    // segments come in the OS's order: an 11 after the KDFX studio is the effects' ASR 2, one before it the program's own
    const k = t === 0x69 && layer < 0 ? (b[i + 1] >= 1 && b[i + 1] <= FXMODS ? 6 + b[i + 1] : next < 7 ? 7 : next) : segs.findIndex(([, x], j) => j >= next && x === t);
    if (k < 0 || k >= segs.length || segs[k][1] !== t) return null;
    d.set(b.subarray(i, i + n), at + segs[k][0]);
    next = k + 1; i += n;
  }
  if (layer < 0) return null;
  d[HEAD + 2] = layer + 1;
  if (like) d.set(like.subarray(0, HEAD), 0);
  return d;
}
/** FXMod n (1-18) counts as set when anything but its number is: the OS numbers it then, and drops it otherwise. */
const modAt = (n) => HEAD + P.KDFX + n * 8;
function numbered(d) { for (let n = 1; n <= FXMODS; n++) { const a = modAt(n); d[a + 1] = d.subarray(a + 2, a + 8).some(Boolean) ? n : 0; } return d; }

/** The program as the unit sends and takes it in DUMP, LOAD and WRITE. */
export function programForm(data) {
  const d = Uint8Array.from(data), triple = hasTriple(d), all = triple || hasKdfx(d), head = all ? P.HEAD : P.KDFX, n = layersOf(d), out = new Uint8Array(head + n * P.LAYER + 2);
  if (all) numbered(d);
  out.set(d.subarray(HEAD, HEAD + head), 0);
  out[1] = triple ? 5 : all ? 4 : 3;
  if (!all) out[3] &= ~0x40;
  out.set(d.subarray(HEAD + P.HEAD, HEAD + P.HEAD + n * P.LAYER), head);
  return out;
}
/** The program as the OS keeps it in memory: without the segments that say nothing. */
export function storedProgram(data) {
  const d = numbered(Uint8Array.from(data)), kdfx = d.subarray(HEAD + 0x31, HEAD + 0x38).some(Boolean), kb3 = isKb3(d), globals = !!(d[HEAD + 3] & 4), out = [];
  const some = (at, t) => d.subarray(at + 1, at + segLength(t)).some(Boolean), put = (at, t) => { for (let i = 0; i < segLength(t); i++) out.push(d[at + i]); };
  let v4 = kb3;
  HEAD_SEGS.forEach(([o, t], k) => {
    const at = HEAD + o;
    const keep = k === 0 || (k < 5 ? globals && some(at, t) : k === 5 ? some(at, t) : t >= 0x78 ? kb3 : kdfx && (t === 0x69 ? !!d[at + 1] : some(at, t)));
    if (keep) { put(at, t); if (EARLY.has(t)) v4 = true; }
  });
  let v3 = false;
  for (let n = 0; n < layersOf(d); n++) for (const [o, t] of LAYER_SEGS) {
    const at = layerAt(n) + o, always = t === 0x09 || t === 0x20 || t >= 0x40;
    const swapped = t === 0x11 || t === 0x19 || t === 0x15 || t === 0x1b;
    if (always || (!(globals && swapped) && some(at, t))) { put(at, t); if (t === 0x27) v3 = true; }
  }
  out[1] = hasTriple(d) ? 5 : v4 ? 4 : v3 ? 3 : 2;
  if (!v4) out[3] &= ~0x40;
  return Uint8Array.from([...out, 0, 0]);
}

// ------------------------------------------------------------------ setups
const ARP_START = hexBytes('0c740001020000400008004b0078006e75011800000000000000'); // what a stored setup leaves out as one FF
const zoneAt = (n) => HEAD + S.HEAD + n * S.ZONE;
export { zoneAt };
export const SETUP_KDFX = HEAD + S.HEAD + S.ZONES * S.ZONE;
export const zonesOf = (d) => Math.max(1, Math.min(S.ZONES, d[HEAD + 5]));
/** A setup as READ or DUMP sends it, or as a file stores it, as an editor object, or null. */
export function readSetup(b, like = null) {
  const n = b[5], full = S.HEAD + n * S.ZONE;
  if (!n || n > S.ZONES || b.length < S.ARP + 1) return null;
  const d = new Uint8Array(SIZE[T.SETUP]);
  if (b.length === full || b.length === full + KDFX_SIZE) {
    d.set(b.subarray(0, full), HEAD); d.set(b.subarray(full), SETUP_KDFX); put16(d, 20, b.length - full);
  } else {
    d.set(b.subarray(0, S.ARP), HEAD);
    let i = S.ARP;
    if (b[i] === 0xff) { d.set(ARP_START, HEAD + S.ARP); i++; } else { d.set(b.subarray(i, i + 26), HEAD + S.ARP); i += 26; }
    for (let z = 0; z < n; z++) {
      i += i & 1;
      const at = zoneAt(z);
      d.set(b.subarray(i, i + 0x22), at); i += 0x22;
      for (let k = 0; k < 10; k++) { const a = at + 0x22 + 4 * k; if (b[i] & 0x80) { d[a] = b[i++] & 127; d[a + 2] = 0x7f; } else { d.set(b.subarray(i, i + 4), a); i += 4; } }
      for (let k = 0; k < 20; k++) { const a = at + 0x4a + 6 * k; if (b[i] & 0x80) { d[a] = b[i++] & 127; d[a + 1] = 0x64; d[a + 4] = d[a + 5] = 0xff; } else { d.set(b.subarray(i, i + 6), a); i += 6; } }
      if (i > b.length) return null;
    }
    i += i & 1;
    if (b.length - i >= KDFX_SIZE) d.set(b.subarray(i, i + KDFX_SIZE), SETUP_KDFX);
    put16(d, 20, KDFX_SIZE);
  }
  for (let z = n; z < S.ZONES; z++) d.set(d.subarray(zoneAt(0), zoneAt(0) + S.ZONE), zoneAt(z)); // zones that are not in use yet start as the first
  if (like) d.set(like.subarray(0, 20), 0);
  return d;
}
export function setupForm(d) {
  const n = zonesOf(d), full = S.HEAD + n * S.ZONE, tail = lengthOf(d), out = new Uint8Array(full + tail);
  out.set(d.subarray(HEAD, HEAD + full), 0); out.set(d.subarray(SETUP_KDFX, SETUP_KDFX + tail), full);
  return out;
}

// ------------------------------------------------------------------ keymaps
export const entryAt = (level, key) => HEAD + K.HEAD + level * TABLE + key * 6;
/** Any keymap (whatever its entries leave out) as 8 levels of 128 entries {tuning s16, volume s8, sample s16, sub-sample u8}, or null. */
export function readKeymap(b, like = null) {
  if (b.length < K.HEAD) return null;
  const method = b[3], base = s16(b, 4), cents = s16(b, 6), count = s16(b, 8) + 1, size = b[11] || (method & 16 ? 2 : method & 8 ? 1 : 0) + (method & 4 ? 1 : 0) + (method & 2 ? 2 : 0) + (method & 1);
  if (b[2] || !size || cents <= 0 || count < 1 || count > 128) return null;
  const d = new Uint8Array(SIZE[T.KEYMAP]);
  d.set([b[0], b[1], 0, 0x17, 0, 0, 0, 100, 0, 127, 0, 6], HEAD);
  for (let l = 0; l < 8; l++) {
    const table = 12 + l * 2 + s16(b, 12 + l * 2);
    if (l && table === 10 + l * 2 + s16(b, 10 + l * 2)) d[22] |= 1 << l;
    for (let key = 0; key < KEYS; key++) {
      const e = Math.min(count - 1, key * 100 < base ? 0 : Math.floor(key * 100 / cents)); // as the OS does it
      let p = table + e * size, tuning = 0, volume = 0, sample = s16(b, 0), sub = 0;
      if (table < K.HEAD || p + size > b.length) return null;
      if (method & 16) { tuning = s16(b, p) - (method & 8 ? key * 100 : 0); p += 2; } else if (method & 8) tuning = b[p++] << 24 >> 24;
      if (method & 4) volume = b[p++];
      if (method & 2) { sample = method & 1 ? s16(b, p) : b[p]; p += method & 1 ? 2 : 1; }
      if (method & 3) sub = b[p++];
      const a = entryAt(l, key);
      put16(d, a, tuning); d[a + 2] = volume; put16(d, a + 3, sample); d[a + 5] = sub;
    }
  }
  if (like) d.set(like.subarray(0, 20), 0);
  return d;
}
/** The first and last level of the velocity zone level l belongs to: its levels share one table. */
export const levelStart = (d, l) => { let a = l; while (a > 0 && d[22] >> a & 1) a--; return a; };
export const levelEnd = (d, l) => { let a = l; while (a < 7 && d[22] >> (a + 1) & 1) a++; return a; };
export function keymapForm(d) {
  const starts = range(0, 8).map((l) => levelStart(d, l)), tables = [...new Set(starts)], out = new Uint8Array(K.HEAD + tables.length * TABLE);
  out.set(d.subarray(HEAD, HEAD + 12), 0);
  starts.forEach((s, l) => put16(out, 12 + l * 2, K.HEAD + tables.indexOf(s) * TABLE - (12 + l * 2)));
  tables.forEach((l, t) => out.set(d.subarray(entryAt(l, 0), entryAt(l, 0) + TABLE), K.HEAD + t * TABLE));
  return out;
}

// ------------------------------------------------------------------ any object
export function readObject(type, b, like = null) {
  if (type === T.PROGRAM) return readProgram(b, like);
  if (type === T.SETUP) return readSetup(b, like);
  if (type === T.KEYMAP) return readKeymap(b, like);
  if (!SIZE[type] || !b.length || b.length > SIZE[type] - HEAD) return null;
  const d = new Uint8Array(SIZE[type]);
  d.set(b, HEAD);
  if (like) d.set(like.subarray(0, 20), 0);
  put16(d, 20, b.length);
  return d;
}
export function objectForm(type, d) {
  if (type === T.PROGRAM) return programForm(d);
  if (type === T.SETUP) return setupForm(d);
  if (type === T.KEYMAP) return keymapForm(d);
  return d.slice(HEAD, HEAD + lengthOf(d));
}

// ------------------------------------------------------------------ values
const read = (d, a, t) => { switch (t & 7) { case 1: return d[a] << 24 >> 24; case 2: return s16(d, a); case 6: return d[a] << 8 | d[a + 1]; default: return d[a]; } };
const specs = new WeakMap();
/** A generated parameter [scope, offset, type, shift, width, ranges, display] ready to use: its values in order, and how each is shown. */
export function spec(row, LISTS) {
  let s = specs.get(row);
  if (s) return s;
  const [, , type, shift, width, ranges, show] = row, values = ranges.flatMap(([a, n]) => range(a, n + 1)), texts = typeof show === 'number' ? LISTS[show] : null;
  const plain = values.every((v, i) => !i || v === values[i - 1] + 1);
  s = { row, type, shift, width, values, texts, plain, obj: show?.obj ?? null, at: plain ? null : new Map(values.map((v, i) => [v, i])) };
  s.text = (v) => { const i = plain ? v - values[0] : s.at.get(v); return texts ? String(texts[i] ?? v).trim() : typeof show === 'string' ? show.replace('%d', v).replace('%%', '%') : show?.wide ? (show.wide.find((w) => w[0] === v)?.[1] ?? String(v)) : String(v); };
  s.get = (d, a) => (type & 8 ? d[a] >> shift & ((1 << width) - 1) : read(d, a, type));
  s.set = (d, a, v) => { if (type & 8) { const m = ((1 << width) - 1) << shift; d[a] = (d[a] & ~m) | (v << shift & m); } else if ((type & 3) === 2) put16(d, a, v); else d[a] = v & 255; };
  /** The position of the value held at a, for a control: the nearest one when it is none the unit offers. */
  s.index = (v) => { if (!plain) { const i = s.at.get(v); if (i !== undefined) return i; let b = 0; values.forEach((x, j) => { if (Math.abs(x - v) < Math.abs(values[b] - v)) b = j; }); return b; } return v; };
  specs.set(row, s);
  return s;
}
export { extId, intId, shortIds, validId, put16, s16 };
