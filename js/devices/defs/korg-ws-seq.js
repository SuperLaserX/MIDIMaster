// Korg Wavestation family: wave sequences. The unit keeps a bank's 32 sequences as a directory, a pool of 500 steps linked to each
// other (step 0 is the end of all of them) and the names; links, running times and modulation indexes are worked out here as the
// unit does it (C3347D, C3443E, C3468F in OS EX 3.19). The editor's own record is one sequence with its steps in a row:
//   0 name (8), 8 steps, 9 loop start, 10 loop end, 11 repeats, 12 direction, 13 start step, 14 mod source, 15 mod amount,
//   16 steps of 10 bytes: wave (2; the bank in the top two bits), semitone, fine, level, duration (2), crossfade (2), and the
//   modulation index, which settle() works out again after a change (sequences not touched keep the one they came with)

import { SIZE, COUNT, text, putText } from './korg-ws-codec.js';

export const POOL = 501, MAX_STEPS = 255, HEAD = 16, STEP = 10, SEQ_SIZE = HEAD + STEP * MAX_STEPS;
export const MAX_DURATION = 500, MAX_FADE = 998;
const DIR = 0, STEPS = 512, NAMES = STEPS + 16 * POOL;
const NONE = 0xffff, START = 0xfffe;
const s8 = (v) => (v << 24) >> 24;
const w16 = (d, o) => (d[o] << 8) | d[o + 1];
const p16 = (d, o, v) => { d[o] = (v >> 8) & 255; d[o + 1] = v & 255; };
export const stepAt = (i) => HEAD + STEP * i;
export const ROM_WAVE = 0x8000;
export const CARD_WAVE = 0xc000;
export const NEW_STEP = { wave: ROM_WAVE | 32, semi: 0, fine: 0, level: 99, dur: 24, xf: 0, idx: 127 };

/** The ROM's waves from 397 on (the EX's) are written 365 lower, with 72 on the semitone: [wave, semitone] both ways. */
const MORE = 365, FIRST_MORE = (ROM_WAVE | 32) + MORE, MARK = 72;
const written = (wave, semi) => (wave >= FIRST_MORE && wave >> 14 === 2 ? [wave - MORE, semi + MARK] : [wave, semi]);
const meant = (wave, semi) => (semi > 24 && wave >> 14 === 2 ? [wave + MORE, semi - MARK] : [wave, semi]);

export const getStep = (d, i) => { const o = stepAt(i), [wave, semi] = meant(w16(d, o), s8(d[o + 2])); return { wave, semi, fine: s8(d[o + 3]), level: d[o + 4], dur: w16(d, o + 5), xf: w16(d, o + 7), idx: d[o + 9] }; };
export function setStep(d, i, s) { const o = stepAt(i), [wave, semi] = written(s.wave, s.semi); p16(d, o, wave); d[o + 2] = semi & 255; d[o + 3] = s.fine & 255; d[o + 4] = s.level; p16(d, o + 5, s.dur); p16(d, o + 7, s.xf); d[o + 9] = s.idx ?? 127; return d; }
export const stepsOf = (d) => Array.from({ length: Math.min(MAX_STEPS, d[8]) }, (_, i) => getStep(d, i));
/** A record with these steps; the loop and the start step stay inside them. */
export function withSteps(d, steps) {
  const out = Uint8Array.from(d);
  out.fill(0, HEAD);
  steps.slice(0, MAX_STEPS).forEach((s, i) => setStep(out, i, s));
  out[8] = Math.min(MAX_STEPS, steps.length);
  const last = Math.max(0, out[8] - 1);
  for (const k of [9, 10, 13]) out[k] = Math.min(out[k], last);
  return out;
}
export function initSeq(name = 'INIT SEQ') {
  const d = putText(new Uint8Array(SEQ_SIZE), name, 0, 8);
  d[11] = 127;
  return settle(withSteps(d, [NEW_STEP]));
}

