// Roland SRV-2000 (digital reverb, v1.5 '851007): the editor's data layout, the unit's MIDI messages and its memory
// format, without the firmware's tables (roland-srv2000-fw.js, written by tools/roland/srv2000/srv2000_fw.mjs, which
// imports this file). The messages are those the firmware's own MIDI parser takes (E2DD / E4E2, see
// docs/devices/roland-srv2000.md); the unit has MIDI IN and THRU only, so nothing is ever read back.
//
// The editor's data: one setting of the unit (34 bytes, the values as APR messages carry them):
//   0 mode flags (bit 0 Non linear, bit 1 Room simulate)
//   Reverb:     1 PRE DELAY 0-160 ms, 2-3 REV TIME 1-990 (0.1 s, 16 bits), 4 HF DAMP 5-100 (x 0.01), 5 REV SEL 1-15,
//               6 OUTPUT 0-99, 7-9 HI Q 2-90 / F 40-127 / boost -24..+12, 10-12 MID Q / F 0-127 / boost,
//               13-14 LOW F 0-29 / boost, 15-18 RD A AT ED 0-9, 19 further LEVEL 0-99
//   Non linear: 20 PRE DELAY 0-120 ms, 21-22 REV TIME -9..-1, 1-990 (0.1 s, 16 bits signed), 23-24 GATE TIME 10-450 ms,
//               25 OUTPUT 0-99, 26-28 HI Q / F / boost, 29-31 MID Q / F / boost, 32-33 LOW F / boost
// The unit's own memory (34 bytes at 2081h + 34 x n, and the current setting at 258Bh): the same values, some in BCD
// and in another order (fromMemory / toMemory).

export const SIZE = 34;
export const MEMORIES = 32;
export const O = {
  flags: 0,
  rPd: 1, rRt: 2, rHf: 4, rSel: 5, rOut: 6, rHiQ: 7, rHiF: 8, rHiB: 9, rMidQ: 10, rMidF: 11, rMidB: 12, rLowF: 13, rLowB: 14,
  rRd: 15, rA: 16, rAt: 17, rEd: 18, rLvl: 19,
  nPd: 20, nRt: 21, nGate: 23, nOut: 25, nHiQ: 26, nHiF: 27, nHiB: 28, nMidQ: 29, nMidF: 30, nMidB: 31, nLowF: 32, nLowB: 33,
};
export const NONLINEAR = 0x01;
export const ROOM = 0x02;

const s8 = (v) => ((v & 0xff) ^ 0x80) - 0x80;
const s16 = (v) => ((v & 0xffff) ^ 0x8000) - 0x8000;
export const get16 = (d, o) => (d[o] << 8) | d[o + 1];
export const set16 = (d, o, v) => { d[o] = (v >> 8) & 0xff; d[o + 1] = v & 0xff; };
/** A value of the data: the boosts signed, REV TIME of Non linear signed. */
export function value(d, key) {
  const o = O[key];
  if (key === 'rRt' || key === 'nGate') return get16(d, o);
  if (key === 'nRt') return s16(get16(d, o));
  if (/B$/.test(key)) return s8(d[o]);
  return d[o];
}
export function setValue(d, key, v) {
  const o = O[key];
  if (key === 'rRt' || key === 'nRt' || key === 'nGate') set16(d, o, v & 0xffff);
  else d[o] = v & 0xff;
}

/** A plain setting of our own: a 2.0 s hall, a 1.0 s Non linear, no EQ. The presets are kept as differences from it. */
export function initial() {
  const d = new Uint8Array(SIZE), all = {
    rPd: 20, rRt: 20, rHf: 60, rSel: 13, rOut: 60, rHiQ: 7, rHiF: 100, rHiB: 0, rMidQ: 7, rMidF: 60, rMidB: 0, rLowF: 10, rLowB: 0, rRd: 5, rA: 1, rAt: 8, rEd: 3, rLvl: 30,
    nPd: 10, nRt: 10, nGate: 200, nOut: 80, nHiQ: 7, nHiF: 100, nHiB: 0, nMidQ: 7, nMidF: 60, nMidB: 0, nLowF: 10, nLowB: 0,
  };
  for (const [k, v] of Object.entries(all)) setValue(d, k, v);
  return d;
}

