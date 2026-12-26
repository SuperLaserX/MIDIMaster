// Sequential Prophet X / Prophet XL (2018; 8 voices, 16 in 16-voice mode, 61 / 76 keys): per voice two digital
// oscillators and two sampled instruments (from the 150 GB library on the instrument's own drive), the stereo analog
// low-pass filter, four envelopes, four LFOs, sixteen mod slots and five fixed mods, two effects, unison with chord memory,
// an arpeggiator and a 64-step polyphonic sequencer of up to six notes a step; two layers (A / B: Stack or Split); 12
// banks of 128 programs (U1-U4, F1-F4, A1-A4) of 4096 bytes. Everything comes from its own Main OS 2.2.2 (the readable
// PIC32MZ record of PxUpdate_V2.2.2.0.0.bin: re/sequential/prophetx) through the generated seq-prophetx-data.js
// (tools/sequential/prophetx_extract.mjs): each parameter's range, default, name and the text the Prophet X shows for each
// value; the bytes the OS names nowhere followed into its code and the audio processor's (the x86-64 QNX record: the ones
// they use named from what they do, the rest kept with the evidence). What the OS does with what it receives (the receive
// clamp, the load with its format upgrade, keyboard check and instrument checks, the setter's follow-ups, the dumps'
// framing, the requests, the instrument names reply, the MIDI input) was run in an emulator of the OS
// (tools/sequential/px_emu.py, check_prophetx.mjs). The X and the XL run the same OS and answer the identity request
// alike. docs/devices/seq-prophetx.md.
//
// SysEx (F0 01 30 ...): 05 bank program request, 06 edit buffer request, 0E globals request, 68 sample name request; 02
// bank program <4683 packed: 4096 bytes>, 03 <4683> the edit buffer, 0F <35 bytes> the globals, 69 the instrument names, 5C
// <320> the play lists (taken whole only from a second 5C: below), 5D play list request. Identity reply F0 7E ch 06 02 01
// 30 01 00 00 02 02 02 F7 (2.2.2), then NRPN 4191 = the Voices setting. F0 7E <device> 08 01 tt ... F7: a MIDI Tuning
// Standard dump into alternative tuning tt 1-64, taken and sent (seq-prophetx-tuning.js).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { DSI, packMS, unpackMS, nrpn, isIdentityRequest, pitchOf } from './dsi-common.js';
import { programList } from '../generic/program-list.js';
import { LISTS, PROGRAM, DESCRIPTOR, POLY, CATEGORIES, BANKS as INST_BANKS, GLOBALS as GLOBAL_ROWS, KEPT, FACTORY, MOD_DESTS, RENUMBER } from './seq-prophetx-data.js';
import { TUNING_SIZE, TUNING_SLOTS, TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, tuningFrame, isTuning, decodeTuning, tuningName, setTuningName,
  tuningRequest, isTuningRequest, storedTuning, tuningToCommon, tuningFromCommon } from './seq-prophetx-tuning.js';
import { dsiCable, dsiParam, dsiControl } from './unit-setup-common.js';

export const ID = 0x30;
/** A layer's parameters (the edit buffer's 16-bit words, 0x8000046C) and a layer's bytes in a dump or the flash. */
export const COUNT = 1719;
export const LAYER = 2048;
export const PROGRAM_SIZE = 4096;
export const NAME_AT = 418;
const NAME_LENGTH = 20;
export const INST_AT = [34, 99]; // bank, number, type, then the 16-character instrument name
const INST_NAME = 16;
/** The 16-bit sample points: the word holds 0-999; a dump and the flash carry its high byte, then its low byte. */
export const SIXTEEN = [7, 9, 11, 13, 15, 72, 74, 76, 78, 80];
const BPM_AT = 386, VOICES_AT = 408, AB_AT = 407, SPLIT_AT = 409, UNISON_AT = 358, UNISON_MODE_AT = 360, ARP_AT = 388, STACK = 2;
const SEQ_AT = 439, STEPS = 64, LANES = 6, BIT7 = 0x80;
/** Program-level settings the OS reads from layer A (A/B Mode, Split Point; Voices, which a load copies into layer B; the
 *  saved edit layer, the keyboard it was stored on, the format, which a load sets to 7 in both). */
const A_ONLY = [AB_AT, VOICES_AT, SPLIT_AT, 374, 378, 410];
const BANKS = [[0, 'U1'], [1, 'U2'], [2, 'U3'], [3, 'U4'], [4, 'F1'], [5, 'F2'], [6, 'F3'], [7, 'F4'], [8, 'A1'], [9, 'A2'], [10, 'A3'], [11, 'A4']];
const progLabel = (b, i) => `${BANKS[b]?.[1] ?? b + 1} P${String(i + 1).padStart(3, '0')}`;
const ch = (ctx) => ctx?.channel ?? 0;
const at = (layer, p) => LAYER * layer + p;
const isSixteen = (p) => SIXTEEN.includes(p);

// ------------------------------------------------------------------ words <-> dump bytes
/** A layer's 1719 parameter values (the 16-bit points whole) from the dump bytes. */
export function wordsOf(d, layer) {
  const w = new Uint16Array(COUNT);
  for (let p = 0; p < COUNT; p++) w[p] = d[at(layer, p)];
  for (const p of SIXTEEN) { w[p] = (d[at(layer, p)] << 8) | d[at(layer, p + 1)]; }
  return w;
}
export function putWords(d, layer, w) {
  for (let p = 0; p < COUNT; p++) d[at(layer, p)] = w[p] & 0xff;
  for (const p of SIXTEEN) { d[at(layer, p)] = (w[p] >> 8) & 0xff; d[at(layer, p + 1)] = w[p] & 0xff; }
  return d;
}

// ------------------------------------------------------------------ what the OS does to a program it takes
/** The program's format (410; 7 in OS 2.2.2): a load brings an older program up to date (upgradeLayers). The Prophet X
 *  shows it nowhere. */
export const VERSION_AT = 410, VERSION = 7;
/** The keyboard the program was stored on (378): the store writes the unit's own (global 39, 0 Prophet X, 1 Prophet XL,
 *  which the OS sets from its key scan), and a load on the other keyboard resets layer A's Velocity Curve and layer B's
 *  Pressure Curve (0x9D040418 / 0x9D046E4C; the OS sets those two, not both of each layer). */
export const MODEL_AT = 378;
const VEL_CURVE_AT = 375, PRESSURE_CURVE_AT = 376;
/** The receive clamp (0x9D04D6D4): each parameter of both layers over its maximum -> its default; BPM under 30 -> 120. */
function clampWords(w) {
  for (let p = 0; p < COUNT; p++) if (w[p] > DESCRIPTOR.max[p]) w[p] = DESCRIPTOR.def[p];
  if (w[BPM_AT] < 30) w[BPM_AT] = 120;
  return w;
}
const viaWords = (fn) => (d) => { for (const layer of [0, 1]) { const w = wordsOf(d, layer); fn(w, layer); putWords(d, layer, w); } return d; };
/** Both layers' words at once ([layer A, layer B]), written back into the bytes. */
const viaLayers = (d, fn) => { const L = [wordsOf(d, 0), wordsOf(d, 1)]; fn(L); putWords(d, 0, L[0]); putWords(d, 1, L[1]); return d; };
export const clampProgram = viaWords(clampWords);

// The format upgrade 0x9D03F6D0 (format), run with layer A's format at every program load and received edit buffer,
// before the instrument checks. Each step from the program's format on runs, on both layers unless said:
//   0: Stretch Tune 0 -> 24; the effect types renumbered (FX_V0); Clock Divide over 10 -> 10; the instrument numbers of
//      types 2, 5, 9 and 15 through the OS's tables (RENUMBER; a number past a table's end reads the OS's stack: a format
//      0 program cannot hold one, so the editor keeps it);
//   1: layer A only (an OS slip): type 14's instruments 14 and 15 swapped;
//   2: Stretch Tune + 36, 120 at most;
//   3: Unison Mode 16 (the old Chord) -> 32;
//   4: the 27 mod destinations (Envelope 3 / 4, LFO 1-4, Mod 1-16, the fixed mods) over 10 + 2, then over 36 + 2 (four
//      new destinations); the effect types over 7 + 1;
//   5: Sample Vel 1 (the old On) -> 0 (On), any other (the old Off) -> the velocity layers of the instrument the OS has
//      loaded: the record of layer A's instrument 1 for both layers' Instrument 1, layer B's instrument 2 for both layers'
//      Instrument 2 (OS slips: and the records are still the previous program's, as the instrument checks come after);
//   6: the instruments' names cleared (the instrument check fills them in again);
// then the format is 7 in both layers. Run in unicorn on random programs of every format (check_prophetx.mjs).
const FX_V0 = { 1: 2, 2: 3, 3: 9, 4: 1, 5: 4, 8: 5, 9: 10, 10: 13 };
const DESTS = [250, 251, 256, 268, 280, 292, ...Array.from({ length: 16 }, (_, i) => 332 + i), 349, 351, 353, 355, 357];
/** records: the velocity layers of the OS's four instrument records (0x80037D3C: layer A's instrument 1 and 2, layer B's
 *  1 and 2); null where unknown (Sample Vel then stays). */
