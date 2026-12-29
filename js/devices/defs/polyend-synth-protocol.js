// Polyend Synth, OS 2.0.1: how the unit writes a value, how it turns controllers into values and back, and its .patch files.
// Everything here is compared with the unit's own program (tools/polyend/check_synth.mjs). docs/devices/polyend-synth.md.
//
// A .patch file is a protobuf message. 1: the engine. 6: every value in the order of the engine's list, a float each. 7, four
// times: { 1: the sample's path }. 8, eight times: a macro { 1: name, 2: bipolar, 3: count, 4, six times: { 1: parameter, 2:
// amount } }. 12: 1. A 0 is left out, but not in 6: the unit takes the start value for one that is missing there
// or out of range.
import { ENGINES, LISTS } from './polyend-synth-data.js';

export { ENGINES, LISTS };
export const POSITIONS = 12700; // steps of a knob: 100 to a step of MIDI, so every controller value is one of them
export const FIXED_MACROS = { 6: 'Velocity', 7: 'Aftertouch/Pressure' }; // the unit names these two itself and keeps them unipolar
export const VALUES = 74, SAMPLES = 4, MACROS = 8, ENTRIES = 6, PATH = 256, NAME = 64, MACRO_NAME = 20, AMOUNT = 2;
// ------------------------------------------------------------------ a patch as the editor holds it
const V = 4, S = V + 4 * VALUES, SIZE_S = 2 + PATH, M = S + SAMPLES * SIZE_S, SIZE_M = MACRO_NAME + 1 + 5 * ENTRIES;
export const PATHS_AT = S, MACROS_AT = M, NAME_AT = M + MACROS * SIZE_M, PATCH_BYTES = NAME_AT + NAME;
const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const BY_ID = new Map(ENGINES.map((e) => [e.id, e]));
export const engineOf = (d) => BY_ID.get(d[0]) ?? ENGINES[0];
export const valueOf = (d, i) => view(d).getFloat32(V + 4 * i, true);
export const setValue = (d, i, v) => view(d).setFloat32(V + 4 * i, v, true);
const text = (d, at, n) => { let t = ''; for (let i = 0; i < n && d[at + i]; i++) t += String.fromCharCode(d[at + i]); return t; };
const put = (d, at, n, t) => { for (let i = 0; i < n; i++) d[at + i] = i < t.length ? t.charCodeAt(i) & 255 : 0; };
export const nameOf = (d) => text(d, NAME_AT, NAME);
export const setName = (d, t) => { put(d, NAME_AT, NAME, t); return d; };
export const samplePath = (d, k) => text(d, S + k * SIZE_S + 2, Math.min(PATH, d[S + k * SIZE_S] | d[S + k * SIZE_S + 1] << 8));
export function setSamplePath(d, k, t) { const at = S + k * SIZE_S, p = String(t).slice(0, PATH); d[at] = p.length & 255; d[at + 1] = p.length >> 8; put(d, at + 2, PATH, p); }
const macroAt = (k) => M + k * SIZE_M, entryAt = (k, j) => macroAt(k) + MACRO_NAME + 1 + 5 * j;
export const macroName = (d, k) => text(d, macroAt(k), MACRO_NAME);
export const setMacroName = (d, k, t) => put(d, macroAt(k), MACRO_NAME, t);
export const isBipolar = (d, k) => d[macroAt(k) + MACRO_NAME] === 1;
export const setBipolar = (d, k, v) => { d[macroAt(k) + MACRO_NAME] = v ? 1 : 0; };
/** What a macro moves: [[parameter, amount]]; the amount 1 is the parameter's whole range. A place without a parameter holds 255. */
export const NO_TARGET = 255;
export const targetOf = (d, k, j) => d[entryAt(k, j)];
export const amountOf = (d, k, j) => view(d).getFloat32(entryAt(k, j) + 1, true);
export function setTarget(d, k, j, i, amount) { d[entryAt(k, j)] = i; view(d).setFloat32(entryAt(k, j) + 1, i === NO_TARGET ? 0 : clamp(amount, -AMOUNT, AMOUNT), true); }
export const macroEntries = (d, k) => Array.from({ length: ENTRIES }, (_, j) => [targetOf(d, k, j), amountOf(d, k, j)]).filter(([i]) => i < engineOf(d).params.length);
export const setMacroEntries = (d, k, list) => { for (let j = 0; j < ENTRIES; j++) setTarget(d, k, j, list[j]?.[0] ?? NO_TARGET, list[j]?.[1] ?? 0); };

