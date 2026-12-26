// The patch files of the GAIA SH-01 on a USB memory, in the folder ROLAND/SH01: SH01_PAT.SVD (the 64 patches it plays from the memory) and
// SH01_BUP.BIN (its backup: system settings, the 64 user patches, the songs). Both are written and loaded by the unit's own OS 1.04 in an emulator
// (tests/roland-gaia-emu.test.js; docs/devices/roland-gaia.md).
//
// 0: the size of the rest of the head, "SVD1"; 16: an entry for each part ("PATaSH01", place, size); the part: how many records, the size of one, where
// the first one starts, zero, then the records. A record packs the values of a patch bit by bit, the highest bit first (PLACES of roland-gaia-fw.js).
import { PLACES } from './roland-gaia-fw.js';

export const FOLDER = 'ROLAND/SH01', PATCH_FILE = 'SH01_PAT.SVD', BACKUP_FILE = 'SH01_BUP.BIN';
export const COUNT = 64, RECORD = 0x388;
const FILE_SIZE = 32 + 16 + COUNT * RECORD;
/** The blocks of a patch in the order of the editor's bytes: [rows, where the block starts in a record]. */
const PARTS = [['common', 0], ['tone', 0x1e], ['tone', 0x4a], ['tone', 0x76], ['dist', 0xa2], ['flanger', 0xe4], ['delay', 0x10e], ['reverb', 0x138], ['arp', 0x162], ...Array.from({ length: 16 }, (_, i) => ['line', 0x168 + 0x22 * i])];
const sizeOf = (rows) => rows.reduce((n, r) => n + r[1], 0);
export const PATCH = PARTS.reduce((n, [k]) => n + sizeOf(PLACES[k]), 0);

const text = (d, at, n) => String.fromCharCode(...d.subarray(at, at + n)), long = (d, at) => ((d[at] << 24) | (d[at + 1] << 16) | (d[at + 2] << 8) | d[at + 3]) >>> 0;
/** Where the first patch starts in such a file, or -1. */
export function patchesAt(d) {
  if (!(d?.length >= FILE_SIZE) || text(d, 2, 4) !== 'SVD1') return -1;
  for (let o = 16; o + 16 <= 2 + d[1] && o < 80; o += 16) {
    if (text(d, o, 8) !== 'PATaSH01') continue;
    const at = long(d, o + 8);
    return at + long(d, o + 12) <= d.length && long(d, at) === COUNT && long(d, at + 4) === RECORD && long(d, at + 8) === 16 ? at + 16 : -1;
  }
  return -1;
}
export const isBackup = (d) => patchesAt(d) >= 0 && text(d, 16, 8) === 'SYSaSH01';

const bitsOf = (d, at, first, n) => { let v = 0; for (let b = first; b < first + n; b++) v = v * 2 + ((d[at + (b >> 3)] >> (7 - (b & 7))) & 1); return v; };
const putBits = (d, at, first, n, v) => { for (let i = 0; i < n; i++) { const b = first + i, m = 128 >> (b & 7), o = at + (b >> 3); d[o] = Math.floor(v / 2 ** (n - 1 - i)) % 2 ? d[o] | m : d[o] & ~m; } };
const each = (f) => { let from = 0; for (const [key, at] of PARTS) { for (const [o, n, first, bits, add] of PLACES[key]) f(from + o, n, at, first, bits, add); from += sizeOf(PLACES[key]); } };
/** A record as the bytes of the editor (as the unit sends them, block by block). */
export function unpack(d, at) {
  const out = new Uint8Array(PATCH);
  each((o, n, block, first, bits, add) => { const v = bitsOf(d, at + block, first, bits) + add; if (n === 1) out[o] = v; else for (let i = 0; i < n; i++) out[o + i] = (v >> (4 * (n - 1 - i))) & 15; });
  return out;
}
export function pack(patch, d, at) {
  each((o, n, block, first, bits, add) => { let v = 0; for (let i = 0; i < n; i++) v = v * 16 + (patch[o + i] & (n === 1 ? 127 : 15)); putBits(d, at + block, first, bits, Math.max(0, v - add)); });
  return d;
}
export const readPatches = (d) => { const at = patchesAt(d); return at < 0 ? [] : Array.from({ length: COUNT }, (_, i) => unpack(d, at + i * RECORD)); };
/** The file with some of its patches replaced: { place: patch }. Everything else stays. */
export function withPatches(file, patches) { const d = Uint8Array.from(file), at = patchesAt(d); for (const [i, p] of Object.entries(patches)) pack(p, d, at + i * RECORD); return d; }
/** A new SH01_PAT.SVD with 64 patches. */
export function makeFile(patches) {
  const d = new Uint8Array(FILE_SIZE), put = (at, s) => { for (let i = 0; i < s.length; i++) d[at + i] = s.charCodeAt(i); }, num = (at, v) => { for (let i = 0; i < 4; i++) d[at + i] = (v >>> (24 - 8 * i)) & 255; };
  d[1] = 0x1e; put(2, 'SVD1'); put(16, 'PATaSH01'); num(24, 32); num(28, 16 + COUNT * RECORD); num(32, COUNT); num(36, RECORD); num(40, 16);
  return withPatches(d, patches);
}
