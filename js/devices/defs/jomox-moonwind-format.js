// The memory and the messages of the Jomox MoonWind (OS 1.11) and MoonWind Mk II (OS 1.12), analog stereo filters with a
// step sequencer. From their own programs, run in an emulator (tools/jomox/moonwind.mjs); docs/devices/jomox-moonwind.md.
//
// F0 31 3F <77 MoonWind, 78 Mk II> <01 preset, 03 sequence> <number, 2 x 7 bits> data F7. A word travels as its bits 13-7 and
// 6-0, so the two top bits never travel: the unit repeats bit 13 in them. The first MoonWind has nothing there. The Mk II keeps
// two values in some words, and loses the top of the upper one: envelopes, noise volume, noise from 512 on, some CV settings.
export const NAME = 8, WORDS = 28, STEPS = 64, TRACKS = 6, SEQ_WORDS = STEPS * TRACKS + 4, SEQS = 32;
export const SINGLE = 2 * WORDS + NAME, SEQ = 2 * SEQ_WORDS + SINGLE, SOUND_AT = 2 * SEQ_WORDS;
/** Where the settings of a sequence stand (words). */
export const AT = { bpm: 384, last: 385, bars: 386, clock: 387 };
export const TYPE = { single: 1, seq: 3 };
export const MODELS = {
  mk1: { key: 'mk1', id: 'jomox-moonwind', name: 'MoonWind', product: 0x77, singles: 512, os: '1.11' },
  mk2: { key: 'mk2', id: 'jomox-moonwind-mk2', name: 'MoonWind Mk II', product: 0x78, singles: 256, os: '1.12' },
};
const u8 = (x) => Uint8Array.from(x);
export const upTo = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i);
export const word = (d, w, base = 0) => d[base + 2 * w] | d[base + 2 * w + 1] << 8;
export const setWord = (d, w, v, base = 0) => { d[base + 2 * w] = v & 255; d[base + 2 * w + 1] = v >> 8 & 255; };
/** What the unit makes of a word that arrived. */
export const arrived = (v) => (v & 0x2000 ? v | 0xc000 : v & 0x3fff);

// ------------------------------------------------------------------ names
export const nameChar = (c) => c >= 32 && c < 127;
export const readName = (d, base = 0) => upTo(NAME).map((i) => { const c = d[base + 2 * WORDS + i]; return nameChar(c) ? String.fromCharCode(c) : ' '; }).join('').trimEnd();
export function writeName(d, text, base = 0) {
  const t = String(text ?? '');
  for (let i = 0; i < NAME; i++) { const c = t.charCodeAt(i); d[base + 2 * WORDS + i] = nameChar(c) ? c : 32; }
  return d;
}

// ------------------------------------------------------------------ messages
const words = (d) => upTo(d.length >> 1).map((i) => d[2 * i] | d[2 * i + 1] << 8);
const split = (list) => list.flatMap((v) => [v >> 7 & 127, v & 127]);
/** d: a preset or a sequence -> its message for place n. The unit stores it there at once. */
export function message(m, n, d) {
  const seq = d.length === SEQ, end = d.length - NAME;
  return u8([0xf0, 0x31, 0x3f, m.product, seq ? TYPE.seq : TYPE.single, n >> 7, n & 127, ...split(words(d.subarray(0, end))), ...split([...d.subarray(end)]), 0xf7]);
}
export const LENGTH = { 1: 8 + 2 * (WORDS + NAME), 3: 8 + 2 * (SEQ_WORDS + WORDS + NAME) };
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x31 && raw[2] === 0x3f && (raw[3] === 0x77 || raw[3] === 0x78);
export const placesOf = (m, type) => (type === TYPE.seq ? SEQS : m.singles);
/** A preset or sequence of model m, else null. -> { seq, n, data } */
export function parse(m, raw) {
  if (!isOwn(raw) || raw[3] !== m.product || raw.length !== LENGTH[raw[4]] || raw[raw.length - 1] !== 0xf7) return null;
  for (let i = 5; i < raw.length - 1; i++) if (raw[i] > 127) return null;
  const seq = raw[4] === TYPE.seq, n = raw[5] << 7 | raw[6], count = (raw.length - 8) / 2 - NAME, d = new Uint8Array(2 * count + NAME);
  for (let i = 0; i < count; i++) setWord(d, i, arrived(raw[7 + 2 * i] << 7 | raw[8 + 2 * i]));
  for (let i = 0; i < NAME; i++) { const at = 7 + 2 * (count + i); d[2 * count + i] = (raw[at] << 7 | raw[at + 1]) & 255; }
  return { seq, n, data: d };
}