// ------------------------------------------------------------------ parameters
const spec = ([name, kind, lo, hi, def, curve]) => ({ name, kind, lo, hi, def, curve, list: typeof kind === 'number' ? LISTS[kind] : null, whole: typeof kind === 'number' || ['ist', 'ic', 'ict'].includes(kind) });
for (const e of ENGINES) {
  e.specs = e.params.map((p, i) => ({ ...spec(p), index: i, cc: p[6], group: p[7], ...(p[0] ? {} : { def: NaN }) }));
  for (const [by, at, i, p] of e.alt) { const s = e.specs[i]; s.by = by; s.at = at; s.other = { ...spec(p), index: i, cc: null, group: s.group }; e.specs[by].turns = [...(e.specs[by].turns ?? []), i]; }
  e.byCc = new Map(e.specs.filter((s) => s.cc != null).map((s) => [s.cc, s]));
}
/** A parameter as it is now: Sync makes a frequency a ratio of the tempo. */
export const specOf = (d, i) => { const s = engineOf(d).specs[i]; return s?.other && (valueOf(d, s.by) !== 0 ? 1 : 0) === s.at ? s.other : s; };

const curve = (k, t) => (k === 1 ? (10 ** t - 1) / 9 : k === 2 ? (10 ** (3 * t) - 1) / 999 : k === 3 ? Math.abs(t) ** 2.5 : t);
const uncurve = (k, x) => (k === 1 ? Math.log10(9 * x + 1) : k === 2 ? Math.log10(999 * x + 1) / 3 : k === 3 ? x ** 0.4 : x);
/** Where a knob stands (0..1) -> the value, and back: the unit's own curves, mirrored around the middle when a value has a sign. */
export function fromKnob(s, t) {
  const x = s.lo < 0 ? (Math.sign(2 * t - 1) * curve(s.curve, Math.abs(2 * t - 1)) + 1) / 2 : curve(s.curve, t), v = s.lo + (s.hi - s.lo) * x;
  return (s.whole ? Math.round(v) : Math.fround(v)) + 0; // no -0
}
export function toKnob(s, v) {
  if (s.hi === s.lo) return 0;
  const x = clamp((v - s.lo) / (s.hi - s.lo), 0, 1); if (s.lo >= 0) return clamp(uncurve(s.curve, x), 0, 1);
  const u = 2 * x - 1; return (Math.sign(u) * uncurve(s.curve, Math.abs(u)) + 1) / 2;
}
/** The controller value for a value, and the value the unit makes of a controller. */
export const ccOf = (s, v) => clamp(Math.round(toKnob(s, v) * 127), 0, 127);
export const fromCc = (s, c) => fromKnob(s, c / 127);
/** What a knob of the unit itself sends: along a line, not the curve, and cut to a whole number. */
export function fromUnit(s, c) { const n = s.hi - s.lo; return s.whole ? s.lo + Math.min(n, Math.ceil((c * n) / 127)) : Math.fround(s.lo + (n * c) / 127); }
/** The step of a knob nearest to a value: of its neighbours the one that shows the same text, if any. */
export function stepFor(s, v) {
  const p = Math.round(toKnob(s, v) * POSITIONS), t = showValue(s, v);
  return [p, p + 1, p - 1].find((q) => q >= 0 && q <= POSITIONS && showValue(s, fromKnob(s, q / POSITIONS)) === t) ?? p;
}
export const inRange = (s, v) => Number.isFinite(v) && v >= s.lo && v <= s.hi;

