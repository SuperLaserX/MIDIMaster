// Reverb types 17-32 of a D-50, D-550 or D-05: 188 bytes each, 94 words (low byte first), sent as 376 halves (low half first).
//   words 0-38    delay positions: position = 4000h - word, in samples at 32 kHz (delay = the difference of two positions)
//   words 39-93   gains: 12 bits signed, times 4^(range - 1), range in bits 12-13 (0: 1/1024), 2048 = 1.0
// Each word belongs to one step of the reverb chip's fixed program (DELAY_STEPS, GAIN_STEPS). How the steps form a
// reverb or a pair of delays, and the laws that give Roland's own values: docs/devices/roland-d50.md.

import { MODEL, ALEN, REVERB, REVERB_SIZE, dt1s, parse } from './roland-d50-sysex.js';
import { shortNote } from '../../core/ui/dom.js';
import { addrToInt, intToAddr, readBlock } from '../../core/midi/roland.js';

export const TYPE_BYTES = REVERB_SIZE / 2;
export const RATE = 32000;
const ONE = 2048;
export const DELAY_STEPS = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 14, 16, 21, 23, 27, 38, 40, 54, 55, 56, 57, 58, 59, 61, 65, 66, 68, 72, 74, 75, 78, 81, 82, 84, 89, 96, 119, 120];
export const GAIN_STEPS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 18, 19, 22, 25, 29, 45, 47, 56, 58, 59, 60, 61, 62, 63, 64, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 82, 83, 84, 85, 86, 87, 88, 90, 91, 94, 122, 125];
const D_AT = new Map(DELAY_STEPS.map((s, i) => [s, 2 * i]));
const G_AT = new Map(GAIN_STEPS.map((s, i) => [s, 2 * (39 + i)]));

const word = (x, o) => x[o] | x[o + 1] << 8;
const put = (x, o, w) => { x[o] = w & 255; x[o + 1] = w >> 8; };
export const position = (x, s) => (0x4000 - (word(x, D_AT.get(s)) & 0x3fff)) & 0x3fff;
export const setPosition = (x, s, v) => put(x, D_AT.get(s), (0x4000 - v) & 0x3fff);
const SCALE = [1 / 1024, 1, 4, 16];
export function gain(x, s) {
  const w = word(x, G_AT.get(s)), m = w & 0xfff;
  return (m & 0x800 ? m - 4096 : m) * SCALE[w >> 12 & 3];
}
export function setGain(x, s, v) {
  const a = Math.abs(v);
  const r = v === 0 ? 0 : a < 1 ? 0 : Math.round(a) < ONE ? 1 : 2;
  put(x, G_AT.get(s), v === 0 ? 0 : (Math.round(v / SCALE[r]) & 0xfff) | r << 12);
}

// ------------------------------------------------------------------ the reverb: four allpasses, then six combs
/** The combs, longest first: positions [start, end, output tap], gains [feedback, damping a, damping 1 - a, output, output]. */
const COMBS = [
  [96, 78, 119, 94, 90, 91, 86, 122], [89, 75, 56, 87, 84, 83, 59, 85], [84, 68, 59, 82, 77, 78, 62, 76],
  [81, 66, 57, 79, 73, 74, 60, 75], [74, 65, 58, 72, 69, 68, 61, 71], [72, 61, 82, 70, 66, 67, 64, 88],
];
/** The allpasses in the order of their positions: [start, end]. */
const ALLPASSES = [[9, 3], [12, 6], [16, 10], [21, 14]];
/** Pairs of positions one sample apart: a line starts where the one before it ended. */
const JOINS = [[9, 6], [12, 10], [16, 14], [89, 78], [84, 75], [81, 68], [74, 66], [72, 65], [96, 1], [1, 5], [5, 3]];
const DIFFUSION = [[7, -1], [8, -1], [10, 1], [13, 1], [14, -1], [18, 1], [19, -1], [22, 1]];
/** Early reflections in the order of their time: [position step, gain step, share, time]. */
const EARLY = [[54, 58, Math.SQRT1_2, 403], [55, 56, Math.SQRT1_2, 403], [40, 47, 1, 455], [38, 45, 1, 762], [23, 29, -1, 1079], [11, 15, 0.4, 1167], [7, 12, -0.8, 1584], [4, 11, -1, 2022], [120, 125, -1, 2165]];
const EARLY_FULL = 0.1491; // Roland's own level of the early reflections: shown as 100 %
const EARLY_STEP = 311; // the time step of their decay, at size 1
const END = 16327;
export const HIGH = 7000; // Hz: where every one of Roland's types has one high decay time for all six combs
const PREDELAY = 2, INPUT = 63;

