// The objects of the Kurzweil PC4, K2700 and K2088 as the editor keeps them: the PC3's (kurzweil-vast-model.js) with longer programs,
// multis (setups) and chains. Read from OS 4.53 (docs/devices/kurzweil-pc4.md); tests/kurzweil-pc4-emu.test.js puts what this file writes
// into the unit's own OS.
//
// A program object is HEAD, then E5h bytes of common settings (KB3 among them) and 32 layers of 13Eh as on the PC3, then parts at fixed
// places (Q below): arpeggiator, pads, extra settings, pad notes, the CC sequencer, one FM instance for each layer, the entry values and
// the list of what each controller does. In the unit's own form these follow the layers without gaps (a 0 ends the
// layers when there are fewer than 32), and only FM layers have an instance.

import { vastModel } from './kurzweil-vast-model.js';
import { HEAD, put16 } from './kurzweil-k2500-model.js';

const LAYERS = 32, TAIL = 0xe5 + LAYERS * 0x13e;
/** Patterns of an arpeggiator: 6 bytes (0, 1, 1 when it is there, what it is, two of length) and up to 48 steps. */
export const LIST = 6 + 48;
export const A = { FIXED: 0x2e, LISTS: 0x2e, COUNT: 0x2e + 4 * LIST, SIZE: 0x2e + 4 * LIST + 4 };
/** A CC sequencer preset: 13 numbers of 4 bytes, then four sequences of 11 numbers and up to 64 values. */
export const CC = { HEAD: 0x34, SEQ: 0x2c, STEPS: 64, SEQS: 4, SIZE: 0x34 + 4 * (0x2c + 64 * 4) };
export const FM = 0x4c0, PAD_NOTES = 0x128;
const q = {}; let at = TAIL;
for (const [k, n] of [['ARP', A.SIZE], ['PADS', 0x16], ['EXTRA', 0x38], ['NOTES', PAD_NOTES], ['CC', CC.SIZE], ['FM', LAYERS * FM], ['VPS', 2 + 4 * 64], ['INFO', 0]]) { q[k] = at; at += n; }
/** Where the parts of a program sit in the editor's object, counted from HEAD. */
export const Q = q;
const P = { COMMON: 0xe5, KB3: 0x89, KB3_SIZE: 92, LAYER: 0x13e, LAYERS, COUNT: 0x28, FLAGS: 0x29, ARP: Q.ARP, ARP_SIZE: A.SIZE, INFO: Q.INFO, INFO_MAX: 2048, USER_IDS: 0x2000 };
const r16 = (b, i) => b[i] << 8 | b[i + 1], r32 = (b, i) => b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3];
const put32 = (d, a, v) => { d[a] = v >> 24 & 255; d[a + 1] = v >> 16 & 255; d[a + 2] = v >> 8 & 255; d[a + 3] = v & 255; };
export { r16, r32, put32 };

// ------------------------------------------------------------------ parts with a length of their own
/** An arpeggiator at i of b into d at a; the index after it, or -1. */
export function readArp(b, i, d, a) {
  if (r16(b, i) !== 2 || i + 0x4a > b.length) return -1;
  d.set(b.subarray(i, i + A.FIXED), a); i += A.FIXED;
  for (let k = 0; k < 4; k++) {
    if (k === 3) { d.set(b.subarray(i, i + 4), a + A.COUNT); i += 4; }
    const n = b[i + 2] === 1 ? r16(b, i + 4) : 0, to = a + A.LISTS + k * LIST;
    if (n > 48 || i + 6 + n > b.length) return -1;
    d.set(b.subarray(i, i + 6 + n), to); i += 6 + n;
  }
  return i;
}
export function arpForm(d, a) {
  const out = [...d.subarray(a, a + A.FIXED)];
  for (let k = 0; k < 4; k++) { const p = a + A.LISTS + k * LIST; if (k === 3) out.push(...d.subarray(a + A.COUNT, a + A.COUNT + 4)); out.push(...d.subarray(p, p + 6 + (d[p + 2] === 1 ? r16(d, p + 4) : 0))); }
  return out;
}
export function readCc(b, i, d, a) {
  const size = r32(b, i + 4), n = r32(b, i + 24);
  if (r32(b, i) !== 1 || n < 0 || n > CC.STEPS || size !== CC.HEAD + CC.SEQS * (CC.SEQ + 4 * n) || i + size > b.length) return -1;
  d.set(b.subarray(i, i + CC.HEAD), a);
  for (let s = 0; s < CC.SEQS; s++) { const from = i + CC.HEAD + s * (CC.SEQ + 4 * n); d.set(b.subarray(from, from + CC.SEQ + 4 * n), a + CC.HEAD + s * (CC.SEQ + 4 * CC.STEPS)); }
  return i + size;
}
export function ccForm(d, a) {
  const n = r32(d, a + 24), out = [...d.subarray(a, a + CC.HEAD)];
  put32(out, 4, CC.HEAD + CC.SEQS * (CC.SEQ + 4 * n));
  for (let s = 0; s < CC.SEQS; s++) { const p = a + CC.HEAD + s * (CC.SEQ + 4 * CC.STEPS); out.push(...d.subarray(p, p + CC.SEQ + 4 * n)); }
  return out;
}

