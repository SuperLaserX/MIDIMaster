// The sound format of the Roland MS-1: R-DAC with 16 samples of one channel in 8 bytes. A frame is two big-endian halves of 32 bits with
// 8 samples each; the top bits of both select one of 31 rows. The order of the samples and their neighbours are those of the longer
// frames of the SP-808 (roland-rdac.js); the rows are the ones the OS 1.12 itself decodes; it adds half a step from steps of 4 up (tests/roland-ms1-emu.test.js).

const ALL = 0x7f, HALVES = 0x77, EVEN = 0x55, NONE = 0;
const row = (w0, w1, width, shift, add) => ({ w0: w0 * 2 ** 28, w1: w1 * 2 ** 28, width, shift: Array.isArray(shift) ? shift : Array(8).fill(shift), add });
const SEVEN = [3, 3, 3, 3, 3, 3, 3, 7];
/** width: bits of samples 0-7, from bit 0 up; shift: what one step is worth; add: the samples that add half of each neighbour (bit k = sample k). */
export const ROWS = [
  ...[0, 1, 2, 3, 4, 5].map((n) => row((n >> 2) * 4, (n & 3) * 4, [2, 4, 2, 5, 2, 4, 2, 9], 2 + n, ALL)),
  ...[6, 7, 8, 9, 10, 11].map((n) => row((n >> 2) * 4, (n & 3) * 4, [3, 4, 3, 5, 3, 4, 3, 5], n, HALVES)),
  ...[0, 1, 2, 3, 4, 5, 6].map((n) => row(12, 2 * n, [2, 3, 2, 5, 2, 3, 2, 10], n, ALL)), row(12, 14, [2, 4, 2, 5, 2, 4, 2, 8], 8, ALL),
  ...[0, 1, 2, 3, 4, 5].map((n) => row(14, 2 * n, [2, 4, 2, 6, 2, 4, 2, 7], 4 + n, ALL)), row(14, 12, [4, 3, 4, 3, 4, 3, 4, 4], [12, 13, 12, 13, 12, 13, 12, 12], NONE),
  row(14, 14, SEVEN, 0, ALL), row(14, 15, SEVEN, 1, ALL), row(15, 14, [2, 4, 2, 6, 2, 4, 2, 6], 10, HALVES), row(15, 15, [3, 4, 3, 4, 3, 4, 3, 4], 12, EVEN),
];
for (const r of ROWS) { r.at = r.width.map((_, k) => r.width.slice(0, k).reduce((a, b) => a + b, 0)); r.half = r.shift.map((s) => (s > 1 ? 1 << (s - 1) : 0)); }
/** The row of a frame, from the top four bits of its halves. */
export const rowOf = (h0, h1) => (h0 < 12 ? ROWS[(h0 >> 2) * 4 + (h1 >> 2)] : h0 < 14 ? ROWS[12 + (h1 >> 1)] : h1 < 14 ? ROWS[20 + (h1 >> 1)] : ROWS[27 + 2 * (h0 - 14) + (h1 - 14)]);

const ORDER = [7, 3, 1, 5, 0, 2, 4, 6], LEFT = [8, 8, 1, 8, 3, 3, 5, 8], RIGHT = [1, 3, 3, 7, 5, 7, 7, 8]; // 8: the sample before this half
export const FRAME = 8, FRAME_SAMPLES = 16;
const s16 = (v) => (v << 16) >> 16, S = new Int32Array(9);

/** n frames, one every `stride` bytes, into out; `state`: the last sample before them. Gives the new state. */
export function decodeFrames(bytes, at, n, stride, out, o = 0, state = 0) {
  S[8] = state;
  for (let f = 0; f < n; f++, at += stride) {
    const r = rowOf(bytes[at] >> 4, bytes[at + 4] >> 4);
    for (let half = 0; half < 2; half++, o += 8) {
      const a = at + 4 * half, w = ((bytes[a] << 24) | (bytes[a + 1] << 16) | (bytes[a + 2] << 8) | bytes[a + 3]) >>> 0;
      for (const k of ORDER) {
        const b = r.width[k]; let v = (((w >>> r.at[k]) << (32 - b)) >> (32 - b)) * (1 << r.shift[k]) + r.half[k];
        if ((r.add >> k) & 1) v += (S[LEFT[k]] >> 1) + (S[RIGHT[k]] >> 1);
        S[k] = s16(v);
      }
      for (let k = 0; k < 8; k++) out[o + k] = S[k];
      S[8] = S[7];
    }
  }
  return S[8];
}

const Q = new Int32Array(16), BEST = new Int32Array(16);
function tryRow(r, x, at, state, limit) {
  let err = 0; S[8] = state;
  for (let half = 0; half < 2; half++) {
    for (const k of ORDER) {
      const sh = r.shift[k], top = 1 << (r.width[k] - 1), step = 1 << sh; let base = r.half[k];
      if ((r.add >> k) & 1) base += (S[LEFT[k]] >> 1) + (S[RIGHT[k]] >> 1);
      base = s16(base);
      const want = x[at + 8 * half + k]; let q = (want - base + (step >> 1)) >> sh; q = q < -top ? -top : q >= top ? top - 1 : q;
      while (base + q * step > 32767) q--; while (base + q * step < -32768) q++; // past 16 bits a value would turn into its opposite
      const v = base + q * step, d = want - v; err += d * d; if (err > limit) return Infinity;
      S[k] = v; Q[8 * half + k] = q;
    }
    S[8] = S[7];
  }
  return err;
}
/** One channel (a multiple of 16 samples) to frames, one every `stride` bytes of out: for each frame the row with the smallest error. */
export function encodeFrames(x, out, at = 0, stride = FRAME, state = 0) {
  for (let i = 0; i + 16 <= x.length; i += 16, at += stride) {
    let best = Infinity, r = ROWS[0], next = 0;
    for (const one of ROWS) { const e = tryRow(one, x, i, state, best); if (e < best) { best = e; r = one; next = S[8]; BEST.set(Q); if (!e) break; } }
    for (let half = 0; half < 2; half++) {
      let w = half ? r.w1 : r.w0; for (let k = 0; k < 8; k++) w += (BEST[8 * half + k] & ((1 << r.width[k]) - 1)) * 2 ** r.at[k];
      for (let k = 0; k < 4; k++) out[at + 4 * half + k] = Math.floor(w / 2 ** (24 - 8 * k)) & 255;
    }
    state = next;
  }
  return state;
}

/** The bytes of a sample (stereo: a frame left, a frame right) as 16-bit channels. */
export function decode(bytes, stereo) {
  const n = Math.floor(bytes.length / (stereo ? 16 : 8));
  return (stereo ? [0, 8] : [0]).map((at) => { const x = new Int16Array(n * 16); decodeFrames(bytes, at, n, stereo ? 16 : 8, x); return x; });
}
/** One or two channels to bytes; the end is filled with silence up to a whole number of 16 bytes. */
export function encode(channels) {
  const n = Math.ceil(channels[0].length / 16), frames = channels.length > 1 ? n : n + (n & 1), out = new Uint8Array(frames * 8 * channels.length);
  channels.forEach((c, i) => { const x = new Int16Array(frames * 16); x.set(c.subarray(0, frames * 16)); encodeFrames(x, out, 8 * i, 8 * channels.length); });
  return out;
}
