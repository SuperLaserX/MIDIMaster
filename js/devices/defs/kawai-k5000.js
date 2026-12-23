// Kawai K5000S (keyboard) and K5000R (rack): advanced additive synthesizers, up to six sources, each a PCM wave or 64
// harmonics of its own. Everything here is read from their OS 4.04 and checked by running it in an emulator
// (tools/kawai/fr.mjs, k5000_machine.mjs, check_k5000.mjs). See docs/devices/kawai-k5000.md.
//
// SysEx: F0 40 <channel> <function> 00 0A ... F7; the channel is Unit CH less 1.
//   00 00 0A 00 b n     request a single (b: 0 A, 2 D, 3 E, 4 F)      00 00 0A 20 00 n   request a multi
//   01 00 0A 00 b 00    request a whole bank                          01 00 0A 20 00 00  all 64 multis
//   20 00 0A 00 b n .., 20 00 0A 20 n ..    a sound, both ways        21 00 0A ..        the whole bank
//   10 00 0A a b c d e h l     one parameter of the single or multi being played, its value as two 7-bit bytes
//   40 done, 41 refused (damaged, or the memory is full), 42 protected: the answers to 20       60 / 61 machine ID
//
// Found running the program:
//   - an empty slot does not answer a request
//   - the harmonics' soft and loud levels are taken only while the unit is in EDIT; everything else always
//   - a source that is new, or turned to ADD, holds whatever was there before: it is sent whole
//   - a multi takes changes while a multi is played; only its sections' channels have no message
//   - Store writes the working memory; SYSTEM > BKUP on the unit writes the memory that lasts
//   - nothing sends the sound being edited, and the panel's edits send nothing

import { toast } from '../../core/ui/dom.js';
import { splitMessages } from '../../core/midi/native-wire.js';
import { harmonics, fromHarmonics } from '../../core/wavetable/fft.js';
import {
  COMMON, SOURCE, KIT, SINGLE, MULTI, SOURCES, SECTIONS, HARMONICS, BANDS, KITS, SOFT, LOUD, FORMANT, ENVS, STAGES, srcAt, kitAt, envAt, secAt, shown, loopOf, setLoop,
  sourcesOf, isUsed, isAdditive, hasKit, typesOf, singleParams, multiParams, nameOf, setName, slotName, isMulti, sum, pack, unpack, NAME_CHARS,
} from './kawai-k5000-params.js';
import { drawHarmonics } from './kawai-k5-draw.js';
import { k5000Translator } from './kawai-k5000-translate.js';

const SINGLES = 128, MULTIS = 64;
const BANKS = [[0, 'A'], [2, 'D'], [3, 'E'], [4, 'F']];
const letterOf = (b) => ({ 0: 'A', 1: 'B', 2: 'D', 3: 'E', 4: 'F' })[b] ?? '?';
const SELECT = { 0: 100, 2: 102, 3: 103, 4: 104 }; // CC 0 before a program change; 101: multis
const MAP = 19; // a bank's dump tells which singles there are, 7 to a byte
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;

// ------------------------------------------------------------------ messages
const head = (ctx, fn) => [0xf0, 0x40, dev(ctx), fn, 0x00, 0x0a];
export const machineId = (ctx) => [0xf0, 0x40, dev(ctx), 0x60, 0xf7];
export const request = (object, bank, n, ctx) => (object === 'multi' ? [...head(ctx, 0x00), 0x20, 0, n, 0xf7] : [...head(ctx, 0x00), 0, bank, n, 0xf7]);
export const requestBank = (object, bank, ctx) => (object === 'multi' ? [...head(ctx, 0x01), 0x20, 0, 0, 0xf7] : [...head(ctx, 0x01), 0, bank, 0, 0xf7]);
const packMulti = (d) => { const x = Uint8Array.from(d); x[0] = sum(x, 0, MULTI); return x; };
export const dump = (object, bank, n, d, ctx) => (object === 'multi' ? [...head(ctx, 0x20), 0x20, n, ...packMulti(d), 0xf7] : [...head(ctx, 0x20), 0, bank, n, ...pack(d), 0xf7]);
export const choose = (object, bank, n, ctx) => [[0xb0 | dev(ctx), 0, object === 'multi' ? 101 : SELECT[bank]], [0xc0 | dev(ctx), n]];
export const param = (where, v, ctx) => [...head(ctx, 0x10), ...where, v >> 7 & 127, v & 127, 0xf7];

const isK5000 = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x40 && raw[raw.length - 1] === 0xf7 && ((raw[4] === 0x00 && raw[5] === 0x0a) || (raw[3] === 0x60 && raw.length === 5));
export const statusOf = (raw) => (isK5000(raw) && raw.length === 7 && raw[3] >= 0x40 && raw[3] <= 0x43 ? raw[3] : null);
/** What a dump of one sound holds: {object, bank, slot, data}, or null when it is none, or damaged. */
export function decode(raw) {
  if (!isK5000(raw) || raw[3] !== 0x20) return null;
  if (raw[6] === 0x20) {
    if (raw.length !== 9 + MULTI || raw[7] >= MULTIS) return null;
    const d = Uint8Array.from(raw.slice(8, -1));
    return isMulti(d) ? { object: 'multi', bank: 0, slot: raw[7], data: d } : null;
  }
  if (raw[6] !== 0 || !SELECT[raw[7]] || raw.length < 10 + COMMON) return null;
  const b = Uint8Array.from(raw.slice(9, -1)), d = unpack(b, initSingle());
  return d && d.used === b.length ? { object: 'single', bank: raw[7], slot: raw[8], data: d.data } : null;
}
/** Every sound of a bank's dump. An entry that is damaged ends the list: where the next one begins is not known then. */
export function decodeBank(raw) {
  if (!isK5000(raw) || raw[3] !== 0x21) return null;
  const out = [];
  if (raw[6] === 0x20) {
    const b = Uint8Array.from(raw.slice(7, -1));
    if (b.length !== MULTIS * MULTI) return null;
    for (let n = 0; n < MULTIS; n++) { const d = b.slice(n * MULTI, (n + 1) * MULTI); if (isMulti(d)) out.push({ object: 'multi', bank: 0, slot: n, data: d }); }
    return out;
  }
  if (raw[6] !== 0 || !SELECT[raw[7]]) return null;
  const init = initSingle(); let b = Uint8Array.from(raw.slice(8 + MAP, -1));
  for (let n = 0; n < SINGLES; n++) if (raw[8 + Math.floor(n / 7)] >> (n % 7) & 1) {
    const d = unpack(b, init);
    if (!d) break;
    out.push({ object: 'single', bank: raw[7], slot: n, data: d.data }); b = b.subarray(d.used);
  }
  return out;
}
const decodeAny = (raw) => { const one = decode(raw); return one ? [one] : decodeBank(raw); };

