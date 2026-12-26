// Roland DEP-5 (digital effects processor, 1986): its data and its MIDI messages, without the firmware's tables
// (roland-dep5-fw.js, written by tools/roland/dep5/dep5_fw.mjs, which imports this file). The messages are those the program's
// own receiver takes (1BA7h, 1CEEh; docs/devices/roland-dep5.md). The unit has MIDI IN and THRU only: nothing is read back.
//
// A setting is 14 bytes, in the unit's own order (the current one at C003h, memory n at C27Ah + 14 x n):
export const O = {
  alg: 0,    // ALGORITHM, 0-255: the unit takes 11 ranges of it as algorithms 1-11
  sel: 1,    // reverb select 0-21, or the output 0-2 (algorithms 7-11)
  level: 2,  // output level 0-99
  low: 3, mid: 4, high: 5, // EQ, 0-255 = -12 to +12 dB
  time: 6,   // reverb time, or the feedback of the delay (algorithm 10)
  pre: 7,    // pre delay, or the delay time (algorithm 10)
  damp: 8,   // HF damp, or the gate time (algorithms 7-9, 11)
  q: 9, freq: 10, // of the middle band, 2-90 and 0-127
  fb: 11, rate: 12, depth: 13, // chorus
};
export const SIZE = 14;
export const MEMORIES = 99;
/** A plain setting of our own: a hall, flat EQ, no chorus. */
export const initial = () => Uint8Array.from([3, 7, 60, 123, 123, 123, 70, 60, 90, 7, 42, 0, 60, 60]);

// ------------------------------------------------------------------ messages (Roland's 1986 format, type 52h)
const nib = (v) => [v & 15, (v >> 4) & 15];
// the order of the values in an APR: four of one byte, then ten of two half bytes (the low half first)
const ONE = ['sel', 'level', 'q', 'freq'], TWO = ['low', 'mid', 'high', 'fb', 'rate', 'depth', 'alg', 'pre', 'time', 'damp'];
/** APR: the whole setting becomes the unit's current one. */
export const apr = (ch, d) => [0xf0, 0x41, 0x35, ch & 15, 0x52, 0x20, 0x01, ...ONE.map((k) => d[O[k]] & 0x7f), ...TWO.flatMap((k) => nib(d[O[k]])), 0xf7];
const pgr = (ch, m, op) => [0xf0, 0x41, 0x34, ch & 15, 0x52, 0x20, 0x00, 0x00, m & 0x7f, op, 0xf7];
/** PGR: recall memory m (0-98) / write the current setting into it. */
export const recall = (ch, m) => pgr(ch, m, 1);
export const write = (ch, m) => pgr(ch, m, 2);
/** BLD: the memory (0-98) of each of the 128 program changes. The unit takes the whole table only. */
export const bld = (ch, map) => [0xf0, 0x41, 0x37, ch & 15, 0x52, 0x30, 0x01, 0x00, 0x00, ...Array.from({ length: 128 }, (_, i) => map[i] & 0x7f), 0xf7];
/** OMNI ON (7Dh) or OFF (7Ch): a mode message on the unit's channel. */
export const omni = (ch, on) => [0xb0 | (ch & 15), on ? 0x7d : 0x7c, 0];

/** One message as {kind: 'apr' | 'pgr' | 'bld', ch, ...}; null for another, and for one the unit does not take. */
export function parse(raw) {
  const m = Array.from(raw || []), n = m.length;
  if (m[0] !== 0xf0 || m[1] !== 0x41 || m[4] !== 0x52 || m[n - 1] !== 0xf7 || m[3] > 15 || m.slice(1, -1).some((x) => x > 0x7f)) return null;
  const ch = m[3];
  if (m[2] === 0x34 && n === 11 && m[5] === 0x20 && !m[6] && !m[7] && m[8] < MEMORIES && (m[9] === 1 || m[9] === 2)) return { kind: 'pgr', ch, memory: m[8], op: m[9] };
  if (m[2] === 0x35 && n === 32 && m[5] === 0x20 && m[6] === 1) {
    const data = new Uint8Array(SIZE);
    ONE.forEach((k, i) => { data[O[k]] = m[7 + i]; });
    TWO.forEach((k, i) => { data[O[k]] = ((m[12 + 2 * i] & 15) << 4) | (m[11 + 2 * i] & 15); });
    return { kind: 'apr', ch, data };
  }
  if (m[2] === 0x37 && n === 138 && m[5] === 0x30 && m[6] === 1 && !m[7] && !m[8]) return { kind: 'bld', ch, map: m.slice(9, -1).map((x) => (x < MEMORIES ? x : 0)) };
  return null;
}