export function upgradeLayers(L, records = [5, 5, 5, 5]) {
  const v = L[0][VERSION_AT];
  if (v < 1) {
    for (const w of L) {
      for (const p of [57, 122]) if (w[p] === 0) w[p] = 24;
      for (const p of [183, 193]) if (FX_V0[w[p]] != null) w[p] = FX_V0[w[p]];
      if (w[387] > 10) w[387] = 10;
      for (const k of [0, 1]) { const t = RENUMBER[w[36 + 65 * k]], n = w[35 + 65 * k]; if (t && n < t.length) w[35 + 65 * k] = t[n]; }
    }
  }
  if (v < 2) for (const k of [0, 1]) { const w = L[0], n = w[35 + 65 * k]; if (w[36 + 65 * k] === 14 && (n === 14 || n === 15)) w[35 + 65 * k] = 29 - n; }
  if (v < 3) for (const w of L) for (const p of [57, 122]) w[p] = Math.min(120, w[p] + 36);
  if (v < 4) for (const w of L) if (w[UNISON_MODE_AT] === 16) w[UNISON_MODE_AT] = 32;
  if (v < 5) {
    for (const over of [10, 36]) for (const w of L) for (const p of DESTS) if (w[p] > over) w[p] += 2;
    for (const w of L) for (const p of [183, 193]) if (w[p] > 7) w[p] += 1;
  }
  if (v < 6) {
    for (const w of L) for (const [p, r] of [[28, records[0]], [93, records[3]]]) if (w[p] === 1) w[p] = 0; else if (r != null) w[p] = r;
  }
  if (v < 7) for (const w of L) for (const a of [37, 102]) w.fill(0, a, a + INST_NAME);
  L[0][VERSION_AT] = L[1][VERSION_AT] = VERSION;
  return L;
}
/** The OS's instrument records (0x80037D3C, reloaded at the end of every program load, 0x9D022EB4): the velocity layers of
 *  a program's instruments (layer A's 1 and 2, layer B's 1 and 2; null where the editor has no list). */
export const recordsOf = (d, lib) => (d ? [[0, 0], [0, 1], [1, 0], [1, 1]].map(([l, k]) => {
  const o = at(l, INST_AT[k]);
  if (!lib || !d[o + 1]) return layersOf(d, l, k);
  return lib.record(d[o], d[o + 2], d[o + 1])?.layers ?? null;
}) : [5, 5, 5, 5]);
/** The unpacker (0x9D0744CC) and the flash load (0x9D040418): a tie on sequence step 1 cleared (lane 1's note bit 7). */
const tieOff = (L) => { for (const w of L) w[SEQ_AT] &= 0x7f; };
/** The flash load only: step 1 marked in use (lane 1's velocity bit 7), so a loaded sequence is at least a step long. */
const stepOn = (L) => { for (const w of L) w[SEQ_AT + 64] |= BIT7; };
const modelCheck = (L, xl) => { if (L[0][MODEL_AT] !== xl) { L[0][VEL_CURVE_AT] = 0; L[1][PRESSURE_CURVE_AT] = 0; } };
/** The instrument check 0x9D0419BC (both instruments of both layers): no instrument -> no name. An instrument's name and
 *  place are the library's (instrumentCheck, with a library to ask). */
const checkInstruments = (L, lib, records) => { for (let layer = 0; layer < 2; layer++) for (const k of [0, 1]) instrumentCheck(L[layer], k, lib, records, layer); };
/** The panel's edit layer kept with the program (374: 0 A, 1 B, 2 both), with the global Save Edit Layer State (34) on. */
export const EDIT_LAYER_AT = 374;
/** The panel state machine's own NRPNs (0x9D029118, not in the manual): the sequence, its transpose note, the edit layer. */
export const SEQ_NRPN = 4188, TRANSPOSE_NRPN = 4189, EDIT_LAYER_NRPN = 4190;
/** The load's last steps (0x9D041E10 / 0x9D046E4C): Voices through the setter (over its maximum -> the maximum, the setter's
 *  limit 0x9D04D4FC) into layer A and layer B, the clamp (0x9D07C470); then the panel load's (0x9D022EB4, 0x9D0217D4): with
 *  Save Edit Layer State on (`save`), the panel goes to the program's edit layer (Both only with A/B Mode on, else it stays
 *  where it was, `panel`) and the program keeps the layer the panel is on. */
const settleLoad = (L, { panel = 0, save = 1 } = {}) => {
  L[0][VOICES_AT] = L[1][VOICES_AT] = Math.min(L[0][VOICES_AT], DESCRIPTOR.max[VOICES_AT]);
  L.forEach(clampWords);
  if (save) { const e = L[0][EDIT_LAYER_AT]; L[0][EDIT_LAYER_AT] = e === 2 && !L[0][AB_AT] ? panel : e; }
};
/** A program as the Prophet X stores it (02: unpacked into the edit buffer, a tie on sequence step 1 cleared, clamped; the
 *  store 0x9D046B5C: the instrument checks, the keyboard (378) set to the unit's (xl), the flash written with the edit
 *  buffer's bytes only: the bytes after each layer's 1719 stay erased, 255). */
export function storeProgram(d, { xl = 0, lib, records = [5, 5, 5, 5] } = {}) {
  viaLayers(d, (L) => { tieOff(L); L.forEach(clampWords); checkInstruments(L, lib, records); L[0][MODEL_AT] = xl; });
  for (const layer of [0, 1]) d.fill(0xff, at(layer, COUNT), at(layer, LAYER));
  d.fill(0, LAYER + 1536, LAYER + COUNT);
  return d;
}
/** A stored program as a load leaves the edit buffer (a program change, or the load after a program dump's store:
 *  0x9D041E10): read from the flash (0x9D040418: step 1's tie cleared and step 1 in use; the keyboard check; the format
 *  upgrade with the records of the program loaded before, `prev`), the instrument checks, layer B's Voices set to layer
 *  A's, the clamp. */
export function loadProgram(d, { prev, lib, xl = 0, records = recordsOf(prev, lib), panel, save } = {}) {
  return viaLayers(d, (L) => { tieOff(L); stepOn(L); modelCheck(L, xl); upgradeLayers(L, records); checkInstruments(L, lib, records); settleLoad(L, { panel, save }); });
}

// ------------------------------------------------------------------ parameters from the OS's tables
const valueSpec = (kind, a, b) => (kind === 'L' ? { options: LISTS[a].map((t, v) => [v, t || String(v)]) }
  : kind === 'o' ? { format: (v) => (v - a > 0 && b ? `+${v - a}` : String(v - a)) } : {});
const SECTION = (group) => (/^(Instrument)/.test(group) ? 'inst' : /^(Oscillator|Glide|Low-Pass|Amplifier|Filter Env|Amp Env)/.test(group) ? 'osc'
  : /^(Envelope|LFO|Mod |Mod Wheel|Pressure|Breath|Velocity|Foot)/.test(group) ? 'mod' : /^(Arpeggiator|Clock)/.test(group) ? 'arp' : 'fx');
const SWITCH = /On\/Off|Key Follow|Wave Reset|Sync|Reverse|Edit Sample|Velocity$|Repeat|XFade$|Sample Stretch|Glide On|Arp Relatch|Round Robin|Fixed Vel On|Pitch Shift|LPF Bypass|Para Retrig|Key Assign/;
const HELP = {
  [BPM_AT]: '30-250: the Prophet X makes a lower value 30 (and a program read with less than 30, 120).',
  [AB_AT]: 'Layer B plays with Stack or Split. One setting for the whole program (layer A\'s).',
  [SPLIT_AT]: 'One split point for the whole program (layer A\'s).',
  [VOICES_AT]: 'One setting for the whole program (layer A\'s; a program load copies it into layer B).',
  34: 'Factory, User or Add-On instruments on the Prophet X\'s drive. Changing the instrument makes the Prophet X fill in its name.',
  36: 'The instrument type (category).',
  35: 'The instrument in that type (None = no instrument). Factory names are listed; others come from the Prophet X (Get instrument names).',
  60: 'The start delay of the instrument before the Inst1 Delay mod destination adds to it. The Prophet X has no control or text for it.',
  125: 'The start delay of the instrument before the Inst2 Delay mod destination adds to it. The Prophet X has no control or text for it.',
  130: 'Moves Instrument 1 by this much to the right and Instrument 2 to the left (0 = as their Pan). The Prophet X has no control or text for it.',
  163: 'Moves Oscillator 1 by this much to the right and Oscillator 2 to the left (0 = as their Pan). The Prophet X has no control or text for it.',
  374: 'The layer the panel edits, now and after loading the program (kept with the global Save Edit Layer State on; A+B needs A/B Mode on). Sent live: not in the manual, found in the OS.',
  378: 'The Prophet X writes its own keyboard here when it stores the program. Loaded on the other keyboard, layer A\'s Velocity Curve and layer B\'s Pressure Curve go back to Curve 1.',
  410: 'The program\'s format. The Prophet X brings older programs (below 7) up to date when it loads them; the editor does the same.',
  398: 'The Prophet X shows this Off / On with no name, and nothing in it uses the setting.',
  377: 'Use Global follows Global > Alt. Tunings; 1 is equal temperament, 2-65 the alternative tunings (named as the Prophet X ships them: see the Alt Tunings page).',
};
// (the OS shows 407 as a number; its keyboard and sequencer code take 1 as Split, 2 as Stack)
const OPTIONS = { 374: [[0, 'A'], [1, 'B'], [2, 'A+B']], 407: [[0, 'Off'], [1, 'Split'], [2, 'Stack']], 378: [[0, 'Prophet X'], [1, 'Prophet XL']] };
const READ_ONLY = [378, 410];
const inst = (p) => (p >= 34 && p <= 36 ? 0 : p >= 99 && p <= 101 ? 1 : -1);
function instrumentOptions(d, layer, k) {
  const o = at(layer, INST_AT[k]);
  const bank = d[o], type = d[o + 2];
  const known = instrumentNames.get(`${bank}:${type}`) || (bank === 0 ? FACTORY[type] || [] : []);
  const max = Math.max(known.length, d[o + 1], 1);
  return [[0, '1. -----'], ...Array.from({ length: Math.min(255, Math.max(max, bank === 0 ? 0 : 255)) }, (_, i) => {
    const e = known[i];
    return [i + 1, e ? `${String(i + 2).padStart(2, '0')}. ${e[0]} ${e[1]}`.trim() : `${String(i + 2).padStart(2, '0')}.`];
  })];
}
/** Instruments read from the Prophet X (69 reply, loadNames): `${bank}:${type}` -> [[instrument, sound set, velocity layers,
 *  loop]]; without them the Factory bank's come from the editor's list (FACTORY: OS 2.1's factory library). */