// ------------------------------------------------------------------ programs
export const FM_LAYER = 0x20;
export const isFm = (d, l) => !!(d[l + 0x11] & FM_LAYER);
export const fmAt = (n) => HEAD + Q.FM + n * FM;
function readProgram(b, M) {
  const n = b[P.COUNT], end = P.COMMON + n * P.LAYER;
  if (b[0] !== 0x50 || b[1] !== 0x43 || b[3] !== 4 || n < 1 || n > LAYERS || b.length < end + 0x2a0) return null;
  for (let i = 0; i < n; i++) if (b[P.COMMON + i * P.LAYER] !== 9) return null;
  const from = b[end] === 0 ? end + 1 : end, info = M.readInfo(b, from);
  if (!info || info.end - from > P.INFO_MAX) return null;
  const d = new Uint8Array(M.SIZE[M.T.PROGRAM]), vps = 4 + 4 * r16(b, info.end + 2);
  let i = info.end;
  if (b[i] !== 0 || b[i + 1] !== 3 || vps > 4 + 4 * 63) return null;
  d.set(b.subarray(0, end), HEAD); put16(d, HEAD + Q.INFO, info.end - from); d.set(b.subarray(from, info.end), HEAD + Q.INFO + 2);
  put16(d, HEAD + Q.VPS, vps); d.set(b.subarray(i, i + vps), HEAD + Q.VPS + 2); i += vps;
  i = readArp(b, i, d, HEAD + Q.ARP); if (i < 0) return null;
  d.set(b.subarray(i, i + 0x16), HEAD + Q.PADS); i += 0x16; d.set(b.subarray(i, i + 0x38), HEAD + Q.EXTRA); i += 0x38;
  for (let l = 0; l < n; l++) if (isFm(b, P.COMMON + l * P.LAYER)) { if (r32(b, i) !== 0x2c || i + FM > b.length) return null; d.set(b.subarray(i, i + FM), fmAt(l)); i += FM; }
  i = readCc(b, i, d, HEAD + Q.CC); if (i < 0 || r32(b, i) !== 6 || r32(b, i + 4) !== PAD_NOTES || i + PAD_NOTES > b.length) return null;
  d.set(b.subarray(i, i + PAD_NOTES), HEAD + Q.NOTES);
  return d;
}
/** Zeros after the last part, as the unit's own objects have them. */
const SPARE = 10;
function programForm(d, M) {
  const n = M.layersOf(d), cut = (a, len) => d.subarray(HEAD + a, HEAD + a + len), parts = [cut(0, P.COMMON + n * P.LAYER), n < LAYERS ? [0] : [], M.infoBytes(d), cut(Q.VPS + 2, r16(d, HEAD + Q.VPS)), arpForm(d, HEAD + Q.ARP), cut(Q.PADS, 0x16), cut(Q.EXTRA, 0x38)];
  for (let l = 0; l < n; l++) if (isFm(d, M.layerAt(l))) parts.push(d.subarray(fmAt(l), fmAt(l) + FM));
  parts.push(ccForm(d, HEAD + Q.CC), cut(Q.NOTES, PAD_NOTES), new Uint8Array(SPARE));
  const out = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let i = 0;
  for (const x of parts) { out.set(x, i); i += x.length; }
  return out;
}

// ------------------------------------------------------------------ multis (setups)
/** The parts of a zone at fixed places, whatever the unit leaves out: a controller or switch that is off (mode FFh) is only its first bytes
 *  there, a pad only what its type needs, entry values only as many as there are. */
