// The KSP8's messages and objects as bytes: studios (what goes in, eight effects buses, what comes out), chains (up to eight
// effects one after the other) and FX presets (one effect). What each byte is was read from the unit's operating system 1.90;
// see docs/devices/kurzweil-ksp8.md.
//
// SysEx: F0 07 <device ID> 32 <message> ... F7: the K2000's messages (devices/kurzweil-k2000/protocol.js) with another product byte.

import { build as k2, parse as k2parse, MSG } from '../kurzweil-k2000/protocol.js';
import { NAMES, PRESETS, CHAINS, MASTER, SENDS, MIX_SENDS } from './kurzweil-ksp8-data.js';
import { FX, BLOCKS, RECORDS, TEXTS } from './kurzweil-ksp8-fx.js';

export { MSG };
export const PRODUCT = 0x32;
const withProduct = (b, v) => { const o = Uint8Array.from(b); o[3] = v; return o; };
export const build = Object.fromEntries(Object.entries(k2).map(([k, f]) => [k, (...a) => withProduct(f(...a), PRODUCT)]));
export const isKsp8 = (raw) => raw?.length >= 6 && raw[0] === 0xf0 && raw[1] === 7 && raw[3] === PRODUCT && raw[raw.length - 1] === 0xf7;
export const parse = (raw) => (isKsp8(raw) ? k2parse(withProduct(raw, 0x78)) : null);

// ------------------------------------------------------------------ objects: a head of name, ID and length, then the unit's bytes
export const T = Object.freeze({ PRESET: 141, STUDIO: 145, CHAIN: 146, SYSTEM: 100 });
export const MASTER_ID = 38, REMOTE_ID = 39;
export const HEAD = 24;
export const LENGTH = { studio: 2208, chain: 680, preset: 102, master: 910, remote: 264 };
export const NAME = { length: 16, help: 'Printable ASCII' };
export const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
export const s8 = (v) => v << 24 >> 24;
export const u16 = (d, a) => d[a] << 8 | d[a + 1];
export const put16 = (d, a, v) => { d[a] = v >> 8 & 255; d[a + 1] = v & 255; };
export const nameOf = (d) => { let s = ''; for (let i = 0; i < 16 && d[i]; i++) s += String.fromCharCode(d[i]); return s.trimEnd(); };
export function setName(d, text) { const t = String(text ?? '').slice(0, 16); for (let i = 0; i < 16; i++) { const c = i < t.length ? t.charCodeAt(i) : 0; d[i] = c && (c < 32 || c > 126) ? 32 : c; } return d; }
export const idOf = (d) => u16(d, 18);
/** The kind of an object by type and ID, or null for one no page shows. */
export const kindOf = (type, id) => (type === T.STUDIO ? 'studio' : type === T.CHAIN ? 'chain' : type === T.PRESET ? 'preset' : type === T.SYSTEM && id === MASTER_ID ? 'master' : type === T.SYSTEM && id === REMOTE_ID ? 'remote' : null);
/** The editor's data of an object's bytes, or null when they cannot be one of this kind. */
export function toData(kind, bytes, name = '', id = 0) {
  const n = bytes?.length ?? 0;
  if (kind === 'preset' ? ![48, 96, 102].includes(n) : n !== LENGTH[kind]) return null;
  const d = new Uint8Array(HEAD + LENGTH[kind]);
  d.set(bytes, HEAD); put16(d, 18, id); put16(d, 20, n);
  return setName(d, name);
}
export const toBytes = (d) => d.slice(HEAD, HEAD + (u16(d, 20) || d.length - HEAD));

// ------------------------------------------------------------------ effects
/** An algorithm's or mixer block's parameters: [number, name, min, max, unit, text list, default, then the same for a depth]. */
const rows = new Map();
const expand = (p) => p.map(([n, name, k]) => [n, name, ...RECORDS[k]]);
export const recordsOf = (alg) => { if (!rows.has(alg)) rows.set(alg, FX[alg] ? expand(FX[alg].p) : []); return rows.get(alg); };
export const blockOf = (n) => { const k = `b${n}`; if (!rows.has(k)) rows.set(k, BLOCKS[n] ? expand(BLOCKS[n]) : []); return rows.get(k); };
export const textsOf = (list) => TEXTS[list];
export const algorithmAt = (d) => u16(d, HEAD + 2);
export const VALUE = HEAD + 4; // a preset's value n is at VALUE + n
export const presetLength = (alg) => { const top = Math.max(0, ...recordsOf(alg).map((r) => r[0])) + 4; return top >= 96 ? 102 : top >= 48 ? 96 : 48; };
/** The algorithm with the values it starts from. */
export function setAlgorithm(d, alg) { d.fill(0, HEAD + 1, HEAD + LENGTH.preset); put16(d, HEAD + 2, alg); put16(d, 20, presetLength(alg)); for (const r of recordsOf(alg)) d[VALUE + r[0]] = r[6] & 255; }

