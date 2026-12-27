// The Sirius vocoder's 16 presets: nine bands, each an analysis filter and a carrier filter (biquads as 24-bit words,
// half scale: b2, b0, b1, a1, a2) and a decay; then the settings the song takes over. The unit has no page for the
// filters, only messages. Frequencies are for a sample rate of 44.1 kHz (the rate is not in the OS).
import { byteName } from '../generic/namefield.js';

export const VOCODER = 9 * 36 + 29, TAIL = 9 * 36, RATE = 44100, ONE = 0x400000;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const word = (d, o) => { const v = d[o] << 16 | d[o + 1] << 8 | d[o + 2]; return v & 0x800000 ? v - 0x1000000 : v; };
const put = (d, o, v) => { const x = Math.max(-0x800000, Math.min(0x7fffff, Math.round(v))) & 0xffffff; d[o] = x >> 16; d[o + 1] = x >> 8 & 255; d[o + 2] = x & 255; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** { shape: 'band' | 'high' | 'off' | 'other', freq, q, gain } of the filter at o. */
export function filterAt(d, o) {
  const [b2, b0, b1, a1, a2] = range(5).map((i) => word(d, o + 3 * i) / ONE), r2 = -a2, cos = clamp(a1 / (1 + r2), -1, 1), w = Math.acos(cos);
  const alpha = (1 - r2) / (1 + r2), base = { freq: Math.round((w * RATE) / (2 * Math.PI)), q: Math.round((Math.sin(w) / (2 * alpha)) * 10) / 10 };
  if (!b0 && !b1 && !b2) return { shape: 'off', ...base, gain: 0 };
  if (!b1 && Math.abs(b0 + b2) < 1e-5) return { shape: 'band', ...base, gain: b0 / (alpha / (1 + alpha)) };
  if (Math.abs(b0 - b2) < 1e-5 && Math.abs(b1 + 2 * b0) < 1e-4) return { shape: 'high', ...base, gain: b0 / ((1 + cos) / 2 / (1 + alpha)) };
  return { shape: 'other', ...base, gain: 1 };
}
export function putFilter(d, o, { shape, freq, q, gain }) {
  const w = (2 * Math.PI * clamp(freq, 20, 18000)) / RATE, alpha = Math.sin(w) / (2 * clamp(q, 0.3, 200)), c = Math.cos(w), k = 1 / (1 + alpha);
  const b0 = shape === 'band' ? alpha * k * gain : shape === 'high' ? ((1 + c) / 2) * k * gain : null;
  if (b0 !== null) { put(d, o, (shape === 'band' ? -b0 : b0) * ONE); put(d, o + 3, b0 * ONE); put(d, o + 6, (shape === 'band' ? 0 : -2 * b0) * ONE); }
  put(d, o + 9, 2 * c * k * ONE); put(d, o + 12, -(1 - alpha) * k * ONE);
}
const pan = (v) => (v < 2 ? '---' : v === 2 ? 'RND' : v < 64 ? `L${64 - v}` : v === 64 ? 'Centre' : v < 126 ? `R${v - 64}` : '---');
const filter = (at, key, label, group) => {
  const bytes = range(15).map((i) => at + i), hidden = (d) => { const s = filterAt(d, at).shape; return { hidden: s === 'off' || s === 'other' }; };
  return [
    { key: `${key}f`, label: `${label} frequency`, group, bytes, min: 20, max: 18000, unit: ' Hz', control: 'number', get: (d) => clamp(filterAt(d, at).freq, 20, 18000), set: (d, v) => putFilter(d, at, { ...filterAt(d, at), freq: v }), dynamic: hidden },
    { key: `${key}q`, label: `${label} Q`, group, bytes, min: 1, max: 200, control: 'number', get: (d) => clamp(Math.round(filterAt(d, at).q), 1, 200), set: (d, v) => putFilter(d, at, { ...filterAt(d, at), q: v }), dynamic: hidden },
  ];
};
export const VOCODER_PARAMS = [
  ...range(9).flatMap((i) => {
    const at = 36 * i, group = `Band ${i + 1}`;
    return [...filter(at, `a${i}`, 'Analysis', group), ...filter(at + 15, `c${i}`, 'Carrier', group),
      { key: `d${i}`, label: 'Decay', group, bytes: [at + 33, at + 34, at + 35], min: 0, max: 0xffff, control: 'number', get: (d) => word(d, at + 33) & 0xffff, set: (d, v) => put(d, at + 33, v), help: 'The value in the unit. Its own presets use 4096 to 12167' },
      { key: `l${i}`, label: 'Level', group, offset: TAIL + 3 + i }, { key: `p${i}`, label: 'Pan', group, offset: TAIL + 12 + i, min: 2, max: 125, format: pan }];
  }),
  { key: 'hp', label: 'High pass', group: 'Bypass filters', offset: TAIL + 1 }, { key: 'lp', label: 'Low pass', group: 'Bypass filters', offset: TAIL + 2 },
];
export const vocoderName = { ...byteName({ at: TAIL + 21, length: 8 }), help: 'Up to 8 characters: letters, digits and signs without accents' };
/** Nine bands of our own: an octave apart, equal levels. */
export function initVocoder() {
  const d = new Uint8Array(VOCODER);
  [160, 250, 400, 630, 1000, 1700, 2800, 4500, 8000].forEach((freq, i) => {
    putFilter(d, 36 * i, { shape: 'band', freq, q: 50, gain: 0.9 }); putFilter(d, 36 * i + 15, { shape: 'band', freq, q: 8, gain: 0.9 });
    put(d, 36 * i + 30, 0x1e000); put(d, 36 * i + 33, 8000);
  });
  d.set([0, 0, 0, ...Array(9).fill(96), ...Array(9).fill(64)], TAIL);
  vocoderName.set(d, 'INIT');
  return d;
}
