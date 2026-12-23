// Korg Trinity series effects: 100 insert effects in three sizes and two master effects, the same 22-byte slot everywhere
// (16 parameter bytes, type + on + chain, size, pan, width, two sends). Tables: korg-trinity-data.js.

import { readParam, writeParam } from '../../core/model/memmap.js';
import * as D from './korg-trinity-data.js';

const num = (v, dec, sign, suffix) => (v < 0 ? '-' : sign ? '+' : '') + (Math.abs(v) / 10 ** dec).toFixed(dec) + suffix;
/** The texts of a table, in value order. */
export function expand(t) {
  const out = [];
  for (const x of t) {
    if (typeof x === 'string') out.push(x);
    else if (x[0] === '%') for (let i = 0; i < x[2]; i++) out.push(`${x[1] + i}:${100 - x[1] - i}`);
    else { const [a, step, n, dec = 0, sign = 0, suffix = ''] = x; for (let i = 0; i < n; i++) out.push(num(a + step * i, dec, sign, suffix)); }
  }
  return out;
}
const cache = new Map();
const textsOf = (i) => { if (!cache.has(i)) cache.set(i, expand(D.TEXTS[i])); return cache.get(i); };
/** A choice (words) rather than an amount: shown as a list. */
const isList = (i) => { const t = D.TEXTS[i]; return t.filter((x) => typeof x === 'string').length > 2 || t.every((x) => typeof x === 'string'); };

/** The units a size takes of the unit's effect power, and its name. */
export const UNITS = [0, 1, 2, 4];
export const SIZES = ['OFF', '1', '2', '4'];
export const INSERTS = [null, D.FX.ins1, D.FX.ins2, D.FX.ins4];
export const MASTERS = [D.FX.m1, D.FX.m2];
/** The most parameters an effect has. */
export const MAX_PARAMS = Math.max(...Object.values(D.FX).flat().map((f) => f[1].length));
export const SLOT = 22;
export const AT = { flags: 16, size: 17, pan: 18, width: 19, send1: 20, send2: 21 };

const WIDTH = [1, 2, 4, 1, 2, 4];
/** Where row's value is, for an effect whose parameters begin at `base`. */
export const field = (base, row) => ({ offset: base + row[1], size: WIDTH[row[3]], signed: row[3] < 3, ...(row[4] ? { shift: row[4] & 255, bits: row[4] >> 8 } : {}) });
// the least and greatest value come with the rows, so nothing is clipped here
export const readRow = (d, base, row) => readParam(d, field(base, row));
export const writeRow = (d, base, row, v) => { const f = field(base, row); writeParam(d, { ...f, min: -0x80000000, max: 0x7fffffff }, v); };

/** The effect's own starting values, as the unit loads them when the type is chosen; bytes it does not use stay as they were. */
export function loadDefaults(d, base, effect) { for (const row of effect?.[1] || []) writeRow(d, base, row, row[2]); }
export const effectOf = (d, base) => INSERTS[d[base + AT.size] & 3]?.[d[base + AT.flags] & 0x3f] ?? null;

/** Another size: the effect of the same number (the last one when the size has fewer) with its settings; all else stays. */
export function setSize(d, base, size) {
  if ((d[base + AT.size] & 0x3f) === size) return;
  d[base + AT.size] = (d[base + AT.size] & 0xc0) | size;
  const effects = INSERTS[size];
  const type = Math.min(d[base + AT.flags] & 0x3f, (effects?.length ?? 1) - 1);
  d[base + AT.flags] = (d[base + AT.flags] & 0xc0) | type;
  loadDefaults(d, base, effects?.[type]);
}
export function setType(d, base, type) {
  if ((d[base + AT.flags] & 0x3f) === type) return;
  d[base + AT.flags] = (d[base + AT.flags] & 0xc0) | type;
  loadDefaults(d, base, effectOf(d, base));
}

/** Harmonic chorus, LFO frequency modulation: twice the amount, by the step chosen in High LFO Step. */
function modAmount(v, step) {
  const a = Math.abs(v);
  const n = step ? (a < 100 ? 5 * a : a < 150 ? 10 * a - 500 : a < 170 ? 50 * a - 6500 : 100 * a - 15000)
    : a < 100 ? 2 * a : a < 160 ? 5 * a - 300 : a < 210 ? 10 * a - 1100 : 50 * a - 9500;
  return `${v < 0 ? '-' : '+'}${(n / 100).toFixed(2)}`;
}

/** What a page needs to show row: label, range, texts. at(name): the value of another parameter of this effect. */
export function rowView(effect, row, at) {
  const [label, , , , , min, , t, max] = row;
  if (t === -1) return { hidden: true };
  if (t === -2) return { label, min: -115, max: 115, options: null, format: (v) => modAmount(2 * v, at('High LFO Step')) };
  const texts = textsOf(t);
  let name = label;
  const band = /^B(\d+) \[dB\]$/.exec(label);
  if (band) { const eq = effect[1].length > 14 ? D.EQ13 : D.EQ7; name = `${(eq[at('Type')] ?? eq[0])[band[1] - 1]} [dB]`; }
  const last = max ?? min + texts.length - 1;
  if (isList(t)) return { label: name, min, max: last, options: texts.map((x, i) => [min + i, x]) };
  return { label: name, min, max: last, options: null, format: (v) => texts[v - min] ?? String(v) };
}
const rowNamed = (effect, name) => effect[1].find((r) => r[0] === name);