// ------------------------------------------------------------------ the parameter messages
/** The five bytes that name the place of a single's byte in the unit's parameter message, or null for one it takes no message for. */
export function placeOf(d, o) {
  if (o >= 1 && o < 39) return effectPlace(o);
  if (o >= 40 && o < COMMON) return [1, 0, 0, 0, o - 40];
  if (o < KITS) { const s = Math.floor((o - COMMON) / SOURCE); return [1, 1, s, 0, (o - COMMON) % SOURCE]; }
  const s = Math.floor((o - KITS) / KIT), k = (o - KITS) % KIT;
  if (k >= 1 && k < SOFT) return [2, 0x40, s, 0, k - 1];
  if (k < LOUD) return [2, 0x41, s, k - SOFT, 0];
  if (k < FORMANT) return [2, 0x42, s, k - LOUD, 0];
  if (k < ENVS) return [2, 0x43, s, k - FORMANT, 0];
  return k < ENVS + HARMONICS * 8 ? [2, 0x44, s, (k - ENVS) >> 3, (k - ENVS) & 7] : null;
}
/** The effects of the sound being played, a single's or a multi's. */
export const effectPlace = (o) => (o === 1 ? [3, 0, 0, 0, 0] : o < 32 ? [3, 0, 1 + Math.floor((o - 2) / 6), 0, (o - 2) % 6] : [3, 1, 0, 0, o - 32]);
/** The messages that set byte o of the single being played to what d holds. */
function byteMessages(d, o, ctx) {
  const at = placeOf(d, o);
  if (!at) return [];
  if (at[0] === 1 && at[1] === 1 && (at[4] === 28 || at[4] === 29)) { const w = srcAt(at[2]) + 28; return [param([1, 1, at[2], 0, 28], d[w] << 7 | d[w + 1], ctx)]; }
  if (at[1] === 0x40 && at[0] === 2) {
    const k = at[4] + 1, base = kitAt(at[2]);
    if (k >= 7 && k <= 14) { const p = 7 + ((k - 7) & ~1); return [param([2, 0x40, at[2], 0, p - 1], d[base + p] << 7 | d[base + p + 1], ctx)]; } // a Morf source: single and source go together
  }
  if (at[0] === 2 && at[1] === 0x44 && (at[4] === 3 || at[4] === 5)) { // the two levels a loop is kept in: level and loop have messages of their own
    const e = kitAt(at[2]) + ENVS + at[3] * 8, loop = param([2, 0x44, at[2], at[3], 8], loopOf(d, e), ctx);
    return [param(at, d[o] & 63, ctx), loop];
  }
  return [param(at, d[o], ctx)];
}
const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
/** Source s as messages, all of it: the unit has other values there when the source is new to the single. */
export function sourceMessages(d, s, ctx, { wave = true } = {}) {
  const at = srcAt(s), out = wave ? byteMessages(d, at + 28, ctx) : [];
  for (const o of range(at, SOURCE)) if (o !== at + 28 && o !== at + 29) out.push(...byteMessages(d, o, ctx));
  if (!isAdditive(d, s)) return out;
  const k = kitAt(s);
  for (const i of range(1, ENVS - 1)) if (!(i >= 7 && i <= 14 && i % 2 === 0)) out.push(...byteMessages(d, k + i, ctx));
  for (let h = 0; h < HARMONICS; h++) {
    const e = k + ENVS + h * 8;
    for (let i = 0; i < 8; i++) out.push(param([2, 0x44, s, h, i], d[e + i] & (i % 2 ? 63 : 127), ctx));
    out.push(param([2, 0x44, s, h, 8], loopOf(d, e), ctx));
  }
  return out;
}
/** The messages that set byte o of the multi being played: its effects as a single's; nothing for a section's channel. */
function multiByte(d, o, ctx) {
  if (o >= 1 && o < 39) return [param(effectPlace(o), d[o], ctx)];
  if (o >= 39 && o < 48) return [param([4, 0, 0, 0, o - 39], d[o], ctx)];
  // the section switches: this message also overwrites byte 50, a slip of the OS; what belongs there follows
  if (o === 48) return [param([4, 0, 0, 0, 10], d[48] & 15, ctx), param([4, 0, 0, 0, 12], d[50], ctx)];
  if (o >= 49 && o < 55) return [param([4, 0, 0, 0, o - 38], d[o], ctx)];
  const n = Math.floor((o - 55) / 12), at = secAt(n), k = o - at;
  if (k < 2) return [param([4, 1, n, 0, 0], d[at] << 7 | d[at + 1], ctx)];
  return k < 10 ? [param([4, 1, n, 0, k - 1], d[o], ctx)] : [];
}
export function multiMessages(p, _v, d, ctx) {
  if (/^t[0-4]$/.test(p.key)) return range(p.offset, 6).flatMap((o) => multiByte(d, o, ctx));
  return multiByte(d, p.offset, ctx);
}
/** A whole multi into the one being played, all but its sections' channels. The effects last: a new type keeps the OS busy
 *  so long that messages behind it are lost (check_k5000.mjs). */
export const loadMulti = (d, ctx) => [...range(39, 16), ...range(0, SECTIONS).flatMap((n) => range(secAt(n) + 1, 9)), ...range(1, 38)].flatMap((o) => multiByte(d, o, ctx));
const nameMessages = (d, ctx, before) => range(40, 8).filter((o) => !before || before[o] !== d[o]).flatMap((o) => byteMessages(d, o, ctx));
/** A whole single as messages, into the sound being played. */
export function loadSingle(d, ctx) {
  const out = [...byteMessages(d, 51, ctx)]; // Sources first: the rest needs its source to be there
  for (let s = 0; s < sourcesOf(d); s++) out.push(...byteMessages(d, srcAt(s) + 28, ctx));
  for (const o of range(1, COMMON - 1)) if (o !== 39 && o !== 50 && o !== 51) out.push(...byteMessages(d, o, ctx));
  for (let s = 0; s < sourcesOf(d); s++) out.push(...sourceMessages(d, s, ctx, { wave: false }));
  return out;
}
/** Which sources the last change of Sources brought in (kawai-k5000-params.js tells only the number now). */
const grown = { from: 2 };
/** Several messages in as few sends as the line takes 150 ms each for: the OS keeps up with messages that follow each other
 *  directly (check_k5000.mjs), and a whole single is up to 5000 of them. */
