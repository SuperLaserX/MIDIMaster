// Prophet '08, Mopho and Tetra programs as Prophet Rev2 programs (not in the Rev2's manual).
//
// The Rev2's OS 1.2.5 takes a Prophet '08 program (F0 01 23, 03 <439 packed>) into its edit buffer with a converter of its
// own (0x9D0B6BD0, then 0x9D0B6780 for the modulation destinations). p08ToRev2 is that converter with two of its slips
// corrected, so that the sound stays the same: the arpeggiator mode (the OS reads Assign as Random and every mode with
// octaves as Assign) and the sequencer's Slew destination (the OS makes it Mod5 Amt). Run in an emulator of the OS, all
// other values are the same (tools/sequential/check_rev2.mjs lists the two by name).
//
// The same converter also takes one-voice programs (IDs 25, 27, 29), but reads them wrongly: bytes 37-41 set the amp
// envelope and also LFO 1, bytes 42-56 are read as LFOs 2-4 from the wrong place, bytes 57-61 are not read, and the
// oscillator shapes 2 and 3 are not swapped. It does not take the Tetra's ID (26) at all. So voiceToRev2 does not follow
// it: it places a Mopho or Tetra program in the Prophet '08's order by the NRPNs the three units share, and uses the
// proven Prophet '08 rules, with the settings only those units have (sub-oscillator 1, the last destinations) added.
// docs/devices/dsi-rev2.md.
import * as P08 from './dsi-prophet08.js';
import * as MOPHO from './dsi-mopho.js';
import * as TETRA from './dsi-tetra.js';

const LAYER = 1024, P08_LAYER = 200, P08_NAME = 184;
const run = (n, from, to) => Array.from({ length: n }, (_, i) => [from + i, to + i]);
const every3 = (bytes, to) => bytes.map((b, i) => [b, to + 3 * i]);
/** Prophet '08 byte (of a layer) -> Rev2 parameter, copied as it is (and limited to the parameter's maximum). */
const COPY = [
  [0, 0], [1, 2], [3, 8], [4, 10], [5, 1], [6, 3], [8, 9], [9, 11], [10, 17], [11, 18], [13, 14], [14, 16], ...run(5, 15, 22),
  ...every3([20, 21, 22, 23, 24, 25, 26], 32), [27, 27], [28, 29], [29, 28], ...every3([30, 31, 32, 33, 34, 35, 36], 33),
  ...[0, 1, 2, 3].flatMap((k) => [[39 + 5 * k, 61 + k], [40 + 5 * k, 65 + k], [41 + 5 * k, 73 + k]]),
  [57, 30], ...every3([58, 59, 60, 61, 62, 63, 64], 34),
  ...[0, 1, 2, 3].flatMap((k) => [[65 + 3 * k, 77 + k], [66 + 3 * k, 85 + k], [67 + 3 * k, 93 + k]]), ...run(4, 77, 111), ...run(10, 81, 101),
  [91, 130], [92, 131], [93, 20], [94, 138], [98, 31], [99, 123], [100, 136], [101, 137], [102, 12], [103, 13],
  [117, 234], [118, 232], [119, 231], ...run(64, 120, 140),
];
/** Modulation destinations: the Rev2 has Sub at 6, so 6 and up move by one. */
const DESTS = [30, 65, 66, 67, 68, 93, 94, 95, 96, 102, 104, 106, 108, 110, 111, 112, 113, 114];
const SHAPE = [0, 1, 3, 2], LFO_SHAPE = [0, 2, 1], KEY_MODE = [0, 3, 1, 4, 2, 5];
const BPM = 130, SLOP = 21, GLIDE_ON = 19;
const ARP_MODE = [0, 1, 2, 4, 3]; // the Rev2 has Random before Assign, and the octaves apart (133)
/** Seq 2 and 4's Slew: Prophet '08 byte -> Rev2 parameter; 44 there, 53 here. */
const SLEW_AT = [[78, 112], [80, 114]], P08_SLEW = 44, SLEW = 53;

