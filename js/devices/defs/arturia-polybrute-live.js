// Arturia PolyBrute OS 3.1.1: live changes as controllers. NRPN messages change every parameter, on the unit's second USB port only;
// on its first USB port and the MIDI sockets the knobs' controllers do, once "Enable CC on Knobs" is on.

import { valueOf, putValue } from './arturia-polybrute-codec.js';

// controller: [group, place, bipolar] (the unit's table; a Sound A place stands for Sound B too)
const A = (i, bip = 0) => ['A', i, bip];
export const CC = {
  2: A(137), 3: ['C', 22], 5: A(117), 7: A(35), 8: A(43), 10: A(113), 12: A(3), 13: A(120), 14: A(13), 15: A(10), 16: A(11), 17: A(2), 18: A(20), 19: A(23), 21: A(26), 22: A(19), 23: A(29), 24: A(33, 1), 25: A(37), 26: A(41, 1), 27: A(46, 1), 28: A(56), 29: A(65), 30: A(74), 31: A(127),
  65: A(15), 66: A(0, 1), 67: A(109), 68: A(108), 69: A(4), 70: A(5), 71: A(47), 72: A(7, 1), 73: A(107), 75: A(12), 76: A(138), 77: A(16), 78: A(140), 79: A(17), 80: A(18), 81: A(32, 1), 82: A(34), 83: A(31), 85: A(42), 86: A(45), 87: A(39), 90: A(90), 91: A(77), 92: A(105), 93: A(92), 94: A(49), 95: A(58),
  102: A(51), 103: A(54), 104: A(57), 105: A(60), 106: A(63), 107: A(66), 108: A(67), 109: A(69), 112: A(130), 113: A(133), 116: ['Z', 9], 117: ['C', 25], 118: ['Z', 10],
};
const BACK = new Map(Object.entries(CC).map(([cc, [g, i, bip]]) => [g + i, { cc: Number(cc), bip }]));
const MORPH = 3;

/** The controllers that set parameter {group, i} to v, or null when it has none. Those of a sound act on the side the morph is on. */
export function ccFor(ch, group, i, v) {
  const x = BACK.get((group === 'B' ? 'A' : group) + i);
  if (!x) return null;
  const s = 0xb0 | ch; const clip = (n) => Math.max(0, Math.min(127, Math.round(n)));
  if (group !== 'A' && group !== 'B') return [[s, x.cc, clip(v / 258)]];
  return [[s, MORPH, group === 'B' ? 127 : 0], [s, x.cc, x.bip ? clip(64 + (v - 129) / 258) : clip(v / 129)]];
}
/** A knob's controller heard from the unit, put into the preset; false when it is no knob. */
export function applyCc(d, cc, v) {
  const x = CC[cc];
  if (!x) return false;
  const [g, i, bip] = x;
  if (g !== 'A') { putValue(d, g, i, v * 258 + (v >> 6)); return true; }
  putValue(d, valueOf(d, 'C', 22) >= 0x4000 ? 'B' : 'A', i, bip ? (v ? (v - 64) * 258 + 129 : -0x4000) : v * 129);
  return true;
}
