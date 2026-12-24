// Korg Wavestation family (Wavestation, EX, A/D, SR): the SysEx messages and the records in them, from the units' own programs
// (OS EX 3.19, A/D 1.25, SR 1.15; docs/devices/korg-wavestation.md).
//
// F0 42 3n 28 <function> ... F7. A dump holds its bytes as two halves, the low one first, then the sum of all halves (7 bits). The
// bank and number in front of them are not in the sum. The settings blocks have one unused byte at their end.

export const FAMILY_ID = 0x28;
export const FN = {
  mapReq: 0x07, setupsReq: 0x06, scalesReq: 0x08, seqReq: 0x0c, systemReq: 0x0e, allReq: 0x0f, patchReq: 0x10, perfReq: 0x19, patchesReq: 0x1c, perfsReq: 0x1d,
  patch: 0x40, perf: 0x49, patches: 0x4c, perfs: 0x4d, all: 0x50, system: 0x51, seq: 0x54, setups: 0x55, scales: 0x5a, extra: 0x5c, map: 0x5d, setupsNew: 0x5e, mapAd: 0x5f, mapSr: 0x60, extraSr: 0x61, setupsSr: 0x62,
  patchWrite: 0x11, perfWrite: 0x1a, setupSelect: 0x5b, setupSelectSr: 0x63,
  param: 0x41, param2: 0x42, param3: 0x43, written: 0x21, writeError: 0x22, ok: 0x23, error: 0x24,
};
export const SIZE = { patch: 426, perf: 181, seq: 8784, system: 33, extra: 19, extraSr: 8, setups: 1376, setup: 86, scales: 144, map: 256 };
export const COUNT = { patch: 35, perf: 50, seq: 32, setup: 16, setupSr: 32 };
/** Bytes in front of the halves: the bank and number of a sound, the bank of many. */
const HEAD = { [FN.patch]: 2, [FN.perf]: 2, [FN.patches]: 1, [FN.perfs]: 1, [FN.seq]: 1 };
/** The unused byte at the end of a settings block. */
const LENGTH = {
  [FN.patch]: SIZE.patch, [FN.perf]: SIZE.perf, [FN.patches]: SIZE.patch * COUNT.patch, [FN.perfs]: SIZE.perf * COUNT.perf, [FN.seq]: SIZE.seq,
  [FN.system]: SIZE.system + 1, [FN.extra]: SIZE.extra + 1, [FN.extraSr]: SIZE.extraSr + 1, [FN.setups]: SIZE.setups + 1, [FN.setupsNew]: SIZE.setups + 1, [FN.scales]: SIZE.scales + 1,
  [FN.map]: SIZE.map + 1, [FN.mapAd]: SIZE.map + 1, [FN.mapSr]: SIZE.map + 1, [FN.setupsSr]: SIZE.setups + 1 + 2400 + 1,
};
const PADDED = new Set([FN.system, FN.extra, FN.extraSr, FN.setups, FN.setupsNew, FN.scales, FN.map, FN.mapAd, FN.mapSr, FN.setupsSr]);
const ALL_ORDER = [['system', SIZE.system, 1], ['setups', SIZE.setups, 1], ['scales', SIZE.scales, 1], ['map', SIZE.map, 1], ['perfs0', SIZE.perf * 50, 0], ['perfs1', SIZE.perf * 50, 0], ['patches0', SIZE.patch * 35, 0], ['patches1', SIZE.patch * 35, 0], ['seq0', SIZE.seq, 0], ['seq1', SIZE.seq, 0]];
const ALL_LENGTH = ALL_ORDER.reduce((n, [, size, pad]) => n + size + pad, 0);