/** A Prophet '08 program (384 bytes) as the Rev2 takes it. `rev2`: {init, take, max} of dsi-rev2.js. */
export function p08ToRev2(s, { init, take, max }) {
  const d = init();
  for (const l of [0, 1]) {
    const at = P08_LAYER * l, o = LAYER * l;
    const from = (b) => s[at + b];
    const set = (w, v) => { d[o + w] = w === BPM && v < 30 ? 30 : Math.min(v, max[w]); };
    for (const [b, w] of COPY) set(w, from(b));
    [2, 7].forEach((b, k) => { // the shape; the pulse's width is a parameter of its own
      const v = from(b);
      set(4 + k, v < 4 ? SHAPE[v] : 4);
      if (v >= 4) set(6 + k, v - 4);
    });
    if (d[o + 8] || d[o + 9]) set(GLIDE_ON, 1);
    set(SLOP, from(12) * 2);
    for (let k = 0; k < 4; k++) {
      const f = from(37 + 5 * k), shape = from(38 + 5 * k);
      set(69 + k, f < 151 ? 0 : 1); set(53 + k, f < 151 ? f : (f - 151) * 9); // 151 and up: a synced step
      set(57 + k, LFO_SHAPE[shape] ?? shape);
    }
    const u = from(95); // 1 voice, all voices, all voices with detune 1-3
    if (u < 5) { set(124, u ? 15 : 0); if (u > 1) set(208, u - 1); }
    set(126, 0); for (const w of [127, 128, 129]) set(w, 127);
    if (from(96) < 6) set(122, KEY_MODE[from(96)]);
    set(139, from(101) ? 0 : 1); // the gated sequence on: Seq Type Gated
    for (let i = 0; i < 16; i++) set(235 + i, s[P08_NAME + i]); // one name for both layers
    for (const w of DESTS) if (d[o + w] > 5) d[o + w]++;
    for (const [b, w] of SLEW_AT) if (from(b) === P08_SLEW) d[o + w] = SLEW;
    const arp = from(97);
    if (arp < 15) { d[o + 132] = ARP_MODE[arp % 5]; d[o + 133] = Math.floor(arp / 5); } else set(132, arp);
  }
  d[LAYER + 254] = 0x42;
  return take(d);
}

// the settings of a Mopho / Tetra program with no Prophet '08 value: destination -> Rev2 destination
const VOICE = {
  'dsi-mopho': { map: MOPHO.MAP, dests: { 44: 0, 45: 6, 46: 0, 47: 53 }, what: 'Audio In' },
  'dsi-tetra': { map: TETRA.MAP, dests: { 44: 0, 45: 6, 46: 0, 47: 0, 48: 53 }, what: 'Feedback' },
};
const P08_BYTES = new Set(P08.MAP.map(([b]) => b));
const DEST_FROM = [[57, 30], [40, 65], [45, 66], [50, 67], [55, 68], [67, 93], [70, 94], [73, 95], [76, 96], [82, 102], [84, 104], [86, 106], [88, 108], [90, 110], [77, 111], [78, 112], [79, 113], [80, 114]];

/** A Mopho or Tetra program (`family`) as a Rev2 program. A Mopho program plays on layer A, as one voice (Unison). */
export function voiceToRev2(s, family, rev2) {
  const { map, dests } = VOICE[family], one = family === 'dsi-mopho';
  const p = P08.initProgram();
  const extra = [0, 1].map(() => ({ dest: [], sub: 0 }));
  for (const l of [0, 1]) {
    const at = P08_LAYER * l, src = one ? 0 : at;
    const raw = new Map(map.map(([b, n]) => [n, s[src + b]]));
    for (const [n, v] of raw) if (P08_BYTES.has(n) && (l === 0 || n < 118 || n > 119)) p[at + n] = v;
    for (const [n, w] of DEST_FROM) if (raw.get(n) in dests) { p[at + n] = 0; extra[l].dest.push([w, dests[raw.get(n)]]); }
    for (const n of [65, 68, 71, 74]) if (p[at + n] > 20) p[at + n] = 0; // (the Mopho's two audio input sources)
    if (p[at + 94] > 4) p[at + 94] = 0; // (its trigger by the audio input)
    extra[l].sub = raw.get(114);
  }
  if (one) { p[118] = 60; p[119] = 0; for (const at of [0, P08_LAYER]) { p[at + 28] = 0; p[at + 95] = 0; p[at + 99] = 1; } } // (one voice, in the middle)
  for (let i = 0; i < 16; i++) p[P08_NAME + i] = s[P08_NAME + i];
  const d = p08ToRev2(p, rev2);
  extra.forEach((x, l) => {
    const o = LAYER * l;
    d[o + 15] = Math.min(127, x.sub);
    for (const [w, v] of x.dest) d[o + w] = v;
  });
  return d;
}

/** The whole program of another unit's sound in the common model (its `extra`), as a Rev2 program with its report; null
 *  for any other sound. */
export function programToRev2(family, s, rev2) {
  if (family === 'dsi-prophet08' && s.length === P08.PROGRAM_SIZE) {
    return { data: p08ToRev2(s, rev2), mapped: ['the whole program'], approximated: [], dropped: [] };
  }
  const v = VOICE[family];
  if (!v || s.length !== (family === 'dsi-mopho' ? MOPHO : TETRA).PROGRAM_SIZE) return null;
  return { data: voiceToRev2(s, family, rev2), mapped: ['the whole program'], approximated: [], dropped: [`Sub Osc 2, ${v.what} and Push It (not on the Rev2)`] };
}

/** A program message of one of those units: {family, data}, or null. */
export function foreignProgram(raw) {
  for (const [family, m] of [['dsi-prophet08', P08], ['dsi-mopho', MOPHO], ['dsi-tetra', TETRA]]) if (m.isProgram(raw) || m.isEdit(raw)) return { family, data: m.decodeProgram(raw).data };
  return null;
}
