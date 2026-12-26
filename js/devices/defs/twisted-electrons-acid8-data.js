// Twisted Electrons ACID8 MKII, firmware 3.0: its editor messages and what it keeps (docs/devices/twisted-electrons-acid8.md).
// Every editor message is a note-off on channel 16: 8F, note = which value, velocity = the value. The unit answers in the
// same form. A note-on with velocity 0 on channel 16 is the same to it. No DOM.

export const NAME = 'ACID8', STEPS = 16, PATTERNS = 128, PER_BANK = 16, CHAINS = 5, WAVE = 200, WAVES = 4;
export const PATTERN_SIZE = 21, CHAIN_SIZE = 9;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const note = (n, v) => [0x8f, n, v];

/** The first note of the messages for steps 1 to 16. */
export const STEP = { pitch: 0, octave: 16, rest: 32, slide: 48, accent: 64, skip: 80 };
export const MSG = {
  chain: 96, low: 97, high: 98, nothing: 99, firmware: 100, major: 101, minor: 102, swing: 103, shape: 104, envPitch: 105, chainDump: 106, slot: 107, bank: 108,
  indexLow: 109, waveDump: 110, indexHigh: 111, valueLow: 112, valueHigh: 113, waveTarget: 114, option: 115, patternDump: 116, playhead: 117, chainStep: 118, maskLow: 126, maskHigh: 127,
};
export const MAGIC = 81;
/** Option messages (note 115): what the unit's power-on key combinations do. */
export const OPTION = { channelIn: 4, channelOut: 5, syncOut: 6, bright: 7, thru: 8 };

// ------------------------------------------------------------------ a pattern, in the 21 bytes the unit keeps
//   0-7 pitches (4 bits, the even step low)   8, 9 rest   10, 11 slide   12, 13 accent   14-17 octaves (2 bits)
//   18 swing (bits 0-2), shape (bits 3, 4, 6, 7), envelope to pitch (bit 5)   19, 20 skip
const FLAG = { rest: 8, slide: 10, accent: 12, skip: 19 };
export const place = {
  pitch: (i) => ({ offset: i >> 1, shift: (i & 1) * 4, bits: 4 }),
  octave: (i) => ({ offset: 14 + (i >> 2), shift: (i & 3) * 2, bits: 2 }),
  ...Object.fromEntries(Object.entries(FLAG).map(([k, at]) => [k, (i) => ({ offset: at + (i >> 3), shift: i & 7, bits: 1 })])),
  swing: () => ({ offset: 18, shift: 0, bits: 3 }), envPitch: () => ({ offset: 18, shift: 5, bits: 1 }),
};
const read = (d, { offset, shift, bits }) => (d[offset] >> shift) & ((1 << bits) - 1);
const write = (d, { offset, shift, bits }, v) => { const m = ((1 << bits) - 1) << shift; d[offset] = (d[offset] & ~m) | ((v << shift) & m); };
export const readShape = (d) => { const b = d[18]; return ((b >> 3) & 3) | ((b >> 4) & 12); };
export const writeShape = (d, v) => { d[18] = (d[18] & 0x27) | ((v & 3) << 3) | ((v & 12) << 4); };
export const get = (d, key, i = 0) => (key === 'shape' ? readShape(d) : read(d, place[key](i)));
export const set = (d, key, i, v) => (key === 'shape' ? writeShape(d, v) : write(d, place[key](i), v));
export const initPattern = () => new Uint8Array(PATTERN_SIZE).fill(0b01010101, 14, 18);
const VALUES = [...Object.keys(STEP).flatMap((k) => upTo(STEPS).map((i) => [STEP[k] + i, k, i])), [MSG.swing, 'swing', 0], [MSG.shape, 'shape', 0], [MSG.envPitch, 'envPitch', 0]];
const BY_NOTE = new Map(VALUES.map((x) => [x[0], x]));
export const isPatternNote = (n) => BY_NOTE.has(n);
/** Take one of the unit's pattern values into d; false when the note is none. */
export function takePattern(d, n, v) {
  const x = BY_NOTE.get(n); if (!x) return false;
  set(d, x[1], x[2], ['rest', 'slide', 'accent', 'skip', 'envPitch'].includes(x[1]) ? (v ? 1 : 0) : x[1] === 'pitch' ? Math.min(v, 12) : v); return true;
}
export const patternMessage = (d, key, i = 0) => note(key in STEP ? STEP[key] + i : MSG[key], get(d, key, i));
/** All 99 values (steps in order, so that a pattern that plays changes step by step). */
export const patternMessages = (d) => [...upTo(STEPS).flatMap((i) => Object.keys(STEP).map((k) => patternMessage(d, k, i))), ...['swing', 'shape', 'envPitch'].map((k) => patternMessage(d, k))];
export const selectPattern = (n) => [note(MSG.bank, n >> 4), note(MSG.slot, n & 15)];

