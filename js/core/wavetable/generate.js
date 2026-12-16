// Wavetable generators (no DOM). Each builds `frames` frames of `frameLength` samples, band-limited to that length
// (made from harmonics, or drawn finely and then cut to the harmonics the frame can hold), so a table plays clean at
// any frame length a device takes.
//
//   GENERATORS = [{id, label, group, help, params: [{key, label, type: 'number' | 'select' | 'text', min, max, step,
//                  value, options: [[value, label]]}], make(p, {frames, frameLength}) -> [Float32Array]}]
//   generate(id, params, {frames, frameLength}) -> [Float32Array]

import { fromHarmonics, bins, fromBins, nextPow2 } from './fft.js';
import { crossfade, spectralMorph, rng, normalize } from './dsp.js';
import { peakOf } from './table.js';

const TAU = 2 * Math.PI;
const lerp = (a, b, t) => a + (b - a) * t;
const pos = (k, n) => (n <= 1 ? 0 : k / (n - 1));
/** Harmonics a frame of length L may hold (below its Nyquist). */
const room = (L) => Math.floor((L - 1) / 2);

/** A frame from a harmonic amplitude function amp(k) (k >= 1) and phase(k) (radians, sine phase by default). */
export function additive(L, amp, phase = () => 0, top = room(L)) {
  const n = Math.min(room(L), top) + 1;
  const mag = new Float64Array(n), ph = new Float64Array(n);
  for (let k = 1; k < n; k++) { mag[k] = amp(k); ph[k] = phase(k) - Math.PI / 2; }
  return fromHarmonics(mag, ph, L);
}

/** A frame from a function of the phase x (0..1), drawn 8 times finer and cut to the harmonics L can hold. */
export function drawn(L, fn, over = 8) {
  const M = nextPow2(Math.max(L * over, 1024));
  const x = new Float64Array(M);
  for (let i = 0; i < M; i++) { const v = fn(i / M); x[i] = Number.isFinite(v) ? v : 0; }
  const keep = room(L) + 1;
  return fromBins(bins(x, keep), L);
}

// ------------------------------------------------------------------ the classic shapes (band-limited series)
const SHAPES = {
  sine: (L) => additive(L, (k) => (k === 1 ? 1 : 0)),
  triangle: (L) => additive(L, (k) => (k % 2 ? 8 / (Math.PI * Math.PI * k * k) : 0), (k) => (((k - 1) / 2) % 2 ? Math.PI : 0)),
  saw: (L) => additive(L, (k) => 2 / (Math.PI * k), () => Math.PI),
  square: (L) => additive(L, (k) => (k % 2 ? 4 / (Math.PI * k) : 0)),
  pulse25: (L) => pulse(L, 0.25),
  pulse10: (L) => pulse(L, 0.1),
};
const SHAPE_NAMES = [['sine', 'Sine'], ['triangle', 'Triangle'], ['saw', 'Saw'], ['square', 'Square'], ['pulse25', 'Pulse 25%'], ['pulse10', 'Pulse 10%']];

/** A band-limited pulse of width w (0..1), its offset taken out. */
export function pulse(L, w) {
  return additive(L, (k) => (2 / (Math.PI * k)) * Math.abs(Math.sin(Math.PI * k * w)),
    (k) => (Math.sin(Math.PI * k * w) < 0 ? Math.PI : 0) + Math.PI / 2 - Math.PI * k * w);
}
/** A classic shape by name (sine, triangle, saw, square, pulse25, pulse10). */
export const shape = (id, L) => SHAPES[id](L);

const PATHS = [
  ['sine,triangle,saw,square', 'Sine > triangle > saw > square'],
  ['sine,saw', 'Sine > saw'], ['sine,square', 'Sine > square'], ['triangle,saw', 'Triangle > saw'],
  ['saw,square', 'Saw > square'], ['square,pulse25,pulse10', 'Square > narrow pulse'],
  ['sine,triangle,saw,square,pulse25,pulse10', 'All the shapes'],
];

// ------------------------------------------------------------------ vowels (formant centres and widths, Hz)
const VOWELS = {
  a: [[730, 90], [1090, 110], [2440, 160]], e: [[530, 70], [1840, 100], [2480, 160]], i: [[270, 60], [2290, 100], [3010, 160]],
  o: [[570, 70], [840, 80], [2410, 160]], u: [[300, 60], [870, 80], [2240, 160]],
};

