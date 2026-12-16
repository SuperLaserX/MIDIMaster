// Wavetable processing (no DOM): level, offset, smoothing, band-limiting, morphing, spreading, randomizing, and the
// per-frame effects modelled on WaveEdit's Effect Editor (Synthesis Technology's E352 / E370 editor; its manual
// describes them: pre-gain, phase shift, harmonic shift, comb filter, ring modulation, Chebyshev wavefolding, sample &
// hold, quantization, slew limiter, low-pass, high-pass, post-gain; written here from those descriptions, no code of
// it is used). Frames are Float32Array cycles, -1..1 full scale; every function returns new arrays.

import { harmonics, fromHarmonics, bins, fromBins } from './fft.js';
import { peakOf, withFrames } from './table.js';

const TAU = 2 * Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------------ seeded random (results repeat for a seed)
/** A random generator from a 32-bit seed (mulberry32): () -> 0..1. */
export function rng(seed = 1) {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ level and offset
/** Frames scaled so the highest peak is `level` (per: 'table' one gain for all, keeping their balance; 'frame' each its own). */
export function normalize(frames, { level = 1, per = 'table' } = {}) {
  if (per === 'frame') return frames.map((f) => { const p = peakOf([f]); return p ? Float32Array.from(f, (v) => (v * level) / p) : Float32Array.from(f); });
  const p = peakOf(frames);
  return frames.map((f) => (p ? Float32Array.from(f, (v) => (v * level) / p) : Float32Array.from(f)));
}

/** Gain in dB. */
export const gain = (f, db) => { const g = 10 ** (db / 20); return Float32Array.from(f, (v) => v * g); };

/** The frame with its average (DC offset) taken out. */
export function removeDC(f) {
  let m = 0;
  for (let i = 0; i < f.length; i++) m += f[i];
  m /= f.length || 1;
  return Float32Array.from(f, (v) => v - m);
}

/** Samples past full scale clipped (the last step of WaveEdit's chain). */
export const clip = (f, top = 1) => Float32Array.from(f, (v) => clamp(v, -top, top));

/** Turned upside down. */
export const invert = (f) => Float32Array.from(f, (v) => -v);
/** Played backwards. */
export const reverse = (f) => Float32Array.from(f).reverse();
/** Started `n` samples later (n may be fractional: read between samples, around the cycle). */
export function rotate(f, n) {
  const len = f.length;
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const x = (((i + n) % len) + len) % len, a = Math.floor(x), u = x - a;
    out[i] = lerp(f[a], f[(a + 1) % len], u);
  }
  return out;
}

/** WaveEdit's "Cycle": a gentle slope over the cycle that takes away the jump from its last sample to its first. */
export function closeCycle(f) {
  const n = f.length;
  if (n < 3) return Float32Array.from(f);
  const next = 2 * f[n - 1] - f[n - 2]; // where the cycle would go next
  const jump = next - f[0];
  return Float32Array.from(f, (v, i) => v - (jump * i) / n);
}

/** Rotated so the cycle starts where its fundamental starts (its first harmonic at sine phase): frames line up. */
export function alignPhase(f) {
  const { re, im } = bins(f, 2);
  if (Math.hypot(re[1], im[1]) < 1e-9) return Float32Array.from(f);
  const ph = Math.atan2(im[1], re[1]) + Math.PI / 2; // 0 for a sine
  return rotate(f, (-ph / TAU) * f.length);
}

// ------------------------------------------------------------------ spectrum
/**
 * Only harmonics 1..`top` kept (and the offset unless dc is false). soft: a raised-cosine slope over the last
 * quarter instead of a brick wall (less ringing).
 */
export function bandLimit(f, top, { soft = false, dc = true } = {}) {
  const count = Math.floor(f.length / 2) + 1;
  const { re, im } = bins(f, count);
  for (let k = 0; k < count; k++) {
    let g = k <= top ? 1 : 0;
    if (soft && k <= top && top > 4) { const start = top * 0.75; if (k > start) g = 0.5 + 0.5 * Math.cos((Math.PI * (k - start)) / (top - start)); }
    if (k === 0 && !dc) g = 0;
    re[k] *= g; im[k] *= g;
  }
  return fromBins({ re, im }, f.length);
}