// ------------------------------------------------------------------ messages (Roland's 1985 format, type 51h)
const nib4 = (v) => [v & 15, (v >> 4) & 15, (v >> 8) & 15, (v >> 12) & 15];
const b7 = (v) => v & 0x7f;
/**
 * APR, group 01: the Reverb mode's values with the further levels (the long form, 28 bytes after F0). PRE DELAY goes
 * up to 160 ms on the panel, but a data byte carries 0-127: above that it is sent as 127.
 */
export function apr1(ch, d) {
  const v = (k) => value(d, k);
  return [0xf0, 0x41, 0x35, ch & 15, 0x51, 0x20, 0x01, d[O.flags] & 0x7f, Math.min(127, v('rPd')), ...nib4(v('rRt')), b7(v('rHf')), b7(v('rSel')), b7(v('rOut')),
    b7(v('rHiQ')), b7(v('rHiF')), b7(v('rHiB')), b7(v('rMidQ')), b7(v('rMidF')), b7(v('rMidB')), b7(v('rLowF')), b7(v('rLowB')),
    b7(v('rRd')), b7(v('rA')), b7(v('rAt')), b7(v('rEd')), b7(v('rLvl')), 0xf7];
}
/** APR, group 02: the Non linear mode's values. */
export function apr2(ch, d) {
  const v = (k) => value(d, k);
  return [0xf0, 0x41, 0x35, ch & 15, 0x51, 0x20, 0x02, d[O.flags] & 0x7f, b7(v('nPd')), ...nib4(v('nRt') & 0xffff), ...nib4(v('nGate')), b7(v('nOut')),
    b7(v('nHiQ')), b7(v('nHiF')), b7(v('nHiB')), b7(v('nMidQ')), b7(v('nMidF')), b7(v('nMidB')), b7(v('nLowF')), b7(v('nLowB')), 0xf7];
}
/** The whole setting: Non linear first, then Reverb (both carry the mode flags). */
export const both = (ch, d) => [apr2(ch, d), apr1(ch, d)];
/** The APR of the mode the data is in. */
export const aprOfMode = (ch, d) => (d[O.flags] & NONLINEAR ? apr2(ch, d) : apr1(ch, d));
/** PGR: 01 recall memory m (0-31), 02 write the current setting into memory m. */
export const pgr = (ch, m, op) => [0xf0, 0x41, 0x34, ch & 15, 0x51, 0x20, 0x00, 0x00, m & 0x1f, op, 0xf7];
export const recall = (ch, m) => pgr(ch, m, 1);
export const write = (ch, m) => pgr(ch, m, 2);
/** BLD: the program change map (program 0-127 -> memory 0-31) from program `first` on; at most 128 - first values. */
export function bld(ch, map, first = 0) {
  const n = Math.min(map.length, 128 - first);
  return [0xf0, 0x41, 0x37, ch & 15, 0x51, 0x30, 0x01, 0x00, first & 0x7f, ...Array.from(map.slice(0, n), (v) => v & 0x1f), 0xf7];
}
/** Omni on (7Dh) or off (7Ch): a mode message on the unit's channel. */
export const omni = (ch, on) => [0xb0 | (ch & 15), on ? 0x7d : 0x7c, 0];
export const programChange = (ch, p) => [0xc0 | (ch & 15), p & 0x7f];

