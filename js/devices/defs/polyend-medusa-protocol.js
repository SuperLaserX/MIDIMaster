// Dreadbox / Polyend Medusa, OS 4.0.1: what goes over its USB HID interface (64-byte reports, no report number), from the
// unit's own program (tools/polyend/medusa_emu.py). A .polyend bank file is these same reports one after the other.
//
//   21 00 <1 | 0>                           PC mode on / off (the pads are off meanwhile); answer 08 00 01
//   03 00 <area> 00 <slot> 00               read: the unit sends 04, 01 ..., 02 as below
//   04 00 <size 2> <area> 00 <slot> 00      store, start
//   01 00 <62 bytes>                        data
//   02 00 <size 2> <CRC-32 4>               end: the unit compares, writes, answers 08 00 <1 stored | 0 not>
//
// The unit does not look at the size of a store: `allow` holds the one right size of each area. Its other commands are not
// used: 06 copies a place over another without a copy, 24-26 are a second form for wavetables.

export const VENDOR = 0x16d0, PRODUCT = 0x0daf, USAGE_PAGE = 0xffab, USAGE = 0x200, REPORT = 64, PLACES = 64;
export const AREA = { sound: 0, sequence: 2, wavetable: 4 }; // sound and sequence: + 1 for bank B
export const SOUND_BYTES = 0xf0, SEQUENCE_BYTES = 0x4620, WAVETABLE_BYTES = 0x3c00;
export const sizeOf = (area) => [SOUND_BYTES, SOUND_BYTES, SEQUENCE_BYTES, SEQUENCE_BYTES, WAVETABLE_BYTES][area];
const PIECE = REPORT - 2, AREAS = [0, 1, 2, 3, 4], lo = (n) => n & 255, hi = (n) => n >> 8;

/** The fixed list for the link (core/link/webhid.js): nothing else can leave. */
export const ALLOW = [
  { name: 'PC mode', head: [0x21, 0, [0, 1]] },
  { name: 'Read', head: [0x03, 0, [0, 4], 0, [0, PLACES - 1], 0] },
  ...AREAS.map((a) => ({ name: 'Store', head: [0x04, 0, lo(sizeOf(a)), hi(sizeOf(a)), a, 0, [0, PLACES - 1], 0] })),
  { name: 'Data', head: [0x01, 0], rest: true },
  ...[SOUND_BYTES, SEQUENCE_BYTES, WAVETABLE_BYTES].map((n) => ({ name: 'End', head: [0x02, 0, lo(n), hi(n), [0, 255], [0, 255], [0, 255], [0, 255]] })),
];

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c >>> 0; });
export function crc32(d) { let c = 0xffffffff; for (const x of d) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

const report = (...head) => { const r = new Uint8Array(REPORT); r.set(head); return r; };
export const pcMode = (on) => report(0x21, 0, on ? 1 : 0);
export const readRequest = (area, place) => report(0x03, 0, area, 0, place, 0);
/** The reports that hold one memory place: for a store, and for a file. */
export function storeReports(area, place, d) {
  if (d.length !== sizeOf(area) || !(place >= 0 && place < PLACES)) throw new Error('This does not fit a place of the Medusa.');
  const out = [report(0x04, 0, lo(d.length), hi(d.length), area, 0, place, 0)];
  for (let i = 0; i < d.length; i += PIECE) { const r = report(0x01, 0); r.set(d.subarray(i, i + PIECE), 2); out.push(r); }
  const c = crc32(d);
  out.push(report(0x02, 0, lo(d.length), hi(d.length), c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c >>> 24));
  return out;
}
export const answerOf = (r) => (r[0] === 0x08 && r[1] === 0 ? r[2] === 1 : null);

/** Gathers 04 / 01 / 02 reports: add(report) -> null, or { area, place, data } once a place is complete; a damaged one throws. */
export class Gather {
  constructor() { this.now = null; }
  add(r) {
    const type = r[0] | (r[1] << 8), w = (i) => r[i] | (r[i + 1] << 8);
    if (type === 4) {
      const area = w(4), place = w(6);
      if (area > 4 || place >= PLACES || w(2) !== sizeOf(area)) throw new Error('This is not a memory place of the Medusa.');
      this.now = { area, place, data: new Uint8Array(sizeOf(area)), at: 0 };
    } else if (type === 1 && this.now) {
      const n = this.now, left = n.data.length - n.at;
      if (left <= 0) throw new Error('The data is longer than announced.');
      n.data.set(r.subarray(2, 2 + Math.min(PIECE, left)), n.at); n.at += Math.min(PIECE, left);
    } else if (type === 2 && this.now) {
      const { area, place, data, at } = this.now; this.now = null;
      const sum = (r[4] | (r[5] << 8) | (r[6] << 16) | (r[7] << 24)) >>> 0;
      if (at !== data.length || w(2) !== data.length || sum !== crc32(data)) throw new Error('The data is damaged: its checksum is wrong.');
      return { area, place, data };
    }
    return null;
  }
}

// ------------------------------------------------------------------ .polyend files
/** The places of a .polyend file, or null when it is another kind; a damaged one throws. */
export function readFile(b) {
  if (!b?.length || b.length % REPORT) return null;
  const gather = new Gather(), out = [];
  for (let i = 0; i < b.length; i += REPORT) {
    const r = b.subarray(i, i + REPORT), type = r[0] | (r[1] << 8);
    if (type === 0x21) continue;
    if (![1, 2, 4].includes(type) || (type !== 4 && !gather.now)) { if (!out.length) return null; throw new Error('This file is damaged.'); }
    const got = gather.add(r);
    if (got) out.push(got);
  }
  if (gather.now) throw new Error('This file is cut short.');
  return out.length ? out : null;
}
export function writeFile(places) {
  const all = [pcMode(true), ...places.flatMap(({ area, place, data }) => storeReports(area, place, data)), pcMode(false)];
  const out = new Uint8Array(all.length * REPORT);
  all.forEach((r, i) => out.set(r, i * REPORT));
  return out;
}
/** A1-A64, B1-B64. */
export const placeName = (bank, i) => `${bank ? 'B' : 'A'}${i + 1}`;