// ------------------------------------------------------------------ what the editor has met of the unit's own presets and chains
const met = { preset: new Map(), chain: new Map() };
export function learn(kind, id, d) { if (met[kind]) met[kind].set(id, Uint8Array.from(d)); }
export function forget() { met.preset.clear(); met.chain.clear(); }
export const presetData = (id) => met.preset.get(id) ?? null;
export const chainData = (id) => met.chain.get(id) ?? null;
/** The algorithm of an FX preset, or null when it is not known here. */
export const algorithmOf = (id) => (met.preset.has(id) ? algorithmAt(met.preset.get(id)) : PRESETS[id] ?? null);
export const presetWidth = (id) => FX[algorithmOf(id)]?.w ?? 0;
// The unit has four processors of four DSP units. The large algorithms (5.1, and two stereo ones: m) take whole processors, as many as their size.
export const CHIPS = 4, CHIP = 4, DSP = CHIPS * CHIP;
// [units on one processor, or whole processors, whether whole]
const sizeFor = (alg) => (alg === 0 ? [0, false] : FX[alg] ? [FX[alg].s, !!FX[alg].m] : null), unitsAt = ([n, whole]) => n * (whole ? CHIP : 1);
const presetSize = (id) => (id ? sizeFor(algorithmOf(id)) : [0, false]);
export const unitsFor = (alg) => (FX[alg] ? unitsAt(sizeFor(alg)) : 0);
export const presetUnits = (id) => { const n = presetSize(id); return n && unitsAt(n); };
export const boxesOf = (d) => Math.min(CHAIN.BOXES, d[HEAD + 1]);
const total = (sizes) => (sizes.includes(null) ? null : sizes.reduce((n, x) => n + unitsAt(x), 0));
/** The size of each box of a chain's data; null for a preset that is not known. */
const sizesIn = (d) => range(0, boxesOf(d)).map((i) => presetSize(u16(d, boxAt(i))));
/** The DSP units of a chain's data; null when a preset in it is not known. */
export const unitsIn = (d) => total(sizesIn(d));
export const chainWidth = (id) => (met.chain.has(id) ? met.chain.get(id)[HEAD + 2] : CHAINS[id]?.[0] ?? 0);
const chainSizes = (id) => (met.chain.has(id) ? sizesIn(met.chain.get(id)) : CHAINS[id] ? [...CHAINS[id][1]].map((c) => (c < 'a' ? [Number(c), false] : ['abcd'.indexOf(c) + 1, true])) : id ? [null] : []);
export const chainUnits = (id) => total(chainSizes(id));

// ------------------------------------------------------------------ modulation: 40 FXMods, 4 LFOs, 4 ASRs, 8 FUNs, in a studio and in a chain
export const MODS = { studio: { mods: HEAD + 0x700, lfo: HEAD + 0x840, asr: HEAD + 0x860, fun: HEAD + 0x880 }, chain: { mods: HEAD + 0x108, lfo: HEAD + 0x248, asr: HEAD + 0x268, fun: HEAD + 0x288 } };
export const MOD_COUNT = 40;
/** The unit writes an FXMod's own number into it while it is in use. */
export const markMod = (d, a, n) => { d[a + 1] = d.subarray(a + 2, a + 7).some(Boolean) ? n + 1 : 0; };
function startMods(d, M) {
  range(0, MOD_COUNT).forEach((n) => { d[M.mods + 8 * n] = 0x69; });
  range(0, 4).forEach((n) => { d[M.lfo + 8 * n] = 0x14 + n; d[M.asr + 8 * n] = 0x10 + n; });
  range(0, 8).forEach((n) => { d[M.fun + 4 * n] = 0x18 + n; });
}