// ------------------------------------------------------------------ texts, as the unit's screen writes them
/** x with n places; a half goes to the even number. */
function fix(x, n) {
  const m = 10 ** n, y = Math.abs(x) * m, k = Math.floor(y), a = y - k === 0.5 && y < 1e6 ? ((k % 2 ? k + 1 : k) / m).toFixed(n) : Math.abs(x).toFixed(n);
  return (x < 0 || Object.is(x, -0) ? '-' : '') + a;
}
const f = Math.fround, hz = (v) => fix(v, v < 10 ? 2 : v < 100 ? 1 : 0);
const unit = (u) => (v) => `${fix(v, 0)} ${u}`;
const TEXT = {
  pct: (v) => `${fix(f(v * 100), 0)} %`, num: (v) => fix(f(v * 100), 0), level: (v) => `${fix(f(v * 150), 0)} %`, two: (v) => fix(v, 2),
  fine: (v) => `${TEXT.finenum(v)} %`, finenum: (v) => { const x = f(v * 100); return fix(x, Math.abs(x) < 10 ? 1 : 0); },
  mod: (v) => { const a = Math.abs(v); return `${fix(f(v * 100), a < f(0.001) ? 3 : a < f(0.02) ? 2 : a < 0.5 ? 1 : 0)} %`; },
  s: (v) => `${fix(v, v < 1 ? 2 : 1)} s`, lfo: (v) => `${fix(v, v < 10 ? 2 : 1)} Hz`,
  hz: (v) => (v < 1000 ? `${hz(v)} Hz` : `${fix(f(v * f(0.001)), v < 10000 ? 2 : 1)} kHz`), cutoff: (v) => (v >= 20000 ? 'Off' : TEXT.hz(v)),
  delay: (v) => { const t = fix(f(f(2 * v) - 1), 3); return t[0] === '-' ? t : `+${t}`; },
  st: unit('st'), c: unit('c'), ct: unit('ct'), dB: unit('dB'), ist: unit('st'), ic: unit('c'), ict: unit('ct'), // i: whole numbers only
};
export const showValue = (s, v) => (s.list ? s.list[clamp(Math.round(v), 0, s.list.length - 1)] : TEXT[s.kind]?.(v) ?? '');
const SCALE = { pct: 0.01, num: 0.01, level: 1 / 150, fine: 0.01, finenum: 0.01, mod: 0.01 };
/** What was typed -> a value, or null. */
export function readValue(s, t) {
  const x = String(t).trim().toLowerCase().replace(',', '.'), m = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*([a-z%]*)$/.exec(x);
  if (s.kind === 'cutoff' && x === 'off') return s.hi;
  if (!m) return null;
  let v = Number(m[1]) * (SCALE[s.kind] ?? 1); if (m[2] === 'k' || m[2] === 'khz') v *= 1000; if (m[2] === 'ms') v /= 1000; if (s.kind === 'delay') v = (v + 1) / 2;
  return clamp(s.whole ? Math.round(v) : Math.fround(v), s.lo, s.hi) + 0;
}

// ------------------------------------------------------------------ files
const varint = (n) => { const o = []; for (let v = n >>> 0; ; v >>>= 7) { if (v < 128) return [...o, v]; o.push((v & 127) | 128); } };
const part = (n, body) => [n << 3 | 2, ...varint(body.length), ...body], number = (n, v) => (v ? [n << 3, ...varint(v)] : []), letters = (n, t) => (t ? part(n, [...t].map((c) => c.charCodeAt(0) & 255)) : []);
const float = (n, v, always) => { const b = new Uint8Array(4); view(b).setFloat32(0, v, true); return always || b.some(Boolean) ? [n << 3 | 5, ...b] : []; };
/** The file the unit writes for this patch, byte for byte. */
export function writePatch(d) {
  const o = [...number(1, engineOf(d).id)];
  engineOf(d).params.forEach((_, i) => o.push(...part(6, Number.isNaN(valueOf(d, i)) ? [] : float(1, valueOf(d, i), true))));
  for (let k = 0; k < SAMPLES; k++) { const p = samplePath(d, k); o.push(...part(7, p || k < engineOf(d).samples ? [...letters(1, p), 0x12, 0] : [])); }
  for (let k = 0; k < MACROS; k++) {
    const l = macroEntries(d, k), body = [...letters(1, macroName(d, k)), ...number(2, isBipolar(d, k) ? 1 : 0), ...number(3, l.length)];
    for (let j = 0; j < ENTRIES; j++) body.push(...part(4, l[j] ? [...number(1, l[j][0]), ...float(2, l[j][1])] : []));
    o.push(...part(8, body));
  }
  return Uint8Array.from([...o, 0x60, 1]);
}
/** The fields of a message: [[number, value | bytes]]; null when it is none. */
function fields(d) {
  const o = []; let i = 0;
  const vint = () => { let v = 0, s = 0; for (;;) { if (i >= d.length || s > 63) return null; const b = d[i++]; v += (b & 127) * 2 ** s; s += 7; if (b < 128) return v; } };
  while (i < d.length) {
    const t = vint(); if (t == null || t < 8) return null;
    const n = Math.floor(t / 8), w = t % 8;
    if (w === 0) { const v = vint(); if (v == null) return null; o.push([n, v]); }
    else if (w === 5 || w === 1) { const k = w === 5 ? 4 : 8; if (i + k > d.length) return null; o.push([n, d.subarray(i, i + k), w]); i += k; }
    else if (w === 2) { const k = vint(); if (k == null || i + k > d.length) return null; o.push([n, d.subarray(i, i + k), w]); i += k; }
    else return null;
  }
  return o;
}
const first = (l, n) => l.findLast?.((x) => x[0] === n)?.[1], ascii = (b) => (b ? String.fromCharCode(...b) : ''), real = (b) => (b?.length === 4 ? view(b).getFloat32(0, true) : 0);
/** A .patch file as the unit reads it, or null when the unit would refuse it. */
export function readPatch(bytes, name = '') {
  const top = fields(bytes); if (!top) return null;
  const of = (n) => top.filter((x) => x[0] === n && x[2] === 2).map((x) => fields(x[1])), values = of(6), samples = of(7), macros = of(8), id = first(top, 1);
  // the drum-like DIRT patches that came before 2.0.1 carry the number of PHZ
  const e = id === 7 && values.length === 33 ? BY_ID.get(10) : BY_ID.get(id);
  if (!e || values.length !== e.params.length || samples.length !== SAMPLES || macros.length !== MACROS || [...values, ...samples, ...macros].some((x) => !x)) return null;
  const d = new Uint8Array(PATCH_BYTES); d[0] = e.id;
  values.forEach((x, i) => setValue(d, i, first(x, 1) ? real(first(x, 1)) : NaN)); clean(d);
  for (let k = 0; k < SAMPLES; k++) { const p = ascii(first(samples[k], 1)); if (p.length > PATH) return null; setSamplePath(d, k, p); }
  for (let k = 0; k < MACROS; k++) {
    const m = macros[k], list = m.filter((x) => x[0] === 4).map((x) => fields(x[1])), n = ascii(first(m, 1)); if (n.length > 32 || list.length !== ENTRIES || list.some((x) => !x)) return null;
    setMacroName(d, k, FIXED_MACROS[k] ?? n.slice(0, MACRO_NAME)); setBipolar(d, k, !FIXED_MACROS[k] && first(m, 2));
    setMacroEntries(d, k, list.slice(0, Math.min(ENTRIES, first(m, 3) ?? 0)).map((x) => [first(x, 1) ?? 0, real(first(x, 2))]).filter(([i]) => i < e.params.length));
  }
  return setName(d, name);
}
/** Values out of range become the start value, as the unit does when it loads them. */
export function clean(d) {
  const e = engineOf(d);
  for (const second of [false, true]) e.specs.forEach((s, i) => { if (Boolean(s.other) !== second) return; const q = specOf(d, i); if (!inRange(q, valueOf(d, i))) setValue(d, i, q.def); });
  return d;
}

