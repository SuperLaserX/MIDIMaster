// Nord Lead 4 (OS 1.32): the field tables of its OS, [id, default, highest value, bits, morph sources (1 wheel, 2 velocity,
// 4 to 256 the seven Impulse Morphs), controller], and how its OS turns sounds of formats 6 and 7 into today's.
// Offsets in the OS, and how this was read: docs/devices/clavia-nordlead4.md.
import { nordFormat, getU, getS, putU, range } from './clavia-nordlead4-core.js';

export const SOUND = [
  [0, 2, 4, 3, 508, 17], [1, 0, 2, 2, 508, 15], [2, 0, 127, 7, 511, 5], [3, 0, 3, 2, 0, 56], [4, 2, 5, 3, 508, 20], [5, 0, 5, 3, 508, 21], [6, 0, 1, 1, 0, 83],
  [7, 0, 1, 1, 0, 59], [8, 50, 127, 7, 511, 19], [9, 60, 120, 7, 511, 22], [10, 0, 1, 1, 0, 2], [11, 0, 17, 5, 511, 3], [12, 2, 5, 3, 508, 85], [13, 0, 6, 3, 508, 24],
  [14, 0, 1, 1, 0, 12], [15, 0, 1, 1, 0, 13], [16, 50, 127, 7, 511, 23], [17, 60, 120, 7, 511, 25], [18, 0, 1, 1, 0, 18], [19, 0, 17, 5, 511, 14], [20, 0, 127, 7, 511, 26],
  [21, 64, 127, 7, 511, 27], [22, 60, 120, 7, 511, 29], [23, 0, 6, 3, 508, 28], [24, 0, 1, 1, 0, 109], [25, 0, 1, 1, 0, 6], [26, 1, 6, 3, 508, 30], [27, 0, 0, 3, 508, -1],
  [28, 0, 127, 7, 508, 49], [29, 0, 1, 1, 0, 34], [30, 0, 6, 3, 508, 31], [31, 60, 120, 7, 511, 78], [32, 60, 120, 7, 511, 33], [33, 0, 5, 3, 508, 105], [34, 0, 127, 7, 511, 69],
  [35, 0, 127, 7, 511, 8], [36, 0, 127, 7, 511, 73], [37, 64, 127, 7, 511, 36], [38, 127, 127, 7, 511, 37], [39, 5, 127, 7, 511, 72], [40, 0, 1, 1, 0, 35], [41, 0, 127, 7, 511, 38],
  [42, 64, 127, 7, 511, 39], [43, 0, 127, 7, 511, 40], [44, 16, 127, 7, 511, 41], [45, 1, 6, 3, 508, 44], [46, 0, 3, 2, 508, 46], [47, 0, 1, 1, 0, 45], [48, 0, 0, 1, 0, -1],
  [49, 0, 127, 7, 511, 47], [50, 84, 127, 7, 511, 74], [51, 0, 127, 7, 511, 42], [52, 60, 120, 7, 511, 43], [53, 89, 127, 7, 511, 71], [54, 0, 3, 2, 508, 16], [55, 0, 1, 1, 0, 112],
  [56, 0, 4095, 12, 0, -1], [57, 0, 4095, 12, 0, -1], [58, 0, 4095, 12, 0, -1], [59, 0, 4095, 12, 0, -1], [60, 0, 1, 1, 0, 91], [61, 0, 1, 1, 508, 90], [62, 0, 3, 2, 511, 88],
  [63, 0, 4, 3, 508, 89], [64, 0, 1, 1, 0, 92], [65, 0, 1, 1, 0, 93], [66, 64, 127, 7, 511, 9], [67, 0, 1, 1, 0, 86], [68, 0, 9, 5, 509, 87], [69, 0, 1, 1, 0, 54],
  [70, 0, 1, 1, 508, -1], [71, 2, 12, 4, 0, 118], [72, 0, 59, 7, 508, 117], [73, 1, 1, 1, 0, 60], [74, 60, 120, 7, 511, 61], [75, 0, 127, 7, 511, 62], [76, 0, 1, 0, 0, -1],
  [77, 0, 0, 44, 0, -1],
];
export const FX = [
  [0, 0, 1, 1, 0, 97], [1, 0, 1, 2, 0, 51], [2, 0, 16, 5, 509, 57], [3, 0, 0, 7, 0, -1], [4, 64, 127, 7, 511, 76], [5, 0, 3, 2, 508, 79], [6, 1, 3, 3, 508, 96],
  [7, 0, 0, 7, 0, -1], [8, 0, 1, 1, 0, 52], [9, 2, 5, 4, 508, 53], [10, 0, 127, 7, 511, 55], [11, 0, 1, 1, 0, 50], [12, 64, 127, 7, 511, 94], [13, 0, 127, 14, 511, 77],
  [14, 0, 0, 15, 0, -1],
];
// The program places of the slots (7 to 10) are not part of a performance: the unit sends no bits for them.
export const PERF = [
  [0, 0, 3, 2, 0, 119], [1, 1, 15, 4, 0, 115], [2, 90, 270, 9, 0, -1], [3, 0, 1, 1, 0, -1], [4, 60, 127, 7, 0, -1], [5, 0, 1, 1, 0, 58], [6, 60, 127, 0, 0, -1],
  [7, 0, 395, 0, 0, -1], [8, 0, 395, 0, 0, -1], [9, 0, 395, 0, 0, -1], [10, 0, 395, 0, 0, -1], [11, 2, 4, 3, 0, -1], [12, 0, 1, 1, 0, -1], [13, 0, 1, 1, 0, -1],
  [14, 0, 0, 27, 0, -1],
];

