// Korg microKORG 2 (2024): virtual analog synthesizer with two timbres (3 oscillators, noise, a morphing filter,
// 2 EGs, 2 LFOs, 6 virtual patches each), a vocal processor (16-band vocoder, hard tune, harmonizer), MOD / DELAY /
// REVERB effects, a 2-band EQ, the step arpeggiator and a loop recorder; 256 programs in 4 banks (CLASSIC, MODERN,
// FUTURE, USER) of 8 genres x 8. USB-C and MIDI IN / OUT.
//
// Its OS is not readable: the system updates (2.0.2 and 1.02) are encrypted from their first byte, so nothing here
// comes from the OS or runs its receiver (docs/devices/korg-microkorg-2.md). Built from Korg's public documents:
// - MIDI Implementation rev 1.0 (2024.05.10): the messages and Tables 1-7 of the program (OS 1.x, 1324 bytes, every
//   value a 16-bit little-endian word), the lists T-1 to T-16.
// - Owner's Manual (published 10/2024) and its HTML version (the DWGS, OneShot, patch and Performance Edit lists are
//   figures there), the Update 2.0 guide, the Voice Name List.
// - Korg's microKORG2 Sound Librarian, read in Ghidra without running it: 1.0.2 (OS 1.x) and 1.1.0 ("microKORG2
//   version 2.0.0 support"), and the 256 factory programs it carries.
// What the Librarian shows against the MIDI implementation:
// - OS 2.x programs are 1412 bytes (1.1.0 packs 1412 bytes into 1614 for 40 and 4C and takes nothing shorter); the
//   1324-byte program of Table 1 is OS 1.x (1.0.2: 1514 packed bytes). The 88 bytes after 1323 are OS 2.0 data whose
//   layout Korg has not published (kept as read).
// - OS 2.0 numbers the effect types MOD 0-8 + 9 User, DELAY 10-15 + 16 User, REVERB 17-22 + 23 User (1.1.0's program
//   list); OS 1.x: MOD 0-8, DELAY 9-14, REVERB 15-20 (Table 1 T-3, 1.0.2, the factory programs).
// - A 96-byte global moves with 0E (request) and 51 (dump); the 8 favorites are its bytes 64-71 (both Librarians
//   read the global, change those bytes and send it back). The rest of the global is not documented.
// - 11 (write request) is in the MIDI implementation but the Librarian writes a program with 4C, as this editor does.
// What the factory programs show against Tables 5-7: the MOD parameters are stored by panel knob (MOD page knobs 2-5
// at +14..+20, MOD EXTRA knobs 1-5 at +22..+30), not as Tables 5-1..5-9 list them; the synced DELAY time and
// TREMOLO speed are at +32; Patch Connect 1 is On; LFO Key Trigger holds 1 (Timbre) or 2 (Voice).
//
// Messages: F0 42 3g 00 01 71 ff. 10 -> 40 (edit buffer), 1C pp PP -> 4C pp PP (one program of 0-255), 0E -> 51
// (global); 40 / 4C / 51 load (answers 23, 24, 26); 11 pp PP writes the edit buffer (21 / 22). Identity family 71 01,
// member 01 00, version as three bytes. No parameter change message: every edit sends the whole program (40).

import { korgRefusal } from './korg-refusal.js';
import { named, readParam, writeParam } from '../../core/model/memmap.js';
import { pack, unpack } from './korg-ms2000.js';
import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { charRange } from '../generic/namefield.js';

export { pack, unpack };
export const PROGRAM_SIZE = 1412; // OS 2.x (Sound Librarian 1.1.0)
export const PROGRAM_SIZE_V1 = 1324; // OS 1.x (MIDI implementation NOTE 1, Sound Librarian 1.0.2)
export const GLOBAL_SIZE = 96; // both Sound Librarians
export const PROGRAMS = 256;
const ID = [0x00, 0x01, 0x71];
const NAME_LEN = 19; // Table 1: bytes 4-22

// ------------------------------------------------------------------ messages
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x42 && (raw[2] & 0xf0) === 0x30 && raw[3] === ID[0] && raw[4] === ID[1] && raw[5] === ID[2];
const fn = (raw) => (isOwn(raw) ? raw[6] : -1);
const hdr = (ctx, f) => [0xf0, 0x42, 0x30 | ((ctx?.deviceId ?? 0) & 15), ...ID, f];
const pp = (n) => [n & 0x7f, (n >> 7) & 0x7f];
export const msg = {
  programRequest: (ctx) => [...hdr(ctx, 0x10), 0xf7],
  oneProgramRequest: (ctx, n) => [...hdr(ctx, 0x1c), ...pp(n), 0xf7],
  globalRequest: (ctx) => [...hdr(ctx, 0x0e), 0xf7],
  program: (ctx, data) => [...hdr(ctx, 0x40), ...pack(toUnit(data)), 0xf7],
  oneProgram: (ctx, n, data) => [...hdr(ctx, 0x4c), ...pp(n), ...pack(toUnit(data)), 0xf7],
  global: (ctx, data) => [...hdr(ctx, 0x51), ...pack(data), 0xf7],
  writeProgram: (ctx, n) => [...hdr(ctx, 0x11), ...pp(n), 0xf7],
};
const progNo = (raw) => raw[7] | (raw[8] << 7);
const dumpData = (raw) => unpack(raw.slice(fn(raw) === 0x4c ? 9 : 7, -1));
const DUMPS = { 0x40: PROGRAM_SIZE_V1, 0x4c: PROGRAM_SIZE_V1, 0x51: GLOBAL_SIZE }; // the least a dump holds
const TAKES = [0x10, 0x11, 0x1c, 0x0e, 0x40, 0x4c, 0x51];
const NAMES = {
  0x10: 'current program request', 0x11: 'program write request', 0x1c: 'program request', 0x0e: 'global request',
  0x40: 'current program dump', 0x4c: 'program dump', 0x51: 'global dump', 0x21: 'write completed', 0x22: 'write error',
  0x23: 'data load completed', 0x24: 'data load error', 0x26: 'data format error',
};
const ANSWERS = [0x21, 0x22, 0x23, 0x24, 0x26];
const REQUESTS = [0x0e, 0x10, 0x1c];
const sized = (m) => DUMPS[fn(m)] !== undefined && m.length > 8 && m[m.length - 1] === 0xf7 && dumpData(m).length >= DUMPS[fn(m)];

// ------------------------------------------------------------------ OS 1.x and OS 2.x programs
// The editor keeps every program at 1412 bytes. A 1324-byte (OS 1.x) program gets 88 zero bytes after it, as Korg's
// Sound Librarian 1.1.0 pads a 1324-byte file; nothing else changes. Its effect types keep the OS 1.x numbers: a
// program counts as OS 2.x when its first word (1 in every factory program) is 2 or more or the 88 bytes are not all
// zero, else as OS 1.x (how OS 2.x itself tells them apart is not documented).
const word = (d, o) => ((d[o] | (d[o + 1] << 8)) << 16) >> 16;
const setWord = (d, o, v) => { d[o] = v & 0xff; d[o + 1] = (v >> 8) & 0xff; };
export const isV2 = (d) => word(d, 0) >= 2 || d.subarray(PROGRAM_SIZE_V1, PROGRAM_SIZE).some((b) => b !== 0);
/** Any program data (1324 or 1412 bytes or more) as the editor's 1412 bytes. */
export function toProgram(d) {
  const out = new Uint8Array(PROGRAM_SIZE);
  out.set(d.subarray(0, Math.min(d.length, d.length >= PROGRAM_SIZE ? PROGRAM_SIZE : PROGRAM_SIZE_V1)));
  return out;
}
// The unit the editor talks to: an OS 1.x unit answers 1324-byte dumps and takes those (MIDI implementation NOTE 1).
const unitState = { v1: false };
const noteUnit = (d) => { unitState.v1 = d.length < PROGRAM_SIZE; return d; };
/** What goes to the unit: 1412 bytes, or the first 1324 for an OS 1.x unit (an OS 2.x program's effect types moved
 *  back to the OS 1.x numbers, User types to the first type). */
export function toUnit(d) {
  if (!unitState.v1) return d.length === PROGRAM_SIZE ? d : toProgram(d);
  const out = Uint8Array.from(d.subarray(0, PROGRAM_SIZE_V1));
  if (d.length >= PROGRAM_SIZE && isV2(d)) {
    for (const fx of FX) setWord(out, fx.base + 2, fx.toV1(fx.typeOf(d)));
  }
  return out;
}

// ------------------------------------------------------------------ programs C.A1-U.H8
// BANK (CLASSIC, MODERN, FUTURE, USER), the PROGRAM SELECT dial (8 genres) and PROGRAM NUMBER 1-8 (Owner's Manual
// p.28): program n = bank * 64 + genre * 8 + number; MIDI bank select 00 / bank, program change 0-63 (*2).
export const BANKS = ['CLASSIC', 'MODERN', 'FUTURE', 'USER'];
export const GENRES = ['POP/ROCK', 'FUNK/SOUL', 'HIPHOP/R&B', 'HOUSE/DISCO', 'AMBIENT/ELECTRONICA', 'TECHNO/TRANCE', 'DNB/DUBSTEP', 'GAME/SFX'];
export const progLabel = (n) => `${'CMFU'[(n >> 6) & 3]}.${'ABCDEFGH'[(n >> 3) & 7]}${(n & 7) + 1}`;
export const programChange = (ctx, n) => {
  const c = (ctx?.deviceId ?? 0) & 15;
  return [[0xb0 | c, 0x00, 0x00], [0xb0 | c, 0x20, (n >> 6) & 3], [0xc0 | c, n & 0x3f]];
};

