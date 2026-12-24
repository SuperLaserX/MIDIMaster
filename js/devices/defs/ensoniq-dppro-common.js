// Ensoniq DP Pro: its SysEx messages, preset and system layout, and the tables of ensoniq-dppro-fw.js as the editor takes
// them. From its OS v1.10, checked in the emulator (tools/ensoniq/dppro/check_editor.mjs).
//
//   header F0 0F 41 00 dd (dd = the MIDI Device ID, 7F: any unit), then the message type
//   10 b n request preset (banks 0, 1 RAM, 2 ROM: 128 each; 3 ROM: 6 templates), 11 b a bank, 12 both RAM banks, 13 system
//   20 b n 00, 21 b 00, 22 00, 23 00: the dumps: data bytes as two nybbles (high first), then the 7-bit sum of the data
//      bytes, F7. A preset goes to a RAM bank only; it is stored, not loaded
//   02 ee the answer to a dump: 00 stored, 04 too long, 05 checksum, 06 busy
// The DP Pro has no message for one parameter: an edit reaches its sound by a preset written into the RAM and a program
// change (bank select controller 32, then the number) that loads it.

import { TABLES, PARAMS, MIXERS, ALGS, TEXTS, SYS, ROM_NAMES, SYSTEM_INIT } from './ensoniq-dppro-fw.js';

export { TABLES, PARAMS, MIXERS, ALGS, TEXTS, SYS };
export const SIZE = 340;
export const SYS_SIZE = 992;
export const NAME = 19;
export const LETTERS = ['A', 'B'];
/** Preset bytes. */
export const P = { name: 0, bank: 0x13, number: 0x14, routing: 0x15, fx: 0x16, app: 0x18, lfo: [0x1a, 0x1c], alg: [0x1e, 0x21], block: [0x24, 0xbc] };
/** Bytes of an algorithm block (152 bytes). */
export const K = { mixer: 0, alg: 0x0a, algSize: 0x58, tweak: 0x62, knob: 0x6a, knobName: 0x6b, mod: 0x78, size: 0x98 };
export const KNOB_NAME = 13;
/** Preset banks: [number, label, presets, writable]. */
export const BANKS = [[0, 'RAM 0', 128, true], [1, 'RAM 1', 128, true], [2, 'ROM', 128, false], [3, 'ROM templates', 6, false]];
/** A preset number as the unit's messages show it: bank and three figures ("0005", "2017"). */
export const presetNo = (bank, n) => `${bank}${String(n).padStart(3, '0')}`;
/** Preset index (program map, finder groups, songs): RAM 0 0-127, RAM 1 128-255, ROM 256-383, templates 384-389. */
export const PRESET_COUNT = 390;
export const indexOf = (bank, n) => 128 * bank + n;
export const ofIndex = (i) => [i >> 7, i & 127];
/** System dump bytes: words at twice their index, then these lists. */
export const S = { deviceId: 8, channel: 9, acceptMidi: 12, acceptSysex: 13, acceptProgram: 78, programs: 22, protect: 64, ftsw: [42, 43], cntlr: 48, finder: 0xd8, map: 0x1a0, songs: 0x2a0 };
export const SONG = { count: 10, size: 32, steps: 10, name: 11, step: 0x0c };
export const FINDER = { groups: 10, places: 10 };
export const word = (d, i) => (d[2 * i] << 8) | d[2 * i + 1];
export const setWord = (d, i, v) => { d[2 * i] = (v >> 8) & 0xff; d[2 * i + 1] = v & 0xff; };
const s16 = (d, o) => (((d[o] << 8) | d[o + 1]) << 16) >> 16;
const put16 = (d, o, v) => { d[o] = (v >> 8) & 0xff; d[o + 1] = v & 0xff; };
const trunc = Math.trunc;

// ------------------------------------------------------------------ value texts
/** The text of value v in a table of runs: [first value, text] or [first value, prefix, first number, step, decimals,
 *  plus, suffix]. */
