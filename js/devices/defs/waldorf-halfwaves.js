// The waves of the Microwave family <-> the frames of the wavetable tools. A wave is 64 samples of 8 bits, 80h = 0: the
// first half of a cycle; the second half is the first one backwards and upside down, so a wave has sine harmonics only.
// A table is 61 positions, each a wave or "none" (the unit works it out between its neighbours); 61-63 are fixed.
// Used by waldorf-microwave-wavetable.js (Microwave 1) and waldorf-microwave2-wavetable.js (II, XT).

import { harmonics, fromHarmonics } from '../../core/wavetable/fft.js';

export const POSITIONS = 61;
export const NO_WAVE = -1;
export const FRAME = 128;
const HALF = FRAME / 2;
const LSB = 1 / 128;

/** A wave as a whole cycle. */
export function cycleOf(bytes) {
  const f = new Float32Array(FRAME);
  for (let i = 0; i < HALF; i++) { f[i] = (bytes[i] - 128) / 128; f[FRAME - 1 - i] = -f[i]; }
  return f;
}
const oddPart = (f) => Float32Array.from({ length: HALF }, (_, i) => (f[i] - f[FRAME - 1 - i]) / 2);
/** How much of a cycle (without its offset) the unit can play as it is, 0..1. */
export function oddShare(f) {
  const mean = f.reduce((a, b) => a + b, 0) / FRAME;
  let all = 0;
  for (const v of f) all += (v - mean) ** 2;
  let odd = 0;
  for (const v of oddPart(f)) odd += 2 * v * v;
  return all > 1e-9 ? odd / all : 1;
}
/** Half cycles for the unit: as drawn when the shapes allow it, else with the same harmonics, their phases changed. */
export function halvesOf(frames) {
  const asDrawn = frames.every((f) => oddShare(f) >= 0.9);
  return frames.map((f) => {
    let half;
    if (asDrawn) {
      half = f.every((v, i) => Math.abs(v + f[FRAME - 1 - i]) <= 1.01 * LSB) ? f.slice(0, HALF) : oddPart(f);
    } else {
      const { mag } = harmonics(f, HALF);
      mag[0] = 0;
      // fromHarmonics puts sample 0 at phase 0: half a sample early, so the odd part is read half a sample on
      const x = fromHarmonics(mag, Float64Array.from(mag, (_, k) => -Math.PI / 2 + (Math.PI * k) / FRAME), FRAME);
      const peak = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      const gain = peak(f) / (peak(x) || 1);
      half = Float32Array.from({ length: HALF }, (_, i) => x[i] * gain);
    }
    return Uint8Array.from(half, (v) => Math.max(0, Math.min(255, Math.round(v * 128) + 128)));
  });
}

/** Where n frames go: spread over the 61 positions, the first at 0 and the last at 60. */
export const spread = (n) => (n === 1 ? [0] : Array.from({ length: n }, (_, k) => Math.round((k * (POSITIONS - 1)) / (n - 1))));

/** A table in the unit's form: {list: 61 indexes into waves (or none), waves: [64 bytes]}, equal waves once. */
export function toUnit(table) {
  const halves = halvesOf(table.frames);
  const kept = table.device?.microwave;
  const at = kept?.length === halves.length ? kept : spread(halves.length);
  const waves = [];
  const index = new Map();
  const list = new Array(POSITIONS).fill(NO_WAVE);
  halves.forEach((w, k) => {
    const key = w.join();
    if (!index.has(key)) { index.set(key, waves.length); waves.push(w); }
    list[at[k]] = index.get(key);
  });
  if (list[POSITIONS - 1] === NO_WAVE) list[POSITIONS - 1] = list[at.at(-1)];
  return { list, waves };
}
/** The table of 61 wave numbers with the waves they name (a Map number -> 64 bytes; waves missing from it: null). */
export function fromUnit(list, waves, name) {
  const at = list.map((n, i) => (n === NO_WAVE ? -1 : i)).filter((i) => i >= 0);
  if (!at.length || at.some((i) => !waves.get(list[i]))) return null;
  return { name, frameLength: FRAME, frames: at.map((i) => cycleOf(waves.get(list[i]))), device: { microwave: at } };
}
