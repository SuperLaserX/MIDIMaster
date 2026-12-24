// Lexicon MPX 1 (OS 1.10): messages, the 417 bytes of a program and what its values mean. The numbers and texts come from the
// OS (lexicon-mpx1-data.js); docs/devices/lexicon-mpx1.md has the evidence.
//
// SysEx F0 06 09 <device> <class> <data, two nibbles a byte, low first> F7. Classes used here:
//   01  a value: size word, bytes, number of levels, levels (all words): sets the value at that path of the parameter tree
//   06  a request: the class wanted and its data; the unit answers with that class
//   12  the unit's own note on dumps (03 end, 04 stored)          1A  a program's name and algorithms
//   1B  a program: number (FFFF: the current one), 417 bytes      1C  the same packed into 277 bytes
import { TABLES, KINDS, BLOCKS, CONTROLS, SOURCES, PRESET_NAMES, DECAY } from './lexicon-mpx1-data.js';

export { KINDS, BLOCKS, CONTROLS, SOURCES, PRESET_NAMES };
export const SIZE = 417, PACKED = 277, PROGRAMS = 250, PRESETS = 200, NAME = 12, KNOB_NAME = 9, CURRENT = 0xffff;
export const FX = ['Pitch', 'Chorus', 'EQ', 'Modulation', 'Reverb', 'Delay'];
/** Offsets in a program. */
export const P = { block: 32, flags: 192, routes: 195, alg: 235, name: 241, on: 253, soft: 254, patch: 284, knobName: 347, mix: 283, level: 282 };
export const SOFT = 10, PATCHES = 5, PATCH = 12, NONE = 0xff, NO_MID = 0x8000;
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

// ------------------------------------------------------------------ messages
export const w16 = (v) => [v & 255, (v >> 8) & 255];
const nibbles = (a) => { const o = []; for (const v of a) o.push(v & 15, (v >> 4) & 15); return o; };
export const message = (dev, cls, data) => [0xf0, 6, 9, dev & 127, cls, ...nibbles(data), 0xf7];
export const request = (dev, cls, data = []) => message(dev, 6, [cls, ...data]);
export const path = (levels) => [...w16(levels.length), ...levels.flatMap(w16)];
/** Set the bytes at a path of the parameter tree. */
export const setBytes = (dev, levels, bytes) => message(dev, 1, [...w16(bytes.length), ...bytes, ...path(levels)]);
export const askBytes = (dev, levels) => request(dev, 1, path(levels));
export const programDump = (dev, n, d) => message(dev, 0x1b, [...w16(n), ...d]);
export const packedDump = (dev, n, d) => message(dev, 0x1c, [...w16(n), ...pack(d)]);
export const isMpx1 = (raw) => raw?.[0] === 0xf0 && raw[1] === 6 && raw[2] === 9 && raw.length > 5;
const word = (d, o) => d[o] | (d[o + 1] << 8);
/** {dev, cls, kind, ...} of a message, null when it is none of the MPX 1's. kind: program, info, value, request, done, other. */
export function parse(raw) {
  if (!isMpx1(raw) || raw[raw.length - 1] !== 0xf7) return null;
  const dev = raw[3], cls = raw[4], n = raw.length - 6;
  if (n & 1) return { dev, cls, kind: 'other' };
  const data = new Uint8Array(n >> 1);
  for (let i = 0; i < data.length; i++) data[i] = (raw[5 + 2 * i] & 15) | ((raw[6 + 2 * i] & 15) << 4);
  const base = { dev, cls, raw: data };
  if (cls === 0x1b && data.length === SIZE + 2) return { ...base, kind: 'program', n: word(data, 0), data: data.slice(2) };
  if (cls === 0x1c && data.length === PACKED + 2) return { ...base, kind: 'program', packed: true, n: word(data, 0), data: unpack(data.subarray(2)) };
  if (cls === 0x1a && data.length === 20) return { ...base, kind: 'info', n: word(data, 0), empty: data[14] === NONE, name: text(data, 2, NAME).trimEnd(), algs: [...data.slice(14)] };
  if (cls === 1 && data.length > 4) {
    const size = word(data, 0), at = 2 + size, count = word(data, at);
    if (data.length !== at + 2 + 2 * count) return { ...base, kind: 'other' };
    return { ...base, kind: 'value', bytes: data.slice(2, at), path: range(0, count - 1).map((i) => word(data, at + 2 + 2 * i)) };
  }
  if (cls === 6 && data.length) return { ...base, kind: 'request', want: data[0], args: data.slice(1) };
  if (cls === 0x12 && data.length === 2) return { ...base, kind: 'done', code: data[0] };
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
  const key = k.t;
  if (k.u || k.z || Array.isArray(key)) return false;
  if (!tidy.has(k)) { const n = k.max - k.min + 1, all = n <= 163 ? range(k.min, k.max).map((v) => tableText(key, v) ?? '') : null; tidy.set(k, !!all && (n <= 6 || all.filter((t) => !/^[+-]?\d/.test(t)).length > 2)); }
  return tidy.get(k);
}