// ------------------------------------------------------------------ a formula of x, t, k, n
const FORMULA_NAMES = new Set(['x', 't', 'k', 'n', 'pi', 'tau', 'e', 'abs', 'acos', 'asin', 'atan', 'atan2', 'ceil', 'cos', 'cosh', 'exp', 'floor', 'log',
  'max', 'min', 'pow', 'round', 'sign', 'sin', 'sinh', 'sqrt', 'tan', 'tanh', 'saw', 'square', 'tri', 'pulse', 'noise', 'fract', 'clamp', 'mix']);
/** A formula as a function (x 0..1 phase, t 0..1 place in the table, k the frame, n frames); throws on a bad one. */
export function compileFormula(text) {
  const src = String(text || '').trim();
  if (!src) throw new Error('Type a formula, for example sin(2*pi*x).');
  if (/[^\w\s.+\-*/%(),<>=!?:&|^]/.test(src)) throw new Error('A formula uses numbers, x, t, k, n, + - * / ^ and functions such as sin().');
  const names = src.replace(/(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/gi, '0').match(/[A-Za-z_]\w*/g) || [];
  for (const id of names) if (!FORMULA_NAMES.has(id)) throw new Error(`Unknown name in the formula: ${id}`);
  const body = src.replace(/\^/g, '**');
  // eslint-disable-next-line no-new-func
  const f = new Function('x', 't', 'k', 'n', 'noise', `"use strict";
    const {abs, acos, asin, atan, atan2, ceil, cos, cosh, exp, floor, log, max, min, pow, round, sign, sin, sinh, sqrt, tan, tanh} = Math;
    const pi = Math.PI, tau = 2 * Math.PI, e = Math.E;
    const fract = (v) => v - Math.floor(v), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, u) => a + (b - a) * u;
    const saw = (p) => 2 * fract(p) - 1, square = (p) => (fract(p) < 0.5 ? 1 : -1), tri = (p) => 1 - 4 * Math.abs(fract(p + 0.25) - 0.5), pulse = (p, w) => (fract(p) < w ? 1 : -1);
    return (${body});`);
  f(0.25, 0.5, 0, 1, () => 0); // throws now on a formula that cannot run
  return f;
}

// ------------------------------------------------------------------ the generators
const num = (key, label, min, max, value, step = 1, help) => ({ key, label, type: 'number', min, max, step, value, help });
const sel = (key, label, options, value, help) => ({ key, label, type: 'select', options, value, help });

export const GENERATORS = [
  {
    id: 'shapes', label: 'Classic shapes', group: 'Shapes', help: 'The classic waves, one morphing into the next across the table.',
    params: [sel('path', 'Shapes', PATHS, PATHS[0][0]), sel('how', 'Morph', [['spectral', 'Spectral'], ['linear', 'Crossfade']], 'spectral', 'Spectral keeps the level up half way; a crossfade blends the samples.')],
    make(p, { frames, frameLength: L }) {
      const keys = String(p.path).split(',').map((id) => SHAPES[id](L));
      const mix = p.how === 'linear' ? crossfade : spectralMorph;
      return Array.from({ length: frames }, (_, k) => {
        const x = pos(k, frames) * (keys.length - 1), a = Math.min(keys.length - 2, Math.floor(x));
        return keys.length === 1 ? Float32Array.from(keys[0]) : mix(keys[a], keys[a + 1], x - a);
      });
    },
  },
  {
    id: 'pwm', label: 'Pulse width', group: 'Shapes', help: 'A pulse whose width moves across the table (PWM).',
    params: [num('from', 'Width at the start %', 1, 99, 50), num('to', 'Width at the end %', 1, 99, 3)],
    make: (p, { frames, frameLength: L }) => Array.from({ length: frames }, (_, k) => pulse(L, lerp(p.from, p.to, pos(k, frames)) / 100)),
  },
  {
    id: 'harmonics', label: 'Harmonics (additive)', group: 'Additive', help: 'A series of harmonics; how many sound moves across the table.',
    params: [
      num('from', 'Harmonics at the start', 1, 1024, 1), num('to', 'Harmonics at the end', 1, 1024, 64),
      num('slope', 'Slope (1/k^n)', 0, 3, 1, 0.05, '1 is a saw\'s series, 2 a triangle\'s; 0 every harmonic as loud.'),
      sel('which', 'Which', [['all', 'All'], ['odd', 'Odd only'], ['even', 'Fundamental and even']], 'all'),
      sel('phase', 'Phases', [['sine', 'All sine'], ['alt', 'Alternating'], ['random', 'Random']], 'sine'),
      num('seed', 'Seed', 1, 9999, 1),
    ],
    make(p, { frames, frameLength: L }) {
      const r = rng(p.seed);
      const phases = Array.from({ length: room(L) + 1 }, () => r() * TAU);
      return Array.from({ length: frames }, (_, k) => {
        const top = lerp(p.from, p.to, pos(k, frames));
        return additive(L, (h) => {
          if ((p.which === 'odd' && h % 2 === 0) || (p.which === 'even' && h > 1 && h % 2 === 1)) return 0;
          const edge = Math.max(0, Math.min(1, top - h + 1)); // the last harmonic fades in as the count grows
          return edge / h ** p.slope;
        }, (h) => (p.phase === 'alt' ? (h % 2 ? 0 : Math.PI) : p.phase === 'random' ? phases[h] : 0));
      });
    },
  },
  {
    id: 'formant', label: 'Vowels (formants)', group: 'Spectral', help: 'A buzz shaped by vowel formants, moving through the vowels across the table.',
    params: [
      sel('vowels', 'Vowels', [['a,e,i,o,u', 'a e i o u'], ['a,o,u', 'a o u'], ['i,e,a', 'i e a'], ['u,o,a,e,i', 'u o a e i']], 'a,e,i,o,u'),
      num('pitch', 'Played at (Hz)', 40, 440, 110, 1, 'The formants sit at their place for this pitch.'),
    ],
    make(p, { frames, frameLength: L }) {
      const vs = String(p.vowels).split(',').map((v) => VOWELS[v]);
      const at = (fs, f) => fs.reduce((s, [c, w], i) => s + (i === 0 ? 1 : 0.6) / (1 + ((f - c) / w) ** 2), 0);
      return normalize(Array.from({ length: frames }, (_, k) => {
        const x = pos(k, frames) * (vs.length - 1), a = Math.min(vs.length - 2, Math.floor(x)), u = x - a;
        const fs = vs.length === 1 ? vs[0] : vs[a].map(([c, w], i) => [lerp(c, vs[a + 1][i][0], u), lerp(w, vs[a + 1][i][1], u)]);
        return additive(L, (h) => at(fs, h * p.pitch) / Math.sqrt(h), () => 0, Math.floor(8000 / p.pitch));
      }), { level: 0.95 });
    },
  },
  {
    id: 'band', label: 'Moving band', group: 'Spectral', help: 'A band of harmonics that moves up the spectrum across the table.',
    params: [num('from', 'Centre at the start', 1, 512, 1), num('to', 'Centre at the end', 1, 512, 48), num('width', 'Width (harmonics)', 0.5, 64, 4, 0.5),
      sel('teeth', 'Teeth', [['1', 'Every harmonic'], ['2', 'Every 2nd'], ['3', 'Every 3rd'], ['4', 'Every 4th']], '1')],
    make(p, { frames, frameLength: L }) {
      return normalize(Array.from({ length: frames }, (_, k) => {
        const c = lerp(p.from, p.to, pos(k, frames));
        return additive(L, (h) => (h === 1 ? 0.3 : 0) + ((h % Number(p.teeth)) === 0 || h === 1 ? Math.exp(-(((h - c) / p.width) ** 2)) : 0));
      }), { level: 0.95 });
    },
  },
  {
    id: 'sync', label: 'Hard sync', group: 'Sweeps', help: 'A wave restarted every cycle while its own pitch rises: the sync sweep.',
    params: [sel('wave', 'Synced wave', [['saw', 'Saw'], ['sine', 'Sine'], ['triangle', 'Triangle'], ['square', 'Square']], 'saw'), num('to', 'Ratio at the end', 1, 16, 6, 0.1)],
    make(p, { frames, frameLength: L }) {
      const w = { saw: (u) => 1 - 2 * u, sine: (u) => Math.sin(TAU * u), triangle: (u) => 1 - 4 * Math.abs(((u + 0.25) % 1) - 0.5), square: (u) => (u < 0.5 ? 1 : -1) }[p.wave];
      return Array.from({ length: frames }, (_, k) => { const r = lerp(1, p.to, pos(k, frames)); return drawn(L, (x) => w((x * r) % 1)); });
    },
  },
  {
    id: 'fm', label: 'FM', group: 'Sweeps', help: 'A sine phase-modulated by another; the index rises across the table.',
    params: [num('ratio', 'Modulator ratio', 1, 16, 2), num('to', 'Index at the end', 0, 20, 6, 0.1), num('feedback', 'Feedback', 0, 1, 0, 0.01, 'The modulator modulating itself.')],
    make(p, { frames, frameLength: L }) {
      return Array.from({ length: frames }, (_, k) => {
        const idx = lerp(0, p.to, pos(k, frames));
        return drawn(L, (x) => { const m = Math.sin(TAU * p.ratio * x + p.feedback * Math.sin(TAU * p.ratio * x)); return Math.sin(TAU * x + idx * m); });
      });
    },
  },
  {
    id: 'pd', label: 'Phase distortion', group: 'Sweeps', help: 'A cosine read at a bent speed (as in phase distortion synths): from a sine to a saw, a pulse or a resonance.',
    params: [sel('kind', 'Toward', [['saw', 'Saw'], ['pulse', 'Pulse'], ['reso', 'Resonance']], 'saw'), num('to', 'Amount at the end %', 0, 99, 95)],
    make(p, { frames, frameLength: L }) {
      return Array.from({ length: frames }, (_, k) => {
        const a = lerp(0, p.to / 100, pos(k, frames));
        // a resonance: a cosine rising in pitch under a falling window (restarted each cycle)
        if (p.kind === 'reso') return drawn(L, (x) => (1 - x) * Math.cos(TAU * x * (1 + a * 15)));
        if (p.kind === 'pulse') {
          // the phase runs up to a half in d, waits, runs on to the end in d, waits: a cosine becomes a pulse
          const d = Math.max(0.005, 0.5 * (1 - a));
          return drawn(L, (x) => -Math.cos(TAU * (x < 0.5 ? 0.5 * Math.min(1, x / d) : 0.5 + 0.5 * Math.min(1, (x - 0.5) / d))));
        }
        const knee = 0.5 * (1 - a);
        return drawn(L, (x) => -Math.cos(TAU * (x < knee ? (0.5 * x) / knee : 0.5 + (0.5 * (x - knee)) / (1 - knee))));
      });
    },
  },
  {
    id: 'fold', label: 'Wavefolding', group: 'Sweeps', help: 'A wave driven harder and harder into a folder.',
    params: [sel('wave', 'Into the folder', [['sine', 'Sine'], ['triangle', 'Triangle'], ['saw', 'Saw']], 'sine'), num('to', 'Drive at the end', 1, 12, 6, 0.1)],
    make(p, { frames, frameLength: L }) {
      const w = { sine: (x) => Math.sin(TAU * x), triangle: (x) => 1 - 4 * Math.abs(((x + 0.25) % 1) - 0.5), saw: (x) => 1 - 2 * x }[p.wave];
      const fold = (v) => Math.sin((Math.PI / 2) * v);
      return Array.from({ length: frames }, (_, k) => { const g = lerp(1, p.to, pos(k, frames)); return drawn(L, (x) => fold(g * w(x))); });
    },
  },
  {
    id: 'random', label: 'Random', group: 'Random', help: 'Random waves (the seed repeats a result): spread from a few random keys, or drifting frame by frame.',
    params: [
      sel('kind', 'Kind', [['keys', 'Random keys, morphed'], ['walk', 'Drifting harmonics'], ['noise', 'Noise cycles'], ['steps', 'Random steps']], 'keys'),
      num('keys', 'Keys', 2, 16, 4), num('harmonics', 'Harmonics', 1, 512, 32), num('slope', 'Slope (1/k^n)', 0, 3, 1, 0.05), num('seed', 'Seed', 1, 99999, 1),
    ],
    make(p, { frames, frameLength: L }) {
      const r = rng(p.seed);
      const top = Math.min(room(L), p.harmonics);
      const randomWave = () => { const a = Array.from({ length: top + 1 }, (_, h) => (h ? r() / h ** p.slope : 0)); const ph = a.map(() => r() * TAU); return additive(L, (h) => a[h] || 0, (h) => ph[h] || 0); };
      let out;
      if (p.kind === 'walk') {
        const a = Array.from({ length: top + 1 }, (_, h) => (h ? r() / h ** p.slope : 0)), ph = a.map(() => r() * TAU);
        out = Array.from({ length: frames }, () => {
          for (let h = 1; h <= top; h++) { a[h] = Math.max(0, a[h] + ((r() - 0.5) * 0.3) / h ** p.slope); ph[h] += (r() - 0.5) * 0.4; }
          return additive(L, (h) => a[h] || 0, (h) => ph[h] || 0);
        });
      } else if (p.kind === 'noise') {
        out = Array.from({ length: frames }, randomWave);
      } else if (p.kind === 'steps') {
        out = Array.from({ length: frames }, () => { const steps = Array.from({ length: 4 + Math.floor(r() * 12) }, () => r() * 2 - 1); return drawn(L, (x) => steps[Math.floor(x * steps.length)], 4); });
      } else {
        const keys = Array.from({ length: p.keys }, randomWave);
        out = Array.from({ length: frames }, (_, k) => { const x = pos(k, frames) * (keys.length - 1), a = Math.min(keys.length - 2, Math.floor(x)); return spectralMorph(keys[a], keys[a + 1], x - a); });
      }
      return normalize(out, { level: 0.95 });
    },
  },
  {
    id: 'formula', label: 'Formula', group: 'Formula', help: 'Your own formula: x is the place in the cycle (0..1), t the place in the table (0..1), k the frame, n how many. Functions: sin, cos, saw(p), square(p), tri(p), pulse(p, w), noise(), abs, pow, exp, tanh...',
    params: [{ key: 'formula', label: 'Formula', type: 'text', value: 'sin(2*pi*x + t*4*sin(2*pi*x))' }, num('seed', 'Seed (for noise)', 1, 9999, 1)],
    make(p, { frames, frameLength: L }) {
      const f = compileFormula(p.formula);
      const r = rng(p.seed);
      const noise = () => r() * 2 - 1;
      return Array.from({ length: frames }, (_, k) => drawn(L, (x) => f(x, pos(k, frames), k, frames, noise), 4));
    },
  },
];

/** Formula examples for the page's list. */
export const FORMULA_EXAMPLES = [
  ['sin(2*pi*x + t*4*sin(2*pi*x))', 'FM, the index rising'],
  ['tanh((1 + 8*t) * sin(2*pi*x))', 'A sine driven into saturation'],
  ['saw(x) * (1 - t) + square(x) * t', 'Saw into square'],
  ['sin(2*pi*x) * cos(2*pi*x*(1 + 7*t))', 'Ring modulation sweep'],
  ['pulse(x, 0.5 - 0.45*t)', 'Pulse width'],
  ['sin(2*pi*x*(1 + 3*t)) * (1 - x)', 'A decaying sync'],
  ['sign(sin(2*pi*x)) * pow(abs(sin(2*pi*x)), 1 - 0.9*t)', 'Sine to square by shaping'],
];

export const generatorById = (id) => GENERATORS.find((g) => g.id === id);

/** The default values of a generator's parameters. */
export const defaults = (id) => Object.fromEntries(generatorById(id).params.map((q) => [q.key, q.value]));

/** Run a generator: [Float32Array] of `frames` frames, `frameLength` samples each. Missing parameters take their defaults. */
export function generate(id, params = {}, { frames = 64, frameLength = 2048 } = {}) {
  const g = generatorById(id);
  if (!g) throw new Error(`No generator "${id}".`);
  const p = { ...defaults(id), ...params };
  for (const q of g.params) if (q.type === 'number') p[q.key] = Math.max(q.min, Math.min(q.max, Number(p[q.key])));
  const out = g.make(p, { frames, frameLength });
  // never past full scale (a band-limited saw or square rings over it): one gain for the table, keeping its balance
  return peakOf(out) > 1 ? normalize(out, { level: 1 }) : out;
}
