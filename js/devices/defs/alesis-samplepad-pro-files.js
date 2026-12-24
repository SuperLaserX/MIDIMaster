// Alesis SamplePad Pro (1.1.00): its kit files, KITS/<name>.KIT on the SD card, 0x2280 bytes each. Read and written as the unit's
// own reader and writer do (checked in an emulator: tools/alesis/emu/check_samplepad.py).
// The editor's kit is the file and one byte more: the pad its Pad tab shows.
import { SOUNDS } from './alesis-samplepad-pro-data.js';

export const KIT_FILE = 0x2280, KIT = KIT_FILE + 1, PAD_AT = KIT_FILE, PADS = 17, NAME = 0x48, NAME_LENGTH = 8, PRESETS = 10, CARD_KITS = 89;
/** The pads as the unit names them, with the note each starts with in an empty kit of the editor. */
export const PAD_LIST = [...[36, 38, 42, 46, 45, 48, 49, 51].map((n, i) => [`PAD 0${i + 1}`, n]), ['EXT 1A', 40], ['EXT 1B', 37], ['EXT 2', 39], ['BASS', 35], ['HAT OPE', 26], ['HAT MID', 23], ['HAT CLO', 22], ['HAT CHK', 44], ['HAT SPL', 21]].map(([label, note], p) => [p, label, note]);
/** A pad has two blocks: its values with the internal sound, and the same values again with the two layers from the card. */
export const padAt = (p) => 0x80 + 0x100 * p, twinAt = (p) => 0x1180 + 0x100 * p, layerAt = (p, l) => twinAt(p) + 0x80 + 0x20 * l;
export const LEVEL = 0x29, TUNE = 0x2d, PAN = 0x31, REVERB = 0x35, NOTE = 0x39, MODE = 0x3d, SENS = 0x41, GROUP = 0x49, HAS = 0xaa, HASNT = 0xff;
/** Set a value in both blocks of a pad. */
export const put = (d, p, at, v) => { d[padAt(p) + at] = v & 255; d[twinAt(p) + at] = v & 255; };

const ascii = (d, at, n) => { let s = ''; for (let i = 0; i < n && d[at + i]; i++) s += d[at + i] >= 32 && d[at + i] < 127 ? String.fromCharCode(d[at + i]) : '~'; return s; };
const write = (d, at, n, t) => { for (let i = 0; i < n; i++) d[at + i] = i < t.length ? t.charCodeAt(i) : 0; };

/** The sum the unit checks: a kit with a wrong one is not taken. */
export const sumOf = (f) => { let s = 0; for (let i = 10; i < KIT_FILE; i++) s += f[i]; return s & 255; };
const tagged = (f, at, t) => [...t].every((c, i) => f[at + i] === c.charCodeAt(0));
export const looksLikeKit = (f) => f?.length >= KIT_FILE && tagged(f, 0, 'KITH') && PAD_LIST.every(([p]) => tagged(f, padAt(p), 'KITI') && tagged(f, twinAt(p), 'KITI'));
export const isKitFile = (f) => looksLikeKit(f) && f[8] === sumOf(f);
export function readKit(f, name) {
  if (!looksLikeKit(f)) throw new Error('This is not a kit file of the SamplePad Pro.');
  if (!isKitFile(f)) throw new Error('This kit file is damaged: its check sum is wrong. The SamplePad Pro would not take it.');
  const d = new Uint8Array(KIT); d.set(f.subarray(0, KIT_FILE)); if (name != null) setKitName(d, name); return d;
}
export function writeKit(d) { const f = Uint8Array.from(d.subarray(0, KIT_FILE)); f[8] = sumOf(f); return f; }

/** Names of files the unit shows whole and finds again: up to 8 letters, digits and a few signs. */
export const NAME_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-!#$%&()@{}~';
export const cleanName = (t) => [...String(t ?? '').toUpperCase().replace(/ /g, '_')].filter((c) => NAME_CHARS.includes(c)).join('').slice(0, NAME_LENGTH);
export const kitName = (d) => ascii(d, NAME, Math.min(d[0x47], 0x38));
export function setKitName(d, name) { const t = cleanName(name) || 'KIT'; write(d, NAME, 0x38, t); d[0x47] = t.length; return d; }
export const fileKitName = (n) => n.replace(/\.kit$/i, '');

// ---------------------------------------------------------------- the sound of a pad
export const sound = (d, p) => (d[padAt(p) + 0x20] << 8) | d[padAt(p) + 0x21];
export function setSound(d, p, n) { const a = padAt(p), t = SOUNDS[n] ?? ''; d[a + 0x20] = n >> 8; d[a + 0x21] = n & 255; d[a + 0xf] = t.length; write(d, a + 0x10, 16, t); }
export const onCard = (d, p) => (d[padAt(p) + 7] ? 1 : 0);
/** A layer's wave: { key, name } or null. key: the eight characters by which the unit finds the file on its card. */
export function layer(d, p, l) { const a = layerAt(p, l); return d[a] === HAS ? { key: String.fromCharCode(...d.subarray(a + 8, a + 16)), name: ascii(d, a + 0x10, 15) } : null; }
export function setLayer(d, p, l, w) {
  const a = layerAt(p, l); d[a] = d[a + 1] = w ? HAS : HASNT;
  for (let i = 0; i < 8; i++) d[a + 8 + i] = w ? w.key.charCodeAt(i) : 0;
  write(d, a + 0x10, 16, w?.name.slice(0, 12) ?? ''); d[a + 7] = w ? Math.min(12, w.name.length) : 0;
}
/** A WAV file as a layer, or null when its name is not one the unit can be told (its short name on the card is not known here). */
export function waveOfFile(n) {
  const t = n.replace(/\.wav$/i, ''); if (t === n || !t || t.length > 8 || cleanName(t) !== t.toUpperCase()) return null;
  return { key: t.toUpperCase().padEnd(8, ' '), name: t };
}

/** An empty kit of the editor's own: every pad on an internal sound. */
const START = [0, 12, 90, 91, 34, 32, 83, 78, 20, 22, 124, 4, 91, 90, 90, 92, 95];
export function makeKit(name = 'INIT') {
  const d = new Uint8Array(KIT); write(d, 0, 4, 'KITH'); d[5] = 0x80; d[0xb] = 0x11; setKitName(d, name);
  // number, lowest, highest of each value: written by the unit, not read back by it
  const marks = [[0x23, 0x11], [0x25, 9], [0x2b, 10], [0x2c, 1], [0x2e, 4], [0x2f, 8], [0x30, 2], [0x32, 4], [0x33, 8], [0x34, 3], [0x37, 10], [0x38, 8], [0x3b, 127], [0x3c, 9], [0x3f, 5], [0x40, 12], [0x43, 8], [0x44, 13], [0x47, 9], [0x48, 14], [0x4b, 16]];
  for (const [p, , note] of PAD_LIST) {
    for (const a of [padAt(p), twinAt(p)]) { write(d, a, 4, 'KITI'); d[a + 4] = 1; for (const [at, v] of marks) d[a + at] = v; }
    put(d, p, LEVEL, 8); put(d, p, NOTE, note); put(d, p, MODE, 1); put(d, p, SENS, 16); setSound(d, p, START[p]); // SENS 2, as the unit's own start value
    for (const l of [0, 1]) { setLayer(d, p, l, null); d[layerAt(p, l) + 3] = 127; }
  }
  for (const p of [12, 13, 14, 15, 16]) put(d, p, GROUP, 1);
  return d;
}
