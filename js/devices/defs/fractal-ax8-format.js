// Fractal Audio AX8: the image of a preset (0x1000 words of 16 bits), what its places hold and how the unit writes each value. Read from the
// AX8's program 10.01 and compared with it in an emulator (docs/devices/fractal-ax8.md). The editor's data: the image, high byte first, and one
// more word: the scene being played (the image itself does not say it).

import { BLOCKS, TABLES, PAGES, LISTS, CABS } from './fractal-ax8-data.js';

export const WORDS = 0x1000, SIZE = 2 * WORDS + 2, PRESETS = 512, TOP = 65534, SCENES = 8, VERSION = 0x112;
export const AT = { version: 0, name: 2, grid: 35, foot: 131, pc: 147, channel: 155, mode: 163, scene: 171, body: 172, now: WORDS };
export const ROWS = 4, COLUMNS = 12, CELLS = ROWS * COLUMNS, SHUNT = 300, SHUNTS = 36;
const UNITS = ['', 'dB', 'Hz', 'sec', 'ms', '%', 'deg', 'ct', 'pF'], NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B', 'C'];
export const range = (n) => Array.from({ length: n }, (_, i) => i);
export const word = (d, i) => (d[2 * i] << 8) | d[2 * i + 1];
export const put = (d, i, v) => { d[2 * i] = (v >> 8) & 255; d[2 * i + 1] = v & 255; };

// ------------------------------------------------------------------ blocks
export const byId = new Map(BLOCKS.map(([id, code, name, xy, hidden], order) => [id, { id, code, name, xy: !!xy, hidden, order, table: TABLES[code], n: TABLES[code].length, scenes: hidden > 0 }]));
/** Blocks that are in every preset and on no place of the grid. */
export const FIXED = [139, 140, 141];
export const PLACEABLE = [...byId.values()].filter((b) => !FIXED.includes(b.id));
/** What follows the head: [{ at, size, mod } or { at, size, id, n }] in words. */
export function parts(d) {
  const out = []; let i = AT.body;
  while (i < WORDS - 1) {
    const w = word(d, i), n = word(d, i + 1);
    if (!w || i + 2 + n > WORDS) break;
    out.push(w <= 16 ? { at: i, size: 2 + n, mod: w } : { at: i, size: 2 + n, id: w & 255, n }); i += 2 + n;
  }
  return out;
}
export const end = (d) => { const l = parts(d).at(-1); return l ? l.at + l.size : AT.body; };
/** The part of a block, or null. */
export function find(d, id) {
  let i = AT.body;
  while (i < WORDS - 1) { const w = word(d, i), n = word(d, i + 1); if (!w || i + 2 + n > WORDS) return null; if (w > 16 && (w & 255) === id) return { at: i, size: 2 + n, id, n }; i += 2 + n; }
  return null;
}
/** A scene that sends no program change. */
export const NO_PROGRAM = 0xffff;
export const sceneNow = (d) => word(d, AT.now) & 7;
const flagsAt = (d, id) => { const b = byId.get(id), p = find(d, id); return p && b.scenes ? p.at + 2 + b.hidden : -1; };
export const flag = (d, id, bit) => { const at = flagsAt(d, id); return at < 0 ? 0 : (word(d, at) >> bit) & 1; };
export const setFlag = (d, id, bit, on) => { const at = flagsAt(d, id); if (at >= 0) put(d, at, (word(d, at) & ~(1 << bit)) | (on ? 1 << bit : 0)); };
/** The low eight bits choose Y per scene, the high eight bypass the block. */
export const isY = (d, id, scene = sceneNow(d)) => flag(d, id, scene), bypassed = (d, id, scene = sceneNow(d)) => flag(d, id, 8 + scene);
/** The word of setting k of a block, in the half (X or Y) that the scene plays; half: 0 or 1 for a stated one. -1: this preset has no such word. */
export function placeOf(d, id, k, half = null) {
  const p = find(d, id), b = byId.get(id); if (!p) return -1; const one = b.xy ? p.n >> 1 : p.n; if (k >= one) return -1; // (a preset of an older program has shorter blocks)
  return p.at + 2 + (b.xy && (half ?? isY(d, id)) ? one : 0) + k;
}
export const raw = (d, id, k, half) => { const at = placeOf(d, id, k, half); return at < 0 ? 0 : word(d, at); };
export const setRaw = (d, id, k, v, half) => { const at = placeOf(d, id, k, half); if (at >= 0) put(d, at, v); };

