// The objects of the Kurzweil PC3 and of its followers (PC4, K2700, K2088) as the editor keeps them, the forms they travel in and the messages that carry them. Read from its
// OS 2.21 (docs/devices/kurzweil-pc3.md); tests/kurzweil-pc3-emu.test.js puts what this file writes into the unit's own OS.
//
// An editor object is a fixed-length Uint8Array: HEAD bytes of our own (kurzweil-k2500-model.js: name, ID, length), then
//   programs  E5h bytes of common settings (the KB3 ones among them), 32 layers of 13Eh, 64 bytes of arpeggiator and pads, and the
//             list of what each controller does (its length first); the SP4 has its table of entry values after that;
//   setups    15Dh bytes of common settings, 16 zones of 4C0h;
//   chains    48 bytes of LFO, ASR and FUN, 15 modulations, the number of boxes, 16 boxes of BOX bytes, the list of controllers;
//   effects   one such box; everything else as it is.

import { HEAD, NAME, nameOf, setName, idOf, lengthOf, label, put16, s16, hexBytes } from './kurzweil-k2500-model.js';

/** The PC3's own by default; o says where a follower differs. Made once for each family. */
export function vastModel(o = {}) {
const T = { MASTER: 100, INTONATION: 103, VELOCITY: 104, PRESSURE: 105, SONG: 112, PANTABLE: 122, EXCLUSIVE: 123, REMAP: 124, KB3WAVE: 125, KEYMAP: 133, QA: 136, PROGRAM: 138, PRESET: 151, SETUP: 155, CHAIN: 156, SAMPLE: 158, KEYACTION: 161, KEYACTION2: 162, SHIFT: 163, VELPATTERN: 164 };
/** Where the common part of a program has the first value of its controls. */
const STARTS = { 6: 0x2e, 13: 0x2f, 22: 0x30, 23: 0x31, 24: 0x32, 25: 0x33, 26: 0x34, 27: 0x35, 28: 0x36, 1: 0x37, 2: 0x38, 29: 0x39 };
const P = o.P ? { STARTS, ...o.P } : { COMMON: 0xe5, KB3: 0x89, KB3_SIZE: 92, LAYER: 0x13e, LAYERS: 32, COUNT: 0x28, FLAGS: 0x29, ARP: 0xe5 + 32 * 0x13e, ARP_SIZE: 64, INFO: 0xe5 + 32 * 0x13e + 64, INFO_MAX: 2048, USER_IDS: 1025, STARTS };
/** The entry values of a program that has them (P.VPS: where; P.VPS_MAX: how many): their number, then 4 bytes each: what the controller
 *  is for (1 the program, 2 and 3 the auxiliary effects, 4 the insert effects), its number there, its first value (255: none), the MIDI controller that moves it. */
const VPS = P.VPS ? 2 + 4 * P.VPS_MAX : 0;
const S = o.S ?? { COMMON: 0x15d, SEG0: 3, SEG1: 0x1e, ZONE: 0x4c0, ZONES: 16, COUNT: 0x1d };
const MODS_IN = o.chain?.mods ?? 15, CHAIN_FORM = o.chain?.form ?? 9;
const C = { SYS: 0, MODS: 48, MOD: 10, MOD_COUNT: MODS_IN, COUNT: 48 + 10 * MODS_IN, BOXES: 50 + 10 * MODS_IN, BOX: 150, BOX_COUNT: 16, WORDS: 72, INFO: 50 + 10 * MODS_IN + 16 * 150, INFO_MAX: o.chain?.info ?? 512 };
/** The four parts of the global settings: how long each is and where it starts. */
const G = o.G ?? { SIZES: [77, 319, 870, 130], AT: [0, 77, 396, 1266], SIZE: 1396 };
const STEPS = 48, REST = -128;
const SIZE = {
  [T.PROGRAM]: HEAD + P.INFO + 2 + P.INFO_MAX + VPS, [T.SETUP]: HEAD + S.COMMON + S.ZONES * S.ZONE, [T.CHAIN]: HEAD + C.INFO + 2 + C.INFO_MAX, [T.PRESET]: HEAD + C.BOX, [T.MASTER]: HEAD + G.SIZE,
  [T.INTONATION]: HEAD + 24, [T.VELOCITY]: HEAD + 8, [T.PRESSURE]: HEAD + 8, [T.QA]: HEAD + 124, [T.SHIFT]: HEAD + 4 + STEPS, [T.VELPATTERN]: HEAD + 4 + STEPS, ...o.size,
};
const u16 = (d, a) => d[a] << 8 | d[a + 1];
const s8 = (v) => v << 24 >> 24;
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ------------------------------------------------------------------ programs and setups
const layersOf = (d) => clampN(d[HEAD + P.COUNT], 1, P.LAYERS);
const layerAt = (n) => HEAD + P.COMMON + n * P.LAYER;
const isKb3 = (d) => !!(d[HEAD + P.FLAGS] & 0x40);
const zonesOf = (d) => clampN(d[HEAD + S.COUNT], 1, S.ZONES);
const zoneAt = (z) => HEAD + S.COMMON + z * S.ZONE;

/** The list at the end of programs and chains: [{cc, start (0-127 or null), text}], or null when it is none. */
function readInfo(b, i = 0) {
  if (b[i] !== 1 || b[i + 1] !== 2) return null;
  const list = [], n = u16(b, i + 2);
  i += 4;
  for (let k = 0; k < n; k++) {
    if (i + 8 > b.length) return null;
    const cc = u16(b, i + 2), start = u16(b, i + 4), len = u16(b, i + 6);
    if (i + 8 + len > b.length) return null;
    list.push({ cc, start: start === 0xffff ? null : start, text: String.fromCharCode(...b.subarray(i + 8, i + 8 + len)) });
    i += 8 + len;
  }
  return { list, end: i };
}
function infoForm(list) {
  const out = [1, 2, list.length >> 8, list.length & 255];
  for (const { cc, start, text } of list) out.push(0, 0, cc >> 8, cc & 255, ...(start === null ? [255, 255] : [0, start]), text.length >> 8, text.length & 255, ...[...text].map((c) => c.charCodeAt(0) & 255));
  return Uint8Array.from(out);
}
const infoRoom = (d) => (isProgramSize(d) ? [HEAD + P.INFO, P.INFO_MAX] : [HEAD + C.INFO, C.INFO_MAX]), isProgramSize = (d) => d.length === SIZE[T.PROGRAM];
const infoBytes = (d) => { const [a] = infoRoom(d); return d.slice(a + 2, a + 2 + u16(d, a)); };
const infoOf = (d) => readInfo(infoBytes(d))?.list ?? [];
function setInfo(d, list) {
  const [a, max] = infoRoom(d), b = infoForm(list);
  if (b.length > max) return d;
  d.fill(0, a, a + 2 + max); put16(d, a, b.length); d.set(b, a + 2);
  return d;
}

const ARP_TAG = [0, 3, 0, 0, 1, 5];
const ARP = HEAD + P.ARP + ARP_TAG.length;
function readProgram(b) {
  const n = b[P.COUNT], end = P.COMMON + n * P.LAYER;
  if (b[0] !== 0x50 || b[1] !== 0x43 || n < 1 || n > P.LAYERS || b.length < end + 8) return null;
  for (let i = 0; i < n; i++) if (b[P.COMMON + i * P.LAYER] !== 9) return null;
  const at = b[end] === 0 ? end + 1 : end, info = readInfo(b, at);
  if (!info || info.end - at > P.INFO_MAX) return null;
  // between the list and the arpeggiator: the entry values, none on the PC3, which takes from those of an SP4 program what it can keep
  const many = u16(b, info.end + 2), arp = info.end + 4 + 4 * many;
  if (u16(b, info.end) !== 3 || b[arp] !== 1 || b[arp + 1] !== 5 || (P.VPS && many > P.VPS_MAX)) return null;
  const d = new Uint8Array(SIZE[T.PROGRAM]);
  d.set(b.subarray(0, end), HEAD);
  d.set(ARP_TAG, HEAD + P.ARP); d.set(b.subarray(arp + 2, arp - 4 + P.ARP_SIZE), HEAD + P.ARP + 6);
  if (P.VPS) { put16(d, HEAD + P.VPS, many); d.set(b.subarray(info.end + 4, arp), HEAD + P.VPS + 2); }
  else for (let i = info.end + 4; i < arp; i += 4) if (b[i] === 1 && b[i + 2] < 128 && P.STARTS?.[b[i + 1]]) d[HEAD + P.STARTS[b[i + 1]]] = b[i + 2];
  put16(d, HEAD + P.INFO, info.end - at); d.set(b.subarray(at, info.end), HEAD + P.INFO + 2);
  return d;
}
function programForm(d) {
  const end = P.COMMON + layersOf(d) * P.LAYER, info = infoBytes(d), vps = vpsOf(d), at = end + 1 + info.length, out = new Uint8Array(at + vps.length + P.ARP_SIZE);
  out.set(d.subarray(HEAD, HEAD + end), 0); out.set(info, end + 1); out.set([0, 3, 0, vps.length >> 2], at); out.set(vps, at + 4);
  out.set(d.subarray(HEAD + P.ARP + 4, HEAD + P.ARP + P.ARP_SIZE), at + 4 + vps.length);
  return out;
}
/** The entry values as they are, 4 bytes each. */
const vpsOf = (d) => (P.VPS ? d.subarray(HEAD + P.VPS + 2, HEAD + P.VPS + 2 + 4 * u16(d, HEAD + P.VPS)) : new Uint8Array(0));
/** Puts the zone at i of b into zone z of d; the index after it, or -1. On the SP4 each of a zone's eight switches (S.SWITCHES) can have
 *  records of 29 bytes behind it, all of them empty in its own setups: they are left out. */
function takeZone(b, i, d, z) {
  const a = zoneAt(z), cut = S.SWITCHES ?? S.ZONE;
  if (i + S.ZONE > b.length) return -1;
  d.set(b.subarray(i, i + cut), a); i += cut;
  if (S.SWITCHES) {
    for (let k = 0; k < 8; k++) {
      const many = u16(b, i + 8);
      if (u16(b, i) !== 2 || many > 16) return -1;
      d.set(b.subarray(i, i + 2), a + cut + 10 * k); i += 10 + 29 * many;
    }
    if (i + S.ZONE - cut - 80 > b.length) return -1;
    d.set(b.subarray(i, i + S.ZONE - cut - 80), a + cut + 80); i += S.ZONE - cut - 80;
  }
  i += 4 * d[a + S.ZONE - 1]; d[a + S.ZONE - 1] = 0;
  return i;
}
/** Key triggers follow their zone, their number in its last byte. OS 2.21 loads a setup that has them wrongly: they are left out. */
function readSetup(b) {
  const n = b[S.COUNT];
  if (b[0] !== 0x50 || b[1] !== 0x43 || n < 1 || n > S.ZONES) return null;
  const d = new Uint8Array(SIZE[T.SETUP]);
  d.set(b.subarray(0, S.COMMON), HEAD);
  let i = S.COMMON;
  for (let z = 0; z < n; z++) { i = takeZone(b, i, d, z); if (i < 0) return null; }
  return d;
}
const setupForm = (d) => { const out = d.slice(HEAD, zoneAt(zonesOf(d))); for (let z = 0; z < zonesOf(d); z++) out[zoneAt(z) - HEAD + S.ZONE - 1] = 0; return out; };

// ------------------------------------------------------------------ effects: a box is its preset, its effect, how many words, the words
const boxAt = (n) => HEAD + C.BOXES + n * C.BOX;
const boxesOf = (d) => clampN(u16(d, HEAD + C.COUNT), 0, C.BOX_COUNT);
/** Reads [3][effect][count][words] at i into the box at a; the index after it, or -1. */
function readBox(b, i, d, a, preset) {
  const alg = u16(b, i + 2), count = u16(b, i + 4);
  if (u16(b, i) !== 3 || (count && count < 3) || count > C.WORDS || i + 6 + 2 * count > b.length) return -1;
  put16(d, a, preset); put16(d, a + 2, alg); put16(d, a + 4, count); d.set(b.subarray(i + 6, i + 6 + 2 * count), a + 6);
  return i + 6 + 2 * count;
}
const boxForm = (d, a) => [0, 3, d[a + 2], d[a + 3], d[a + 4], d[a + 5], ...d.subarray(a + 6, a + 6 + 2 * u16(d, a + 4))];
function readPreset(b) { const d = new Uint8Array(SIZE[T.PRESET]); return readBox(b, 0, d, HEAD, 0) < 0 ? null : d; }
function readChain(b) {
  if (u16(b, 0) !== CHAIN_FORM) return null;
  let i = 2;
  while (i + 4 <= b.length && u16(b, i)) i += 4;
  i += 4;
  const fixed = C.BOXES;
  if (i + fixed > b.length) return null;
  const d = new Uint8Array(SIZE[T.CHAIN]);
  d.set(b.subarray(i, i + fixed), HEAD); i += fixed;
  const n = u16(d, HEAD + C.COUNT);
  if (n > C.BOX_COUNT) return null;
  for (let k = 0; k < n; k++) { i = readBox(b, i + 2, d, boxAt(k), u16(b, i)); if (i < 0) return null; }
  const info = readInfo(b, i);
  if (!info || info.end - i > C.INFO_MAX) return null;
  put16(d, HEAD + C.INFO, info.end - i); d.set(b.subarray(i, info.end), HEAD + C.INFO + 2);
  return d;
}
/** units: (effect) -> how many of the unit's 16 effect units it takes; the list at the start of a chain tells the unit. */
function chainForm(d, units) {
  const out = [0, CHAIN_FORM], n = boxesOf(d);
  for (let k = 0; k < n; k++) out.push(d[boxAt(k) + 2], d[boxAt(k) + 3], 0, units(u16(d, boxAt(k) + 2)));
  out.push(0, 0, 0, 0, ...d.subarray(HEAD, HEAD + C.BOXES));
  for (let k = 0; k < n; k++) out.push(d[boxAt(k)], d[boxAt(k) + 1], ...boxForm(d, boxAt(k)));
  out.push(...infoBytes(d));
  return Uint8Array.from(out);
}

// ------------------------------------------------------------------ patterns of up to 48 steps
const isPattern = (type) => type === T.SHIFT || type === T.VELPATTERN || type === o.durPattern;
const stepsOf = (d) => clampN(u16(d, HEAD + 2), 0, STEPS);

/** What DUMP gives as an editor object, or null when it is not laid out as this editor knows it. */
function readObject(type, b) {
  b = Uint8Array.from(b);
  if (o.read?.[type]) return o.read[type](b, self);
  if (type === T.PROGRAM) return readProgram(b);
  if (type === T.SETUP) return readSetup(b);
  if (type === T.CHAIN) return readChain(b);
  if (type === T.PRESET) return readPreset(b);
  if (!SIZE[type]) return null;
  const d = new Uint8Array(SIZE[type]);
  if (isPattern(type)) {
    // 0, 1, then 1 (with notes: 1 or 2) and what each step is, the number of steps, one signed byte a step
    const n = u16(b, 4);
    if (u16(b, 0) !== 1 || b[2] !== 1 || n > STEPS || 6 + n > b.length) return null;
    d[HEAD] = b[2]; d[HEAD + 1] = b[3]; put16(d, HEAD + 2, n); d.set(b.subarray(6, 6 + n), HEAD + 4);
    return d;
  }
  const n = SIZE[type] - HEAD;
  if (b.length < n) return null;
  d.set(b.subarray(0, n), HEAD);
  return d;
}
const pad4 = (b) => { const out = new Uint8Array(b.length + 3 & ~3); out.set(b); return out; };
/** An editor object in the form LOAD takes. */
function objectForm(type, d, units = () => 1) {
  if (o.form?.[type]) return pad4(o.form[type](d, self));
  if (type === T.PROGRAM) return pad4(programForm(d));
  if (type === T.SETUP) return pad4(setupForm(d));
  if (type === T.CHAIN) return pad4(chainForm(d, units));
  if (type === T.PRESET) return pad4(Uint8Array.from(boxForm(d, HEAD)));
  if (isPattern(type)) { const n = stepsOf(d); return pad4(Uint8Array.from([0, 1, d[HEAD], d[HEAD + 1], 0, n, ...d.subarray(HEAD + 4, HEAD + 4 + n)])); }
  return pad4(d.slice(HEAD));
}

// ------------------------------------------------------------------ numbers: 128 a bank
/** FIRST: the ID that bank 0, Program Change 0 selects. */
const FIRST = o.first ?? 0;
const slotId = (bank, i) => bank * 128 + i + FIRST;
const slotOf = (id) => [id - FIRST >> 7, id - FIRST & 127];

// ------------------------------------------------------------------ messages: F0 07 40 <device ID> <command> ... F7
const MODEL = o.model ?? [0x40], HEADER = [0xf0, 7, ...MODEL], EXTRA = MODEL.length - 1;
/** A message as the PC3 has it: its followers have more bytes for the model. */
const plain = (raw) => (EXTRA ? [0xf0, 7, 0x40, ...raw.slice(3 + EXTRA)] : raw);
const p14 = (v) => [v & 127, v >> 7 & 127], p21 = (v) => [v & 127, v >> 7 & 127, v >> 14 & 127], g14 = (m, i) => m[i] | m[i + 1] << 7, g21 = (m, i) => m[i] | m[i + 1] << 7 | m[i + 2] << 14;
/** 8-bit bytes in 7-bit ones, the lowest bits first. */
function encode(d) { const o = []; let acc = 0, n = 0; for (const x of d) { acc |= x << n; n += 8; while (n >= 7) { o.push(acc & 127); acc >>>= 7; n -= 7; } } if (n) o.push(acc & 127); return o; }
function unpack(e, len = Infinity) { const o = []; let acc = 0, n = 0; for (const x of e) { acc |= x << n; n += 7; if (n >= 8) { o.push(acc & 255); acc >>>= 8; n -= 8; } } return Uint8Array.from(o.slice(0, len)); }

const IO = { DUMP: 0, LOAD: 1, DACK: 2, NACK: 3, DIR: 4, INFO: 5, NEW: 6, DEL: 7, OPEN: 32, SAVE: 33, SAVE_AS: 34, DISPOSE: 35 };
const io = (dev, code, type, id, rest = []) => Uint8Array.from([...HEADER, dev, 0x5a, code, 0, ...p14(type), ...p14(id), ...rest, 0xf7]);
const ascii = (s) => [...String(s)].slice(0, 16).map((c) => { const v = c.charCodeAt(0); return v >= 32 && v < 127 ? v : 32; });
const sum = (e) => e.reduce((a, x) => a + x & 16383, 0);
const build = {
  ask: (dev, code, type, id) => io(dev, code, type, id),
  dump: (dev, type, id, size) => io(dev, IO.DUMP, type, id, [0, 0, 0, ...p21(size)]),
  create: (dev, type, id, size, name) => io(dev, IO.NEW, type, id, [...p21(size), ...ascii(name), 0]),
  load: (dev, type, id, d) => { const e = encode(d); return io(dev, IO.LOAD, type, id, [0, 0, 0, ...p21(d.length), ...e, ...p14(sum(e))]); },
  info: (dev, type, id, size, user, name) => io(dev, IO.INFO, type, id, [...p21(size), user ? 1 : 0, ...ascii(name), 0]),
  /** One segment of what plays. cmd: LIVE.PROGRAM ...; op 0 asks, 1 sets. name: the 20 letters segment 0 begins with. */
  segment: (dev, cmd, mode, seg, inst, op, d = [], name = null) => Uint8Array.from([...HEADER, dev, cmd, 0, 0, mode, seg, inst, op, ...(name === null ? [] : [...ascii(name), ...Array(20)].slice(0, 20).map((v) => v ?? 0)), ...encode(d), 0xf7]),
};
const LIVE = { PROGRAM: 2, MASTER: 4, SETUP: 11, CHAIN: 13 };
const isOwn = (raw) => raw?.length > 6 + EXTRA && HEADER.every((v, i) => raw[i] === v);
/** The command of a message, and what an object message does. */
const commandOf = (raw) => (isOwn(raw) ? raw[4 + EXTRA] : null), ioOf = (raw) => (isOwn(raw) && raw[4 + EXTRA] === 0x5a ? raw[5 + EXTRA] : null);
/** An object message: {code, type, id, size, name, user, offs, data, ok}, or null. */
function parse(raw) {
  if (ioOf(raw) === null) return null;
  raw = plain(raw);
  const code = raw[5];
  if (code === IO.NACK) return { code, error: raw[6] };
  if (raw.length < 12) return null;
  const m = { code, type: g14(raw, 7), id: g14(raw, 9) };
  if (code === IO.INFO || code === IO.NEW) {
    if (raw.length < 15) return null;
    const from = code === IO.INFO ? 15 : 14; let name = '';
    for (let i = from; i < raw.length - 1 && raw[i]; i++) name += String.fromCharCode(raw[i]);
    return { ...m, size: g21(raw, 11), user: code === IO.INFO && !!raw[14], name };
  }
  if (code === IO.LOAD || code === IO.DUMP) {
    if (raw.length < 18) return null;
    m.offs = g21(raw, 11); m.size = g21(raw, 14);
    if (code === IO.DUMP) return m;
    const e = Array.from(raw.slice(17, -3));
    m.data = unpack(e, m.size); m.ok = m.data.length === m.size && sum(e) === g14(raw, raw.length - 3);
  }
  return m;
}
/** A segment message: {cmd, id, mode, seg, inst, op, name, data}, or null. An answer to a set has neither. */
function parseSegment(raw) {
  if (![2, 4, 11, 13].includes(commandOf(raw)) || raw.length < 11 + EXTRA) return null;
  raw = plain(raw);
  const m = { cmd: raw[4], mode: raw[7], seg: raw[8], inst: raw[9], op: raw[10] };
  if (raw.length < 14) return { ...m, name: '', data: new Uint8Array(0) };
  const named = m.seg === 0 && m.cmd !== LIVE.MASTER, at = named ? 31 : 11;
  return { ...m, name: named ? String.fromCharCode(...raw.slice(11, 31)).replace(/\0.*$/s, '') : '', data: unpack(raw.slice(at, -1)) };
}
/** One parameter by its number, on a program's or zone's channel: control changes 110-114 choose it, 118 and 119 set it. */
const parameter = (ch, domain, layer, seg, inst, no, v) => [[110, domain], [111, layer], [112, seg], [113, inst], [114, no], [118, v + 8192 >> 7], [119, v + 8192 & 127]].map(([n, x]) => [0xb0 | ch, n, x]);
const self = {
  HEAD, NAME, nameOf, setName, idOf, lengthOf, label, put16, s16, hexBytes, T, P, S, C, G, STEPS, REST, SIZE, u16, s8, layersOf, layerAt, isKb3, zonesOf, zoneAt, readInfo,
  infoForm, infoBytes, infoOf, setInfo, vpsOf, takeZone, ARP, boxAt, boxesOf, isPattern, stepsOf, readObject, objectForm, FIRST, slotId, slotOf, MODEL, encode, unpack, IO, build, LIVE, isOwn,
  parse, parseSegment, parameter,
  commandOf, ioOf, pad4,
};
return self;
}
