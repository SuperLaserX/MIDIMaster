// Yamaha PSS-480 / PSS-580 / PSS-680: the SysEx messages and what they hold, from the units' own programs (65C02, run in
// tools/yamaha/pss480_board.mjs) and checked against them (tests/yamaha-pss480-emu.test.js); docs/devices/yamaha-pss480.md. No DOM.
//
//   F0 43 76 kind  <number> <bytes>  sum F7     number and bytes as two nibbles, high first; the nibbles and sum make 0 (mod 128)
//   kind 0 a user voice (number 0-4, 32 bytes), 1 the song memory (5 songs, 5025 bytes), 2 an accompaniment memory (number 0-4,
//   200 bytes and its tempo), 3 the Custom Drummer pattern (341 bytes)
//
// A message with a wrong sum or a wrong length is dangerous: the unit then puts the factory voice back, or empties the memory it was
// for. So nothing here builds or passes on such a message (refuse()).

export const seq = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
export const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
export const VOICE = 32, BANKS = 5, SONG = 5025, ACCOMP = 201, DRUMS = 341;
export const KINDS = {
  voice: { code: 0, count: BANKS, size: VOICE },
  song: { code: 1, count: 1, size: SONG },
  accomp: { code: 2, count: BANKS, size: ACCOMP },
  drums: { code: 3, count: 1, size: DRUMS },
};
const ORDER = ['voice', 'song', 'accomp', 'drums'];
const nibbles = (d) => { const o = []; for (const b of d) o.push(b >> 4, b & 15); return o; };
const sumTo0 = (list) => { let s = 0; for (const v of list) s += v; return -s & 127; };

export function message(kind, i, d) {
  const K = KINDS[kind];
  if (!(i >= 0 && i < K.count) || d?.length !== K.size) throw new Error(`No ${kind} ${i} of ${d?.length} bytes`);
  const body = nibbles([i, ...d]);
  return Uint8Array.from([0xf0, 0x43, 0x76, K.code, ...body, sumTo0(body), 0xf7]);
}
export const isData = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] === 0x76;
/** { kind, i, data } of a whole message with a right sum, else null. */
export function parse(raw) {
  if (!isData(raw)) return null;
  const kind = ORDER[raw[3]], K = KINDS[kind];
  if (!K || raw.length !== 8 + 2 * K.size || raw[raw.length - 1] !== 0xf7) return null;
  const body = Array.from(raw.slice(4, -2));
  if (body.some((v) => v > 15) || sumTo0(body) !== raw[raw.length - 2]) return null;
  const i = body[0] << 4 | body[1];
  if (i >= K.count) return null;
  return { kind, i, data: Uint8Array.from({ length: K.size }, (_, k) => body[2 + 2 * k] << 4 | body[3 + 2 * k]) };
}
/** Why a message must not go to the unit, or null. */
export function refuse(raw) {
  if (raw?.[0] === 0xff) return 'System reset is not sent to this keyboard.';
  return isData(raw) && !parse(raw) ? 'This message is damaged or cut short. The keyboard would empty the memory it is for, so it is not sent.' : null;
}

// ------------------------------------------------------------------ the memories the editor keeps as they are
/** The songs that hold something: a byte each, a bit for a recorded track. */
export const songsUsed = (d) => seq(5).filter((i) => d[5000 + i]);
export const songWord = (d) => { const n = songsUsed(d).length; return n ? `${n} of 5 songs` : 'empty'; };
export const accompWord = (d) => (d[200] ? `${d[200]} BPM` : 'empty');

// ------------------------------------------------------------------ the Custom Drummer pattern
// 0 beats - 1 (bits 0-2), bit 3 triplets while recording; 1-32 the sound of a row (bits 0-5; bit 6 the soft level, bit 7 a roll; 0 a free
// row); 33-64 a row's beats in triplets (bit 7 = beat 1); 65-320 a row's 8 beats, a byte each: bit 7 is the first of 8 steps (6 in
// triplets: bits 7, 6, 5, 3, 2, 1; the program skips bits 4 and 0); 321-324 levels: hits, rolls, soft hits, soft rolls (0-31); 325-340 marks of the first 16 rows (0 for a rhythm's own hits).
export const ROWS = 32, SOUND_AT = 1, TRIPLET_AT = 33, STEPS_AT = 65, LEVEL_AT = 321, MARK_AT = 325, BEATS = 8, TICKS = 24;
export const SOFT = 0x40, ROLL = 0x80;
export const beatsOf = (d) => (d[0] & 7) + 1;
export const isTriplet = (d, row, beat) => !!(d[TRIPLET_AT + row] >> (7 - beat) & 1);
/** The bit of a step in its beat. */
export const stepBit = (step, triplet) => 7 - step - (triplet && step > 2 ? 1 : 0);
/** The steps of a row that are on: [{ tick }], 24 ticks a beat. */
export function hitsOf(d, row, beats = BEATS) {
  const out = [];
  for (let b = 0; b < beats; b++) {
    const t = isTriplet(d, row, b), cell = d[STEPS_AT + row * BEATS + b];
    for (let k = 0; k < (t ? 6 : 8); k++) if (cell >> stepBit(k, t) & 1) out.push(b * TICKS + k * (t ? 4 : 3));
  }
  return out;
}
export function initDrums() {
  const d = new Uint8Array(DRUMS);
  d[0] = 7; d.set([7, 10, 5, 7], LEVEL_AT);
  return d;
}
export function tidyDrums(d) {
  const o = Uint8Array.from({ length: DRUMS }, (_, i) => d[i] ?? 0);
  o[0] = o[0] & 15 || 8; // the unit takes 0 for an empty pattern of 8 beats: one beat always goes with bit 3
  for (let i = 0; i < 4; i++) o[LEVEL_AT + i] = Math.min(31, o[LEVEL_AT + i]);
  return o;
}
export function drumsWord(d) {
  const n = seq(ROWS).reduce((a, r) => a + (d[SOUND_AT + r] ? hitsOf(d, r, beatsOf(d)).length : 0), 0), b = beatsOf(d);
  return `${b} beat${b > 1 ? 's' : ''}, ${n ? `${n} hits` : 'no hits'}`;
}