// ------------------------------------------------------------------ values
export const kindOf = (t) => (t >> 4) & 15;
const note = (b, k) => b === 'PIT' && k >= 46 && k <= 52, tapTime = (b, k) => b === 'MTD' && k >= 94 && k <= 103;
/** Places between left and right: -1 to 0.999, written from -100 to 100 with the middle and the end made exact. */
const isPan = (r) => r[2] === -1 && r[3] === 0.999;
/** { min, max, list } of the numbers a preset holds for setting k of a kind of block. */
export function span(code, k) {
  const r = TABLES[code][k]; if (!r) return code === 'MTD' && k === 79 ? { min: 0, max: TOP } : null;
  const [, t, min, max, , list] = r, kind = kindOf(t);
  if (code === 'CAB' && (k === 0 || k === 2)) return { min: 0, max: 704, list: CAB_LIST };
  if (list >= 0) return { min: code === 'PIT' && k === 58 ? 1 : 0, max: Math.round(max), list: LISTS[list] }; // (the AX8 takes no NONE there)
  if (kind === 1 || kind === 2) return min < 0 ? { min: 0, max: max - min } : { min, max };
  if (kind === 12) return { min: 0, max: 1, list: ['OFF', 'ON'] };
  if (note(code, k)) return { min, max, list: NOTES };
  if (kind === 13) return tapTime(code, k) ? { min: 0, max: TOP } : { min, max };
  return { min: 0, max: TOP };
}
const CAB_LIST = range(705).map((i) => (i < CABS.length ? `${i + 1} ${CABS[i]}` : i < 701 ? `User ${i - CABS.length + 1}` : `Scratchpad ${i - 700}`));
/** The number behind a stored value, in the unit's own measure (Hz, seconds, 0-1 ...), before the factor of the text. */
export function real(code, k, v) {
  const r = TABLES[code][k]; if (!r) return 0.01 + (9.99 * v) / TOP; const [, t, min, max] = r, kind = kindOf(t), x = v / TOP;
  if (kind === 1 || kind === 2) return min < 0 ? v + min : v;
  if (kind === 4) return min * (max / min) ** x;
  if (kind === 12) return v; if (kind === 13) return tapTime(code, k) ? max * x : v;
  return min + (max - min) * x;
}
/** The stored value nearest to a number in the unit's own measure. */
export function stored(code, k, n) {
  const r = TABLES[code][k], s = span(code, k); if (!r) return Math.round(((n - 0.01) / 9.99) * TOP); const [, t, min, max] = r, kind = kindOf(t); let v;
  if (kind === 1 || kind === 2) v = min < 0 ? n - min : n; else if (kind === 4) v = (Math.log(Math.max(n, 1e-9) / min) / Math.log(max / min)) * TOP; else if (kind === 12) v = n; else if (kind === 13) v = tapTime(code, k) ? (n / max) * TOP : n;
  else v = ((n - min) / (max - min || 1)) * TOP;
  return Math.max(s.min, Math.min(s.max, Math.round(v)));
}
/** The stored value whose text comes nearest to a number: for typed values and for values from other units. */
export function byText(code, k, n) {
  const s = span(code, k), num = (v) => { const x = Number.parseFloat(textOf(code, k, v)); return Number.isNaN(x) ? -Infinity : x; }; let lo = s.min, hi = s.max;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (num(mid) < n) lo = mid; else hi = mid; }
  return Math.abs(num(lo) - n) <= Math.abs(num(hi) - n) ? lo : hi;
}
/** The AX8 shows five characters of a number, six with a sign. */
const cut = (n, dec, unit) => { const s = (Object.is(n, -0) || Math.abs(n) < 0.5 / 10 ** dec ? 0 : n).toFixed(dec); return s.slice(0, s[0] === '-' ? 6 : 5).replace(/\.$/, '') + (unit ? ` ${unit}` : ''); };
/** Rates that stand still and follow LFO 1 at zero. */
const SYNCED = new Set(['MTD:20', 'MTD:21', 'MTD:22', 'MTD:23', 'PHR:2', 'CHO:2', 'FLG:1', 'TRM:2']);
/** A stored value as the AX8 writes it. */
export function textOf(code, k, v) {
  const r = TABLES[code][k]; if (!r) return `${Math.round(1000 * real(code, k, v))} ms`; const [, t, , , scale] = r, kind = kindOf(t), dec = t & 15, unit = UNITS[t >> 8] ?? '', s = span(code, k), x = v / TOP;
  if (s.list) return s.list[v] ?? String(v);
  if (SYNCED.has(`${code}:${k}`) && v === 0) return 'LFO1 SYNC';
  if ((code === 'MTD' && (k === 76 || k === 77)) || (code === 'PIT' && (k === 53 || k === 54))) return String(v + 1); // stages and taps
  if (kind === 1 || kind === 2) return String(Math.round(real(code, k, v) * scale));
  if (kind === 5) return cut(10 * x, 2, unit); if (kind === 6) return cut(100 * x, 1, '%'); if (kind === 7) return cut(real(code, k, v), 2, 'dB'); if (kind === 8) return cut(200 * x - 100, 1, '');
  if (tapTime(code, k)) return v === 0 ? 'OFF' : `${Math.round(10000 * x)} ms`; if (kind === 13) return `${v}${code === 'CTL' && k === 32 ? ' BPM' : ''}`;
  const n = real(code, k, v) * scale; if (isPan(r)) return cut(Math.abs(n) < 0.0501 ? 0 : n > 99.85 ? 100 : n, 1, '');
  return code === 'PIT' && [17, 18, 31, 32].includes(k) ? `${Math.round(n)} ms` : cut(n, dec, unit);
}
/** Settings that a page shows only for some values of another: [that setting, Set of its values], or null. */
const gates = new Map(Object.entries(PAGES).flatMap(([code, { by, of }]) => [...new Set(of.flat())].filter((k) => k !== by).map((k) => [`${code}:${k}`, [by, new Set(of.flatMap((l, i) => (l.includes(k) ? [i] : [])))]])).filter(([key, [, on]]) => on.size < PAGES[key.split(':')[0]].of.length));
export const gateOf = (code, k) => gates.get(`${code}:${k}`) ?? null;

