// The Alesis HR-16's and HR-16:B's memory as their SysEx memory dump carries it (OS v1.09 and v2.00, one layout): the
// 8-bit bytes from 8200h packed 7 into 8, the settings at fixed places, the patterns and songs in one heap from 8600h.
// Pure functions, used by alesis-hr16-common.js. Everything here was read from the units' own code and checked by
// running it (tools/alesis/emu/check_hr16.mjs). See docs/devices/alesis-hr16.md.
//
//   82C8 MIDI channel (0 omni) .. 82E6   the settings (alesis-hr16-model.js SETTINGS)
//   82E7 "B2.00"                         the HR-16:B writes its name and version here; 0 on an HR-16 v1.x
//   82FE 27 B5                           "memory in order": without it the unit clears everything when it restarts
//   8300 click sound, 8303 + 3 n         the drum set that plays (16 pads x 3 bytes)
//   8400 + 2 n                           pattern n (0-99): address, high byte first; 0: empty
//   84CA, 84CB = 64h                     song mode, as the unit itself is while it sends its memory
//   84CC                                 the pattern that was selected
//   84CD free start, 84CF free end, 84D1 free bytes (low byte first), 85CD-85D2 the same for the song page
//   8502 + 2 n                           song n (0-99)
//   8600                                 the heap: patterns in order, then songs in order, no gaps
//
// A pattern: total length (2, low first), beats + 1 (2 bytes BCD, low first), its drum set (48), the stream: hits (bits
// 4-6 loudness 0-7, bits 0-3 pad) and waits (80h + ticks, 96 a beat), ended by FFh. A pad: voice, volume (bits 0-6) and
// output (bit 7: 2), panning (bits 5-7: 0 right to 6 left) and pitch (bits 0-4, 16 = 0).
// A song: total length (2), its steps: a pattern 0-99, or 100 + n: the tempo 46 + n from here on; ended by FFh.
import { pack, unpack } from './alesis-sr16-memory.js';

export const BASE = 0x8200;
export const HEAP = 0x8600;
export const HEAD_SIZE = HEAP - BASE;
export const HEAP_SIZE = 0xff00 - HEAP;
export const TICKS = 96;
export const MAX_BEATS = 682;
export const MAX_STEPS = 254;
export const SET_SIZE = 48;
export const TEMPO_MIN = 46, TEMPO_MAX = 200;
export const HDR = [0xf0, 0x00, 0x00, 0x0e, 0x01];
export const isUnit = (r) => r?.[0] === 0xf0 && r[1] === 0 && r[2] === 0 && r[3] === 0x0e && r[4] === 0x01;
export const isMemory = (r) => isUnit(r) && r[5] === 0x00 && r.length > 1170 && r[r.length - 1] === 0xf7;
export { pack, unpack };

const at = (a) => a - BASE;
const be = (m, a) => (m[at(a)] << 8) | m[at(a) + 1];
const pp2 = (n) => String(n).padStart(2, '0');

/** True when the memory is an HR-16:B's (it writes a B before its version). */
export const isB = (mem) => mem[at(0x82e7)] === 0x42;
/** The pattern that was selected when the unit sent its memory. */
export const selectedOf = (head) => { const n = head[at(0x84ca)] === 0x64 ? head[at(0x84cc)] : head[at(0x84ca)]; return n < 100 ? n : 0; };

/** A memory dump's bytes -> { head, patterns: [bytes | null] x 100, songs: [bytes | null] x 100 }, or an error thrown. */
export function parseMemory(mem) {
  if (!mem || mem.length < HEAD_SIZE || mem[at(0x82fe)] !== 0x27 || mem[at(0x82ff)] !== 0xb5) throw new Error('This is not a whole HR-16 memory.');
  const item = (a, min, what) => {
    if (a < 0x100) return null; // (the unit looks at the high byte only)
    const p = at(a), n = p >= HEAD_SIZE && p + 2 <= mem.length ? mem[p] | (mem[p + 1] << 8) : 0;
    if (n < min || p + n > mem.length || mem[p + n - 1] !== 0xff) throw new Error(`The HR-16 memory is damaged (${what}).`);
    return mem.slice(p, p + n);
  };
  const patterns = Array.from({ length: 100 }, (_, n) => item(be(mem, 0x8400 + 2 * n), 53, `pattern ${pp2(n)}`));
  const songs = Array.from({ length: 100 }, (_, n) => { const s = item(be(mem, 0x8502 + 2 * n), 3, `song ${pp2(n)}`); return s && s.length > 3 ? s : null; });
  return { head: mem.slice(0, HEAD_SIZE), patterns, songs };
}

export const heapUsed = (m) => [...m.patterns, ...m.songs].reduce((a, x) => a + (x?.length ?? 0), 0);
/** Bytes the memory still holds (the unit keeps an empty pattern and song and its undo room for itself). */
export const heapRoom = (m) => HEAP_SIZE - heapUsed(m) - 80;
/**
 * Bytes left for patterns and songs before the unit gets into trouble. It plays a selected pattern by copying it to and
 * fro in the free memory: with less room than the pattern takes, selecting it on the unit spoils it.
 */
