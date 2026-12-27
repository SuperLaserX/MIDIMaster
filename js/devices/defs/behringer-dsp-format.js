// Behringer DSP1124P, DSP1224P, DSP1424P and DSP2024P: messages, the memory in a dump, presets, value texts
// (docs/devices/behringer-dsp2024p.md). Everything here is from the units' own software, run in an emulator.
import { ALG_1224, ALG_2024, LISTS } from './behringer-dsp-tables.js';

export const HEAD = [0xf0, 0x00, 0x20, 0x32], ALL = 0x40, MEMORY = 1024;
const CMD = { identify: 0x40, meters: 0x44, status: 0x45, dump: 0x4f };

// ---------------------------------------------------------------- the memory in one message
/** 7 bytes travel as 8, as one stream of bits, highest first. */
export function pack7(bytes) {
  const out = []; let acc = 0, n = 0;
  for (const b of bytes) { acc = (acc << 8) | b; n += 8; while (n >= 7) { n -= 7; out.push((acc >> n) & 127); } acc &= (1 << n) - 1; }
  if (n) out.push((acc << (7 - n)) & 127);
  return out;
}
export function unpack7(sevens) {
  const out = []; let acc = 0, n = 0;
  for (const b of sevens) { acc = (acc << 7) | (b & 127); n += 7; if (n >= 8) { n -= 8; out.push((acc >> n) & 255); acc &= (1 << n) - 1; } }
  return out;
}
const TAIL = [...'AllOK'].map((c) => c.charCodeAt(0));

/** Messages of one model. They go to channel 40h, which every unit hears; its answers carry its own MIDI channel. */
export function messages(M) {
  const is = (raw) => raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0x20 && raw[3] === 0x32 && raw[5] === M.product && raw.at(-1) === 0xf7;
  const lead = M.requests ? 7 : 6, size = lead + 1176 + 1;
  const isDump = (raw) => is(raw) && raw.length === size && (!M.requests || raw[6] === 0x0f) && unpack7(Array.from(raw).slice(lead, -1)).slice(-5).every((v, i) => v === TAIL[i]);
  const ask = (c) => [...HEAD, ALL, M.product, c, 0xf7];
  return {
    is, isDump, identify: () => ask(CMD.identify), status: () => ask(CMD.status), dump: () => ask(CMD.dump),
    isIdentity: (raw) => is(raw) && raw[6] === 0 && raw.length === 10, isStatus: (raw) => is(raw) && raw[6] === 5 && raw.length === M.statusSize,
    isRequest: (raw) => is(raw) && raw.length === 8 && raw[6] >= 0x40,
    memoryFrom: (raw) => { const b = unpack7(Array.from(raw).slice(lead, -1)); return Uint8Array.from(b.slice(0, MEMORY)); },
    memoryTo: (mem, ch = ALL) => [...HEAD, ch, M.product, ...(M.requests ? [0x0f] : []), ...pack7([...mem.slice(0, MEMORY), ...TAIL]), 0xf7],
  };
}

