// The ES-1's sample coding: 32 samples in 32 bytes, an adaptive delta code that the unit's sound chip makes and plays (its
// program only moves the bytes). Worked out from the maker's own sound data; docs/devices/korg-es1.md, "Sample coding".
//
// A block, bits from the top: 16 first sample (exact); 6 start step (index); 6 lowest step; 4 range: every sample lies within
// first - R ... first + R - 1, R = 2 ^ (range + 1); 7: 2 bits kind of step (coarser from 0 to 3), 5 zero; 31 x 7: sign, 6 bits.
// A sample = the one before +/- code / 64 of the window N. N follows the codes: small ones make it smaller, large ones larger.
// A window that would leave the range is moved inside it.
//
// How exact: K 0-29 are whole numbers and fit the data without a miss. From 30 on, and for kinds 1-3, N is a formula that fits
// within about 1 %, so a decoded sample can differ from the unit's by that part of a step; the next block starts exact again.
export const BLOCK = 32, RATE = 32000;

const IMA = [34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327];
const HALF = [2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 20, 22, 24, 27, 29, 32];
const FULL = 216000; // where the four kinds meet
/** N by kind (0-3) and step index (0-63). */
export const WINDOW = [0, 1, 2, 3].map((kind) => Float64Array.from({ length: 64 }, (_, i) => (2 * (HALF[i] ?? IMA[i + 1 - 16] / 4)) ** (1 - kind / 4) * FULL ** (kind / 4)));
/** How the step index moves with a code 0-63. */
export const MOVE = Int8Array.from([...new Array(32).fill(-1), 1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 12, 13, 13, 14, 15, 16, 17, 18, 19]);

/** What code c (0-63) adds in a window of n. */
const size = (c, n) => (c === 0 ? 0 : n <= 256 ? Math.ceil(c * n / 64) : (c + 0.25) * n / 64);
const s16 = (v) => (v > 32767 ? 32767 : v < -32768 ? -32768 : v);

/** One step: the window and its middle from the sample before (x: its distance from the first). Sets st.n, st.mid, st.at. */
function aim(st, table, x, R) {
  let n = table[st.at], low = x - n <= -R, high = x + n >= R - 1;
  st.tight = low && high;
  if (st.tight) { // wider than the range
    if (st.at > 0) st.at--;
    n = Math.min(table[st.at], R);
  }
  low = x - n < -R; high = x + n > R - 1;
  st.n = n; st.mid = low && high ? 0 : low ? n - R : high ? R - 1 - n : x;
}
const follow = (st, c, from, to, lowest) => {
  const w = Math.min(c, 63, Math.floor(64 * Math.abs(to - from) / st.n));
  st.at = Math.max(lowest, Math.min(63, st.at + MOVE[w]));
};

/** Blocks -> 16-bit samples. count: how many of them count (default all). */
export function decode(bytes, count = Math.floor(bytes.length / BLOCK) * 32) {
  const out = new Int16Array(count), st = { at: 0, n: 0, mid: 0, tight: false };
  for (let b = 0, o = 0; o < count; b += BLOCK) {
    const first = (bytes[b] << 8 | bytes[b + 1]) << 16 >> 16, start = bytes[b + 2] >> 2, lowest = (bytes[b + 2] & 3) << 4 | bytes[b + 3] >> 4;
    const R = 2 ** ((bytes[b + 3] & 15) + 1), table = WINDOW[bytes[b + 4] >> 6];
    st.at = start;
    let x = 0;
    out[o++] = first;
    for (let k = 1; k < 32 && o < count; k++) {
      const bit = 7 * k, i = b + 4 + (bit >> 3), v = ((bytes[i] << 8 | (bytes[i + 1] ?? 0)) >> (9 - (bit & 7))) & 127, c = v & 63;
      aim(st, table, x, R);
      const to = st.mid + (v & 64 ? -1 : 1) * size(c, st.n);
      follow(st, c, x, to, lowest);
      x = to;
      out[o++] = s16(Math.round(first + x));
    }
  }
  return out;
}

