// Alesis DM10: the factory kits and sequences, from the maker's sound ROM update file that the user opens
// (DM10_sound_rom-V1.03.syx). The unit never sends them: its backup has only what was stored on it. Nothing of them is in
// the editor; only the first 1.8 MB of the 128 MB sound memory are read and kept, no samples. docs/devices/alesis-dm10.md.
//
// File: messages F0 00 00 0E 2F 03 ... F7 of 239 bytes: groups of eight 7-bit bytes, the highest first, make 7 bytes: 192 of
// data, their address (little-endian), 5 zeros, a sum. The sound memory starts at A0000h. In it a table is a count, then
// 20 bytes an entry: offset (from the entry itself), length, name (12); the first table, at 8, names the others.
import * as M from './alesis-dm10-memory.js';

const BASE = 0xa0000, DATA = 192, MSG = 239;
/** How much of the file, and of the sound memory, holds the tables (they are its first part). */
export const FILE_BYTES = 3 << 20, IMAGE_BYTES = 1900032;
const u16 = (d, i) => d[i] | (d[i + 1] << 8), u32 = (d, i) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
const WRONG = 'This is not the DM10\'s sound ROM file. It is DM10_sound_rom-V1.03.syx, inside the update package from Alesis (unzip that first).';

function unpackFile(b) {
  const image = new Uint8Array(IMAGE_BYTES); let got = 0;
  for (let i = 0; i + MSG <= b.length;) {
    if (b[i] !== 0xf0) { i++; continue; }
    if (b[i + 5] !== 0x03 || b[i + MSG - 1] !== 0xf7) { i++; while (i < b.length && b[i] !== 0xf0) i++; continue; }
    const q = new Uint8Array(203);
    for (let g = 0; g < 29; g++) {
      let hi = 0, lo = 0; const a = i + 6 + 8 * g; // 56 bits: 28 and 28
      for (let k = 0; k < 4; k++) { hi = (hi << 7) | b[a + k]; lo = (lo << 7) | b[a + 4 + k]; }
      q.set([(hi >> 20) & 255, (hi >> 12) & 255, (hi >> 4) & 255, ((hi & 15) << 4) | (lo >> 24), (lo >> 16) & 255, (lo >> 8) & 255, lo & 255], 7 * g);
    }
    const at = u32(q, DATA) - BASE;
    if (at >= 0 && at + DATA <= IMAGE_BYTES) { image.set(q.subarray(0, DATA), at); got += DATA; }
    i += MSG;
  }
  if (got < IMAGE_BYTES) throw new Error(got ? 'The file is cut short: open the whole DM10_sound_rom-V1.03.syx.' : WRONG);
  return image;
}
const text = (d, at, n) => { let t = ''; for (let i = at; i < at + n && d[i]; i++) t += String.fromCharCode(d[i]); return t; };
function table(d, at) {
  const n = u32(d, at);
  if (!n || n > 4096 || at + 4 + 20 * n > d.length) throw new Error(WRONG);
  return Array.from({ length: n }, (_, i) => { const e = at + 4 + 20 * i; return { at: e + u32(d, e), size: u32(d, e + 4), name: text(d, e + 8, 12) }; });
}

/** The maker's file (its first FILE_BYTES do) or the image kept from it -> { bytes, kit(i), sequence(i) } (null: not there). */
export function openSoundRom(b) {
  const image = b[0] === 0xf0 ? unpackFile(b) : b.slice(0, IMAGE_BYTES);
  let kits, patterns;
  try {
    const all = new Map(table(image, 8).map((x) => [x.name, x.at]));
    kits = table(image, all.get('PGMS')); patterns = table(image, all.get('PATT TBL'));
  } catch { throw new Error(WRONG); }
  if (kits.length < 101 || patterns.length < 75 || kits.some((k) => k.size !== M.KIT_SIZE || k.at + k.size > image.length)) throw new Error(WRONG);
  const kept = new Map(), once = (key, make) => { if (!kept.has(key)) kept.set(key, make()); return kept.get(key); };
  const unitName = (t) => t.replace(/\x1f/g, 'ñ');
  return {
    bytes: image,
    kit: (i) => (i < 0 || i >= M.KITS ? null : once(`k${i}`, () => { const k = kits[Math.min(i, 100)], f = new Uint8Array(M.KIT_FILE); f[0] = 1; M.setName(f, unitName(k.name)); f.set(image.subarray(k.at, k.at + k.size), 1 + M.NAME); return f; })),
    sequence: (i) => (i < 0 || i >= 75 ? null : once(`s${i}`, () => sequenceFile(image, patterns[i], unitName))),
  };
}
/** A sequence of the sound ROM (tempo x 10, times 96 a quarter note) as the unit's file. */
function sequenceFile(d, p, unitName) {
  const at = p.at, track = (o) => Array.from({ length: u32(d, o) }, (_, i) => {
    const e = o + 4 + 8 * i, tick = u16(d, e) * 4;
    return d[e + 3] & 0x80 ? { tick, bend: u16(d, e + 2) & 0x3fff } : { tick, note: d[e + 2], vel: d[e + 3], gate: u16(d, e + 4), pedal: u16(d, e + 6) };
  });
  const drums = track(at + 0x10);
  return M.encodeSequence({ name: unitName(p.name), beats: d[at + 2], unit: d[at + 3], bars: d[at + 4], loop: d[at + 5], tempo: Math.round(u16(d, at) / 10), drums, accomp: track(at + 0x14 + 8 * drums.length) });
}