export const instrumentNames = new Map();
/** The instrument check 0x9D0419BC for instrument k of a layer's words (layer `layer`): no instrument -> no name (16
 *  zeros). With the library to ask (`lib`: the audio processor's answers, which the editor has only in part: name(bank,
 *  type, number) the instrument's 16-character name or null, find(16 codes) where an instrument of that name is or null,
 *  record(bank, type, number) its velocity layers and loop or null for an empty slot, count(bank, type) its instruments + 1)
 *  and the OS's instrument records (`records`, changed in place), what the Prophet X does with an instrument:
 *   - a program without the instrument's name takes the library's; a different name is looked up: found -> the
 *     instrument's bank, type and number become where it is now (followUp); not found -> the library's name is written;
 *   - an empty slot (no record) -> no instrument, no name (followUp).
 *  Checked in unicorn with a directory standing in for the audio processor (check_prophetx.mjs). */
export function instrumentCheck(w, k, lib, records = [5, 5, 5, 5], layer = 0) {
  const o = INST_AT[k];
  if (!w[o + 1]) { w.fill(0, o + 3, o + 3 + INST_NAME); return w; }
  if (!lib) return w;
  const name = Array.from(w.subarray(o + 3, o + 3 + INST_NAME), (c) => c & 0x7f);
  const own = lib.name(w[o], w[o + 2], w[o + 1]);
  const libName = own ? Array.from(own.padEnd(INST_NAME).slice(0, INST_NAME), (c) => c.charCodeAt(0)) : new Array(INST_NAME).fill(0);
  if (name.every((c) => !c)) w.set(libName, o + 3);
  else if (name.some((c, i) => c !== libName[i])) {
    const at = lib.find(name);
    if (!at) w.set(libName, o + 3);
    else { [w[o], w[o + 2], w[o + 1]] = at; followUp(w, k, lib, records, layer); }
  }
  if (!lib.record(w[o], w[o + 2], w[o + 1])) { w.fill(0, o, o + 3 + INST_NAME); followUp(w, k, lib, records, layer); }
  return w;
}
/** 0x9D041374, after an instrument moved or went: the number at most the type's last; the OS's record reloaded; with Edit
 *  Sample off, Loop On/Off from the instrument (turned on: Loop Center moved inside Sample Start-End, Edit Sample on if
 *  it moved); Sample Vel and Stretch Vel at most the velocity layers of the record as it was before the reload (an OS
 *  slip). */
function followUp(w, k, lib, records, layer) {
  const b = 65 * k, o = INST_AT[k], r = 2 * layer + k;
  const old = records[r];
  const count = lib.count(w[o], w[o + 2]);
  if (w[o + 1] >= count) w[o + 1] = count - 1;
  const rec = w[o + 1] ? lib.record(w[o], w[o + 2], w[o + 1]) : { layers: 5, loop: 0 };
  records[r] = rec ? rec.layers : null;
  if (!w[b + 17]) {
    if (!rec?.loop) w[b + 5] = 0;
    else if (w[b + 5] !== 1) {
      w[b + 5] = 1;
      if (w[b + 9] < w[b + 15]) { w[b + 15] = w[b + 9]; w[b + 17] = 1; }
      if (w[b + 15] < w[b + 7]) { w[b + 15] = w[b + 7]; w[b + 17] = 1; }
    }
  }
  if (old != null) { if (old < w[b + 28]) w[b + 28] = old; if (old < w[b + 19]) w[b + 19] = old; }
}
/** The velocity layers of a layer's instrument k when known (the factory list; names read from the Prophet X). */
function layersOf(d, layer, k) {
  const o = at(layer, INST_AT[k]);
  const list = instrumentNames.get(`${d[o]}:${d[o + 2]}`) || (d[o] === 0 ? FACTORY[d[o + 2]] : null);
  if (!d[o + 1]) return 5; // no instrument: the OS's "1. -----" record (0x9D041048) holds 5 velocity layers
  const e = list?.[d[o + 1] - 1];
  return e ? e[2] : null;
}
const w16 = (d, a) => (d[a] << 8) | d[a + 1];
/** The setter's follow-up edits for a live change (0x9D04DACC), as the Prophet X makes them: a sample point stays inside
 *  the others (Start <= End; with Loop on Start <= Loop Center <= End) and a changed point, loop size or sync loop size
 *  switches Edit Sample on; Sample Vel and Stretch Vel stop at the instrument's velocity layers (those of the instrument
 *  in the layer the panel edits: layer A here). Returns the value the Prophet X keeps. */
export function settle(d, layer, p, v) {
  if (p === 360) {
    // Unison Mode (0x9D04DACC): up to the voices less one (8 / 16 / 32 by Voices; half with A/B Mode or Multi Mode on, taken
    // as off here); past that toward Chord (32) it jumps to Chord, back from Chord to the most
    let max = [8, 16, 32][d[VOICES_AT]] ?? 8;
    if (d[AB_AT]) max >>= 1;
    max -= 1;
    const cur = d[at(layer, 360)];
    if (v > max && v < 32) v = cur === 32 ? max : max < cur ? (v <= cur ? max : 32) : (v > cur ? 32 : max);
    return v;
  }
  const k = p >= 65 && p < 130 ? 1 : 0, rel = p - 65 * k, o = (q) => at(layer, 65 * k + q);
  if (p >= 130 || rel > 33) return v;
  if (rel === 11 && v === 0) v = 1; // the setter's limit 0x9D04D4FC: Loop Size at least 1
  const loop = d[o(5)];
  if (rel === 7) { v = Math.min(v, w16(d, o(9))); if (loop) v = Math.min(v, w16(d, o(15))); }
  if (rel === 9) { v = Math.max(v, w16(d, o(7))); if (loop) v = Math.max(v, w16(d, o(15))); }
  if (rel === 15 && loop) v = v > w16(d, o(9)) ? w16(d, o(9)) : Math.max(v, w16(d, o(7)));
  if ([7, 9, 11, 13, 15, 29].includes(rel)) d[o(17)] = 1;
  if (rel === 19 || rel === 28) { const n = layersOf(d, 0, k); if (n != null) v = Math.min(v, n); }
  return v;
}
function layerParams(layer) {
  const l = layer ? 'b' : 'a', out = [];
  for (const [p, cc, label, group, , max, kind, a, b] of PROGRAM) {
    if (layer && A_ONLY.includes(p)) continue;
    const offset = at(layer, p);
    const base = { group, offset, size: isSixteen(p) ? 2 : 1, number: offset, nrpn: p + 2048 * layer, section: `${l}${SECTION(group)}`, key: `${l}${p}`, label };
    const spec = valueSpec(kind, a, b);
    const q = { ...base, ...spec };
    if (!spec.options) Object.assign(q, { min: p === BPM_AT ? 30 : 0, max, control: 'knob' });
    else if (spec.options.length === 2 && SWITCH.test(label) && spec.options[1][1] === 'On') q.control = 'switch';
    if (cc != null) q.cc = cc;
    if (HELP[p]) q.help = HELP[p];
    if (OPTIONS[p]) { Object.assign(q, { options: OPTIONS[p] }); delete q.min; delete q.max; delete q.control; }
    if (p === 130 || p === 163) q.format = (v) => (v > 64 ? `+${v - 64}` : String(v - 64));
    if (READ_ONLY.includes(p)) q.readOnly = true;
    if (p === EDIT_LAYER_AT) q.send = (v, ctx) => nrpn(ch(ctx), EDIT_LAYER_NRPN, v);
    if (isSixteen(p)) {
      Object.assign(q, { get: (d) => (d[offset] << 8) | d[offset + 1], set: (d, v) => { v = settle(d, layer, p, v); d[offset] = (v >> 8) & 0xff; d[offset + 1] = v & 0xff; } });
    } else if (inst(p) >= 0) {
      const k = inst(p);
      const nameAt = at(layer, INST_AT[k] + 3);
      // a new instrument: the name bytes cleared, so the Prophet X writes the instrument's own name (as in the factory
      // programs); sent as the whole edit buffer, as the setter's own follow-ups depend on the panel's browsing state
      Object.assign(q, { get: (d) => d[offset], set: (d, v) => { if (d[offset] !== v) d.fill(0, nameAt, nameAt + INST_NAME); d[offset] = v; },
        send: (v, ctx, d) => editMessages(d, ctx) });
      if (p === INST_AT[k] + 1) { delete q.min; delete q.max; delete q.control; q.dynamic = (d) => ({ options: instrumentOptions(d, layer, k) }); q.options = instrumentOptions(new Uint8Array(PROGRAM_SIZE), layer, k); }
    } else {
      Object.assign(q, { get: (d) => d[offset], set: (d, v) => { d[offset] = settle(d, layer, p, v); } });
    }
    out.push(q);
  }
  return out;
}