// ------------------------------------------------------------------ chains
export const CHAIN = { BOXES: 8, BOX: 14 };
export const boxAt = (i) => HEAD + 0x12 + CHAIN.BOX * i;
export const chainQuick = (i) => HEAD + 0x82 + 16 * i;
const NO_QUICK = [0xff, 0];
export const clearQuick = (d, a, n = 8) => { for (let k = 0; k < n; k++) d.set(NO_QUICK, a + 2 * k); };
/** The quick page of a preset: the parameters its algorithm names for it, with the preset's own values. False when they are not known here. */
export function quickFrom(d, a, preset) {
  clearQuick(d, a);
  const p = presetData(preset);
  if (!p) return !preset;
  FX[algorithmAt(p)]?.q.slice(0, 8).forEach((n, k) => { d[a + 2 * k] = n; d[a + 2 * k + 1] = p[VALUE + n]; });
  return true;
}
export function newChain() {
  const d = toData('chain', new Uint8Array(LENGTH.chain), 'New Chain');
  d[HEAD + 1] = 1; d[HEAD + 2] = 2; d[HEAD + 0x102] = 0x68;
  range(0, 8).forEach((i) => clearQuick(d, chainQuick(i)));
  startMods(d, MODS.chain); range(0, MOD_COUNT).forEach((n) => { d[MODS.chain.mods + 8 * n + 1] = n; });
  return d;
}
const isBox = (v) => v >= 11 && v <= 18;
/** Takes box i out: the later ones move up, with their quick pages and FXMods. */
export function removeBox(d, i) {
  const n = boxesOf(d);
  if (n < 2) return false;
  d.copyWithin(boxAt(i), boxAt(i + 1), boxAt(8)); d.fill(0, boxAt(7), boxAt(8));
  d.copyWithin(chainQuick(i), chainQuick(i + 1), chainQuick(8)); clearQuick(d, chainQuick(7));
  range(0, MOD_COUNT).forEach((k) => { const a = MODS.chain.mods + 8 * k, b = d[a + 2]; if (!isBox(b)) return; if (b === 11 + i) { d.fill(0, a + 1, a + 7); } else if (b > 11 + i) d[a + 2] = b - 1; });
  d[HEAD + 1] = n - 1;
  return true;
}
/** Puts an empty box before box i (i = the number of boxes: at the end). */
export function insertBox(d, i) {
  const n = boxesOf(d);
  if (n >= CHAIN.BOXES) return false;
  d.copyWithin(boxAt(i + 1), boxAt(i), boxAt(7)); d.fill(0, boxAt(i), boxAt(i + 1));
  d.copyWithin(chainQuick(i + 1), chainQuick(i), chainQuick(7)); clearQuick(d, chainQuick(i));
  range(0, MOD_COUNT).forEach((k) => { const a = MODS.chain.mods + 8 * k; if (isBox(d[a + 2]) && d[a + 2] >= 11 + i && d[a + 2] < 18) d[a + 2]++; });
  d[HEAD + 1] = n + 1;
  return true;
}

// ------------------------------------------------------------------ studios
export const inputAt = (i) => HEAD + 0x1a + 0x28 * i;
export const outputAt = (i) => HEAD + 0x15a + 4 * i;
export const busAt = (b) => HEAD + 0x17a + 0xb0 * b;
export const busQuick = (b, page) => busAt(b) + 0x30 + 16 * page;
/** The input whose group input i belongs to, and that group's width (1, 2 or 6). */
export const inputHead = (d, i) => { let h = i; while (h > 0 && !d[inputAt(h) + 3]) h--; return h; };
export const inputWidth = (d, i) => d[inputAt(inputHead(d, i)) + 2] || 1;
export const busHead = (d, b) => { let h = b; while (h > 0 && !d[busAt(h) + 3]) h--; return h; };
export const busWidth = (d, b) => d[busAt(busHead(d, b)) + 3] || 1;
export const isInputHead = (d, i) => inputHead(d, i) === i;
export const isBusHead = (d, b) => busHead(d, b) === b;
/** The two kinds of sends: an input's into the effects buses, an effects bus's into the mix buses. Each: destination, then its values. */
export const sendAt = { fx: (i, k) => inputAt(i) + (k ? 0x1b : 0x15), mix: (b, k) => busAt(b) + (k ? 0x22 : 0x1c) };
export const NONE = 0xff;
/** The mixer block that serves a send, and the number of its first value there. front: a send to six buses that leaves the centre out. */
export function sendBlock(width, dest, second, front = 0) {
  if (dest === NONE) return null;
  const at = second ? 6 : 1;
  if (width === 6) return [dest ? (front ? 46 : 41) : 40, 1];
  if (width === 2) return dest === 8 ? [front ? 45 : 39, 1] : [dest < 4 ? 34 : 35, at];
  if (dest >= 12) return [(front ? 42 : 36) + dest - 12, 1];
  return [dest < 8 ? 32 : 33, at];
}
/** The values of a send as records, in the order of their bytes. */
export function sendRecords(width, dest, second, front) {
  const b = sendBlock(width, dest, second, front);
  if (!b) return [];
  const all = blockOf(b[0]);
  return range(b[1], 4).map((n) => all.find((r) => r[0] === n)).filter((r) => r && (!second || r[0] < 9));
}
export const wide = (width, dest) => dest !== NONE && (width === 6 || (width === 2 ? dest === 8 : dest >= 12));
const busesOf = (width, dest) => (dest === NONE ? [] : wide(width, dest) ? range(0, 6) : width === 2 ? [2 * (dest & 3), 2 * (dest & 3) + 1] : dest < 8 ? [dest] : [2 * (dest - 8), 2 * (dest - 8) + 1]);
/** The buses a send reaches. */
export const reaches = busesOf;
/** The destinations a send may have beside the other send of the same source: [[value, text]]. The mix buses take no send from six
 *  buses but a 5.1 one's own levels. */
