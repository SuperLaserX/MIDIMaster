// Lexicon MPX G2 (OS 1.10): messages, the 454 bytes of a program and what its values mean. The numbers and texts come from the OS
// (lexicon-mpxg2-data.js); docs/devices/lexicon-mpxg2.md has the evidence.
//
// SysEx F0 06 0F <device> <class> <data, two nibbles a byte, low first> [checksum] F7. The unit sends a checksum and needs none. Classes:
//   01  a value: size word, bytes, number of levels, levels (all words): sets the value at that path of the parameter tree. Whole
//       programs are values too: path 1, 10, hundreds, rest (1, 10, 2, 100 is the current program)
//   06  a request: the class wanted and its data; the unit answers with that class. Asked for a class without an answer, OS 1.10 answers
//       nothing more until it is switched off: only 00-05, 18, 19 and 1A may be asked for
//   11  a text on the unit's display       1A  a program's name and effects
import { TABLES, KINDS, BLOCKS, CONTROLS, SOURCES, PRESET_NAMES } from './lexicon-mpxg2-data.js';
import { DECAY } from './lexicon-mpx1-data.js'; // the two units' reverbs read the same

export { KINDS, BLOCKS, CONTROLS, SOURCES, PRESET_NAMES };
export const SIZE = 454, PROGRAMS = 300, PRESETS = 250, NAME = 12, KNOB_NAME = 9, CURRENT = 0xffff;
export const FX = ['Effect 1', 'Effect 2', 'Chorus', 'Delay', 'Reverb', 'EQ', 'Gain'], COUNT = FX.length;
/** Offsets in a program. */
export const P = { block: 32, flags: 224, routes: 227, toe: 272, alg: 279, name: 286, on: 298, soft: 299, tempo: 319, patch: 327, knob: 387, knobName: 390, input: 452 };
export const SOFT = 10, PATCHES = 5, PATCH = 12, NONE = 0xff, NO_MID = 0x8000;
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

// ------------------------------------------------------------------ messages
export const w16 = (v) => [v & 255, (v >> 8) & 255];
const nibbles = (a) => { const o = []; for (const v of a) o.push(v & 15, (v >> 4) & 15); return o; };
export const message = (dev, cls, data) => [0xf0, 6, 15, dev & 127, cls, ...nibbles(data), 0xf7];
/** The same with the checksum the unit adds. */
export const signedMessage = (dev, cls, data) => { const n = nibbles(data); return [0xf0, 6, 15, dev & 127, cls, ...n, (10 + cls + n.length + n.reduce((a, v) => a + v, 0)) & 127, 0xf7]; };
export const request = (dev, cls, data = []) => message(dev, 6, [cls, ...data]);
export const path = (levels) => [...w16(levels.length), ...levels.flatMap(w16)];
const valueData = (levels, bytes) => [...w16(bytes.length), ...bytes, ...path(levels)];
/** Set the bytes at a path of the parameter tree. */
export const setBytes = (dev, levels, bytes) => message(dev, 1, valueData(levels, bytes));
export const sentBytes = (dev, levels, bytes) => signedMessage(dev, 1, valueData(levels, bytes));
export const askBytes = (dev, levels) => request(dev, 1, path(levels));
const programPath = (n) => (n === CURRENT ? [1, 10, 2, 100] : [1, 10, Math.floor(n / 100), n % 100]);
export const programDump = (dev, n, d) => setBytes(dev, programPath(n), [...d]);
export const askProgram = (dev, n) => askBytes(dev, programPath(n));
export const isMpxG2 = (raw) => raw?.[0] === 0xf0 && raw[1] === 6 && raw[2] === 15 && raw.length > 5;
const word = (d, o) => d[o] | (d[o + 1] << 8);
/** {dev, cls, kind, ...} of a message, null when it is none of the MPX G2's. kind: program, info, value, request, text, other. */
export function parse(raw) {
  if (!isMpxG2(raw) || raw[raw.length - 1] !== 0xf7) return null;
  const dev = raw[3], cls = raw[4], data = new Uint8Array((raw.length - 6) >> 1); // an odd byte at the end is the checksum
  for (let i = 0; i < data.length; i++) data[i] = (raw[5 + 2 * i] & 15) | ((raw[6 + 2 * i] & 15) << 4);
  const base = { dev, cls, raw: data };
  if (cls === 0x1a && data.length >= 21) return { ...base, kind: 'info', n: word(data, 0), empty: data[14] === NONE, name: text(data, 2, NAME).trimEnd(), algs: [...data.slice(14, 21)] };
  if (cls === 1 && data.length > 4) {
    const size = word(data, 0), at = 2 + size, count = word(data, at);
    if (data.length !== at + 2 + 2 * count) return { ...base, kind: 'other' };
    const levels = range(0, count - 1).map((i) => word(data, at + 2 + 2 * i)), bytes = data.slice(2, at);
    if (size === SIZE && count === 4 && levels[0] === 1 && levels[1] === 10) { const n = levels[2] * 100 + levels[3]; return { ...base, kind: 'program', n: n === 300 ? CURRENT : n, data: bytes }; }
    return { ...base, kind: 'value', bytes, path: levels };
  }
  if (cls === 6 && data.length) return { ...base, kind: 'request', want: data[0], args: data.slice(1) };
  if (cls === 0x11) return { ...base, kind: 'text', text: text(data, 2, data.length - 2).replace(/\0.*$/s, '') };
  return { ...base, kind: 'other' };
}

