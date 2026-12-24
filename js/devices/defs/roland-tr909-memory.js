// The memory of the Roland TR-909 and its transfer over MIDI, from its own program (version 4.0 and version 1, uPD7810), checked
// against both in an emulator (tools/roland/tr/tr909_board.mjs, tests/roland-tr909-emu.test.js); docs/devices/roland-tr909.md.
// No DOM. The handshake and the editor's copy are shared with the TR-707 (roland-tr-transfer.js).
//
// A transfer carries one memory bank: 16 blocks, 4096 bytes. Song Select (F3 n) selects the bank: 0-3 are the tracks of bank I,
// 4-7 those of bank II. It also brings the stopped unit into Track Play, the only mode it takes a transfer in; while it runs it
// answers RJC. A bank:
//   000-BFF  the steps of 48 patterns: 400h a pattern group, 10h a pattern, a byte a step. Four sets of 100h in a group:
//            two for the unit's voices (VOICES), two for the 16 external instruments, a bit each
//   C00-EFF  a pattern's step again: bit 0 total accent, bit 1 the accent of the external instruments
//   C00-F7F  bits 2-7 of the same bytes: 896 bars, shared by the four tracks: pattern << 4 | group << 2
//   F80 + 8 * pattern + 2 * group: last step (bits 0-3), scale (4-5), chained to the next pattern (7);
//            then shuffle (bits 0-2), flam interval (4-6)
//   F86 + 10h * track: the track's last bar (a word, low byte first, C00 = the first bar of the bank; one less than its first bar:
//            empty). A track begins behind the one before it. F8E + 10h * track: the track's tempo less 36 (0: none)
//   FE6, FF6, FEF, FFE: what the unit is doing (bar, track, an edit in progress). They go back as they came
import { trBlocks, trCopy, u8, clamp, upTo } from './roland-tr-transfer.js';
export { OP, word, same, clamp, upTo } from './roland-tr-transfer.js';

export const BANKS = 2, BANK = 0x1000, SIZE = BANKS * BANK, BLOCKS = 16, BARS = 896;
const AT = { flags: 0xf80, ends: 0xf86, tempo: 0xf8e, mark: 0xfef }, C = 0xc00;
const WORK = new Set([0xfe6, 0xfe7, 0xff6, 0xff7, 0xfef, 0xffe, 0xfff]);
export const { kindOf, dataMessage, parseData, imageOf, dataMessages, sendMessages } = trBlocks({ format: 1, blocks: BLOCKS });
export const bankName = (k) => `Bank ${['I', 'II'][k]}`;
export const selectBank = (k) => [0xf3, 4 * k];
/** Two images of a bank hold other data (what the unit is doing aside). */
export const bankDiffers = (a, b) => a.some((v, i) => v !== b[i] && !WORK.has(i));

// ------------------------------------------------------------------ patterns
// A pattern here is one record of 82 bytes: the four sets of 16 steps, 16 accents (bits 0-1), its two settings.
export const PER_BANK = 48, PATTERNS = BANKS * PER_BANK, STEPS = 16, REC = 82;
const R = { accent: 64, flags: 80, feel: 81 };
export const patternName = (i) => `${['I', 'II'][Math.floor(i / 48)]}-${(i % 48 >> 4) + 1} ${(i & 15) + 1}`;
/**
 * The unit's voices: [name, Main Keys, set, lowest bit, kind]. levels: two bits, 2 normal, 1 accent, 3 both: a flam.
 * The closed and the open hi-hat share two bits: 3 is the open one, so a step has one of them.
 */
export const VOICES = [
  ['Bass Drum', '1-2', 0, 0, 'flam'], ['Snare Drum', '3-4', 0, 2, 'flam'], ['Low Tom', '5-6', 0, 4, 'flam'], ['Mid Tom', '7-8', 0, 6, 'flam'],
  ['Hi Tom', '9-10', 1, 0, 'flam'], ['Rim Shot', '11', 1, 2, 'one'], ['Hand Clap', '12', 1, 3, 'one'], ['Closed Hi-Hat', '13 or 14', 1, 4, 'level'],
  ['Open Hi-Hat', '13 and 14', 1, 4, 'open'], ['Crash Cymbal', '15', 1, 6, 'one'], ['Ride Cymbal', '16', 1, 7, 'one'],
];
export const CLOSED = 7, OPEN = 8;
/** The four lines of the scale lamps, from the bottom: [name, steps in a quarter note]. */
export const SCALES = [['1/16', 4], ['1/32', 8], ['1/8 triplet', 3], ['1/16 triplet', 6]];
export const canShuffle = (scale) => scale < 2;
/** How late every second step comes, in 1/48 of a quarter note (Main Keys 1-7). */
export const lateOf = (scale, shuffle) => [shuffle, shuffle >> 1, 0, 0][scale];
/** The time from the first to the second hit of a flam in ms (Main Keys 9-16), at every tempo. */
export const FLAM_MS = [20, 24, 28, 32, 36, 41, 45, 49];

