// Akai MPC2000XL and MPC2000: their .SND (sound), .PGM (program) and .APS (all programs) files, and floppies with 16-letter
// names. Every byte was traced by turning each value of the units' own pages and saving, and by loading files made here back
// into OS 1.20 (XL) and 1.72 running in an emulator (tools/akai/mpc2000_machine.mjs, check_mpc2000.mjs;
// docs/devices/akai-mpc2000xl.md has the tables).
//
//   .SND   42 bytes (01 04, name, level, tune, stereo, start, end, length, loop length, loop, beats, rate), then 16-bit
//          words, low byte first; a stereo sound has all of the left side, then all of the right
//   .PGM   07 04, how many sounds, their names (17 bytes each), then a body of 2286 bytes:
//          name, note variation slider, MIDI program number, 64 notes (35-98) of 25 bytes, 64 mixer channels of 6 bytes,
//          the note of each pad, 2 multi effects of 72 bytes, 4 reverbs of 12. Both units write the same.
//   .APS   0A 05 (XL) or 0A 04, the names, the pads and mixers of the unit, then its programs with the same body
import { buildFloppy } from '../../core/disk/fatwrite.js';

export const NAME = 16, NOTES = 64, FIRST = 35;
const u16 = (b, o) => b[o] | (b[o + 1] << 8), u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const put32 = (b, o, v) => { for (let i = 0; i < 4; i++) b[o + i] = (v >>> (8 * i)) & 255; };
export const textAt = (b, o, n = NAME) => String.fromCharCode(...b.subarray(o, o + n)).replace(/[^ -~]/g, ' ').trimEnd();
export const putText = (b, o, t, n = NAME) => { const s = String(t).padEnd(n); for (let i = 0; i < n; i++) b[o + i] = s.charCodeAt(i) & 127; return b; };

// ------------------------------------------------------------------ .SND
export const SND = 42;
export const S = { name: 2, level: 19, tune: 20, stereo: 21, start: 22, end: 26, length: 30, loop: 34, loopOn: 38, beats: 39, rate: 40 };
export const isSnd = (b) => b?.length >= SND && b[0] === 1 && b[1] === 4 && b.length >= SND + 2 * u32(b, S.length) * (b[S.stereo] ? 2 : 1);
export const sndInfo = (b) => ({ name: textAt(b, S.name), level: b[S.level], tune: (b[S.tune] << 24) >> 24, stereo: !!b[S.stereo], start: u32(b, S.start), end: u32(b, S.end), length: u32(b, S.length), loopLength: u32(b, S.loop), loop: !!b[S.loopOn], beats: b[S.beats], rate: u16(b, S.rate) });
export const setPoint = (b, at, v) => put32(b, at, v);
/** The sides of a sound, as 16-bit words. */
export function sndWords(b) {
  const { length: n, stereo } = sndInfo(b), side = (o) => Int16Array.from({ length: n }, (_, i) => (u16(b, o + 2 * i) << 16) >> 16);
  return stereo ? [side(SND), side(SND + 2 * n)] : [side(SND)];
}
/** A sound file from its sides. loop: { start, end } (the word after its last) or null. */
export function makeSnd(name, sides, rate, { loop = null, level = 100, tune = 0, beats = 4, start = 0, end = null } = {}) {
  const n = sides[0].length, b = new Uint8Array(SND + 2 * n * sides.length); b.set([1, 4]); putText(b, S.name, name);
  const e = loop ? loop.end : end ?? n;
  b[S.level] = level; b[S.tune] = tune & 255; b[S.stereo] = sides.length > 1 ? 1 : 0; put32(b, S.start, start); put32(b, S.end, e); put32(b, S.length, n);
  put32(b, S.loop, loop ? loop.end - loop.start : e); b[S.loopOn] = loop ? 1 : 0; b[S.beats] = beats; b[S.rate] = rate & 255; b[S.rate + 1] = rate >> 8;
  sides.forEach((w, s) => { let o = SND + 2 * n * s; for (let i = 0; i < n; i++) { b[o++] = w[i] & 255; b[o++] = (w[i] >> 8) & 255; } });
  return b;
}