// ---------------------------------------------------------------- settings of the effect algorithms (1224, 2024)
const r3 = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
const plain = (v) => String(+v.toFixed(v % 1 ? 2 : 0));
/** A value with its unit, as short as the unit's display. */
export function withUnit(v, unit) {
  if (unit === 'Hz') return v >= 1000 ? `${r3(v / 1000)} kHz` : `${v < 10 ? v.toFixed(2) : v < 100 ? +v.toFixed(1) : v.toFixed(0)} Hz`;
  if (unit === 'ms') return v >= 1000 ? `${+(v / 1000).toFixed(3)} s` : `${v < 10 ? +v.toFixed(2) : v < 100 ? +v.toFixed(1) : v.toFixed(0)} ms`;
  return `${plain(v)}${unit === '%' || unit === '°' ? unit : unit === 'ct' ? ' cent' : unit === 'st' ? '' : unit ? ` ${unit}` : ''}`;
}
function parse(text, max) {
  if (!text) return null;
  const at = text.indexOf('='), label = at < 0 ? text : text.slice(0, at), s = at < 0 ? '0' : text.slice(at + 1), p = { label, max, spec: s[0] };
  if (s === '%') return { ...p, phys: (v) => v, unit: '%' };
  if (s === 'n') return { ...p, phys: (v) => v + 1, unit: '' };
  if ('0uv'.includes(s)) return { ...p, phys: (v) => v, unit: '', follows: s === 'u' };
  if (s === 'b' || s === 'm' || s === 's') return { ...p, phys: (v) => v, unit: s === 's' ? '%' : '' };
  if (s[0] === 'o') return { ...p, options: s.slice(2).split('|') };
  const [body, last] = s.split('>'), [spec, first] = body.split('<'), [k, a, b, unit = ''] = spec.split(':');
  if (k === 'x') { const l = LISTS[a]; return { ...p, first, last, list: l, phys: (v) => l[v], unit: a.startsWith('t') ? 'ms' : ':1' }; }
  const lo = +a, hi = +b;
  return { ...p, first, last, lo, hi, unit, signed: k === 'l' && lo * hi < 0, phys: k === 'g' ? (v) => lo * (hi / lo) ** (v / max) : (v) => lo + ((hi - lo) * v) / max };
}
/** The speed of the ring modulator and the resonator by its mode: LFO, envelope, random, sine. */
const speedOf = (mode, v) => (mode === 0 ? withUnit(0.1 * 100 ** (v / 127), 'Hz') : mode === 1 ? withUnit(5 + 495 * (v / 127) ** 2, 'ms') : withUnit(100 ** (v / 127), 'Hz'));
/** The text of a value; mode: the value of Edit E, which some settings follow. */
export function textOf(p, v, mode = 0) {
  if (p.options) return p.options[v] ?? String(v);
  if (p.spec === 'm') return speedOf(mode, v);
  if (p.spec === 'b') return v <= 50 ? `50 / ${v}` : `${100 - v} / 50`;
  if (p.first && v === 0) return p.first;
  if (p.last && v === p.max) return p.last;
  if (p.follows && v === 0) return '0 (controller)';
  const x = p.phys(v); if (p.unit === ':1') return `${x}:1${v === p.max ? ' (last step)' : ''}`;
  return `${p.signed && x > 0 ? '+' : ''}${withUnit(x, p.unit)}`;
}
const algorithms = (rows) => rows.map(([name, kind, specs, max, init]) => ({ name, kind, max, init, params: specs.split(';').map((s, i) => parse(s, max[i])) }));

// ---------------------------------------------------------------- models
const bits = (list) => list.reduce((a, [, n]) => a + n, 0);
/** DSP1424P: a preset is 20 bytes of bit fields, highest first; L and R of each setting follow each other. */
export const F1424 = [['out', 6], ['density', 7], ['speed', 7], ['range', 5], ['dnThr', 7], ['dnSens', 7], ['exP', 7], ['exTune', 7], ['bassP', 7], ['bassTune', 7], ['xover', 5]];
export const MAX_1424 = [48, 100, 99, 24, 91, 100, 100, 100, 100, 100, 30, 1];
export const FREQS = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];
/** DSP1124P: Hz of a frequency value 0-600: 20 even steps between two ISO frequencies. */
export const hz1124 = (v) => { const k = Math.floor(v / 20), f = v % 20; return FREQS[k] + (f ? ((FREQS[k + 1] - FREQS[k]) * f) / 20 : 0); };