// ------------------------------------------------------------------ values in a program
export const signed = (k) => k.min < 0;
/** The value of kind k at byte o (its unit byte apart). */
export function read(d, o, k) { const v = k.s === 2 ? word(d, o) : d[o]; return signed(k) && v >> (8 * k.s - 1) ? v - (1 << (8 * k.s)) : v; }
export function write(d, o, k, v) { d[o] = v & 255; if (k.s === 2) d[o + 1] = (v >> 8) & 255; }
export const TIME_UNITS = ['ms', 'Echoes:Beat', 'Feet', 'Meters', 'Tap ms'];
export const bytesOf = (k) => k.s + (k.u && k.u !== 'rate' ? 1 : 0);
/** Is the rate or time at o set against the beat? */
export const onBeat = (d, o, k) => (k.u === 'rate' ? word(d, o) > 5000 : k.u === 'time' ? d[o + 2] === 1 : false);
/** The two numbers of a value set against the beat, as the unit writes them, first : second. */
export const beat = (v) => [v & 255, (v >> 8) & 127];
export const fromBeat = (k, a, b) => a | ((b | (k.u === 'rate' ? 0x80 : 0)) << 8);
export const topOf = (d, o, k) => (k.u === 'time' ? k.maxes[d[o + 2]] ?? k.max : k.max);
const tableOf = (d, o, k) => (k.u === 'time' ? k.t[d[o + 2]] ?? k.t[0] : k.t);
const SUFFIX = { rate: ' Hz' };
/** How the unit shows value v of the parameter at o. */
export function show(d, o, k, v) {
  if (onBeat(d, o, k)) return beat(v).join(':');
  if (k.z) return sizedText(d, o, k.z, v);
  const t = tableText(tableOf(d, o, k), v);
  if (t === null) return String(v);
  return t + (SUFFIX[k.u] ?? (k.u === 'time' ? [' ms', '', ' ft', ' m', ' ms'][d[o + 2]] ?? '' : ''));
}
export const parseValue = (d, o, k, s) => parseText(k.z ? (v) => sizedText(d, o, k.z, v) : tableOf(d, o, k), s, k.min, topOf(d, o, k));

/** What the unit does by itself: the knob stays between Low and High, and the tempo is 120 while its source is MIDI. */
export function settle(d) {
  const [value, low, high] = [344, 345, 346];
  d[value] = Math.max(d[low], Math.min(d[high], d[value]));
  if (d[276] === 1) d.set(w16(120), 274);
}

// ------------------------------------------------------------------ algorithms
export const algOf = (d, e) => { const a = d[P.alg + e]; return BLOCKS[e][a] ? a : 0; };
export const algName = (e, a) => (a ? BLOCKS[e][a][0] : 'None');
export const algParams = (e, a) => BLOCKS[e][a]?.[1] ?? [];
/** Why the algorithms do not run together (the OS's own check, 3:95F4), '' when they do. One of them may be "special" (the DSP's
 *  first program slot); five sums of DSP memory and the parameters' bytes have limits. */
