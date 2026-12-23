// The Alesis SR-16's memory as its SysEx memory dump carries it (OS v1.04): the 8-bit bytes from 8200h packed 7 into 8,
// the settings and drum sets at fixed places, and the patterns and songs in one heap from 8E00h. Pure functions, used
// by alesis-sr16.js. Everything here was read from the unit's own code and checked by running it
// (tools/alesis/emu/check_sr16.mjs). See docs/devices/alesis-sr16.md.
//
//   82C8 MIDI channel (0 omni) .. 82E7   the settings (alesis-sr16.js SETTINGS)
//   82FE 27 B5                           "memory in order": without it the unit clears everything when it restarts
//   8400 + 2 n                           pattern n (0-99: 00 A, 00 B, 01 A ...): address, high byte first; 0: empty
//   84CA, 84CB = 64h                     song mode, as the unit itself is while it sends its memory
//   84CD free start, 84CF free end, 84D1 free bytes (low byte first), 85CD-85D2 the same for the song page
//   8502 + 2 n                           song n (0-99)
//   86F8 + 36 n                          user drum set n (0-49): 12 pads x 3 bytes
//   8E00                                 the heap: patterns in order, then songs in order, no gaps
//
// A pattern: total length (2, low first), the fill's place less 3 (2), beats, drum set (bit 6: preset), name (8), the
// main stream, the fill stream. A stream: hits (bits 4-6 loudness 0-7, bits 0-3 pad 0-11) and waits (80h + ticks, 96 a
// beat), ended by FFh. A song: length (2), name (8), tempo, steps of 3 bytes (bit 7 preset, bits 1-6 pattern, bit 0 B;
// where its fill starts, 2 bytes, FFFFh: no fill), FFh.

export const BASE = 0x8200;
export const HEAP = 0x8e00;
export const HEAD_SIZE = HEAP - BASE;
export const HEAP_SIZE = 0x10000 - HEAP;
export const TICKS = 96;
export const MAX_BEATS = 128;
export const NONE = 0xffff;
export const EMPTY_SONG = Uint8Array.from([0x0c, 0, 0x4e, 0x4f, 0x20, 0x4e, 0x41, 0x4d, 0x45, 0x20, 0x00, 0xff]);

const HDR = [0xf0, 0x00, 0x00, 0x0e, 0x05];
export const isUnit = (r) => r?.[0] === 0xf0 && r[1] === 0 && r[2] === 0 && r[3] === 0x0e && r[4] === 0x05;
export const isMemory = (r) => isUnit(r) && r[5] === 0x00 && r.length > 3000 && r[r.length - 1] === 0xf7;

export function pack(d) {
  const o = [];
  for (let i = 0; i < d.length; i += 7) {
    let carry = 0, j = 0;
    for (; j < 7 && i + j < d.length; j++) { const v = d[i + j]; o.push(carry | (v >> (j + 1))); carry = (v << (6 - j)) & 0x7f; }
    o.push(carry);
  }
  return o;
}
export function unpack(b) {
  const o = [];
  for (let i = 0; i < b.length; i += 8) for (let j = 1; j < 8 && i + j < b.length; j++) o.push(((b[i + j - 1] << j) | (b[i + j] >> (7 - j))) & 0xff);
  return Uint8Array.from(o);
}

const at = (a) => a - BASE;
const be = (m, a) => (m[at(a)] << 8) | m[at(a) + 1];
const le = (m, a) => m[at(a)] | (m[at(a) + 1] << 8);

/** A memory dump's bytes -> { head, patterns: [bytes | null] x 100, songs: [bytes | null] x 100 }, or an error thrown. */
export function parseMemory(mem) {
  if (!mem || mem.length < HEAD_SIZE || mem[at(0x82fe)] !== 0x27 || mem[at(0x82ff)] !== 0xb5) throw new Error('This is not a whole SR-16 memory.');
  const item = (a, min, what) => {
    if (a < 0x100) return null; // (the unit looks at the high byte only)
    const p = at(a), n = p >= HEAD_SIZE && p + 2 <= mem.length ? le(mem, a) : 0;
    if (n < min || p + n > mem.length) throw new Error(`The SR-16 memory is damaged (${what}).`);
    return mem.slice(p, p + n);
  };
  const label = (n) => `${String(n >> 1).padStart(2, '0')}${n & 1 ? 'B' : 'A'}`;
  const patterns = Array.from({ length: 100 }, (_, n) => item(be(mem, 0x8400 + 2 * n), 16, `pattern ${label(n)}`));
  const songs = Array.from({ length: 100 }, (_, n) => item(be(mem, 0x8502 + 2 * n), 12, `song ${String(n).padStart(2, '0')}`));
  // (the unit makes an empty song 99 for itself while it sends)
  if (songs[99] && songs[99].length === 12 && songs[99].every((x, i) => x === EMPTY_SONG[i])) songs[99] = null;
  return { head: mem.slice(0, HEAD_SIZE), patterns, songs };
}

export const heapUsed = (m) => [...m.patterns, ...m.songs].reduce((a, x) => a + (x?.length ?? 0), 0);
/** Bytes the memory still holds (the unit keeps an empty song and a little more for itself). */
export const heapRoom = (m) => HEAP_SIZE - heapUsed(m) - 64;
/**
 * Bytes left for patterns and songs before the unit gets into trouble. It plays a selected pattern by copying it to and
 * fro in the free memory: with less room than the pattern takes, selecting it on the unit spoils it.
 */
