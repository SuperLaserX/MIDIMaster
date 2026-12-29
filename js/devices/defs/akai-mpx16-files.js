// Akai MPX16 (1.0.19): its kit files, KITS/<name>.KIT on the SD card, 0x2100 bytes each, and the WAV files it takes. Read and
// written as the unit's own reader and writer do (checked in an emulator: tools/akai/check_mpx16.py).
// The editor's kit is the file and one byte more: the pad its Pad tab shows.
import { SOUNDS } from './akai-mpx16-data.js';

export const KIT_FILE = 0x2100, KIT = KIT_FILE + 1, PAD_AT = KIT_FILE, PADS = 16, NAME = 0x48, NAME_LENGTH = 8, PRESETS = 10, CARD_KITS = 99;
export const SUM_END = 0x2080; // the last 0x80 bytes are left as they are: the unit neither reads them nor counts them in the sum
/** A pad has two blocks: its values with the internal sound, and the file of the card with a copy of the values. */
export const padAt = (p) => 0x80 + 0x100 * p, cardAt = (p) => 0x1080 + 0x100 * p;
const HAS = 0xaa, HASNT = 0xff;
/** The values of a pad: key -> [place, the unit's number for it, stored lowest, stored highest, offset of the stored value, start value]. */
export const VALUES = {
  vol: [0x28, 0, 0, 100, 0, 90], tun: [0x30, 1, 12, 24, 12, 0], pan: [0x38, 2, 50, 100, 50, 0], rev: [0x40, 3, 0, 100, 0, 0], mid: [0x48, 8, 0, 127, 0, 36], trg: [0x50, 9, 0, 2, 0, 0],
  et: [0x58, 16, 0, 999, 0, 0], st: [0x60, 17, 0, 999, 0, 0], end: [0x68, 18, 0, 999, 0, 999], fa: [0x70, 19, 0, 100, 0, 0], fd: [0x78, 20, 0, 999, 0, 0], aa: [0x80, 21, 0, 999, 0, 0], ad: [0x88, 22, 0, 999, 0, 0],
  cut: [0x90, 23, 0, 100, 0, 100], res: [0x98, 24, 0, 100, 0, 0], ef: [0xa0, 25, 0, 100, 0, 0], mp: [0xa8, 26, 0, 1, 0, 0], vel: [0xb0, 27, 0, 1, 0, 0], cg: [0xb8, 14, 0, 16, 0, 0],
};
const put16 = (d, at, v) => { d[at] = v >> 8; d[at + 1] = v & 255; };
export const value = (d, p, key) => { const [at, , , , off] = VALUES[key], a = padAt(p) + at + 2; return (d[a] << 8 | d[a + 1]) - off; };
/** Set a value in both blocks of a pad (the unit reads the first). */
export const setValue = (d, p, key, v) => { const [at, , , , off] = VALUES[key]; put16(d, padAt(p) + at + 2, v + off); put16(d, cardAt(p) + at + 2, v + off); };

export const ascii = (d, at, n) => { let s = ''; for (let i = 0; i < n && d[at + i]; i++) s += d[at + i] >= 32 && d[at + i] < 127 ? String.fromCharCode(d[at + i]) : '~'; return s; };
export const write = (d, at, n, t) => { for (let i = 0; i < n; i++) d[at + i] = i < t.length ? t.charCodeAt(i) : 0; };

/** The sum the unit checks: a kit with a wrong one is not taken. */
export const sumOf = (f) => { let s = 0; for (let i = 10; i < SUM_END; i++) s += f[i]; return s & 255; };
export const tagged = (f, at, t) => [...t].every((c, i) => f[at + i] === c.charCodeAt(0));
const EACH = Array.from({ length: PADS }, (_, p) => p);
// the other maker's units have kits of the same tags and other lengths and places: the numbers of the values tell them apart
export const looksLikeKit = (f) => f?.length === KIT_FILE && tagged(f, 0, 'KITH') && EACH.every((p) => tagged(f, padAt(p), 'KITI') && tagged(f, cardAt(p), 'KITI') && f[padAt(p) + VALUES.cg[0]] === VALUES.cg[1]);
export const isKitFile = (f) => looksLikeKit(f) && f[8] === sumOf(f);
export function readKit(f, name) {
  if (!looksLikeKit(f)) throw new Error('This is not a kit file of the MPX16.');
  if (!isKitFile(f)) throw new Error('This kit file is damaged: its check sum is wrong. The MPX16 would not take it.');
  const d = new Uint8Array(KIT); d.set(f); if (name != null) setKitName(d, name); return d;
}
export function writeKit(d) { const f = Uint8Array.from(d.subarray(0, KIT_FILE)); f[8] = sumOf(f); return f; }