export function why(algs) {
  const slots = new Array(8).fill(null), sums = [0, 0, 0, 0, 0];
  let special = false, bytes = 0;
  algs.forEach((a, e) => {
    const x = a ? BLOCKS[e][a] : null;
    bytes += x ? x[2] : 2;
    if (!x || slots.some((y) => y && y[0] === x[3][0])) return;
    if (x[3][1]) { if (special) { special = 2; return; } if (slots[0]) slots[5] = slots[0]; slots[0] = x[3]; special = true; } else slots[slots.indexOf(null)] = x[3];
  });
  if (special === 2) return 'only one of the larger Pitch and Chorus effects can run';
  for (const x of slots) {
    if (!x || x[0] === 0x19) continue;
    const al = x[2];
    if (sums[0] && al) sums[0] = Math.max(al * Math.ceil(sums[0] / al), al);
    for (let i = 0; i < 5; i++) sums[i] += x[3 + i];
  }
  if (sums[0] > 0x7f || sums[1] > 0xf8 || sums[2] > 0xdc || sums[1] + sums[2] > 0xd9 || sums[3] > 0x138 || sums[4] > 0x89) return 'the effects need more DSP memory than there is';
  return bytes > 80 ? 'the effects have more settings than a program holds' : '';
}
export const algsOf = (d) => FX.map((_, e) => algOf(d, e));
export const fitsWith = (d, e, a) => { const all = algsOf(d); all[e] = a; return why(all) === ''; };
const hex = (t) => t.match(/../g).map((x) => parseInt(x, 16));
/** Choose algorithm a (0: none) of block e as the unit does: its start values, the effect on, and what pointed at the old one off. */
export function loadAlgorithm(d, e, a) {
  d[P.alg + e] = a;
  if (a) { d.set(hex(BLOCKS[e][a][4]), P.block * e); d[P.on] |= 1 << e; } else d[P.on] &= ~(1 << e);
  for (let i = 0; i < SOFT; i++) if (d[P.soft + 2 * i] === e) d[P.soft + 2 * i + 1] = NONE;
  for (let i = 0; i < PATCHES; i++) if (d[P.patch + PATCH * i + 4] === e) clearPatch(d, i);
}

// ------------------------------------------------------------------ parameters a patch or the Soft Row points at
const CONTROL = new Map(CONTROLS.map(([e, name, list]) => [e, { name, list }]));
const MASTER = { name: 'Program', list: CONTROL.get(19).list.filter(([n]) => n === 'Mix' || n === 'Level').map(([n, k, o], i) => [n, k, o, i]) };
const SHORT = ['Ptch', 'Chrs', 'EQ', 'Mod', 'Rvb', 'Dly'];
/** {name, group, k, o, e, p} of parameter p of branch e (0-5 effects, 6-16 controllers, 17 the program's Mix and Level), or null. */
export function target(d, e, p) {
  if (e < 6) { const a = algOf(d, e), x = algParams(e, a)[p]; return x ? { e, p, name: x[0], group: SHORT[e], k: KINDS[x[1]], o: P.block * e + x[2] } : null; }
  const c = e === 17 ? MASTER : e < 17 ? CONTROL.get(e) : null, x = c?.list.find((y) => y[3] === p);
  return x ? { e, p, name: x[0], group: c.name, k: KINDS[x[1]], o: x[2] } : null;
}
/** Every parameter that can be one now: [{e, p, name, ...}]; patch: only what a patch can move. */
export function targets(d, patch) {
  const out = [];
  for (const e of patch ? [17, ...range(0, 16)] : range(0, 16)) {
    const n = e < 6 ? algParams(e, algOf(d, e)).length : e === 17 ? 2 : CONTROL.get(e)?.list.length ?? 0;
    for (let p = 0; p < n; p++) { const t = target(d, e, p); if (t && !(patch && t.k.np)) out.push(t); }
  }
  return out;
}
export const patchAt = (i) => P.patch + PATCH * i;
export function clearPatch(d, i) { const o = patchAt(i); d[o] = d[o + 4] = d[o + 5] = NONE; }
export const patchTarget = (d, i) => { const o = patchAt(i); return d[o + 4] === NONE ? null : target(d, d[o + 4], d[o + 5]); };
const top = (d, t) => (onBeat(d, t.o, t.k) ? [fromBeat(t.k, 1, 1), fromBeat(t.k, 24, 24)] : [t.k.min, topOf(d, t.o, t.k)]);
/** Point patch i at a parameter as the unit does: its whole range, no middle value. */
export function setPatchTarget(d, i, e, p) {
  const o = patchAt(i), t = target(d, e, p);
  if (!t) { clearPatch(d, i); return; }
  const [lo, hi] = top(d, t);
  d[o + 4] = e; d[o + 5] = p; d.set([...w16(lo), ...w16(NO_MID), ...w16(hi)], o + 6);
}
/** Value 0 (minimum), 1 (middle), 2 (maximum) of patch i, signed where its parameter is. */
export function patchValue(d, i, n) { const v = word(d, patchAt(i) + 6 + 2 * n), t = patchTarget(d, i); return v & 0x8000 && !(t && onBeat(d, t.o, t.k)) ? v - 0x10000 : v; }
export function setPatchValue(d, i, n, v) { d.set(w16(v), patchAt(i) + 6 + 2 * n); }
/** Patches that move the parameter at offset o: cleared when its unit changes, as on the unit. */
export function clearPatchesOf(d, o) { let any = false; for (let i = 0; i < PATCHES; i++) if (patchTarget(d, i)?.o === o) { clearPatch(d, i); any = true; } return any; }