export function together(msgs, size = 480) {
  const out = []; let part = [];
  for (const m of msgs) { if (part.length && part.length + m.length > size) { out.push(part); part = []; } part = part.concat(Array.from(m)); }
  return part.length ? [...out, part] : out;
}
const sendParam = (p, v, d, ctx) => together(paramMessages(p, v, d, ctx));
export function paramMessages(p, _v, d, ctx) {
  if (p.view) return [];
  if (p.key === 'sources') {
    const out = [...byteMessages(d, 51, ctx), ...byteMessages(d, 52, ctx)];
    for (let s = grown.from; s < sourcesOf(d); s++) out.push(...sourceMessages(d, s, ctx));
    return out;
  }
  if (p.label === 'Wave Type') return isAdditive(d, p.src) ? sourceMessages(d, p.src, ctx) : byteMessages(d, p.offset, ctx);
  if (p.harmonic && p.label === 'Decay Loop') return [param([2, 0x44, p.src, p.harmonic - 1, 8], p.get(d), ctx)];
  if (p.harmonic && p.section[0] === 'e') return [param(placeOf(d, p.offset), d[p.offset] & (p.bits === 6 ? 63 : 127), ctx)];
  if (/^t[0-4]$/.test(p.key)) return range(p.offset, 6).flatMap((o) => byteMessages(d, o, ctx)); // the type, then its values
  return byteMessages(d, p.offset, ctx);
}

// ------------------------------------------------------------------ INIT
/** What the unit has in an empty slot (two PCM sources), but switched on, with a kit of our own for each source that is turned to ADD. */
export function initSingle() {
  const d = new Uint8Array(SINGLE);
  d.set([9, 0, 0, 0, 11, 20, 45, 39, 43, 0, 15, 14, 49, 0, 11, 0, 0, 0, 0, 0, 11, 0, 0, 0, 0, 0, 12, 0, 50, 0, 50, 0, 64, 64, 64, 64, 64, 64, 64, 0], 0);
  setName('single')(d, '--------');
  d.set([127, 0, 0, 2, 0, 0, 2, 0, 64, 2, 0, 64, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 64, 64, 64, 64, 64, 64, 64, 64, 0, 0, 0, 0], 48);
  d[52] = 63; // sources that come later are on
  for (let s = 0; s < SOURCES; s++) {
    d.set([0, 127, 16, 0, 126, 2, 0, 0, 64, 0, 64, 3, 89, 0, 64, 2, 95, 0, 64, 0, 0, 64, 0, 0, 64, 0, 1, 64, 3, 15, 64, 64, 0, 0, 64, 4, 64, 64, 64, 64, 0, 0, 5, 0, 0, 47, 64, 64, 113, 0, 62, 96, 101, 64, 101, 64, 64, 120, 64, 64, 1, 0, 95, 114, 110, 0, 44, 64, 64, 64, 64, 55, 64, 64, 64, 0, 91, 1, 14, 10, 0, 64, 0, 64, 0, 64], srcAt(s));
    if (s === 1) { const at = srcAt(s); d[at + 4] = 121; d[at + 45] = 49; d[at + 62] = 91; d.set([115, 65, 52], at + 64); }
    const k = kitAt(s);
    d.set([0, 0, 50, 0, 64, 0, 0], k); // Normal Mode, Total Gain 50, HARM Group LO
    d.set([0, 0, 0, 0, 0, 0, 0, 0, 64, 64, 64, 64, 0], k + 7);
    d.set([64, 0, 64, 127, 64, 127, 64, 127, 64, 127, 64, 0, 64, 64, 0, 0, 0], k + 20); // the formant filter flat and unmoved
    for (let h = 1; h <= HARMONICS; h++) { d[k + SOFT + h - 1] = d[k + LOUD + h - 1] = levelFor(1 / h); d.set([127, 63, 127, 63, 127, 63, 127, 0], envAt(s, h)); }
    d.fill(127, k + FORMANT, k + FORMANT + BANDS);
  }
  return d;
}
export function initMulti() {
  const d = new Uint8Array(MULTI);
  d.set(initSingle().subarray(1, 39), 1);
  setName('multi')(d, 'INIT');
  d.set([127, 15, 2, 0, 64, 2, 0, 64], 47);
  for (let n = 0; n < SECTIONS; n++) d.set([2, 0, 127, 64, 0, 64, 64, 0, 127, 0, 0, n], secAt(n));
  return d;
}

// ------------------------------------------------------------------ harmonics <-> one drawn cycle (the Wavetables page)
// 8 levels double the amplitude: taken from the K5, whose sound chip has the same steps, and close to the factory's own
// sawtooth (127 121 117 113 ...). The unit writes no decibels anywhere.
export const amplitude = (l) => (l ? 2 ** ((l - 127) / 8) : 0);
export const levelFor = (a) => (a > 0 ? Math.max(0, Math.min(127, Math.round(127 + 8 * Math.log2(a)))) : 0);
const CYCLE = 256;
/** The harmonics of source s as [number, amplitude]: its loud levels, or the soft ones. */
export const partials = (d, s, at = LOUD) => range(0, HARMONICS).map((i) => [i + 1 + (d[kitAt(s) + 3] ? 64 : 0), amplitude(d[kitAt(s) + at + i])]);
export function toCycle(d, s) {
  const mag = new Float64Array(CYCLE / 2 + 1);
  for (const [h, a] of partials(d, s)) mag[h] = a;
  mag[CYCLE / 2] = 0;
  const x = fromHarmonics(mag, null, CYCLE), peak = x.reduce((a, v) => Math.max(a, Math.abs(v)), 0) || 1;
  return Float32Array.from(x, (v) => v / peak);
}
/** Write a cycle's first 64 harmonics into source s, soft and loud, the loudest at 127; false when it is silent. */
export function fromCycle(d, s, x) {
  const { mag } = harmonics(x, CYCLE / 2 + 1), top = Math.max(...Array.from(mag).slice(1, HARMONICS + 1));
  if (!(top > 1e-6)) return false;
  const k = kitAt(s);
  d[k + 3] = 0;
  for (let h = 1; h <= HARMONICS; h++) d[k + SOFT + h - 1] = d[k + LOUD + h - 1] = levelFor((mag[h] || 0) / top);
  return true;
}