export const CTL = 0x35, SW = 0x9d, PAD = 39, CTLS = 28, SWS = 46, ENTRIES = 64;
const PAD_SIZE = [10, 12, 21, 39, 9], z = {}; at = 0;
for (const [k, n] of [['GEN', 0x24], ['CTL', 8 + CTLS * CTL], ['SW', 8 + SWS * SW], ['PADS', 8 * PAD], ['FX', 4], ['ARP', A.SIZE], ['RIFF', 0x28], ['TAIL', 5], ['VPS', 4 + 4 * ENTRIES], ['PRESET', 2], ['CC', CC.SIZE], ['NAME', 34], ['KEYVEL', SWS * 8], ['CHORDS', 128]]) { z[k] = at; at += n; }
/** Where the parts sit in a zone. */
export const Z = z;
const S = { COMMON: 0x1ba, ZONE: at, ZONES: 16, COUNT: 0x2f };
const padMode = (b, i) => r32(b, i + 2);
const keyed = (d, sw) => d[sw + 3] === 1 && d[sw + 0x2c] === 0xff; // a chord whose keys have their own velocity
const RECORDS = [[Z.CTL, CTLS, CTL, 6, 3], [Z.SW, SWS, SW, 11, 4]]; // where, how many at most, how long one is, its version, how much of one that is off
const taker = (b, i, d, a) => ({ get i() { return i; }, take(n, to) { d.set(b.subarray(i, i + n), a + to); i += n; } });
/** The controllers (0) or the switches (1) of a zone. */
function readRecords(b, from, d, a, which) {
  const [part, max, size, ver, head] = RECORDS[which], n = r32(b, from + 4), t = taker(b, from, d, a);
  if (n < 0 || n > max) return -1;
  d.fill(0, a + part, a + part + 8 + max * size); t.take(8, part);
  for (let k = 0; k < n; k++) { if (t.i + head > b.length || r16(b, t.i) !== ver) return -1; t.take(b[t.i + head - 1] === 0xff ? head : size, part + 8 + k * size); }
  return t.i;
}
/** What follows them: pads, arpeggiator, riff, program, entry values. */
function readRest(b, from, d, a) {
  let t = taker(b, from, d, a);
  for (let k = 0; k < 8; k++) { const n = PAD_SIZE[padMode(b, t.i)]; if (!n) return -1; t.take(n, Z.PADS + k * PAD); }
  t.take(4, Z.FX);
  const i = readArp(b, t.i, d, a + Z.ARP); if (i < 0) return -1;
  t = taker(b, i, d, a); t.take(0x28, Z.RIFF); t.take(5, Z.TAIL);
  const n = r16(b, t.i + 2); if (n > ENTRIES || t.i + 6 + 4 * n > b.length) return -1;
  t.take(4 + 4 * n, Z.VPS); t.take(2, Z.PRESET);
  return t.i;
}
const isZone = (b, i) => b[i] === 3 && b[i + 1] === 0x1b;
function readZone(b, i, d, a) {
  if (!isZone(b, i)) return -1;
  d.set(b.subarray(i, i + 0x24), a + Z.GEN); i += 0x24;
  for (const k of [0, 1]) { i = readRecords(b, i, d, a, k); if (i < 0) return -1; }
  return readRest(b, i, d, a);
}
/** The bytes of block `tag` at i, after its head of three numbers (what it is, its length, its version), or null. */
const block = (b, i, tag) => (r32(b, i) === tag && r32(b, i + 4) >= 12 && i + r32(b, i + 4) <= b.length ? b.subarray(i + 12, i + r32(b, i + 4)) : null);
/** What each switch and pad has beside: the velocity of every key. In an object the pads' two words come for all 16; as a part of zone `part`
 *  the unit gives and takes only the pad with the zone's own number (its way, not ours). */