// ------------------------------------------------------------------ .PGM
export const BODY = 2286, PROGRAM = BODY + NOTES * NAME, NOTE_AT = 34, NOTE_LEN = 25, MIX_AT = 1636, MIX_LEN = 6, PADS_AT = 2022, FX_AT = 2090, FX_LEN = 72, REV_AT = 2238, REV_LEN = 12;
const MARKS = [[0, 30, 0], [29, FIRST, 64, 0, NOTE_LEN, 0], [1634, MIX_LEN, 0], [2020, 64, 0], [2086, 2, 0, FX_LEN, 0], [2234, 4, 0, REV_LEN, 0]];
export const soundAt = (i) => BODY + NOTE_LEN * 0 + NAME * i; // the name of the sound on note 35 + i, in the editor's copy
export const isPgm = (b) => b?.[0] === 7 && b[1] === 4 && b.length === 4 + 17 * u16(b, 2) + BODY && MARKS.every(([at, ...v]) => v.every((x, i) => b[4 + 17 * u16(b, 2) + at + i] === x));
/** One program in the editor: the body, its sound numbers left at FF, then the sound of each note by name. */
function fromBody(body, names) {
  const d = new Uint8Array(PROGRAM); d.set(body.subarray(0, BODY));
  for (let i = 0; i < NOTES; i++) { const o = NOTE_AT + NOTE_LEN * i; putText(d, soundAt(i), names[d[o]] ?? ''); d[o] = 255; }
  return d;
}
const namesAt = (b) => Array.from({ length: u16(b, 2) }, (_, i) => textAt(b, 4 + 17 * i));
export const readPgm = (b) => (isPgm(b) ? fromBody(b.subarray(4 + 17 * u16(b, 2)), namesAt(b)) : null);
export const soundName = (d, i) => textAt(d, soundAt(i));
export const soundsOf = (d) => [...new Set(Array.from({ length: NOTES }, (_, i) => soundName(d, i)).filter(Boolean))];
export function writePgm(d) {
  const l = soundsOf(d), b = new Uint8Array(4 + 17 * l.length + BODY), at = 4 + 17 * l.length;
  b.set([7, 4, l.length, 0]); l.forEach((n, i) => putText(b, 4 + 17 * i, n)); b.set(d.subarray(0, BODY), at);
  for (const [o, ...v] of MARKS) b.set(v, at + o);
  for (let i = 0; i < NOTES; i++) { const n = soundName(d, i); b[at + NOTE_AT + NOTE_LEN * i] = n ? l.indexOf(n) : 255; }
  return b;
}

// ------------------------------------------------------------------ .APS: read only
export const isAps = (b) => b?.[0] === 10 && (b[1] === 5 || b[1] === 4);
/** Its programs: [{ n, data }]. */
export function readAps(b) {
  if (!isAps(b)) return null;
  const names = namesAt(b), after = 4 + 17 * names.length, out = [];
  if (b[1] === 5) {
    for (let o = after + 1679; o + 4 <= b.length && u16(b, o) !== 0xffff;) { // number, 07 04, a body whose notes name their sound with two bytes
      const n = u16(b, o), src = b.subarray(o + 4, o + 4 + BODY + NOTES); if (b[o + 2] !== 7 || src.length < BODY + NOTES || src[32] !== NOTE_LEN + 1) return null;
      const body = new Uint8Array(BODY), d = new Uint8Array(PROGRAM); body.set(src.subarray(0, NOTE_AT)); body[32] = NOTE_LEN; body.set(src.subarray(NOTE_AT + 26 * NOTES), NOTE_AT + NOTE_LEN * NOTES);
      for (let i = 0; i < NOTES; i++) { const p = NOTE_AT + 26 * i, w = u16(src, p); body[NOTE_AT + NOTE_LEN * i] = 255; body.set(src.subarray(p + 2, p + 26), NOTE_AT + NOTE_LEN * i + 1); putText(d, soundAt(i), names[w] ?? ''); }
      d.set(body); out.push({ n, data: d }); o += 4 + BODY + NOTES;
    }
  } else for (let o = after + 507, k = u16(b, o), i = 0; i < k; i++) { const p = o + 2 + i * (2 + BODY); if (p + 2 + BODY > b.length || b[p + 2] !== 30) return null; out.push({ n: u16(b, p), data: fromBody(b.subarray(p + 2), names) }); }
  return out;
}

// ------------------------------------------------------------------ disks
/** A floppy as the units write it: letters 9-16 of a name stand in the directory where DOS keeps nothing. files: [{ name, ext, bytes }]. */
export function floppy(files) {
  const img = buildFloppy(files.map((f, i) => ({ name: `F${i}.${f.ext}`, bytes: f.bytes })), '1440'), root = 19 * 512;
  files.forEach((f, i) => { const n = diskName(f.name).padEnd(NAME), o = root + 32 * i; for (let k = 0; k < 8; k++) { img[o + k] = n.charCodeAt(k); img[o + 12 + k] = n.length > 8 && n.slice(8).trim() ? n.charCodeAt(8 + k) : 32; } });
  return img;
}
/** A name as the units put it on disk. */
export const diskName = (n) => String(n).toUpperCase().replace(/[^ -~]/g, '_').slice(0, NAME).trimEnd() || 'NONAME';