/** Does a page of the block depend on this setting? */
export const opensPages = (code, k) => PAGES[code]?.by === k;

// ------------------------------------------------------------------ making presets
/** Our own start values where the rule below gives a poor sound: setting -> the number as the AX8 writes it. */
const START = {
  CAB: { 5: 0, 6: 0, 26: 0, 27: 0 }, CPR: { 0: -30, 1: 4, 11: 100 }, DLY: { 2: 350, 3: 100, 26: 350, 32: 100, 33: 100 }, DRV: { 4: 100, 19: 50000 }, FLG: { 9: 1e6 }, GTE: { 6: 0, 7: 1e6 }, NGT: { 1: 2 },
  MTD: { 0: 200, 1: 400, 2: 600, 3: 800, 8: 100, 9: 100, 10: 100, 11: 100, 36: 2, 42: 100, 43: 0 }, PIT: { 13: 100, 14: 100, 17: 0, 18: 0, 31: 50, 32: 50, 41: 100 }, REV: { 1: 2.5, 9: 20 }, TRM: { 12: 100 }, LPR: { 7: -60 },
};
const NEUTRAL = { LEVEL: 0, GAIN: 0, BALANCE: 0, PAN: 0 };
/** Our own start value of a setting: levels and gains 0 dB, balances in the middle, lists at their first choice, other amounts half way. */
export function neutral(code, k) {
  const r = TABLES[code][k]; if (!r) return code === 'MTD' && k === 79 ? stored(code, k, 0.3) : 0; if (START[code]?.[k] !== undefined) return byText(code, k, START[code][k]); const [label, t, min, max] = r, kind = kindOf(t), s = span(code, k);
  if (label === null || s.list) return s.min; if (kind === 7) return stored(code, k, 0); if (kind === 6) return ['DLY', 'MTD', 'REV'].includes(code) ? Math.round(0.3 * TOP) : code === 'CHO' || code === 'FLG' || code === 'PHR' ? Math.round(TOP / 2) : TOP;
  if (kind === 8 || isPan(r)) return TOP / 2; if (min < 0 && max > 0) return stored(code, k, 0);
  if (Object.keys(NEUTRAL).some((w) => label === w) && min <= 0 && max >= 0) return stored(code, k, 0);
  if (/^INPUT GAIN$|^WIDTH$|^VOLUME$|^PITCH TRACK$/.test(label)) return TOP; if (code === 'CTL' && k === 32) return 120;
  if (code === 'GTE' || code === 'NGT') return /THRESHOLD/.test(label) ? 0 : kind === 1 ? s.min : Math.round(0.3 * TOP);
  return kind === 1 || kind === 2 ? s.min : kind === 13 ? s.min : /FEEDBACK|DEPTH|DRIVE|DUCKER ATTEN|MOD /.test(label) ? Math.round(0.2 * TOP) : /^(LOW CUT|LOWCUT)/.test(label) ? 0 : /^(HIGH CUT|HIGHCUT|HICUT|HI CUT)/.test(label) ? TOP : TOP / 2;
}
const body = (id) => { const b = byId.get(id), one = range(b.n).map((k) => (k === b.hidden && b.scenes ? 0 : neutral(b.code, k))); return [id, b.n * (b.xy ? 2 : 1), ...one, ...(b.xy ? one : [])]; };
const order = (p) => (p.mod ? p.mod - 100 : byId.get(p.id)?.order ?? 999);
/** Writes the parts again in the order of a preset. Returns false when they do not fit. */
function rebuild(d, lists) {
  const all = lists.flat(); if (AT.body + all.length + 1 > WORDS) return false;
  for (let i = AT.body; i < WORDS; i++) put(d, i, all[i - AT.body] ?? 0); return true;
}
const wordsOf = (d, p) => range(p.size).map((i) => word(d, p.at + i));
/** Puts a block into the preset with our start values; false when there is no room. */
export function addBlock(d, id) { if (find(d, id)) return true; const l = parts(d).map((p) => [order(p), wordsOf(d, p)]); l.push([byId.get(id).order, body(id)]); l.sort((a, b) => a[0] - b[0]); return rebuild(d, l.map((x) => x[1])); }
export function dropBlock(d, id) { rebuild(d, parts(d).filter((p) => p.id !== id && !(p.mod && word(d, p.at + 2 + MOD.block) === id)).map((p) => wordsOf(d, p))); range(SCENES).forEach((i) => { if (word(d, AT.foot + 2 * i) === id) put(d, AT.foot + 2 * i, 0); }); }