// ------------------------------------------------------------------ names
export const text = (d, o, n) => Array.from(d.subarray ? d.subarray(o, o + n) : d.slice(o, o + n), (c) => String.fromCharCode(c)).join('');
const put = (d, o, n, t) => { for (let i = 0; i < n; i++) { const c = i < t.length ? t.charCodeAt(i) : 32; d[o + i] = c >= 32 && c <= 126 ? c : 32; } return d; };
export const programName = (d) => text(d, P.name, NAME);
export const setProgramName = (d, t) => put(d, P.name, NAME, String(t));
export const knobName = (d) => text(d, P.knobName, KNOB_NAME);
export const setKnobName = (d, t) => put(d, P.knobName, KNOB_NAME, String(t));

// ------------------------------------------------------------------ value texts
const tidy = new Map();
/** Text of value v in a table (the runs of lexicon-mpx1-data.js); null outside it. */
export function tableText(t, v) {
  for (const r of TABLES[t]) {
    if (r.length === 2) { if (r[0] === v) return r[1]; continue; }
    const [v0, count, pre, first, step, dec, plus, suf] = r;
    if (v < v0 || v >= v0 + count) continue;
    const n = first + step * (v - v0), a = String(Math.abs(n)).padStart(dec + 1, '0');
    return pre + (n < 0 ? '-' : plus && (n > 0 || plus === 2) ? '+' : '') + (dec ? `${a.slice(0, -dec)}.${a.slice(-dec)}` : a) + suf;
  }
  return null;
}
// Decay and Spred of a reverb are read against its size, in steps of 16 (2 m); with Link off as at the largest.
const sizeOf = (d, o) => { const e = o - (o % P.block); return d[e + 3] ? d[e + 2] : 144; };
function sizedText(d, o, z, v) {
  const size = Math.min(144, sizeOf(d, o));
  if (z === 2) return String(Math.floor((v * (size + 16)) / 160));
  const s = 0.049 + (DECAY[v] * ((size >> 4) + 1)) / 10, n = s >= 10 ? 1 : 2;
  return `${(Math.floor(s * 10 ** n + 1e-9) / 10 ** n).toFixed(n)}s`;
}
const amount = (t) => { const m = /^\s*([+-]?\d*\.?\d+)\s*([kKmM]?)/.exec(t); return m ? parseFloat(m[1]) * (/k/i.test(m[2]) ? 1000 : 1) : NaN; };
/** The value in min..max of table t (or of a function value -> text) whose text is `s`, else the one that reads nearest; null: no such number. */
export function parseText(t, s, min, max) {
  const want = String(s).trim().toLowerCase().replace(/\s+/g, ''), x = amount(want);
  let best = null, d = Infinity;
  for (let v = min; v <= max; v++) {
    const own = typeof t === 'function' ? t(v) : tableText(t, v);
    if (own === null) continue;
    if (own.toLowerCase().replace(/\s+/g, '') === want) return v;
    const y = amount(own);
    if (Number.isFinite(x) && Math.abs(y - x) < d) { d = Math.abs(y - x); best = v; }
  }
  return best;
}
/** True for a kind shown as a list: names, or a few values. */
export function isList(k) {
  if (k.u || k.z || Array.isArray(k.t)) return false;
  if (!tidy.has(k)) { const n = k.max - k.min + 1, all = n <= 163 ? range(k.min, k.max).map((v) => tableText(k.t, v) ?? '') : null; tidy.set(k, !!all && (n <= 6 || all.filter((t) => !/^[+-]?\d/.test(t)).length > 2)); }
  return tidy.get(k);
}