// ------------------------------------------------------------------ a chain: eight patterns and which steps play
export const initChain = () => Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 1]);
export function takeChain(d, n, v) {
  if (n >= MSG.chainStep && n < MSG.chainStep + 8) d[n - MSG.chainStep] = v; else if (n === MSG.maskLow) d[8] = (d[8] & 0x80) | v; else if (n === MSG.maskHigh) d[8] = (d[8] & 0x7f) | (v ? 0x80 : 0); else return false;
  return true;
}
/** The half that is not empty first: a chain without any step gets step 1 from the unit. */
export function maskMessages(m) { const low = note(MSG.maskLow, m & 0x7f), high = note(MSG.maskHigh, m >> 7); return m & 0x7f ? [low, high] : [high, low]; }
export const chainMessages = (d) => [...upTo(8).map((i) => note(MSG.chainStep + i, d[i] & 0x7f)), ...maskMessages(d[8] || 1)];

// ------------------------------------------------------------------ the four user waves: 200 samples of 8 bits
const at = (i) => (i < 128 ? note(MSG.indexLow, i) : note(MSG.indexHigh, i - 127));
/** The largest value MIDI carries is 254. */
export const waveSample = (v) => Math.max(0, Math.min(254, Math.round(v)));
export const waveMessages = (w, target, only = null) => [note(MSG.waveTarget, target), ...upTo(WAVE).filter((i) => !only || only.includes(i)).flatMap((i) => { const v = waveSample(w[i]); return [at(i), v < 128 ? note(MSG.valueLow, v) : note(MSG.valueHigh, v - 127)]; })];
export const frameToWave = (f) => Uint8Array.from(f, (x) => waveSample(x * 127 + 127));
export const waveToFrame = (w) => Float32Array.from(w, (v) => Math.max(-1, Math.min(1, (v - 127) / 127)));

// ------------------------------------------------------------------ files: the unit has no file form, so the editor's own message
export const KIND = { pattern: 0, chain: 1, wave: 2 };
const MARK = [0xf0, 0x7d, 0x41, 0x38], SIZE = [PATTERN_SIZE, CHAIN_SIZE, WAVE], COUNT = [PATTERNS, CHAINS, WAVES];
/** After the kind: the place + 1 in two bytes of 7 bits (0: it names no place), then the data in halves of 4 bits. */
export const wrap = (kind, n, d) => Uint8Array.from([...MARK, kind, ((n ?? -1) + 1) >> 7, ((n ?? -1) + 1) & 127, ...Array.from(d.slice(0, SIZE[kind])).flatMap((b) => [b >> 4, b & 15]), 0xf7]);
export function unwrap(raw) {
  if (!raw || !MARK.every((b, i) => raw[i] === b)) return null;
  const kind = raw[4], size = SIZE[kind]; if (!size || raw.length !== 8 + size * 2) return null;
  if (Array.from(raw.slice(7, -1)).some((b) => b > 15)) return null;
  const n = ((raw[5] << 7) | raw[6]) - 1; if (n >= COUNT[kind]) return null;
  return { kind, place: n < 0 ? null : n, data: Uint8Array.from({ length: size }, (_, i) => (raw[7 + 2 * i] << 4) | raw[8 + 2 * i]) };
}