/** -> { last (1-16), scale, chain, shuffle (0-7), flam (0-7), steps: [{ accent, extAccent, hits: [{ v, accent, flam }], ext: [0-15] }] } */
export function decodePattern(rec) {
  const f = rec[R.flags], feel = rec[R.feel];
  const steps = upTo(STEPS).map((s) => {
    const hits = VOICES.flatMap(([, , set, bit, kind], v) => {
      const b = rec[16 * set + s] >> bit & (kind === 'one' ? 1 : 3);
      if (!b || (v === CLOSED && b === 3) || (v === OPEN && b !== 3)) return [];
      return [{ v, accent: (kind === 'flam' || kind === 'level') && b === 1, flam: kind === 'flam' && b === 3 }];
    });
    const ext = rec[32 + s] | rec[48 + s] << 8;
    return { accent: !!(rec[R.accent + s] & 1), extAccent: !!(rec[R.accent + s] & 2), hits, ext: upTo(16).filter((n) => ext >> n & 1) };
  });
  return { last: (f & 15) + 1, scale: f >> 4 & 3, chain: !!(f & 0x80), shuffle: feel & 7, flam: feel >> 4 & 7, steps };
}
export function encodePattern(p) {
  const rec = new Uint8Array(REC);
  p.steps.forEach((st, s) => {
    rec[R.accent + s] = (st.accent ? 1 : 0) | (st.extAccent ? 2 : 0);
    for (const { v, accent, flam } of st.hits) {
      const [, , set, bit, kind] = VOICES[v], b = kind === 'one' ? 1 : kind === 'open' || (kind === 'flam' && flam) ? 3 : accent ? 1 : 2;
      rec[16 * set + s] = rec[16 * set + s] & ~((kind === 'one' ? 1 : 3) << bit) | b << bit;
    }
    for (const n of st.ext) rec[(n < 8 ? 32 : 48) + s] |= 1 << (n & 7);
  });
  rec[R.flags] = clamp(p.last, 1, 16) - 1 | clamp(p.scale, 0, 3) << 4 | (p.chain ? 0x80 : 0);
  rec[R.feel] = clamp(p.shuffle, 0, 7) | clamp(p.flam, 0, 7) << 4;
  return rec;
}
/** As the unit clears one: 16 steps, no shuffle, Main Key 13 for the flam. */
export const emptyPattern = () => { const r = new Uint8Array(REC); r[R.flags] = 15; r[R.feel] = 0x40; return r; };
export const isEmptyPattern = (rec) => !rec || rec.subarray(0, 80).every((v) => !v);
/** The patterns a bar with pattern i plays: the whole chain it is in, in one group. */
export function chainOf(i, recOf) {
  const linked = (n) => (n & 15) < 15 && !!(recOf(n)[R.flags] & 0x80);
  let a = i, b = i;
  while (a & 15 && linked(a - 1)) a--;
  while (linked(b)) b++;
  return upTo(b - a + 1).map((k) => a + k);
}

// ------------------------------------------------------------------ tracks: [tempo byte, a byte a bar: pattern << 2 | group]
export const TRACKS = BANKS * 4;
export const trackName = (t) => `${['I', 'II'][t >> 2]}-${(t & 3) + 1}`;
export const barOf = (n) => (n & 15) << 2 | n % 48 >> 4;
/** The pattern (0-95) of a bar in track t. */
export const patternAt = (t, bar) => (t >> 2) * 48 + Math.min(2, bar & 3) * 16 + (bar >> 2);
/** Tempo in the track's memory: 37-290, or null. */
export const TEMPO = [37, 290];
export const tempoOfTrack = (rec) => (rec[0] ? 36 + Math.min(rec[0], 254) : null);
export const tempoByte = (bpm) => (bpm ? clamp(bpm, ...TEMPO) - 36 : 0);
export const emptyTrack = () => new Uint8Array(1);
export const barsOf = (rec) => rec.length - 1;

