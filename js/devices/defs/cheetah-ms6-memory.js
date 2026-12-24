// The Cheetah MS-6's two memories and its two SysEx messages, from its OS 8 (HD63B03) and checked against it in an emulator
// (tools/cheetah/ms6_board.mjs, tests/cheetah-ms6-emu.test.js); docs/devices/cheetah-ms6.md. No DOM.
//
// `F0 36 02 00 kk <bytes as two nibbles, high first> F7`: kk 00 the 96 tones of banks 6 and 7, 01 the 64 performances of bank 8.
// The unit stores what it gets from the first place on, however many there are, and checks nothing: a message with the
// first k leaves the rest alone, one with more than there are places would run on into other memory.
export const TONE = 45, TONES = 96, PERF = 30, PERFS = 64, PARTS = 6, PART = 5, ROM_BANKS = 5, BANK = 64;
export const KINDS = {
  tones: { code: 0, size: TONE, count: TONES, word: 'tone', name: (i) => `${6 + (i >> 6)}-${number(i & 63)}` },
  perfs: { code: 1, size: PERF, count: PERFS, word: 'performance', name: (i) => `8-${number(i)}` },
};
/** Patch numbers as the panel has them: two digits of 1-8. */
export const number = (i) => `${(i >> 3) + 1}${(i & 7) + 1}`;
export const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0x36, 0x02, 0x00];
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x36 && raw[2] === 0x02 && raw[3] === 0x00 && raw[raw.length - 1] === 0xf7;
/** 'tones' or 'perfs' for a message with one to all of them, else null. */
export function kindOf(raw) {
  if (!isOwn(raw)) return null;
  const kind = ['tones', 'perfs'][raw[4]], K = KINDS[kind];
  if (!K) return null;
  const n = (raw.length - 6) / (2 * K.size);
  if (!Number.isInteger(n) || n < 1 || n > K.count) return null;
  for (let i = 5; i < raw.length - 1; i++) if (raw[i] > 15) return null;
  return kind;
}
export const isFull = (raw, kind) => kindOf(raw) === kind && raw.length === 6 + 2 * KINDS[kind].size * KINDS[kind].count;
/** The memory a message holds, from the first place on. */
export function bytesOf(raw) {
  const d = new Uint8Array((raw.length - 6) >> 1);
  for (let i = 0; i < d.length; i++) d[i] = (raw[5 + 2 * i] & 15) << 4 | (raw[6 + 2 * i] & 15);
  return d;
}
export function message(kind, d) {
  const K = KINDS[kind], n = d.length / K.size;
  if (!Number.isInteger(n) || n < 1 || n > K.count) throw new Error(`MS-6: ${n} ${K.word}s do not fit`);
  const out = new Uint8Array(6 + 2 * d.length);
  out.set(HEAD); out[4] = K.code; out[out.length - 1] = 0xf7;
  d.forEach((v, i) => { out[5 + 2 * i] = v >> 4; out[6 + 2 * i] = v & 15; });
  return out;
}
export const partFrom = (kind, d, i) => d.slice(i * KINDS[kind].size, (i + 1) * KINDS[kind].size);

// ------------------------------------------------------------------ what the unit makes of the bytes when it plays them
const s8 = (v) => (v > 127 ? v - 256 : v), within = (v, m) => (v <= m ? v : 0), signed = (v, m) => (Math.abs(s8(v)) <= m ? v : 0);
const FULL = { 3: 63, 4: 63, 15: 63, 16: 63, 17: 63, 18: 99, 19: 63, 20: 63, 23: 63, 25: 63, 26: 63, 27: 63, 28: 63, 30: 63, 31: 63, 32: 63, 33: 63, 36: 63, 38: 63, 40: 63 };
const SIGNED = { 5: 63, 6: 63, 7: 31, 8: 12, 10: 12, 11: 31, 21: 63, 41: 63, 44: 63 };
/** A tone with every value in range; a value out of it becomes the lowest one, as in the unit. */
export function tidyTone(d) {
  const o = Uint8Array.from({ length: TONE }, (_, i) => d[i] ?? 0), hi = (i) => o[i] >> 4, lo = (i) => o[i] & 15, one = (x) => ((x & 3) === 1 ? 1 : 2);
  for (const [i, m] of Object.entries(FULL)) o[i] = within(o[i], m);
  for (const [i, m] of Object.entries(SIGNED)) o[i] = signed(o[i], m);
  o[0] = Math.min(2, hi(0) & 3) << 4 | (o[0] & 3);
  if (o[1] <= 0x10) o[1] = 0x11;
  o[2] &= 0x33;
  for (const i of [9, 35, 39, 43]) o[i] &= 0x11;
  o[12] = one(hi(12)) << 4 | (o[12] & 1);
  o[13] = one(hi(13)) << 4 | one(lo(13));
  o[14] = Math.min(12, hi(14)) << 4 | Math.min(12, lo(14));
  o[22] = one(lo(22));
  o[37] &= 3;
  return o;
}
/** A performance as the unit takes it: an instrument that goes over the six voices gets none. */
export function tidyPerf(d) {
  const o = Uint8Array.from({ length: PERF }, (_, i) => d[i] ?? 0), digit = (x) => x >= 1 && x <= 8, note = (v) => (v >= 24 && v <= 119 ? v : 24);
  let sum = 0;
  for (let p = 0; p < PERF; p += PART) {
    const bank = o[p + 1] >> 4, voices = within(o[p + 1] & 15, PARTS);
    if (!digit(o[p] >> 4) || !digit(o[p] & 15)) o[p] = 0x11;
    sum += voices;
    o[p + 1] = (bank >= 1 && bank <= 7 ? bank : 1) << 4 | (sum > PARTS ? 0 : voices);
    if (bank === 7 && o[p] > 0x48) o[p] = 0x11; // 7-48 is the last tone; the unit would read on into other memory
    o[p + 2] = note(o[p + 2]); o[p + 3] = note(o[p + 3]);
  }
  return o;
}
export const tidy = { tones: tidyTone, perfs: tidyPerf };