function readMore(b, i, d, a, part = -1) {
  const more = block(b, i, 3); if (!more) return false;
  let j = 0;
  for (let s = 0; s < r32(d, a + Z.SW + 4); s++) { const x = block(more, j, 4); if (!x) return false; if (x.length >= 8) d.set(x.subarray(0, 8), a + Z.KEYVEL + 8 * s); j += 12 + x.length; }
  const pads = block(more, j, 7); if (pads?.length !== (part < 0 ? 128 : 8)) return false;
  if (part < 0) d.set(pads, a + Z.CHORDS); else for (const k of [0, 1]) d.set(pads.subarray(4 * k, 4 * k + 4), a + Z.CHORDS + 64 * k + 4 * part);
  return true;
}
function readSetup(b, M) {
  const n = b[S.COUNT];
  if (b[0] !== 0x50 || b[1] !== 0x43 || b[3] !== 3 || b[4] !== 14 || n < 1 || n > M.S.ZONES) return null;
  const d = new Uint8Array(M.SIZE[M.T.SETUP]);
  d.set(b.subarray(0, S.COMMON), HEAD);
  let i = S.COMMON;
  for (let k = 0; k < n; k++) { i = readZone(b, i, d, M.zoneAt(k)); if (i < 0) return null; }
  for (let k = 0; k < n; k++) { i = readCc(b, i, d, M.zoneAt(k) + Z.CC); if (i < 0) return null; }
  const names = block(b, i, 2); if (!names) return null;
  for (let k = 0, j = 0; k < n; k++) { const len = r16(names, j); if (len > 32 || j + 2 + len > names.length) return null; d.set(names.subarray(j, j + 2 + len), M.zoneAt(k) + Z.NAME); j += 2 + len; }
  i += r32(b, i + 4);
  for (let k = 0; k < n; k++) {
    if (!readMore(b, i, d, M.zoneAt(k))) return null;
    i += r32(b, i + 4);
  }
  return d;
}
const n32 = (v) => { const o = [0, 0, 0, 0]; put32(o, 0, v); return o; };
const blockForm = (tag, ver, parts) => { const n = parts.reduce((a, x) => a + x.length, 12); return Uint8Array.from([...n32(tag), ...n32(n), ...n32(ver), ...parts.flatMap((x) => [...x])]); };
const recordsForm = (d, a, which) => { const [part, , size, , head] = RECORDS[which], out = [d.subarray(a + part, a + part + 8)]; for (let k = 0; k < r32(d, a + part + 4); k++) { const p = a + part + 8 + k * size; out.push(d.subarray(p, p + (d[p + head - 1] === 0xff ? head : size))); } return out; };
function restForm(d, a) {
  const cut = (at, n) => d.subarray(a + at, a + at + n), out = [];
  for (let k = 0; k < 8; k++) out.push(cut(Z.PADS + k * PAD, PAD_SIZE[padMode(d, a + Z.PADS + k * PAD)] ?? 10));
  out.push(cut(Z.FX, 4), arpForm(d, a + Z.ARP), cut(Z.RIFF, 0x28), cut(Z.TAIL, 5), cut(Z.VPS, 4 + 4 * r16(d, a + Z.VPS + 2)), cut(Z.PRESET, 2));
  return out;
}
const zoneForm = (d, a) => [d.subarray(a, a + 0x24), ...recordsForm(d, a, 0), ...recordsForm(d, a, 1), ...restForm(d, a)];
const nameForm = (d, a) => d.subarray(a + Z.NAME, a + Z.NAME + 2 + r16(d, a + Z.NAME));
const namesForm = (d, all) => blockForm(2, 1, all.map((a) => nameForm(d, a)));
function moreForm(d, a, part = -1) {
  const more = Array.from({ length: r32(d, a + Z.SW + 4) }, (_, s) => blockForm(4, 1, keyed(d, a + Z.SW + 8 + s * SW) ? [d.subarray(a + Z.KEYVEL + 8 * s, a + Z.KEYVEL + 8 * s + 8)] : []));
  return blockForm(3, 2, [...more, part < 0 ? blockForm(7, 1, [d.subarray(a + Z.CHORDS, a + Z.CHORDS + 128)]) : blockForm(7, 2, [0, 64].map((o) => d.subarray(a + Z.CHORDS + o + 4 * part, a + Z.CHORDS + o + 4 * part + 4)))]);
}
function setupForm(d, M) {
  const n = M.zonesOf(d), all = Array.from({ length: n }, (_, k) => M.zoneAt(k)), parts = [d.subarray(HEAD, HEAD + S.COMMON)];
  for (const a of all) parts.push(...zoneForm(d, a));
  for (const a of all) parts.push(ccForm(d, a + Z.CC));
  parts.push(namesForm(d, all), ...all.map((a) => moreForm(d, a)));
  const out = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let i = 0;
  for (const x of parts) { out.set(x, i); i += x.length; }
  return out;
}

