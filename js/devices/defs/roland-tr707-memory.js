// The memory of the Roland TR-707 and TR-727 and its transfer over MIDI, from their own programs (one program, HD6303X),
// checked against them in an emulator (tools/roland/tr/tr707_board.mjs, tests/roland-tr707-emu.test.js);
// docs/devices/roland-tr707.md. No DOM; the editor's copy is at the end.
//
// Every message is F0 41 op F7 but the data. The unit takes them only in Track Play, stopped (running: it answers RJC;
// another mode: nothing).
//   RQF 51  "send me the file": the unit sends block 0, CNT; each PAS brings the next one; EOF after the last
//   WSF 50  "I want to send a file": the unit answers RQF, takes block 0 and CNT, answers PAS (or ERR: the same block again) ...
//   DAT     F0 41 52 02 4n [256 bytes, each low half first] [checksum: all of them add up to 0 in 7 bits] F7
//   PAS 53  taken;  CNT 54  there is more;  EOF 55  that was the last;  RJC 70  refused;  ERR 71  checksum wrong
// A block goes into the memory as it arrives, also a damaged one. Its waiting loops have no end: a transfer that breaks off
// leaves the unit waiting until something else comes.
//
// 15 blocks are the whole memory, 3840 bytes:
//   000-7FF  the voices of 64 patterns: 200h a group (A-D), 10h a pattern, a byte a step; the second 100h of a group is a
//            second set of the same (VOICES)
//   800-9FF  half a byte a step: accent (bits 0-1), two voices (bits 2-3). Groups A, B in the low halves, C, D in the high ones
//   A00-DE5  998 bars, shared by the four tracks: group << 4 | pattern
//   DE6-DED  where each track ends (words); a track begins where the one before it ends
//   E00      70 7A: the memory is good. If not, or if the tracks do not fit, the unit empties its tracks and sets its MIDI
//            channel, omni mode and key numbers back
//   E40-E7F  a pattern's last step (bits 0-3), scale (4-5), chained to the next pattern (6)
//   E80-EBF  its flam interval (bits 0-1, bit 3 on) and shuffle (bits 4-5, bit 7 on)
// The other bytes are not used by the program: they go back as they came.
import { trBlocks, trCopy, u8, same, clamp, upTo } from './roland-tr-transfer.js';

export const SIZE = 0xf00, BLOCK = 0x100, BLOCKS = 15, BARS = 998;
const AT = { half: 0x800, bars: 0xa00, ends: 0xde6, mark: 0xe00, flags: 0xe40, feel: 0xe80 };
const MARK = [0x70, 0x7a];

export { OP, word, same, clamp, upTo } from './roland-tr-transfer.js';
export const { kindOf, dataMessage, parseData, imageOf, dataMessages, sendMessages } = trBlocks({ format: 2, blocks: BLOCKS });

// ------------------------------------------------------------------ patterns
// A pattern here is one record of 50 bytes: 16 steps of the first set, 16 of the second, 16 halves, its flags, its feel.
export const PATTERNS = 64, STEPS = 16, REC = 50;
const R = { flags: 48, feel: 49 };
export const GROUPS = 'ABCD';
export const patternName = (i) => `${GROUPS[i >> 4]}${(i & 15) + 1}`;
/**
 * Where each Main Key's voice is in a step: [set (0, 1, 2: the halves), bit]. Keys 12 and 13 are the same one.
 * Keys on one bit of the two sets share a voice: the panel keeps one of them in a step.
 */
export const VOICES = [[0, 1], [1, 1], [0, 2], [1, 2], [0, 4], [0, 8], [0, 0x10], [0, 0x40], [1, 0x40], [0, 0x80], [1, 0x80], [0, 0x20], null, [1, 0x20], [2, 4], [2, 8]];
export const KEYS = upTo(16).filter((k) => VOICES[k]);
/** The keys that can be a flam: snare drum 2 (or what the 727 has there) and the three toms: both sets at once. */
export const FLAMS = [3, 4, 5, 6];
/** The four lines of the scale lamps, from the bottom: [name, steps in a quarter note]. */
export const SCALES = [['1/16', 4], ['1/32', 8], ['1/8 triplet', 3], ['1/16 triplet', 6]];
export const canShuffle = (scale) => scale < 2;
/** How late every second step comes, in 1/24 of a quarter note (off, Main Keys 2-5). */
export const SHUFFLE_TICKS = [[0, 1, 2, 3, 4], [0, 1, 1, 2, 2]];
/** The time from the first to the second hit of a flam in ms, about (off, Main Keys 10-13). */
export const FLAM_MS = [0, 22, 31, 42, 56];