// ------------------------------------------------------------------ grid: cell = 4 x column + row
export const cell = (d, i) => word(d, AT.grid + 2 * i), cables = (d, i) => word(d, AT.grid + 2 * i + 1) & 15;
const setCables = (d, i, m) => put(d, AT.grid + 2 * i + 1, m);
/** Cuts the cables of a cell: those into it and those that come from it. */
function cutCell(d, i) { setCables(d, i, 0); const row = i % ROWS, next = i - row + ROWS; if (next < CELLS) range(ROWS).forEach((r) => setCables(d, next + r, cables(d, next + r) & ~(1 << row))); }
/** What a cell holds: 0 nothing, a block, or 1 for a shunt (each shunt on the grid has its own number from 300). */
export const SHUNT_CHOICE = 1, cellChoice = (d, i) => { const v = cell(d, i); return v >= SHUNT ? SHUNT_CHOICE : v; };
export function setCell(d, i, v) {
  const was = cell(d, i); if (cellChoice(d, i) === v) return;
  let id = v;
  if (v === SHUNT_CHOICE) { const used = new Set(range(CELLS).map((c) => cell(d, c))); id = range(SHUNTS).map((n) => SHUNT + n).find((n) => !used.has(n)); if (!id) return; }
  else if (v && !find(d, v) && !addBlock(d, v)) return;
  if (v > SHUNT_CHOICE) range(CELLS).forEach((c) => { if (c !== i && cell(d, c) === v) { put(d, AT.grid + 2 * c, 0); cutCell(d, c); } }); // a block has one place
  put(d, AT.grid + 2 * i, id); if (!v) cutCell(d, i); else if (i < ROWS) setCables(d, i, 1 << i); // (the first column takes the input)
  if (was && was < SHUNT && was !== id) dropBlock(d, was);
}
export const cabled = (d, from, to) => (cables(d, to) >> (from % ROWS)) & 1;
export const setCable = (d, from, to, on) => { if (on && (!cell(d, from) || !cell(d, to))) return; const bit = 1 << (from % ROWS); setCables(d, to, (cables(d, to) & ~bit) | (on ? bit : 0)); };