// ------------------------------------------------------------------ lists
// OSC 1-3 Wave List (Owner's Manual p.127, a figure in the HTML manual)
export const DWGS = [
  ...[1, 2, 3, 4, 5, 6, 7].map((i) => `SynSine ${i}`), ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `SynWave ${i}`),
  'Oct Saw', 'Oct Pulse', 'Oct Square', 'Oct Phat', '5th Saw', '5th Square', '5th Sine', '5th Wide',
  'LoRes Pulse 12', 'LoRes Pulse 25', 'LoRes Square', 'LoRes Triangle', ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `Digi ${i}`),
  'Inst EP 1', 'Inst EP 2', 'Inst EP 3', 'Inst Organ 1', 'Inst Organ 2', 'Inst Organ 3', 'Inst Clav', 'Inst Guitar',
  ...[1, 2, 3, 4].map((i) => `Bass ${i}`), ...[1, 2, 3, 4, 5].map((i) => `Bell ${i}`), ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `SynVox ${i}`),
  ...[1, 2, 3, 4].map((i) => `Airy ${i}`),
];
export const ONESHOT = [
  'Click Tight', 'Click Round', 'Click Grazing', 'Click Techy', 'Click Husky', 'Click Weak',
  'Perc Kick', 'Perc Slap', 'Perc Block', 'Perc Hihat', 'Perc Claves', 'Perc Guiro',
  'Foley TinCan', 'Foley Lute', 'Foley Rainstick', 'Foley IceDrop',
  'Metallic Coin', 'Metallic Pipe', 'Metallic Stick', 'Metallic Plate', 'Metallic Mute', 'Metallic Bowl', 'Metallic Bell', 'Metallic Blade',
  'Decay Shot', 'Decay Brush', 'Decay Filter', 'Decay Motion', 'Decay Zap', 'Decay Notice', 'Decay Blip', 'Decay Fall',
];
// T-1: Assign Knob Parameter List (the stored numbers; the manual's Performance Edit List leaves out the EQ entries
// 139-143, but factory programs use 139, 141 and 142)
const TIMBRE_ASSIGN = ['Unison Detune', 'Unison Spread', 'Porta Time', 'Trans', 'FineTune', 'Level', 'Pan',
  'OSC1 Wave', 'OSC1 Shape', 'OSC1 OSC Mod', 'OSC1 Semitone', 'OSC1 FineTune', 'OSC1 Level',
  'OSC2 Wave', 'OSC2 Shape', 'OSC2 OSC Mod', 'OSC2 Semitone', 'OSC2 FineTune', 'OSC2 Level',
  'OSC3 Wave', 'OSC3 Shape', 'OSC3 Semitone', 'OSC3 FineTune', 'OSC3 Level', 'Noise Type', 'Noise Color', 'Noise Level',
  'Filter Type', 'Filter Cutoff', 'Filter Reso', 'Filter Drive', 'Filter Keytrack',
  'AmpEG Attack', 'AmpEG Decay', 'AmpEG Sustain', 'AmpEG Release', 'AmpEG VeloSens',
  'FltEG Attack', 'FltEG Decay', 'FltEG Sustain', 'FltEG Release', 'FltEG Int',
  'LFO1 Freq', 'LFO1 Smooth', 'LFO2 Freq', 'LFO2 Delay', 'Patch1 Int', 'Patch2 Int', 'Patch3 Int', 'Patch4 Int', 'Patch5 Int', 'Patch6 Int'];
export const ASSIGN = ['NoAssign', ...TIMBRE_ASSIGN.map((n) => `Timbre1 ${n}`), ...TIMBRE_ASSIGN.map((n) => `Timbre2 ${n}`),
  'Tempo', 'Arp Swing', 'Arp Reso', 'Arp Type', 'Arp Octave', 'Arp Gate', 'Arp Step',
  'Vocal Vocoder Direct', 'Vocal Vocoder Synth', 'Vocal Vocoder Formant', 'Vocal Vocoder Reso', 'Vocal Vocoder Sens',
  'Vocal Hardtune Int', 'Vocal Hardtune Speed', 'Vocal Hardtune Formant',
  'Vocal Harmo Level', 'Vocal Harmo Stereo', 'Vocal Harmo Formant', 'Vocal Harmo Detune', 'Vocal Harmo Delay', 'Vocal Harmo Pitch1', 'Vocal Harmo Pitch2',
  'Effect Mod Param1', 'Effect Mod Param2', 'Effect Mod Param3', 'Effect Delay Param1', 'Effect Delay Param2', 'Effect Delay Param3', 'Effect Delay Param4',
  'Effect Reverb Param1', 'Effect Reverb Param2', 'Effect Reverb Param3', 'Effect Reverb Param4', 'LoopRec Stutter',
  'EQ Low Freq', 'EQ Low Gain', 'EQ High Freq', 'EQ High Gain', 'EQ Output F.Back', 'LoopRec Stutter Length', 'LoopRec Stutter Offset'];
// T-7 Patch Source List
export const PATCH_SOURCES = ['NoAssign', 'Velocity (+)', 'Velocity (+-)', 'KbdTrk (+)', 'KbdTrk (+-)', 'Pitch Bend', 'Mod.W (+)', 'Mod.W (+-)',
  'Flt EG (+)', 'Flt EG (+-)', 'Amp EG (+)', 'Amp EG (+-)', 'LFO1 (+)', 'LFO1 (+-)', 'LFO2 (+)', 'LFO2 (+-)', 'Noise', 'Analog'];
// T-8 Patch Destination List, as the Owner's Manual (PATCH 1-6 List) writes it
export const PATCH_DESTS = ['NoAssign', 'Unison Detune', 'Unison Spread', 'TIMBRE P.Time', 'TIMBRE Pitch', 'TIMBRE Level', 'TIMBRE Pan',
  'OSC1 Shape', 'OSC1 OSC Mod', 'OSC1 Pitch', 'OSC1 Level', 'OSC2 Shape', 'OSC2 OSC Mod', 'OSC2 Pitch', 'OSC2 Level',
  'OSC3 Shape', 'OSC3 Pitch', 'OSC3 Level', 'NOISE Color', 'NOISE Level', 'FILTER Type', 'FILTER Cutoff', 'FILTER Reso', 'FILTER Drive',
  'AMP EG Attack', 'AMP EG Decay', 'AMP EG Sustain', 'AMP EG Release', 'AMP EG Dcy&Rls',
  'FLT EG Attack', 'FLT EG Decay', 'FLT EG Sustain', 'FLT EG Release', 'FLT EG Dcy&Rls', 'FLT EG Int',
  'LFO1 Freq', 'LFO1 Smooth', 'LFO2 Freq', 'LFO2 Delay', 'ARP Swing', 'ARP Reso', 'ARP Type', 'ARP Octave', 'ARP Gate', 'ARP Steps',
  'VOCODER Mic', 'VOCODER Synth', 'VOCODER Formant', 'VOCODER Reso', 'VOCODER Sens', 'H.TUNE Int', 'H.TUNE Speed', 'H.TUNE Formant',
  'HARMONY HarmoLvl', 'HARMONY Stereo', 'HARMONY Formant', 'HARMONY Detune', 'HARMONY Delay', 'HARMONY Pitch1', 'HARMONY Pitch2',
  'MOD (Param1)', 'MOD (Param2)', 'MOD (Param3)', 'DELAY (Param1)', 'DELAY (Param2)', 'DELAY (Param3)', 'DELAY (Param4)',
  'REVERB (Param1)', 'REVERB (Param2)', 'REVERB (Param3)', 'REVERB (Param4)', 'EQ LowFreq', 'EQ Low Gain', 'EQ High Freq', 'EQ High Gain', 'EQ Feedback'];
export const ARP_TYPES = ['Up', 'Down', 'UpDown', 'DownUp', 'Converge', 'Diverge', 'Manual', 'Random 1', 'Random 2', 'Trigger'];
export const SCALE_TYPES = ['Major', 'minor', 'Major Penta', 'minor Penta', 'Major Blues', 'minor Blues', 'Raga', 'Japanese', 'BassLine', '4th', '5th', 'Chromatic'];
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
// T-4 / T-5: EQ frequencies (Hz; tenths of kHz)
export const EQ_LOW = [40, 48, 55, 63, 70, 78, 85, 93, 100, 108, 116, 123, 131, 138, 146, 153, 161, 169, 176, 184, 191, 199, 206, 214, 221, 229, 237, 244, 252, 259, 267, 274,
  282, 289, 297, 305, 312, 320, 327, 335, 342, 350, 357, 365, 373, 380, 388, 395, 403, 410, 418, 426, 433, 441, 448, 456, 463, 471, 478, 486, 494, 501, 509, 516,
  524, 531, 539, 546, 554, 562, 569, 577, 584, 592, 599, 607, 614, 622, 630, 637, 645, 652, 660, 667, 675, 683, 690, 698, 705, 713, 720, 728, 735, 743, 751, 758,
  766, 773, 781, 788, 796, 803, 811, 819, 826, 834, 841, 849, 856, 864, 871, 879, 887, 894, 902, 909, 917, 924, 932, 940, 947, 955, 962, 970, 977, 985, 992, 1000];
export const EQ_HIGH = [10, 11, 13, 14, 15, 17, 18, 19, 21, 22, 23, 25, 26, 27, 29, 30, 31, 33, 34, 35, 37, 38, 39, 41, 42, 43, 45, 46, 47, 49, 50, 51,
  53, 54, 56, 57, 58, 60, 61, 62, 64, 65, 66, 68, 69, 70, 72, 73, 74, 76, 77, 78, 80, 81, 82, 84, 85, 86, 88, 89, 90, 92, 93, 94,
  96, 97, 98, 100, 101, 102, 104, 105, 106, 108, 109, 110, 112, 113, 114, 116, 117, 118, 120, 121, 122, 124, 125, 126, 128, 129, 130, 132, 133, 134, 136, 137,
  139, 140, 141, 143, 144, 145, 147, 148, 149, 151, 152, 153, 155, 156, 157, 159, 160, 161, 163, 164, 165, 167, 168, 169, 171, 172, 173, 175, 176, 177, 179, 180];