// ---- older sounds, on the bits of a sound (2048) and its effects (472)
const ATTACK_7 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 5, 6, 7, 8, 9, 10, 10, 11, 12, 13, 14, 15, 15, 16, 17, 18, 19, 20, 21, 21, 22, 23, 24, 25, 26, 26, 27, 28, 29, 30, 31, 31, 32, 33, 34, 35, 36, 36, 37, 38, 39, 40, 41, 42, 42, 43, 44, 45, 46, 47, 47, 48, 49, 50, 51, 52, 52, 53, 54, 55, 56, 57, 58, 58, 59, 60, 61, 62, 63, 63, 64, 65, 66, 67, 68, 69, 69, 70, 71, 72, 73, 73, 74, 75, 76, 77, 78, 79, 79, 80, 81, 82, 83, 84, 85, 85, 86, 87, 88, 89, 90, 91, 91, 92, 93, 93, 94, 95, 96, 97, 98, 99, 100, 101];
const ARP_7 = [11, 11, 11, 12, 12, 13, 13, 13, 14, 14, 15, 15, 15, 16, 16, 17, 17, 18, 18, 19, 19, 19, 20, 20, 21, 21, 22, 22, 23, 23, 24, 25, 25, 26, 27, 29, 30, 31, 32, 33, 35, 36, 37, 39, 40, 41, 43, 44, 45, 46, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 61, 63, 64, 66, 67, 68, 70, 71, 72, 73, 74, 75, 76, 76, 77, 78, 79, 80, 81, 81, 82, 83, 84, 84, 85, 86, 86, 87, 88, 88, 89, 89, 90, 91, 92, 93, 94, 95, 95, 96, 97, 98, 98, 99, 100, 100, 101, 101, 102, 102, 103, 103, 104, 104, 105, 105, 105, 106, 106, 106, 107, 107, 107, 108];
const LISTS = [[87, 7, 7], [24, 5, 4]];
const SOUND_LIST = { at: 388, id: 7, size: 19, most: 87 }, FX_AT = 2048, FX_LIST = { at: FX_AT + 83, id: 4, size: 16, most: 24 };
const entry = (s, L, cBits, n) => { const p = L.at + cBits + n * L.size; return { id: getU(s, p, L.id), source: getU(s, p + L.id, 4), at: p + L.id + 4 }; };
/** A value and its changes through a new response curve. */
const curve = (s, at, id, list) => {
  const v = getU(s, at, 7), n = Math.min(SOUND_LIST.most, getU(s, SOUND_LIST.at, 7));
  putU(s, at, 7, list[v]);
  for (let i = 0; i < n; i++) {
    const e = entry(s, SOUND_LIST, 7, i); if (e.id !== id) continue;
    const x = getS(s, e.at, 8);
    if (e.source < 2) { const y = v + x, z = Math.min(127, Math.abs(y)); putU(s, e.at, 8, ((y < 0 ? -list[z] : list[z]) - list[v]) & 255); } else putU(s, e.at, 8, list[x & 127]);
  }
};
const STEPS = {
  6: (s) => { if (getU(s, 294, 1) && getU(s, 302, 1) && !getU(s, 310, 1)) putU(s, 302, 1, 0); }, // the arpeggiator's Impulse Sync needs the Master Clock
  7: (s) => {
    curve(s, 144, 36, ATTACK_7); curve(s, 303, 66, ARP_7);
    // the reverb had a Dry / Wet of its own (field 7)
    const reverb = getU(s, FX_AT + 46, 1), count = Math.min(24, getU(s, FX_LIST.at, 5)), keep = [];
    if (reverb) putU(s, FX_AT + 15, 7, getU(s, FX_AT + 27, 7));
    putU(s, FX_AT + 27, 7, 0);
    for (let i = 0; i < count; i++) { const e = entry(s, FX_LIST, 5, i); if (e.id !== (reverb ? 4 : 7)) keep.push([e.id === 7 ? 4 : e.id, e.source, getU(s, e.at, 8)]); }
    if (keep.length === count && !(reverb && keep.length)) return;
    putU(s, FX_LIST.at, 5, keep.length);
    keep.forEach(([id, source, v], i) => { const p = FX_LIST.at + 5 + 16 * i; putU(s, p, 4, id); putU(s, p + 4, 4, source); putU(s, p + 8, 8, v); });
  },
};
const upgrade = (bits, v) => { const s = bits.slice(); for (let i = v; i < 8; i++) STEPS[i](s); return s; };
/** Format 9 of a performance starts with the keyboard octave in the middle. */
const upgradePerf = (bits) => { const s = bits.slice(); putU(s, 24, 3, 2); return s; };

export const D = nordFormat({ model: 0x24, sound: SOUND, fx: FX, perf: PERF, version: 8, perfVersion: 9, oldest: 6, upgrade, upgradePerf, lists: LISTS });

// ---- Chord Memory: four fields of 12 bits, bit k of field w = an interval of 12 w + k + 1 semitones above the played key
const CHORD = 56;
export const chordOf = (d) => range(48).filter((n) => (D.valueOf(d, CHORD + Math.floor(n / 12)) >> (n % 12)) & 1).map((n) => n + 1);
export const setChord = (d, list) => range(4).forEach((w) => D.setValue(d, CHORD + w, list.reduce((m, n) => (n > 0 && Math.floor((n - 1) / 12) === w ? m | (1 << ((n - 1) % 12)) : m), 0)));
