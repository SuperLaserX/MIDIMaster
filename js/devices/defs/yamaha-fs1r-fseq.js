// The formant sequence of the FS1R as editor data: its header, its curves (the pitch; frequency and level of eight voiced and eight unvoiced
// operators, one point a frame) and what draws them. No DOM here (yamaha-fs1r-draw.js has it).
import * as F from './yamaha-fs1r-format.js';

export const MAX = 512;
/** Curve c of a sequence: 0 the pitch, 1-8 voiced and 9-16 unvoiced operators. */
export const CURVES = ['Pitch', ...Array.from({ length: 8 }, (_, i) => `Voiced operator ${i + 1}`), ...Array.from({ length: 8 }, (_, i) => `Unvoiced operator ${i + 1}`)];
const frame = (i) => F.FSEQ_HEAD + i * F.FRAME;
const place = (c) => (c === 0 ? [0, 1, -1] : c < 9 ? [1 + c, 9 + c, 17 + c] : [17 + c, 25 + c, 33 + c]); // high, low, level
export const getFreq = (d, c, i) => { const [hi, lo] = place(c); return d[frame(i) + hi] * 128 + d[frame(i) + lo]; };
export const setFreq = (d, c, i, v) => { const [hi, lo] = place(c), x = Math.max(0, Math.min(16383, Math.round(v))); d[frame(i) + hi] = x >> 7; d[frame(i) + lo] = x & 127; };
/** Level 0 (silent) to 127 (loudest): the unit counts the other way round. */
export const getLevel = (d, c, i) => 127 - d[frame(i) + place(c)[2]];
export const setLevel = (d, c, i, v) => { d[frame(i) + place(c)[2]] = 127 - Math.max(0, Math.min(127, Math.round(v))); };
export const curveHz = (v) => 880.5 * 2 ** ((v / 128 - 108.926) / 4);
export const hzCurve = (hz) => (hz > 0 ? Math.max(0, Math.min(16383, Math.round(128 * (4 * Math.log2(hz / 880.5) + 108.926)))) : 0);

/** The height (0-255) of a frequency in the picture: 20 Hz to 20 kHz, an octave everywhere the same. */
const OCTAVES = Math.log2(1000);
export const freqHeight = (v) => Math.max(0, Math.min(255, (255 * Math.log2(Math.max(1e-6, curveHz(v)) / 20)) / OCTAVES));
export const heightFreq = (y) => hzCurve(20 * 2 ** ((y / 255) * OCTAVES));

/** Curves drawn and not yet in the data: data -> { curve, kind: 'freq' | 'level', points (0-255) }. */
export const DRAWN = new WeakMap();
function putDrawn(d) {
  const x = DRAWN.get(d);
  if (!x) return;
  DRAWN.delete(d);
  x.points.forEach((y, i) => { if (i >= MAX) return; if (x.kind === 'level') setLevel(d, x.curve, i, y / 2); else if (Math.abs(freqHeight(getFreq(d, x.curve, i)) - y) > 0.5) setFreq(d, x.curve, i, heightFreq(y)); });
}
const hash = (d) => { let h = 7; for (let i = F.FSEQ_HEAD; i < d.length; i++) h = (h * 31 + d[i]) % 1000003; return h; };