/** T-6: Filter Keytrack (-63..63 -> -200.0..200.0 %: 48 steps to 100 %, then 15 to 200 %, tenths cut off). */
export function keytrackText(v) {
  const a = Math.abs(v);
  const pct = a <= 48 ? (a * 100) / 48 : 100 + ((a - 48) * 100) / 15;
  const t = Math.floor(pct * 10 + 1e-9) / 10;
  return `${v < 0 ? '-' : ''}${t.toFixed(1)}%`;
}
/** T-10..T-16: harmony pitch in scale steps for a scale of n notes (T-10 names the steps as intervals). */
function harmonyList(n, intervals = false) {
  const step = (k, sign) => (intervals ? `${sign}${['', '2nd', '3rd', '4th', '5th', '6th', '7th'][k]}` : `^${sign}${k}`);
  const down = Array.from({ length: n - 1 }, (_, i) => step(n - 1 - i, '-'));
  const up = Array.from({ length: n - 1 }, (_, i) => step(i + 1, '+'));
  return ['-2 Oct', ...down.map((s) => `${s} -1 Oct`), '-1 Oct', ...down, 'Unison', ...up, '+1 Oct', ...up.map((s) => `${s} +1 Oct`), '+2 Oct'];
}
export const HARMONY = {
  Natural: harmonyList(7, true), Penta: harmonyList(5), Blues: harmonyList(6), Raga: harmonyList(7),
  Fourths: harmonyList(3), Fifths: harmonyList(2), Chromatic: harmonyList(12),
};
const SYNC_LFO = ['1/1', '1/2', '1/3', '1/4', '1/6', '1/8', '1/12', '1/16', '1/24', '1/32'];
const SYNC_DELAY = ['1/64', '1/32', '1/24', '1/16', '1/12', '3/32', '1/8', '1/6', '3/16', '1/4', '1/3', '3/8', '1/2', '3/4', '1/1'];
const SYNC_TREMOLO = [...SYNC_DELAY].reverse();

// ------------------------------------------------------------------ program parameters
// Every value is a 16-bit little-endian word (NOTE 3), signed where it can go below 0.
const OFF_ON = named(['Off', 'On']);
const sgn = (v) => (v > 0 ? `+${v}` : String(v));
const pct = (v) => `${v}%`;
const pan = (v) => (v === 0 ? 'Center' : v < 0 ? `L${-v}` : `R${v}`);
const opt = (list, first = 0) => named(list, first);
const W = (key, offset, label, x = {}) => ({ key, offset, size: 2, littleEndian: true, signed: true, min: 0, max: 127, label, ...x });

const TIMBRE_BASE = { 1: 104, 2: 456 };
const OSC_WAVES = ['Saw', 'Square', 'Triangle', 'Sine', 'DWGS', 'OneShot'];
function timbreParams(t) {
  const b = TIMBRE_BASE[t];
  const s = `t${t}`;
  const P = (k, o, label, group, x = {}) => W(`${s}_${k}`, b + o, label, { group, section: s, ...x });
  const out = [
    P('level', 0, 'Level', 'Timbre Mix', { help: 'TIMBRE MIX (long-press TIMBRE).' }),
    P('pan', 2, 'Pan', 'Timbre Mix', { min: -63, max: 63, format: pan }),
    P('poly', 8, 'Poly/Mono', 'Voice', { max: 2, options: opt(['Poly', 'Mono Legato', 'Mono Retrigger']) }),
    P('unison', 12, 'Unison', 'Voice', { max: 7, options: opt(['Off', ...[2, 3, 4, 5, 6, 7, 8].map((n) => `${n} Voice`)]), help: 'Up to 8 voices in Single, 4 in Dual.' }),
    P('udetune', 14, 'U.Detune', 'Voice', { help: 'Unison Detune (CC#33).' }),
    P('uspread', 16, 'U.Spread', 'Voice', { help: 'Unison Spread (CC#34).' }),
    P('porta', 24, 'PortaTime', 'Pitch', { help: 'Portamento Time (CC#5).' }),
    P('portamode', 26, 'PortaMode', 'Pitch', { max: 1, options: opt(['Fingered', 'Always']) }),
    P('transpose', 28, 'Transpose', 'Pitch', { min: -24, max: 24, format: sgn }),
    P('fine', 30, 'Fine Tune', 'Pitch', { min: -50, max: 50, format: sgn, unit: 'cent' }),
    P('pbrange', 32, 'PB Range', 'Pitch', { min: -24, max: 24, format: sgn, help: 'Pitch Bend Range in semitones. OS 2.0 sets up and down apart (hold OCTAVE SHIFT); where it keeps the down range is not published.' }),
  ];
  for (let k = 0; k < 3; k++) {
    const o = 40 + 24 * k;
    const g = `OSC ${k + 1}`;
    out.push(
      P(`osc${k + 1}_wave`, o, 'Wave', g, { max: 5, options: opt(OSC_WAVES), help: 'OS 2.0 adds USER on OSC 1 (a logue SDK oscillator); its stored value is not published.' }),
      P(`osc${k + 1}_shape`, o + 2, 'Shape', g, { help: 'Shape/Sample with Saw-Sine: Saw 0 saw ... 127 an octave up; Square the pulse width (0 = 50 %); Triangle and Sine the fold.' }),
      P(`osc${k + 1}_dwgs`, o + 4, 'DWGS', g, { max: 63, options: DWGS.map((n, i) => [i, `${i + 1} ${n}`]), help: 'Shape/Sample with the DWGS wave.' }),
      P(`osc${k + 1}_oneshot`, o + 6, 'OneShot', g, { max: 31, options: ONESHOT.map((n, i) => [i, `${i + 1} ${n}`]), help: 'Shape/Sample with the OneShot wave.' }),
    );
    if (k < 2) out.push(P(`osc${k + 1}_mod`, o + 10, 'OSC Mod', g, { format: (v) => (v ? String(v) : 'Off'), help: 'OSC Mod Amount: how much OSC 3 modulates this oscillator (OSC Mod Type on OSC 3).' }));
    else out.push(P('modtype', 18, 'ModType', g, { max: 4, options: opt(['Disable', 'Ring', 'Sync', 'Ring&Sync', 'VPM']), help: 'OSC Mod Type: how OSC 3 modulates OSC 1 and 2.' }));
    out.push(
      P(`osc${k + 1}_semi`, o + 12, 'Semitones', g, { min: -24, max: 24, format: sgn }),
      P(`osc${k + 1}_fine`, o + 14, 'FineTune', g, { min: -50, max: 50, format: sgn, unit: 'cent' }),
      P(`osc${k + 1}_kbd`, o + 16, `OSC${k + 1} KBD`, 'Noise', { max: 1, options: opt(['Ratio', 'Fixed']), help: 'OSC Keytrack (NOISE page). OS 2.0 adds Ratio Low and Fixed Low for OSC 3; their stored values are not published.' }),
      P(`osc${k + 1}_level`, o + 8, `OSC${k + 1} Lvl`, 'Mixer'),
    );
  }
  out.push(
    P('noise_type', 112, 'Noise Type', 'Noise', { max: 3, options: opt(['LPF', 'HPF', 'BPF', 'Deci']) }),
    P('noise_color', 114, 'Noise Color', 'Noise'),
    P('noise_level', 116, 'Noise Lvl', 'Mixer'),
    P('flt_type', 128, 'Type', 'Filter', { format: (v) => ({ 0: 'LP4', 32: 'LP2', 64: 'BP2', 96: 'HP2', 127: 'HP4' }[v] || String(v)), help: 'Morphs LP4 (0), LP2 (32), BP2 (64), HP2 (96), HP4 (127); values between mix the neighbours.' }),
    P('flt_cutoff', 130, 'Cutoff', 'Filter'),
    P('flt_reso', 132, 'Resonance', 'Filter'),
    P('flt_drive', 136, 'Drive', 'Filter'),
    P('flt_kbd', 134, 'Keytrack', 'Filter', { min: -63, max: 63, format: keytrackText }),
    P('feg_a', 144, 'Attack', 'Filter EG'), P('feg_d', 146, 'Decay', 'Filter EG'), P('feg_s', 148, 'Sustain', 'Filter EG'), P('feg_r', 150, 'Release', 'Filter EG'),
    P('feg_int', 152, 'Intensity', 'Filter EG', { min: -63, max: 63, format: sgn }),
    P('aeg_a', 160, 'Attack', 'Amp EG'), P('aeg_d', 162, 'Decay', 'Amp EG'), P('aeg_s', 164, 'Sustain', 'Amp EG'), P('aeg_r', 166, 'Release', 'Amp EG'),
    P('aeg_vel', 170, 'Velocity', 'Amp EG', { help: 'Velocity Sens.' }),
  );
  for (const [k, o] of [[1, 176], [2, 200]]) {
    const g = `LFO ${k}`;
    out.push(
      P(`lfo${k}_wave`, o, 'Wave', g, { max: 4, options: opt(['Triangle', 'Saw Down', 'Saw Up', 'Square', 'Sample & Hold']) }),
      P(`lfo${k}_mode`, o + 2, 'Mode', g, { max: 2, options: opt(['Tempo', 'Free', 'One Shot']) }),
      P(`lfo${k}_freq`, o + 4, 'Freq', g, { help: 'Frequency with Mode Free or One Shot.' }),
      P(`lfo${k}_sync`, o + 6, 'Freq (Tempo)', g, { max: 9, options: opt(SYNC_LFO), help: 'Frequency with Mode Tempo: one LFO cycle per note length.' }),
      P(`lfo${k}_keysync`, o + 8, 'Key Sync', g, { max: 2, options: opt(['Off', 'Timbre', 'Voice']), help: 'With Mode Tempo or Free.' }),
      P(`lfo${k}_keytrig`, o + 10, 'Key Trigger', g, { min: 1, max: 2, options: [[1, 'Timbre'], [2, 'Voice']], help: 'With Mode One Shot. Stored 1 / 2 as Key Sync stores Timbre / Voice (the factory programs; the MIDI implementation says 0 / 1).' }),
      k === 1 ? P('lfo1_smooth', o + 14, 'Smooth', g) : P('lfo2_delay', o + 12, 'Delay', g),
    );
  }
  for (let k = 0; k < 6; k++) {
    const o = 224 + 16 * k;
    const g = `Patch ${k + 1}`;
    out.push(
      P(`p${k + 1}_src1`, o + 2, 'Source 1', g, { max: 17, options: opt(PATCH_SOURCES), help: 'OS 2.0 adds Osc3 as a source; its stored value is not published.' }),
      P(`p${k + 1}_src2`, o + 4, 'Source 2', g, { max: 17, options: opt(PATCH_SOURCES) }),
      P(`p${k + 1}_dest`, o + 6, 'Dest', g, { max: 75, options: opt(PATCH_DESTS) }),
      P(`p${k + 1}_int`, o + 8, 'Intensity', g, { min: -63, max: 63, format: sgn }),
      P(`p${k + 1}_on`, o, 'Connect', g, { max: 1, options: OFF_ON, help: 'Patch Connection: 1 is On in every factory program (the MIDI implementation says 0 On, 1 Off).' }),
    );
  }
  return out;
}

