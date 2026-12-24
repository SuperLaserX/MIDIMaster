// The generic wavetable (no DOM): what every tool, view and device converter shares.
//
//   table = { name, frameLength, frames: [Float32Array(frameLength) ...], device? }
//
// A frame is one cycle; samples are floats, full scale -1..1 (a device converter maps its own words to and from
// this). Every frame of a table has the same length. Nothing assumes a frame length: the tools work on any power of
// two from 32 to 4096 (fairwave's rule, "never hard-code 2048"), and a device states its own (def.wavetables).
// `device` is opaque data a converter keeps to write a table back as it came (a file's own header, its uuid...):
// tools that change samples keep it, so names and ids survive an edit.

import { harmonics, fromHarmonics, bins, fromBins, isPow2 } from './fft.js';

export const MIN_FRAME = 32;
export const MAX_FRAME = 4096;
/** The frame lengths a table may have (powers of two). */
export const FRAME_LENGTHS = [32, 64, 128, 256, 512, 1024, 2048, 4096];
/** The most frames the tools build or keep (the largest any listed device takes is 64; files may hold 256). */
export const MAX_FRAMES = 256;

/** A table of `count` frames of `frameLength` samples, each made by fill(frameIndex) or silent. */
export function createTable({ name = 'Untitled', frameLength = 2048, frames = 1, fill = null } = {}) {
  const list = Array.from({ length: frames }, (_, f) => {
    const x = fill ? fill(f) : null;
    return x ? Float32Array.from(x) : new Float32Array(frameLength);
  });
  return { name, frameLength, frames: list };
}

/** A sine table (one frame): the usual starting point. */
export const sineTable = (frameLength = 2048, name = 'Sine') =>
  createTable({ name, frameLength, frames: 1, fill: () => Float32Array.from({ length: frameLength }, (_, i) => Math.sin((2 * Math.PI * i) / frameLength)) });

/** A deep copy (frames copied; `device` kept as it is: it is never changed in place). */
export const cloneTable = (t) => ({ ...t, frames: t.frames.map((f) => Float32Array.from(f)) });

/** The same table with other frames (a tool's result), keeping its name, length and device data. */
export const withFrames = (t, frames) => ({ ...t, frames, frameLength: frames[0]?.length ?? t.frameLength });

/** Checks a table's shape; throws with what is wrong. */
export function checkTable(t) {
  if (!t || !Array.isArray(t.frames) || !t.frames.length) throw new Error('A wavetable needs at least one frame.');
  const n = t.frames[0].length;
  if (t.frames.some((f) => f.length !== n)) throw new Error('Every frame of a wavetable must have the same length.');
  if (t.frameLength !== n) throw new Error(`The frame length says ${t.frameLength} but the frames hold ${n} samples.`);
  return t;
}

/** The highest absolute sample of a table (or of some frames). */
export function peakOf(frames) {
  let p = 0;
  for (const f of frames) for (let i = 0; i < f.length; i++) { const a = Math.abs(f[i]); if (a > p) p = a; }
  return p;
}

/**
 * One cycle at another length, band-limited: its harmonics are kept up to the new length's Nyquist and nothing is
 * added (exact for a cycle; no aliasing when shortening). Lengthened, the cycle still passes through every sample it
 * had: its own Nyquist harmonic is kept, as a cosine. Same length: a copy.
 */
export function resampleCycle(x, length) {
  if (x.length === length) return Float32Array.from(x);
  if (!x.length) return new Float32Array(length);
  // harmonics below both Nyquists; shortening drops the bin at the new Nyquist (its phase is ambiguous there)
  const keep = length > x.length ? Math.min(Math.floor(x.length / 2) + 1, Math.ceil(length / 2)) : Math.max(1, Math.ceil(length / 2));
  const b = bins(x, keep);
  return fromBins(b, length);
}

/** A frame read between frames: position 0..frames-1, linearly blended (interpolate false: the nearest). */
export function frameAt(t, position, interpolate = true) {
  const n = t.frames.length;
  const p = Math.max(0, Math.min(n - 1, position));
  const a = Math.floor(p), b = Math.min(n - 1, a + 1), u = p - a;
  if (!interpolate || u === 0 || a === b) return Float32Array.from(t.frames[interpolate ? a : Math.round(p)]);
  const fa = t.frames[a], fb = t.frames[b];
  return Float32Array.from(fa, (v, i) => v + (fb[i] - v) * u);
}

/**
 * The table with `count` frames: frames read at evenly spaced positions through it. `how`: 'pick' takes the nearest
 * frames (what Korg's librarian calls decimating), 'blend' reads between them (an exact count, e.g. the Pro 3's 16).
 */
export function resizeFrames(t, count, how = 'pick') {
  const n = t.frames.length;
  if (count === n) return cloneTable(t);
  const frames = Array.from({ length: count }, (_, k) => {
    const pos = count === 1 ? 0 : (k * (n - 1)) / (count - 1);
    return how === 'pick' ? Float32Array.from(t.frames[Math.round(pos)]) : frameAt(t, pos, true);
  });
  return withFrames(t, frames);
}

/** The table at another frame length (each frame band-limited to it). */
export function resizeLength(t, length) {
  if (t.frameLength === length) return cloneTable(t);
  return withFrames(t, t.frames.map((f) => resampleCycle(f, length)));
}

/** Samples quantized to `bits` (signed integer words) and back to floats, clipped to full scale. */
export function quantizeFrame(x, bits) {
  const top = 2 ** (bits - 1);
  return Float32Array.from(x, (v) => Math.max(-top, Math.min(top - 1, Math.round(v * top))) / top);
}

/** Integer words of a frame at `bits` (signed), clipped: what a device stores. */
export function toWords(x, bits) {
  const top = 2 ** (bits - 1);
  return Int32Array.from(x, (v) => Math.max(-top, Math.min(top - 1, Math.round(v * top))));
}
/** Floats from signed integer words at `bits`. */
export const fromWords = (w, bits) => Float32Array.from(w, (v) => v / 2 ** (bits - 1));

export { harmonics, fromHarmonics, isPow2 };