const wide = (at) => ({ size: 2, control: 'number', min: 0, max: MAX - 1, get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; }, dynamic: (d) => ({ max: F.frames(d) - 1 }) });
const p = (key, label, offset, more) => ({ key, label, group: 'Sequence', offset, size: 1, ...more });
const c = (key, label, offset, more) => p(key, label, offset, { ...more, group: 'Curves' }); // with the picture: a card needs a setting that shows
const list = (names, from = 0) => names.map((n, i) => [from + i, n]);
export const PARAMS = [
  c('len', 'Length', F.FSEQ_FORMAT, { options: list(['128 frames', '256 frames', '384 frames', '512 frames']), relayout: true, set: (d, v) => {
    const was = F.frames(d);
    d[F.FSEQ_FORMAT] = v;
    for (let i = was; i < F.frames(d); i++) d.copyWithin(frame(i), frame(was - 1), frame(was)); // longer: the last frame goes on
    for (const at of [0x10, 0x12, 0x1e]) if (d[at] * 128 + d[at + 1] >= F.frames(d)) { d[at] = (F.frames(d) - 1) >> 7; d[at + 1] = 127; }
  }, get: (d) => d[F.FSEQ_FORMAT] & 3 }),
  c('end', 'Last Frame', 0x1e, { ...wide(0x1e), help: 'The sequence ends here.' }), c('lps', 'Loop Start', 0x10, wide(0x10)), c('lpe', 'Loop End', 0x12, wide(0x12)), c('lpm', 'Loop Mode', 0x14, { options: list(['one way', 'round']) }),
  p('vel', 'Speed Velocity', 0x16, { min: 0, max: 7 }), p('pit', 'Pitch', 0x17, { options: list(['fseq', 'fixed']) }), p('dly', 'Start Delay', 0x1a, { min: 0, max: 99 }),
  p('note', 'Original Key', 0x18, { options: Array.from({ length: 128 }, (_, i) => [i, F.noteName(i)]), control: 'list', help: 'The key that plays the pitch curve as it was recorded.' }), p('tune', 'Original Fine', 0x19, { bias: 63, min: -63, max: 64 }),
  { key: 'curve', label: 'Curves', group: 'Curves', offset: F.FSEQ_HEAD, size: MAX * F.FRAME, hidden: true, generator: false, min: 0, max: 1e9, get: hash, set: putDrawn },
];

const put16 = (d, at, v) => { d[at] = v >> 7; d[at + 1] = v & 127; };
/** 128 frames that hold one vowel: four formants of our own, no noise. */
export function fseqInit(n = 128) {
  const d = new Uint8Array(F.FSEQ_SIZE);
  F.setFseqName(d, 'Init');
  put16(d, 0x12, 127); d[0x15] = 64; d[0x18] = 60; d[0x19] = 63; put16(d, 0x1e, 127);
  for (let i = 0; i < n; i++) {
    setFreq(d, 0, i, hzCurve(261.63));
    for (let o = 0; o < 8; o++) { setFreq(d, 1 + o, i, hzCurve([700, 1200, 2500, 3400, 4500, 5500, 6500, 7500][o])); setLevel(d, 1 + o, i, o < 4 ? 110 - 8 * o : 0); setFreq(d, 9 + o, i, hzCurve(1000 * (o + 1))); setLevel(d, 9 + o, i, 0); }
  }
  return d;
}
/** A sequence for the demo: vowels that follow each other, a hiss between them. */
export function fseqDemo(n) {
  const N = 128 * ((n & 3) + 1), d = fseqInit(N), V = [[700, 1200, 2500], [300, 2200, 2900], [450, 800, 2600], [550, 1800, 2500]];
  d[F.FSEQ_FORMAT] = n & 3;
  put16(d, 0x12, F.frames(d) - 1); put16(d, 0x1e, F.frames(d) - 1);
  for (let i = 0; i < N; i++) {
    const at = i / 32 + n, a = V[Math.floor(at) & 3], b = V[(Math.floor(at) + 1) & 3], x = at % 1, open = Math.sin(Math.PI * x) ** 0.4;
    setFreq(d, 0, i, hzCurve(220 + 40 * Math.sin(at)));
    for (let o = 0; o < 3; o++) { setFreq(d, 1 + o, i, hzCurve(a[o] * (b[o] / a[o]) ** x)); setLevel(d, 1 + o, i, (118 - 10 * o) * open); }
    setFreq(d, 9, i, hzCurve(5000)); setLevel(d, 9, i, 90 * (1 - open));
  }
  return d;
}
