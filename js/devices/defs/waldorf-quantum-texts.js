// The values of the Waldorf Quantum and Iridium as the unit shows them. A setting is stored as a number 0..1; the unit's OS turns it into
// text with one routine a kind, and these are the same (checked against the OS, tests/waldorf-quantum-emu.test.js).
//   TEXTS[name] = { text(x, d), amount(x, d), unit }   d: the value of the setting it depends on (depOf in waldorf-quantum-params.js)
//   amount: the number behind the text, in `unit` ('s', 'Hz' or none), for typed values; typed(name, text, d) finds the setting for one

const f32 = Math.fround;
const { log10, log2, pow, abs, exp } = Math;

/** toFixed as C does it: a value exactly half way goes to the even digit. */
function fixed(v, n) {
  const s = v.toFixed(n);
  if (v > 1e15) return s;
  const long = v.toFixed(n + 40);
  const cut = long.length - 40;
  if (long[cut] !== '5' || /[1-9]/.test(long.slice(cut + 1))) return s;
  const down = n ? long.slice(0, cut) : long.slice(0, cut - 1);
  return Number(down.at(-1)) % 2 ? s : down;
}
/** %.nf, with a sign in front when plus. */
export const fx = (v, n, plus = false) => {
  const s = fixed(abs(v), n);
  const neg = v < 0 || Object.is(v, -0);
  return `${neg ? '-' : plus ? '+' : ''}${s}`;
};
/** %.ng: n digits, no zeros at the end. */
export function g(v, n = 6) {
  if (!v) return Object.is(v, -0) ? '-0' : '0';
  if (!Number.isFinite(v)) return v > 0 ? 'inf' : '-inf';
  const e = Number(v.toExponential(n - 1).split('e')[1]);
  if (e < -4 || e >= n) {
    const [m, x] = v.toExponential(n - 1).split('e');
    return `${m.includes('.') ? m.replace(/\.?0+$/, '') : m}e${x[0]}${x.slice(1).padStart(2, '0')}`;
  }
  const s = (v < 0 ? '-' : '') + fixed(abs(v), n - 1 - e);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** The unit's own semitones to hertz: note 0 is 8.1758 Hz. */
function noteHz(n) {
  const v = f32(Math.max(-100, Math.min(200, f32(n))) * f32(0.0833333358));
  const i = Math.floor(v);
  const x = f32(v - i);
  return ((256 * 2 ** i) / (1380856 + x * (x * (330690.844 + x * (x * 9443.35059 - 73532.8438)) - 957029.375))) * 44100;
}
const db = (r) => 20 * log10(r);
const level = (k, n = (v) => fx(v, 3)) => ({ text: (x) => (x <= 0 ? '-inf dB' : `${n(db(f32(f32(f32(x) * f32(x)) * k)))} dB`), amount: (x) => (x <= 0 ? -Infinity : db(x * x * k)) });
const lin = (k, o, t) => ({ text: (x) => t(f32(f32(f32(x) * k) + o)), amount: (x) => x * k + o });
const secs = (amount, digits = 3) => ({ text: (x) => `${g(amount(f32(x)), digits)} secs`, amount, unit: 's' });
const hz = (amount) => ({ text: (x) => `${g(f32(amount(f32(x))), 3)} Hz`, amount, unit: 'Hz' });
const pct = (n = 2, plus = false) => (v) => `${fx(v, n, plus)} %`;

/** Speeds: hertz from 1 Hz up, seconds a cycle below. */
const lfoHz = (x) => 99.9958333 * x ** 4 + 1 / 240;
const cycles = (f) => (f >= 1 ? `${g(f, 3)} Hz` : `${fx(1 / f, 2)} secs`);
/** Kernel envelope times: the unit counts them back from the rate it plays them at. */
function kernelAttack(x) {
  const y = x * x;
  const a = y < 6.5965778e-6 ? 1 : 0.000105545245 / y;
  return a >= 1 ? 0 : -0.00102792319 / Math.log(1 - a);
}
const kernelTime = (s) => (s < 0.01 ? `${fx(s * 1000, 2)} ms` : s < 0.1 ? `${fx(s * 1000, 1)} ms` : s < 1 ? `${fx(s * 1000, 0)} ms` : `${fx(s, 2)} s`);
const DRIVES = ['PNP', 'Tube', 'PickUp', 'Diode', 'Crunch', 'Cuff'];

// d of the EQ: [master gain, frequency shift]
const eqAt = (x, d) => Math.max(0, Math.min(1, f32(x) + f32(d?.[1] ?? 0.5) - 0.5));
const eqHz = (lo, hi, n) => ({ text: (x, d) => `${fx(f32(lo * 2 ** f32(f32(log2(hi / lo)) * f32(eqAt(x, d)))), n)} Hz`, amount: (x, d) => lo * (hi / lo) ** eqAt(x, d), unit: 'Hz' });

export const TEXTS = {
  '': { text: (x) => fx(f32(x), 2), amount: (x) => x },
  b: lin(2, -1, (v) => fx(v, 2, true)),
  pct: lin(100, 0, pct()),
  pct2: lin(200, 0, pct()),
  bi: lin(200, -100, pct(2, true)),
  keytrack: lin(400, -200, pct(2, true)),
  cents: lin(200, -100, (v) => `${fx(v, 1, true)} cents`),
  pan: { text: (x) => { const p = (f32(x) - 0.5) * 200; return p <= -99.5 ? 'L' : p >= 99.5 ? 'R' : p === 0 ? 'Center' : `${g(abs(p), 2)}% ${p < 0 ? 'L' : 'R'}`; }, amount: (x) => x * 200 - 100, sides: true },
  stereo: { text: (x) => (x <= 0 ? 'Center' : x >= 1 ? 'L/R Split' : `${g(f32(f32(x) * 180), 3)} deg`), amount: (x) => x * 180 },
  vol: level(1),
  dflevel: level(4),
  invol: level(6, (v) => g(v, 3)),
  phase: { text: (x) => (x < 0.9986111 ? `${fx(f32(x) * 360, 0)} deg` : 'Free'), amount: (x) => x * 360 },
  deg360: lin(360, 0, (v) => `${fx(v, 0)} deg`),
  deg180: lin(180, 0, (v) => `${fx(v, 1)} deg`),
  spectrum: { text: (x) => `${fx(f32(2 * f32(x) - 1) ** 3 * 60, 2)} semi`, amount: (x) => (2 * x - 1) ** 3 * 60 },
  travel: {
    text: (x) => { const v = f32(2 * f32(x) - 1); if (abs(v) < 0.02) return 'off'; const f = v ** 3 * 40; return abs(f) >= 1 ? `${g(f, 3)} Hz` : `${fx(1 / f, 2)} secs`; },
    amount: (x) => (2 * x - 1) ** 3 * 40, unit: 'Hz',
  },
  // d: how many waves the table has, when it is known (a table of the patch's own); the unit counts the waves from 0
  wtpos: { text: (x, d) => (d ? fx(f32(x) * (d - 1), 2) : `${fx(x * 100, 2)} %`), amount: (x, d) => (d ? x * (d - 1) : x * 100) },
  wtdrive: {
    text: (x, d) => (!d ? 'FX Off' : d === 4 ? (x <= 0 ? '-inf dB Gain' : `${fx(db(f32(x) * 10), 2)} dB Gain`) : `${['', 'Reduce', 'Trunc', 'Drive'][d]} ${fx(f32(x) * 100, 1)} %`),
    amount: (x, d) => (d === 4 ? (x <= 0 ? -Infinity : db(x * 10)) : x * 100),
  },
  density: lin(7, 1, (v) => `${fx(v, 1)} kernels`),
  spread: { text: (x) => `${g(f32(log2(f32(f32(f32(x) * f32(x)) * 0.0594630949 + 1))) * 1200, 3)} cents`, amount: (x) => log2(x * x * 0.0594630949 + 1) * 1200 },
  sync: { text: (x) => `${g(log2(f32(x) * 7 + 1) * 12, 3)} semi`, amount: (x) => log2(x * 7 + 1) * 12 },
  jitter: lin(200, 0, (v) => `+/- ${fx(v, 1)} cents`),
  plength: { text: (x) => `${fx(f32(f32(f32(f32(x) * f32(0.995)) + f32(0.005)) * 1000), 1)} msec`, amount: (x) => (x * 995 + 5) / 1000, unit: 's' },
  pgate: { text: (x) => `${fx(f32(f32(f32(0.1) + f32(f32(x) * f32(0.9))) * 100), 1)} %`, amount: (x) => 10 + 90 * x },
  pgain: { text: (x) => (x <= 0 ? '-inf dB' : `${fx(db(f32(x) * 10), 2)} dB`), amount: (x) => (x <= 0 ? -Infinity : db(x * 10)) },
  // d: the kernel's pitch mode
  ratio: {
    text: (x, d) => { const v = f32(x); return d === 1 ? `1/${g(f32(f32(v * 100) + 1))}` : d === 3 ? `${fx((2 * v - 1) * 50, 2)} semi` : d === 4 ? `${fx(v * 10000, 2)} Hz` : d === 5 ? `${fx(v * 100, 2)} Hz` : fx(v * 100 + 1, 2); },
    amount: (x, d) => (d === 3 ? (2 * x - 1) * 50 : d === 4 ? x * 10000 : d === 5 ? x * 100 : x * 100 + 1),
  },
  detune: { text: (x, d) => (d > 3 ? 'undefined' : `${fx((f32(x) - 0.5) * 100, 2)} ${d === 2 || d === 3 ? 'Hz' : 'cents'}`), amount: (x, d) => (d > 3 ? x : (x - 0.5) * 100) },
  katt: { text: (x) => kernelTime(kernelAttack(f32(x))), amount: kernelAttack, unit: 's' },
  kdec: { text: (x) => (x >= 1 ? 'endless' : kernelTime(10 * f32(x) * f32(x))), amount: (x) => 10 * x * x, unit: 's' },
  // d: [the Digital Former's type, its colour]
  dfamt: {
    text: (x, d) => {
      const t = d?.[0] ?? 0;
      const v = f32(x);
      if (t === 2) return v <= 0 ? '-inf dB' : `${fx(db((v * v * 10) ** 2), 2, true)} dB`;
      if (t === 3 || t === 4) return `${g(noteHz(v * 127) / (t === 4 ? 2 : 1))} Hz`;
      if (t === 5) return `${fx(1 + log2(1 / Math.max(v * v * 0.5, 0.0009765625)), 3)} bits`;
      return t >= 7 && t <= 30 ? `${g(noteHz(v * 135))} Hz` : fx(v, 2);
    },
    amount: (x, d) => {
      const t = d?.[0] ?? 0;
      if (t === 2) return x <= 0 ? -Infinity : db((x * x * 10) ** 2);
      if (t === 3 || t === 4) return noteHz(x * 127) / (t === 4 ? 2 : 1);
      if (t === 5) return 1 + log2(1 / Math.max(x * x * 0.5, 0.0009765625));
      return t >= 7 && t <= 30 ? noteHz(x * 135) : x;
    },
  },
  dfcol: {
    text: (x, d) => (d === 1 ? DRIVES[Math.max(0, Math.min(5, Math.trunc(0.2 + f32(x) * 5)))] : d === 2 ? (x < 0.5 ? 'Normal' : 'Reverse') : d === 5 ? `1 / ${fx(1 / Math.min(1, Math.max(0.001, (1 - f32(x)) ** 4)), 3)}` : fx(f32(x), 2)),
    amount: (x, d) => (d === 5 ? 1 / Math.min(1, Math.max(0.001, (1 - x) ** 4)) : x),
    names: (d) => (d === 1 ? DRIVES.map((n, i) => [i ? (i - 0.2) / 5 + 0.0001 : 0, n]) : d === 2 ? [[0, 'Normal'], [0.5, 'Reverse']] : null),
  },
  // d: 1 the digital filter, 0 the analog one
  cutoff: { text: (x, d) => { const v = f32(x); return `${g(noteHz(d ? v * 135 : v * 127 + (v > 0.7 ? (v - 0.699999988) * 30 : 0)))} Hz`; }, amount: (x, d) => noteHz(d ? x * 135 : x * 127 + Math.max(0, x - 0.7) * 30), unit: 'Hz' },
  env: secs((x) => (x <= 0 ? 0 : 60 * pow(10, 3 * (x - 1)) - 0.001)),
  sq2: secs((x) => 2 * x * x),
  sq10: secs((x) => 10 * x * x),
  sq20: secs((x) => 20 * x * x),
  sq10off: { text: (x) => (x >= 1 ? 'Off' : `${g(10 * f32(x) * f32(x), 3)} secs`), amount: (x) => 10 * x * x, unit: 's' },
  glide: secs((x) => 2 * x * x, 2),
  lfo: { text: (x) => cycles(lfoHz(f32(x))), amount: lfoHz, unit: 'Hz' },
  kshape: { text: (x) => { const b = f32(f32(x) * 100); return b <= 0 ? 'A 100%' : b >= 100 ? 'B 100%' : `A ${fx(f32(f32(1 - f32(x)) * 100), 0)}% + B ${fx(b, 0)}%`; }, amount: (x) => x * 100 },
  gain24: lin(24, 0, (v) => `${fx(v, 1, true)} dB`),
  gain20: lin(40, -20, (v) => `${fx(v, 1, true)} dB`),
  gain30: lin(60, -30, (v) => `${fx(v, 2, true)} dB`),
  tremspeed: hz((x) => 39.9 * x * x + 0.1),
  chspeed: hz((x) => 19.999 * x * x + 0.001),
  phspeed: hz((x) => 5 * x * x + f32(0.01)),
  flspeed: hz((x) => 20 * x ** 4 + 0.001),
  cub20: { text: (x) => `${fx(20 * f32(x) ** 3, 2)} Hz`, amount: (x) => 20 * x ** 3, unit: 'Hz' },
  chdelay: { text: (x) => `${g(f32(f32(f32(x) * f32(x)) * 200), 3)} ms`, amount: (x) => 0.2 * x * x, unit: 's' },
  flcenter: { text: (x) => `${g(25 * f32(x) * f32(x) + 0.0226757, 3)} ms`, amount: (x) => (25 * x * x + 0.0226757) / 1000, unit: 's' },
  delay: { text: (x) => { const y = f32(x) * f32(x); const s = 2 * y + 0.0000226757; return y < 0.05 ? `${fx(s * 1000, 3)} ms` : `${fx(s, 3)} sec`; }, amount: (x) => 2 * x * x + 0.0000226757, unit: 's' },
  xfade: { text: (x) => { const v = f32((f32(x) - 0.5) * 200); return x >= 0.489 && x <= 0.511 ? 'Center' : `${fx(abs(v), 2)}% ${v < 0 ? 'L-R' : 'R-L'}`; }, amount: (x) => x * 200 - 100 },
  // d: [master gain, frequency shift]
  eqgain: { text: (x, d) => `${fx(((f32(x) - 0.5) * f32(d?.[0] ?? 1) + 0.5) * 40 - 20, 1, true)} dB`, amount: (x, d) => ((x - 0.5) * (d?.[0] ?? 1) + 0.5) * 40 - 20 },
  eqlow: eqHz(30, 450, 1),
  eqmid: eqHz(200, 7000, 0),
  eqhigh: eqHz(1500, 20000, 1),
  cthr: { text: (x) => `${fx((1 - f32(x)) * -50, 2)} dB`, amount: (x) => (1 - x) * -50 },
  cratio: { text: (x) => `1 : ${fx(99 * f32(x) ** 3 + 1, 1)}`, amount: (x) => 99 * x ** 3 + 1 },
  ms200: { text: (x) => `${fx(f32(x) * 200, 2)} msec`, amount: (x) => x * 0.2, unit: 's' },
  ms2000: { text: (x) => `${fx(f32(x) * 2000, 2)} msec`, amount: (x) => x * 2, unit: 's' },
  look: { text: (x) => `${fx(f32(x) * 1.97278917, 2)} msec`, amount: (x) => x * 0.00197278917, unit: 's' },
  bpm: lin(380, 20, (v) => `${fx(v, 1)} BPM`),
  swing: lin(f32(0.9), f32(0.05), (v) => fx(v, 2)),
};
// the input's converter: steps of half a decibel, silent below -100 dB
TEXTS.reclevel = { text: (x) => { const n = Math.trunc(f32(x) * 255 + 1e-3); return n > 14 ? `${fx(n / 2 - 107.5, 1)} dB` : '-inf dB'; }, amount: (x) => x * 127.5 - 107.5 };
TEXTS.krel = TEXTS.kdec;
TEXTS.wtposk = TEXTS.wtpos;

export const shown = (name, x, d) => TEXTS[name].text(x, d);

const FACTOR = { ms: 0.001, msec: 0.001, s: 1, sec: 1, secs: 1, second: 1, seconds: 1, hz: 1, khz: 1000, k: 1000 };
/** The setting (0..1) for a typed text, or null. Numbers are read in the unit shown at the present value when no unit is typed. */
export function typed(name, text, d, now = 0.5) {
  const t = TEXTS[name];
  const s = String(text).trim().toLowerCase();
  if (!s) return null;
  for (const [x, n] of t.names?.(d) || []) if (n.toLowerCase() === s) return x;
  for (const x of [0, 0.5, 1]) if (t.text(x, d).toLowerCase() === s) return x;
  const m = /([+-]?)\s*(\d+(?:[.,]\d+)?|\.\d+)\s*([a-z]*)/.exec(s.replace(/^1\s*[:/]\s*/, ''));
  if (/inf/.test(s)) return 0;
  if (!m || t.names?.(d)) return null;
  let v = Number(m[2].replace(',', '.')) * (m[1] === '-' ? -1 : 1);
  if (t.sides && /\bl\b|%l|left/.test(s)) v = -abs(v);
  if (name === 'xfade' && /l-r/.test(s)) v = -abs(v);
  if (t.unit) {
    // no unit typed: the one the present value shows
    const u = FACTOR[m[3]] ? m[3] : (/([a-z]+)$/i.exec(t.text(now, d))?.[1] || '').toLowerCase();
    const time = /^(ms|msec|s|secs?|seconds?)$/.test(u);
    v *= FACTOR[u] ?? 1;
    if (t.unit === 'Hz' && time && (name === 'lfo' || name === 'travel')) v = v ? 1 / v : 0;
  }
  // every kind rises (or falls) all the way: halve the range
  const at = (x) => t.amount(x, d);
  const up = at(1) >= at(0);
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if ((at(mid) < v) === up) lo = mid; else hi = mid; }
  return hi > 0.9999999 ? 1 : lo < 0.0000001 ? 0 : (lo + hi) / 2;
}