// ------------------------------------------------------------------ the unit's disk files
const text4 = (b, i) => (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0;
const FILE_BANK = 134660, FILE_DATA = 3588;
/** The sounds of a .KAA bank, a .KA1 single or a .KCA file of 64 multis: [{object, slot, data}], or null for another file. */
export function readDisk(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length === MULTIS * MULTI) { const all = range(0, MULTIS).map((n) => ({ object: 'multi', slot: n, data: b.slice(n * MULTI, (n + 1) * MULTI) })).filter((x) => isMulti(x.data)); return all.length ? all : null; }
  const init = initSingle();
  if (b.length === FILE_BANK) { // 128 slots of seven pointers: the single, and its six kits
    const all = [], first = Math.min(...range(0, SINGLES).map((n) => text4(b, n * 28)).filter(Boolean)), at = (p) => p - first + FILE_DATA;
    for (let n = 0; n < SINGLES; n++) {
      const p = text4(b, n * 28);
      if (!p) continue;
      const o = at(p), size = COMMON + b[o + 51] * SOURCE, parts = [b.subarray(o, o + size)];
      for (let s = 0; s < SOURCES; s++) { const k = text4(b, n * 28 + 4 + s * 4); if (k) parts.push(b.subarray(at(k), at(k) + KIT)); }
      const flat = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let i = 0;
      for (const x of parts) { flat.set(x, i); i += x.length; }
      const d = unpack(flat, init);
      if (d) all.push({ object: 'single', slot: n, data: d.data });
    }
    return all.length ? all : null;
  }
  const d = b.length >= COMMON + 2 * SOURCE && b.length <= SINGLE ? unpack(b, init) : null;
  return d && d.used === b.length ? [{ object: 'single', slot: null, data: d.data }] : null;
}
const nameIn = (x) => nameOf(x.object)(x.data);
const filesOf = ({ name: UNIT, extensions, countText, readDisk, nameIn, dump, fileBanks }) => [{
  kind: UNIT === 'K5000' ? 'k5000disk' : 'k5000wdisk', label: `${UNIT} disk file`, accept: extensions.map((x) => `.${x}`).join(), ext: '.KAA',
  identify: (bytes, name) => { const all = readDisk(bytes); return all ? { name: String(name || '').replace(/\.[^.]*$/, ''), notes: countText(all) } : null; },
  patches: (bytes) => (readDisk(bytes) || []).map((x) => ({ object: x.object, name: nameIn(x), data: x.data })),
  actions: fileBanks.map((bank) => ({
    label: `As SysEx for ${letterOf(bank)}`, title: `Adds an entry with these sounds as messages for bank ${letterOf(bank)} (everything but singles: its own numbers), to open, choose from and send`,
    run: async (api, entry) => {
      const all = readDisk(entry.bytes);
      if (!all) throw new Error(`No ${UNIT} sounds in this file.`);
      const bytes = Uint8Array.from(all.flatMap((x) => dump(x.object, x.object === 'single' ? bank : x.bank ?? 0, x.slot ?? 0, x.data, api.ctx)));
      await api.g.host.library.put({ device: api.g.entry.id, name: `${entry.name} (SysEx)`, bytes, kind: 'sysex', notes: `From ${entry.name}` });
      toast('Added as SysEx.', 'good');
    },
  })),
}];

// ------------------------------------------------------------------ demo mode: a unit in memory, answering as its OS does
export function simulator() {
  const SHAPES = { saw: (h) => 1 / h, square: (h) => (h % 2 ? 1 / h : 0), organ: (h) => ([1, 2, 3, 4, 6, 8].includes(h) ? 0.8 : 0), bell: (h) => ([1, 4, 7, 11, 16, 23, 37, 52].includes(h) ? 1 / Math.sqrt(h) : 0), vowel: (h) => Math.exp(-((h - 9) ** 2) / 30) + 0.5 / h };
  const demo = [['Additive', 'saw', 2], ['Hollow', 'square', 1], ['Pipes', 'organ', 3], ['Glass', 'bell', 1], ['Vox Pad', 'vowel', 2]];
  const single = ([name, shape, kits], i) => {
    const d = initSingle();
    setName('single')(d, name); d[51] = kits + 1;
    for (let s = 1; s <= kits; s++) {
      d[srcAt(s) + 28] = 4; d[srcAt(s) + 29] = 0; d[srcAt(s) + 31] = 64 + s * 3;
      for (let h = 1; h <= HARMONICS; h++) { const l = levelFor(SHAPES[shape](h)), k = kitAt(s); d[k + LOUD + h - 1] = l; d[k + SOFT + h - 1] = Math.max(0, l - h); d.set([127 - (i % 3) * 20, 63, 90 - (h >> 1), 50, 60, Math.max(0, 45 - (h >> 1)), 80, 0], envAt(s, h)); }
      for (let b = 0; b < BANDS; b++) d[kitAt(s) + FORMANT + b] = Math.round(100 + 27 * Math.sin(b / 9 + i));
    }
    return d;
  };
  const bank = (list) => Array.from({ length: SINGLES }, (_, i) => (list[i] ? single(list[i], i) : null));
  const st = { mem: { 0: bank(demo), 2: bank(demo.slice(0, 2).reverse()), multi: Array.from({ length: MULTIS }, () => initMulti()) }, edit: null, multiEdit: null, select: 100, channel: 0, inEdit: true, multi: false };
  st.edit = Uint8Array.from(st.mem[0][0]);
  const answer = (fn) => [[0xf0, 0x40, st.channel, fn, 0x00, 0x0a, 0xf7]];
  const own = () => ({ deviceId: st.channel });
  const handle = (raw) => { const all = splitMessages(raw); return all.length === 1 ? one(all[0]) : all.flatMap((m) => one(m) || []); };
  return { state: st, handle };
  function one(raw) {
      const b = Array.from(raw);
      if (b[0] === (0xb0 | st.channel)) { if (b[1] === 0) st.select = b[2]; return []; }
      if (b[0] === (0xc0 | st.channel)) {
        st.multi = st.select === 101;
        const m = Object.entries(SELECT).find(([, v]) => v === st.select)?.[0];
        if (st.multi && st.mem.multi[b[1]]) st.multiEdit = Uint8Array.from(st.mem.multi[b[1]]);
        if (!st.multi && st.mem[m]) st.edit = st.mem[m][b[1]] ? Uint8Array.from(st.mem[m][b[1]]) : initSingle();
        return [];
      }
      if (!isK5000(b) || b[2] !== st.channel) return null;
      const [fn, kind, x, n] = [b[3], b[6], b[7], b[8]];
      if (fn === 0x60) return [[0xf0, 0x40, st.channel, 0x61, 0x00, 0x0a, 0x02, 0xf7]];
      if (fn === 0x00) { if (kind === 0x20) return st.mem.multi[n] ? [dump('multi', 0, n, st.mem.multi[n], own())] : []; const d = st.mem[x]?.[n]; return d ? [dump('single', x, n, d, own())] : []; }
      if (fn === 0x01) {
        if (kind === 0x20) return [[...head(own(), 0x21), 0x20, ...st.mem.multi.flatMap((d) => Array.from(packMulti(d))), 0xf7]];
        if (x === 1) return [];
        const list = st.mem[x] || [], map = Array(MAP).fill(0);
        list.forEach((d, i) => { if (d) map[Math.floor(i / 7)] |= 1 << (i % 7); });
        return [[...head(own(), 0x21), 0, x, ...map, ...list.filter(Boolean).flatMap((d) => Array.from(pack(d))), 0xf7]];
      }
      if (fn === 0x10) { (st.multi ? applyMulti : applyParam)(st.multi ? st.multiEdit : st.edit, b.slice(6, 11), b[11] << 7 | b[12], st.inEdit); return []; }
      if (fn === 0x20) {
        const got = decode(b);
        if (!got || (got.object === 'single' && !st.mem[got.bank])) return answer(0x41);
        if (got.object === 'multi') st.mem.multi[got.slot] = got.data; else st.mem[got.bank][got.slot] = got.data;
        return answer(0x40);
      }
      return [];
  }
}
function applyMulti(d, [a, b, c, , e], v) {
  if (a === 3) applyParam(d, [a, b, c, 0, e], v);
  else if (a === 4 && b === 0) { if (e === 10) { d[48] = v & 15; d[50] = v; } else if (e < 9) d[39 + e] = v; else if (e > 10 && e < 17) d[38 + e] = v; }
  else if (a === 4 && c < SECTIONS) { if (e === 0) { d[secAt(c)] = v >> 7; d[secAt(c) + 1] = v & 127; } else if (e < 9) d[secAt(c) + 1 + e] = v; }
}
/** A parameter message on a single, as the unit takes it (values in range: the editor sends no others). */
function applyParam(d, [a, b, c, e, f], v, inEdit) {
  const set = (o, x) => { d[o] = x; };
  if (a === 1 && b === 0 && f < COMMON - 40) set(40 + f, v);
  else if (a === 1 && b === 1 && c < SOURCES) { const at = srcAt(c); if (f === 28) { d[at + 28] = v >> 7; d[at + 29] = v & 127; } else if (f < SOURCE) set(at + f, v); }
  else if (a === 3 && b === 1) set(32 + f, v);
  else if (a === 3 && c === 0) set(1, v);
  else if (a === 3) { const o = 2 + (c - 1) * 6; d[o + f] = v; if (f === 0) { const t = typesOf(c - 1)[v - (c > 1 ? 11 : 0)]; if (t) d.set(t[1], o + 1); } }
  else if (a === 2 && c < SOURCES) {
    const k = kitAt(c);
    if (b === 0x40) { if (f >= 6 && f <= 12 && f % 2 === 0) { d[k + f + 1] = v >> 7; d[k + f + 2] = v & 127; } else set(k + f + 1, v); }
    else if (b === 0x41 || b === 0x42) { if (inEdit) set(k + (b === 0x41 ? SOFT : LOUD) + e, v); }
    else if (b === 0x43) set(k + FORMANT + e, v);
    else if (b === 0x44) { const o = k + ENVS + e * 8; if (f === 8) setLoop(d, o, v); else d[o + f] = f === 3 || f === 5 ? (d[o + f] & 64) | v : v; }
  }
}