// ------------------------------------------------------------------ values in a program
export const signed = (k) => k.min < 0;
/** The value of kind k at byte o (its unit byte apart). */
export function read(d, o, k) { const v = k.s === 2 ? word(d, o) : d[o]; return signed(k) && v >> (8 * k.s - 1) ? v - (1 << (8 * k.s)) : v; }
export function write(d, o, k, v) { d[o] = v & 255; if (k.s === 2) d[o + 1] = (v >> 8) & 255; }
export const TIME_UNITS = ['ms', 'Echoes:Beat', 'Feet', 'Meters', 'Tap ms', 'Samples'], RATE_UNITS = ['Hz', 'Cycles:Beat'], MIX_UNITS = ['Effect Mix', 'Dry Level'];
export const hasUnits = (k) => k.u === 'rate' || k.u === 'time' || k.u === 'mix';
export const bytesOf = (k) => k.s + (k.u && k.u !== 'mix' ? 1 : 0);
/** A mix is 0-100 % or, from 159 (Off, -96 dB ... 0 dB), the level of the dry signal. */
export const DRY = 159;
export const unitOf = (d, o, k) => (k.u === 'mix' ? +(d[o] >= DRY) : hasUnits(k) ? d[o + 2] : 0);
/** Is the rate or time at o set against the beat? */
export const onBeat = (d, o, k) => (k.u === 'rate' || k.u === 'time') && d[o + 2] === 1;
/** The two numbers of a value set against the beat, as the unit writes them, first : second. */
export const beat = (v) => [v & 255, (v >> 8) & 127];
export const fromBeat = (a, b) => a | (b << 8);
export const topOf = (d, o, k) => (k.u === 'time' ? k.maxes[d[o + 2]] ?? k.max : k.max);
const tableOf = (d, o, k) => (k.u === 'time' ? k.t[d[o + 2]] ?? k.t[0] : k.t);
export const dryText = (v) => (v <= -97 ? 'Off' : `${v + 1}dB`);
const SUFFIX = [' ms', '', ' ft', ' m', ' ms', ' samples'];
/** How the unit shows value v of the parameter at o. */
export function show(d, o, k, v) {
  if (onBeat(d, o, k)) return beat(v).join(':');
  if (k.z) return sizedText(d, o, k.z, v);
  if (k.u === 'mix' && v < 0) return dryText(v);
  const t = tableText(tableOf(d, o, k), v);
  return t === null ? String(v) : t + (k.u === 'rate' ? ' Hz' : k.u === 'time' ? SUFFIX[d[o + 2]] ?? '' : '');
}
export const parseValue = (d, o, k, s) => (k.u === 'mix' && unitOf(d, o, k) ? parseText(dryText, s, -97, -1) : parseText(k.z ? (v) => sizedText(d, o, k.z, v) : tableOf(d, o, k), s, k.min, topOf(d, o, k)));
/** Least and greatest value the parameter at o takes in its present units, as a new patch gets them. */
export const limits = (d, o, k) => (onBeat(d, o, k) ? [fromBeat(1, 1), fromBeat(24, 24)] : k.u === 'mix' && unitOf(d, o, k) ? [-97, -1] : [k.min, topOf(d, o, k)]);
/** Put the parameter at o in other units: it starts at a value of them, and patches on it get the whole new range, as on the unit. */
export function setUnit(d, o, k, u) {
  const was = unitOf(d, o, k);
  if (u === was) return false;
  if (k.u === 'mix') d[o] = u ? 255 : 100;
  else {
    d[o + 2] = u;
    const ms = (x) => k.u === 'time' && (x === 0 || x === 4);
    if (!(ms(was) && ms(u))) write(d, o, k, u === 1 ? fromBeat(1, 1) : k.u === 'rate' ? 100 : Math.min(k.maxes[u], 250));
  }
  let any = false;
  for (let i = 0; i < PATCHES; i++) { const t = patchTarget(d, i); if (t && t.o === o && t.e !== 24) { fullRange(d, i, t); any = true; } }
  return any;
}
/** The knob's value stays between Low and High. */
export const settle = (d) => { d[P.knob] = Math.max(d[P.knob + 1], Math.min(d[P.knob + 2], d[P.knob])); };