/** Harmonics below `bottom` taken out (a high-pass by harmonic number; the offset goes too). */
export function highPass(f, bottom) {
  const count = Math.floor(f.length / 2) + 1;
  const { re, im } = bins(f, count);
  for (let k = 0; k < Math.min(count, bottom); k++) { re[k] = 0; im[k] = 0; }
  return fromBins({ re, im }, f.length);
}

/** Smoothing: a gentle low-pass, amount 0..1 (0 none, 1 about the 8th harmonic). */
export function smooth(f, amount = 0.5) {
  const n = f.length;
  const count = Math.floor(n / 2) + 1;
  const cutoff = Math.max(1, (count - 1) * (1 - amount) ** 3 + 8 * amount);
  const { re, im } = bins(f, count);
  for (let k = 1; k < count; k++) { const g = 1 / Math.sqrt(1 + (k / cutoff) ** 4); re[k] *= g; im[k] *= g; }
  return fromBins({ re, im }, n);
}

/** Every harmonic's phase turned by `turn` cycles (0..1): WaveEdit's harmonic shift (the sound stays, the shape moves). */
export function harmonicShift(f, turn) {
  const count = Math.floor(f.length / 2) + 1;
  const { re, im } = bins(f, count);
  const c = Math.cos(TAU * turn), s = Math.sin(TAU * turn);
  for (let k = 1; k < count; k++) { const r = re[k], i = im[k]; re[k] = r * c - i * s; im[k] = r * s + i * c; }
  return fromBins({ re, im }, f.length);
}

/** Only odd (keep 'odd') or even ('even', with the fundamental) harmonics. */
export function keepHarmonics(f, keep) {
  const count = Math.floor(f.length / 2) + 1;
  const { re, im } = bins(f, count);
  for (let k = 2; k < count; k++) if ((keep === 'odd' && k % 2 === 0) || (keep === 'even' && k % 2 === 1)) { re[k] = 0; im[k] = 0; }
  return fromBins({ re, im }, f.length);
}

// ------------------------------------------------------------------ between two frames
/** A blend of two frames, t 0 (a) .. 1 (b). */
export const crossfade = (a, b, t) => Float32Array.from(a, (v, i) => lerp(v, b[i], t));

/**
 * A spectral blend: harmonic magnitudes blended, phases turned along the shorter way (a morph that does not thin
 * out half way as a crossfade of unlike shapes does).
 */
export function spectralMorph(a, b, t) {
  const count = Math.floor(a.length / 2) + 1;
  const A = harmonics(a, count), B = harmonics(b, count);
  const mag = new Float64Array(count), phase = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    mag[k] = lerp(A.mag[k], B.mag[k], t);
    let d = B.phase[k] - A.phase[k];
    d -= TAU * Math.round(d / TAU);
    // a harmonic missing on one side takes the other side's phase
    phase[k] = A.mag[k] < 1e-9 ? B.phase[k] : B.mag[k] < 1e-9 ? A.phase[k] : A.phase[k] + d * t;
  }
  // the offset keeps its sign
  const dcA = bins(a, 1).re[0], dcB = bins(b, 1).re[0];
  const out = fromHarmonics(mag, phase, a.length);
  const dc = lerp(dcA, dcB, t) - (mag[0] * (Math.cos(phase[0]) < 0 ? -1 : 1));
  for (let i = 0; i < out.length; i++) out[i] += dc;
  // turning phases can line harmonics up into a spike: the peak is kept within the two ends' peaks
  const top = Math.max(peakOf([a]), peakOf([b])), p = peakOf([out]);
  if (p > top && p > 0) for (let i = 0; i < out.length; i++) out[i] *= top / p;
  return out;
}

/** `count` frames going from a to b ('linear' crossfade or 'spectral'). */
export function morph(a, b, count, how = 'linear') {
  const mix = how === 'spectral' ? spectralMorph : crossfade;
  return Array.from({ length: count }, (_, k) => mix(a, b, count === 1 ? 0 : k / (count - 1)));
}