export function unfold(table, v) {
  let r = table[0];
  for (const x of table) { if (x[0] > v) break; r = x; }
  if (r.length === 2) return r[1];
  const n = r[2] + r[3] * (v - r[0]);
  const s = String(Math.abs(n)).padStart(r[4] + 1, '0');
  return `${r[1]}${n < 0 ? '-' : r[5] ? '+' : ''}${r[4] ? `${s.slice(0, -r[4])}.${s.slice(-r[4])}` : s}${r[6]}`;
}
export const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** Parameter i of the firmware's list. */
export const par = (i) => { const [name, min, max, word16, tempo, table, absolute] = PARAMS[i]; return { i, name: tidy(name), min, max, word: !!word16, tempo: !!tempo, table, absolute: !!absolute }; };
export const valueText = (p, v) => tidy(unfold(TABLES[p.table], v));
/** A named parameter with more than one value (the others are kept, not shown). */
export const shown = (p) => p.table >= 0 && p.max > p.min;
const FACTOR = { hz: 1, khz: 1000, us: 1e-6, ms: 1e-3, sec: 1, s: 1 };
const number = (t) => {
  const m = /^([+-]?\d+(?:\.\d+)?|[+-]?\.\d+)\s*([a-z%/]*)/i.exec(String(t).trim());
  return m ? { n: parseFloat(m[1]), unit: m[2].toLowerCase() } : null;
};
/** The value whose text is nearest to a typed one ("250ms", "1.2 kHz", "Off"), or null. A number without a unit takes the
 *  unit the values around `now` show. */
export function parseValue(p, text, now = p.min) {
  const flat = (s) => String(s).toLowerCase().replace(/\s+/g, '').replace(/^\+/, '');
  const want = flat(text);
  const typed = number(text);
  let best = null, bestD = Infinity;
  const here = number(valueText(p, now));
  const scale = (x) => x.n * (FACTOR[x.unit] ?? 1);
  const t = typed && (typed.unit || !here ? scale(typed) : scale({ n: typed.n, unit: here.unit }));
  for (let v = p.min; v <= p.max; v++) {
    const s = valueText(p, v);
    if (flat(s) === want) return v;
    if (!typed || /[/:]/.test(s)) continue;
    const x = number(s);
    if (!x) continue;
    if (typed.unit in FACTOR !== x.unit in FACTOR && typed.unit) continue;
    const e = Math.abs(scale(x) - t);
    if (e < bestD) { best = v; bestD = e; }
  }
  return best;
}