// ------------------------------------------------------------------ the definition
// The K5000W (kawai-k5000w.js) shares it: the same singles, its multis are called combis. u: what differs.
//   playPage: the harmonics are taken on the play page too
//   chosen(api, object): what has to follow when a sound was chosen; with it, storing chooses nothing
//   name, word 'Multi', banks [[number, letter]], choose, singleParams, multiParams, decode, decodeBank, dump, nameIn(x), itemLabel(x), and its disk files
const small = (t) => t.replace(/^./, (c) => c.toLowerCase());
const wide = (draw) => ({ wide: true, envelope: false, ...(draw ? { draw } : {}) });
const each = (f) => Object.fromEntries(range(0, SOURCES).flatMap(f));
const labelIn = (word) => (object, bank, i) => (object === 'multi' ? slotName(word[0], i).replace(/^(.)0/, '$1') : slotName(letterOf(bank), i));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const SR = {
  name: 'K5000', word: 'Multi', banks: BANKS, choose, multiParams, decode, decodeBank, dump, nameIn, readDisk, extensions: ['kaa', 'ka1', 'kca'], fileBanks: [2, 0],
  itemLabel: (x) => `${x.object === 'single' ? 'Single' : 'Multi'} ${labelIn('Multi')(x.object, x.bank, x.slot)}`,
  countText: (all) => `${plural(all.length, all[0].object)}${all[0].object === 'multi' && all.length < MULTIS ? `; ${MULTIS - all.length} damaged ones left out` : ''}`,
};
const NAME = { length: 8, chars: NAME_CHARS, help: 'Eight characters: letters, digits, space and signs' };