/** Presets of the two effect units: algorithm, its settings, EQ low, EQ high, mix. */
function effects(algs, edits, o) {
  const size = edits + 4, LOW = edits + 1, HIGH = edits + 2, MIX = edits + 3;
  const slotOf = (i) => (i === MIX ? edits : i - 1); // its place in the algorithm's row
  const maxOf = (d, i) => (i === 0 ? algs.length - 1 : i === LOW || i === HIGH ? 32 : algs[d[0]].max[slotOf(i)]);
  return {
    algs, size, edits, LOW, HIGH, MIX, maxOf, paramOf: (d, i) => algs[Math.min(d[0], algs.length - 1)].params[slotOf(i)],
    select(d, a) { d[0] = a; algs[a].init.forEach((v, k) => { d[k === edits ? MIX : k + 1] = v; }); return d; },
    /** Values into the ranges of the algorithm; a setting that it does not have stays as it is. */
    fit(d) {
      let n = 0; if (d[0] >= algs.length) { d[0] = 0; n++; }
      for (let i = 1; i < size; i++) { const m = maxOf(d, i), v = Math.min(d[i], m || 127); if (v !== d[i]) { d[i] = v; n++; } }
      if (o.pair === d[0]) { const b = Math.max(1, d[6]), a = Math.min(d[5], b - 1); if (a !== d[5] || b !== d[6]) { d[5] = a; d[6] = b; n++; } } // the start of a sample is before its end
      return n;
    },
    /** The same sound: a setting that the algorithm does not have does not count. */
    same: (a, b) => a.every((v, i) => v === b[i] || maxOf(a, i) === 0),
    ccs: (d) => [[o.cc[0], d[0]], ...Array.from({ length: size - 1 }, (_, k) => k + 1).filter((i) => maxOf(d, i) > 0).sort((a, b) => (o.pair === d[0] ? (b === 6) - (a === 6) : 0)).map((i) => [o.cc[i], d[i]])],
    ...o,
  };
}
const side = (i, s) => i + 12 * s;
export const MODELS = {
  1224: effects(algorithms(ALG_1224), 5, {
    key: '1224', product: 4, requests: true, statusSize: 10, count: 100, rom: 0, cc: [50, 51, 52, 53, 54, 55, 57, 58, 59], store: 60, current: (mem) => [1, mem[0x3ff] % 100],
    // the seven bits of the mix are in the top bits of the other bytes
    get(mem, n) { const b = mem.slice(n * 8, n * 8 + 8); return Uint8Array.from([b[0], b[1], b[2], b[3] & 127, b[4] & 127, b[5] & 127, b[7] & 63, b[6] & 63, (b[7] >> 6) | ((b[6] >> 6) << 2) | ((b[5] >> 7) << 4) | ((b[4] >> 7) << 5) | ((b[3] >> 7) << 6)]); },
    put(mem, n, d) { const m = d[8]; mem.set([d[0], d[1], d[2], d[3] | ((m >> 6 & 1) << 7), d[4] | ((m >> 5 & 1) << 7), d[5] | ((m >> 4 & 1) << 7), d[7] | ((m >> 2 & 3) << 6), d[6] | ((m & 3) << 6)], n * 8); },
    settings: { channel: 0x3f8, omni: 0x3f9, mode: 0x3fa },
  }),
  2024: effects(algorithms(ALG_2024), 6, {
    key: '2024', product: 0x10, requests: true, statusSize: 10, count: 100, rom: 100, cc: [102, 103, 104, 105, 106, 107, 108, 109, 110, 111], store: 112, pair: 56, current: (mem) => (mem[0x3f0] >= 100 ? [1, mem[0x3f0] - 100] : [0, mem[0x3f0]]),
    get: (mem, n) => Uint8Array.from(mem.slice(n * 10, n * 10 + 10)), put(mem, n, d) { mem.set(d, n * 10); },
    settings: { channel: 0x3f1, omni: 0x3f2, mode: 0x3f3 },
  }),
  1424: {
    key: '1424', product: 5, requests: true, statusSize: 11, count: 50, rom: 0, size: 26, WIDTH: 24, COUPLE: 25, cc: [70, 73, 74, 75, 76, 77, 79, 80, 81, 82, 83, 71], store: 86, current: (mem) => [1, mem[0x3ff] % 50],
    maxOf: (_d, i) => (i === 24 ? 100 : i === 25 ? 1 : MAX_1424[i % 12]),
    get(mem, n) {
      let at = n * 160; const take = (k) => { let v = 0; while (k--) { v = (v << 1) | ((mem[at >> 3] >> (7 - (at & 7))) & 1); at++; } return v; }, d = new Uint8Array(26);
      F1424.forEach(([, k], i) => { d[side(i, 0)] = take(k); d[side(i, 1)] = take(k); });
      d[24] = take(7); d[25] = take(1); take(1); d[side(11, 0)] = take(1); d[side(11, 1)] = take(1); return d;
    },
    put(mem, n, d) {
      let at = n * 160; const add = (v, k) => { while (k--) { const m = 128 >> (at & 7); mem[at >> 3] = (mem[at >> 3] & ~m) | ((v >> k) & 1 ? m : 0); at++; } };
      F1424.forEach(([, k], i) => { add(d[side(i, 0)], k); add(d[side(i, 1)], k); });
      add(d[24], 7); add(d[25], 1); add(0, 1); add(d[side(11, 0)], 1); add(d[side(11, 1)], 1);
    },
    fit(d) { let n = 0; for (let i = 0; i < 26; i++) { const v = d[25] && i > 11 && i < 24 ? d[i - 12] : Math.min(d[i], this.maxOf(d, i)); if (v !== d[i]) { d[i] = v; n++; } } return n; },
    // coupling and uncoupling stop the unit for half a second: CC 78 = 127, which it ignores, marks the pause (kit, pace)
    ccs(d) { const one = (s) => this.cc.map((c, i) => [c, d[side(i, s)]]), rest = [78, 127]; return [[78, 1], rest, ...one(0), [78, 2], ...one(1), ...(d[25] ? [[78, 0], rest] : [[78, 1]]), [72, d[24]]]; },
    same: (a, b) => a.every((v, i) => v === b[i]),
    settings: { channel: 0x3fb, omni: 0x3fc, mode: 0x3fd },
  },
  1124: {
    key: '1124', product: 3, requests: false, count: 10, rom: 0, size: 121, COUPLE: 120, store: 18, current: (mem) => [1, Math.max(0, mem[0x3f0] - 1) % 10],
    // 24 filters (left 1-12, right 1-12) of 5 bytes: mode, frequency (two bytes, 7 bits in the lower), bandwidth, gain
    maxOf: (_d, i) => (i === 120 ? 1 : [3, 4, 127, 119, 64][i % 5]),
    get(mem, n) {
      const d = new Uint8Array(121), at = n * 96;
      for (let f = 0; f < 24; f++) { const b = mem.slice(at + f * 4, at + f * 4 + 4), v = ((b[0] & 15) << 8) | b[1]; d.set([(b[0] >> 4) & 3, v >> 7, v & 127, b[2] & 127, b[3] >> 1], f * 5); }
      d[120] = mem[at] >> 7; return d;
    },
    put(mem, n, d) { for (let f = 0; f < 24; f++) { const [m, h, l, bw, g] = d.slice(f * 5, f * 5 + 5), v = (h << 7) | l; mem.set([(m << 4) | (v >> 8) | (f || !d[120] ? 0 : 128), v & 255, bw, g << 1], n * 96 + f * 4); } },
    fit(d) {
      let n = 0; const put = (i, v) => { if (d[i] !== v) { d[i] = v; n++; } };
      for (let i = 0; i < 121; i++) put(i, Math.min(d[i], this.maxOf(d, i)));
      for (let f = 0; f < 24; f++) if (d[f * 5 + 1] * 128 + d[f * 5 + 2] > 600) { put(f * 5 + 1, 4); put(f * 5 + 2, 88); }
      if (d[120]) for (let i = 0; i < 60; i++) put(60 + i, d[i]);
      return n;
    },
    ccs(d) {
      const out = [];
      for (const s of [0, 1]) { out.push([12, s + 1]); for (let f = 0; f < 12; f++) out.push(...this.filter(d, s, f)); }
      out.push([12, d[120] ? 0 : 1]); return out;
    },
    /** A filter takes its values only when it is off or parametric: the mode goes last. */
    filter(d, s, f) { const [m, h, l, bw, g] = d.slice((s * 12 + f) * 5, (s * 12 + f) * 5 + 5), [k, fine] = split1124((h << 7) | l); return [[10, f], [11, 1], [13, k], [14, fine], [15, bw], [16, g], ...(m === 1 ? [] : [[11, m]])]; },
    /** The gain of an automatic filter is the unit's own: it starts at 0 dB. */
    same: (a, b) => a.every((v, i) => v === b[i] || (i < 120 && i % 5 === 4 && a[i - 4] > 1)),
    settings: { channel: 0x3f4, omni: 0x3f5, mode: 0x3f6 },
  },
};
/** The frequency 0-600 as the two controllers: ISO frequency 0-30 and fine 0-19 (9 is the middle). */
export function split1124(v) { let k = Math.floor((v + 9) / 20), f = v - k * 20 + 9; if (k > 30) { k = 30; f = 9; } return [k, f]; }
export const bitsOf1424 = 2 * bits(F1424) + 11;