const C = (k, offset, label, group, x = {}) => W(k, offset, label, { group, section: 'common', ...x });
const commonParams = [
  C('timbremode', 24, 'Timb Mode', 'Voice', { max: 1, options: opt(['Single', 'Dual']), help: 'Single: one timbre, 8 voices. Dual: both timbres, 4 voices each. OS 2.0 can also split the keyboard (TIMBRE MIX: Split Point); where that is kept is not published.' }),
  C('octave', 26, 'Octave Shift', 'Voice', { min: -3, max: 3, format: sgn, help: 'OCTAVE SHIFT UP / DOWN, kept in the program.' }),
  C('color', 36, 'Color', 'Name', { max: 31, format: (v) => String(v + 1), help: 'The background color selected with knob 5 when writing (32 colors).' }),
  ...[42, 50, 58, 66, 74].map((o, i) => C(`knob${i + 1}`, o, `Knob ${i + 1}`, 'Assign', { max: 145, options: opt(ASSIGN), help: `Performance Edit: the parameter EDIT CONTROL knob ${i + 1} edits on the home page.` })),
];

const A = (k, offset, label, group, x = {}) => W(`arp_${k}`, offset, label, { group, section: 'arp', ...x });
const arpParams = [
  A('on', 810, 'Arp', 'Arpeggiator', { max: 1, options: OFF_ON }),
  A('tempo', 808, 'Tempo', 'ARP A', { min: 30, max: 300, help: 'BPM. Also the loop recorder, LFO and effect tempo.' }),
  A('swing', 826, 'Swing', 'ARP A', { min: -100, max: 100, format: (v) => `${sgn(v)}%` }),
  A('reso', 824, 'Resolution', 'ARP A', { max: 6, options: opt(['1/32', '1/24', '1/16', '1/12', '1/8', '1/6', '1/4']) }),
  A('target', 814, 'Target', 'ARP A', { max: 2, options: opt(['Both Timbre', 'Timbre 1', 'Timbre 2']) }),
  A('latch', 812, 'Latch', 'ARP A', { max: 1, options: OFF_ON }),
  A('type', 818, 'Type', 'ARP B', { max: 9, options: opt(ARP_TYPES) }),
  A('octave', 820, 'Octave', 'ARP B', { max: 3, options: opt(['1 Oct', '2 Oct', '3 Oct', '4 Oct']) }),
  A('gate', 822, 'Gate Time', 'ARP B', { max: 100, format: pct }),
  A('laststep', 828, 'Last Step', 'ARP B', { max: 7, format: (v) => String(v + 1) }),
  A('keysync', 816, 'Key Sync', 'ARP B', { max: 1, options: OFF_ON }),
  ...Array.from({ length: 8 }, (_, i) => A(`step${i + 1}`, 840 + 2 * i, `Step ${i + 1}`, 'Steps', { max: 1, options: OFF_ON })),
];

const VB = 856;
const V = (k, o, label, group, x = {}) => W(`voc_${k}`, VB + o, label, { group, section: 'voc', ...x });
const HARMONY_SLOTS = [['Natural', 0], ['Penta', 2], ['Blues', 4], ['Raga', 6], ['Fourths', 10], ['Fifths', 12], ['Chromatic', 14]];
const vocalParams = [
  V('scalekbd', 0, 'Scale/KBD', 'Vocal Setting', { max: 1, options: opt(['Scale', 'Keyboard']) }),
  V('key', 2, 'Scale Key', 'Vocal Setting', { max: 11, options: opt(KEYS) }),
  V('scale', 4, 'Scale Type', 'Vocal Setting', { max: 11, options: opt(SCALE_TYPES) }),
  V('vocoder', 16, 'Vocoder', 'Vocoder', { max: 1, options: OFF_ON, help: 'The vocoder cannot run with hard tune or the harmonizer.' }),
  V('micdirect', 18, 'Mic Direct', 'Vocoder'),
  V('synthdw', 20, 'Synth D/W', 'Vocoder', { max: 100, format: pct }),
  V('formant', 22, 'Formant', 'Vocoder', { min: -63, max: 63, format: sgn }),
  // Table 4 has E.F.Sens at +24 and no Resonance; the words follow the NRPN order (5, 1-5) and the factory programs
  // hold resonance-like values at +24 (64) and sensitivity-like values at +26 (32-100), which Table 4 calls dummy
  V('reso', 24, 'Resonance', 'Vocoder', { help: 'NRPN 5, 4. Kept at +24 of the vocal data (Table 4 leaves it out; the factory programs).' }),
  V('efsens', 26, 'E.F.Sens', 'Vocoder', { format: (v) => (v === 127 ? 'Hold' : String(v)), help: 'Envelope follower sensitivity; Hold (127) keeps the character of the input at that moment, saved with the program. Kept at +26 (Table 4 says +24).' }),
  ...Array.from({ length: 16 }, (_, i) => V(`lvl${i + 1}`, 32 + 2 * i, `Band ${i + 1} Level`, 'Filter Band')),
  ...Array.from({ length: 16 }, (_, i) => V(`pan${i + 1}`, 64 + 2 * i, `Band ${i + 1} Pan`, 'Filter Band', { min: -63, max: 63, format: pan })),
  ...Array.from({ length: 16 }, (_, i) => V(`fmt${i + 1}`, 96 + 2 * i, `Band ${i + 1} Formant`, 'Band Formant', { help: 'Vocoder Band Formant (MIDI implementation, NRPN 5, 48-63); no page in the Owner\'s Manual.' })),
  V('hardtune', 128, 'Hard Tune', 'Hard Tune', { max: 1, options: OFF_ON }),
  V('ht_int', 130, 'Intensity', 'Hard Tune'),
  V('ht_speed', 132, 'Speed', 'Hard Tune'),
  V('ht_formant', 134, 'Formant', 'Hard Tune', { min: -63, max: 63, format: sgn }),
  V('harmonizer', 144, 'Harmonizer', 'Harmonizer', { max: 1, options: OFF_ON }),
  V('hm_level', 148, 'HarmoLvl', 'Harmonizer'),
  V('hm_stereo', 150, 'Stereo', 'Harmonizer', { min: -63, max: 63, format: sgn }),
  V('hm_formant', 152, 'Formant', 'Harmonizer', { min: -63, max: 63, format: sgn }),
  V('hm_detune', 154, 'Detune', 'Harmonizer', { min: -63, max: 63, format: sgn }),
  V('hm_delay', 156, 'Delay', 'Harmonizer', { max: 150, unit: 'ms' }),
  V('hm_number', 146, 'Harmony', 'Harmonizer', { min: 1, max: 2, help: 'How many harmonies (Pitch 2 plays with 2).' }),
  ...[1, 2].flatMap((h) => HARMONY_SLOTS.map(([n, o]) => V(`pitch${h}_${n.toLowerCase()}`, 196 + (h - 1) * 16 + o, `Pitch ${h} (${n})`, `Harmony ${h} Pitch`, {
    max: HARMONY[n].length - 1, options: opt(HARMONY[n]),
    help: `The pitch of harmony ${h} for the ${{ Natural: 'Major and minor', Penta: 'pentatonic', Blues: 'blues', Raga: 'Raga', Fourths: '4th', Fifths: '5th', Chromatic: 'Chromatic' }[n]} scales (Scale Type); each kind of scale keeps its own.`,
  }))),
];