// ------------------------------------------------------------------ effects
export const algOf = (d, e) => { const a = d[P.alg + e]; return BLOCKS[e][a] ? a : 0; };
export const algName = (e, a) => (a ? BLOCKS[e][a][0] : 'None');
export const algParams = (e, a) => BLOCKS[e][a]?.[1] ?? [];
/** The DSP programs of the blocks but the reverb share 200 places, the parameters of all blocks 80 bytes (the OS's own check, 5:A1C2). */
export const DSP = 200, BYTES = 80;
export const dspOf = (algs) => algs.reduce((n, a, e) => n + (a && e < 6 && e !== 4 ? BLOCKS[e][a][3] : 0), 0);
export const bytesUsed = (algs) => algs.reduce((n, a, e) => n + (a ? BLOCKS[e][a][2] : 0), 0);
/** Why the effects do not run together, '' when they do. */
export const why = (algs) => (dspOf(algs) > DSP ? 'the effects need more DSP memory than there is' : bytesUsed(algs) > BYTES ? 'the effects have more settings than a program holds' : '');
export const algsOf = (d) => FX.map((_, e) => algOf(d, e));
export const fitsWith = (d, e, a) => { const all = algsOf(d); all[e] = a; return why(all) === ''; };
const hex = (t) => t.match(/../g).map((x) => parseInt(x, 16));
/** Choose effect a (0: none) of block e as the unit does: its start values, the effect on, and what pointed at the old one off. */
/** Does the first byte of effect a of block e hold a mix? The reverbs' starts anew each time. */
const mixFirst = (e, a) => e !== 4 && algParams(e, a)[0] && KINDS[algParams(e, a)[0][1]].u === 'mix';
/** The bytes an EQ hands on to the next one: mix, level and the bands both have among 1- to 4-Band (M) and (S), and from the first band
 *  of a (D) to 1-Band. */
const handed = (e, old, a) => (e !== 5 || !old || !a || a > 6 || old > 8 || (old > 6 && a !== 1 && a !== 5) ? 0 : Math.min(BLOCKS[e][old][2], BLOCKS[e][a][2]));
export function loadAlgorithm(d, e, a) {
  const o = P.block * e, old = algOf(d, e), dry = d[o] >= DRY && (!old || mixFirst(e, old)); // Dry Level stays chosen, at 0 dB
  const kept = d.slice(o, o + handed(e, old, a));
  d[P.alg + e] = a;
  if (a) { d.set(hex(BLOCKS[e][a][4]), o); d[P.on] |= 1 << e; if (kept.length) d.set(kept, o); else if (dry && mixFirst(e, a)) d[o] = 255; } else d[P.on] &= ~(1 << e);
  for (let i = 0; i < SOFT; i++) if (d[P.soft + 2 * i] === e) d[P.soft + 2 * i + 1] = NONE;
  for (let i = 0; i < PATCHES; i++) if (d[P.patch + PATCH * i + 4] === e) clearPatch(d, i);
}
/** Is the effect of block e on (7: the insert)? */
export const isOn = (d, e) => (d[P.on] >> e) & 1;