export function destinations(kind, width, second, other) {
  const taken = busesOf(width, other), all = (kind === 'mix' ? MIX_SENDS : SENDS)[width] ?? [];
  const list = all.map((t, v) => [v, t]).filter(([v]) => (kind !== 'mix' || (width === 6 ? !v : !wide(width, v))) && (!second || !wide(width, v)) && !busesOf(width, v).some((b) => taken.includes(b)));
  return [...list, [NONE, 'None']];
}
const eqBlocks = (type) => (type ? blockOf(63 + type) : []);
/** An input EQ's values as records (at most three), in the order of their bytes. */
export const eqRecords = (type, second) => { const all = eqBlocks(type), from = second ? 3 : 0; return range(from, 3).map((n) => all.find((r) => r[0] === n)).map((r) => r ?? null); };

/** Gives a send another destination: its values start again, as on the unit. */
export function setSend(d, at, width, dest, second, front) {
  d[at] = dest; d.fill(0, at + 1, at + 5);
  sendRecords(width, dest, second, front).forEach((r, k) => { d[at + 1 + k] = r[6] & 255; });
}
export const eqAt = (i, k) => inputAt(i) + (k ? 0x0f : 0x0a);
/** Gives an input's EQ another type: its values start again, as on the unit. */
export function setEq(d, i, k, type) { const a = eqAt(i, k); d[a] = type; d.fill(0, a + 1, a + 4); eqRecords(type, k).forEach((r, n) => { if (r) d[a + 1 + n] = r[6] & 255; }); }

/** Makes inputs i and on a group of 1, 2 or 6, as the unit's INGRP page does. */
export function setInputWidth(d, i, width) {
  const h = inputHead(d, i), old = inputWidth(d, i), like = (from, to) => { for (const o of [5, 0x0a, 0x0f]) d[inputAt(to) + o] = d[inputAt(from) + o]; };
  if (old === width) return;
  const mono = (k) => { const a = inputAt(k); d[a + 2] = 1; d[a + 3] = 1; d[a + 0x15] = k; d[a + 0x18] = 0; };
  const pair = (k) => { const a = inputAt(k), b = inputAt(k + 1); d[a + 2] = 2; d[a + 3] = 1; d[b + 2] = 1; d[b + 3] = 0; for (const x of [a, b]) { d[x + 0x15] = k >> 1; d[x + 0x18] = 100; } like(k, k + 1); };
  if (old === 6) for (const k of [2, 4]) pair(k); // the rest of the six become pairs again
  if (width === 1) { mono(h); mono(h + 1); }
  else if (width === 2) pair(h & ~1);
  else {
    const a = inputAt(0); d[a + 2] = 6; d[a + 3] = 1;
    for (let k = 0; k < 6; k++) { const x = inputAt(k); if (k) { d[x + 2] = 1; d[x + 3] = 0; like(0, k); } d[x + 0x15] = 0; d[x + 0x18] = 0; }
    d[a + 0x1b] = NONE;
  }
}
export const clearBus = (d, b) => { const a = busAt(b); put16(d, a, 0); range(0, 8).forEach((p) => clearQuick(d, busQuick(b, p))); };
/** Makes effects buses b and on a group of 1, 2 or 6, as the unit's BUSCFG page does: what they played is cleared. */
export function setBusWidth(d, b, width) {
  const h = busHead(d, b), old = busWidth(d, b);
  if (old === width) return;
  const start = (k, w, dest, value) => { const a = busAt(k); d[a + 3] = w; d[a + 0x1c] = dest; d[a + 0x1f] = value; clearBus(d, k); };
  const pair = (k) => { start(k, 2, 0, 100); start(k + 1, 0, 0, 100); };
  if (old === 6) for (const k of [2, 4]) pair(k);
  if (width === 1) for (const k of [h, h + 1]) start(k, 1, 8, 0);
  else if (width === 2) pair(h & ~1);
  else { for (let k = 0; k < 6; k++) start(k, k ? 0 : 6, 0, 0); d[busAt(0) + 0x22] = NONE; }
}
/** What a bus plays: {preset: true | false, id, units}. */
export function playing(d, b) { const a = busAt(b), preset = !!d[a + 8], id = u16(d, a); return { preset, id, units: preset ? presetUnits(id) : chainUnits(id) }; }
/** Which buses find room, in the unit's own order: {used, silent: [buses], all: every size known}. Locked buses come first; an effect stays on one processor, and the boxes of a chain only go on to later ones. */
export function room(d) {
  let free = range(0, CHIPS).map(() => CHIP), all = true; const silent = [];
  for (const b of range(0, 8).filter((x) => isBusHead(d, x)).sort((a, b) => !!d[busAt(b) + 11] - !!d[busAt(a) + 11])) {
    const { preset, id } = playing(d, b); if (!id) continue; const sizes = preset ? [presetSize(id)] : chainSizes(id), left = free.slice(); let at = 0;
    if (sizes.includes(null)) { all = false; continue; }
    const fits = sizes.every(([n, whole]) => { if (whole) { for (let k = 0; k < n; k++) { const i = left.indexOf(CHIP); if (i < 0) return false; left[i] = 0; } return true; } while (at < CHIPS && left[at] < n) at++; if (at === CHIPS) return false; left[at] -= n; return true; });
    if (fits) free = left; else silent.push(b);
  }
  return { used: DSP - free.reduce((a, b) => a + b, 0), silent: silent.sort(), all };
}