export const heapFree = (m) => heapRoom(m) - Math.max(0, ...m.patterns.map((x) => x?.length ?? 0));

/** The bytes of a memory dump, laid out as the unit lays them out before it sends them. */
export function buildMemory(m) {
  if (heapRoom(m) < 0) throw new Error('The patterns and songs do not fit the SR-16\'s memory.');
  const head = Uint8Array.from(m.head);
  const parts = [];
  let a = HEAP;
  const put = (table, x) => {
    head[at(table)] = x ? a >> 8 : 0; head[at(table) + 1] = x ? a & 0xff : 0;
    if (x) { parts.push(...x); a += x.length; }
  };
  for (let n = 0; n < 100; n++) put(0x8400 + 2 * n, m.patterns[n]);
  put(0x84c8, null);
  put(0x8500, null);
  for (let n = 0; n < 99; n++) put(0x8502 + 2 * n, m.songs[n]);
  put(0x8502 + 2 * 99, m.songs[99] ?? EMPTY_SONG);
  head[at(0x84ca)] = 0x64; head[at(0x84cb)] = 0x64;
  head[at(0x85ca)] = 99; head[at(0x85cb)] = 99;
  const free = [a & 0xff, a >> 8, 0xff, 0xff, (0x10000 - a) & 0xff, (0x10000 - a) >> 8];
  head.set(free, at(0x84cd)); head.set(free, at(0x85cd));
  head[at(0x82fe)] = 0x27; head[at(0x82ff)] = 0xb5;
  return Uint8Array.from([...head, ...parts, 0xfe, 0xfe, 0xfe, 0xfe, 0xfe, 0xfe, 0x8c, 0xff]);
}

export const memoryMessage = (mem) => [...HDR, 0x00, ...pack(mem), 0xf7];
export const memoryOf = (raw) => unpack(raw.slice(6, -1));

// ---------------------------------------------------------------- patterns and songs
const clampByte = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const text8 = (b) => String.fromCharCode(...b).replace(/[^\x20-\x7e]/g, ' ');
const name8 = (s) => Array.from(String(s ?? '').padEnd(8).slice(0, 8), (c) => { const v = c.charCodeAt(0); return v < 0x20 || v > 0x7f ? 0x20 : v; });

function readStream(b, from) {
  const hits = [];
  let t = 0, i = from;
  for (; i < b.length && b[i] !== 0xff; i++) { if (b[i] & 0x80) t += b[i] & 0x7f; else hits.push({ tick: t, pad: b[i] & 0x0f, vel: b[i] >> 4 }); }
  return { hits, end: i + 1, ticks: t };
}
/** -> { name, beats, kit (bit 6: preset), main: [{ tick, pad, vel }], fill: [...] } */
export function decodePattern(b) {
  const main = readStream(b, 14), fill = readStream(b, 3 + (b[2] | (b[3] << 8)));
  return { name: text8(b.slice(6, 14)), beats: b[4], kit: b[5], main: main.hits, fill: fill.hits };
}
function writeStream(hits, total) {
  const o = [];
  let t = 0;
  const wait = (n) => { while (n > 0) { const k = Math.min(n, 126); o.push(0x80 | k); n -= k; } };
  // one hit a pad and tick (the louder one), in time order; hits of one tick keep their order
  const at1 = new Map();
  for (const h of hits) {
    const tick = Math.round(h.tick);
    if (tick < 0 || tick >= total || !(h.pad >= 0 && h.pad < 12)) continue;
    const k = tick * 16 + h.pad, v = clampByte(h.vel, 0, 7);
    if (!at1.has(k)) at1.set(k, { tick, pad: h.pad, v }); else at1.get(k).v = Math.max(v, at1.get(k).v);
  }
  const list = [...at1.values()].sort((x, y) => x.tick - y.tick);
  if (list[0]?.tick === 0) o.push(0x80);
  for (const h of list) { wait(h.tick - t); t = h.tick; o.push((h.v << 4) | h.pad); }
  wait(total - t);
  o.push(0xff);
  return o;
}
export function encodePattern(p) {
  const beats = clampByte(p.beats, 1, MAX_BEATS), total = beats * TICKS;
  const main = writeStream(p.main, total), fill = writeStream(p.fill, total);
  const n = 14 + main.length + fill.length, f = 11 + main.length;
  return Uint8Array.from([n & 0xff, n >> 8, f & 0xff, f >> 8, beats, p.kit, ...name8(p.name), ...main, ...fill]);
}
/** -> { name, tempo, steps: [{ preset, number, b, fill: null | ticks }] } */
export function decodeSong(b) {
  const steps = [];
  for (let i = 11; i + 2 < b.length && b[i] !== 0xff; i += 3) {
    const f = b[i + 1] | (b[i + 2] << 8);
    steps.push({ preset: b[i] >> 7, number: (b[i] >> 1) & 0x3f, b: b[i] & 1, fill: f === NONE ? null : f });
  }
  return { name: text8(b.slice(2, 10)), tempo: b[10], steps };
}
export function encodeSong(s) {
  const o = [];
  for (const x of s.steps) { const f = x.fill == null ? NONE : x.fill; o.push((x.preset ? 0x80 : 0) | ((x.number & 0x3f) << 1) | (x.b ? 1 : 0), f & 0xff, f >> 8); }
  const n = 12 + o.length;
  return Uint8Array.from([n & 0xff, n >> 8, ...name8(s.name), clampByte(s.tempo, 0, 255), ...o, 0xff]);
}