/** The longest crossfades the unit allows: a step is never in two of them at once. Changes the steps in place. */
export function limitFades(d, steps) {
  const forward = d[12] === 0 && d[11] > 0;
  let before = 0, room = 2 * (steps[0]?.dur ?? 0);
  steps.forEach((s, i) => {
    s.xf = Math.min(s.xf, 2 * s.dur - before);
    if (i + 1 < steps.length) s.xf = Math.min(s.xf, 2 * steps[i + 1].dur);
    before = s.xf;
    if (i === d[9] && i !== d[10]) room = 2 * s.dur - s.xf;
    if (forward && i === d[10]) s.xf = Math.min(s.xf, room);
    s.xf = Math.max(0, s.xf);
  });
  return steps;
}
/** The step's place in the modulation range, 0-127. */
function modIndex(d, i, n) {
  const amt = Math.abs(s8(d[15])), at = d[13];
  if (!amt) return 127;
  const q = Math.trunc(8191 / amt);
  return Math.min(127, Math.trunc(i < at ? ((at - i) * q) / at : ((i - at) * q) / Math.max(1, n - at)));
}

/** After a change: crossfades within what the unit allows, modulation indexes. In place. */
export function settle(d) {
  const steps = limitFades(d, stepsOf(d));
  steps.forEach((s, i) => { if (d[14] <= 3) s.idx = modIndex(d, i, steps.length); setStep(d, i, s); });
  return d;
}

/** The 32 records of a bank's block. */
export function unpackBank(b) {
  return Array.from({ length: COUNT.seq }, (_, n) => {
    const o = DIR + 16 * n, d = new Uint8Array(SEQ_SIZE), steps = [];
    d.set(b.slice(NAMES + 8 * n, NAMES + 8 * n + 8));
    d.set([b[o + 4], b[o + 5], b[o + 6] & 127, b[o + 6] >> 7, b[o + 7], b[o + 8] & 127, b[o + 9]], 9);
    for (let at = w16(b, o); at > 0 && at < POOL && steps.length < MAX_STEPS; at = w16(b, STEPS + 16 * at)) {
      const s = STEPS + 16 * at;
      const [wave, semi] = meant(w16(b, s + 6), s8(b[s + 8]));
      steps.push({ wave, semi, fine: s8(b[s + 9]), xf: w16(b, s + 10), dur: w16(b, s + 12), level: b[s + 14], idx: b[s + 15] });
    }
    steps.forEach((s, i) => setStep(d, i, s));
    d[8] = steps.length;
    return d;
  });
}
export const stepsUsed = (seqs) => seqs.reduce((n, d) => n + d[8], 0);
/** The block of 32 records; null when their steps do not fit. */
export function packBank(seqs) {
  if (stepsUsed(seqs) > POOL - 1) return null;
  const b = new Uint8Array(SIZE.seq);
  p16(b, STEPS, NONE); p16(b, STEPS + 4, NONE); p16(b, STEPS + 6, 31); p16(b, STEPS + 12, 5);
  let free = 1;
  seqs.forEach((d, n) => {
    const o = DIR + 16 * n, first = free, steps = stepsOf(d), count = steps.length;
    let total = 0, start = 0, faded = 0;
    b.set(d.slice(0, 8), NAMES + 8 * n);
    steps.forEach((s, i) => {
      const at = STEPS + 16 * (first + i);
      if (i === d[13]) start = total;
      total += s.dur;
      if (s.xf) faded = 1;
      p16(b, at, i + 1 < count ? first + i + 1 : 0); p16(b, at + 2, i ? first + i - 1 : 0);
      p16(b, at + 4, i === d[10] ? first + d[9] : i === d[9] ? START : NONE);
      const [wave, semi] = written(s.wave, s.semi);
      p16(b, at + 6, wave); b[at + 8] = semi & 255; b[at + 9] = s.fine & 255; p16(b, at + 10, s.xf); p16(b, at + 12, s.dur); b[at + 14] = s.level;
      b[at + 15] = s.idx;
    });
    total += Math.trunc((steps[count - 1]?.xf ?? 0) / 2);
    p16(b, o, count ? first : 0); p16(b, o + 2, count ? first + d[13] : 0);
    b.set([d[9], d[10], (d[11] & 127) | (d[12] << 7), d[13], (d[14] & 127) | (faded << 7), d[15]], o + 4);
    p16(b, o + 10, Math.trunc((s8(d[15]) * total) / 127)); p16(b, o + 12, start); p16(b, o + 14, total);
    free += count;
  });
  p16(b, STEPS + 2, free - 1);
  for (let i = free; i < POOL; i++) for (const k of [0, 2, 4]) p16(b, STEPS + 16 * i + k, NONE);
  return b;
}
export const seqName = (d) => text(d, 0, 8);