// ------------------------------------------------------------------ a new patch; what the macros move is our own choice
const SAMPLE = { WAVS: 'WAVS/BasicDigital.wav' };
const find = (e, name, group) => e.specs.findIndex((s) => s.name === name && (!group || s.group === group));
export function initPatch(id = 4) {
  const e = BY_ID.get(id) ?? ENGINES[3], d = new Uint8Array(PATCH_BYTES); d[0] = e.id;
  const at = (...names) => names.map((n) => (Array.isArray(n) ? find(e, ...n) : find(e, n))).find((i) => i >= 0);
  e.specs.forEach((s, i) => setValue(d, i, s.def)); // the start values hold for the start position of each Sync
  for (let k = 0; k < e.samples; k++) setSamplePath(d, k, SAMPLE[e.name] ?? '');
  const colour = at('Position 1', 'Shape 1', 'Fatness', 'Shape', 'Position', 'Loop Start', 'Timbre', 'PW'), second = at('Shape 2', 'Position 2', 'Brightness', 'Warp', 'Grain Size', 'Loop Width', 'PW LFO', 'Position');
  const moves = [[[colour, 0.5]], [[second, 0.5]], [[at('FM', 'Warp 1', 'Osc1 XMod', 'Noise', 'Noise Mix', 'Density', 'Pan Spread', 'Space'), 0.3]],
    [[at('Cutoff', 'Brightness'), 1]], [[at('Resonance', 'Damping'), 1]], [[at('Env Amount', 'Form'), 1]], [[at('Volume'), 0.5]], []];
  moves.forEach((m, k) => { setMacroName(d, k, e.macros[k] || ['Timbre', 'Motion', 'Experiment', 'Brightness', 'Damping', 'Form'][k]); setMacroEntries(d, k, m.filter(([i]) => i != null && i >= 0)); });
  return d;
}
/** A macro's controller (102 to 107) -> its value on the unit's screen. */
export const macroFromCc = (v, bipolar = false) => (bipolar ? (Math.min(v, 126) / 126) * 200 - 100 : (v / 127) * 100);