// ------------------------------------------------------------------ parameters a patch or the Soft Row points at
const CONTROL = new Map(CONTROLS.map(([e, name, list]) => [e, { name, list }])), BRANCHES = [7, 8, 9, 10, 11, 12, 15, 16, 18, 19, 20];
const SHORT = ['FX1', 'FX2', 'Chrs', 'Dly', 'Rvb', 'EQ', 'Gain'], LISTED = { 15: 'Post', 16: 'Send', 18: 'Speaker', 19: 'Gate' };
/** Bypass (1: bypassed) of a block, a patch's destination only; its bit in the program is the other way round. */
const BYPASS = { s: 1, min: 0, max: 1, t: TABLES.findIndex((t) => t.length === 2 && t[0][1] === 'Off' && t[1][1] === 'On'), ns: 1 };
export const isBypass = (t) => t?.e === 24;
/** {name, group, k, o, e, p} of parameter p of branch e (0-6 effects, 7-20 controllers and the rest, 24 bypass), or null. */
export function target(d, e, p) {
  if (e < COUNT) { const a = algOf(d, e), x = algParams(e, a)[p]; return x ? { e, p, name: x[0], group: SHORT[e], k: KINDS[x[1]], o: P.block * e + x[2] } : null; }
  if (e === 24) return p < COUNT ? { e, p, name: 'Bypass', group: SHORT[p], k: BYPASS, o: P.on } : null;
  const c = BRANCHES.includes(e) ? CONTROL.get(e) : null, x = c?.list.find((y) => y[3] === p);
  return x ? { e, p, name: x[0], group: LISTED[e] ?? c.name, k: KINDS[x[1]], o: x[2] } : null;
}
/** Every parameter that can be one now: [{e, p, name, ...}]; patch: those a patch can move, else those the Soft Row can hold. */
export function targets(d, patch) {
  const out = [];
  for (const e of [...range(0, COUNT - 1), ...BRANCHES, ...(patch ? [24] : [])]) {
    const n = e < COUNT ? algParams(e, algOf(d, e)).length : e === 24 ? COUNT : CONTROL.get(e).list.length;
    for (let p = 0; p < n; p++) { const t = target(d, e, p); if (t && !(patch ? t.k.np : t.k.ns)) out.push(t); }
  }
  return out;
}
export const patchAt = (i) => P.patch + PATCH * i;
export function clearPatch(d, i) { const o = patchAt(i); d[o + 4] = d[o + 5] = NONE; }
export const patchTarget = (d, i) => { const o = patchAt(i); return d[o + 4] === NONE ? null : target(d, d[o + 4], d[o + 5]); };
function fullRange(d, i, t) { const [lo, hi] = isBypass(t) ? [0, 1] : limits(d, t.o, t.k); d.set([...w16(lo), ...w16(NO_MID), ...w16(hi)], patchAt(i) + 6); }
/** Point patch i at a parameter as the unit does: its whole range, no middle value. */
export function setPatchTarget(d, i, e, p) {
  const o = patchAt(i), t = target(d, e, p);
  if (!t) { clearPatch(d, i); return; }
  d[o + 4] = e; d[o + 5] = p; fullRange(d, i, t);
}
/** Value 0 (minimum), 1 (middle), 2 (maximum) of patch i, signed where its parameter is. */
export function patchValue(d, i, n) { const v = word(d, patchAt(i) + 6 + 2 * n), t = patchTarget(d, i); return v & 0x8000 && !(t && !isBypass(t) && onBeat(d, t.o, t.k)) ? v - 0x10000 : v; }
export function setPatchValue(d, i, n, v) { d.set(w16(v), patchAt(i) + 6 + 2 * n); }

// ------------------------------------------------------------------ the audio path
// Nine entries of five bytes: effect (8 the input, 0-6 the effects, 7 the output), connection of the upper and of the lower path before
// it, where it sits (0 upper or only path, 1 lower path, 2 joins the paths, 3 the path splits after it), 1 between split and join. The
// OS runs one split and one join ("Too many mergers"). Bytes 452 and 453 repeat the input's place and the first effect's lower input.
export const ROUTE = { single: 0, lower: 1, join: 2, split: 3 }, PLACES = 9;
export const routeAt = (i) => P.routes + 5 * i;
export const routes = (d) => range(0, PLACES - 1).map((i) => { const o = routeAt(i); return { fx: d[o], upper: d[o + 1], lower: d[o + 2], at: d[o + 3], two: d[o + 4] }; });
/** The path as the unit writes it: every effect once, the marks between split and join, one split. */
export function fixRoutes(d) {
  const seen = new Set(), order = [], last = PLACES - 1;
  for (let i = 1; i < last; i++) { const x = d[routeAt(i)]; if (x < COUNT && !seen.has(x)) { seen.add(x); order.push(x); } else order.push(-1); }
  const rest = range(0, COUNT - 1).filter((x) => !seen.has(x));
  let two = false, done = false;
  for (let i = 0; i <= last; i++) {
    const o = routeAt(i), was = two;
    d[o] = i === 0 ? 8 : i === last ? 7 : order[i - 1] < 0 ? rest.shift() : order[i - 1];
    for (const c of [1, 2]) if (d[o + c] > 4) d[o + c] = 0;
    let at = d[o + 3];
    if (i === last) at = two ? ROUTE.join : ROUTE.single;
    else if (!two) { at = at === ROUTE.split && !done ? at : ROUTE.single; two = at === ROUTE.split; done ||= two; } else if (at === ROUTE.join) two = false;
    else if (at > 2) at = ROUTE.single;
    d[o + 3] = at; d[o + 4] = was ? 1 : 0;
  }
  d[P.input] = d[P.routes + 3]; d[P.input + 1] = d[routeAt(1) + 2];
}