/** Try one setting on a block: the sum of the squared errors (over `best`: given up), the codes into `codes`. */
function tryBlock(x, at, kind, start, lowest, R, best, codes, st) {
  const table = WINDOW[kind], first = x[at];
  st.at = start;
  let y = 0, sum = 0;
  for (let k = 1; k < 32; k++) {
    aim(st, table, y, R);
    if (st.tight) return Infinity; // the one place where the unit's own rule is not certain: never used
    const want = x[at + k] - first - st.mid, neg = want < 0, a = neg ? -want : want;
    let c = Math.min(63, Math.max(0, Math.round(a * 64 / st.n - (st.n > 256 ? 0.25 : 0.5))));
    if (c < 63 && Math.abs(size(c + 1, st.n) - a) < Math.abs(size(c, st.n) - a)) c++;
    else if (c > 0 && Math.abs(size(c - 1, st.n) - a) < Math.abs(size(c, st.n) - a)) c--;
    const to = st.mid + (neg ? -size(c, st.n) : size(c, st.n)), e = to - (x[at + k] - first);
    sum += e * e;
    if (sum >= best) return Infinity;
    codes[k] = (neg && c ? 64 : 0) | c;
    follow(st, c, y, to, lowest);
    y = to;
  }
  return sum;
}

/** 16-bit samples -> blocks (the last one filled with its last sample). onProgress(0-1) may return a Promise to wait for. */
export async function encode(samples, onProgress = null) {
  const blocks = Math.ceil(samples.length / 32), x = new Int16Array(blocks * 32), out = new Uint8Array(blocks * BLOCK), st = { at: 0, n: 0, mid: 0, tight: false };
  x.set(samples); x.fill(samples.at(-1) ?? 0, samples.length);
  let codes = new Uint8Array(32), keep = new Uint8Array(32), near = 24;
  for (let b = 0; b < blocks; b++) {
    const at = b * 32;
    let far = 0;
    for (let k = 1; k < 32; k++) { const d = x[at + k] - x[at]; far = Math.max(far, d < 0 ? -d : d + 1); }
    let least = 7; // smaller ranges are only for sounds that these settings hold just as well
    while (least < 15 && 2 ** (least + 1) < far) least++;
    let best = Infinity, use = null;
    const test = (kind, start, lowest) => {
      if (start < 0 || start > 63 || lowest < 0) return;
      for (let range = least; range < Math.min(16, least + 3); range++) {
        const sum = tryBlock(x, at, kind, start, lowest, 2 ** (range + 1), best, codes, st);
        if (sum < best) { best = sum; use = { kind, start, lowest, range }; [codes, keep] = [keep, codes]; return; }
        if (!st.tight) return; // a wider range would not change it
      }
    };
    test(0, near, near); test(0, near, 0);
    for (let start = 0; start < 64; start += 4) { test(0, start, start); test(0, start, 0); }
    if (best > 0) {
      for (let kind = 1; kind < 4; kind++) for (let start = 0; start < 64; start += 5) test(kind, start, start);
      for (const step of [2, 1]) { const { kind, start, lowest } = use; for (const s of [start - step, start + step]) { test(kind, s, kind || lowest === start ? s : lowest); if (!kind) { test(0, s, Math.max(0, s - 6)); test(0, s, Math.max(0, s - 14)); } } }
    }
    near = use.kind ? near : use.start;
    const o = b * BLOCK, first = x[at] & 0xffff;
    out[o] = first >> 8; out[o + 1] = first & 255; out[o + 2] = use.start << 2 | use.lowest >> 4; out[o + 3] = (use.lowest & 15) << 4 | use.range; out[o + 4] = use.kind << 6;
    for (let k = 1; k < 32; k++) { const bit = 7 * k, i = o + 4 + (bit >> 3), v = keep[k] << (9 - (bit & 7)); out[i] |= v >> 8; out[i + 1] |= v & 255; }
    if (onProgress && b % 512 === 511) await onProgress(b / blocks);
  }
  return out;
}
