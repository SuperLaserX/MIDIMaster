// R-DAC as the Roland SP-808 and SP-808EX write it to their Zip disks: 16 samples of one channel in 12 bytes.
// The format was found by the SP-808 Disk Studio project. Parts of this file are derived from its source: ROWS is its mode table
// (rdac_modes.json, 252 entries) brought down to 31 rows, and the order of the samples, their neighbours, the rounding and the
// search for the row with the smallest error follow its rdac.py and rdac_enc.py. Its licence:
//
//   MIT License
//
//   Copyright (c) 2026 JunkSmithWizard (JSW) and Claude (Anthropic)
//
//   Permission is hereby granted, free of charge, to any person obtaining a copy
//   of this software and associated documentation files (the "Software"), to deal
//   in the Software without restriction, including without limitation the rights
//   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
//   copies of the Software, and to permit persons to whom the Software is
//   furnished to do so, subject to the following conditions:
//
//   The above copyright notice and this permission notice shall be included in all
//   copies or substantial portions of the Software.
//
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
//   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
//   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
//   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
//   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
//   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
//   SOFTWARE.
//
// A frame is six big-endian words. Words 0, 2, 4 hold samples 0-7 and words 1, 3, 5 hold samples 8-15. The top bits of words 0
// and 1 select the row. The fields of the eight samples lie one after the other from bit 0 of the last word upwards, each a
// signed number of `step`s. Sample 7 is a full value. Between the full values the others add to half of each neighbour.

/** Field widths of samples 0-7. */
const W = [
  [4, 6, 4, 7, 4, 6, 4, 11], [5, 6, 5, 7, 5, 6, 5, 7], [4, 5, 4, 7, 4, 5, 4, 12], [4, 6, 4, 7, 4, 6, 4, 10],
  [4, 6, 4, 8, 4, 6, 4, 9], [5, 6, 5, 6, 5, 6, 5, 6], [4, 6, 4, 8, 4, 6, 4, 8],
];
/** Which samples add their neighbours: all but 7, all but 3 and 7, the even ones, none (bit k = sample k). */
const ALL = 0x7f, HALVES = 0x77, EVEN = 0x55, NONE = 0;
const row = (w0, w1, w, shift, add, shifts = null) => ({ w0: w0 << 12, w1: w1 << 12, width: W[w], shift: shifts ?? Array(8).fill(shift), add });
export const ROWS = [
  ...[0, 1, 2, 3].map((n) => row(0, 4 * n, 0, n, ALL)), ...[0, 1].map((n) => row(4, 4 * n, 0, 4 + n, ALL)), ...[2, 3].map((n) => row(4, 4 * n, 1, 2 + n, HALVES)),
  ...[0, 1, 2, 3].map((n) => row(8, 4 * n, 1, 6 + n, HALVES)), ...[1, 2, 3, 4, 5].map((n) => row(12, 2 * n, 2, n - 1, ALL)), row(12, 12, 3, 6, ALL), row(12, 14, 4, 2, ALL),
  ...[0, 1, 2, 3, 4].map((n) => row(14, 2 * n, 4, 3 + n, ALL)), ...[0, 1, 2, 3, 4].map((n) => row(14, 10 + n, 5, 6 + n, EVEN)), row(14, 15, 5, 0, NONE, [11, 10, 11, 10, 11, 10, 11, 10]), row(15, 10, 6, 8, HALVES),
];
/** The row of a frame from the top four bits of words 0 and 1, or null where the unit has none. */
export function rowOf(h0, h1) {
  if (h0 < 12) return ROWS[(h0 >> 2) * 4 + (h1 >> 2)];
  if (h0 < 14) return h1 < 2 ? null : ROWS[11 + (h1 >> 1)];
  if (h1 < 10) return ROWS[19 + (h1 >> 1)];
  return h0 === 14 ? ROWS[14 + h1] : h1 === 10 ? ROWS[30] : null;
}
const AT = ROWS.map((r) => r.width.map((_, k) => r.width.slice(0, k).reduce((a, b) => a + b, 0)));
for (let i = 0; i < ROWS.length; i++) Object.assign(ROWS[i], { at: AT[i], half: r12(ROWS[i].shift) });
function r12(shift) { return shift.map((s) => (s ? 1 << (s - 1) : 0)); }