/**
 * The parameters of one effect as a card: MAX_PARAMS controls that follow the effect chosen.
 * where(d) -> {base, effect} | null; send: {id, sub} for the change message are found with `address(d, item)`.
 */
export function effectParams({ prefix, group, section, where, extra = {} }) {
  const values = (d, w) => (name) => { const r = rowNamed(w.effect, name); return r ? readRow(d, w.base, r) : 0; };
  return Array.from({ length: MAX_PARAMS }, (_, k) => {
    const rowOf = (d) => { const w = where(d); const row = w?.effect?.[1][k]; return row ? { ...w, row } : null; };
    return {
      ...extra, key: `${prefix}p${k}`, label: `Parameter ${k + 1}`, group, section, offset: 0, min: -32768, max: 32767, fx: true, slotItem: k,
      get: (d) => { const x = rowOf(d); return x ? readRow(d, x.base, x.row) : 0; },
      set: (d, v) => { const x = rowOf(d); if (!x || x.row[7] === -1) return; const r = rowView(x.effect, x.row, values(d, x)); writeRow(d, x.base, x.row, Math.max(r.min, Math.min(r.max, v))); },
      item: (d) => rowOf(d)?.row[6] ?? null,
      // these change what the others show
      dynamic: (d) => { const x = rowOf(d); return x ? { ...rowView(x.effect, x.row, values(d, x)), relayout: ['Type', 'High LFO Step'].includes(x.row[0]) } : { hidden: true }; },
    };
  });
}

/** Pan of an insert or part: OFF, L000 .. C064 .. R127. */
export const panText = (v) => (v < 0 ? 'OFF' : v > 127 ? 'PROG' : `${v < 64 ? 'L' : v > 64 ? 'R' : 'C'}${String(v).padStart(3, '0')}`);
/** Pan of a master effect to outputs 3 and 4. */
export const outPanText = (v) => (v < 0 ? 'OFF' : v === 0 ? 'L' : v === 100 ? 'R' : `${v}:${100 - v}`);
export const halfDb = (v) => `${v < 0 ? '-' : '+'}${(Math.abs(v) / 2).toFixed(1)}`;

export const MASTER_SIZE = 40;
/** Master effect settings, 40 bytes from `at`: bytes of each effect and what the slots hold. */
export const master = (at, n) => ({ base: at + 19 * n, flags: at + 19 * n + 16, pan: at + 19 * n + 17, ret: at + 19 * n + 18 });
export const masterEffect = (d, at, n) => MASTERS[n][d[master(at, n).flags] & 0x3f] ?? null;
export function setMasterType(d, at, n, type) {
  const m = master(at, n);
  if ((d[m.flags] & 0x3f) === type) return;
  d[m.flags] = (d[m.flags] & 0xc0) | type;
  loadDefaults(d, m.base, masterEffect(d, at, n));
}

// ------------------------------------------------------------------ inserts of a combination or multi
// The eight slots are given out to the parts in order; a part's Size is how many it takes.
export const TAKES = [0, 1, 2, 4, 8];
export const taken = (v) => TAKES[v] ?? 0;
/** Slot k of part t: its number in the pool, or null. sizeAt(t): the part's Size byte. */
export function poolSlot(d, sizeAt, t, k) {
  const n = taken(d[sizeAt(t)]);
  if (k >= n) return null;
  let first = 0;
  for (let i = 0; i < t; i++) first += taken(d[sizeAt(i)]);
  return first + k < 8 ? first + k : null;
}
/** The part and place that hold pool slot n: {t, k} or null. */
export function slotOwner(d, sizeAt, count, n) {
  let first = 0;
  for (let t = 0; t < count; t++) { const c = taken(d[sizeAt(t)]); if (n < first + c) return { t, k: n - first }; first += c; }
  return null;
}
/** Another Size for part t: the slots behind move as the unit moves them. */
export function setPartSize(d, pool, sizeAt, t, v) {
  const was = taken(d[sizeAt(t)]);
  const now = taken(v);
  let first = 0;
  for (let i = 0; i < t; i++) first += taken(d[sizeAt(i)]);
  d[sizeAt(t)] = v;
  if (was === now) return;
  const at = (n) => pool + SLOT * n;
  const blank = (n) => { d.fill(0, at(n), at(n) + SLOT); d[at(n) + AT.pan] = 64; d[at(n) + AT.width] = 127; };
  if (now > was) {
    d.copyWithin(at(first + now), at(first + was), at(8 - (now - was)));
    for (let n = first + was; n < Math.min(8, first + now); n++) blank(n);
  } else {
    d.copyWithin(at(first + now), at(first + was), at(8));
    let sum = 0;
    for (let k = 0; k < now; k++) { sum += UNITS[d[at(first + k) + AT.size] & 3]; if (sum > now) blank(first + k); }
    // the last one has nothing to chain to (the fourth is for drum programs only)
    if (now) d[at(first + (now >= 4 ? 2 : now - 1)) + AT.flags] &= 0x7f;
  }
}