// ---- effects: MOD (Table 5, stored by panel knob), DELAY (Table 6), REVERB (Table 7)
const KNOB_SLOT = [14, 16, 18, 20, 22, 24, 26, 28, 30]; // MOD knobs 2-5, MOD EXTRA knobs 1-5
const SUBTYPE = (list) => ({ label: 'Sub Type', max: list.length - 1, options: opt(list) });
const R127 = (label) => ({ label });
const BI = (label, r = 63, f = sgn) => ({ label, min: -r, max: r, format: f });
const DW100 = { label: 'Dry/Wet', max: 100, format: pct };
const OUT_DB = { label: 'Output', min: -24, max: 6, format: (v) => `${sgn(v)}dB` };
// [MOD knob 2, 3, 4, 5, MOD EXTRA knob 1, 2, 3, 4, 5] (Owner's Manual pp.97-104)
export const MOD_TYPES = [
  { name: 'Chorus', slots: [SUBTYPE(['Stereo', 'Light', 'Mono', 'Vibrato', 'Manual']), R127('Speed'), R127('Depth'), null, R127('Low Cut'), R127('Manual'), R127('Width'), null, DW100] },
  { name: 'Flanger', slots: [SUBTYPE(['Stereo +', 'Stereo -', 'Light +', 'Light -', 'Mono +', 'Mono -', 'Manual']), R127('Speed'), R127('Depth'), null, R127('Low Cut'), R127('Manual'), R127('Width'), BI('Feedback'), BI('Dry/Wet', 100, (v) => `${sgn(v)}%`)] },
  { name: 'Ensemble', slots: [SUBTYPE(['Stereo', 'Light', 'Mono']), R127('Speed'), R127('Depth'), null, R127('Low Cut'), null, R127('Width'), null, DW100] },
  { name: 'Phaser', slots: [SUBTYPE(['Stereo', 'Orange', 'Black', 'Small']), R127('Speed'), R127('Depth'), null, R127('Low Cut'), R127('Manual'), R127('Width'), BI('Feedback'), BI('Dry/Wet', 100, (v) => `${sgn(v)}%`)] },
  { name: 'Tremolo', slots: [{ label: 'Wave', max: 4, options: opt(['Triangle', 'Square', 'Saw', 'Sine', 'Sample & Hold']) }, { label: 'Speed', help: 'With BPM Sync Off; Speed (BPM Sync) with On.' }, R127('Depth'), null, { label: 'Mode', max: 1, options: opt(['Normal', 'Harmonic']) }, R127('Shape'), { label: 'BPM Sync', max: 1, options: OFF_ON }, { label: 'Inversion', max: 1, options: opt(['Positive', 'Negative']) }, R127('Width')], synced: true },
  { name: 'LoFi', slots: [SUBTYPE(['33.3rpm', '45.0rpm', '78.3rpm']), R127('Wow Depth'), R127('Isolation'), R127('Saturation'), null, R127('Wow Random'), R127('Wow Rate'), BI('Iso Frequency'), R127('Iso Slope')] },
  { name: 'Comp', slots: [{ label: 'Ratio', max: 3, options: opt(['Soft', 'Medium', 'Hard', 'Limiter']) }, BI('Time'), R127('Depth'), OUT_DB, null, R127('Knee'), R127('Attack'), R127('Release'), DW100] },
  { name: 'Distortion', slots: [{ label: 'Model', max: 5, options: opt(['Overdrive', 'Dist', 'Tube', 'Decimator', 'Wavefold', 'Crash']) }, R127('Tone'), R127('Depth'), OUT_DB, null, R127('Pre EQ Freq'), BI('Pre EQ Gain'), R127('Post Low Cut'), DW100] },
  { name: 'AmpSimulator', slots: [{ label: 'Model', max: 5, options: opt(['Clean', 'Vintage', 'Crunch', 'Dark', 'Hard', 'Heavy']) }, R127('Tone'), R127('Depth'), OUT_DB, null, R127('Pre EQ Freq'), BI('Pre EQ Gain'), R127('Post Low Cut'), DW100] },
];
const DELAY_TYPES = [
  { name: 'Stereo', p: null }, { name: 'PingPong', p: R127('Width') }, { name: 'TapeEcho', p: R127('Instability') },
  { name: 'PitchShift', p: BI('Shift Mix') }, { name: 'Reverse', p: null }, { name: 'LoRes', p: R127('Reduction') },
];
const REVERB_TYPES = [
  { name: 'Hall', p: null }, { name: 'Room', p: null }, { name: 'Spring', p: null }, { name: 'Rust', p: R127('Age') },
  { name: 'PitchShift', p: BI('Shift Mix') }, { name: 'LoRes', p: R127('Reduction') },
];
// Effect types in OS 2.x numbers (Sound Librarian 1.1.0): an OS 1.x program stores DELAY one lower and REVERB two
// lower, and has no User types.
const fxDef = (key, label, base, first, v1first, types) => {
  const user = first + types.length; // User (OS 2.0: a logue SDK unit)
  const typeOf = (d) => {
    const v = word(d, base + 2);
    return isV2(d) ? v : v + (first - v1first);
  };
  return {
    key, label, base, first, user, types,
    typeOf,
    toV1: (v) => (v >= user ? v1first : v - (first - v1first)),
    kind: (d) => types[typeOf(d) - first] || null,
  };
};
const FX = [
  fxDef('mod', 'MOD', 1100, 0, 0, MOD_TYPES),
  fxDef('delay', 'DELAY', 1164, 10, 9, DELAY_TYPES),
  fxDef('reverb', 'REVERB', 1228, 17, 15, REVERB_TYPES),
];
const FXK = Object.fromEntries(FX.map((f) => [f.key, f]));
const F = (k, offset, label, group, x = {}) => W(k, offset, label, { group, section: 'fx', ...x });
function typeParam(fx) {
  return F(`${fx.key}_type`, fx.base + 2, 'Type', fx.label, {
    min: fx.first, max: fx.user, options: [...fx.types.map((t, i) => [fx.first + i, t.name]), [fx.user, 'User']],
    get: (d) => fx.typeOf(d),
    set: (d, v) => {
      const user = v >= fx.user;
      setWord(d, fx.base + 2, isV2(d) ? v : user ? fx.toV1(fx.first) : fx.toV1(v));
      // keep the type's own parameters in their ranges (the panel defaults of a new type are not published)
      if (fx.key === 'mod') {
        const t = MOD_TYPES[Math.min(v, MOD_TYPES.length - 1)];
        t.slots.forEach((sp, i) => { if (sp) { const lo = sp.min ?? 0, hi = sp.max ?? 127; setWord(d, fx.base + KNOB_SLOT[i], Math.max(lo, Math.min(hi, word(d, fx.base + KNOB_SLOT[i])))); } });
      }
    },
    help: `${fx.label} effect type. User (OS 2.0) plays a logue SDK unit; which unit and its parameters are kept in data whose layout is not published. An OS 1.x program has no User type.`,
    dynamic: (d) => (isV2(d) ? {} : { options: fx.types.map((t, i) => [fx.first + i, t.name]), max: fx.user - 1 }),
  });
}
const modParams = [
  F('mod_on', 1100, 'MOD', 'MOD', { max: 1, options: OFF_ON }),
  typeParam(FXK.mod),
  ...KNOB_SLOT.map((o, i) => F(`mod_s${i + 1}`, 1100 + o, `Param ${i + 1}`, 'MOD', {
    min: -128, max: 127,
    dynamic: (d) => {
      const t = FXK.mod.kind(d);
      const sp = t?.slots[i];
      if (!sp) return { hidden: true };
      return { label: sp.label, min: sp.min ?? 0, max: sp.max ?? 127, options: sp.options, format: sp.format, help: `${t.name}: ${i < 4 ? `MOD knob ${i + 2}` : `MOD EXTRA knob ${i - 3}`}.${sp.help ? ` ${sp.help}` : ''}` };
    },
  })),
  F('mod_syncspeed', 1132, 'Speed (BPM Sync)', 'MOD', {
    max: 14, options: opt(SYNC_TREMOLO),
    dynamic: (d) => (FXK.mod.kind(d)?.synced ? {} : { hidden: true }),
    help: 'Tremolo Speed with BPM Sync On. Kept at +32 of the MOD data (the factory programs), not where Table 5-5 puts it.',
  }),
];
const delayParams = [
  F('delay_on', 1164, 'DELAY', 'DELAY', { max: 1, options: OFF_ON }),
  typeParam(FXK.delay),
  F('delay_p', 1180, 'Param', 'DELAY', {
    min: -63, max: 127,
    dynamic: (d) => { const t = FXK.delay.kind(d); return t?.p ? { label: t.p.label, min: t.p.min ?? 0, max: t.p.max ?? 127, format: t.p.format } : { hidden: true }; },
    help: 'DELAY knob 2: what it does depends on the type (Ping Pong Width, Tape Echo Instability, Pitch Shift Shift Mix, LoRes Reduction).',
  }),
  F('delay_time', 1182, 'Time', 'DELAY', { help: 'With BPM Sync Off.' }),
  F('delay_synctime', 1196, 'Time (BPM Sync)', 'DELAY', { max: 14, options: opt(SYNC_DELAY), help: 'Time with BPM Sync On. Kept at +32 of the DELAY data (the factory programs; Table 6 puts it at +18).' }),
  F('delay_depth', 1184, 'Depth', 'DELAY'),
  F('delay_lowcut', 1186, 'Low Cut', 'DELAY'),
  F('delay_bpmsync', 1188, 'BPM Sync', 'DELAY', { max: 1, options: OFF_ON }),
  F('delay_offset', 1190, 'LR Offset', 'DELAY', { min: -63, max: 63, format: sgn }),
  F('delay_feedback', 1192, 'Feedback', 'DELAY'),
  F('delay_dw', 1194, 'Dry/Wet', 'DELAY', { max: 100, format: pct }),
];
const reverbParams = [
  F('reverb_on', 1228, 'REVERB', 'REVERB', { max: 1, options: OFF_ON }),
  typeParam(FXK.reverb),
  F('reverb_p', 1244, 'Param', 'REVERB', {
    min: -63, max: 127,
    dynamic: (d) => { const t = FXK.reverb.kind(d); return t?.p ? { label: t.p.label, min: t.p.min ?? 0, max: t.p.max ?? 127, format: t.p.format } : { hidden: true }; },
    help: 'REVERB knob 2: Rust Age, Pitch Shift Shift Mix, LoRes Reduction.',
  }),
  F('reverb_time', 1246, 'Time', 'REVERB'),
  F('reverb_depth', 1248, 'Depth', 'REVERB'),
  F('reverb_damp', 1250, 'Damping', 'REVERB'),
  F('reverb_predelay', 1252, 'PreDelay', 'REVERB'),
  F('reverb_width', 1254, 'Width', 'REVERB'),
  F('reverb_size', 1256, 'Size', 'REVERB'),
  F('reverb_dw', 1258, 'Dry/Wet', 'REVERB', { max: 100, format: pct }),
];
const ROUTES = opt(['Mod', 'Delay', 'Reverb', 'Bypass']);
const routingParams = [
  F('route_t1', 1294, 'Timbre 1', 'Effect Routing', { max: 3, options: ROUTES, help: 'Where timbre 1 enters the effect chain MOD > DELAY > REVERB > EQ.' }),
  F('route_t2', 1296, 'Timbre 2', 'Effect Routing', { max: 3, options: ROUTES }),
  F('route_mic', 1292, 'Mic', 'Effect Routing', { max: 3, options: ROUTES }),
];
const eqParams = [
  F('eq_on', 1308, 'EQ', 'EQ', { max: 1, options: OFF_ON }),
  F('eq_lowfreq', 1310, 'Low Freq', 'EQ', { format: (v) => `${EQ_LOW[v] ?? v}Hz` }),
  F('eq_lowgain', 1314, 'Low Gain', 'EQ', { min: -63, max: 63, format: sgn }),
  F('eq_highfreq', 1312, 'High Freq', 'EQ', { format: (v) => (EQ_HIGH[v] !== undefined ? `${(EQ_HIGH[v] / 10).toFixed(1)}kHz` : String(v)) }),
  F('eq_highgain', 1316, 'High Gain', 'EQ', { min: -63, max: 63, format: sgn }),
  F('eq_feedback', 1318, 'Feedback', 'EQ', { min: -63, max: 63, format: sgn, help: 'Output Feedback: the EQ output fed back into its input (negative inverts it).' }),
];