// ------------------------------------------------------------------ objects the PC3 does not have
/** Duration patterns are laid out as the other two; arpeggiators and CC sequences as in a program. */
export const TYPE = { DUR: 167, ARP: 168, TUNING: 173, CCSEQ: 174 };
const only = (size, read, form) => ({ read: (b) => { const d = new Uint8Array(HEAD + size); return read(b, 0, d, HEAD) < 0 ? null : d; }, form: (d) => Uint8Array.from(form(d, HEAD)) });
const arp = only(A.SIZE, readArp, arpForm), cc = only(CC.SIZE, readCc, ccForm);
/** The global settings: six parts, the fourth being the 16 channels as on the PC3. */
const G = { SIZES: [107, 394, 906, 130, 326, 224], AT: [0, 107, 501, 1407, 1537, 1863], SIZE: 2087 };

export const MODEL_OF = {
  model: [0x46, 1], chain: { form: 10, mods: 30, info: 1024 }, P, S, G, durPattern: TYPE.DUR,
  size: { 136: HEAD + 128, [TYPE.DUR]: HEAD + 52, [TYPE.ARP]: HEAD + A.SIZE, [TYPE.TUNING]: HEAD + 276, [TYPE.CCSEQ]: HEAD + CC.SIZE },
  read: { 138: readProgram, 155: readSetup, [TYPE.ARP]: arp.read, [TYPE.CCSEQ]: cc.read }, form: { 138: programForm, 155: setupForm, [TYPE.ARP]: arp.form, [TYPE.CCSEQ]: cc.form },
};
export const M = vastModel(MODEL_OF);
/** The same with the messages of another of the three: each answers only to its own number (PC4 1, K2700 2, K2088 7). */
export const modelFor = (product) => (product === MODEL_OF.model[1] ? M : vastModel({ ...MODEL_OF, model: [MODEL_OF.model[0], product] }));
/** The model of a unit of another family with the same objects: its own message numbers, zones and global settings (o). */
export const modelLike = (model, o) => vastModel({ ...MODEL_OF, ...o, model });