export function k5000Definition(u) {
  const { name: UNIT, word: WORD, banks: UNIT_BANKS, choose, decode, decodeBank, dump, nameIn, itemLabel } = u, word = small(WORD), FILES = filesOf(u);
  const decodeAny = (raw) => { const one = decode(raw); return one ? [one] : decodeBank(raw); };
  const state = { single: { bank: 0, slot: 0 }, multi: { bank: 0, slot: 0 } };
  const labelOf = labelIn(WORD), own = UNIT_BANKS.filter(([b]) => b < 3), ownText = `bank ${own.map(([, l]) => l).join(' or ')}`; // E and F: only with the expansion
  const P = { single: (u.singleParams ?? singleParams)(), multi: u.multiParams() };
  { // Sources: remember how many there were, for the ones that come in
    const p = P.single.find((x) => x.key === 'sources');
    p.get = (d) => sourcesOf(d);
    p.set = (d, v) => { grown.from = Math.min(sourcesOf(d), v); d[51] = v; };
  }
  const INIT = { single: initSingle, multi: u.initMulti ?? initMulti };
  const TR = k5000Translator({ P, INIT, labelOf, levelFor, partials });

  async function ask(api, object, bank, i) {
    try {
      return await api.request(request(object, bank, i, api.ctx), (raw) => { const d = decode(raw); return !!d && d.object === object && d.bank === bank && d.slot === i; }, (raw) => decode(raw).data);
    } catch (err) {
      if (object === 'single' && !err.cancelled) throw new Error(`No reply for ${labelOf(object, bank, i)}: the ${UNIT} does not answer for an empty slot${bank > 2 ? ', nor for E and F without the memory expansion' : ''}. If no slot answers, see "Set on the unit first" on the Connect page.`);
      throw err;
    }
  }
  /** A whole bank with one question. A full one takes about 40 seconds over MIDI. */
  const askBank = (api, object, bank) => api.g.client.request(Uint8Array.from(requestBank(object, bank, api.ctx)), {
    match: (_m, raw) => raw[3] === 0x21 && !!decodeBank(raw) && (object === 'multi' ? raw[6] === 0x20 : raw[6] === 0 && raw[7] === bank), timeout: object === 'multi' ? 8000 : 60000,
  }).then((r) => decodeBank(r.raw ?? r));

  const STATUS_TEXT = { 0x41: 'refused the sound: the memory is full, or the data came damaged.', 0x42: 'did not store it: SYSTEM > SYS, Protect is ON.', 0x43: 'has no place for it.' };
  const receive = (object) => (raw) => {
    const s = statusOf(raw);
    if (s && s !== 0x40 && object === 'single') toast(`The ${UNIT} ${STATUS_TEXT[s]}`, 'warn', 8000);
    return null;
  };
  const LASTS = 'Stored sounds last until the unit is switched off; SYSTEM > BKUP on it keeps them all.';
  const slots = (object, label) => ({
    label, banks: object === 'multi' ? [[0, `${WORD}s`]] : UNIT_BANKS.map(([v, l]) => [v, `Bank ${l}`]), count: object === 'multi' ? MULTIS : SINGLES, slotLabel: (bank, i) => labelOf(object, bank, i), name: nameOf(object),
    scanBank: async (api, bank, onName) => { const all = new Map((await askBank(api, object, bank)).map((x) => [x.slot, nameIn(x)])); for (let i = 0; i < (object === 'multi' ? MULTIS : SINGLES); i++) onName(i, all.get(i) ?? '(empty)'); },
    ...(object === 'single' ? { scanNote: (bank) => (bank > 2 ? 'Reads the whole bank. E and F need the memory expansion.' : 'Reads the whole bank: about 40 seconds for a full one.') } : {}),
    fetch: async (api, bank, i) => { const d = await ask(api, object, bank, i); state[object] = { bank, slot: i }; api.send(choose(object, bank, i, api.ctx)); await u.chosen?.(api, object); return d; },
    ...(u.chosen ? { play: async (api, bank, i) => { state[object] = { bank, slot: i }; api.send(choose(object, bank, i, api.ctx)); await u.chosen(api, object); } } : {}),
    recall: (bank, i, ctx) => { state[object] = { bank, slot: i }; return choose(object, bank, i, ctx); },
    store: (bank, i, ctx, d) => { state[object] = { bank, slot: i }; return [dump(object, bank, i, d, ctx), ...(u.chosen ? [] : choose(object, bank, i, ctx))]; },
    note: `Edit reads the ${object === 'multi' ? small(WORD) : object} and chooses it on the ${UNIT}; an edit there is lost unless written. ${LASTS}`,
  });
  const common = (object) => ({
    size: object === 'multi' ? MULTI : SINGLE, params: P[object], init: INIT[object], name: nameOf(object), setName: setName(object), cols: 3, receive: receive(object),
    match: (raw) => decode(raw)?.object === object,
    decode: (raw) => decode(raw).data,
    toSyx: (d, ctx) => dump(object, 0, object === 'multi' ? MULTIS - 1 : SINGLES - 1, d, ctx), // a file always names a slot: the last one
    fromSyx: (msgs) => { for (const m of msgs) for (const x of decodeAny(m) || []) if (x.object === object) return x.data; return null; },
    slots: slots(object, object === 'multi' ? `${WORD}s` : 'Singles'),
  });
  /** Every value to the single being played. No program change first: it closes EDIT, and the harmonics' levels would be ignored. */
  const playSingle = (d, ctx) => together(loadSingle(d, ctx));

  const step = (object, bank, label, extra) => ({
    label, entry: label, bytes: (ctx) => [requestBank(object, bank, ctx)], accept: (raw) => raw[3] === 0x21 && !!decodeBank(raw) && (object === 'multi' ? raw[6] === 0x20 : raw[6] === 0 && raw[7] === bank),
    expect: 1, timeout: object === 'multi' ? 8000 : 60000, retry: 1, seconds: object === 'multi' ? 2.3 : 34, ...extra,
  });
  const EXPANSION = { group: 'Banks E and F (memory expansion)', optional: true, silentOk: true, retry: 0 };

  const TICKS = [1, 8, 16, 24, 32, 40, 48, 56, 64], SPAN = [1, 16, 32, 48, 64, 80, 96, 112, 128];
  const bars = (s, what, at, letter, count = HARMONICS) => wide(drawHarmonics(s, { count, max: 127, ticks: count === BANDS ? SPAN : TICKS, level: (d, h) => d[kitAt(s) + at + h - 1], key: (h) => `s${s + 1}${letter}${h}`, first: (d) => (count === HARMONICS && d[kitAt(s) + 3] ? 65 : 1), label: `${what} of source ${s + 1}` }));
  const stageBars = (s) => wide(drawHarmonics(s, {
    count: HARMONICS, ticks: TICKS, first: (d) => (d[kitAt(s) + 3] ? 65 : 1), span: () => [0, STAGES[shown.value[s]][2]], level: (d, h) => { const [, i, top] = STAGES[shown.value[s]]; return d[envAt(s, h) + i] & (top === 63 ? 63 : 127); },
    key: (h) => `s${s + 1}x${h}${'abcdefgh'[STAGES[shown.value[s]][1]]}`, label: `Harmonic envelopes of source ${s + 1}`,
  }));
  const keyed = (ps, ...keys) => { const n = /^s\d/.exec(ps[0]?.key || '')?.[0]; return keys.map((k) => (typeof k === 'string' ? n + k : k)); };
  const ENV = { // the unit's envelopes: times are longer the higher, the harmonics' rates faster the higher
    'Pitch Envelope': { envelope: (ps) => ({ bipolar: true, start: keyed(ps, 'pstart')[0], times: keyed(ps, 'patk', 'pdcy'), levels: keyed(ps, 'patkl', 0), sustain: 1 }) },
    'DCF Envelope': { envelope: (ps) => ({ bipolar: true, times: keyed(ps, 'fatk', 'fd1', 'fd2', 'frel'), levels: keyed(ps, 1, 'fl1', 'fl2', 0), start: 0, sustain: 2 }) },
    'DCA Envelope': { envelope: (ps) => ({ times: keyed(ps, 'aatk', 'ad1', 'ad2', 'arel'), levels: keyed(ps, 1, 'al1', 'al2', 0), start: 0, sustain: 2 }) },
    'Formant Envelope': { envelope: (ps) => ({ bipolar: true, rates: keyed(ps, 'far', 'fr1', 'fr2', 'frr'), levels: keyed(ps, 'fal', 'fv1', 'fv2', 'frl'), start: 0, sustain: 2 }) },
  };
  const harmonicEnv = (s, h) => { const k = `s${s + 1}x${h}`; return { envelope: { rates: [`${k}a`, `${k}c`, `${k}e`, `${k}g`], levels: [`${k}b`, `${k}d`, `${k}f`, `${k}h`], start: 0, sustain: 2 } }; };

  // ------------------------------------------------------------------ the Wavetables page: the singles of A (and D), six sources each
  const WT = own.flatMap(([bank]) => range(0, SINGLES).flatMap((i) => range(0, SOURCES).map((s) => ({ bank, i, s }))));
  const wtTable = (d, s) => { if (!hasKit(d, s)) throw new Error(`S${s + 1} of ${nameOf('single')(d) || 'this single'} is no additive source: it has no harmonics.`); return { name: nameOf('single')(d), frameLength: CYCLE, frames: [toCycle(d, s)] }; };
  const wtInto = (d, s, x) => {
    if (!hasKit(d, s)) throw new Error(`S${s + 1} is no additive source of this single: set its Wave Type to ADD first.`);
    const out = Uint8Array.from(d);
    if (!fromCycle(out, s, x)) throw new Error('This wave is silent.');
    return out;
  };
  /** A single that holds only a wave: S1 additive. */
  const wtSingle = (x, s = 0) => { const d = initSingle(); d[51] = Math.max(2, s + 1); d[srcAt(s) + 28] = 4; d[srcAt(s) + 29] = 0; return wtInto(d, s, x); };

  return {
    coverage: 'Edits the K5000S\'s and K5000R\'s singles and multis: every value of every page, in the unit\'s own words, banks A, D, E and F, and their disk files. Changes are heard at once. System settings, the arpeggiator and the disk are used on the unit: it has no messages for them. Checked with the unit\'s own OS in an emulator.',
    sysex: { manufacturer: [0x40], deviceIdDefault: 0 },
    unitSetup: [
      { name: 'Exclusive (Receive)', value: 'ON', where: 'SYSTEM, F5 (MIDI), F8 (More)', need: 'everything this editor reads and sends.', required: true },
      { name: 'Unit CH', value: 'the device ID set here, plus 1', where: 'SYSTEM, F5 (MIDI)', need: 'everything this editor reads and sends.', required: true, more: 'Device ID 0 is channel 1.' },
      { name: 'Program (Receive)', value: 'ON', where: 'SYSTEM, F5 (MIDI), F8 (More)', need: 'choosing sounds from here.' },
      { name: 'EDIT', value: 'open', where: 'Press EDIT', when: 'while drawing harmonics', need: 'hearing changes to the soft and loud harmonics.', more: 'On its play page the K5000 ignores them; every other change is taken there too. Choosing another sound from here closes EDIT: press it again. Store needs no page.' },
      { name: 'Protect', value: 'OFF', where: 'SYSTEM, F6 (SYS)', need: 'storing into banks E and F.' },
    ],
    minGap: 0, // DIN MIDI only; the OS keeps up with messages at full speed (check_k5000.mjs)
    speedTest: { read: { probe: { label: 'ID request', bytes: machineId, match: (raw) => isK5000(raw) && raw[3] === 0x61 } } },
    recognise: (raw) => decodeAny(raw) !== null && !(raw[3] === 0x21 && !decodeBank(raw).length),
    isOwn: (raw) => isK5000(raw) && raw.length > 5,
    isRequest: (raw) => isK5000(raw) && (raw[3] <= 0x01 || raw[3] === 0x60),
    simulate: () => simulator(),
    describe: (raw) => {
      const more = isK5000(raw) && raw.length > 14 && raw[3] === 0x10 ? splitMessages(raw).length : 1;
      if (more > 1) return `${more} parameter changes`;
      if (!isK5000(raw)) return null;
      const d = decode(raw), s = statusOf(raw);
      if (d) return `${UNIT} ${small(itemLabel(d))} "${nameIn(d)}"`;
      if (s) return `${UNIT}: ${{ 0x40: 'done', 0x41: 'refused', 0x42: 'protected', 0x43: 'no place' }[s]}`;
      if (raw[3] === 0x21) { const all = decodeBank(raw); return all ? `${UNIT} ${raw[6] === 0x20 ? `${word}s` : raw[6] ? 'instruments' : `bank ${letterOf(raw[7])}`}, ${all.length} sounds` : `${UNIT} bank, damaged`; }
      return { 0x00: `${UNIT} request`, 0x01: `${UNIT} bank request`, 0x10: `${UNIT} parameter`, 0x20: `${UNIT} sound, damaged`, 0x60: `${UNIT} ID request`, 0x61: `${UNIT} ID${{ 1: ' (K5000W)', 2: ' (K5000S)', 3: ' (K5000R)' }[raw[6]] || ''}` }[raw[3]] || `${UNIT} message ${raw[3].toString(16)}`;
    },
    libraryItems: (msgs, ctx) => msgs.flatMap((m, i) => {
      const all = decodeAny(m);
      if (!all) return [{ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] }];
      return all.map((x) => ({ key: `${i}:${x.slot}`, label: itemLabel(x), name: nameIn(x), object: x.object, data: x.data, msgs: [dump(x.object, x.bank, x.slot, x.data, ctx)] }));
    }),
    sendQuestion: (msgs) => { // every dump goes to the memory
      const all = [...new Set(msgs.flatMap((m) => decodeAny(m) || []).map((x) => small(itemLabel(x))))];
      return all.length ? { title: 'Overwrite the unit\'s memory', text: `This replaces ${all.length > 6 ? `${all.slice(0, 5).join(', ')} and ${all.length - 5} more` : all.join(', ')} in the ${UNIT}. ${LASTS}`, ok: 'Replace' } : null;
    },
    fullDump: [...own.map(([bank, l]) => step('single', bank, `Bank ${l}`)), step('multi', 0, `${WORD}s`), step('single', 3, 'Bank E', EXPANSION), step('single', 4, 'Bank F', EXPANSION)],
    requests: [{ label: 'Machine ID', bytes: machineId }],
    files: FILES,
    readFile: (name, bytes) => {
      if (!u.extensions.some((x) => String(name?.name ?? name ?? '').toLowerCase().endsWith(`.${x}`))) return null;
      return u.readDisk(bytes)?.map((x) => ({ object: x.object, data: x.data, name: nameIn(x), label: x.slot === null ? 'Single' : x.object === 'single' ? `Single ${x.slot + 1}` : itemLabel({ bank: 0, ...x }) })) ?? null;
    },
    wavetables: {
      page: 'Wavetables', frameLength: CYCLE, frames: 1, depth: 8, names: null,
      note: 'One cycle becomes the 64 harmonics of a stored single\'s additive source, soft and loud alike. No phases are kept: the shape can look different and sound the same.',
      help: `Draw, generate or import a wave here, then send it to an additive source of a single in ${ownText}. Everything else in the single stays: it is read first.`,
      slots: WT.map(({ bank, i, s }, id) => ({ id, label: `${labelOf('single', bank, i)} S${s + 1}` })),
      toDevice: (table, { slot = 0, ctx } = {}) => { const { bank, i, s } = WT[slot]; return dump('single', bank, i, wtSingle(table.frames[0], s), ctx); },
      fromDevice: (raw, { slot = 0 } = {}) => { const x = decode(raw); return x?.object === 'single' && hasKit(x.data, WT[slot].s) ? wtTable(x.data, WT[slot].s) : null; },
      async read(g, slot = 0) {
        const { objectApi } = await import('../generic/objects.js');
        const { bank, i, s } = WT[slot];
        return wtTable(await ask(objectApi(g, null), 'single', bank, i), s);
      },
      async send(g, table, slot = 0) { // only this source's harmonics change: the single is read first, and nothing is sent when that fails
        const { objectApi, sendOut } = await import('../generic/objects.js');
        const { bank, i, s } = WT[slot], d = wtInto(await ask(objectApi(g, null), 'single', bank, i), s, table.frames[0]);
        sendOut(g, [dump('single', bank, i, d, g.ctx), ...(u.chosen ? [] : choose('single', bank, i, g.ctx))]);
        state.single = { bank, slot: i };
      },
      files: [{
        ext: '.syx', label: `${UNIT} single (SysEx)`,
        read(buf) {
          const b = new Uint8Array(buf), out = [];
          for (let i = b.indexOf(0xf0); i >= 0; i = b.indexOf(0xf0, i + 1)) { const e = b.indexOf(0xf7, i); if (e < 0) break; for (const x of decodeAny(b.subarray(i, e + 1)) || []) if (x.object === 'single') for (let s = 0; s < SOURCES; s++) if (hasKit(x.data, s)) out.push({ ...wtTable(x.data, s), name: `${nameIn(x)} S${s + 1}` }); }
          if (!out.length) throw new Error(`No ${UNIT} single with an additive source in this file.`);
          return out;
        },
        write: (table, { slot = 0 } = {}) => { const { bank, i, s } = WT[slot]; return Uint8Array.from(dump('single', bank, i, wtSingle(table.frames[0], s))); },
      }],
    },
    objects: [
      {
        key: 'single', page: 'Single', icon: '◆', label: 'Single', ...common('single'),
        sections: [{ key: 'common', label: 'Common' }, { key: 'fx', label: 'Effects' }, ...range(1, SOURCES).flatMap((n) => [{ key: `s${n}`, label: `S${n}` }, { key: `h${n}`, label: `S${n} harmonics` }, { key: `f${n}`, label: `S${n} formant` }, { key: `e${n}`, label: `S${n} envelopes` }])],
        groupInfo: {
          ...ENV, GEQ: { envelope: false }, Morf: { wide: true, envelope: false }, LFO: { envelope: false }, 'DCA Modulation': { envelope: false }, 'DCF Modulation': { envelope: false },
          ...each((s) => [
            [`S${s + 1} soft`, bars(s, 'Soft harmonics', SOFT, 'l')], [`S${s + 1} loud`, bars(s, 'Loud harmonics', LOUD, 'm')], [`S${s + 1} bands`, bars(s, 'Formant bands', FORMANT, 'b', BANDS)], [`S${s + 1} envelopes`, stageBars(s)],
            ...range(1, HARMONICS).map((h) => [`S${s + 1} harmonic ${h}`, harmonicEnv(s, h)]),
          ]),
        },
        sendParam,
        nameField: { ...NAME, get: nameOf('single'), set: setName('single'), send: (d, ctx, before) => together(nameMessages(d, ctx, before)) },
        sendAll: { label: `Send to ${UNIT}`, title: `Play it on the ${UNIT} without storing it: 2 to 30 seconds, by its additive sources. Choose a single and open EDIT on it first, or ${u.playPage ? 'some values' : 'the soft and loud harmonics'} are ignored`, build: playSingle },
        note: `Choose a single below to edit it: the ${UNIT} cannot send the sound being played. Changes are heard at once${u.playPage ? '' : '; for the soft and loud harmonics, press EDIT on the unit after choosing'}. Store keeps them.`,
        actions: [{ label: 'Init', title: 'The unit\'s own empty single with its two sources on, into the editor. Send plays it', run: async (api) => { api.setData(initSingle()); } }],
        toCommon: TR.singleToCommon, fromCommon: TR.singleFromCommon,
      },
      {
        key: 'multi', page: WORD, icon: '▤', label: WORD, ...common('multi'), namesFrom: ['single'],
        sections: [{ key: 'common', label: WORD }, { key: 'fx', label: 'Effects' }, ...range(1, SECTIONS).map((n) => ({ key: `p${n}`, label: `Section ${n}` }))],
        groupInfo: { GEQ: { envelope: false } },
        sendParam: (p, v, d, ctx) => together(multiMessages(p, v, d, ctx)),
        nameField: { ...NAME, get: nameOf('multi'), set: setName('multi'), send: (d, ctx, before) => together(range(39, 8).filter((o) => !before || before[o] !== d[o]).flatMap((o) => multiByte(d, o, ctx))) },
        sendAll: { label: `Send to ${UNIT}`, title: `Play it on the ${UNIT} without storing it. Choose a ${word} on it first${u.channels === false ? '' : '; the sections\' channels follow only with Store'}`, build: (d, ctx) => together(loadMulti(d, ctx)) },
        ...(u.channels === false ? {} : { multi: {
          page: 'MIDI channels', label: 'Sections', count: SECTIONS, section: (n) => `p${n + 1}`, partLabel: (n) => `Section ${n + 1}`,
          columns: [
            { label: 'Section', params: ['Section'], role: 'on' }, { label: 'Single', params: ['Single'], role: 'patch' }, { label: 'Sec Ch', params: ['Sec Ch'], role: 'channel' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] },
            { label: 'Zone', params: ['Zone LO', 'Zone HI'] }, { label: 'Velo SW', params: ['Velo SW', 'Value'] }, { label: 'Transpose', params: ['Transpose'] }, { label: 'Fine', params: ['Fine'] }, { label: 'Effect Path', params: ['Effect Path'] },
          ],
          note: 'Each section plays its single on its own channel. A changed channel is heard after Store on the Multi page, everything else at once.',
        } }),
        note: `Choose a ${word} below to edit it: the ${UNIT} cannot send the one being played. Changes are heard at once${u.channels === false ? '' : ', a section\'s channel after Store'}. Store keeps them.`,
        actions: [{ label: 'Init', title: `Four sections with single A001${u.channels === false ? '' : ' on channels 1 to 4'}, into the editor`, run: async (api) => { api.setData(INIT.multi()); } }],
        toCommon: TR.multiToCommon, fromCommon: TR.multiFromCommon,
      },
    ],
  };
}
export default k5000Definition(SR);
export { SINGLE, MULTI, pack, unpack, applyParam, applyMulti, isK5000, packMulti, head, byteMessages, plural, NAME, wide };