// ------------------------------------------------------------------ the audio path
// Eight entries of five bytes: effect (6 the input, 7 the output), connection of the upper and of the lower path before it, where it
// sits (0 upper or only path, 1 lower path, 2 both paths, 3 joins the paths, 4 the path splits after it), 1 between split and join.
export const ROUTE = { single: 0, lower: 1, both: 2, join: 3, split: 4 };
export const routeAt = (i) => P.routes + 5 * i;
export const routes = (d) => range(0, 7).map((i) => { const o = routeAt(i); return { fx: d[o], upper: d[o + 1], lower: d[o + 2], at: d[o + 3], two: d[o + 4] }; });
/** The path as the unit writes it: every effect once, the marks between split and join, at most two places where the paths meet. */
export function fixRoutes(d) {
  const seen = new Set(), order = [];
  for (let i = 1; i < 7; i++) { const x = d[routeAt(i)]; if (x < 6 && !seen.has(x)) { seen.add(x); order.push(x); } else order.push(-1); }
  const rest = range(0, 5).filter((x) => !seen.has(x));
  let two = false, meets = 0;
  for (let i = 0; i < 8; i++) {
    const o = routeAt(i);
    d[o] = i === 0 ? 6 : i === 7 ? 7 : order[i - 1] < 0 ? rest.shift() : order[i - 1];
    for (const c of [1, 2]) if (d[o + c] > 4) d[o + c] = 0;
    let at = d[o + 3];
    const was = two;
    if (i === 7) at = two ? ROUTE.join : ROUTE.single;
    else if (!two) { at = at === ROUTE.split && meets < 2 ? at : ROUTE.single; two = at === ROUTE.split; } else {
      if (at > 3) at = ROUTE.single;
      if (at === ROUTE.both && meets > 0) at = ROUTE.single; // the join still to come is the second
      if (at === ROUTE.both || at === ROUTE.join) meets++;
      if (at === ROUTE.join) two = false;
    }
    d[o + 3] = at; d[o + 4] = was ? 1 : 0;
  }
}

// ------------------------------------------------------------------ packed programs (class 1C, the presets in the ROM)
/** 417 bytes -> 277: all but the parameters as they are, the path in 15 bytes, the parameters in use one after another. The database
 *  marks (192-194) are not in it. */
export function pack(d) {
  const o = new Uint8Array(PACKED);
  o.set(d.subarray(P.alg, SIZE), 0);
  o[182] = d[routeAt(0) + 3];
  for (let i = 1; i < 8; i++) { const r = routeAt(i); o[181 + 2 * i] = (d[r + 1] << 4) | d[r + 2]; o[182 + 2 * i] = d[r] | (d[r + 3] << 3) | (d[r + 4] << 6); }
  let at = 197;
  for (let e = 0; e < 6; e++) { const n = BLOCKS[e][algOf(d, e)][2] ?? 0; o.set(d.subarray(P.block * e, P.block * e + n).subarray(0, Math.max(0, PACKED - at)), Math.min(at, PACKED)); at += n; }
  return o;
}
export function unpack(p) {
  const d = new Uint8Array(SIZE);
  d.set(p.subarray(0, 182), P.alg);
  d.set([6, 0, 0, p[182], 0], routeAt(0));
  for (let i = 1; i < 8; i++) { const a = p[181 + 2 * i], b = p[182 + 2 * i]; d.set([b & 7, a >> 4, a & 15, (b >> 3) & 7, (b >> 6) & 1], routeAt(i)); }
  let at = 197;
  for (let e = 0; e < 6; e++) { const n = BLOCKS[e][algOf(d, e)][2] ?? 0; d.set(p.subarray(at, Math.min(PACKED, at + n)), P.block * e); at += n; }
  return d;
}