export const PROGRAM = [
  ...commonParams, ...timbreParams(1), ...timbreParams(2), ...arpParams, ...vocalParams,
  ...modParams, ...delayParams, ...reverbParams, ...routingParams, ...eqParams,
];
const BY_KEY = new Map(PROGRAM.map((p) => [p.key, p]));
export const DUAL = (d) => word(d, 24) === 1;

// The factory Init Program (USER bank, program U.A1: 1324 bytes of the OS 1.x format, from Korg's Sound Librarian)
const INIT_V1 = 'AQAAAEluaXQgUHJvZ3JhbQAAAAAAAAAAAAAAAP//////////GAAAAAAAHQAAAH8AAAAeAAAAfwAAACEAAAB/AAAAJAAAAH8AAABpAAAAfwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABkAAAA/////wAAAQAAAAoAAAABAP////8AAAAAAAAAAAIA////////AAAAAAAAAAB/AAAAAAAAAAAA////////AAAAAAAAAAAAAAAAAAAAAAAA////////AAAAAAAAAAAAAAAAAAAAAAAA////////AAB/AAAA/////////////wAAfwAAAAAAAAD///////8AAEAAAABAAAAAfwD/////AABAAH8AAAAAAAAA/////wAAAQAyAAUAAgACAAAAAAD//////////wAAAQAgAAEAAgACAAAAAAD//////////wEADQAGAAQADwD///////8AAA4AAAAHAD8A////////AAABAAAAIgA/AP///////wAAEQAAAAQAGQD///////8BAAAAAAAAAD8A////////AQAAAAAAAAA/AP///////wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAZAAAAP////8AAAEAAAAKAAAAAQD/////AAAAAAAAAAACAP///////wAAAAAAAAAAfwAAAAAAAAAAAP///////wAAAAAAAAAAAAAAAAAAAAAAAP///////wAAAAAAAAAAAAAAAAAAAAAAAP///////wAAfwAAAP////////////8AAH8AAAAAAAAA////////AABAAAAAQAAAAH8A/////wAAQAB/AAAAAAAAAP////8AAAEAMgAFAAIAAgAAAAAA//////////8AAAEAIAABAAIAAgAAAAAA//////////8BAA0ABgAEAA8A////////AAAOAAAABwA/AP///////wAAAQAAACIAPwD///////8AABEAAAAEABkA////////AQAAAAAAAAA/AP///////wEAAAAAAAAAPwD///////8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHgAAAAAAAAAAQAAAAAAMgACAAAABwD/////////////AQABAAEAAQABAAEAAQABAAAAAAAAAP////////////8AAAAAZAAAAEAAIAD/////fwB/AH8AfwB/AH8AfwB/AH8AfwB/AH8AfwB/AH8AfwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB/AAAAAAD//////////wAAAgB/AAAAAAAAAAAA//////////////////////////////////////////////////8QAAwADgAQABIABwAFAB0AEgANAA8AEgAUAAgABgAfABAADAAOABAAEgAHAAUAHQAAAAAA/////////////wAAQABAAGQAAAAAAH8AAAAyAAcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAP////////////8AAH8AQABAAAAAAAAQAEAAMgAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADwD/////////////AAAAAEAAQABAAEAAQAB/ADIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/////////////AAAlAB4AAAAAAAAA/////w==';
export const initProgram = () => toProgram(fromBase64(INIT_V1));
/** The name: up to 19 ASCII characters, ended by a 0 byte. */
export function nameOf(d) {
  let s = '';
  for (let i = 4; i < 4 + NAME_LEN && d[i] >= 32 && d[i] <= 126; i++) s += String.fromCharCode(d[i]);
  return s;
}
export function setName(d, name) {
  const s = String(name ?? '').replace(/[^\x20-\x7e]/g, ' ').slice(0, NAME_LEN);
  for (let i = 0; i < NAME_LEN; i++) d[4 + i] = i < s.length ? s.charCodeAt(i) : 0;
  return d;
}

// ------------------------------------------------------------------ global (96 bytes)
// Only the favorites are known: bytes 64-71, the program numbers on PROGRAM NUMBER 1-8 in favorites mode (Korg's
// Sound Librarian reads and writes them there). The GLOBAL, CONTROL, MIC, MIDI, MIDI FILTER and LOOP SETTING values
// are somewhere in the other 88 bytes (not published); the editor never changes them.
export const FAV_OFFSET = 64;
const progOptions = Array.from({ length: PROGRAMS }, (_, n) => [n, progLabel(n)]);
export const GLOBAL = Array.from({ length: 8 }, (_, i) => ({
  key: `fav${i + 1}`, offset: FAV_OFFSET + i, label: `Favorite ${i + 1}`, group: 'Favorites', section: 'fav', min: 0, max: 255, options: progOptions,
  help: `PROGRAM NUMBER ${i + 1} in favorites mode (long-press BANK).`,
}));
export function initGlobal() {
  const g = new Uint8Array(GLOBAL_SIZE);
  for (let i = 0; i < 8; i++) g[FAV_OFFSET + i] = 192 + i * 8; // simulator / no unit: U.A1, U.B1 ... (not the factory set)
  return g;
}

// ------------------------------------------------------------------ reading
const REPLY_BYTES = { 0x40: 1622, 0x4c: 1624, 0x51: 118, 0x23: 8 };
async function ask(api, bytes, want, ok = () => true) {
  const c = api.g.client;
  const timeout = (c.s?.timeout ?? 2500) + ((REPLY_BYTES[want] ?? 200) / (c.s?.replyBps || c.s?.bytesPerSecond || 2900)) * 1000 + 1000;
  const reply = await c.request(Uint8Array.from(bytes), { match: (_m, r) => (fn(r) === want && ok(r)) || [0x24, 0x26].includes(fn(r)), timeout });
  const r = reply.raw ?? reply;
  if (fn(r) !== want) throw new Error(fn(r) === 0x24 ? 'The microKORG 2 refused it (data load error).' : 'The microKORG 2 did not understand it (data format error).');
  return r;
}
let busy = Promise.resolve();
const serial = (f) => (...args) => { const run = busy.then(() => f(...args)); busy = run.catch(() => {}); return run; };
const fetchProgram = serial(async (api) => toProgram(noteUnit(dumpData(await ask(api, msg.programRequest(api.ctx), 0x40)))));
const readOne = async (api, n) => toProgram(noteUnit(dumpData(await ask(api, msg.oneProgramRequest(api.ctx, n), 0x4c, (r) => progNo(r) === n))));
const progOf = (bank, i) => bank * 64 + i;
const fetchSlot = serial(async (api, bank, i) => readOne(api, progOf(bank, i)));
const scanPrograms = serial(async (api, bank, onName) => { for (let i = 0; i < 64; i++) onName(i, nameOf(await readOne(api, progOf(bank, i)))); });
const readGlobal = async (api) => dumpData(await ask(api, msg.globalRequest(api.ctx), 0x51)).slice(0, GLOBAL_SIZE);
const fetchGlobal = serial(readGlobal);
// Write the favorites as Korg's Sound Librarian does: read the unit's global, change bytes 64-71, send it back.
const writeFavorites = serial(async (api) => {
  const g = await readGlobal(api);
  g.set(api.data.subarray(FAV_OFFSET, FAV_OFFSET + 8), FAV_OFFSET);
  await ask(api, msg.global(api.ctx, g), 0x23);
  api.setData(g);
  return true;
});

// ------------------------------------------------------------------ Branch Library
function fromSyx(msgs) {
  const m = msgs.find((r) => fn(r) === 0x40) || msgs.find((r) => fn(r) === 0x4c);
  if (!m) return null;
  const d = dumpData(m);
  return d.length >= PROGRAM_SIZE_V1 ? toProgram(d) : null;
}
const globalFromSyx = (msgs) => { const g = msgs.find((r) => fn(r) === 0x51); return g ? dumpData(g).slice(0, GLOBAL_SIZE) : null; };
function libraryItems(msgs) {
  const items = [];
  const edits = [];
  for (const m of msgs) {
    const f = fn(m);
    if (f === 0x4c && m.length > 10) {
      const one = toProgram(dumpData(m));
      items.push({ key: `p:${progNo(m)}:${items.length}`, label: `Program ${progLabel(progNo(m))}`, name: nameOf(one), object: 'program', single: one, msgs: [m] });
    } else if (f === 0x40) {
      edits.push({ key: `e${edits.length}`, label: 'Program (edit buffer)', name: nameOf(toProgram(dumpData(m))), object: 'program', msgs: [m] });
    } else {
      const glob = f === 0x51 ? dumpData(m).slice(0, GLOBAL_SIZE) : null;
      items.push({ key: `x${items.length}`, label: isOwn(m) ? `microKORG 2 ${NAMES[m[6]] || 'message'}` : 'Other message', name: '', object: glob ? 'global' : null, ...(glob ? { single: glob } : {}), msgs: [m] });
    }
  }
  return [...items, ...edits];
}
function rewriteOnSend(m, ctx) {
  if (!isOwn(m) || (m[2] & 15) === ((ctx?.deviceId ?? 0) & 15)) return null;
  const x = Uint8Array.from(m); x[2] = 0x30 | ((ctx?.deviceId ?? 0) & 15);
  return [x];
}
function skipOnSend(m) {
  const f = fn(m);
  if (ANSWERS.includes(f)) return 'answers of the microKORG 2 (not data it takes)';
  if (REQUESTS.includes(f)) return 'requests (they ask the microKORG 2 for data)';
  if (DUMPS[f] !== undefined && !sized(m)) return 'incomplete dumps';
  return null;
}
function awaitOnSend(m) {
  const f = fn(m);
  const is = (...list) => (raw) => list.includes(fn(raw));
  if (f === 0x11) return { answer: is(0x21, 0x22, 0x24, 0x26), ok: is(0x21), timeout: 5000 };
  if (DUMPS[f] !== undefined) return { answer: is(0x23, 0x24, 0x26), ok: is(0x23), timeout: 5000 + Math.round((m.length / 2900) * 1000) };
  return null;
}