// ------------------------------------------------------------------ the poly sequencer: 64 steps of up to 6 notes
// Note lane k step s: parameter 439 + 128k + s; its velocity 64 further (NRPN = parameter). As in the Prophet Rev2's OS (the
// same sequencer): a note byte's low 7 bits are the note, a velocity byte's the velocity (0 = no note in that lane, "Rest"
// for lane 1); lane 1's note bit 7 is a tie, lane 1's velocity bit 7 marks a step in use (the sequence ends at the first
// step without it).
const NOTE_TEXTS = LISTS[POLY.note];
export const noteAt = (layer, k, s) => at(layer, SEQ_AT + 128 * k + s);
export const velocityAt = (layer, k, s) => at(layer, SEQ_AT + 128 * k + 64 + s);
export const sequenceLength = (d, layer = 0) => { for (let s = 0; s < STEPS; s++) if (!(d[velocityAt(layer, 0, s)] & BIT7)) return s; return STEPS; };
export function setSequenceLength(d, length, layer = 0) {
  for (let s = 0; s < STEPS; s++) { const a = velocityAt(layer, 0, s); d[a] = s < length ? d[a] | BIT7 : d[a] & ~BIT7; }
  return d;
}
function polyParams(layer) {
  const l = layer ? 'b' : 'a', out = [];
  for (let s = 0; s < STEPS; s++) {
    const tb = noteAt(layer, 0, s);
    out.push({ key: `${l}s${s + 1}tie`, label: `Step ${s + 1} Tie`, group: 'Poly Seq Notes', offset: tb, size: 1, number: tb, nrpn: tb - LAYER * layer + 2048 * layer, section: `${l}pseq`,
      options: [[0, '-'], [1, 'Tie']], help: 'Holds the notes of the step before (lane 1\'s note bit 7; set on all six lanes).',
      bitByte: tb, get: (d) => d[tb] >> 7,
      set: (d, v) => { for (let k = 0; k < LANES; k++) { const a = noteAt(layer, k, s); d[a] = (d[a] & 0x7f) | (v ? BIT7 : 0); } },
      send: (v, ctx, d) => Array.from({ length: LANES }, (_, k) => nrpn(ch(ctx), 2048 * layer + SEQ_AT + 128 * k + s, d[noteAt(layer, k, s)])).flat() });
    for (let k = 0; k < LANES; k++) {
      const nb = noteAt(layer, k, s), vb = velocityAt(layer, k, s);
      out.push({ key: `${l}s${s + 1}n${k + 1}`, label: `Step ${s + 1} Note ${k + 1}`, group: 'Poly Seq Notes', offset: nb, size: 1, number: nb, nrpn: 2048 * layer + SEQ_AT + 128 * k + s, section: `${l}pseq`,
        options: NOTE_TEXTS.slice(0, 128).map((t, v) => [v, t]), bitByte: nb,
        get: (d) => d[nb] & 0x7f, set: (d, v) => { d[nb] = (d[nb] & BIT7) | (v & 0x7f); } });
      out.push({ key: `${l}s${s + 1}v${k + 1}`, label: `Step ${s + 1} Velocity ${k + 1}`, group: 'Poly Seq Velocities', offset: vb, size: 1, number: vb, nrpn: 2048 * layer + SEQ_AT + 128 * k + 64 + s, section: `${l}pseq`,
        min: 0, max: 127, control: 'knob', format: (v) => (v ? String(v) : k === 0 ? 'Rest' : 'Off'), bitByte: vb,
        help: k === 0 ? 'Rest: the step plays nothing. Length sets where the sequence ends.' : 'Off: no note in this lane.',
        get: (d) => d[vb] & 0x7f,
        set: k === 0 ? (d, v) => { d[vb] = (d[vb] & BIT7) | (v & 0x7f); } : (d, v) => { d[vb] = v ? BIT7 | (v & 0x7f) : 0; } });
    }
  }
  const len = velocityAt(layer, 0, 0);
  out.push({ key: `${l}seqLength`, label: 'Poly Seq Length', group: 'Sequencer', offset: len, size: 1, number: len, section: `${l}arp`, min: 0, max: STEPS, control: 'knob', relayout: true,
    help: 'Steps in use (lane 1\'s velocity bit 7 on each step before the end).',
    get: (d) => sequenceLength(d, layer), set: (d, v) => { setSequenceLength(d, v, layer); },
    send: (v, ctx, d) => Array.from({ length: STEPS }, (_, s) => nrpn(ch(ctx), 2048 * layer + SEQ_AT + 64 + s, d[velocityAt(layer, 0, s)])).flat() });
  return out;
}
export const PARAMS = [...layerParams(0), ...polyParams(0), ...layerParams(1), ...polyParams(1)];
// the Generator page (generic/generator.js): parts as the Program page's cards, for each layer (a parameter's section
// starts with its layer's letter), and A/B Mode, Voices and the split point; the edit layer (the panel's, not the sound)
// and a tie on step 1 (the Prophet X clears it when it takes a program) are left alone; the chord notes' intervals are
// generated as lists (a value between two intervals means nothing); an instrument change goes as the whole program, as
// on the Program page
const GEN_MODS = Array.from({ length: 16 }, (_, i) => `Mod ${i + 1}`);
const genLayerParts = (rows) => ['a', 'b'].flatMap((l) => rows.map(([key, label, groups]) => {
  const set = new Set(groups);
  return { key: `${l}${key}`, label: `${l.toUpperCase()} ${label}`, test: (p) => p.section?.[0] === l && set.has(p.group) };
}));
export const GENERATOR = {
  parts: [
    ...genLayerParts([
      ['inst', 'Instruments', ['Instrument 1', 'Instrument 2', 'Instruments']], ['osc', 'Oscillators & Glide', ['Oscillator 1', 'Oscillator 2', 'Oscillators', 'Glide']],
      ['filter', 'Filter & Amp', ['Low-Pass Filter', 'Amplifier']], ['env', 'Envelopes', ['Filter Envelope', 'Amp Envelope', 'Envelope 3', 'Envelope 4']],
      ['lfo', 'LFOs', ['LFO 1', 'LFO 2', 'LFO 3', 'LFO 4']], ['mod', 'Mod Matrix', [...GEN_MODS, 'Mod Wheel', 'Pressure', 'Breath', 'Velocity', 'Foot']],
      ['fx', 'Effects', ['Effect 1', 'Effect 2']], ['unison', 'Unison & Keyboard', ['Unison', 'Keyboard']],
      ['arp', 'Arpeggiator & Clock', ['Arpeggiator', 'Clock']], ['seq', 'Sequencer', ['Sequencer', 'Poly Seq Notes', 'Poly Seq Velocities']],
    ]),
    { key: 'layers', label: 'A/B Mode & Split', groups: ['Program'] },
  ],
  exclude: [`a${EDIT_LAYER_AT}`, 'as1tie', 'bs1tie'],
  discrete: (p) => /^Chord Note/.test(p.label),
  shorter: true,
};
const SECTIONS = ['a', 'b'].flatMap((l) => [['inst', 'Instruments'], ['osc', 'Oscillators & Filter'], ['mod', 'Modulation'], ['fx', 'Effects & Misc'], ['arp', 'Arp & Clock'], ['pseq', 'Poly Seq']]
  .map(([k, label]) => ({ key: `${l}${k}`, label: `${l.toUpperCase()} ${label}` })));

// ------------------------------------------------------------------ globals: the 0E reply's 35 bytes
const G_GROUP = (g) => ([0, 1, 25].includes(g) ? 'Tuning' : [2, 3, 4, 5, 6, 7, 9, 10, 11, 15, 16, 32].includes(g) ? 'MIDI' : [20, 22, 23, 24].includes(g) ? 'Pedals' : [27, 28, 17].includes(g) ? 'Keyboard' : [8, 12, 13, 14, 21, 26, 33].includes(g) ? 'Not in the menu' : 'Global');
const G_HELP = {
  2: 'With Multi Mode on, layer B plays on the next channel.',
  16: 'Layer A on the MIDI channel, layer B on the next one.',
  25: '1 is equal temperament, 2-65 the alternative tunings (named as the Prophet X ships them; a tuning sent from the Alt Tunings page shows its own name there).',
  34: 'Programs remember which layer the panel was editing.',
};
const UNUSED = 'In the globals reply, but the Prophet X shows it in no menu.';
export const GLOBALS = GLOBAL_ROWS.map(([g, n, menu, , , max, texts, descName]) => {
  const label = menu || descName || `Global ${g}`;
  const p = { key: `g${g}`, label, group: G_GROUP(g), offset: g, size: 1, number: g, nrpn: n, section: 'settings' };
  const plain = texts.every((t, v) => t === String(v));
  const q = plain && max > 1 ? { ...p, min: 0, max, control: 'knob' } : { ...p, options: texts.map((t, v) => [v, t || String(v)]) };
  if (!menu) Object.assign(q, { readOnly: true, help: UNUSED });
  else if (G_HELP[g]) q.help = G_HELP[g];
  if (q.options?.length === 2 && q.options[1][1] === 'On') q.control = 'switch';
  return { ...q, get: (d) => d[g], set: (d, v) => { d[g] = v; } };
});
export const GLOBAL_COUNT = 35;
export const initGlobals = () => Uint8Array.from(GLOBAL_ROWS.map((r) => r[4]));

// ------------------------------------------------------------------ messages
/** The identity reply of OS 2.2.2 (0x9D07814C): F0 7E ch 06 02 01 30 01 00 00 02 02 02 F7 (ch 7F with MIDI channel All);
 *  the Prophet X and XL send the same. */