// ------------------------------------------------------------------ the parts the edit buffers take, one message each
const flat = (parts) => Uint8Array.from(parts.flatMap((x) => [...x])), VERSION = [3, 0x1b];
/** With its length in front. */
export const sized = (b) => Uint8Array.from([0, 0, b.length >> 8, b.length & 255, ...b]);
const piece = (at, len) => ({ get: (d) => d.slice(HEAD + at, HEAD + at + len), set: (d, _n, b) => { if (b.length < len) return false; d.set(b.subarray(0, len), HEAD + at); return true; } });
/** The FM layers of a program: the unit gives their voices in one part, one after the other. */
const fmLayers = (d) => Array.from({ length: M.layersOf(d) }, (_, l) => l).filter((l) => isFm(d, M.layerAt(l)));
/** The arpeggiator and the pad notes are answered with their length in front, but taken without it. */
const BARE = ['arp', 'notes'];
/** A part of a program or multi: [the segment's number, whether the unit takes it as well as gives it, {get(d, n), set(d, n, bytes)}]. */
export const PROGRAM_PARTS = {
  common: [0, true, piece(5, 133)], kb3: [2, true, piece(P.KB3, P.KB3_SIZE)],
  layer: [1, true, { get: (d, n) => d.slice(M.layerAt(n), M.layerAt(n + 1)), set: (d, n, b) => { if (b.length < P.LAYER) return false; d.set(b.subarray(0, P.LAYER), M.layerAt(n)); return true; } }],
  ...Object.fromEntries(Object.entries({
    info: [4, true, { get: (d) => M.infoBytes(d), set: (d, _n, b) => { if (!M.readInfo(b) || b.length > P.INFO_MAX) return false; d.fill(0, HEAD + Q.INFO, d.length); put16(d, HEAD + Q.INFO, b.length); d.set(b, HEAD + Q.INFO + 2); return true; } }],
    vps: [5, true, { get: (d) => d.slice(HEAD + Q.VPS + 2, HEAD + Q.VPS + 2 + r16(d, HEAD + Q.VPS)), set: (d, _n, b) => { if (b.length > 4 + 4 * 63) return false; d.fill(0, HEAD + Q.VPS, HEAD + Q.INFO); put16(d, HEAD + Q.VPS, b.length); d.set(b, HEAD + Q.VPS + 2); return true; } }],
    arp: [6, true, { get: (d) => Uint8Array.from(arpForm(d, HEAD + Q.ARP)), set: (d, _n, b) => { const x = new Uint8Array(A.SIZE); if (readArp(b, 0, x, 0) < 0) return false; d.set(x, HEAD + Q.ARP); return true; } }],
    extra: [7, true, piece(Q.EXTRA, 0x38)], notes: [11, true, piece(Q.NOTES, PAD_NOTES)],
    fm: [9, false, { get: (d) => Uint8Array.from(fmLayers(d).flatMap((l) => [...d.subarray(fmAt(l), fmAt(l) + FM)])), set: (d, _n, b) => { const on = fmLayers(d); if (b.length < on.length * FM) return false; on.forEach((l, k) => d.set(b.subarray(k * FM, (k + 1) * FM), fmAt(l))); return true; } }],
    cc: [10, false, { get: (d) => Uint8Array.from(ccForm(d, HEAD + Q.CC)), set: (d, _n, b) => { const x = new Uint8Array(CC.SIZE); if (readCc(b, 0, x, 0) < 0) return false; d.set(x, HEAD + Q.CC); return true; } }],
  }).map(([k, [seg, takes, f]]) => [k, [seg, takes, { get: (d, n) => sized(f.get(d, n)), set: (d, n, b) => b.length >= 4 && f.set(d, n, b.subarray(4, 4 + r16(b, 2))), ...(BARE.includes(k) ? { send: f.get, take: f.set } : {}) }]])),
};
/** One zone's part by its reader: on a copy, so that a damaged one changes nothing. */
const zonePart = (read) => (d, z, b) => { const a = M.zoneAt(z), x = d.slice(a, a + S.ZONE); if (!read(b, x, z)) return false; d.set(x, a); return true; };
export const SETUP_PARTS = {
  setup: [0, true, { get: (d) => d.slice(HEAD + 3, HEAD + 0x30), set: (d, _n, b) => { if (b.length < 0x2d) return false; d.set(b.subarray(0, 0x2d), HEAD + 3); return true; } }],
  fx: [1, true, piece(0x30, S.COMMON - 0x30)],
  zone: [2, true, { get: (d, z) => flat(zoneForm(d, M.zoneAt(z))), set: zonePart((b, x) => readZone(b, 0, x, 0) >= 0) }],
  cc: [4, false, { get: (d, z) => Uint8Array.from(ccForm(d, M.zoneAt(z) + Z.CC)), set: zonePart((b, x) => { x.fill(0, Z.CC, Z.NAME); return readCc(b, 0, x, Z.CC) >= 0; }) }],
  more: [5, true, { get: (d, z) => moreForm(d, M.zoneAt(z), z), set: zonePart((b, x, z) => readMore(b, 0, x, 0, z)) }],
  gen: [6, true, { get: (d, z) => flat([d.subarray(M.zoneAt(z), M.zoneAt(z) + 0x24), ...restForm(d, M.zoneAt(z))]),
    // answered without the controllers, but taken with them (send: how it is sent, take: how a unit reads that)
    send: (d, z) => flat([d.subarray(M.zoneAt(z), M.zoneAt(z) + 0x24), ...recordsForm(d, M.zoneAt(z), 0), ...restForm(d, M.zoneAt(z))]), set: zonePart((b, x) => { if (!isZone(b, 0)) return false; x.set(b.subarray(0, 0x24), 0); return readRest(b, 0x24, x, 0) >= 0; }),
    take: zonePart((b, x) => { if (!isZone(b, 0)) return false; x.set(b.subarray(0, 0x24), 0); const i = readRecords(b, 0x24, x, 0, 0); return i >= 0 && readRest(b, i, x, 0) >= 0; }) }],
  ctl: [7, true, { get: (d, z) => flat([VERSION, ...recordsForm(d, M.zoneAt(z), 0)]), set: zonePart((b, x) => isZone(b, 0) && readRecords(b, 2, x, 0, 0) >= 0) }],
  sw: [8, true, { get: (d, z) => flat([VERSION, ...recordsForm(d, M.zoneAt(z), 1)]), set: zonePart((b, x) => isZone(b, 0) && readRecords(b, 2, x, 0, 1) >= 0) }],
  name: [0x34, true, { get: (d, z) => Uint8Array.from(nameForm(d, M.zoneAt(z))), set: zonePart((b, x) => { const n = r16(b, 0); if (n > 32) return false; x.fill(0, Z.NAME, Z.KEYVEL); x.set(b.subarray(0, 2 + n), Z.NAME); return true; }) }],
};
/** Which part of a zone a byte of it is in. */
export const zonePartOf = (o) => (o < Z.CTL ? 'gen' : o < Z.SW ? 'ctl' : o < Z.PADS ? 'sw' : o < Z.CC ? 'gen' : o < Z.NAME ? 'cc' : o < Z.KEYVEL ? 'name' : 'more');