// ------------------------------------------------------------------ simulator (demo mode, tests)
// What the MIDI implementation and the Sound Librarian document: an OS 2.x unit (1412-byte programs) with dumps into
// the edit buffer (40) or memory (4C, 51), 11 writes, bank select and program change, identity and Search Device. Not
// the unit's own rules (its OS is not readable).
export const SIM_VERSION = [0x02, 0x00, 0x02]; // the identity version bytes of the simulator (OS 2.0.2 assumed)
function simulate() {
  const programs = Array.from({ length: PROGRAMS }, (_, i) => setName(initProgram(), `Program ${progLabel(i)}`));
  const glob = initGlobal();
  const s = { current: 0, bank: 0, channel: 0, edit: Uint8Array.from(programs[0]) };
  const reply = (f, ...data) => [[...hdr({ deviceId: s.channel }, f), ...data, 0xf7]];
  const idBytes = [0x71, 0x01, 0x01, 0x00, ...SIM_VERSION, 0x00];
  return {
    state: s, programs, glob,
    handle(d) {
      const st = d[0] & 0xf0;
      if (st === 0xb0 && d[1] === 0x20) { s.bank = d[2] & 3; return []; }
      if (st === 0xc0) { s.current = s.bank * 64 + (d[1] & 0x3f); s.edit = Uint8Array.from(programs[s.current]); return []; }
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, s.channel, 0x06, 0x02, 0x42, ...idBytes, 0xf7]];
      if (d[1] === 0x42 && d[2] === 0x50 && d[3] === 0x00) return [[0xf0, 0x42, 0x50, 0x01, s.channel, d[4], ...idBytes, 0xf7]];
      if (!isOwn(d) || (d[2] & 15) !== s.channel) return null;
      const data = () => dumpData(d);
      switch (d[6]) {
        case 0x10: return reply(0x40, ...pack(s.edit));
        case 0x1c: { const n = progNo(d); return n < PROGRAMS ? reply(0x4c, ...pp(n), ...pack(programs[n])) : reply(0x24); }
        case 0x0e: return reply(0x51, ...pack(glob));
        case 0x40: if (!sized(d)) return reply(0x26); s.edit = toProgram(data()); return reply(0x23);
        case 0x4c: if (!sized(d) || progNo(d) >= PROGRAMS) return reply(0x26); programs[progNo(d)] = toProgram(data()); return reply(0x23);
        case 0x51: if (!sized(d)) return reply(0x26); glob.set(data().slice(0, GLOBAL_SIZE)); return reply(0x23);
        case 0x11: { const n = progNo(d); if (n >= PROGRAMS) return reply(0x22); programs[n] = Uint8Array.from(s.edit); return reply(0x21); }
        default: return [];
      }
    },
  };
}

// ------------------------------------------------------------------ translator (shared synth model)
// Timbre 1 to the shared model, timbre 2 as a layer in Dual; `extra` carries the whole 1412 bytes (family
// korg-microkorg-2), so another microKORG 2 takes it back exactly.
const FAMILY = 'korg-microkorg-2';
const WAVES = ['saw', 'square', 'triangle', 'sine', 'rom:DWGS', 'rom:OneShot'];
const LFOW = ['triangle', 'saw', 'saw', 'square', 'sample-hold'];
const val = (d, key) => readParam(d, BY_KEY.get(key));
const put = (d, key, v) => writeParam(d, BY_KEY.get(key), v);
const filterType = (v) => (v < 48 ? 'lpf' : v < 80 ? 'bpf' : 'hpf');
function timbreToCommon(d, t) {
  const k = (n) => val(d, `t${t}_${n}`);
  const env = (p) => ({ attack: unit(k(`${p}_a`)), decay: unit(k(`${p}_d`)), sustain: unit(k(`${p}_s`)), release: unit(k(`${p}_r`)) });
  const poly = k('poly');
  return {
    voice: { mode: k('unison') > 0 ? 'unison' : ['poly', 'legato', 'mono'][poly] || 'poly', portamento: { on: k('porta') > 0, time: unit(k('porta')) }, bendUp: k('pbrange'), bendDown: k('pbrange') },
    osc: [1, 2, 3].map((o) => ({ wave: WAVES[k(`osc${o}_wave`)] || 'saw', coarse: k(`osc${o}_semi`), fine: k(`osc${o}_fine`), control1: unit(k(`osc${o}_shape`)) })),
    mix: { noise: unit(k('noise_level')), ring: [1, 3].includes(k('modtype')) },
    filter: { type: filterType(k('flt_type')), slope: k('flt_type') <= 16 || k('flt_type') >= 112 ? 24 : 12, cutoff: unit(k('flt_cutoff')), resonance: unit(k('flt_reso')), keyTrack: k('flt_kbd') / 63, envDepth: k('feg_int') / 63, env: env('feg') },
    amp: { level: unit(k('level')), env: env('aeg') },
    lfo: [{ wave: LFOW[k('lfo1_wave')] || 'triangle', rate: unit(k('lfo1_freq')) }, { wave: LFOW[k('lfo2_wave')] || 'triangle', rate: unit(k('lfo2_freq')) }],
  };
}
function timbreFromCommon(d, t, c, r) {
  const set = (n, v) => put(d, `t${t}_${n}`, v);
  (c.osc || []).slice(0, 3).forEach((o, i) => {
    const w = WAVES.indexOf(o?.wave);
    if (w >= 0 && w < 4) set(`osc${i + 1}_wave`, w); else if (o?.wave) r.approximated.push(`osc${i + 1} wave ${o.wave}`);
    if (typeof o?.coarse === 'number') set(`osc${i + 1}_semi`, Math.max(-24, Math.min(24, Math.round(o.coarse))));
    if (typeof o?.fine === 'number') set(`osc${i + 1}_fine`, Math.max(-50, Math.min(50, Math.round(o.fine))));
  });
  if (c.filter) {
    if (c.filter.type) set('flt_type', { lpf: c.filter.slope === 12 ? 32 : 0, bpf: 64, hpf: c.filter.slope === 24 ? 127 : 96 }[c.filter.type] ?? 0);
    if (c.filter.cutoff !== undefined) set('flt_cutoff', fromUnit(c.filter.cutoff));
    if (c.filter.resonance !== undefined) set('flt_reso', fromUnit(c.filter.resonance));
    if (c.filter.envDepth !== undefined) set('feg_int', Math.round(Math.max(-1, Math.min(1, c.filter.envDepth)) * 63));
    if (c.filter.keyTrack !== undefined) set('flt_kbd', Math.round(Math.max(-1, Math.min(1, c.filter.keyTrack)) * 63));
    const e = c.filter.env;
    if (e) { set('feg_a', fromUnit(e.attack)); set('feg_d', fromUnit(e.decay)); set('feg_s', fromUnit(e.sustain)); set('feg_r', fromUnit(e.release)); }
    r.mapped.push('filter');
  }
  if (c.amp) {
    if (c.amp.level !== undefined) set('level', fromUnit(c.amp.level));
    const e = c.amp.env;
    if (e) { set('aeg_a', fromUnit(e.attack)); set('aeg_d', fromUnit(e.decay)); set('aeg_s', fromUnit(e.sustain)); set('aeg_r', fromUnit(e.release)); }
    r.mapped.push('amp');
  }
  if (c.lfo?.[0]?.rate !== undefined) set('lfo1_freq', fromUnit(c.lfo[0].rate));
  if (c.lfo?.[1]?.rate !== undefined) set('lfo2_freq', fromUnit(c.lfo[1].rate));
  if (c.voice?.portamento) set('porta', c.voice.portamento.on === false ? 0 : fromUnit(c.voice.portamento.time));
  if (c.voice?.mode) set('poly', { poly: 0, legato: 1, mono: 2 }[c.voice.mode] ?? 0);
  if (typeof c.voice?.bendUp === 'number') set('pbrange', Math.max(-24, Math.min(24, Math.round(c.voice.bendUp))));
}
export function programToCommon(d) {
  const out = { model: COMMON_MODEL, kind: 'patch', name: nameOf(d), ...timbreToCommon(d, 1), extra: { family: FAMILY, model: FAMILY, data: toBase64(d) } };
  if (DUAL(d)) Object.assign(out, { layers: [timbreToCommon(d, 2)], keyMode: 'dual' });
  if (val(d, 'voc_vocoder')) out.vocoder = { level: unit(val(d, 'voc_synthdw'), 100), resonance: 0, formantShift: bipolar(val(d, 'voc_formant') + 64) };
  return out;
}
export function programFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.data) {
    const d = fromBase64(c.extra.data);
    if (d.length >= PROGRAM_SIZE_V1) { r.mapped.push('the whole program'); return { data: toProgram(d), report: r }; }
  }
  const d = base ? toProgram(base) : initProgram();
  setName(d, c?.name || 'Init Program');
  timbreFromCommon(d, 1, c || {}, r);
  if (c?.layers?.[0]) { setWord(d, 24, 1); timbreFromCommon(d, 2, c.layers[0], r); r.mapped.push('timbre 2 (Dual)'); }
  return { data: d, report: r };
}

// ------------------------------------------------------------------ connection
// USB and MIDI carry the same messages. Over the MIDI IN / OUT sockets the unit needs GLOBAL > MIDI Routing
// USB+MIDI (with USB it ignores MIDI IN and sends nothing at MIDI OUT); the editor cannot read that setting.
const LINK_ALL = ['sysex', 'cc', 'nrpn', 'pc', 'notes', 'reply'];
const USB_PORT = /micro\s*korg\s*2|microkorg2/i;
function link({ output = '' } = {}) {
  if (USB_PORT.test(output)) return { key: 'usb', label: 'USB (microKORG2)', short: 'USB', can: LINK_ALL, note: 'USB: every message.' };
  return { key: 'din', label: `MIDI ("${output}")`, short: 'DIN', can: LINK_ALL, note: 'DIN: the microKORG 2 needs GLOBAL > MIDI Routing USB+MIDI (with USB only it ignores its MIDI IN).' };
}