const perSample = (rt) => 10 ** (-3 / RATE / rt);
const W = (2 * Math.PI * HIGH) / RATE;
const lowpass = (p) => (1 - p) / Math.sqrt(1 - 2 * p * Math.cos(W) + p * p);
/** The damping share 1 - a that lets `h` of HIGH through. */
function damping(h) {
  let lo = 0, hi = 0.98;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (lowpass(m) > h) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

/** {decay, high, early, diffusion, predelay} of a reverb type (seconds, seconds, 1 = Roland's, 0-1, samples), or null for another kind. */
export function readReverb(x) {
  const P = (s) => position(x, s), G = (s) => gain(x, s);
  if (P(61) !== END || G(4) || G(6) || G(25) || G(5) !== ONE) return null;
  if (JOINS.some(([a, b]) => P(a) !== P(b) + 1)) return null;
  const ap = G(10);
  if (ap < 0 || DIFFUSION.some(([s, sign]) => G(s) !== sign * ap)) return null;
  const lines = COMBS.map(([w, r, , fb, a, p, o1, o2]) => ({ n: P(r) - P(w), g: -G(fb) / ONE, a: G(a), p: G(p), same: G(o1) === G(o2) }));
  if (lines.some((l) => l.n < 8 || l.g <= 0 || l.g >= 1 || !l.same || Math.abs(l.a + l.p - ONE) > 1)) return null;
  const ns = lines.map((l) => l.n);
  const decay = decayOf(ns, lines.map((l) => l.g * ONE));
  if (Number.isNaN(decay)) return null;
  if (P(PREDELAY) >= P(21) || EARLY.some(([s]) => P(s) >= P(21))) return null;
  const high = highOf(ns, lines.map((l) => l.p), decay);
  const early = earlyOf(x, decay, EARLY.map(([, g]) => G(g)));
  return { decay, high, early, diffusion: ap / ONE, predelay: P(PREDELAY) };
}
/** From one early reflection to the next: twice the decay of the reverb, over a time step that grows with the size. */
const earlyFall = (x, decay) => perSample(decay) ** (2 * EARLY_STEP * (position(x, 40) / 455));

const feedback = (n, decay) => Math.min(ONE - 1, Math.round(ONE * perSample(decay) ** n));
/** The damping 1 - a (2048 = 1) of a comb of n samples: Roland's metallic types have it below 1 too. */
function dampingOf(n, decay, high) {
  const d = ONE * damping(Math.min(1, perSample(high) / perSample(decay)) ** n);
  return d < 1 ? Math.max(1 / 1024, Math.round(d * 1024) / 1024) : Math.round(d);
}
const lengths = (x) => COMBS.map(([w, r]) => position(x, r) - position(x, w));

/** Decay time into a reverb type: feedbacks, comb outputs, input and early reflections by Roland's laws. */
function setDecay(x, decay, early) {
  const gs = lengths(x).map((n, i) => { const g = feedback(n, decay); setGain(x, COMBS[i][3], -g); return g / ONE; });
  const g0 = gs[5];
  COMBS.forEach(([, , , , , , o1, o2], i) => { const v = Math.round(ONE * Math.sqrt((1 + gs[i]) / (1 + g0))); setGain(x, o1, v); setGain(x, o2, v); });
  setGain(x, INPUT, Math.round(ONE * 0.5 * (g0 < 0.9 ? (1 - g0) ** 0.25 : 10 ** 0.25 * Math.sqrt(1 - g0))));
  setEarly(x, early, decay);
}
function setHigh(x, decay, high) {
  lengths(x).forEach((n, i) => {
    const p = high >= decay ? 0 : dampingOf(n, decay, high);
    setGain(x, COMBS[i][5], p); setGain(x, COMBS[i][4], p < 1 ? ONE - Math.ceil(p) : ONE - p);
  });
}
const earlyGains = (x, level, decay) => { const fall = earlyFall(x, decay); return EARLY.map(([, , share], i) => Math.round(ONE * EARLY_FULL * level * share * fall ** (i + 1))); };
function setEarly(x, level, decay) { earlyGains(x, level, decay).forEach((v, i) => setGain(x, EARLY[i][1], v)); }
function earlyOf(x, decay, gains) {
  const fall = earlyFall(x, decay);
  return gains.reduce((n, v) => n + Math.abs(v), 0) / (ONE * EARLY_FULL * EARLY.reduce((n, [, , share], i) => n + Math.abs(share) * fall ** (i + 1), 0));
}
/** Change some of what readReverb gives; the high decay keeps its share of the decay unless it is given. */
export function writeReverb(x, to) {
  const now = readReverb(x);
  if (!now) return false;
  if (to.predelay !== undefined) setPosition(x, PREDELAY, Math.max(2, Math.min(position(x, 21) - 1, Math.round(to.predelay))));
  if (to.diffusion !== undefined) DIFFUSION.forEach(([s, sign]) => setGain(x, s, sign * Math.round(ONE * to.diffusion)));
  const decay = to.decay ?? now.decay;
  if (to.decay !== undefined) setDecay(x, decay, to.early ?? now.early);
  else if (to.early !== undefined) setEarly(x, to.early, decay);
  if (to.decay !== undefined || to.high !== undefined) setHigh(x, decay, Math.min(decay, to.high ?? (now.high / now.decay) * decay));
  return true;
}

// The gains are whole numbers of 1/2048: with short combs or long decays not every hundredth of a second exists. The
// controls therefore step through the values a type can hold, each of which reads back as itself.
/** Of the wanted values those that are nearest to what `kept` says is left of them. */
function steps(wanted, kept) {
  const out = [];
  let off = 0;
  for (const v of wanted) {
    const d = Math.abs(kept(v) - v);
    if (!(d < v * 0.2 || d === 0)) continue;
    if (out.length && v - out.at(-1) <= 2 * Math.max(d, off) * 1.01) continue;
    out.push(v); off = d;
  }
  return out;
}
const SECONDS = [[2, 0.01], [5, 0.02], [10, 0.1], [20, 0.5], [65, 1]].reduce((out, [to, by]) => { while (out.at(-1) < to - by / 2) out.push(Math.round((out.at(-1) + by) * 100) / 100); return out; }, [0.05]);
const cache = new Map();
function cached(key, make) {
  if (!cache.has(key)) { if (cache.size > 60) cache.clear(); cache.set(key, make()); }
  return cache.get(key);
}
const decayOf = (ns, gs) => {
  if (gs.some((g) => g < 1 || g >= ONE)) return NaN;
  const rts = ns.map((n, i) => (-3 * n) / RATE / Math.log10(gs[i] / ONE));
  const all = (-3 * ns.reduce((a, b) => a + b, 0)) / RATE / gs.reduce((a, g) => a + Math.log10(g / ONE), 0);
  return Math.max(...rts) - Math.min(...rts) > all * 0.15 ? NaN : all;
};
const highOf = (ns, ps, decay) => 1 / (1 / decay - (ps.reduce((a, p) => a + Math.log10(lowpass(p / ONE)), 0) / ns.reduce((a, b) => a + b, 0)) * RATE / 3);
export function decaySteps(x) {
  const ns = lengths(x);
  return cached(`d${ns}`, () => steps(SECONDS.filter((v) => v >= 0.1), (v) => decayOf(ns, ns.map((n) => feedback(n, v)))));
}
export function highSteps(x) {
  const ns = lengths(x), { decay } = readReverb(x);
  return cached(`h${ns}/${decay}`, () => {
    const list = steps(SECONDS.filter((v) => v < decay * 0.995), (v) => highOf(ns, ns.map((n) => dampingOf(n, decay, v)), decay));
    while (list.length && decay - list.at(-1) <= 2.02 * Math.abs(highOf(ns, ns.map((n) => dampingOf(n, decay, list.at(-1))), decay) - list.at(-1))) list.pop();
    return [...list, decay]; // no damping at all
  });
}
export function earlySteps(x) {
  const { decay } = readReverb(x);
  return cached(`e${position(x, 40)}/${decay}`, () => steps(Array.from({ length: 201 }, (_, i) => i / 100), (v) => earlyOf(x, decay, earlyGains(x, v, decay))));
}
const nearest = (list, v) => list.reduce((best, w, i) => (Math.abs(w - v) < Math.abs(list[best] - v) ? i : best), 0);

/** The lines lie as in a reverb, whatever its gains are. */
export const reverbLines = (x) => position(x, 61) === END && JOINS.every(([a, b]) => position(x, a) === position(x, b) + 1);
/** The part of a type that feeds itself with a gain of 1 or more, so that its sound never dies away, or null. */
export function growing(x) {
  const G = (s) => Math.abs(gain(x, s));
  for (const [i, [, , , fb, a, p]] of COMBS.entries()) if (G(p) >= ONE || G(fb) * G(a) >= (ONE - G(p)) * ONE && G(fb) > 0) return `comb ${i + 1} (step ${fb})`;
  const ap = reverbLines(x) && DIFFUSION.find(([s]) => G(s) >= ONE);
  if (ap) return `an allpass (step ${ap[0]})`;
  return readDelay(x) && G(5) * G(25) >= ONE * ONE ? 'the delay (steps 5 and 25)' : null;
}

/** A reverb type from the lengths of its lines (samples), by the same laws. */
export function buildReverb({ combs, allpasses, size, predelay, decay, high, diffusion, early = 1, level3 = 0 }) {
  const x = new Uint8Array(TYPE_BYTES);
  const P = (s, v) => setPosition(x, s, v), Q = (s) => position(x, s);
  P(27, 1); P(61, END);
  let end = END;
  const joined = new Map(JOINS.map(([a, b]) => [a, b])); // start -> the end before it
  for (let i = 5; i >= 0; i--) {
    const [w, , tap] = COMBS[i];
    P(w, end - combs[i]); P(tap, Q(w) + Math.floor(combs[i] / 2));
    end = Q(w) - 1; P(joined.get(w), end);
  }
  P(5, Q(1) - 1); P(3, Q(1) - 2);
  ALLPASSES.forEach(([w, r], i) => { P(w, Q(r) - allpasses[i]); if (joined.has(w)) P(joined.get(w), Q(w) - 1); });
  for (const [s, , , t] of EARLY) P(s, Math.trunc(t * size));
  P(PREDELAY, predelay);
  for (const s of [2, 5, 9]) setGain(x, s, ONE);
  setGain(x, 3, level3);
  DIFFUSION.forEach(([s, sign]) => setGain(x, s, sign * Math.round(ONE * diffusion)));
  setDecay(x, decay, early); setHigh(x, decay, Math.min(decay, high));
  return x;
}

// ------------------------------------------------------------------ the delays: two lines, each into the other
const SECOND = 21, FIRST = [2, 55];
/** Positions that go with the start of the second line, from it. */
const WITH = { 56: 9, 57: 5, 58: 3, 59: 7, 61: 1, 65: 3, 66: 5, 68: 7, 72: 2, 74: 4, 75: 9, 78: 11, 81: 6, 82: 1, 84: 8, 89: 10, 96: 12, 119: 11 };
const SECOND_END = 16254;
const USED = new Set([3, 4, 5, 25, 58, 63, 122]);
/** {time1, time2 (samples), gain1, gain2 (0-1), apart} of a delay type, or null. apart: the two lines share no memory. */
export function readDelay(x) {
  const at = position(x, SECOND);
  if ([4, 58, 63, 122].some((s) => gain(x, s) !== ONE) || GAIN_STEPS.some((s) => !USED.has(s) && gain(x, s))) return null;
  if (position(x, 3) !== SECOND_END || Object.entries(WITH).some(([s, n]) => position(x, Number(s)) !== at - n)) return null;
  const time1 = position(x, 2);
  return { time1, time2: SECOND_END - at, gain1: gain(x, 5) / ONE, gain2: gain(x, 25) / ONE, apart: time1 < at - 12 };
}
export function writeDelay(x, to) {
  const now = readDelay(x);
  if (!now) return false;
  if (to.gain1 !== undefined) setGain(x, 5, Math.round(ONE * Math.min(to.gain1, GAIN_TOP)));
  if (to.gain2 !== undefined) setGain(x, 25, Math.round(ONE * Math.min(to.gain2, GAIN_TOP)));
  if (now.apart) {
    if (to.time1 !== undefined) { const v = Math.max(32, Math.min(SECOND_END - now.time2 - 13, Math.round(to.time1))); for (const s of FIRST) setPosition(x, s, v); }
    if (to.time2 !== undefined) {
      const at = SECOND_END - Math.max(32, Math.min(SECOND_END - position(x, 2) - 13, Math.round(to.time2)));
      setPosition(x, SECOND, at);
      for (const [s, n] of Object.entries(WITH)) setPosition(x, Number(s), at - n);
    }
  }
  return true;
}
const GAIN_TOP = 0.995; // the highest of Roland's: a loop never grows

// ------------------------------------------------------------------ names
// Roland's names (D-05 Parameter Guide) of the types it made: the 16 fixed ones and those in the D-05's six preset
// banks, known by a check number of their 188 bytes
const KNOWN = {
  'Small Hall': '939eb676 b24c61e5',
  'Medium Hall': 'b0fb5e6c 48561108',
  'Large Hall': 'faef9a2a 8a72d2d0',
  'Chapel': 'f750e47c',
  'Box': '9e827829',
  'Small Metal Room': 'b017c691',
  'Small Room': '55768cf9 297c5825',
  'Medium Room': 'da28a8a8 98cb83cd e2a3e980',
  'Medium Large Room': 'f925b105',
  'Large Room': 'b617a8db 2fda8358 3fb7bb66',
  'Single Delay (102 ms)': 'dc5b195a',
  'Cross Delay (180 ms)': 'd57712df',
  'Cross Delay (224 ms)': 'c47585f1',
  'Cross Delay (148-296 ms)': 'a6f6b9d4',
  'Short Gate (200 ms)': 'db664b1d',
  'Long Gate (480 ms)': '1e901a8e',
  'Bright Hall': '15036761',
  'Large Cave': '4fe05a58',
  'Steel Pan': 'a1202c7e',
  'Delay (248 ms)': '251a486a',
  'Delay (338 ms)': '1acc614e',
  'Cross Delay (157 ms)': 'df4bca8d',
  'Cross Delay (252 ms)': '35623e6a',
  'Cross Delay (274-137 ms)': '9d513eb4',
  'Gate Reverb': '1ffc9032',
  'Reverse Gate (360 ms)': '71930171',
  'Reverse Gate (480 ms)': '4cc559ed',
  'Slap Back': 'd57cbcb1 e7d666a9 fbe92700 77da6c82',
  'Twisted Space': '95e97710',
  'Space': '11f5e5a9 390c8ec7',
  'Very Small Hall': '99f40f71',
  'Medium Small Hall': 'fdb0b201',
  'Medium Large Hall': 'a52cb7ac',
  'Very Large Hall': '2e192ca7',
  'Slap Back (short)': '6d195b82',
  'Slap Back (medium)': '3df4a956',
  'Slap Back (long)': '89f87caa',
  'Cross Delay (34-102 ms)': 'ffeb4a9f',
  'Cross Delay (103-206 ms)': '60f0a373',
  'Cross Delay (130 ms)': 'be2979c2',
  'Cross Delay (306-153 ms)': 'e2479598',
  'Cross Delay (191 ms)': '4fa0a2b6',
  'Cross Delay (220 ms)': 'e61999ea',
  'Cross Delay (22.5-284 ms)': '2d277330',
  'Cross Delay (382-11 ms)': 'd7954eb6',
  'Cross Delay (28-426 ms)': '6ac45823',
  'Very Small Room': '069541db',
  'Medium Small Room': '9e1f5537',
  'Metal Can': '60087a90',
  'Short Gate (140 ms)': '173dcf45',
  'Medium Gate (250 ms)': '466d2572',
  'Long Gate (390 ms)': '3e1bfbd1',
  'Reverse Gate (270 ms)': '3264e63e',
  'Reverse Gate (440 ms)': '593f5699',
  'Delay (94 ms)': 'b13ef93c',
  'Delay (122 ms)': '71afc817',
  'Delay (142 ms)': '09e980fb',
  'Cross Delay (168 ms)': '74de11d5',
  'Delay (212 ms)': 'c3b2dd6d',
  'Delay (290 ms)': '508000c1',
  'Cross Delay (114 ms)': '36c13497',
  'Cross Delay (165 ms)': 'babb52d1',
  'Cross Delay (198 ms)': 'f15c96d6',
  'Cross Delay (240 ms)': '4fe892e4',
  'Tap Delay (110-38 ms)': '75f60691',
  'Tap Delay (50-180 ms)': 'dc88df96',
  'Tap Delay (250-500 ms)': '51c99fcd',
  'Pan Delay (250-500 ms)': '9938dcb2',
  'Single Delay (136 ms)': '3f5f222d',
  'Single Delay (205 ms)': '2875b927',
  'Single Delay (270 ms)': '96eb3e39',
  'Single Delay (355 ms)': 'a31d4711',
  'Single Delay (430 ms)': '054307e6',
  'Single Delay (500 ms)': '4610b0eb',
  'Rolling (short)': '7baf0b6a',
  'Rolling (long)': 'a6d5c082',
  'Cave': '60fcdb5a',
  'Garage': '99d30ed5',
  'Small Can': '5218a41e',
  'Metal Box': '731e4c59',
  'Medium Gate (320 ms)': 'e7ef87df',
  'Long Gate (430 ms)': '4d5af453',
  'Gate Reverse (370 ms)': '1948ba64',
  'Flange Space': '506bc7e8',
};
const NAMES = new Map(Object.entries(KNOWN).flatMap(([n, list]) => list.split(' ').map((h) => [parseInt(h, 16), n])));
export function checkNumber(x) { let h = 0x811c9dc5; for (const v of x) h = Math.imul(h ^ v, 0x01000193) >>> 0; return h; }
const ms = (n) => String(Math.round(n / 32));
export function typeName(x) {
  const known = NAMES.get(checkNumber(x));
  if (known) return known;
  if (x.every((v) => v === 0)) return 'Empty';
  const r = readReverb(x);
  if (r) return `Reverb ${r.decay.toFixed(r.decay < 10 ? 2 : 1)} s`;
  const d = readDelay(x);
  return d ? `Delay ${ms(d.time1)} / ${ms(d.time2)} ms` : 'Other';
}

// ------------------------------------------------------------------ in a memory of 8780h bytes, and as SysEx
const START = REVERB - 0x8000; // of the reverb types in it
export function typeOf(mem, k) {
  const o = START + k * REVERB_SIZE;
  return Uint8Array.from({ length: TYPE_BYTES }, (_, i) => mem[o + 2 * i] | mem[o + 2 * i + 1] << 4);
}
const halves = (x) => Array.from(x).flatMap((v) => [v & 15, v >> 4]);
export const putType = (mem, k, x) => { mem.set(halves(x), START + k * REVERB_SIZE); };
const toSyx = (x, dev) => dt1s(dev, REVERB, halves(x)).flat();
/** The first whole reverb type in DT1 messages. */
function fromSyx(msgs) {
  const all = new Map();
  for (const m of msgs) { const p = parse(Uint8Array.from(m)); if (p?.ok) { const a = addrToInt(p.addr) - REVERB; p.data.forEach((v, i) => { if (a + i >= 0 && a + i < 16 * REVERB_SIZE) all.set(a + i, v); }); } }
  for (let k = 0; k < 16; k++) {
    const o = k * REVERB_SIZE;
    if (Array.from({ length: REVERB_SIZE }, (_, i) => all.get(o + i)).every((v) => v !== undefined && v < 16)) return Uint8Array.from({ length: TYPE_BYTES }, (_, i) => all.get(o + 2 * i) | all.get(o + 2 * i + 1) << 4);
  }
  return null;
}

/** A plain hall of our own to start from. */
export const startType = () => buildReverb({ combs: [1601, 1409, 1249, 1097, 967, 853], allpasses: [601, 421, 283, 97], size: 0.8, predelay: 640, decay: 2, high: 1.4, diffusion: 0.65 });
/** Reverb and delay types of our own for the demo unit. */
export function demoTypes() {
  return Array.from({ length: 16 }, (_, k) => {
    const x = startType();
    writeReverb(x, { decay: 0.5 + k * 0.4, high: 0.4 + k * 0.2, predelay: 160 + 64 * k });
    return x;
  });
}

// ------------------------------------------------------------------ the page
const ROLES = new Map([
  ...COMBS.flatMap(([w, r, t], i) => [[w, `Comb ${i + 1} start`], [r, `Comb ${i + 1} end`], [t, `Comb ${i + 1} output`]]),
  ...ALLPASSES.flatMap(([w, r], i) => [[w, `Allpass ${4 - i} start`], [r, `Allpass ${4 - i} end`]]),
  ...EARLY.map(([s], i) => [s, `Early reflection ${i + 1}`]), [2, 'Pre-delay'], [27, 'Input'], [1, 'Reverb input'], [5, 'Reverb input'],
]);
const GAIN_ROLES = new Map([
  ...COMBS.flatMap(([, , , fb, a, p, o1, o2], i) => [[fb, `Comb ${i + 1} feedback`], [a, `Comb ${i + 1} damping, a`], [p, `Comb ${i + 1} damping, 1 - a`], [o1, `Comb ${i + 1} output`], [o2, `Comb ${i + 1} output`]]),
  ...DIFFUSION.map(([s]) => [s, 'Allpass']), ...EARLY.map(([, s], i) => [s, `Early reflection ${i + 1}`]), [63, 'Reverb input'],
]);

function pageParams() {
  const out = [];
  const add = (p) => out.push({ section: 'main', offset: 0, size: 1, ...p });
  const view = (key, label, group, read, write, name, k, o) => add({
    key, label, group, ...o,
    get: (x) => { const v = read(x); return v ? Math.max(o.min, Math.min(o.max, Math.round(v[name] * k))) : o.min; },
    set: (x, v) => { write(x, { [name]: v / k }); },
    dynamic: (x) => { const v = x && read(x); return { hidden: !v || (/^time/.test(name) && !v.apart), ...(o.limits && v ? o.limits(x, v) : {}) }; },
  });
  // a control whose places are the values the type can hold
  const stepped = (key, label, name, list, show, parseText, help) => add({
    key, label, group: 'Reverb', min: 0, max: 600, help, format: String,
    get: (x) => { const v = readReverb(x); return v ? nearest(list(x), v[name]) : 0; },
    set: (x, i) => { if (readReverb(x)) { const l = list(x); writeReverb(x, { [name]: l[Math.min(i, l.length - 1)] }); } },
    dynamic: (x) => {
      if (!x || !readReverb(x)) return { hidden: true };
      const l = list(x);
      return { hidden: false, max: l.length - 1, format: (i) => show(l[Math.min(i, l.length - 1)]), parse: (t) => { const v = parseText(t); return v === null ? null : nearest(l, v); } };
    },
  });
  const typedNumber = (unit, k) => (t) => { const m = new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s*(?:${unit})?$`, 'i').exec(t.trim()); return m ? Number(m[1].replace(',', '.')) * k : null; };
  const sec = (v) => `${v.toFixed(2)} s`, milli = (v) => `${(v / 32).toFixed(1)} ms`, pct = (v) => `${v} %`;
  const typedMs = (t) => { const m = /^(\d+(?:[.,]\d+)?)\s*(ms|s)?$/i.exec(t.trim()); return m ? Number(m[1].replace(',', '.')) * (/^s$/i.test(m[2] || '') ? 32000 : 32) : null; };
  const reverb = (key, label, name, k, o) => view(key, label, 'Reverb', readReverb, writeReverb, name, k, o);
  stepped('rvDecay', 'Decay', 'decay', decaySteps, sec, typedNumber('s', 1), 'The time the reverb takes to fall by 60 dB. The high decay follows. It steps through the times this type can hold.');
  stepped('rvHigh', 'High decay', 'high', highSteps, sec, typedNumber('s', 1), 'The same at 7 kHz: shorter is darker. Never longer than Decay.');
  reverb('rvPre', 'Pre-delay', 'predelay', 1, { min: 2, max: 16383, format: milli, parse: typedMs, help: 'The time before the reverb starts; the early reflections are not moved.', limits: (x) => ({ max: position(x, 21) - 1 }) });
  stepped('rvEarly', 'Early reflections', 'early', earlySteps, (v) => pct(Math.round(v * 100)), typedNumber('%', 0.01), '100 %: the level in all of Roland\'s own types.');
  reverb('rvDiff', 'Diffusion', 'diffusion', 100, { min: 0, max: 78, format: pct, help: 'How dense the reverb starts.' });
  const delay = (key, label, name, k, o) => view(key, label, 'Delay', readDelay, writeDelay, name, k, o);
  const time = { min: 32, max: 16200, format: milli, parse: typedMs };
  delay('dlTime1', 'Time 1', 'time1', 1, { ...time, limits: (_x, v) => ({ max: SECOND_END - v.time2 - 13 }) });
  delay('dlGain1', 'Gain 1', 'gain1', 1000, { min: 0, max: 995, format: (v) => pct(v / 10), help: 'The level of each pass through delay 1. Gain 1 times gain 2 is what is left of each repeat.' });
  delay('dlTime2', 'Time 2', 'time2', 1, { ...time, limits: (_x, v) => ({ max: SECOND_END - v.time1 - 13 }) });
  delay('dlGain2', 'Gain 2', 'gain2', 1000, { min: 0, max: 995, format: (v) => pct(v / 10), help: 'The level of each pass through delay 2.' });
  // what a step does is known in a reverb only: there it names the field
  const named = (roles, s) => (x) => (roles.has(s) && x && reverbLines(x) ? { label: `${roles.get(s)} (${s})` } : {});
  for (const s of DELAY_STEPS) add({ key: `d${s}`, label: `Step ${s}`, section: 'expert', group: 'Delay positions', control: 'number', min: 0, max: 16383, format: milli, help: `Step ${s} of the reverb chip's program.`, dynamic: named(ROLES, s), get: (x) => position(x, s), set: (x, v) => setPosition(x, s, v) });
  for (const s of GAIN_STEPS) add({ key: `g${s}`, label: `Step ${s}`, section: 'expert', group: 'Gains', control: 'number', min: -2048, max: 2048, format: (v) => (v / ONE).toFixed(3), help: `Step ${s} of the reverb chip's program. 2048 is a gain of 1.`, dynamic: named(GAIN_ROLES, s), get: (x) => Math.round(gain(x, s)), set: (x, v) => setGain(x, s, v) });
  return out;
}

/** What the page says about the type in it: it grows (`fix`: what to do), or only its raw values can be edited. */
function typeWarning(x, fix) {
  const loop = x && growing(x);
  if (loop) return shortNote(`This type never dies away: ${loop} has a gain of 1 or more: the sound grows until it howls. ${fix}`);
  return x && !readReverb(x) && !readDelay(x) ? 'A gate or another kind of type: only its raw values can be edited, under Expert.' : null;
}
const howls = (x) => (x && growing(x) ? 'This type never dies away: its sound grows until it howls. ' : '');
const page = () => ({
  key: 'reverb', page: 'Reverb types', icon: '≋', label: 'Reverb type', size: TYPE_BYTES, init: startType, notLive: true, mainlib: false,
  params: pageParams(), cols: 2, sections: [{ key: 'main', label: 'Reverb type' }, { key: 'expert', label: 'Expert' }], name: typeName, fromSyx,
});

/** The page for a unit that reads and takes single types by address (the V-Synth XT's VC-1, checked on the unit). */
export function liveReverbObject({ model, channelOf, bankLabel, writable }) {
  const read = async (api, k, n = 1) => {
    const b = await readBlock(api.g.client, MODEL, channelOf(api.ctx), intToAddr(REVERB + k * REVERB_SIZE, ALEN), n * REVERB_SIZE, { quiet: 1500 });
    return Array.from({ length: n }, (_, t) => Uint8Array.from({ length: TYPE_BYTES }, (_x, i) => b[t * REVERB_SIZE + 2 * i] | b[t * REVERB_SIZE + 2 * i + 1] << 4));
  };
  return {
    ...page(),
    note: `The 16 reverb types of the bank selected on the ${model}. Edit loads a type. Store writes it to the ${model}. A patch uses it when its Reverb Type is 17-32.`,
    warning: (ctx) => typeWarning(ctx.data?.reverb, 'Lower the gain below 2048 under Expert before you Store it. It can be loud: turn the volume down first.'),
    toSyx: (x, ctx) => toSyx(x, channelOf(ctx)),
    slots: {
      label: 'Reverb types', banks: () => [[0, bankLabel()]], count: 16, writable, slotLabel: (_b, i) => String(17 + i), name: typeName,
      fetch: async (api, _b, i) => (await read(api, i))[0],
      scanBank: async (api, _b, onName) => { (await read(api, 0, 16)).forEach((x, i) => onName(i, typeName(x))); },
      store: (_b, i, ctx, x) => dt1s(channelOf(ctx), REVERB + i * REVERB_SIZE, halves(x)),
      storeQuestion: (_b, i, _ctx, x) => `${howls(x)}Replace reverb type ${17 + i} on the ${model} with this one? Every patch of this bank that uses it changes.`,
      note: () => 'To copy a type: Edit it, then Store it in another place.',
    },
  };
}

/** The page of the reverb types: it works on the copy of the memory. copy(source) -> {mem, reverbs: Set} | null */
export function reverbObject({ model, thing, copyOf, copyIn, missing, channelOf, actions }) {
  return {
    ...page(), actions,
    note: `The ${model} takes reverb types only with its whole ${thing}: Read ${thing}, edit a type, Store it, Send ${thing}. The change is heard after that.`,
    warning: (ctx) => typeWarning(ctx.data?.reverb, `Lower the gain below 2048 under Expert before you Store and Send ${thing}. It can be loud: turn the volume down if the unit already has it.`),
    toSyx: (x, ctx) => toSyx(x, channelOf(ctx)),
    slots: {
      label: 'Reverb types', banks: [[0, 'In the copy']], count: 16, writable: (_b, ctx) => !!copyIn(ctx), slotLabel: (_b, i) => String(17 + i), name: typeName, namesOnOpen: false,
      fetch: async (api, _b, i) => { const c = copyOf(api.g); if (!c) throw missing(); return typeOf(c.mem, i); },
      scanBank: async (api, _b, onName) => { const c = copyOf(api.g); if (!c) throw missing(); for (let i = 0; i < 16; i++) onName(i, typeName(typeOf(c.mem, i))); },
      scanNote: () => '',
      store: (_b, i, ctx, x) => { const c = copyIn(ctx); if (!c) throw missing(); putType(c.mem, i, x); c.reverbs.add(i); return []; },
      storeQuestion: (_b, i, _ctx, x) => `${howls(x)}Put this type into the copy as ${17 + i}? The unit is not changed until Send ${thing}.`,
      note: (_b, ctx) => (copyIn(ctx) ? `To copy a type: Edit it, then Store it in another place. All patches ${thing === 'memory' ? '' : 'of the bank '}set to that number then use it.` : `Press Read ${thing} first.`),
    },
  };
}
