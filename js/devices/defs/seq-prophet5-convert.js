// The first Prophet-5's programs on a Prophet-5 Rev4 and back, value for value. The table is the importer in the Rev4's own
// OS 2.1.0 (0x2003464C), which no message reaches; tests/seq-prophet5-convert.test.js holds what that code makes.
// Source: 24 bytes, a knob in bits 0-6 and a switch in bit 7. Rev4: one byte per parameter.

const KNOBS = [43, 45, 47, 49, 44, 46, 48, 50, 17, 40, 15, 9, 14, 8, 16, 18, 13, 21, 26, 33, 32, 0, 1, 2]; // Rev4 parameter of byte n's knob
const SWITCHES = [4, 3, 10, 5, 6, 7, 12, 52, 34, 35, 36, 23, 24, 25, 19, 51, 27, 28, 29, 30, 31, 11]; // of byte n's switch
const GLIDE = 13, KEYBOARD = 19, LFO_AMOUNT = 22, VINTAGE = 37, UNISON = 52, VOICES = 53, DETUNE = 54, MODE = 89;
const ZERO = [LFO_AMOUNT, 38, 39, 41, 42, DETUNE]; // aftertouch, velocity

/** base: the Rev4's basic program. */
export function toRev4(src, base) {
  const d = Uint8Array.from(base);
  KNOBS.forEach((p, n) => { d[p] = src[n] & 0x7f; });
  SWITCHES.forEach((p, n) => { d[p] = src[n] >> 7; });
  for (const p of ZERO) d[p] = 0;
  d[KEYBOARD] *= 2;   // full
  d[VINTAGE] = 42;
  if (d[UNISON]) d[VOICES] = 4; else { d[VOICES] = 0; d[GLIDE] = 0; } // five voices; glide worked only in unison
  return d;
}

/** The other way; dropped: what the first Prophet-5 does not have. */
export function fromRev4(d) {
  const out = new Uint8Array(24), dropped = [];
  KNOBS.forEach((p, n) => { out[n] = d[p] & 0x7f; });
  SWITCHES.forEach((p, n) => { if (d[p]) out[n] |= 0x80; });
  if (d[KEYBOARD] === 1) dropped.push('half keyboard tracking of the filter (full here)');
  if (d[GLIDE] && !d[UNISON]) dropped.push('glide without unison');
  if (d[LFO_AMOUNT]) dropped.push('the LFO\'s initial amount');
  if (d[38] || d[39]) dropped.push('aftertouch');
  if (d[41] || d[42]) dropped.push('velocity');
  if (d[UNISON] && d[DETUNE]) dropped.push('unison detune');
  if (d[MODE]) dropped.push('the second layer');
  return { data: out, dropped };
}