// ------------------------------------------------------------------ definition
const SECTIONS = [
  { key: 'common', label: 'Common' }, { key: 't1', label: 'Timbre 1' }, { key: 't2', label: 'Timbre 2' },
  { key: 'arp', label: 'Arpeggiator' }, { key: 'voc', label: 'Vocal' }, { key: 'fx', label: 'Effects / EQ' },
];
// the Generator page (queue row 60): parts as the Program page's cards (Common, each timbre's T1 / T2, the
// arpeggiator, the vocal processor, the effects); left alone: the program color (a label) and the octave shift (a
// playing setting). Each result is sent whole, as every change is (no single-parameter message).
const gpart = (key, label, sections, groups) => ({ key, label, test: (p) => sections.includes(p.section) && groups.includes(p.group) });
const timbreParts = (t) => [
  ['voice', 'Voice & Pitch', ['Voice', 'Pitch']], ['osc', 'Oscillators', ['OSC 1', 'OSC 2', 'OSC 3', 'Noise']], ['mix', 'Mixer', ['Timbre Mix', 'Mixer']],
  ['filter', 'Filter', ['Filter', 'Filter EG']], ['amp', 'Amp EG', ['Amp EG']], ['lfo', 'LFOs', ['LFO 1', 'LFO 2']],
  ['patch', 'Virtual Patch', ['Patch 1', 'Patch 2', 'Patch 3', 'Patch 4', 'Patch 5', 'Patch 6']],
].map(([key, label, groups]) => gpart(`t${t}${key}`, `T${t} ${label}`, [`t${t}`], groups));
export const GENERATOR = {
  parts: [
    gpart('voice', 'Voice', ['common'], ['Voice']), gpart('knobs', 'Knobs', ['common'], ['Assign']), ...timbreParts(1), ...timbreParts(2),
    gpart('arp', 'Arpeggiator', ['arp'], ['Arpeggiator', 'ARP A', 'ARP B', 'Steps']),
    gpart('vocoder', 'Vocoder', ['voc'], ['Vocal Setting', 'Vocoder', 'Filter Band', 'Band Formant']),
    gpart('harmony', 'Hard Tune & Harmonizer', ['voc'], ['Hard Tune', 'Harmonizer', 'Harmony 1 Pitch', 'Harmony 2 Pitch']),
    gpart('mod', 'MOD', ['fx'], ['MOD']), gpart('delay', 'DELAY', ['fx'], ['DELAY']), gpart('reverb', 'REVERB', ['fx'], ['REVERB']), gpart('eq', 'Routing & EQ', ['fx'], ['Effect Routing', 'EQ']),
  ],
  exclude: ['color', 'octave'],
  send: 'all',
};
const describeId = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x42 && raw[6] === 0x71 && raw[7] === 0x01 && raw[8] === 0x01 && raw[9] === 0x00;

export default {
  unitSetup: [
    { name: 'Routing', value: 'USB+MIDI', where: 'EDIT GLOBAL button, MIDI page', need: 'any answer: with USB the unit ignores its MIDI IN.', required: true, when: 'on the MIDI sockets' },
  ],
  coverage: 'Edits the microKORG 2 programs (both timbres, vocal processor, effects, EQ, arpeggiator, Performance Edit knobs) and the favorites. Each change sends the program. Stores into the 256 programs. Built from Korg\'s MIDI implementation, manuals and software: the OS is encrypted. Not covered: the OS 2.0 additions (not published). Not checked on hardware.',
  sysex: { manufacturer: [0x42], model: ID, deviceIdDefault: 0 },
  minGap: 20,
  // Measure speed (generic/speedtest.js): every change is the whole program sent to its edit buffer
  speedTest: { target: { object: 'program', label: 'Program edit buffer', whole: true } },
  // a program dump is 1622 / 1624 bytes (0.5 s at MIDI speed); the time the unit takes for it is not known
  gapAfter: (bytes) => ({ 0x40: 60, 0x4c: 300, 0x51: 300, 0x11: 300 }[fn(bytes)] ?? 0),
  refusal: korgRefusal(fn),
  describe: (raw) => {
    if (!isOwn(raw)) return null;
    const n = NAMES[raw[6]];
    if (!n) return null;
    return [0x11, 0x1c, 0x4c].includes(raw[6]) && raw.length > 9 ? `microKORG 2 ${n} ${progLabel(progNo(raw))}` : `microKORG 2 ${n}`;
  },
  // identity reply: family 71 01, member 01 00, system version 3 bytes (MIDI implementation 1-3)
  identity: (raw) => describeId(raw),
  describeIdentity: (raw) => (describeId(raw) ? `Korg microKORG 2 (OS ${raw[10]}.${raw[11]}.${raw[12]})` : null),
  recognise: (raw) => isOwn(raw) && TAKES.includes(raw[6]),
  isOwn: (raw) => isOwn(raw),
  isRequest: (raw) => REQUESTS.includes(fn(raw)),
  deviceIds: ['korg-microkorg-2'],
  link,
  linkNeeds: { sysex: 'the USB port, or MIDI IN / OUT with Routing USB+MIDI', reply: 'the unit\'s answers: its USB port, or its MIDI OUT with Routing USB+MIDI' },
  simulate,
  libraryItems,
  rewriteOnSend,
  skipOnSend,
  awaitOnSend,
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, autoLoad: true,
      groupInfo: { 'Steps': { note: 'The arpeggio pattern: a step that is on plays, one that is off is a rest. Last Step sets how many play.', steps: { lanes: { '': 'Play' }, end: 'Last Step' } } },
      init: initProgram, fetch: fetchProgram, params: PROGRAM, name: nameOf, cols: 3, sections: SECTIONS,
      multi: {
        page: 'MIDI channels', label: 'Timbres', count: 2, section: (i) => ['t1', 't2'][i], partLabel: (i) => ['Timbre 1', 'Timbre 2'][i],
        columns: [
          { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] },
          { label: 'Poly/Mono', params: ['Poly/Mono'] }, { label: 'Transpose', params: ['Transpose'] },
        ],
        on: (i, d) => i === 0 || DUAL(d),
        note: 'Timbre 1 plays on the global channel, timbre 2 (Dual) also on Timbre 2 Ch: both set on the unit (GLOBAL > MIDI). Store the program to keep it.',
      },
      emptySection: (section, d) => (section === 't2' && !DUAL(d) ? 'Timbre 2 plays in Dual programs (Common: Timb Mode); this is a Single program.' : ''),
      sendParam: (_p, _v, data, ctx) => msg.program(ctx, data),
      note: 'Each change sends the whole program (the microKORG 2 has no single-parameter message). Store writes it into a memory.',
      sendAll: { label: 'Send to microKORG 2', title: 'Send the whole program to the edit buffer', build: (data, ctx) => msg.program(ctx, data) },
      toSyx: (data, ctx) => msg.program(ctx, data),
      fromSyx,
      toCommon: (d) => programToCommon(d),
      fromCommon: (c, base) => programFromCommon(c, base),
      setName,
      // the name as one text box (generic/namefield.js): 19 characters, printable ASCII (Table 1: ASCII, ended by a 0
      // byte); sent with the whole program, as Rename sent it
      nameField: { length: NAME_LEN, get: nameOf, set: setName, chars: charRange(32, 126), help: 'Printable ASCII; sent with the whole program', send: (d, ctx) => msg.program(ctx, d) },
      generator: GENERATOR,
      actions: [
        { label: 'Init', title: 'The factory Init Program (USER bank), into the editor and the edit buffer', run: async (api) => { const d = initProgram(); api.send(msg.program(api.ctx, d)); api.setData(d); } },
      ],
      slots: {
        label: 'Programs', banks: BANKS.map((n, b) => [b, n]), count: 64,
        slotLabel: (b, i) => progLabel(progOf(b, i)), name: nameOf,
        recall: (b, i, ctx) => programChange(ctx, progOf(b, i)),
        fetch: fetchSlot,
        scanBank: scanPrograms,
        // as Korg's Sound Librarian writes a program: one 4C pp PP into that memory
        store: (b, i, ctx, data) => [msg.oneProgram(ctx, progOf(b, i), data)],
        writable: () => true,
        autoNames: [],
        note: (_b, ctx) => `4 banks of 8 genres (A POP/ROCK ... H GAME/SFX) x 8. Play: bank select and program change on channel ${(ctx.deviceId & 15) + 1}.`,
      },
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_SIZE, autoLoad: true,
      init: initGlobal, fetch: fetchGlobal, params: GLOBAL, cols: 2, notLive: true,
      sections: [{ key: 'fav', label: 'Favorites' }],
      note: 'Only the favorites of the global are known. Write favorites reads the global, changes them and sends it back (as Korg\'s Sound Librarian does).',
      actions: [{ label: 'Write favorites', title: 'Read the global from the microKORG 2, put these favorites in and send it back', sends: true, run: (api) => writeFavorites(api) }],
      toSyx: (data, ctx) => msg.global(ctx, data),
      fromSyx: globalFromSyx,
    },
  ],
  fullDump: [
    { request: 'Current program', expect: 1, accept: (raw) => fn(raw) === 0x40 },
    // one Branch Library entry per bank of 64 (entry: CLASSIC, MODERN, FUTURE, USER programs), not one per program
    ...Array.from({ length: PROGRAMS }, (_, n) => ({ label: `Program ${progLabel(n)}`, group: 'Programs', entry: `${BANKS[n >> 6]} programs`, bytes: (ctx) => msg.oneProgramRequest(ctx, n), expect: 1, seconds: 0.6, accept: (raw) => fn(raw) === 0x4c && progNo(raw) === n })),
    { request: 'Global', expect: 1, accept: (raw) => fn(raw) === 0x51 },
  ],
  requests: [
    { label: 'Current program', bytes: (ctx) => msg.programRequest(ctx) },
    { label: 'Global', bytes: (ctx) => msg.globalRequest(ctx) },
  ],
};

export const _test = { isOwn, fn, progNo, dumpData, sized, DUMPS, TAKES, FX, KNOB_SLOT, BY_KEY, unitState, word, setWord, link, writeFavorites, readOne, fetchProgram };
