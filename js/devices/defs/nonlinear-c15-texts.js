// How the Nonlinear Labs C15 writes its values. A value is 0 to 1, or -1 to 1. Written anew from the rules that its program sends to every client;
// tests/nonlinear-c15.test.js holds the results against those rules. docs/devices/nonlinear-labs-c15.md.
import { SCALES } from './nonlinear-c15-data.js';

export const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], PRIORITY = ['Lowest', 'Latest', 'Highest'], LEGATO = ['None', 'Envelopes', 'Glide', 'Env & Glide'];
const KEYBED = Array.from({ length: 61 }, (_, i) => `${KEYS[i % 12]}${Math.floor(i / 12) + 1}`), LOG = Math.log(16000) - Math.log(0.1), LIM = 10 / 21, sign = (x) => (x < 0 ? -1 : 1);
/** Scales that are lists: value 0 to 1 over the places. */
export const LISTS = { switch: ['Off', 'On'], priority: PRIORITY, legato: LEGATO, key: KEYS, note: KEYBED, voices: Array.from({ length: 24 }, (_, i) => (i ? `${i + 1} voices` : '1 voice (off)')) };
/** The number that is shown, from the value. */
const NUMBER = {
  line: (v, [, a, b], bip) => (bip ? (v + 1) / 2 : v) * (b - a) + a,
  time: (v) => (v < 0.01 ? 11.3 * v : 0.1 * Math.exp(LOG * v)), release: (v) => (v < 1 / 101 ? 11.3 * v : v > 100 / 101 ? Infinity : 0.1 * Math.exp(LOG * v * 1.01)),
  level: (v) => (v === 0 ? -Infinity : 20 * Math.log10(4 * v * v)), offset: (v) => (Math.abs(v) < LIM ? 100 * v / LIM : sign(v) * (100 + 1100 * (Math.abs(v) - LIM) / (1 - LIM))),
  decay: (v) => (v ? sign(v) * Math.exp(Math.abs(v) * 11.5129) : 0), curve: (v) => v * Math.abs(v) * 100, square: (v, [, k]) => v * v * k, plain: (v, [, k]) => v * k,
};
const UNIT = { time: 'ms', release: 'ms', level: 'dB', offset: 'ct', decay: 'ms', curve: '%' };
const digits = (x, n) => String(parseFloat(x.toPrecision(n)));
/** A number with a fixed count of decimals, halves away from zero. */
const fixed = (x, n) => { const k = 10 ** n, r = Math.round(Math.abs(x) * k) / k; return (x < 0 && r ? -r : r).toFixed(n); };
/** A level: four digits, at most three decimals, two below 10. */
function level(x) {
  const a = Math.abs(x); if (a < 0.0001) return '0.00'; let n = 0; for (let y = a; Math.round(y) < 1000; y *= 10) n++;
  const r = Math.round(a * 10 ** n) / 10 ** n; return (x < 0 ? '-' : '') + r.toFixed(r < 10 ? 2 : Math.min(3, n));
}
export const scaleOf = (s) => (typeof s === 'number' ? SCALES[s] : s);
export const listOf = (s) => LISTS[scaleOf(s)[0]] ?? null;
export function textOf(s, v, bip = false) {
  const c = scaleOf(s), kind = c[0], list = LISTS[kind]; if (list) return list[placeOf(s, v)];
  const x = NUMBER[kind](v, c, bip); if (x === Infinity) return 'inf'; if (x === -Infinity) return '-inf dB';
  const n = kind === 'line' ? fixed(x, c[4]) : kind === 'offset' ? fixed(x, 1) : kind === 'level' ? level(x) : digits(x, 3); return `${n} ${kind === 'line' ? c[3] : kind === 'square' || kind === 'plain' ? c[2] : UNIT[kind]}`;
}
export const placeOf = (s, v) => { const n = listOf(s).length - 1; return Math.max(0, Math.min(n, Math.round(v * n))); };
/** The value for a typed text, or null. The scales rise with the value, so the value is found by halving. */
export function valueOf(s, text, bip = false) {
  const c = scaleOf(s), t = String(text).trim().toLowerCase(), list = LISTS[c[0]]; if (list) { const i = list.findIndex((x) => x.toLowerCase() === t); return i < 0 ? null : i / (list.length - 1); }
  if (/^\+?inf/.test(t)) return c[0] === 'release' ? 1 : null; if (/^-inf/.test(t)) return c[0] === 'level' ? 0 : null;
  const m = /^([+-]?\d*[.,]?\d+)\s*(ms|s|hz|db|st|ct|%|°|db\/st)?$/.exec(t); if (!m) return null; const x = Number(m[1].replace(',', '.')) * (m[2] === 's' ? 1000 : 1), f = (v) => NUMBER[c[0]](v, c, bip);
  if (m[2] === 's' && !['time', 'release', 'decay'].includes(c[0]) && c[2] !== 'ms') return null;
  let a = bip ? -1 : 0, b = 1; if (x < f(a) - 1e-9 || (x > f(b) + 1e-9)) return null; if (c[0] === 'line') return (x - c[1]) / (c[2] - c[1]) * (b - a) + a;
  for (let i = 0; i < 60; i++) { const v = (a + b) / 2; if (f(v) < x) a = v; else b = v; } return Math.abs(b) < 1e-12 ? 0 : b;
}
/** A modulation amount, -1 to 1. */
export const amountText = (s, v) => textOf(s, v, true);
