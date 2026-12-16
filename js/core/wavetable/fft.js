// FFT and harmonics of single cycles (no DOM). A frame is one cycle: its DFT bins are its harmonics, bin k = harmonic k
// (k = 0 the DC offset). Lengths that are powers of two use a radix-2 FFT; other lengths (a WAV holding one cycle of
// 600 samples) use a direct DFT of only the bins asked for.

/** True for 1, 2, 4, 8 ... */
export const isPow2 = (n) => Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
/** The smallest power of two >= n. */
export const nextPow2 = (n) => { let p = 1; while (p < n) p *= 2; return p; };

const twiddles = new Map();
function table(n) {
  let t = twiddles.get(n);
  if (!t) {
    t = { cos: new Float64Array(n / 2), sin: new Float64Array(n / 2) };
    for (let i = 0; i < n / 2; i++) { t.cos[i] = Math.cos((2 * Math.PI * i) / n); t.sin[i] = Math.sin((2 * Math.PI * i) / n); }
    twiddles.set(n, t);
  }
  return t;
}

/** In-place complex FFT of re / im (Float64Array, a power-of-two length). inverse: the inverse, scaled by 1 / n. */
export function fft(re, im, inverse = false) {
  const n = re.length;
  if (!isPow2(n)) throw new Error(`FFT length ${n} is not a power of two`);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  const { cos, sin } = table(n);
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step], wi = sign * sin[k * step];
        const a = i + k, b = a + half;
        const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  return { re, im };
}

/**
 * The first `count` complex bins of a cycle x (any length), as amplitudes: a sine of peak 1 at harmonic k gives
 * |bin k| = 1 (bin 0 is the mean). {re, im} Float64Array(count). Bins past the cycle's Nyquist are 0.
 */
export function bins(x, count = Math.floor(x.length / 2) + 1) {
  const n = x.length;
  const re = new Float64Array(count), im = new Float64Array(count);
  const top = Math.min(count, Math.floor(n / 2) + 1);
  if (isPow2(n)) {
    const r = Float64Array.from(x), i = new Float64Array(n);
    fft(r, i);
    for (let k = 0; k < top; k++) { re[k] = r[k]; im[k] = i[k]; }
  } else {
    for (let k = 0; k < top; k++) {
      let sr = 0, si = 0;
      const w = (2 * Math.PI * k) / n;
      for (let t = 0; t < n; t++) { sr += x[t] * Math.cos(w * t); si -= x[t] * Math.sin(w * t); }
      re[k] = sr; im[k] = si;
    }
  }
  // amplitudes: DC / n, harmonic k (0 < k < n/2) 2 / n, Nyquist 1 / n
  for (let k = 0; k < top; k++) { const s = k === 0 || 2 * k === n ? 1 / n : 2 / n; re[k] *= s; im[k] *= s; }
  return { re, im };
}

/** A cycle of length n from amplitude bins {re, im} (as bins() gives them; bins past n/2 are dropped). */
export function fromBins({ re, im }, n) {
  if (isPow2(n)) {
    const r = new Float64Array(n), i = new Float64Array(n);
    const top = Math.min(re.length, Math.floor(n / 2) + 1);
    for (let k = 0; k < top; k++) {
      const s = k === 0 || 2 * k === n ? n : n / 2;
      r[k] = re[k] * s; i[k] = im[k] * s;
      if (k > 0 && 2 * k !== n) { r[n - k] = re[k] * s; i[n - k] = -im[k] * s; }
    }
    fft(r, i, true);
    return Float32Array.from(r);
  }
  const out = new Float32Array(n);
  const top = Math.min(re.length, Math.floor((n - 1) / 2) + 1);
  for (let t = 0; t < n; t++) {
    let v = re[0];
    for (let k = 1; k < top; k++) { const w = (2 * Math.PI * k * t) / n; v += re[k] * Math.cos(w) - im[k] * Math.sin(w); }
    out[t] = v;
  }
  return out;
}

/** Harmonic magnitudes and phases of a cycle: {mag, phase} Float64Array(count), mag[1] = 1 for a unit sine. */
export function harmonics(x, count = Math.floor(x.length / 2) + 1) {
  const { re, im } = bins(x, count);
  const mag = new Float64Array(count), phase = new Float64Array(count);
  for (let k = 0; k < count; k++) { mag[k] = Math.hypot(re[k], im[k]); phase[k] = Math.atan2(im[k], re[k]); }
  return { mag, phase };
}

/** A cycle of length n from harmonic magnitudes and phases (phase 0 = a cosine; -PI/2 = a sine). */
export function fromHarmonics(mag, phase, n) {
  const count = mag.length;
  const re = new Float64Array(count), im = new Float64Array(count);
  for (let k = 0; k < count; k++) { const p = phase ? phase[k] : -Math.PI / 2; re[k] = mag[k] * Math.cos(p); im[k] = mag[k] * Math.sin(p); }
  if (count) { re[0] = mag[0] * (phase && Math.cos(phase[0]) < 0 ? -1 : 1); im[0] = 0; }
  return fromBins({ re, im }, n);
}