/**
 * Keyframes spread through `count` frames: keys [{at: 0..1, frame}] placed at their positions and the frames between
 * blended ('linear', 'spectral' or 'step': each key held until the next).
 */
export function spread(keys, count, how = 'linear') {
  const ks = keys.slice().sort((x, y) => x.at - y.at);
  if (!ks.length) throw new Error('Spreading needs at least one keyframe.');
  const mix = how === 'spectral' ? spectralMorph : crossfade;
  return Array.from({ length: count }, (_, k) => {
    const pos = count === 1 ? 0 : k / (count - 1);
    let i = ks.findIndex((x) => x.at >= pos);
    if (i < 0) return Float32Array.from(ks[ks.length - 1].frame);
    if (i === 0 || ks[i].at === pos) return Float32Array.from(ks[i].frame);
    const a = ks[i - 1], b = ks[i];
    if (how === 'step') return Float32Array.from(a.frame);
    return mix(a.frame, b.frame, (pos - a.at) / (b.at - a.at));
  });
}

/** Frames reversed in order (the table played from its end). */
export const reverseOrder = (frames) => frames.map((f) => Float32Array.from(f)).reverse();

/** The table and its way back (a ping-pong: 1 2 3 2), at most `max` frames (read evenly through it if longer). */
export function pingPong(frames) {
  return [...frames, ...frames.slice(1, -1).reverse()].map((f) => Float32Array.from(f));
}

// ------------------------------------------------------------------ randomize
/**
 * Frames moved toward randomness by `amount` 0..1 (seeded): 'harmonics' scales each harmonic at random, 'phases'
 * turns their phases (the sound stays, the shape changes), 'samples' adds band-limited noise.
 */
export function randomize(frames, { amount = 0.3, how = 'harmonics', seed = 1, top = 64 } = {}) {
  const r = rng(seed);
  return frames.map((f) => {
    const count = Math.floor(f.length / 2) + 1;
    const { mag, phase } = harmonics(f, count);
    if (how === 'samples') {
      const noise = new Float64Array(count), ph = new Float64Array(count);
      for (let k = 1; k < Math.min(count, top + 1); k++) { noise[k] = (r() * amount) / Math.sqrt(k); ph[k] = r() * TAU; }
      const n = fromHarmonics(noise, ph, f.length);
      return Float32Array.from(f, (v, i) => v + n[i]);
    }
    for (let k = 1; k < count; k++) {
      if (how === 'phases') phase[k] += (r() - 0.5) * TAU * amount;
      else mag[k] *= Math.max(0, 1 + (r() * 2 - 1) * amount * 2);
    }
    const out = fromHarmonics(mag, phase, f.length);
    const dc = bins(f, 1).re[0] - mag[0] * (Math.cos(phase[0]) < 0 ? -1 : 1);
    for (let i = 0; i < out.length; i++) out[i] += dc;
    return out;
  });
}

// ------------------------------------------------------------------ WaveEdit-style effects (amount 0..1 each)
/** Chebyshev-style fold: soft for small amounts, folding more as the amount grows. */
function chebyshev(f, a) {
  if (!a) return Float32Array.from(f);
  const k = 1 + a * 30;
  return Float32Array.from(f, (v) => Math.sin(k * Math.asin(clamp(v, -1, 1))));
}
function comb(f, a) {
  if (!a) return Float32Array.from(f);
  const n = f.length, d = Math.max(1, Math.round(a * n * 0.5)), fb = 0.4 + a * 0.5;
  const out = Float32Array.from(f);
  // a few times around the cycle so the feedback settles (the frame repeats)
  for (let pass = 0; pass < 4; pass++) for (let i = 0; i < n; i++) out[i] = f[i] + fb * out[(i - d + n * 4) % n];
  return out;
}
function sampleHold(f, a) {
  if (!a) return Float32Array.from(f);
  const step = Math.max(1, Math.round(1 + a * f.length / 16));
  return Float32Array.from(f, (_, i) => f[i - (i % step)]);
}
function quantizeBits(f, a) {
  if (!a) return Float32Array.from(f);
  const levels = Math.max(1, Math.round(2 ** (1 + (1 - a) * 11)));
  return Float32Array.from(f, (v) => Math.round(v * levels) / levels);
}
function slew(f, a) {
  if (!a) return Float32Array.from(f);
  const n = f.length, max = (1 - a) ** 3 * 2 + 4 / n;
  const out = new Float32Array(n);
  let y = f[n - 1];
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) { y += clamp(f[i] - y, -max, max); out[i] = y; }
  return out;
}