// ------------------------------------------------------------------ what the Mk II's messages cannot carry
/** The envelopes and the noise volume: bits 8-14 of these words, of which six bits travel. */
export const CUT_SEVEN = [['FIL attack', 8], ['FIL decay', 9], ['FIL sustain', 10], ['FIL release', 11], ['VCA attack', 12], ['VCA decay', 14], ['VCA sustain', 13], ['VCA release', 15], ['Noise volume', 21]];
/** Names of the settings that would arrive broken in the unit: [] when all is well. */
export function broken(m, d) {
  if (m.key !== 'mk2') return [];
  if (d.length === SEQ) return word(d, AT.clock) >> 8 > 31 ? ['Linked preset'] : [];
  return [...CUT_SEVEN.filter(([, w]) => word(d, w) >> 8 > 31).map(([n]) => n), ...(word(d, 20) >> 4 > 511 ? ['Noise'] : [])];
}
/** Mk II: the settings of which a message carries only some bits: [name, word, first bit, bits of the setting]. */
const PARTLY = [...CUT_SEVEN.map(([n, w]) => [n.startsWith('Noise') ? 'noise volume' : `${n.slice(0, 3)} envelope`, w, 8, 6]), ['noise', 20, 4, 10], ['CV1 amount', 24, 9, 5], ['CV3 amount', 23, 9, 5], ['CV5 amount', 22, 9, 5], ['CV4 target', 27, 12, 2], ['CV6 target', 26, 12, 2]];
const part = (d, [, w, at, bits]) => word(d, w) >> at & (1 << bits) - 1;
/** Mk II: names of the settings that are still as they were read, so that the unit may hold another value. */
export function doubtful(read, d) {
  const list = d.length === SEQ ? [['linked preset', AT.clock, 8, 6]] : PARTLY;
  return [...new Set(list.filter((x) => part(read, x) === part(d, x)).map(([n]) => n))];
}
/** d is an edited copy of what was read: the same name (a sequence: the same steps, more or less) and half of the words. */
export function alike(read, d) {
  if (read.length !== d.length) return false;
  const seq = d.length === SEQ, n = seq ? SEQ_WORDS : WORDS;
  return (seq || readName(read) === readName(d)) && upTo(n).filter((w) => word(read, w) === word(d, w)).length >= n / 2;
}
/** The nearest that can be sent. */
export function sendable(m, d) {
  const out = u8(d);
  if (m.key !== 'mk2') return out;
  if (d.length === SEQ) { const w = word(out, AT.clock); if (w >> 8 > 31) setWord(out, AT.clock, w & 255 | 31 << 8); return out; }
  for (const [, w] of CUT_SEVEN) { const v = word(out, w); if (v >> 8 > 31) setWord(out, w, v & 255 | 31 << 8); }
  const v = word(out, 20); if (v >> 4 > 511) setWord(out, 20, v & 15 | 511 << 4);
  return out;
}

// ------------------------------------------------------------------ start contents: as the unit's own Initialize makes them
export function initSingle(m) {
  const d = new Uint8Array(SINGLE), set = m.key === 'mk2' ? { 0: 256, 1: 256, 6: 127, 7: 127, 8: 64, 9: 32, 10: 80, 11: 16, 26: 1 } : { 0: 256, 1: 256, 6: 511, 7: 511, 8: 128, 9: 64, 10: 160, 11: 32, 26: 0xaa, 27: 0x55 };
  for (const [w, v] of Object.entries(set)) setWord(d, Number(w), v);
  return writeName(d, 'Init Fil');
}
export function initSeq(m) {
  const d = new Uint8Array(SEQ);
  for (let s = 0; s < STEPS; s++) { setWord(d, s * TRACKS, 256); setWord(d, s * TRACKS + 1, 256); }
  setWord(d, AT.bpm, 1200); setWord(d, AT.last, 15); setWord(d, AT.bars, 1); setWord(d, AT.clock, 2);
  d.set(initSingle(m), SOUND_AT);
  return d;
}

// ------------------------------------------------------------------ the controllers, as the programs take them
const LFO_WORD = [12, 14, 13, 15, 17, 16]; // rate, intensity, wave of LFO L, then of LFO R
const signed = (v) => v & 0xffff;
/**
 * One controller into the words of a preset. latch keeps what the first of two numbers said. whole: as the unit does it, with
 * its fault: on the Mk II some controllers write a whole word, and what else is in it becomes 0. -> true when it changed a setting
 */
export function control(m, d, latch, n, v, whole = false) {
  const two = m.key === 'mk2', put = (w, x) => { setWord(d, w, x); return true; };
  const low = (w, x, mask) => put(w, whole ? x : word(d, w) & ~mask | x);
  if (n >= 16 && n <= 19) { if (n & 1) return put(n >> 1 & 1, (latch[n - 1] ?? 0) << 7 | v); latch[n] = v & 3; return false; }
  if (n >= 106 && n <= 109) { if (n & 1) return put(n < 108 ? 18 : 19, signed(v + (latch[n - 1] ? 128 : 0) - 127)); latch[n] = v & 1; return false; }
  const four = two ? { 14: 0, 15: 1, 22: 2, 23: 4, 24: 3, 25: 5 } : { 14: 0, 15: 1, 1: 2, 2: 3, 7: 4, 3: 5 };
  if (n in four) return put(four[n], v << 2);
  if (n === 20 || n === 21) return put(n - 2, signed(2 * v - 127));
  if (n >= 100 && n <= 105) return low(LFO_WORD[n - 100], n === 102 || n === 105 ? Math.min(8, v) : v, 0xff);
  if (n === 110) return low(20, v & 15, 15);
  if (n >= 111 && n <= 114) return put(n - 103, two ? word(d, n - 103) & 0xff00 | v : 2 * v);
  if (n === 115 || n === 116) return low(n - 93, v & 3, 3);
  if (n === 117) return low(21, v & 7, 7);
  if (n === 118) return put(24, two ? word(d, 24) & ~3 | v & 3 : v & 3);
  return false;
}