export const identityReply = (chn) => [0xf0, 0x7e, chn & 0x7f, 0x06, 0x02, DSI, ID, 0x01, 0x00, 0x00, 0x02, 0x02, 0x02, 0xf7];
const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === DSI && raw[6] === ID;
const describeIdentity = (raw) => (isIdentity(raw) ? `Prophet X / XL (main OS ${raw[10]}.${raw[11]}.${raw[12]})` : null);
/** The dump's packed bytes as the packer 0x9D0742D0 sends them: 4096 bytes and a 0 packed, 4683 MIDI bytes. */
const packDump = (d) => packMS([...Array.from(d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE)), 0]);
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 15, prog & 0x7f, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
export const requestNames = () => [0xf0, DSI, ID, 0x68, 0xf7];
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 15, prog & 0x7f, ...packDump(d), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packDump(d), 0xf7];
/** Layer B's first parameter (byte 2048): the receiver 0x9D0744CC skips it (and the edit buffer sender writes 0 there),
 *  so it goes by its NRPN after a dump. */
export const tailNrpns = (d, ctx) => nrpn(ch(ctx), 2048, d[LAYER] > DESCRIPTOR.max[0] ? DESCRIPTOR.def[0] : d[LAYER]);
/** The receiver (0x9D078694 / 0x9D07814C) restarts its buffer after the command byte and acts once 4098 bytes (02: bank,
 *  program, packed data) or 4096 (03) have arrived: it unpacks all 585 groups at once, so the last 73 (data bytes
 *  3584-4094: layer B's parameters 1536-1718, inside the tail 1207-1718 no screen shows) come from its buffer before they
 *  arrive, and the bytes after are dropped. No message the Prophet X collects fills that part of the buffer (a non-DSI
 *  SysEx is not collected), so it holds what it held at start-up: 0. Checked in the emulator (check_prophetx.mjs). */
export const LOST = [LAYER + 1536, LAYER + COUNT];
const lose = (d) => d.fill(0, LOST[0], LOST[1]);
/** To send a program to the edit buffer: the dump, then layer B's first parameter by NRPN. */
export const editMessages = (d, ctx) => [editFrame(d), ...tailNrpns(d, ctx)];
/** An edit buffer dump as the Prophet X takes it (03): unpacked (layer B's first parameter kept from before, `prev`; its
 *  parameters 1536-1718 as the receiver's buffer holds them, 0; a tie on sequence step 1 cleared), clamped, then the
 *  panel's load 0x9D046E4C: the keyboard check, the format upgrade with the records of the program loaded before, the
 *  instrument checks, layer B's Voices set to layer A's, the clamp. */
export function takeEdit(d, prev, { lib, xl = 0, records = recordsOf(prev, lib), panel, save } = {}) {
  if (prev) d[LAYER] = prev[LAYER];
  lose(d);
  viaLayers(d, (L) => { tieOff(L); L.forEach(clampWords); modelCheck(L, xl); upgradeLayers(L, records); checkInstruments(L, lib, records); settleLoad(L, { panel, save }); });
  const recs = [[0, 0], [0, 1], [1, 0], [1, 1]].map(([l, k]) => recordOf(d, l, k, lib));
  return viaLayers(d, (L) => afterEditLoad(L, recs, save === 0 ? 0 : d[EDIT_LAYER_AT]));
}
/** An instrument as the OS's record has it ({layers, loop}; number 0 the OS's "1. -----": 5 layers, no loop), from the
 *  library (`lib`) or the editor's lists; null where unknown. */
function recordOf(d, l, k, lib) {
  const o = at(l, INST_AT[k]);
  if (!d[o + 1]) return { layers: 5, loop: 0 };
  if (lib) return lib.record(d[o], d[o + 2], d[o + 1]);
  const list = instrumentNames.get(`${d[o]}:${d[o + 2]}`) || (d[o] === 0 ? FACTORY[d[o + 2]] : null);
  const e = list?.[d[o + 1] - 1];
  return e ? { layers: e[2], loop: e[3] } : null;
}
/** After an edit buffer dump's load, the panel's event handler (0x9D026E38) runs what an instrument change does (0x9D04E970)
 *  for both instruments of both layers, with the records just reloaded (`recs`): with Edit Sample off, Loop On/Off from the
 *  instrument (turned on: Loop Center moved to Sample End or Start when outside them, through the setter, which turns Edit
 *  Sample on; with Local Control on, its default); Sample Vel and Stretch Vel at most the velocity layers of the instrument
 *  in the layer the panel edits (layer B's when it edits B, else layer A's: an OS slip, as in the setter). */
function afterEditLoad(L, recs, panel) {
  const pb = panel === 1 ? 1 : 0;
  for (let l = 0; l < 2; l++) for (const k of [0, 1]) {
    const w = L[l], b = 65 * k, r = recs[2 * l + k];
    if (!w[b + 17] && r) {
      if (!r.loop) w[b + 5] = 0;
      else if (w[b + 5] !== 1) {
        w[b + 5] = 1;
        // 0x9D04E970: Sample End when past it, else Sample Start when before it; the setter then keeps it inside Start-End
        // (End first: with Start past End it lands on End) and turns Edit Sample on
        const v = w[b + 15] > w[b + 9] ? w[b + 9] : w[b + 15] < w[b + 7] ? w[b + 7] : null;
        if (v != null) { w[b + 15] = v > w[b + 9] ? w[b + 9] : Math.max(v, w[b + 7]); w[b + 17] = 1; }
      }
    }
    const lim = recs[2 * pb + k]?.layers;
    if (lim != null) { if (w[b + 28] > lim) w[b + 28] = lim; if (w[b + 19] > lim) w[b + 19] = lim; }
  }
  return L;
}
/** A program read from the Prophet X's memory or from a file, as the editor shows it: as the Prophet X loads it (a program
 *  dump's store and load; with `edit`, an edit buffer dump's load), the format upgrade's Sample Vel step with the velocity
 *  layers of the program's own instruments (the Prophet X takes those of the instruments it had loaded before, which the
 *  editor cannot know for a program it reads), without the keyboard check (a store sets the keyboard first). */
export function readProgram(d, edit = false) {
  const own = recordsOf(clampProgram(Uint8Array.from(d)));
  return viaLayers(d, (L) => { tieOff(L); L.forEach(clampWords); if (!edit) stepOn(L); upgradeLayers(L, own); checkInstruments(L); settleLoad(L, { save: 0 }); });
}
/** To store: layer B's first parameter into the edit buffer by NRPN first (the store writes the edit buffer, whose word
 *  the dump does not set), then the program dump. */
export const storeMessages = (d, bank, prog, ctx) => [...tailNrpns(d, ctx), programFrame(d, bank, prog)];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
const PACKED = 4683;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + PACKED + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + PACKED + 1;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length >= 4 + GLOBAL_COUNT + 1;
export const isNames = (raw) => ours(raw) && raw[3] === 0x69;
export function decodeProgram(raw) {
  const at0 = isProgram(raw) ? 6 : isEdit(raw) ? 4 : -1;
  if (at0 < 0) throw new Error('Not a Prophet X program message.');
  const d = unpackMS(raw.slice(at0, -1), PROGRAM_SIZE);
  return isProgram(raw) ? { bank: raw[4], prog: raw[5], data: d } : { data: d };
}
export const decodeGlobals = (raw) => { const d = initGlobals(); d.set(raw.slice(4, 4 + GLOBAL_COUNT)); return d; };
/** The 69 reply (0x9D074954, from the OS's own copy of the library in its flash): 65 banks x 17 types of counts (two bytes
 *  each, MSB first; the count includes "1. -----"), then 64 bytes for each number 0..count - 1 of each type with more than
 *  one: its two display lines (22 bytes each: "NN. " and the instrument; the sound set), loop (0 / 1), velocity layers, 18
 *  zeros. Returns `${bank}:${type}` -> [[instrument, sound set, velocity layers, loop]] for numbers 1..; checked against
 *  the OS's sender in unicorn (check_prophetx.mjs). */
export function decodeNames(raw) {
  const body = raw.slice(4, -1);
  const counts = [];
  for (let i = 0; i < 65 * 17; i++) counts.push((body[2 * i] << 7) | body[2 * i + 1]);
  const out = new Map();
  let p = 65 * 17 * 2;
  for (let b = 0; b < 65; b++) for (let t = 0; t < 17; t++) {
    const n = counts[b * 17 + t];
    if (n <= 1) continue;
    const list = [];
    for (let i = 0; i < n && p + 64 <= body.length; i++, p += 64) {
      const txt = (a, len) => String.fromCharCode(...body.slice(p + a, p + a + len)).trimEnd();
      list.push([txt(0, 22).replace(/^\d+\.\s*/, ''), txt(22, 22), body[p + 45], body[p + 44]]);
    }
    out.set(`${b}:${t}`, list.slice(1));
  }
  return out;
}
/** Whether a 69 reply holds all it announces: its counts, then 64 bytes for each number of each type counted past 1. Over the
 *  MIDI port the sender (0x9D074954) puts a bank's records into the 32 KB output ring without waiting for room (0x9D05D714),
 *  so a bank of more than about 500 instruments (the factory bank has 858) overruns it: the reply comes whole only by USB
 *  (Global: MIDI Sysex Cable USB, where each 64-byte packet waits for the last). Checked in unicorn (check_prophetx.mjs). */
export function namesComplete(raw) {
  if (!isNames(raw) || raw.length < 4 + 65 * 17 * 2 + 1) return false;
  let n = 0;
  for (let i = 0; i < 65 * 17; i++) { const c = (raw[4 + 2 * i] << 7) | raw[5 + 2 * i]; if (c > 1) n += c; }
  return raw.length === 4 + 65 * 17 * 2 + 64 * n + 1;
}
/** A 69 reply for instrument lists (`${bank}:${type}` -> [[instrument, sound set, velocity layers, loop]]), laid out as the
 *  OS's sender lays it out (demo mode answers 68 with the factory lists). */