/** -> { last (1-16), scale, chain, flam (0 off, 1-4), shuffle (0 off, 1-4), steps: [{ accent (0-2), hits: [{ key (0-15), flam }] }] } */
export function decodePattern(rec) {
  const f = rec[R.flags], v = rec[R.feel];
  const steps = upTo(STEPS).map((s) => {
    const set = [rec[s], rec[s + 16], rec[s + 32]], hits = [];
    for (const k of KEYS) {
      const [n, bit] = VOICES[k];
      if (k === 2) { if (set[0] & 2 && !(set[1] & 2)) hits.push({ key: k, flam: false }); continue; }
      if (set[n] & bit) hits.push({ key: k, flam: k === 3 ? !!(set[0] & 2) : FLAMS.includes(k) && !!(set[1] & bit) });
    }
    return { accent: Math.min(2, set[2] & 3), hits };
  });
  return { last: (f & 15) + 1, scale: f >> 4 & 3, chain: !!(f & 0x40), flam: v & 8 ? (v & 3) + 1 : 0, shuffle: v & 0x80 ? (v >> 4 & 3) + 1 : 0, steps };
}
export function encodePattern(p) {
  const rec = new Uint8Array(REC);
  p.steps.forEach((st, s) => {
    rec[s + 32] = clamp(st.accent, 0, 2);
    for (const { key, flam } of st.hits) {
      const [n, bit] = VOICES[key === 12 ? 11 : key];
      rec[s + 16 * n] |= bit;
      if (flam && FLAMS.includes(key)) { rec[s] |= bit; rec[s + 16] |= bit; }
    }
  });
  rec[R.flags] = clamp(p.last, 1, 16) - 1 | clamp(p.scale, 0, 3) << 4 | (p.chain ? 0x40 : 0);
  rec[R.feel] = (p.flam ? 8 | clamp(p.flam, 1, 4) - 1 : 0) | (p.shuffle ? 0x80 | clamp(p.shuffle, 1, 4) - 1 << 4 : 0);
  return rec;
}
export const emptyPattern = () => { const r = new Uint8Array(REC); r[R.flags] = 15; return r; };
export const isEmptyPattern = (rec) => !rec || rec.subarray(0, 48).every((v) => !v);
/** The patterns a bar with pattern i plays: the whole chain it is in, in one group. */
export function chainOf(i, recOf) {
  const linked = (n) => (n & 15) < 15 && !!(recOf(n)[R.flags] & 0x40);
  let a = i, b = i;
  while (a & 15 && linked(a - 1)) a--;
  while (linked(b)) b++;
  return upTo(b - a + 1).map((k) => a + k);
}

// ------------------------------------------------------------------ the whole memory
export const TRACKS = ['I', 'II', 'III', 'IV'];
const bad = (why) => { throw new Error(`Not a memory of this unit: ${why}.`); };
/** -> { patterns: [record], tracks: [bytes], raw }; throws when the image is not a memory the unit keeps. */
export function parseMemory(image) {
  if (image?.length !== SIZE) bad('it has the wrong size');
  if (image[AT.mark] !== MARK[0] || image[AT.mark + 1] !== MARK[1]) bad('its mark is missing');
  const patterns = upTo(PATTERNS).map((i) => {
    const g = i >> 4, k = (i & 15) << 4, a = g * 0x200 + k, h = AT.half + ((g & 1) << 8) + k, rec = new Uint8Array(REC);
    rec.set(image.subarray(a, a + 16)); rec.set(image.subarray(a + 0x100, a + 0x110), 16);
    for (let s = 0; s < 16; s++) rec[32 + s] = g & 2 ? image[h + s] >> 4 : image[h + s] & 15;
    rec[R.flags] = image[AT.flags + i]; rec[R.feel] = image[AT.feel + i];
    return rec;
  });
  let from = 0;
  const tracks = TRACKS.map((_t, k) => {
    const end = image[AT.ends + 2 * k] << 8 | image[AT.ends + 2 * k + 1];
    if (end < from || end > BARS) bad('its tracks do not fit');
    const t = u8(image.subarray(AT.bars + from, AT.bars + end));
    from = end;
    return t;
  });
  return { patterns, tracks, raw: u8(image) };
}
export const usedBars = (m) => m.tracks.reduce((n, t) => n + t.length, 0);
/** The image of a memory; throws when the tracks do not fit (the unit would empty them all). */
export function buildMemory(m) {
  const used = usedBars(m);
  if (used > BARS) throw new Error(`Too many bars: the four tracks hold ${BARS} together, and these are ${used}. Shorten a track.`);
  const image = m.raw ? u8(m.raw) : new Uint8Array(SIZE);
  image.set(MARK, AT.mark);
  m.patterns.forEach((rec, i) => {
    const g = i >> 4, k = (i & 15) << 4, a = g * 0x200 + k, h = AT.half + ((g & 1) << 8) + k;
    image.set(rec.subarray(0, 16), a); image.set(rec.subarray(16, 32), a + 0x100);
    for (let s = 0; s < 16; s++) image[h + s] = g & 2 ? image[h + s] & 0x0f | rec[32 + s] << 4 : image[h + s] & 0xf0 | rec[32 + s] & 15;
    image[AT.flags + i] = rec[R.flags]; image[AT.feel + i] = rec[R.feel];
  });
  let at = 0;
  m.tracks.forEach((t, k) => { image.set(t, AT.bars + at); at += t.length; image[AT.ends + 2 * k] = at >> 8; image[AT.ends + 2 * k + 1] = at & 255; });
  return image;
}
export const emptyMemory = () => ({ patterns: upTo(PATTERNS).map(emptyPattern), tracks: TRACKS.map(() => new Uint8Array(0)), raw: null });

// ------------------------------------------------------------------ the editor's copy, a state per open device
export const WHAT = ['patterns', 'tracks'];
export const emptyOf = (what) => (what === 'patterns' ? emptyPattern() : new Uint8Array(0));
export const placeName = (what, i) => (what === 'patterns' ? `Pattern ${patternName(i)}` : `Track ${TRACKS[i]}`);
export const { stateOf, itemAt, keep, merged, clearEdits, settle, differences } = trCopy({ emptyOf, placeName });