export const frame = (ch, fn, ...bytes) => Uint8Array.from([0xf0, 0x42, 0x30 | (ch & 15), FAMILY_ID, fn, ...bytes, 0xf7]);
/** A dump: head bytes, data (its unused end byte is added where the block has one). */
export function dump(ch, fn, data, ...head) {
  const n = PADDED.has(fn) ? data.length + 1 : data.length;
  const out = new Uint8Array(5 + head.length + 2 * n + 2);
  out.set([0xf0, 0x42, 0x30 | (ch & 15), FAMILY_ID, fn, ...head]);
  let at = 5 + head.length, sum = 0;
  for (let i = 0; i < n; i++) { const v = data[i] ?? 0; out[at++] = v & 15; out[at++] = v >> 4; sum += (v & 15) + (v >> 4); }
  out[at++] = sum & 127; out[at] = 0xf7;
  return out;
}
/** { ch, fn, head, data, good } or, for a change, { ch, fn, no, value }; null for a message of another unit. */
export function parse(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 0x42 || (raw[2] & 0xf0) !== 0x30 || raw[3] !== FAMILY_ID || raw.length < 6 || raw[raw.length - 1] !== 0xf7) return null;
  const m = { ch: raw[2] & 15, fn: raw[4] };
  if (m.fn === FN.param || m.fn === FN.param2 || m.fn === FN.param3) {
    m.no = raw[5] | (raw[6] << 7);
    // the unit writes a sign before every number, and 7F before a 0
    m.value = Number(String.fromCharCode(...raw.slice(7, -1)).split('\0')[0].replace('\x7f', ''));
    return m;
  }
  if (m.fn < 0x40 || m.fn === FN.setupSelect || m.fn === FN.setupSelectSr) { m.head = [...raw.slice(5, -1)]; return m; }
  const head = HEAD[m.fn] ?? 0, from = 5 + head, count = (raw.length - from - 2) >> 1;
  m.head = [...raw.slice(5, from)];
  m.data = new Uint8Array(Math.max(0, count));
  let sum = 0;
  for (let i = 0; i < count; i++) { const lo = raw[from + 2 * i], hi = raw[from + 2 * i + 1]; sum += lo + hi; m.data[i] = (lo & 15) | (hi << 4); }
  m.good = (sum & 127) === raw[raw.length - 2] && m.data.length === (m.fn === FN.all ? ALL_LENGTH : LENGTH[m.fn] ?? m.data.length);
  return m;
}
export const identity = (raw) => (raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x42 && raw[6] === FAMILY_ID ? { member: raw[8], minor: raw[10], major: raw[12] } : null);

/** The blocks of an all-data dump, by name. */
export function splitAll(data) {
  const out = {};
  let at = 0;
  for (const [key, size, pad] of ALL_ORDER) { out[key] = data.slice(at, at + size); at += size + pad; }
  return out;
}
export function joinAll(b) {
  const out = new Uint8Array(ALL_LENGTH);
  let at = 0;
  for (const [key, size, pad] of ALL_ORDER) { out.set(b[key], at); at += size + pad; }
  return out;
}
/** The SR's 32 multisets: records with the name and the 16 FX buses of each behind them (SIZE.setup + 32 bytes), from its message 62,
 *  which has an unused byte after the first 1376 and at the end. */
