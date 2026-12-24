// Akai MPC3000: its .SND (sound), .PGM (program) and .APS (all programs) files, and floppies as it writes them. Every byte was
// traced by turning each value of the unit's own pages and saving, and by loading files made here back into its OS 3.08, 3.11
// and 3.12 in an emulator (tools/akai/mpc3000_machine.mjs, check_mpc3000.mjs; docs/devices/akai-mpc3000.md has the tables).
//
//   .SND   38 bytes (01 02, name, volume, tune, stereo, soft start, soft end, length, 4 bytes of its own memory), then 16-bit
//          words, low byte first, always 44.1 kHz; a stereo sound has all of the left side, then all of the right
//   .PGM   07 00, 128 sound names of 17 bytes, their 128 lengths, then a body of 1918 bytes:
//          name, note variation slider, three delays, 64 notes (35-98) of 24 bytes, 64 mixer channels of 4, the note of each pad
//   .APS   0A 00, the unit's own mixer, 24 programs with the same body from 323 on, then the 128 names
import { NAME, textAt, putText, diskName as name2k, floppy as floppy2k } from './akai-mpc2k-files.js';

export { NAME, textAt, putText };
/** Its disk functions stop at the first space of a name (a sound "LONG NAME" is saved and looked for as LONG.SND): "_" goes there. */
export const unitName = (n) => String(n).trimEnd().replace(/ /g, '_'), diskName = (n) => name2k(unitName(n));
export const RATE = 44100, NOTES = 64, FIRST = 35, NONE = 34, SOUNDS = 128, MIN_WORDS = 441;
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
export const put32 = (b, o, v) => { for (let i = 0; i < 4; i++) b[o + i] = (v >>> (8 * i)) & 255; };

// ------------------------------------------------------------------ .SND
export const SND = 38;
export const S = { name: 2, level: 19, tune: 20, stereo: 21, start: 22, end: 26, length: 30 };
export const isSnd = (b) => b?.length >= SND && b[0] === 1 && b[1] === 2 && b.length >= SND + 2 * u32(b, S.length) * (b[S.stereo] ? 2 : 1);
export const sndInfo = (b) => ({ name: textAt(b, S.name), level: b[S.level], tune: (b[S.tune] << 24) >> 24, stereo: !!b[S.stereo], start: u32(b, S.start), end: u32(b, S.end), length: u32(b, S.length) });
/** The sides of a sound, as 16-bit words. */
export function sndWords(b) {
  const { length: n, stereo } = sndInfo(b), side = (o) => Int16Array.from({ length: n }, (_, i) => ((b[o + 2 * i] | (b[o + 2 * i + 1] << 8)) << 16) >> 16);
  return stereo ? [side(SND), side(SND + 2 * n)] : [side(SND)];
}
/** A sound file from its sides, at 44.1 kHz. Shorter than 10 ms: filled up, as the unit does. */
export function makeSnd(name, sides, { level = 100, tune = 0, start = 0, end = null } = {}) {
  const len = sides[0].length, n = Math.max(MIN_WORDS, len), b = new Uint8Array(SND + 2 * n * sides.length); b.set([1, 2]); putText(b, S.name, name);
  b[S.level] = level; b[S.tune] = tune & 255; b[S.stereo] = sides.length > 1 ? 1 : 0; put32(b, S.start, start); put32(b, S.end, end ?? Math.max(0, len - 1)); put32(b, S.length, n); b.set([0xd0, 7, 1, 0], 34);
  sides.forEach((w, s) => { for (let i = 0, o = SND + 2 * n * s; i < w.length; i++) { b[o++] = w[i] & 255; b[o++] = (w[i] >> 8) & 255; } });
  return b;
}

// ------------------------------------------------------------------ .PGM: in the editor the body, then the sound of each note by name
export const BODY = 1918, PROGRAM = BODY + NOTES * NAME, NOTE_AT = 0x3e, NOTE_LEN = 24, MIX_AT = 0x63e, MIX_LEN = 4, PADS_AT = 0x73e;
const NAMES_AT = 2, LENS_AT = NAMES_AT + 17 * SOUNDS, BODY_AT = LENS_AT + 4 * SOUNDS, FILE = BODY_AT + BODY;
export const soundAt = (i) => BODY + NAME * i;
export const isPgm = (b) => b?.length === FILE && b[0] === 7 && b[1] === 0;
const namesAt = (b, at) => Array.from({ length: SOUNDS }, (_, i) => textAt(b, at + 17 * i));
function fromBody(body, names) {
  const d = new Uint8Array(PROGRAM); d.set(body.subarray(0, BODY));
  for (let i = 0; i < NOTES; i++) { const o = NOTE_AT + NOTE_LEN * i; putText(d, soundAt(i), names[d[o]] ?? ''); d[o] = 255; }
  return d;
}
export const readPgm = (b) => (isPgm(b) ? fromBody(b.subarray(BODY_AT), namesAt(b, NAMES_AT)) : null);
export const soundName = (d, i) => textAt(d, soundAt(i));
export const soundsOf = (d) => [...new Set(Array.from({ length: NOTES }, (_, i) => soundName(d, i)).filter(Boolean))];
/** lengthOf(name): the words of a sound at hand; the unit adds them up before it loads. */
export function writePgm(d, lengthOf = () => 0) {
  const l = soundsOf(d), b = new Uint8Array(FILE); b.set([7, 0]); l.forEach((n, i) => { putText(b, NAMES_AT + 17 * i, unitName(n)); put32(b, LENS_AT + 4 * i, lengthOf(n) || 0); }); b.set(d.subarray(0, BODY), BODY_AT); putText(b, BODY_AT, unitName(textAt(d, 0)));
  for (let i = 0; i < NOTES; i++) { const n = soundName(d, i); b[BODY_AT + NOTE_AT + NOTE_LEN * i] = n ? l.indexOf(n) : 255; }
  return b;
}

// ------------------------------------------------------------------ .APS: read only
const APS_AT = 323, APS_PROGRAMS = 24, APS = APS_AT + APS_PROGRAMS * BODY + 17 * SOUNDS;
export const isAps = (b) => b?.length === APS && b[0] === 10 && b[1] === 0;
/** Its 24 programs, as readPgm gives them. */
export const readAps = (b) => { if (!isAps(b)) return null; const names = namesAt(b, APS_AT + APS_PROGRAMS * BODY); return Array.from({ length: APS_PROGRAMS }, (_, i) => fromBody(b.subarray(APS_AT + i * BODY), names)); };

// ------------------------------------------------------------------ disks
/** A 1.44 MB floppy. It finds a file with a short name only when the place for letters 9-16 holds zeros. files: [{ name, ext, bytes }]. */
export function floppy(files) {
  const img = floppy2k(files.map((f) => ({ ...f, name: diskName(f.name) }))); files.forEach((f, i) => { const o = 19 * 512 + 32 * i; if (diskName(f.name).length <= 8) img.fill(0, o + 12, o + 20); }); return img;
}