// ------------------------------------------------------------------ the whole memory
/** -> { patterns: [record], tracks: [record], raw }. Tracks that do not fit are empty, as the unit takes them. */
export function parseMemory(image) {
  if (image?.length !== SIZE) throw new Error('Not a memory of this unit: it has the wrong size.');
  const patterns = [], tracks = [];
  for (let k = 0; k < BANKS; k++) {
    const d = image.subarray(k * BANK, (k + 1) * BANK);
    for (let i = 0; i < PER_BANK; i++) {
      const g = i >> 4, p = i & 15, rec = new Uint8Array(REC), f = AT.flags + 8 * p + 2 * g;
      for (let s = 0; s < 16; s++) { for (let n = 0; n < 4; n++) rec[16 * n + s] = d[g << 10 | n << 8 | p << 4 | s]; rec[R.accent + s] = d[C + (g << 8 | p << 4 | s)] & 3; }
      rec[R.flags] = d[f]; rec[R.feel] = d[f + 1];
      patterns.push(rec);
    }
    let from = C;
    for (let t = 0; t < 4; t++) {
      const e = (d[AT.ends + 16 * t] | d[AT.ends + 16 * t + 1] << 8) & 0xfff, end = e < from - 1 || e >= C + BARS ? from - 1 : e;
      tracks.push(u8([d[AT.tempo + 16 * t], ...d.subarray(from, end + 1)].map((v, i) => (i ? v >> 2 : v))));
      from = end + 1;
    }
  }
  return { patterns, tracks, raw: u8(image) };
}
export const usedBars = (m, k) => m.tracks.slice(4 * k, 4 * k + 4).reduce((n, t) => n + barsOf(t), 0);
/** The image of a memory; throws when the tracks of a bank do not fit. */
export function buildMemory(m) {
  const image = m.raw ? u8(m.raw) : new Uint8Array(SIZE);
  for (let k = 0; k < BANKS; k++) {
    const used = usedBars(m, k), d = image.subarray(k * BANK, (k + 1) * BANK);
    if (used > BARS) throw new Error(`Too many bars: the four tracks of ${bankName(k)} hold ${BARS} together, and these are ${used}. Shorten a track.`);
    if (d[AT.mark] === 0x5a || d[AT.mark] === 0xa5) d[AT.mark] = 0; // (switched off while it wrote a track: it would mend one at power on)
    for (let i = 0; i < PER_BANK; i++) {
      const g = i >> 4, p = i & 15, rec = m.patterns[k * PER_BANK + i], f = AT.flags + 8 * p + 2 * g;
      for (let s = 0; s < 16; s++) { for (let n = 0; n < 4; n++) d[g << 10 | n << 8 | p << 4 | s] = rec[16 * n + s]; const a = C + (g << 8 | p << 4 | s); d[a] = d[a] & 0xfc | rec[R.accent + s] & 3; }
      d[f] = rec[R.flags]; d[f + 1] = rec[R.feel];
    }
    let at = C;
    for (let t = 0; t < 4; t++) {
      const rec = m.tracks[4 * k + t];
      for (const bar of rec.subarray(1)) { d[at] = d[at] & 3 | bar << 2; at++; }
      d[AT.ends + 16 * t] = at - 1 & 255; d[AT.ends + 16 * t + 1] = at - 1 >> 8; d[AT.tempo + 16 * t] = rec[0];
    }
  }
  return image;
}
export const emptyMemory = () => ({ patterns: upTo(PATTERNS).map(emptyPattern), tracks: upTo(TRACKS).map(emptyTrack), raw: null });
/** The memory m with bank k from another image of one bank. */
export function withBank(m, k, bank) {
  const image = buildMemory(m);
  image.set(bank, k * BANK);
  return parseMemory(image);
}

// ------------------------------------------------------------------ the editor's copy, a state per open device
export const emptyOf = (what) => (what === 'patterns' ? emptyPattern() : emptyTrack());
export const placeName = (what, i) => (what === 'patterns' ? `Pattern ${patternName(i)}` : `Track ${trackName(i)}`);
export const { stateOf, itemAt, keep, merged, clearEdits, settle, differences } = trCopy({ emptyOf, placeName });
