// The backup of the Roland AX-09 on a USB memory: ROLAND/SOUND/AX09.SVD, 476 bytes, everything its user can store (the system settings and the 12
// favorites). Found by letting the unit's own OS 1.10 write and load it in an emulator (tools/roland/sn/ax09.mjs); docs/devices/roland-ax09.md.
//
// 0: the size of the rest of the head, "SVD1"; 16: a table with one entry for each part (name, "AX09", place, size); each part: how many records, the
// size of one, where the first one starts, zero, then the records. The values are packed bit by bit, the highest bit first.
import { FAVORITE, SYSTEM } from './roland-ax09-data.js';

export const FAVORITES = 12, FAV = 24, SYS = 108, SIZE = 476, SYS_AT = 64, FAV_AT = 188;
export const PATH = 'ROLAND/SOUND/AX09.SVD', NAME = 'AX09.SVD';
const text = (d, at, n) => String.fromCharCode(...d.subarray(at, at + n)), long = (d, at) => ((d[at] << 24) | (d[at + 1] << 16) | (d[at + 2] << 8) | d[at + 3]) >>> 0;
const PARTS = [['SYSa', 48, 124, 1, SYS], ['VIPa', 172, 304, FAVORITES, FAV]];
/** Is it such a file, whole and laid out as the OS writes it? */
export const isFile = (d) => d?.length === SIZE && text(d, 2, 4) === 'SVD1' && PARTS.every(([name, at, size, count, one], i) => {
  const o = 16 + 16 * i; return text(d, o, 8) === `${name}AX09` && long(d, o + 8) === at && long(d, o + 12) === size && long(d, at) === count && long(d, at + 4) === one && long(d, at + 8) === 16;
});
export const systemOf = (d) => Uint8Array.from(d.subarray(SYS_AT, SYS_AT + SYS)), favoritesOf = (d) => Uint8Array.from(d.subarray(FAV_AT, FAV_AT + FAV * FAVORITES));
/** The file with other settings and favorites; everything else stays as it is in `base`. */
export function withParts(base, { system, favorites }) { const d = Uint8Array.from(base); if (system) d.set(system, SYS_AT); if (favorites) d.set(favorites, FAV_AT); return d; }
/** A file with these parts and no other content: for the demo mode only. */
export function makeFile(parts) {
  const d = new Uint8Array(SIZE), put = (at, s) => { for (let i = 0; i < s.length; i++) d[at + i] = s.charCodeAt(i); }, num = (at, v) => { for (let i = 0; i < 4; i++) d[at + i] = (v >>> (24 - 8 * i)) & 255; };
  d[1] = 46; put(2, 'SVD1');
  PARTS.forEach(([name, at, size, count, one], i) => { const o = 16 + 16 * i; put(o, `${name}AX09`); num(o + 8, at); num(o + 12, size); num(at, count); num(at + 4, one); num(at + 8, 16); });
  return withParts(d, parts);
}

/** Where a value of the table lies: for js/core/model/memmap.js. */
export function placeOf([, at, start, bits], base = 0) { const size = Math.ceil((start + bits) / 8); return { offset: base + at, size, shift: size * 8 - start - bits, bits }; }
export function read(d, row, base = 0) { const p = placeOf(row, base); let v = 0; for (let i = 0; i < p.size; i++) v = v * 256 + d[p.offset + i]; return Math.floor(v / 2 ** p.shift) % 2 ** p.bits; }
export function write(d, row, v, base = 0) {
  const p = placeOf(row, base); let x = 0; for (let i = 0; i < p.size; i++) x = x * 256 + d[p.offset + i];
  x += (v - read(d, row, base)) * 2 ** p.shift; for (let i = p.size - 1; i >= 0; i--) { d[p.offset + i] = x % 256; x = Math.floor(x / 256); } return d;
}
const first = (rows, size) => { const d = new Uint8Array(size); for (const r of rows) write(d, r, r[7]); return d; };
export const makeSystem = () => first(SYSTEM, SYS);

// ---------------------------------------------------------------- the tones: 144 in six groups of 24, 6 special tones; bank select 87 / 0 and 87 / 1
export const BANK = 87, GROUP = 24, REGULAR = 144, TONES = 150;
export const toneName = (n) => (n >= REGULAR ? `Special tone ${n - REGULAR + 1}` : `Group ${Math.floor(n / GROUP) + 1}, tone ${(n % GROUP) + 1}`);
/** The tone of three numbers as one number: 0 to 149, or more for one that is none of these. */
export const ELSE = 1 << 21, toneOf = (msb, lsb, pc) => (msb === BANK && lsb * 128 + pc < TONES ? lsb * 128 + pc : ELSE + msb * 16384 + lsb * 128 + pc);
export const bankOf = (n) => (n >= ELSE ? [(n - ELSE) >> 14, (n >> 7) & 127, n & 127] : [BANK, n >> 7, n & 127]);
export const elseName = (n) => `Other: bank ${bankOf(n).slice(0, 2).join(' / ')}, program ${(n & 127) + 1}`;
const NUMBERS = FAVORITE.slice(0, 3);
export const favoriteTone = (d, i) => toneOf(...NUMBERS.map((r) => read(d, r, FAV * i)));
export const setFavoriteTone = (d, i, n) => { bankOf(n).forEach((v, k) => write(d, NUMBERS[k], v, FAV * i)); return d; };
export const makeFavorites = (tone = (i) => i * 12) => {
  const d = new Uint8Array(FAV * FAVORITES);
  for (let i = 0; i < FAVORITES; i++) { for (const r of FAVORITE) write(d, r, r[7], FAV * i); setFavoriteTone(d, i, tone(i)); } return d;
};