export const heapFree = (m) => heapRoom(m) - Math.max(0, ...m.patterns.map((x) => x?.length ?? 0));

const EMPTY_SONG = [3, 0, 0xff];
/** The bytes of a memory dump, laid out as the unit lays them out before it sends them. */
export function buildMemory(m) {
  if (heapRoom(m) < 0) throw new Error('The patterns and songs do not fit the HR-16\'s memory.');
  const head = Uint8Array.from(m.head);
  const parts = [];
  let a = HEAP;
  const put = (table, x) => {
    head[at(table)] = x ? a >> 8 : 0; head[at(table) + 1] = x ? a & 0xff : 0;
    if (x) { for (const v of x) parts.push(v); a += x.length; }
  };
  const selected = selectedOf(m.head);
  for (let n = 0; n < 100; n++) put(0x8400 + 2 * n, m.patterns[n]);
  put(0x84c8, null);
  put(0x8500, null);
  for (let n = 0; n < 99; n++) put(0x8502 + 2 * n, m.songs[n]);
  put(0x8502 + 2 * 99, m.songs[99] ?? EMPTY_SONG);
  head[at(0x84ca)] = 0x64; head[at(0x84cb)] = 0x64; head[at(0x84cc)] = selected;
  head[at(0x85ca)] = 99; head[at(0x85cb)] = 99; head[at(0x85d3)] = 0;
  const free = 0xff00 - a;
  const f = [a & 0xff, a >> 8, 0xff, 0xfe, free & 0xff, free >> 8];
  head.set(f, at(0x84cd)); head.set(f, at(0x85cd));
  head[at(0x82fe)] = 0x27; head[at(0x82ff)] = 0xb5;
  return Uint8Array.from([...head, ...parts, 0, 0, 0, 0, 0, 0, 0, 0]);
}

export const memoryMessage = (mem) => [...HDR, 0x00, ...pack(mem), 0xf7];
export const memoryOf = (raw) => unpack(raw.slice(6, -1));

// ---------------------------------------------------------------- patterns and songs
const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const bcd = (n) => ((Math.floor(n / 10) % 10) << 4) | (n % 10);
const unbcd = (v) => (v >> 4) * 10 + (v & 15);

/** -> { beats, set (48 bytes), hits: [{ tick, pad, vel }] } */
export function decodePattern(b) {
  const hits = [];
  let t = 0;
  for (let i = 52; i < b.length && b[i] !== 0xff; i++) { if (b[i] & 0x80) t += b[i] & 0x7f; else hits.push({ tick: t, pad: b[i] & 0x0f, vel: b[i] >> 4 }); }
  return { beats: Math.max(1, unbcd(b[2]) + 100 * unbcd(b[3]) - 1), set: b.slice(4, 52), hits };
}
export function encodePattern({ beats, set, hits }) {
  const n = clampInt(beats, 1, MAX_BEATS), total = n * TICKS, o = [];
  let t = 0;
  const wait = (to) => { while (t < to) { const k = Math.min(to - t, 126); o.push(0x80 | k); t += k; } };
  // one hit a pad and tick (the louder one), in time order
  const one = new Map();
  for (const h of hits) {
    const tick = Math.round(h.tick);
    if (tick < 0 || tick >= total || !(h.pad >= 0 && h.pad < 16)) continue;
    const k = tick * 16 + h.pad, v = clampInt(h.vel, 0, 7);
    if (!one.has(k)) one.set(k, { tick, pad: h.pad, v }); else one.get(k).v = Math.max(v, one.get(k).v);
  }
  for (const h of [...one.values()].sort((x, y) => x.tick - y.tick)) { wait(h.tick); o.push((h.v << 4) | h.pad); }
  wait(total);
  o.push(0xff);
  const len = 52 + o.length;
  return Uint8Array.from([len & 0xff, len >> 8, bcd((n + 1) % 100), bcd(Math.floor((n + 1) / 100)), ...set, ...o]);
}
/** The pattern with another drum set. */
export const withSet = (b, set) => { const x = Uint8Array.from(b); x.set(set, 4); return x; };

/** -> { steps: [{ pattern, bpm (0: as before) }], tail: bpm after the last pattern (0: none) } */
export function decodeSong(b) {
  const steps = [];
  let bpm = 0;
  for (let i = 2; i < b.length && b[i] !== 0xff; i++) { if (b[i] >= 100) bpm = b[i] - 100 + TEMPO_MIN; else { steps.push({ pattern: b[i], bpm }); bpm = 0; } }
  return { steps, tail: bpm };
}
export function encodeSong({ steps, tail = 0 }) {
  const o = [];
  const tempo = (v) => { if (v) o.push(clampInt(v, TEMPO_MIN, TEMPO_MAX) - TEMPO_MIN + 100); };
  for (const s of steps) { tempo(s.bpm); o.push(clampInt(s.pattern, 0, 99)); }
  tempo(tail);
  if (o.length > MAX_STEPS) throw new Error(`A song holds ${MAX_STEPS} steps; a tempo change takes one of them.`);
  const n = 3 + o.length;
  return Uint8Array.from([n & 0xff, n >> 8, ...o, 0xff]);
}