export function namesFrame(map) {
  const counts = [], recs = [];
  const line = (t) => Array.from(String(t).padEnd(22).slice(0, 22), (c) => c.charCodeAt(0) & 0x7f);
  const rec = (a, b, layers, loop) => [...line(a), ...line(b), loop & 0x7f, layers & 0x7f, ...new Array(18).fill(0)];
  for (let b = 0; b < 65; b++) for (let t = 0; t < 17; t++) {
    const list = map.get(`${b}:${t}`) || [];
    const n = list.length + 1;
    counts.push(n >> 7, n & 0x7f);
    if (n > 1) { recs.push(...rec('1. -----', '', 5, 0)); list.forEach((e, i) => { const [a, set, layers, loop] = e || ['', '', 1, 0]; recs.push(...rec(`${String(i + 2).padStart(2, '0')}. ${a}`, set, layers, loop)); }); }
  }
  return [0xf0, DSI, ID, 0x69, ...counts, ...recs, 0xf7];
}
/** Keeps the instruments of a 69 reply for the instrument lists (the Factory bank's in place of the editor's own list,
 *  which is OS 2.1's). Returns how many instruments it holds. */
export function loadNames(map) {
  instrumentNames.clear();
  let n = 0;
  for (const [key, list] of map) { instrumentNames.set(key, list); n += list.length; }
  return n;
}
const nameIn = (d, layer) => String.fromCharCode(...Array.from(d.subarray(at(layer, NAME_AT), at(layer, NAME_AT) + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, text, layer = 0) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[at(layer, NAME_AT + i)] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
export const nameOf = (d) => nameIn(d, 0);
/** The instrument name the program keeps (16 characters; the Prophet X writes it when it loads the instrument). */
export const instrumentNameOf = (d, layer, k) => String.fromCharCode(...Array.from(d.subarray(at(layer, INST_AT[k] + 3), at(layer, INST_AT[k] + 3) + INST_NAME), (c) => c & 0x7f)).replace(/\0+$/, '').trimEnd();

/** The OS's Basic Program (0x9D04CD14): every parameter's default in both layers (the name "Basic Program A"; layer B's
 *  ends in "B"); the bytes outside the edit buffer 0. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const layer of [0, 1]) putWords(d, layer, Uint16Array.from(DESCRIPTOR.def));
  d[at(1, NAME_AT + 14)] = 0x42;
  return d;
}

// ------------------------------------------------------------------ translator (family "seq-prophetx"): layer A
const FAMILY = 'seq-prophetx';
const PA = (p) => PARAMS.find((q) => q.offset === p);
const un = (n, max) => Math.round((n / max) * 1000) / 1000;
const WAVES = [null, 'sine', 'saw', 'pulse', 'supersaw'];
function toCommon(d) {
  const v = (p) => d[p];
  const osc = [0, 1].filter((k) => v(138 + 13 * k)).map((k) => ({ wave: WAVES[v(138 + 13 * k)], level: un(v(137 + 13 * k), 127), coarse: v(135 + 13 * k) - 24, fine: v(136 + 13 * k) - 50 }));
  for (const k of [0, 1]) if (v(INST_AT[k] + 1)) osc.push({ wave: 'sample', level: un(v(2 + 65 * k), 127), coarse: v(65 * k) - 24, fine: v(1 + 65 * k) - 50 });
  const env = (o) => ({ attack: un(v(o + 3), 127), decay: un(v(o + 4), 127), sustain: un(v(o + 5), 127), release: un(v(o + 6), 127) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: v(UNISON_AT) ? 'mono' : 'poly' }, osc,
    filter: { type: 'lpf', slope: 24, cutoff: un(v(172), 164), resonance: un(v(173), 255), envDepth: (v(202) - 127) / 127, env: env(202) },
    amp: { level: un(v(181), 127), env: env(214) },
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (p, x, what) => { const q = PA(p); if (!q || !Number.isFinite(x)) return; const max = q.options ? q.options.length - 1 : q.max; q.set(d, Math.max(q.min ?? 0, Math.min(max, Math.round(x)))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise' && o.wave !== 'sample').slice(0, 2);
  [0, 1].forEach((k) => {
    const o = oscs[k];
    if (!o) { set(138 + 13 * k, 0); return; }
    set(138 + 13 * k, { sine: 1, triangle: 1, saw: 2, pulse: 3, square: 3, supersaw: 4 }[o.wave] ?? 2, `oscillator ${k + 1}`);
    const p = pitchOf(o);
    if (p.coarse != null) set(135 + 13 * k, 24 + p.coarse);
    if (p.fine != null) set(136 + 13 * k, 50 + p.fine);
    set(137 + 13 * k, (o.level ?? 1) * 127);
  });
  const f = c.filter || {};
  set(172, (f.cutoff ?? 1) * 164, 'cutoff'); set(173, (f.resonance ?? 0) * 255, 'resonance');
  if (f.envDepth != null) set(202, 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [o, e, w] of [[202, f.env, 'filter'], [214, c.amp?.env, 'amp']]) if (e) for (const [s, k] of [['attack', 3], ['decay', 4], ['sustain', 5], ['release', 6]]) if (e[s] != null) set(o + k, e[s] * 127, `${w} ${s}`);
  if (c.amp?.level != null) set(181, c.amp.level * 127, 'level');
  if (c.voice?.mode === 'mono') { set(UNISON_AT, 1); r.mapped.push('mono (unison)'); }
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ play lists (5D request, 5C reply and message)
// 320 bytes: for List 1-4, Set 1-10, place 1-4 a bank (0-11: U1-U4, F1-F4, A1-A4) and a program (0-127), at
// 2 (place + 4 (set + 10 list)) (the play list screen 0x9D0235EC: soft knob 3 the list, 4 the set, soft keys 1-4 the
// place, knobs 1 / 2 its bank and program; RAM 0x80011DAC, flash 0x5F5000). The OS answers 5D with them (0x9D0746E4; also
// Global > Send Playlist and Dump All Banks) and takes a 5C (0x9D07477C: a bank over 11 -> 0, a program with bit 7 -> 0;
// stored at once, 0x9D042520). Its SysEx input waits for only 128 data bytes after the 5C (0x9D077EA4: count 0x80) and
// then reads 320 from its receive buffer (0x80022B34), so one 5C sets bytes 0-127 and takes 128-319 from what the buffer
// held. The bytes after go on into the buffer (the collector writes every data byte up to the F7, 0x9D05DECC ->
// 0x9D077DB8, and nothing resets it in between), so a second 5C finds the first one's 128-319 there: the editor sends the
// 5C twice, and the complete dump asks for the play lists twice, so sending it back does too. Checked in the emulator.
export const PL_SIZE = 320;
export const requestPlaylists = () => [0xf0, DSI, ID, 0x5d, 0xf7];
export const playlistsFrame = (d) => [0xf0, DSI, ID, 0x5c, ...Array.from(d.subarray(0, PL_SIZE), (x) => x & 0x7f), 0xf7];
export const isPlaylists = (raw) => ours(raw) && raw[3] === 0x5c && raw.length === 4 + PL_SIZE + 1;
export const playlistAt = (list, set, pos) => 2 * (pos + 4 * (set + 10 * list));
/** The play lists as the OS makes them at start-up before reading its flash (0x9D07F694): list L holds bank L (U1-U4),
 *  programs 1-40. */
export const playlistsInit = () => { const d = new Uint8Array(PL_SIZE); for (let l = 0; l < 4; l++) for (let k = 0; k < 40; k++) { d[2 * (40 * l + k)] = l; d[2 * (40 * l + k) + 1] = k; } return d; };
/** What one 5C leaves (0x9D07477C): its data bytes 0-127, then bytes 128-319 of the receive buffer (`held`: what the
 *  buffer holds there, the tail of the 5C before, or 0 after start-up); banks over 11 and programs over 127 -> 0. */
export function takePlaylists(sent, held = new Uint8Array(PL_SIZE - 128)) {
  const d = new Uint8Array(PL_SIZE);
  for (let i = 0; i < PL_SIZE; i++) { const x = i < 128 ? sent[i] : held[i - 128] ?? 0; d[i] = i & 1 ? (x & 0x80 ? 0 : x) : x > 11 ? 0 : x; }
  return d;
}
/** The messages that set every play list: the 5C twice (the second takes bytes 128-319 from the first). */
export const playlistsMessages = (d) => [playlistsFrame(d), playlistsFrame(d)];
/** The OS's play list text for a place's bank (0x9D07F6F8: "U 1" ... "A 4", then " P" and the program number). */
const PL_BANKS = BANKS.map(([b, l]) => [b, l.replace(/^(\D)(\d)$/, '$1 $2')]);
const PLAYLIST_PARAMS = Array.from({ length: 10 }, (_, set) => Array.from({ length: 4 }, (__, list) => Array.from({ length: 4 }, (___, pos) => {
  const a = playlistAt(list, set, pos), g = `Set ${set + 1}`, k = `${set + 1}_${list + 1}_${pos + 1}`;
  return [
    { key: `plb${k}`, label: `List ${list + 1} Bank ${pos + 1}`, group: g, offset: a, size: 1, options: PL_BANKS,
      help: `The bank of program ${pos + 1} in List ${list + 1} of Set ${set + 1} (soft key ${pos + 1} plays it).`, get: (d) => d[a], set: (d, v) => { d[a] = v; } },
    { key: `plp${k}`, label: `List ${list + 1} Program ${pos + 1}`, group: g, offset: a + 1, size: 1,
      ...programList({ object: 'program', count: 128, label: (v) => `P${v + 1}`, bankOf: (d) => d[a] }), get: (d) => d[a + 1] & 127, set: (d, v) => { d[a + 1] = v & 127; } },
  ];
}))).flat(3);
const PFAMILY = 'seq-prophetx-playlists';
const playlistsToCommon = (d) => ({ model: COMMON_MODEL, kind: 'playlist', name: 'Play lists', extra: { family: PFAMILY, model: PFAMILY, playlists: toBase64(d.subarray(0, PL_SIZE)), match: hashBytes(d.subarray(0, PL_SIZE)) } });
function playlistsFromCommon(c, base) {
  const r = emptyReport();
  const d = Uint8Array.from(base || playlistsInit());
  if (c?.extra?.family === PFAMILY && c.extra.playlists) {
    const s = fromBase64(c.extra.playlists).subarray(0, PL_SIZE);
    d.set(takePlaylists(s, s.subarray(128))); // as the Prophet X keeps them (banks 0-11, programs 0-127)
    r.mapped.push('every play list (same family)');
    return { data: d, report: r };
  }
  r.dropped.push('no Prophet X play lists in the source');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ alternative tunings (seq-prophetx-tuning.js)
/** Waits for a message the Prophet X sends on its own (a tuning from Global > Send One Scale). */
function waitFor(g, test, what, timeout = 90000) {
  return new Promise((resolve, reject) => {
    let off = null;
    const t = setTimeout(() => { off?.(); reject(new Error(`No ${what} arrived from the Prophet X within ${Math.round(timeout / 1000)} s`)); }, timeout);
    off = g.client.on('unsolicited', (_m, raw) => { if (raw && test(raw)) { clearTimeout(t); off?.(); resolve(Uint8Array.from(raw)); } });
  });
}
const SEND_SCALE = 'On the Prophet X: Global, MIDI Sysex Cable to the port you use, then Send One Scale (or Send All Scales) and press Dump Now.';

// ------------------------------------------------------------------ demo mode
function simulate() {
  // buf: the first 320 bytes of the OS's SysEx receive buffer (what a 5C takes its bytes 128-319 from)
  const st = { edit: initProgram(), slots: new Map(), globals: initGlobals(), playlists: playlistsInit(), tunings: new Map(), buf: new Uint8Array(PL_SIZE) };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${progLabel(b, p)}`); return d; })();
  const collect = (data) => st.buf.set(data.slice(0, PL_SIZE));
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [identityReply(0x7f)];
      if (isTuning(b)) {
        const t = storedTuning(decodeTuning(b).data);
        if (t) { st.tunings.set(t[0], t); st.globals[25] = t[0]; } else if (b[5] > TUNING_SLOTS) st.globals[25] = 0;
        collect(b.slice(1, -1));
        return null;
      }
      if (!ours(b)) return null;
      if (b[3] === 0x5d) return [playlistsFrame(st.playlists)];
      if (isPlaylists(b)) { st.playlists = takePlaylists(b.slice(4, -1), st.buf.subarray(128)); collect(b.slice(4, -1)); return null; }
      if (b[3] === 0x02 || b[3] === 0x03) collect(b.slice(4, -1));
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return [editFrame(st.edit)];
      if (b[3] === 0x0e) return [[0xf0, DSI, ID, 0x0f, ...Array.from(st.globals, (x) => x & 0x7f), 0xf7]];
      if (b[3] === 0x68) return [namesFrame(new Map(FACTORY.map((list, t) => [`0:${t}`, Array.from(list)])))];
      if (isProgram(b)) { const d = decodeProgram(b).data; d[LAYER] = st.edit[LAYER]; storeProgram(d); st.slots.set(`${b[4]}:${b[5]}`, d); st.edit = loadProgram(Uint8Array.from(d), { prev: st.edit }); }
      if (isEdit(b)) st.edit = takeEdit(decodeProgram(b).data, st.edit);
      return null;
    },
  };
}

// ------------------------------------------------------------------ the page
const GROUPS = ['Program', 'Instrument 1', 'Instrument 2', 'Instruments', 'Oscillator 1', 'Oscillator 2', 'Oscillators', 'Glide', 'Low-Pass Filter', 'Amplifier', 'Filter Envelope', 'Amp Envelope',
  'Envelope 3', 'Envelope 4', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', ...Array.from({ length: 16 }, (_, k) => `Mod ${k + 1}`), 'Mod Wheel', 'Pressure', 'Breath', 'Velocity', 'Foot',
  'Effect 1', 'Effect 2', 'Unison', 'Keyboard', 'Clock', 'Arpeggiator', 'Sequencer'];
const polyGrid = (kind, layer) => ({
  wide: true,
  note: kind === 'n' ? 'Up to six notes a step (Unison plays Note 1 only). Tie holds the notes of the step before. Steps after the length are dimmed.' : 'Off: no note in that lane; Velocity 1 Rest: the step plays nothing.',
  pattern: ({ data, params }) => {
    const byKey = new Map(params.map((p) => [p.key, p]));
    const l = layer ? 'b' : 'a';
    const lane = (kd, k) => Array.from({ length: STEPS }, (_, s) => byKey.get(`${l}s${s + 1}${kd}${k}`));
    const lanes = Array.from({ length: LANES }, (_, k) => (kind === 'n'
      ? { label: `Note ${k + 1}`, kind: 'bar', min: 0, max: 127, zero: 0, names: NOTE_TEXTS.slice(0, 128), steps: lane('n', k + 1) }
      : { label: `Velocity ${k + 1}`, kind: 'bar', min: 0, max: 127, zero: 0, ...(k === 0 ? { names: { 0: 'Rest' } } : {}), steps: lane('v', k + 1) }));
    if (kind === 'n') lanes.unshift({ label: 'Tie', kind: 'bar', min: 0, max: 1, zero: 0, names: { 1: 'Tie' }, steps: lane('tie', '') });
    return { length: STEPS, end: data ? sequenceLength(data, layer) : STEPS, stepLabel: (i) => String(i + 1), lanes };
  },
});
/** Start or stop the poly sequence (0x9D028EA0 / 0x9D01D310): layer A's, with A/B Mode on Stack both. Nothing is stored. */
export const seqPlay = (on, ctx) => nrpn(ch(ctx), SEQ_NRPN, on ? 1 : 0);
/** The layers a start plays: B only in Stack. */
const seqLayers = (d) => (d[AB_AT] === STACK ? [0, 1] : [0]);
const SEQ_ACTIONS = [
  { label: 'Play sequence', title: 'Starts the poly sequence: layer A, in Stack both layers. Turns the arpeggiator off. Seq Pedal Mode (Global) must be Normal',
    run(api) {
      api.send(seqPlay(true, api.ctx));
      const d = Uint8Array.from(api.data), arp = seqLayers(d).filter((l) => d[at(l, ARP_AT)]);
      if (arp.length) { for (const l of arp) d[at(l, ARP_AT)] = 0; api.setData(d); } // (as the OS)
    } },
  { label: 'Stop sequence', title: 'Stops the poly sequence', run: (api) => api.send(seqPlay(false, api.ctx)) },
  { label: 'Transpose sequence', title: 'Shifts the poly sequence while it plays. Nothing is stored',
    async run(api) {
      const r = await api.form('Transpose sequence', [{ key: 'by', label: 'Half steps', type: 'select', value: '0',
        options: Array.from({ length: 49 }, (_, i) => 24 - i).map((v) => ({ value: String(v), label: v > 0 ? `+${v}` : v ? String(v) : '0 (as written)' })) }], 'Send', 'Not in the manual: found in the OS. A key can change it again.');
      if (r) api.send(nrpn(ch(api.ctx), TRANSPOSE_NRPN, 60 + Number(r.by)));
    } },
];
const nameBox = (label, layer) => ({
  label, length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: (d) => nameIn(d, layer), set: (d, t) => setName(Uint8Array.from(d), t, layer),
  send: (d, ctx, before) => {
    const a = (i) => at(layer, NAME_AT + i);
    return Array.from({ length: NAME_LENGTH }, (_, i) => i).filter((i) => !before || before[a(i)] !== d[a(i)]).flatMap((i) => nrpn(ch(ctx), 2048 * layer + NAME_AT + i, d[a(i)]));
  },
});

export default {
  simulate,
  unitSetup: [{ ...dsiCable('MIDI Sysex Cable', 'MIDI or USB, the port in use', 'GLOBAL'), more: 'The instrument names can be read over USB only.' },
    dsiParam('MIDI Param Receive', 'NRPN', 'GLOBAL'), dsiControl('MIDI Control', 'GLOBAL')],
  coverage: 'Edits the Prophet X / XL programs live: both layers, every named parameter. Reads and stores the 1536 programs, the globals, play lists and alternative tunings; reads the instrument names. Checked with its own OS 2.2.2 in an emulator, not on hardware.',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: isIdentity,
  describeIdentity,
  minGap: 15,
  recognise: (raw) => isProgram(raw) || isEdit(raw) || isPlaylists(raw) || isTuning(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID) || isTuning(raw),
  isRequest: (raw) => (ours(raw) && [0x05, 0x06, 0x0e, 0x68, 0x5d].includes(raw[3])) || isTuningRequest(raw),
  describe: (raw) => {
    if (isTuning(raw)) { const { slot, data } = decodeTuning(raw); return `Prophet X alternative tuning ${slot} ${tuningName(data)}`; }
    if (isTuningRequest(raw)) return 'Tuning dump request (the Prophet X does not answer it)';
    if (!ours(raw)) return null;
    if (isProgram(raw)) return `Prophet X program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
    if (isEdit(raw)) return `Prophet X edit buffer ${nameOf(decodeProgram(raw).data)}`;
    return { 0x05: 'Prophet X program request', 0x06: 'Prophet X edit buffer request', 0x0e: 'Prophet X globals request', 0x0f: 'Prophet X globals', 0x68: 'Prophet X instrument names request', 0x69: 'Prophet X instrument names', 0x5c: 'Prophet X play lists', 0x5d: 'Prophet X play list request' }[raw[3]] ?? null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: readProgram(r.data, isEdit(m)), msgs: [m] }]; }
    if (isTuning(m)) { const t = decodeTuning(m); return [{ key: String(i), label: `Alt tuning ${t.slot}`, name: tuningName(t.data), object: 'tuning', data: t.data, msgs: [m] }]; }
    // play lists: the 5C goes twice to be taken whole (a dump holds the reply twice: one item)
    if (isPlaylists(m)) {
      if (i > 0 && isPlaylists(msgs[i - 1]) && msgs[i - 1].join() === m.join()) return [];
      const d = Uint8Array.from(m.slice(4, -1));
      return [{ key: String(i), label: 'Play lists', name: 'Play lists', object: 'playlist', data: takePlaylists(d, d.subarray(128)), msgs: [m, m] }];
    }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, sections: SECTIONS,
      layout: GROUPS.map((group) => ({ group })).concat(['Poly Seq Notes', 'Poly Seq Velocities'].map((group) => ({ group, wide: true }))),
      name: nameOf,
      nameField: [nameBox('Name', 0), nameBox('Layer B name', 1)],
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn == null || p.readOnly ? null : nrpn(ch(ctx), p.nrpn, p.bitByte != null ? data[p.bitByte] : v)),
      sendAll: { label: 'Send to the edit buffer', build: (data, ctx) => editMessages(data, ctx) },
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return readProgram(decodeProgram(m).data, isEdit(m)); return null; },
      groupInfo: {
        'Poly Seq Notes': polyGrid('n', 0), 'Poly Seq Velocities': polyGrid('v', 0),
        Program: { note: 'Layer B plays with A/B Mode on Stack or Split. These settings belong to the whole program.' },
        'Instrument 1': { note: 'The samples stay on the Prophet X: a program keeps which instrument it plays (bank, type, number) and its name, which the Prophet X fills in.' },
        Unison: { note: 'Chord Note 1-8: the chord memory Unison Mode Chord plays.' },
      },
      multi: {
        page: 'MIDI channels', label: 'Layers', count: 2, section: (i) => `${i ? 'b' : 'a'}fx`, partLabel: (i) => `Layer ${i ? 'B' : 'A'}`,
        columns: [{ label: 'Volume', params: ['Program Volume'] }, { label: 'Pan Spread', params: ['Pan Spread'] }, { label: 'Key Mode', params: ['Key Mode'] }, { label: 'Unison', params: ['Unison On/Off'] }],
        note: 'With Multi Mode on (Global), layer A plays on the Prophet X\'s MIDI channel and layer B on the next one.',
      },
      slots: {
        label: 'Programs', banks: BANKS, count: 128, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => readProgram(decodeProgram(raw).data)),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => nameOf(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => storeMessages(data, b, i, ctx),
        recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]],
        writable: () => true,
        note: () => 'Edit reads a program; Store writes the editor\'s program into the slot; Play selects it (bank select CC 32 0-11: U1-U4, F1-F4, A1-A4; then the program change).',
      },
      actions: [...SEQ_ACTIONS, {
        label: 'Get instrument names', needs: 'reply',
        title: 'Reads the names of the instruments on the Prophet X (all banks) into the Instrument lists. Needs Global > MIDI Sysex Cable set to USB and a USB connection.',
        run: async (api) => {
          // the reply is 64 bytes an instrument (about 60 KB for the factory library alone): a long wait over DIN
          const reply = await api.g.client.request(Uint8Array.from(requestNames()), { match: (_m, r) => isNames(r), timeout: 120000 });
          const raw = reply.raw ?? reply;
          if (!namesComplete(raw)) throw new Error('The instrument names came incomplete. Set Global > MIDI Sysex Cable to USB on the Prophet X and connect it by USB, then try again.');
          const n = loadNames(decodeNames(raw));
          api.toast(`${n} instrument names read`, 'good');
          api.refresh();
        },
      }],
      toCommon, fromCommon,
      generator: GENERATOR,
    },
    {
      key: 'playlist', page: 'Play Lists', icon: '☰', label: 'Play lists', size: PL_SIZE, init: playlistsInit, params: PLAYLIST_PARAMS, cols: 4, namesFrom: ['program'],
      layout: Array.from({ length: 10 }, (_, k) => ({ group: `Set ${k + 1}` })),
      name: () => 'Play lists',
      notLive: true,
      request: () => requestPlaylists(), match: isPlaylists, decode: (raw) => Uint8Array.from(raw.slice(4, -1)),
      // the Prophet X sends them on its own too (Global > Send Playlist, Dump All Banks)
      receive: (raw) => (isPlaylists(raw) ? Uint8Array.from(raw.slice(4, -1)) : null),
      warning: () => 'Each set holds four lists of four programs (the Prophet X\'s Play List button). Changes go to the Prophet X when you press Send.',
      sendAll: { memory: true, label: 'Send to the Prophet X', title: 'Writes all play lists into the Prophet X. The message goes twice: the Prophet X keeps the whole lists only from the second.', build: (data) => playlistsMessages(data) },
      toSyx: (data) => playlistsMessages(data).flat(),
      fromSyx: (msgs) => { for (const m of msgs) if (isPlaylists(m)) { const d = Uint8Array.from(m.slice(4, -1)); return takePlaylists(d, d.subarray(128)); } return null; },
      patchKinds: ['playlist'],
      toCommon: playlistsToCommon, fromCommon: playlistsFromCommon,
    },
    {
      key: 'tuning', page: 'Alt Tunings', icon: '♯', label: 'Alternative tuning', size: TUNING_SIZE, init: tuningInit, params: TUNING_PARAMS, cols: 4, layout: TUNING_LAYOUT,
      name: tuningName, notLive: true,
      nameField: { length: 16, help: '16 characters, ASCII 32-126 (the Prophet X shows it in Alt. Tunings and the program\'s Scale)', get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
      warning: () => 'Send writes this tuning into its slot and selects it in Global > Alt. Tunings. Get waits for a tuning the Prophet X sends (Global > Send One Scale).',
      groupInfo: { 'Alt Tuning': { note: 'Each key\'s pitch as a note and cents above it (MIDI Tuning Standard: 1/16384 of a semitone). Middle C is note 60.' } },
      fetchOnOpen: false,
      fetch: async (api) => {
        api.toast?.(SEND_SCALE, 'info', 12000);
        api.g.setBusy?.(1, 'Waiting for a tuning from the Prophet X');
        try { return decodeTuning(await waitFor(api.g, isTuning, 'tuning')).data; } finally { api.g.setBusy?.(0); }
      },
      // Send One Scale / Send All Scales: each tuning the Prophet X sends (the last one stays on the page; a recording or
      // the complete dump keeps them all)
      receive: (raw) => (isTuning(raw) ? decodeTuning(raw).data : null),
      sendAll: { memory: true, label: 'Send to the slot', title: 'Writes this tuning into its slot (2-65 in Alt. Tunings) on the Prophet X and selects it', build: (data) => tuningFrame(data) },
      actions: TUNING_PRESETS.map(([label, title, make]) => ({ label, title: `${title} (not sent until you press Send to the slot)`, run: (api) => api.setData(make(api.data)) })),
      toSyx: (data) => tuningFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isTuning(m)) return decodeTuning(m).data; return null; },
      patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
      toCommon: tuningToCommon, fromCommon: tuningFromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: initGlobals, params: GLOBALS, cols: 2,
      sections: [{ key: 'settings', label: 'Settings' }],
      layout: ['Tuning', 'MIDI', 'Global', 'Pedals', 'Keyboard', 'Not in the menu'].map((group) => ({ group })),
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      // value LSB (CC 38) before MSB (CC 6): the Prophet X takes a value at either with the other's last byte, and a stale
      // MIDI channel at CC 6 would move the channel before the CC 38
      sendParam: (p, v, data, ctx) => { if (p.nrpn == null || p.readOnly) return null; const m = nrpn(ch(ctx), p.nrpn, v); return [m[0], m[1], m[3], m[2]]; },
      warning: () => 'The Prophet X sends its globals on request and takes them as NRPN changes: each change here is sent as one.',
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' },
    { label: 'Instrument names', bytes: () => requestNames(), needs: 'reply' },
    { label: 'Play lists', bytes: () => requestPlaylists(), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 128 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.4,
      accept: (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, entry: label }))),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
    // asked twice: the dump holds the 5C twice, so sending it back sets the whole lists (the Prophet X keeps them whole
    // only from a second 5C)
    { label: 'Play lists', bytes: () => [requestPlaylists(), requestPlaylists()], expect: 2, timeout: 3000, seconds: 0.3, accept: isPlaylists },
    // the Prophet X answers no tuning request: its tunings come when the user sends them from its Global menu
    { label: 'Alternative tunings: on the Prophet X, Global > Send All Scales > Dump Now', group: 'Alternative tunings (press Global > Send All Scales on the Prophet X when the dump asks)', optional: true,
      bytes: () => tuningRequest(), expect: TUNING_SLOTS, timeout: 90000, quiet: 5000, seconds: 20, accept: isTuning, silentOk: true },
  ],
};

export const _test = { A_ONLY, KEPT, simulate, toCommon, fromCommon, MOD_DESTS, CATEGORIES, INST_BANKS, playlistsToCommon, playlistsFromCommon, PLAYLIST_PARAMS, PL_BANKS };