/** Names of files the unit finds: up to 8 letters, digits and a few signs. */
export const NAME_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-!#$%&()@{}~';
export const cleanName = (t) => [...String(t ?? '').toUpperCase().replace(/ /g, '_')].filter((c) => NAME_CHARS.includes(c)).join('').slice(0, NAME_LENGTH);
export const kitName = (d) => ascii(d, NAME, Math.min(d[0x47], 0x38));
export function setKitName(d, name) { const t = cleanName(name) || 'KIT'; write(d, NAME, 0x38, t); d[0x47] = t.length; return d; }
export const fileKitName = (n) => n.replace(/\.kit$/i, '');

// ---------------------------------------------------------------- the sound of a pad
export const sound = (d, p) => (d[padAt(p) + 0x20] << 8) | d[padAt(p) + 0x21];
/** A number past the list stops the unit's display, so none is written. */
export function setSound(d, p, n) { if (!SOUNDS[n]) return; const a = padAt(p); put16(d, a + 0x20, n); d[a + 0xf] = SOUNDS[n].length; write(d, a + 0x10, 16, SOUNDS[n]); }
export const onCard = (d, p) => (d[padAt(p) + 7] ? 1 : 0);
export const setOnCard = (d, p, v) => { d[padAt(p) + 7] = v ? 1 : 0; };
/** The file of a pad: { key, name } or null. key: the eight characters by which the unit finds the file on its card. */
export function wave(d, p) { const a = cardAt(p); return d[a + 8] === HAS ? { key: String.fromCharCode(...d.subarray(a + 0xf8, a + 0x100)), name: ascii(d, a + 0x10, Math.min(d[a + 0xf], 16)) } : null; }
export function setWave(d, p, w) {
  const a = cardAt(p); d[a + 8] = d[a + 9] = w ? HAS : HASNT;
  for (let i = 0; i < 8; i++) d[a + 0xf8 + i] = w ? w.key.charCodeAt(i) : 0;
  const t = w?.name.slice(0, 8) ?? ''; d[a + 0xf] = t.length; write(d, a + 0x10, 16, t);
}
/** A WAV file as a pad's sound, or null when its name is not one the unit can be told (its short name on the card is not known here). */
export function waveOfFile(n) {
  const t = n.replace(/\.wav$/i, ''); if (t === n || !t || t.length > 8 || cleanName(t) !== t.toUpperCase()) return null;
  return { key: t.toUpperCase().padEnd(8, ' '), name: t };
}

/** Why the unit does not play a WAV file, or null. head: its first 4096 bytes, which is all the unit looks at. */
export const HEAD = 4096, RATES = [48000, 44100, 32000, 22050, 11025];
export function waveCheck(head) {
  const b = head.subarray(0, HEAD), at16 = (i) => (b[i] ?? 0) | (b[i + 1] ?? 0) << 8, at32 = (i) => (at16(i) | at16(i + 2) << 16) >>> 0, tag = (i, t) => tagged(b, i, t);
  if (!tag(0, 'RIFF') || !tag(8, 'WAVE')) return 'not a WAV file';
  let i = 12; const next = () => { i += 8 + at16(i + 4); };
  while (i < b.length && !tag(i, 'fmt ')) next();
  if (i >= b.length) return 'a WAV file with too much before its sound';
  const ch = at16(i + 10), bits = at16(i + 22), rate = at32(i + 12);
  if (ch !== 1 && ch !== 2) return `${ch} channels`;
  if (bits !== 8 && bits !== 16) return `${bits} bits`;
  if (!RATES.includes(rate)) return `${rate} Hz`;
  while (i < b.length && !tag(i, 'data')) next();
  if (i >= b.length) return 'a WAV file with too much before its sound';
  return at32(i + 4) ? null : 'empty';
}

/** An empty kit of the editor's own: every pad on an internal sound. */
const START = [0, 1, 11, 10, 3, 17, 12, 19, 8, 13, 5, 20, 2, 4, 14, 21];
export function makeKit(name = 'INIT') {
  const d = new Uint8Array(KIT); write(d, 0, 4, 'KITH'); d[5] = 0x80; d[0xb] = 0x10; setKitName(d, name);
  for (const p of EACH) {
    for (const a of [padAt(p), cardAt(p)]) { write(d, a, 4, 'KITI'); d[a + 4] = 1; d[a + 0x23] = 0x10; d[a + 0x25] = 0x13; for (const [at, id, lo, hi] of Object.values(VALUES)) { d[a + at] = id; put16(d, a + at + 4, lo); put16(d, a + at + 6, hi); } }
    for (const [key, v] of Object.entries(VALUES)) setValue(d, p, key, key === 'mid' ? 36 + p : v[5]);
    setSound(d, p, START[p]); setWave(d, p, null);
  }
  for (const p of [2, 3]) setValue(d, p, 'cg', 1);
  return d;
}
