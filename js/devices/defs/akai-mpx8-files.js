// Akai MPX8 (1.1.01): its kit files, KITS/<name>.KIT on the SD card, 0x600 bytes each, and the WAV files it takes. Read and written as
// the unit's own reader and writer do (checked in an emulator: tools/akai/check_mpx8.mjs). The names work as those of the MPX16.
// The editor's kit is the file and one byte more: the pad its Pad tab shows.
import { SOUNDS } from './akai-mpx8-data.js';
import { ascii, write, tagged, setKitName, fileKitName, cleanName, kitName, NAME_CHARS, NAME_LENGTH, RATES } from './akai-mpx16-files.js';

export { setKitName, fileKitName, cleanName, kitName, NAME_CHARS, NAME_LENGTH, RATES };
export const KIT_FILE = 0x600, KIT = KIT_FILE + 1, PAD_AT = KIT_FILE, PADS = 8, CARD_KITS = 99;
export const SUM_END = 0x22d; // the unit counts only the first pads' values in its check sum
const BLOCK = 0x58, HAS = 0xaa, HASNT = 0xff, NONE = '<Empty> ';
/** A pad has two blocks: its values with the internal sound, and its place (LOC) with the file of the card. */
export const padAt = (p) => 0x80 + BLOCK * p, cardAt = (p) => 0x80 + BLOCK * (PADS + p);
/** The values of a pad: key -> [place, the unit's number for it, highest stored, offset of the stored value, start value]. */
export const VALUES = { vol: [0x28, 0, 0x20, 0, 8], tun: [0x2c, 1, 0x10, 4, 0], pan: [0x30, 2, 0x10, 4, 0], rev: [0x34, 3, 0x0a, 0, 0], mid: [0x38, 8, 0x7f, 0, 36], trg: [0x3c, 9, 3, 0, 0] };
export const value = (d, p, key) => { const [at, , , off] = VALUES[key]; return d[padAt(p) + at + 1] - off; };
export const setValue = (d, p, key, v) => { const [at, , , off] = VALUES[key]; d[padAt(p) + at + 1] = v + off; };

/** The sum the unit checks: a kit with a wrong one is not taken. */
export const sumOf = (f) => { let s = 0; for (let i = 10; i < SUM_END; i++) s += f[i]; return s & 255; };
const EACH = Array.from({ length: PADS }, (_, p) => p);
export const looksLikeKit = (f) => f?.length === KIT_FILE && tagged(f, 0, 'KITH') && EACH.every((p) => tagged(f, padAt(p), 'KITI') && tagged(f, cardAt(p), 'KITI')) && f[4] === 0x80;
export const isKitFile = (f) => looksLikeKit(f) && f[8] === sumOf(f);
export function readKit(f, name) {
  if (!looksLikeKit(f)) throw new Error('This is not a kit file of the MPX8.');
  if (!isKitFile(f)) throw new Error('This kit file is damaged: its check sum is wrong. The MPX8 would not take it.');
  const d = new Uint8Array(KIT); d.set(f); if (name != null) setKitName(d, name); return d;
}
export function writeKit(d) { const f = Uint8Array.from(d.subarray(0, KIT_FILE)); f[8] = sumOf(f); return f; }

// ---------------------------------------------------------------- the sound of a pad
export const sound = (d, p) => d[padAt(p) + 0x20] | (d[padAt(p) + 0x21] << 8);
/** A number past the list has no name in the unit, so none is written. */
export function setSound(d, p, n) { if (!SOUNDS[n]) return; const a = padAt(p); d[a + 0x20] = n; d[a + 0x21] = 0; d[a + 0xf] = SOUNDS[n].length; write(d, a + 0x10, 16, SOUNDS[n]); }
export const onCard = (d, p) => (d[cardAt(p) + 7] ? 1 : 0);
export const setOnCard = (d, p, v) => { d[cardAt(p) + 7] = v ? 1 : 0; };
/** The file of a pad: { key, name } or null. key: the eight characters by which the unit finds the file on its card. */
export function wave(d, p) { const a = cardAt(p), key = String.fromCharCode(...d.subarray(a + 0x10, a + 0x18)); return d[a + 8] === HAS && key !== NONE ? { key, name: ascii(d, a + 0x10, 8).trimEnd() } : null; }
export function setWave(d, p, w) {
  const a = cardAt(p); d[a + 8] = w ? HAS : HASNT; d[a + 9] = HAS; d[a + 0xf] = 8;
  write(d, a + 0x10, 16, w?.key ?? NONE); d[a + 0x20] = d[a + 0x21] = 0; // the place in the card's list is only a hint: the name decides
}
/** A WAV file as a pad's sound, or null when its name is not one the unit can be told (its short name on the card is not known here). */
export function waveOfFile(n) {
  const t = n.replace(/\.wav$/i, '').toUpperCase(); if (t.length + 4 !== n.length || !t || t.length > 8 || cleanName(t) !== t) return null;
  return { key: t.padEnd(8, ' '), name: t };
}

/** Why the unit does not play a WAV file, or null. head: its first 1024 bytes, which is all the unit looks at; size: of the file. */
export const HEAD = 1024, MOST = 30 * 1048576;
export function waveCheck(head, size = head.length) {
  const b = head.subarray(0, HEAD), at16 = (i) => (b[i] ?? 0) | (b[i + 1] ?? 0) << 8, at32 = (i) => (at16(i) | at16(i + 2) << 16) >>> 0, tag = (i, t) => tagged(b, i, t);
  if (!tag(0, 'RIFF') || !tag(8, 'WAVE')) return 'not a WAV file';
  if (!tag(12, 'fmt ')) return 'a WAV file with too much before its sound'; // the unit reads the format at a fixed place
  const ch = at16(0x16), bits = at16(0x22), rate = at32(0x18);
  if (ch !== 1 && ch !== 2) return `${ch} channels`;
  if (bits !== 8 && bits !== 16) return `${bits} bits`;
  if (!RATES.includes(rate)) return `${rate} Hz`;
  let i = 0x14 + at16(0x10); while (i < HEAD - 8 && !tag(i, 'data')) i += 8 + at16(i + 4);
  if (i >= HEAD - 8) return 'a WAV file with too much before its sound';
  const n = at32(i + 4), end = i + 8 + n; if (!n) return 'empty';
  if (size > MOST) return 'larger than 30 MB';
  if (end > size) return 'cut off before its end';
  // the unit compares the two halves of these numbers one by one
  return Math.floor(end / 65536) === Math.floor(size / 65536) ? null : 'other data after its sound';
}

/** An empty kit of the editor's own: every pad on an internal sound. */
const START = [0, 1, 11, 10, 3, 12, 17, 19];
export function makeKit(name = 'INIT') {
  const d = new Uint8Array(KIT); write(d, 0, 4, 'KITH'); d[4] = 0x80; d[0xa] = PADS; d[0xd] = d[0xf] = 0x20; setKitName(d, name);
  for (const p of EACH) {
    for (const a of [padAt(p), cardAt(p)]) { write(d, a, 4, 'KITI'); d[a + 4] = 0x50; d[a + 0x25] = 6; for (const [at, id, hi, off, v] of Object.values(VALUES)) { d[a + at] = id; d[a + at + 1] = v + off; d[a + at + 3] = hi; } }
    setValue(d, p, 'mid', 36 + p); setSound(d, p, START[p]); setWave(d, p, null);
  }
  return d;
}