/** One message as {kind, ch, ...}: 'apr1' / 'apr2' (fields of the data: {values}), 'pgr', 'bld'; null for another. */
export function parse(raw) {
  const m = Array.from(raw || []);
  if (m[0] !== 0xf0 || m[1] !== 0x41 || m[4] !== 0x51 || m[m.length - 1] !== 0xf7) return null;
  const ch = m[3] & 15;
  const body = m.slice(1, -1); // what the unit counts: 41 .. the last data byte
  const n = (i) => m[i] | (m[i + 1] << 4) | (m[i + 2] << 8) | (m[i + 3] << 12);
  const sx = (v) => ((v & 0x7f) ^ 0x40) - 0x40;
  if (m[2] === 0x34 && body.length === 9 && m[5] === 0x20 && m[6] === 0 && m[7] === 0) {
    return { kind: 'pgr', ch, memory: m[8], op: m[9], valid: m[8] <= 0x1f && (m[9] === 1 || m[9] === 2) };
  }
  if (m[2] === 0x35 && m[5] === 0x20 && m[6] === 1 && (body.length === 0x17 || body.length === 0x1c)) {
    const v = { flags: m[7], rPd: m[8], rRt: n(9), rHf: m[13], rSel: m[14], rOut: m[15], rHiQ: m[16], rHiF: m[17], rHiB: sx(m[18]),
      rMidQ: m[19], rMidF: m[20], rMidB: sx(m[21]), rLowF: m[22], rLowB: sx(m[23]) };
    if (body.length === 0x1c) Object.assign(v, { rRd: m[24], rA: m[25], rAt: m[26], rEd: m[27], rLvl: m[28] });
    return { kind: 'apr1', ch, values: v, long: body.length === 0x1c };
  }
  if (m[2] === 0x35 && m[5] === 0x20 && m[6] === 2 && body.length === 0x19) {
    return { kind: 'apr2', ch, values: { flags: m[7], nPd: m[8], nRt: s16(n(9)), nGate: n(13), nOut: m[17], nHiQ: m[18], nHiF: m[19], nHiB: sx(m[20]),
      nMidQ: m[21], nMidF: m[22], nMidB: sx(m[23]), nLowF: m[24], nLowB: sx(m[25]) } };
  }
  if (m[2] === 0x37 && m[5] === 0x30 && m[6] === 1 && m[7] === 0 && body.length >= 8 && body.length <= 0x88) {
    return { kind: 'bld', ch, first: m[8], map: m.slice(9, -1), safe: m[8] + m.length - 10 <= 128 };
  }
  return null;
}

/** Apply the values an APR carries to data d (a copy). */
export function applyValues(d, values) {
  const out = Uint8Array.from(d);
  for (const [k, v] of Object.entries(values)) setValue(out, k, v);
  return out;
}

// ------------------------------------------------------------------ the unit's memory format
const bcd = (b) => (b >> 4) * 10 + (b & 15);
const toBcd = (n) => ((Math.floor(n / 10) % 10) << 4) | (n % 10);
const bcd16 = (hi, lo) => bcd(hi) * 100 + bcd(lo);
// memory byte -> data key (one-byte values): [key, BCD?]
const MEM = [
  ['flags'], ['rPd'], null, null, ['rHf'], ['rSel'], ['rMidQ', 1], ['rHiQ', 1], ['rLowF'], ['rMidF'], ['rHiF'], ['rLowB'], ['rMidB'], ['rHiB'],
  ['rOut', 1], ['rRd'], ['rA'], ['rAt'], ['rEd'], ['rLvl', 1], ['nPd'], null, null, null, null,
  ['nMidQ', 1], ['nHiQ', 1], ['nLowF'], ['nMidF'], ['nHiF'], ['nLowB'], ['nMidB'], ['nHiB'], ['nOut', 1],
];
/** A setting as the unit stores it (34 bytes) -> the editor's data. */
export function fromMemory(m) {
  const d = new Uint8Array(SIZE);
  MEM.forEach((x, i) => { if (x) setValue(d, x[0], x[1] ? bcd(m[i]) : m[i]); });
  setValue(d, 'rRt', bcd16(m[2], m[3]));
  setValue(d, 'nRt', m[21] & 0x10 ? -bcd(m[22]) : bcd16(m[21], m[22]));
  setValue(d, 'nGate', bcd16(m[23], m[24]));
  return d;
}
/** The editor's data -> the unit's memory format (what an APR of these values leaves at 258Bh, within the ranges). */
export function toMemory(d) {
  const m = new Uint8Array(SIZE);
  MEM.forEach((x, i) => { if (x) { const v = value(d, x[0]); m[i] = x[1] ? toBcd(v) : v & 0xff; } });
  const rt = value(d, 'rRt');
  m[2] = toBcd(Math.floor(rt / 100)); m[3] = toBcd(rt % 100);
  const nrt = value(d, 'nRt');
  if (nrt < 0) { m[21] = 0x10; m[22] = toBcd(-nrt); } else { m[21] = toBcd(Math.floor(nrt / 100)); m[22] = toBcd(nrt % 100); }
  const g = value(d, 'nGate');
  m[23] = toBcd(Math.floor(g / 100)); m[24] = toBcd(g % 100);
  return m;
}
export const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
export const unhex = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));