// ------------------------------------------------------------------ modifiers: 16 x [number, 15, 15 words]
export const MOD = { source: 0, min: 1, max: 2, start: 3, mid: 4, end: 5, slope: 6, damp: 7, block: 8, param: 9, auto: 10, reset: 11, off: 12, scale: 13, offset: 14 };
export const SOURCES = ['NONE', 'LFO 1A', 'LFO 1B', 'LFO 2A', 'LFO 2B', 'ADSR 1', 'ADSR 2', 'SEQUENCER', 'ENVELOPE', 'PITCH', ...range(12).map((i) => `EXTERNAL ${i + 1}`), 'SCENE CTRL 1', 'SCENE CTRL 2', 'CTRL SW 1', 'CTRL SW 2'];
export const AUTO = ['OFF', 'SLOW SPEED', 'MED SPEED', 'FAST SPEED', 'SLOW POSITION', 'MED POSITION', 'FAST POSITION'];
export const modOf = (d, n) => parts(d).find((p) => p.mod === n) ?? null;
export const modRaw = (d, n, k) => { const p = modOf(d, n); return p ? word(d, p.at + 2 + k) : 0; };
const MODS = 16;
/** A new modifier as the AX8 starts one; false when there is no room. */
export function addMod(d, n, block, param, source = 1) {
  const l = parts(d).filter((p) => p.mod !== n).map((p) => [order(p), wordsOf(d, p)]); l.push([n - 100, [n, 15, source, 0, TOP, 0, 32767, TOP, 32767, 655, block, param, 0, 0, 0, 32767, 32767]]);
  return rebuild(d, l.sort((a, b) => a[0] - b[0]).map((x) => x[1]));
}
export const dropMod = (d, n) => rebuild(d, parts(d).filter((p) => p.mod !== n).map((p) => wordsOf(d, p)));
export const modNumbers = range(MODS).map((i) => i + 1);
export const setMod = (d, n, k, v) => { const p = modOf(d, n); if (p) put(d, p.at + 2 + k, v); };
/** Texts of the modifier's own amounts, as the AX8 writes them. */
export const modText = { percent: (v) => cut((100 * v) / TOP, 1, '%'), damp: (v) => `${Math.round((1000 * v) / TOP)} ms`, off: (v) => cut(5 + (90 * v) / TOP, 1, '%'), scale: (v) => cut(0.1 * 100 ** (v / TOP), 3, ''), offset: (v) => cut((200 * v) / TOP - 100, 1, '%') };

// ------------------------------------------------------------------ name
/** The AX8 takes 22 letters of a name and fills the rest of its 32 places with zeros. */
export const NAME = 22;
export const cleanName = (t) => String(t ?? '').replace(/[^ -~]/g, '').slice(0, NAME);
export const getName = (d) => { let t = ''; for (let i = 0; i < 32; i++) { const v = word(d, AT.name + i); if (!v) break; t += v > 31 && v < 127 ? String.fromCharCode(v) : ' '; } return t.trimEnd(); };
export const setName = (d, t) => { const s = cleanName(t).padEnd(NAME); range(32).forEach((i) => put(d, AT.name + i, s.charCodeAt(i) || 0)); return d; };
/** Clears what the AX8 leaves behind the last part: remains of an earlier, longer preset. */
export const tidyEnd = (d) => { for (let i = end(d); i < WORDS; i++) put(d, i, 0); return d; };
/** A cell of the row that our own presets use. */
export const inRow = (column, row = 1) => ROWS * column + row;
/** Our own empty preset: a shunt in every column of row 2, so the signal goes through. */
export function blank() {
  const d = new Uint8Array(SIZE); put(d, AT.version, VERSION); setName(d, 'INIT'); range(SCENES).forEach((i) => { put(d, AT.pc + i, NO_PROGRAM); put(d, AT.channel + i, 1); });
  rebuild(d, FIXED.map(body)); range(COLUMNS).forEach((c) => { setCell(d, inRow(c), SHUNT_CHOICE); if (c) setCable(d, inRow(c - 1), inRow(c), 1); }); return d;
}