/** A studio of our own: four stereo inputs into four stereo buses, those into the first mix pair, no effects yet. */
export function newStudio() {
  const d = toData('studio', new Uint8Array(LENGTH.studio), 'New Studio'), h = HEAD;
  d.set([1, 4], h); d.set([1, 2], h + 6); range(0, 4).forEach((i) => d.set([2, 1, 2, 0], h + 0x0a + 4 * i));
  range(0, 8).forEach((i) => {
    const a = inputAt(i), first = !(i & 1);
    d[a + 2] = first ? 2 : 1; d[a + 3] = first ? 1 : 0; d[a + 7] = i < 6 ? [0, 1, 2, 3, 8, 9][i] : NONE;
    d[a + 0x0a] = 1; d[a + 0x0c] = 0x30; d[a + 0x0f] = 2; d[a + 0x11] = 0x48; d[a + 0x12] = 0x46; d[a + 0x15] = i >> 1; d[a + 0x18] = first ? 100 : 0; d[a + 0x1b] = NONE;
    d.set([2, i, 0], outputAt(i));
    const b = busAt(i);
    d.set([i, first ? 2 : 0], b + 2); d[b + 5] = first ? 1 : 0; d[b + 6] = i + 1; d[b + 7] = first ? 2 : 0; d[b + 8] = 1; d[b + 0x1f] = first ? 100 : 0; d[b + 0x22] = NONE;
    range(0, 8).forEach((p) => clearQuick(d, busQuick(i, p)));
  });
  d[h + 0x6fa] = 0x68; d[h + 0x6fd] = 2;
  startMods(d, MODS.studio);
  return d;
}

// ------------------------------------------------------------------ the other objects a unit starts with
export function newPreset(alg = 1) { const d = toData('preset', new Uint8Array(LENGTH.preset), 'New FX Preset'); d[HEAD] = 1; setAlgorithm(d, alg); return d; }
export function newMaster() { const b = new Uint8Array(LENGTH.master); for (const [at, hex] of MASTER) for (let i = 0; i < hex.length / 2; i++) b[at + i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16); return toData('master', b, 'Master', MASTER_ID); }
export function newRemote() {
  const b = new Uint8Array(LENGTH.remote);
  b.set([2, 2, 127, 1, 1, 0, 0]);
  [17, 18, 1, 3, 5, 7, 8, 9].forEach((c, k) => { b.fill(c, 7 + 8 * k, 15 + 8 * k); b.set([76, 77, 78, 79, 86, 87, 88, 89], 0x47 + 8 * k); b.fill(c, 0xc7 + 4 * k, 0xcb + 4 * k); b.set([25, 26, 27, 28], 0xe7 + 4 * k); });
  return toData('remote', b, 'RSP8', REMOTE_ID);
}

/** ID <-> place in a bank: bank 0 is IDs 1-99, the others a hundred each. */
export const slotId = (bank, i) => (bank ? bank * 100 + i : i + 1);
export const slotsIn = (bank) => (bank ? 100 : 99);
export const slotOf = (id) => (id < 100 ? [0, id - 1] : [Math.floor(id / 100), id % 100]);
export const factoryName = (kind, id) => NAMES[kind]?.[id];