const ORDER = [7, 3, 1, 5, 0, 2, 4, 6];
/** The neighbours of a sample, 8 = the sample before this half. */
const LEFT = [8, 8, 1, 8, 3, 3, 5, 8], RIGHT = [1, 3, 3, 7, 5, 7, 7, 8];
export const FRAME = 12, FRAME_SAMPLES = 16;
const s16 = (v) => (v << 16) >> 16;

const S = new Int32Array(9);
/** n frames from bytes (every `stride` bytes one) into out; `state` = the last sample before them. Gives the new state. */
export function decodeFrames(bytes, at, n, stride, out, o = 0, state = 0) {
  S[8] = state;
  for (let f = 0; f < n; f++, at += stride) {
    const r = rowOf(bytes[at] >> 4, bytes[at + 2] >> 4);
    for (let half = 0; half < 2; half++, o += 8) {
      const a = at + 2 * half, lo = (bytes[a + 8] << 8) | bytes[a + 9], mid = (bytes[a + 4] << 8) | bytes[a + 5], hi = (bytes[a] << 8) | bytes[a + 1];
      if (!r) { for (let k = 0; k < 8; k++) S[k] = 0; } else {
        const low = lo + mid * 65536, high = mid + hi * 65536; // two views of the 48 bits, so that no field falls apart
        for (let i = 0; i < 8; i++) {
          const k = ORDER[i], w = r.width[k], p = r.at[k];
          const raw = (p < 16 ? Math.floor(low / 2 ** p) : Math.floor(high / 2 ** (p - 16))) & ((1 << w) - 1);
          let v = (((raw << (32 - w)) >> (32 - w)) << r.shift[k]) + r.half[k];
          if ((r.add >> k) & 1) v += (S[LEFT[k]] >> 1) + (S[RIGHT[k]] >> 1);
          S[k] = s16(v);
        }
      }
      for (let k = 0; k < 8; k++) out[o + k] = S[k];
      S[8] = S[7];
    }
  }
  return S[8];
}

const Q = new Int32Array(16), BEST = new Int32Array(16);
/** Codes 16 samples with one row: the squared error, or Infinity when it passes `limit`. The codes go to Q. */
function tryRow(r, x, at, state, limit) {
  let err = 0; S[8] = state;
  for (let half = 0; half < 2; half++) {
    for (let i = 0; i < 8; i++) {
      const k = ORDER[i], sh = r.shift[k], top = 1 << (r.width[k] - 1); let base = r.half[k];
      if ((r.add >> k) & 1) base += (S[LEFT[k]] >> 1) + (S[RIGHT[k]] >> 1);
      base = s16(base);
      const want = x[at + 8 * half + k], step = 1 << sh;
      let q = (want - base + (step >> 1)) >> sh; q = q < -top ? -top : q >= top ? top - 1 : q;
      // a value past 16 bits would turn into its opposite: stay inside
      while (base + q * step > 32767) q--; while (base + q * step < -32768) q++;
      const v = base + q * step, d = want - v; err += d * d; if (err > limit) return Infinity;
      S[k] = v; Q[8 * half + k] = q;
    }
    S[8] = S[7];
  }
  return err;
}
/** One channel (Int16Array, a multiple of 16 samples) to frames, `stride` bytes apart in `out`. Tries every row for each frame. */
export function encodeFrames(x, out, at = 0, stride = FRAME, state = 0) {
  for (let i = 0; i + 16 <= x.length; i += 16, at += stride) {
    let best = Infinity, r = ROWS[0], next = 0;
    for (const row of ROWS) { const e = tryRow(row, x, i, state, best); if (e < best) { best = e; r = row; next = S[8]; BEST.set(Q); if (!e) break; } }
    for (let half = 0; half < 2; half++) {
      const w = [0, 0, 0]; // from bit 0 upwards
      for (let k = 0; k < 8; k++) for (let b = 0; b < r.width[k]; b++) if ((BEST[8 * half + k] >> b) & 1) w[(r.at[k] + b) >> 4] |= 1 << ((r.at[k] + b) & 15);
      w[2] |= half ? r.w1 : r.w0;
      for (let k = 0; k < 3; k++) { out[at + 2 * half + 4 * k] = w[2 - k] >> 8; out[at + 2 * half + 4 * k + 1] = w[2 - k]; }
    }
    state = next;
  }
  return state;
}