/** The effects, in WaveEdit's order (the order they are applied in when several are set). */
export const EFFECTS = [
  { id: 'preGain', label: 'Pre-gain', help: 'Gain before the other effects (up to +24 dB).', run: (f, a) => gain(f, a * 24) },
  { id: 'phaseShift', label: 'Phase shift', help: 'Moves the cycle in time.', run: (f, a) => rotate(f, a * f.length) },
  { id: 'harmonicShift', label: 'Harmonic shift', help: 'Turns every harmonic\'s phase: a new shape, the same sound until other effects follow.', run: (f, a) => harmonicShift(f, a) },
  { id: 'comb', label: 'Comb filter', help: 'Copies and delays the cycle with feedback.', run: comb },
  { id: 'ringMod', label: 'Ring modulation', help: 'Multiplies by a sine of 1 to 64 cycles.', run: (f, a) => { const k = 1 + Math.round(a * 63); return a ? Float32Array.from(f, (v, i) => v * Math.sin((TAU * k * i) / f.length)) : Float32Array.from(f); } },
  { id: 'chebyshev', label: 'Wavefolding', help: 'A Chebyshev-style folder: more harmonics as it grows.', run: chebyshev },
  { id: 'sampleHold', label: 'Sample & hold', help: 'Holds each value for a while: steps.', run: sampleHold },
  { id: 'quantize', label: 'Quantization', help: 'Fewer levels (from 12 bits down to 1).', run: quantizeBits },
  { id: 'slew', label: 'Slew limiter', help: 'Limits how fast the shape may change.', run: slew },
  { id: 'lowPass', label: 'Low-pass', help: 'Takes away harmonics from the top down.', run: (f, a) => (a ? bandLimit(f, Math.max(1, Math.round((f.length / 2) * (1 - a) ** 3))) : Float32Array.from(f)) },
  { id: 'highPass', label: 'High-pass', help: 'Takes away harmonics from the bottom up.', run: (f, a) => (a ? highPass(f, Math.max(1, Math.round(a * a * 64))) : Float32Array.from(f)) },
  { id: 'postGain', label: 'Post-gain', help: 'Gain after the other effects (down to -24 dB).', run: (f, a) => gain(f, -a * 24) },
];
export const effectById = (id) => EFFECTS.find((e) => e.id === id);

/** One effect on one frame at amount a (0..1); the result is clipped to full scale as WaveEdit's chain ends. */
export const applyEffect = (f, id, a) => clip(effectById(id).run(f, clamp(a, 0, 1)));

/**
 * An effect drawn across frames: amount from `from` on the first to `to` on the last (WaveEdit: "draw an effect
 * across many wavetables"), on frames [first, last] only.
 */
export function effectAcross(frames, id, { from = 0, to = 1, first = 0, last = frames.length - 1 } = {}) {
  return frames.map((f, k) => {
    if (k < first || k > last) return Float32Array.from(f);
    const t = last === first ? 1 : (k - first) / (last - first);
    return applyEffect(f, id, lerp(from, to, t));
  });
}

// ------------------------------------------------------------------ band-limited copies (a device's mip levels)
/** The cycle at length / 2^level with only the harmonics that length holds (for oscillators that read shorter copies at high notes). */
export function octaveCopy(f, level) {
  const len = f.length >> level;
  if (len < 2) throw new Error('Too short for that level.');
  const count = Math.floor(len / 2);
  const b = bins(f, count);
  return fromBins(b, len);
}

/** A table-level helper: run fn on each frame (index given), keeping the table's other fields. */
export const mapFrames = (t, fn, sel = null) => withFrames(t, t.frames.map((f, k) => (!sel || sel(k) ? fn(f, k) : Float32Array.from(f))));