// ------------------------------------------------------------------ whole programs
const START = { 6: [0, 0, 127], 7: [1, 100, 50, 0, 100, 64, 0], 8: [1, 50, 50, 0, 100, 64, 0], 9: [0, 0, 0, 0, 64], 10: [0, 0, 20, 20, 64, 20, 20, 64, 0], 11: [0, 0, 20, 20, 64, 20, 20, 64, 0], 12: [0, 127, 100], 13: [0, 50, 50, 64, 0], 14: [0, 0, 0, 64, 64], 15: [1, 2, 50, 50], 16: [0, 0, 50, 50] };
const ORDER = [6, 2, 0, 1, 3, 5, 4, 7];
/** A program without effects: one path, the controllers at rest. */
export function emptyProgram(name = 'Init') {
  const d = new Uint8Array(SIZE);
  ORDER.forEach((x, i) => { d[routeAt(i)] = x; });
  for (const [e, , list] of CONTROLS) list.forEach(([n, k, o], i) => write(d, o, KINDS[k], e === 19 ? { Rate: 120, 'Beat Value': 2, Average: 2, 'Scr Level': 64, Mix: 100 }[n] ?? 0 : START[e][i] ?? 0));
  for (let i = 0; i < SOFT; i++) d[P.soft + 2 * i] = d[P.soft + 2 * i + 1] = NONE;
  for (let i = 0; i < PATCHES; i++) { clearPatch(d, i); const o = patchAt(i); d.set([0, NONE, 127], o + 1); d.set([0, 0, 0, 0x80, 0, 0], o + 6); }
  setProgramName(d, name); setKnobName(d, 'Adjust');
  return d;
}
/** A copy whose values are all ones the unit has, so that it never gets a program it cannot run. */
export function fit(src) {
  const d = new Uint8Array(SIZE);
  d.set(src.subarray(0, SIZE));
  for (let e = 0; e < 6; e++) if (!BLOCKS[e][d[P.alg + e]]) d[P.alg + e] = 0;
  for (const e of [3, 2, 0, 1, 5, 4]) if (why(algsOf(d))) loadAlgorithm(d, e, 0);
  const one = (o, k) => {
    if (k.u === 'time' && d[o + 2] > 4) d[o + 2] = 0;
    if (k.ur) d[o + k.s] = Math.max(k.ur[0], Math.min(k.ur[1], d[o + k.s]));
    if (k.u === 'insert' && d[o + k.s] > 5) d[o + k.s] = 5;
    const v = read(d, o, k);
    if (onBeat(d, o, k)) { const [a, b] = beat(v), c = [a, b].map((x) => Math.max(1, Math.min(24, x))); if (c[0] !== a || c[1] !== b) write(d, o, k, fromBeat(k, ...c)); return; }
    if (k.max > 127 && !signed(k) && v === NONE && k.s === 1) return; // no controller
    const c = Math.max(k.min, Math.min(topOf(d, o, k), v));
    if (c !== v) write(d, o, k, c);
  };
  for (let e = 0; e < 6; e++) for (const [, k, at] of algParams(e, algOf(d, e))) one(P.block * e + at, KINDS[k]);
  for (const [, , list] of CONTROLS) for (const [, k, o] of list) one(o, KINDS[k]);
  settle(d);
  d[P.on] &= 63;
  fixRoutes(d);
  for (let i = 0; i < SOFT; i++) { const o = P.soft + 2 * i; if (d[o] !== NONE && d[o] > 16) d[o] = d[o + 1] = NONE; }
  for (let i = 0; i < PATCHES; i++) { const o = patchAt(i); if (d[o + 4] !== NONE && !patchTarget(d, i)) clearPatch(d, i); if (d[o] !== NONE && d[o] >= SOURCES.length) d[o] = NONE; }
  for (const [o, n] of [[P.name, NAME], [P.knobName, KNOB_NAME]]) for (let i = 0; i < n; i++) if (d[o + i] < 32 || d[o + i] > 126) d[o + i] = 32;
  return d;
}