// ------------------------------------------------------------------ bytes
export const unb64 = (s) => {
  const bin = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary');
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const romNames = ROM_NAMES.map((x) => x.split('|'));
/** The name of ROM preset n of bank 2 or 3. */
export const romName = (bank, n) => romNames[bank - 2][n];
/** The demo unit's ROM preset n of bank 2 or 3, as a unit dumps it: made-up settings under the ROM's name (the emulator
 *  check puts the ROM's here). The editor itself reads ROM presets from the unit. */
export const demoRom = { of: demoPreset };
export const factory = (bank, n) => demoRom.of(bank, n);
function demoPreset(bank, n) {
  const d = emptyPreset(), i = 128 * (bank - 2) + n;
  setName(d, romName(bank, n));
  loadAlgorithm(d, 0, i % ALGS.length, 0); loadAlgorithm(d, 1, (i * 5 + 3) % ALGS.length, 0);
  d[P.routing] = i % 6;
  d[P.bank] = bank; d[P.number] = n;
  return finished(d);
}
export const initSystem = () => unb64(SYSTEM_INIT);
const readText = (d, o, n) => Array.from(d.subarray(o, o + n), (c) => (c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : ' ')).join('');
const writeText = (d, o, n, text) => { const t = [...String(text ?? '')].filter((c) => c >= ' ' && c <= '~'); for (let i = 0; i < n; i++) d[o + i] = i < t.length ? t[i].charCodeAt(0) : 0x20; return d; };
/** The characters of its name pages (20h-7Eh). */
export const NAME_CHARS = Array.from({ length: 0x5f }, (_, i) => String.fromCharCode(0x20 + i)).join('');
export const presetName = (d) => readText(d, P.name, NAME).replace(/\s+$/, '');
export const setName = (d, text) => writeText(d, P.name, NAME, text);
export const knobName = (d, side) => readText(d, P.block[side] + K.knobName, KNOB_NAME).trimEnd();
export const setKnobName = (d, side, text) => writeText(d, P.block[side] + K.knobName, KNOB_NAME, text);
/** Song names (11 characters; the twelfth byte ends them). */
export const songName = (d, s) => readText(d, S.songs + SONG.size * s, SONG.name).trimEnd();
export const setSongName = (d, s, text) => writeText(d, S.songs + SONG.size * s, SONG.name, text);
/** A new preset: No Effect in both, the inputs at 0 dB in series, both mixes full wet. */
export function emptyPreset() {
  const d = new Uint8Array(SIZE);
  d[P.fx] = 0x80; d[P.lfo[0]] = d[P.lfo[1]] = 0x1e;
  for (const s of [0, 1]) d.set([0xc6, 0x64, 0xc6, 0x64, s ? 0xc6 : 0, 0x64, 0xc6, 0x64], P.block[s] + K.mixer);
  setName(d, 'New preset');
  loadAlgorithm(d, 0, 0, 0); loadAlgorithm(d, 1, 0, 0);
  return d;
}
/** Valid: the mark bit of the first category word. Program changes load only such presets. */
export const isValid = (d) => !!(d[P.fx] & 0x80);

// ------------------------------------------------------------------ algorithms
const byId = new Map(ALGS.map((a, i) => [`${a.id[0]}:${a.id[1]}`, i]));
/** The algorithm (index into ALGS) side s of a preset runs; -1 when this OS has none with its number. */
export const algOf = (d, s) => byId.get(`${d[P.alg[s]]}:${d[P.alg[s] + 1]}`) ?? -1;
export const algName = (a) => tidy(ALGS[a]?.name ?? 'Unknown algorithm');
/** Where parameter k of algorithm a's page list lives in side s of a preset. */
export const algAt = (s, a, k) => P.block[s] + K.alg + ALGS[a].list[k][2];
const UNDEFINED = (() => { const u = new Uint8Array(46); u[0] = 0x40; [...'Undefined'].forEach((c, i) => { u[1 + i] = c.charCodeAt(0); }); for (let m = 0; m < 4; m++) u.set([0x40, 0, 0, 0x7f, 0, 0, 0, 0], 14 + 8 * m); return u; })();
/** The knob name and the modulators of variation v of algorithm a (46 bytes), as the unit loads them. */
function variationKnob(a, v) {
  const b = ALGS[a].vars[v]?.[2];
  const u = b ? unb64(b) : UNDEFINED.slice();
  for (let m = 0; m < 4; m++) { const o = 14 + 8 * m; if (!u[o + 1]) u[o] = (u[o] & 0x0f) | 0x40; }
  return u;
}
/** Algorithm a with its factory variation v into side s, as the unit does it: the data cleared and filled from the
 *  variation, the tweak list, the knob and the modulators; the mixer kept. */
/** The settings of variation v of algorithm a, as the unit loads them: a value below its parameter's range is raised to
 *  it (one factory setting is: Mod 4 Rate of Expert Reverb's third variation). */
function variationData(a, v) {
  const y = Uint8Array.from(unb64(ALGS[a].vars[v][1]));
  for (const [i, , off] of ALGS[a].list) { const p = par(i); if (p.word && ((y[off] << 8) | y[off + 1]) < p.min) { y[off] = p.min >> 8; y[off + 1] = p.min & 0xff; } }
  return y;
}
export function loadAlgorithm(d, s, a, v = 0) {
  const A = ALGS[a], base = P.block[s];
  d[P.alg[s]] = A.id[0]; d[P.alg[s] + 1] = A.id[1]; d[P.alg[s] + 2] = 0xff;
  d.fill(0, base + K.alg, base + K.alg + K.algSize);
  if (A.size && A.vars[v]) d.set(variationData(a, v), base + K.alg);
  d.set(A.tweak, base + K.tweak);
  d.set(variationKnob(a, v), base + K.knob);
  return d;
}
/** The factory variation whose settings side s holds now, or -1. */
export function variationOf(d, s) {
  const a = algOf(d, s);
  if (a < 0) return -1;
  const base = P.block[s], A = ALGS[a];
  return A.vars.findIndex((_x, v) => {
    const y = variationData(a, v);
    for (let i = 0; i < A.size; i++) if (d[base + K.alg + i] !== y[i]) return false;
    const k = variationKnob(a, v);
    for (let i = 0; i < 46; i++) if (d[base + K.knob + i] !== k[i]) return false;
    return A.tweak.every((t, i) => d[base + K.tweak + i] === t);
  });
}
/** Algorithm, settings, tweak list, knob and modulators of side `from` copied to side `to`, or both swapped, as the
 *  routing page does it (14A56): the mixers stay, and a modulator moved by one side's Tweak knob takes the DP controller
 *  that has the other side's. cntlr: the 16 DP controllers' assignments (1 Tweak knob 1, 2 Tweak knob 2). */
export function copySide(d, from, to, cntlr = [1, 2], swap = false) {
  const take = (s) => ({ id: d.slice(P.alg[s], P.alg[s] + 3), block: d.slice(P.block[s] + K.alg, P.block[s] + K.size) });
  const give = (x, s, was) => {
    d.set(x.id, P.alg[s]); d.set(x.block, P.block[s] + K.alg);
    for (let m = 0; m < MODS; m++) {
      const o = modAt(s, m), c = cntlr[d[o] & 0x0f] ?? 0;
      const n = swap ? { 1: 2, 2: 1 }[c] : c === was + 1 ? s + 1 : 0;
      const k = n ? cntlr.indexOf(n) : -1;
      if (k >= 0) d[o] = (d[o] & 0xf0) | k;
    }
  };
  const a = take(from), b = take(to);
  give(a, to, from);
  if (swap) give(b, from, to);
}
/** A preset ready for the unit: marked as valid, no factory variation named, and Reverb set in the Finder's effect types
 *  when one of its kinds (Room, Hall, Plate, Non-Lin) is, as Save does. */
export function finished(d) {
  const o = Uint8Array.from(d.subarray(0, SIZE));
  o[P.fx] |= 0x80;
  if (o[P.fx + 1] & 0x1e) o[P.fx + 1] |= 1;
  for (const s of [0, 1]) o[P.alg[s] + 2] = 0xff;
  for (let i = 0; i < NAME; i++) if (o[i] < 0x20 || o[i] > 0x7e) o[i] = 0x20;
  return o;
}
/** What an unused RAM preset holds: "Undefined <bank>:<number>" and no algorithm data. */
export function undefinedPreset(bank, n) {
  const d = new Uint8Array(SIZE);
  d.set([...`Undefined ${bank}:${n}`].map((c) => c.charCodeAt(0))); // zeros after it
  d[P.bank] = bank; d[P.number] = n;
  return d;
}

// ------------------------------------------------------------------ which parameters the unit shows
// a triple of LFO parameters after the shape (1A25A): pulse width, the two sample & hold numbers
const SHAPE_NO = { '7:0': 7, '8:0': 7, '6:0': 11, '2:1': 10, '4:4': 10 };
/** Whether the unit shows parameter `no` of algorithm a now: at(no) gives a parameter's value. */
export function algShown(a, no, at) {
  const id = ALGS[a].id.join(':');
  const shape = SHAPE_NO[id];
  if (shape !== undefined && no > shape && no <= shape + 3) return no === shape + 1 ? at(shape) === 7 : at(shape) === 11;
  if (id === '3:1' && no === 9) return at(8) > 2;
  if (id === '3:1' && no === 12) return at(11) > 2;
  return true;
}
/** Whether the mixer of side s shows parameter k with this routing (130FA; both inputs counted as used). */
export function mixShown(s, k, routing) {
  if (k > 5) return true;
  if (k & 1 && routing >= 4) return false; // 2-Mono: no balances
  const fromOther = k > 3;
  return s ? (routing <= 1 ? fromOther : !fromOther) : !fromOther || routing === 1;
}
const blockValue = (d, s, a) => (no) => {
  const e = ALGS[a].list.find((x) => x[1] === no);
  if (!e) return 0;
  const o = P.block[s] + K.alg + e[2];
  return PARAMS[e[0]][3] ? (d[o] << 8) | d[o + 1] : d[o];
};
export const algShownIn = (d, s, a, no) => algShown(a, no, blockValue(d, s, a));

// ------------------------------------------------------------------ modulators
export const MODS = 4;
export const modAt = (s, m) => P.block[s] + K.mod + 8 * m;
/** Destination n (as stored, without the method bit) of side s of a preset: its parameter and its place, or null. */
export function destOf(d, s, n) {
  if (!n) return null;
  if (n < 0x14) {
    const e = MIXERS[s].list[n - 1];
    return e ? { p: par(e[0]), o: P.block[s] + e[2], mixer: n - 1 } : null;
  }
  const a = algOf(d, s), k = n - 0x14;
  if (a < 0 || k >= ALGS[a].mods) return null;
  const e = ALGS[a].list[k];
  return { p: par(e[0]), o: algAt(s, a, k), no: e[1] };
}
export const destNumber = (d, s, m) => d[modAt(s, m) + 1] & 0x7f;
/** The values a modulator moves a parameter through: not the tempo ones. */
export const modRange = (p) => ({ min: p.tempo ? Math.max(20, p.min) : p.min, max: p.max });
const readAt = (d, x) => (x.p.word ? (d[x.o] << 8) | d[x.o + 1] : d[x.o]);
/** Whether a parameter stands on one of its tempo values: the unit shows [Tempo] for the amounts and does not move it. */
export const onTempo = (d, x) => !!x.p.tempo && readAt(d, x) < 20;
/** Destination n for modulator m, with the start settings the unit gives it: a tenth of the range around the present
 *  value. A few parameters are moved by the Absolute method only. */
export function setDest(d, s, m, n) {
  const o = modAt(s, m), x = destOf(d, s, n);
  if (!x) { d[o + 1] = 0; return; }
  const { min, max } = modRange(x.p);
  const now = readAt(d, x);
  const step = max > min ? Math.max(1, trunc((max - min) / 10)) : 0;
  d[o + 1] = n | (x.p.absolute ? 0x80 : 0);
  if (x.p.absolute) { put16(d, o + 4, Math.max(min, now - step)); put16(d, o + 6, Math.min(max, now + step)); }
  else { put16(d, o + 4, now); put16(d, o + 6, step); }
}
export const isAbsolute = (d, s, m) => !!(d[modAt(s, m) + 1] & 0x80);
/** The other method, the amounts carried over as the unit does. */
export function setMethod(d, s, m, absolute) {
  const o = modAt(s, m), x = destOf(d, s, destNumber(d, s, m));
  if (!x || absolute === isAbsolute(d, s, m) || (!absolute && x.p.absolute)) return;
  const { min, max } = modRange(x.p);
  const a = s16(d, o + 4), b = s16(d, o + 6);
  if (absolute) {
    let hi = a + b, lo = a - b;
    if (hi < lo) { if (hi < min) hi = min; if (lo > max) lo = max; } else { if (lo < min) lo = min; if (hi > max) hi = max; }
    put16(d, o + 4, lo); put16(d, o + 6, hi);
    d[o + 1] |= 0x80;
  } else {
    const sum = a + b + 1, mid = sum < 0 ? -(-sum >> 1) : sum >> 1;
    put16(d, o + 4, mid); put16(d, o + 6, b - a === 1 || b - a === -1 ? b - a : b - mid);
    d[o + 1] &= 0x7f;
  }
}
/** The Additive range of a parameter as its page steps it: {steps} from -100% to +100%, value <-> step, the text. */
export function additive(p) {
  const { min, max } = modRange(p), R = max - min, N = Math.min(2 * R, 200);
  return {
    steps: N,
    step: (w) => trunc((R + (w + R) * N) / (2 * R)),
    value: (u) => trunc((trunc(N / 2) + u * 2 * R) / N) - R,
    text: (u) => { const x = trunc((trunc(N / 2) + u * 200) / N) - 100; return `${x}%`; },
  };
}
export const amounts = (d, s, m) => { const o = modAt(s, m); return [s16(d, o + 4), s16(d, o + 6)]; };
export const setAmount = (d, s, m, k, v) => put16(d, modAt(s, m) + 4 + 2 * k, v);

// ------------------------------------------------------------------ messages
const head = (dev, type) => [0xf0, 0x0f, 0x41, 0x00, dev & 0x7f, type];
const nyb = (bytes) => { const o = []; for (const x of bytes) o.push((x >> 4) & 15, x & 15); return o; };
const unnyb = (a) => { const o = new Uint8Array(a.length >> 1); for (let i = 0; i < o.length; i++) o[i] = ((a[2 * i] & 15) << 4) | (a[2 * i + 1] & 15); return o; };
/** The checksum: the 7-bit sum of the data bytes (not of their nybbles). */
export const checksum = (d) => { let s = 0; for (const x of d) s += x; return s & 0x7f; };
const dump = (h, d) => [...h, ...nyb(d), checksum(d), 0xf7];
export const requestPreset = (dev, bank, n) => [...head(dev, 0x10), bank, n, 0xf7];
export const requestBank = (dev, bank) => [...head(dev, 0x11), bank, 0xf7];
export const requestSystem = (dev) => [...head(dev, 0x13), 0xf7];
export const presetDump = (dev, bank, n, d) => dump([...head(dev, 0x20), bank, n, 0], d.subarray(0, SIZE));
export const bankDump = (dev, bank, d) => dump([...head(dev, 0x21), bank, 0], d);
/** System settings as they are sent: the unit takes the analog input's clock from a second word, so it follows the first. */
export function systemOut(d) { const y = Uint8Array.from(d); if (!word(y, 0) && word(y, 1) > 2) setWord(y, 2, word(y, 1)); return y; }
export const systemDump = (dev, d) => dump([...head(dev, 0x23), 0], d.subarray(0, SYS_SIZE));
export const ERRORS = { 0: 'stored', 2: 'message not understood', 4: 'too long', 5: 'checksum error', 6: 'busy, not stored' };

/** A DP Pro message as {kind, dev, ...}, or null. Dumps with a wrong checksum or length are null. */
export function parse(raw) {
  const b = raw instanceof Uint8Array ? raw : Uint8Array.from(raw || []);
  if (b.length < 7 || b[0] !== 0xf0 || b[1] !== 0x0f || b[2] !== 0x41 || b[3] !== 0 || b[b.length - 1] !== 0xf7) return null;
  const dev = b[4], type = b[5];
  const data = (at) => { const y = b.subarray(at, b.length - 2); if (y.length & 1) return null; const d = unnyb(y); return checksum(d) === b[b.length - 2] ? d : null; };
  switch (type) {
    case 0x02: return { kind: 'answer', dev, code: b[6] };
    case 0x10: return b.length === 9 ? { kind: 'request', what: 'preset', dev, bank: b[6], n: b[7] } : null;
    case 0x11: return b.length === 8 ? { kind: 'request', what: 'bank', dev, bank: b[6] } : null;
    case 0x12: return { kind: 'request', what: 'all', dev };
    case 0x13: return { kind: 'request', what: 'system', dev };
    case 0x20: { const d = data(9); return d?.length === SIZE ? { kind: 'preset', dev, bank: b[6], n: b[7], data: d } : null; }
    case 0x21: { const d = data(8); return d && d.length === SIZE * (BANKS[b[6]]?.[2] ?? 0) ? { kind: 'bank', dev, bank: b[6], data: d } : null; }
    case 0x22: { const d = data(7); return d?.length === SIZE * 256 ? { kind: 'all', dev, data: d } : null; }
    case 0x23: { const d = data(7); return d?.length === SYS_SIZE ? { kind: 'system', dev, data: d } : null; }
    default: return null;
  }
}
