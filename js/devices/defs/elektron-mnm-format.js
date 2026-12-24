// Elektron Monomachine: the dumps of its OS 1.32B (kit 52h, pattern 67h, song 69h, global 50h) as plain byte images and
// back. A dump: F0 00 20 3C 03 00 id version revision slot data.. sum sum length length F7. The data is the unit's own
// memory of the object, with runs of equal bytes shortened, then seven bytes in eight, the high bits first. The sum is
// of slot and data, the length counts from the slot to the length itself. Facts: docs/devices/elektron-monomachine.md.
export const HEAD = [0xf0, 0x00, 0x20, 0x3c, 0x03, 0x00];
export const ID = { global: 0x50, kit: 0x52, pattern: 0x67, song: 0x69 };
export const VERSION = { global: 3, kit: 2, pattern: 6, song: 2 };
const NAMES = Object.fromEntries(Object.entries(ID).map(([k, v]) => [v, k]));
export const COUNT = { global: 8, kit: 128, pattern: 128, song: 24 };
export const SIZE = { global: 0x108, kit: 0x2ba, pattern: 0x1978, song: 0x12d0 };
export const REQUEST = { global: 0x51, kit: 0x53, pattern: 0x68, song: 0x6a };
/** What the status request 70h and the setting 71h name. */
export const STATUS = { global: 0x01, kit: 0x02, pattern: 0x04, song: 0x08, songMode: 0x10, polyMode: 0x20, midiMode: 0x21, track: 0x22, midiTrack: 0x23 };

export const isUnit = (m) => m.length > 7 && HEAD.every((v, i) => (i === 5 ? true : m[i] === v));
export const msg = (...bytes) => [...HEAD, ...bytes, 0xf7];
export const kindOf = (m) => (isUnit(m) ? NAMES[m[6]] ?? null : null);

/** Seven 8-bit bytes in eight, their high bits in the first. */
export function pack7(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 7) {
    const at = out.push(0) - 1;
    for (let k = 0; k < 7 && i + k < d.length; k++) { const v = d[i + k]; if (v & 0x80) out[at] |= 0x40 >> k; out.push(v & 0x7f); }
  }
  return out;
}
export function unpack7(m, at, end) {
  const out = [];
  for (let i = at; i < end; i += 8) for (let k = 1; k < 8 && i + k < end; k++) out.push(m[i + k] | (((m[i] << k) & 0x80)));
  return out;
}
/** Runs: 80h + count, value; one byte below 80h stands for itself. */
export function shorten(d) {
  const out = [];
  for (let i = 0; i < d.length;) {
    let n = 1;
    while (i + n < d.length && d[i + n] === d[i] && n < 127) n++;
    if (n > 1 || d[i] > 127) out.push(0x80 | n);
    out.push(d[i]);
    i += n;
  }
  return out;
}
/** The bytes back, or null when they are not `size` bytes. */
export function lengthen(r, size) {
  const out = new Uint8Array(size);
  let o = 0;
  for (let i = 0; i < r.length; i++) {
    const n = r[i] & 0x80 ? r[i] & 0x7f : 1;
    if (r[i] & 0x80) i++;
    if (i >= r.length || o + n > size) return null;
    out.fill(r[i], o, o + n);
    o += n;
  }
  return o === size ? out : null;
}

/** A dump of an object's bytes for a slot; the unit starts one more group of eight after a full one. */
export function dump(kind, slot, d) {
  const runs = shorten(d), body = [...pack7(runs), ...(runs.length % 7 ? [] : [0])], sum = body.reduce((a, v) => a + v, slot) & 0x3fff, n = body.length + 5;
  return Uint8Array.from([...HEAD, ID[kind], VERSION[kind], 1, slot, ...body, sum >> 7, sum & 127, (n >> 7) & 127, n & 127, 0xf7]);
}
/** { kind, version, slot, data } of a dump whose sum, length and size are right, else null. */
export function parse(m) {
  const kind = kindOf(m), z = m.length;
  if (!kind || z < 16 || m[z - 1] !== 0xf7 || m[9] >= COUNT[kind]) return null;
  if (m[z - 3] * 128 + m[z - 2] !== ((z - 10) & 0x3fff)) return null;
  let sum = 0;
  for (let i = 9; i < z - 5; i++) sum += m[i];
  if ((sum & 0x3fff) !== m[z - 5] * 128 + m[z - 4]) return null;
  if (m[7] !== VERSION[kind]) return null;
  const data = lengthen(unpack7(m, 10, z - 5), SIZE[kind]);
  return data && { kind, version: m[7], slot: m[9], data };
}
/** The bytes of a dump of `kind`, or null. */
export const dataOf = (kind, m) => { const p = m && parse(m); return p?.kind === kind ? p.data : null; };

// ---- where things are
export const KIT = { size: SIZE.kit, level: 0x0b, params: 0x11, machine: 0x1c1, route: 0x1c7, spare: 0x1cd, bus: 0x1ce, mirrorX: 0x1d0, mirrorY: 0x1d1, page: 0x1d2, dest: 0x21a, amount: 0x262, lpf: 0x2aa, hpf: 0x2ab, porta: 0x2ac, trig: 0x2ad, legatoAmp: 0x2b3, legatoFlt: 0x2b4, legatoLfo: 0x2b5, multi: 0x2b6, timing: 0x2b7, splitKey: 0x2b8, splitTrack: 0x2b9 };
export const GLOBAL = { size: SIZE.global, auto: 0, base: 1, span: 2, multiTrig: 3, multiMap: 4, sync: 5, transportIn: 6, seqOut: 7, arpOut: 8, keyOut: 9, transportOut: 0xa, clockOut: 0xb, pcOut: 0xc, seqCh: 0x12, cc: 0x18, key: 0x3c, pattern: 0x5c, offset: 0x7c, length: 0x9c, transpose: 0xbc, timing: 0xdc, routing: 0xfc, pcIn: 0xfd, joy: 0xfe, curve: 0xff, fixed: 0x100, knob: 0x101, tune: 0x104 };
export const PATTERN = {
  size: SIZE.pattern, amp: 0x000, flt: 0x030, lfo: 0x060, off: 0x090, midi: 0x0c0, midiOff: 0x0f0, any: 0x120, chord: 0x150, midiAny: 0x180, slide: 0x1b0, swing: 0x1e0, midiSlide: 0x210, midiSwing: 0x240,
  amount: 0x270, mask: 0x274, notes: 0x2a4, length: 0x424, speed: 0x425, kit: 0x426, transpose: 0x427, trans: 0x428, scale: 0x42e, key: 0x434, midiTrans: 0x43a, midiScale: 0x440, midiKey: 0x446,
  arp: 0x44c, midiArp: 0x4d0, midiCount: 0x552, chordCount: 0x554, rows: 0x556, locks: 0x557, midiNotes: 0x14d8, chords: 0x17f8,
};
export const SONG = { size: SIZE.song, rows: 0x10, row: 24, count: 200 };