const SR_PAD = 1376, SR_NAMES = SIZE.setup * 32, SR_BUSES = SR_NAMES + 16 * 32, SR_SETUPS = SR_BUSES + 16 * 32;
export function splitSetupsSr(data) {
  const d = new Uint8Array(SR_SETUPS);
  d.set(data.slice(0, SR_PAD)); d.set(data.slice(SR_PAD + 1, SR_SETUPS + 1), SR_PAD);
  return Array.from({ length: 32 }, (_, i) => Uint8Array.from([...d.slice(SIZE.setup * i, SIZE.setup * (i + 1)), ...d.slice(SR_NAMES + 16 * i, SR_NAMES + 16 * i + 16), ...d.slice(SR_BUSES + 16 * i, SR_BUSES + 16 * i + 16)]));
}
export function joinSetupsSr(recs) {
  const d = new Uint8Array(SR_SETUPS), out = new Uint8Array(SR_SETUPS + 1);
  recs.forEach((x, i) => { d.set(x.slice(0, SIZE.setup), SIZE.setup * i); d.set(x.slice(SIZE.setup, SIZE.setup + 16), SR_NAMES + 16 * i); d.set(x.slice(SIZE.setup + 16, SIZE.setup + 32), SR_BUSES + 16 * i); });
  out.set(d.slice(0, SR_PAD)); out.set(d.slice(SR_PAD), SR_PAD + 1);
  return out;
}
export const slices = (d, size) => Array.from({ length: Math.floor(d.length / size) }, (_, i) => d.slice(size * i, size * (i + 1)));
export const text = (d, at = 0, n = 16) => String.fromCharCode(...d.slice(at, at + n)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export const putText = (d, s, at = 0, n = 16) => { for (let i = 0; i < n; i++) d[at + i] = s.charCodeAt(i) || 32; return d; };

/** Messages. A change's value travels as decimal text; `plus`: the unit takes the value one higher (its list starts at 1). */
export const M = {
  req: (ch, fn, ...head) => frame(ch, fn, ...head),
  param: (ch, no, value) => frame(ch, FN.param, no & 127, no >> 7, ...Array.from(String(value), (c) => c.charCodeAt(0)), 0),
  patch: (ch, bank, no, d) => dump(ch, FN.patch, d, bank, no), perf: (ch, bank, no, d) => dump(ch, FN.perf, d, bank, no),
  patchWrite: (ch, bank, no) => frame(ch, FN.patchWrite, bank, no), perfWrite: (ch, bank, no) => frame(ch, FN.perfWrite, bank, no),
  block: (ch, fn, d) => dump(ch, fn, d), bank: (ch, fn, bank, d) => dump(ch, fn, d, bank),
};

/** The message of a unit's multisets and of its performance map: the newer units have their own, with their further banks. */
export const setupsFn = (u) => (u.sr ? FN.setupsSr : u.extra ? FN.setupsNew : FN.setups);
export const mapFn = (u) => (u.sr ? FN.mapSr : u.extra ? FN.mapAd : FN.map);

/** The units: their banks by number, what they hold and which settings blocks they have. */
const RAM = 'RAM', ROM = 'ROM', CARD = 'CARD';
export const UNITS = {
  ws: { key: 'ws', name: 'Wavestation', member: 0, banks: [['RAM1', RAM], ['RAM2', RAM], ['ROM', ROM], ['CARD', CARD]] },
  ad: { key: 'ad', name: 'Wavestation A/D', member: 1, banks: [['RAM1', RAM], ['RAM2', RAM], ['ROM', ROM], ['CARD', CARD], ['RAM3', RAM]], extra: true, inputs: true },
  sr: { key: 'sr', name: 'Wavestation SR', member: 2, banks: [['RAM1', RAM], ['RAM2', RAM], ['ROM11', ROM], ['CARD', CARD], ['RAM3', RAM], ['ROM4', ROM], ['ROM5', ROM], ['ROM6', ROM], ['ROM7', ROM], ['ROM8', ROM], ['ROM9', ROM], ['ROM10', ROM]], extra: true, sr: true },
};
export const isRam = (u, b) => u.banks[b]?.[1] === RAM;
/** Banks a sound can be stored into: the unit's memories and a card. */
export const canStore = (u, b) => u.banks[b]?.[1] !== ROM;
export const ramBanks = (u) => u.banks.flatMap(([, kind], b) => (kind === RAM ? [b] : []));

// ------------------------------------------------------------------ values the unit works out and does not check
const s8 = (v) => (v << 24) >> 24;
/** Envelope time 0-99 in the unit's steps (its table at 2D9A of OS 3.19). */
export const TIMES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 83, 85, 90, 95, 100, 110, 120, 130, 140, 150, 180, 210, 240, 270, 300, 400, 500, 600, 700];
const put16 = (d, at, v) => { d[at] = (v >> 8) & 255; d[at + 1] = v & 255; };
const put32 = (d, at, v) => { d[at] = (v >>> 24) & 255; d[at + 1] = (v >>> 16) & 255; d[at + 2] = (v >>> 8) & 255; d[at + 3] = v & 255; };
export const OSC = 90, OSC_SIZE = 84;
export const oscAt = (n) => OSC + OSC_SIZE * n;
/** An LFO's step for its fade-in and amount, the mix envelope's times and slopes: worked out from the settings, as the unit does it
 *  when a setting is changed on it. A dump is taken as it is, so they must be right in it. */
export function derive(d) {
  const t = [0, 1, 2, 3].map((i) => TIMES[Math.min(99, d[16 + i])]);
  [t[0], t[1], t[2], t[2], t[1], t[0], t[3]].forEach((v, i) => put16(d, 20 + 2 * i, v));
  for (const [from, to] of [[66, 34], [71, 50]]) for (let i = 0; i < 4; i++) put32(d, to + 4 * i, Math.trunc(((d[from + i + 1] - d[from + i]) * 0x1000000) / t[i]) | 0);
  for (let o = 0; o < 4; o++) {
    const a = oscAt(o);
    for (const [amt, fade, at] of [[7, 9, 74], [16, 18, 78]]) put32(d, a + at, Math.trunc((d[a + amt] * 0x7fffff) / (127 * (d[a + fade] ? TIMES[Math.min(99, d[a + fade])] : 1))));
  }
  return d;
}
export { s8, put16 };