// ------------------------------------------------------------------ whole programs
const START = { 7: [50, 0, 100], 8: [1, 100, 50, 0, 100, 64, 0], 9: [1, 50, 50, 0, 100, 64, 0], 10: [0, 127, 100], 11: [0, 100, 100, 64, 0], 12: [0, 0, 100, 64], 15: [100, 0, 0], 16: [0, 0], 18: [0, 0], 19: [0, 1, -83, -85, 3, 0, 100, 100, 0], 20: [120, 0, 2, 0, 2, 64], 21: [0, 0, 0, 0, 0, 0, 0] };
const ORDER = [8, 6, 0, 1, 2, 5, 3, 4, 7];
/** A program without effects: one path, the controllers at rest. */
export function emptyProgram(name = 'Init') {
  const d = new Uint8Array(SIZE);
  ORDER.forEach((x, i) => { d[routeAt(i)] = x; });
  for (const [e, , list] of CONTROLS) list.forEach(([, k, o], i) => write(d, o, KINDS[k], START[e][i] ?? 0));
  for (let i = 0; i < SOFT; i++) d[P.soft + 2 * i] = d[P.soft + 2 * i + 1] = NONE;
  for (let i = 0; i < PATCHES; i++) { clearPatch(d, i); const o = patchAt(i); d.set([0, 0, NONE, 127], o); d.set([0, 0, 0, 0x80, 0, 0], o + 6); }
  d[P.on] = 0x80; // the insert is in the path
  setProgramName(d, name); setKnobName(d, 'Adjust');
  return d;
}
/** A copy whose values are all ones the unit has, so that it never gets a program it cannot run. */
export function fit(src) {
  const d = new Uint8Array(SIZE);
  d.set(src.subarray(0, SIZE));
  for (let e = 0; e < COUNT; e++) if (!BLOCKS[e][d[P.alg + e]]) d[P.alg + e] = 0;
  for (const e of [5, 1, 0, 2, 3, 6]) if (why(algsOf(d))) loadAlgorithm(d, e, 0);
  const one = (o, k) => {
    if (k.u === 'mix') { if (d[o] > 100 && d[o] < DRY) d[o] = 100; return; }
    if (hasUnits(k) && d[o + 2] >= (k.u === 'rate' ? 2 : 6)) d[o + 2] = 0;
    if (k.ur) d[o + k.s] = Math.max(k.ur[0], Math.min(k.ur[1], d[o + k.s]));
    const v = read(d, o, k);
    if (onBeat(d, o, k)) { const [a, b] = beat(v), c = [a, b].map((x) => Math.max(1, Math.min(24, x))); if (c[0] !== a || c[1] !== b) write(d, o, k, fromBeat(...c)); return; }
    const c = Math.max(k.min, Math.min(topOf(d, o, k), v));
    if (c !== v) write(d, o, k, c);
  };
  for (let e = 0; e < COUNT; e++) {
    for (const [, k, at] of algParams(e, algOf(d, e))) one(P.block * e + at, KINDS[k]);
    d.fill(0, P.block * e + (BLOCKS[e][algOf(d, e)][2] ?? 0), P.block * (e + 1)); // as the unit stores it
  }
  for (const [, , list] of CONTROLS) for (const [, k, o] of list) one(o, KINDS[k]);
  settle(d);
  for (let e = 0; e < COUNT; e++) if (!algOf(d, e)) d[P.on] &= ~(1 << e);
  fixRoutes(d);
  for (let i = 0; i < SOFT; i++) { const o = P.soft + 2 * i; if (d[o] !== NONE && d[o] > 20) d[o] = d[o + 1] = NONE; }
  for (let i = 0; i < PATCHES; i++) { const o = patchAt(i); if (d[o + 4] !== NONE && !patchTarget(d, i)) clearPatch(d, i); if (d[o] >= SOURCES.length) d[o] = 0; }
  for (const [o, n] of [[P.name, NAME], [P.knobName, KNOB_NAME]]) for (let i = 0; i < n; i++) if (d[o + i] < 32 || d[o + i] > 126) d[o + i] = 32;
  return d;
}