// ------------------------------------------------------------------ start contents of our own
export function initTone() {
  const d = new Uint8Array(TONE);
  d.set([0x22, 0x88, 0x11]);
  d[11] = 3; d[12] = 0x20; d[13] = 0x22; d[14] = 0x22; d[15] = 32;
  d[18] = 60; d[19] = 10; d[21] = 20; d[22] = 2; d[23] = 32;
  d[24] = 0x04; d[26] = 32; d[27] = 63; d[28] = 14; // envelope 1: the volume
  d[29] = 0x04; d[31] = 34; d[32] = 30; d[33] = 14; d[35] = 0x11;
  d[38] = 44; d[40] = 55; d[42] = 0x40;
  return d;
}
/** One instrument with all six voices over the whole range; the others are ready on channels 2-6. */
export const initPerf = () => Uint8Array.from({ length: PERF }, (_, i) => { const p = Math.floor(i / PART); return [0x11, p ? 0x60 : 0x66, 24, 119, 0xf0 | p][i % PART]; });
export const INIT = { tones: initTone, perfs: initPerf };

// ------------------------------------------------------------------ the presets of a firmware file: 320 tones, banks 1-5
const ROM_SIZE = ROM_BANKS * BANK * TONE;
const inRange = (b, o) => {
  if (b[o] >> 4 > 2 || (b[o] & 15) > 3 || b[o + 2] & 0xcc || !b[o + 40]) return false; // no preset is silent: empty areas go fast
  for (const i in FULL) if (b[o + +i] > FULL[i]) return false;
  for (const i in SIGNED) if (Math.abs(s8(b[o + +i])) > SIGNED[i]) return false;
  for (const i of [9, 35, 39, 43]) if (b[o + i] & 0xee) return false;
  return (b[o + 14] >> 4) <= 12 && (b[o + 14] & 15) <= 12 && (b[o + 12] & 0xce) === 0;
};
/** The tones in one image of the EPROM, found by their form: 320 records of 45 bytes, every value in its range, few alike. */
export function findRomTones(image) {
  for (let at = 0; at + ROM_SIZE <= image.length; at++) {
    let n = 0;
    while (n < ROM_BANKS * BANK && inRange(image, at + n * TONE)) n++;
    if (n < ROM_BANKS * BANK) continue;
    const seen = new Set(); for (let i = 0; i < n; i++) seen.add(String(image.subarray(at + i * TONE, at + (i + 1) * TONE)));
    if (seen.size > n / 2) return image.slice(at, at + ROM_SIZE);
  }
  return null;
}

// ------------------------------------------------------------------ the editor's copy, a state per open device
const states = new WeakMap();
const fresh = () => ({ copy: null, at: 0, edits: new Map(), waiting: null, hear: false, into: false });
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, { tones: fresh(), perfs: fresh() });
  return states.get(key);
}
export const itemAt = (s, kind, i) => s.edits.get(i) ?? (s.copy ? partFrom(kind, s.copy, i) : INIT[kind]());
/** What was read becomes the copy; an edit that says the same is none. */
export function take(s, kind, d) {
  s.copy = Uint8Array.from(d); s.at = Date.now(); s.into = false;
  for (const [i, b] of [...s.edits]) if (same(b, partFrom(kind, s.copy, i))) s.edits.delete(i);
}
/** Put an item into the copy: the message that stores it (all places up to it), or null while the memory was not read. */
export function put(s, kind, i, d) {
  const b = tidy[kind](d);
  if (!s.copy && i) { s.edits.set(i, b); return null; }
  if (!s.copy) { s.edits.delete(0); return message(kind, b); }
  s.edits.set(i, b);
  return flush(s, kind);
}
/** Every edit into the copy, and the message up to the last one. */
export function flush(s, kind) {
  if (!s.copy || !s.edits.size) return null;
  const last = Math.max(...s.edits.keys()), size = KINDS[kind].size;
  for (const [i, b] of s.edits) s.copy.set(b, i * size);
  s.edits.clear();
  return message(kind, s.copy.subarray(0, (last + 1) * size));
}
