// Korg microKORG XL (2009): the MMT synth engine (two timbres, 3 EGs, 2 LFOs, 6 virtual patches, two filters,
// waveshaper, EQ), a 16-band vocoder, two master effects (17 types) and the arpeggiator; 128 programs A11-B88. The
// microKORG XL+ (2012) has the same program and global under its own model ID: korg-microkorg-xl-plus.js builds its
// definition with xlDevice() below. Built from the XL OS 1.04 (microKORGXL_SYS_0104.VSB,
// docs/devices/korg-microkorg-xl.md): an SH-3 program whose own tables give every program and global parameter (byte, bit field, range, bias, the 41
// ID / sub ID) and whose own formatters gave every value text (tools/korg/mkxl_fw.mjs runs them on an SH-3 core;
// tools/korg/mkxl_gen.mjs writes korg-microkorg-xl-os.js). Checked against the microKORG XL MIDI implementation
// rev 1.01; where the two differ the OS is followed (Split Key at byte 14, Transpose a signed byte, the timbre IDs
// 11h / 12h / 19h and 21h / 22h / 29h, the 41 fields LSB first). Validated by running the whole OS 1.04 in an
// emulator of the board against these messages (tools/korg/mkxl_machine.mjs, tools/korg/mkxl_check.mjs), not on
// hardware: what it showed is modelled here (OSC1 controls per wave class, effect sync switches, the global keep
// rules, the LFO start phase, no answer to a 41).
//
// Messages: F0 42 3g 7E ff. 10 -> 40 (edit buffer), 1C pp 00 -> 4C pp 00 (one program from memory), 0E -> 51
// (global); 40 / 4C / 51 load; 11 pp 00 writes the edit buffer into a program; 41 pp PP qq QQ vv VV changes one
// parameter (ID, sub ID, the shown value, 14 bits each, two's complement; OS 1.04 answers none). Answers 21 / 22
// (write), 23 / 24 (load), 26 (format error). No message for all programs: a complete dump is 128 one-program
// requests.

import { readText } from '../../core/model/memmap.js';
import { byteName, charRange, changedAt } from '../generic/namefield.js';
import { pack, unpack } from './korg-ms2000.js';
import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { RECORDS, FX_TYPES, GLOBAL_RECORDS, LISTS, INIT_PROGRAM, FACTORY_GLOBAL, OS_VERSION, OSC1_CLASSES } from './korg-microkorg-xl-os.js';

export { pack, unpack, OS_VERSION };
export const PROGRAM_SIZE = 346; // the OS receiver takes 346 bytes (15Ah); NOTE 1 of the MIDI implementation says 342
export const GLOBAL_SIZE = 100;
export const PROGRAMS = 128;
const XL_ID = [0x7e]; // the microKORG XL model ID (the XL+ has its own: 00 01 19)

// ------------------------------------------------------------------ messages
// F0 42 3g <model ID> ff: the XL's ID is 7E, the XL+ one 00 01 19 (its Owner's Manual p.89 and Korg's XL+ Sound
// Editor, which sends the XL's functions and data under it). Everything after the function byte is the same.
const w14 = (v) => [v & 0x7f, (v >> 7) & 0x7f];
const DUMPS = { 0x40: PROGRAM_SIZE, 0x4c: PROGRAM_SIZE, 0x51: GLOBAL_SIZE };
// the functions the OS receiver takes after F0 42 3g 7E (it also has 12h, 4Eh and 7Fh, not in the MIDI implementation)
const TAKES = [0x10, 0x1c, 0x0e, 0x11, 0x40, 0x4c, 0x51, 0x41];
const NAMES = {
  0x10: 'current program request', 0x1c: 'program request', 0x0e: 'global request', 0x11: 'program write request',
  0x40: 'current program dump', 0x4c: 'program dump', 0x51: 'global dump', 0x41: 'parameter change',
  0x21: 'write completed', 0x22: 'write error', 0x23: 'data load completed', 0x24: 'data load error', 0x26: 'data format error',
};
/** The messages under a model ID (the function byte follows the ID). */
export function xlMessages(id, dumps = DUMPS) {
  const at = 3 + id.length;
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x42 && (raw[2] & 0xf0) === 0x30 && id.every((b, i) => raw[3 + i] === b);
  const fn = (raw) => (isOwn(raw) ? raw[at] : -1);
  const hdr = (ctx, f) => [0xf0, 0x42, 0x30 | ((ctx?.deviceId ?? 0) & 15), ...id, f];
  const msg = {
    programRequest: (ctx) => [...hdr(ctx, 0x10), 0xf7],
    oneProgramRequest: (ctx, n) => [...hdr(ctx, 0x1c), n & 0x7f, n >> 7, 0xf7],
    globalRequest: (ctx) => [...hdr(ctx, 0x0e), 0xf7],
    program: (ctx, data) => [...hdr(ctx, 0x40), ...pack(data), 0xf7],
    oneProgram: (ctx, n, data) => [...hdr(ctx, 0x4c), n & 0x7f, n >> 7, ...pack(data), 0xf7],
    global: (ctx, data) => [...hdr(ctx, 0x51), ...pack(data), 0xf7],
    writeProgram: (ctx, n) => [...hdr(ctx, 0x11), n & 0x7f, n >> 7, 0xf7],
    /** 41: parameter ID and sub ID (0-3FFFh) and the shown value (signed), each LSB first (the OS receiver). */
    param: (ctx, id, sub, value) => [...hdr(ctx, 0x41), ...w14(id), ...w14(sub), ...w14(value & 0x3fff), 0xf7],
  };
  const progNo = (raw) => raw[at + 1] | ((raw[at + 2] & 1) << 7);
  const dumpData = (raw) => unpack(raw.slice(fn(raw) === 0x4c ? at + 3 : at + 1, -1));
  const sized = (m) => dumps[fn(m)] !== undefined && m.length > at + 2 && m[m.length - 1] === 0xf7 && dumpData(m).length >= dumps[fn(m)];
  return { id, at, isOwn, fn, hdr, msg, progNo, dumpData, sized };
}
const XLM = xlMessages(XL_ID);
export const msg = XLM.msg;

// ------------------------------------------------------------------ programs A11-B88
// BANK A / B, PROGRAM GENRE (8) and PROGRAM CATEGORY (8): program n = bank * 64 + genre * 8 + category.
export const progLabel = (n) => `${'AB'[(n >> 6) & 1]}${((n >> 3) & 7) + 1}${(n & 7) + 1}`;
export const GENRES = ['VINTAGE', 'ROCK/POP', 'R&B/HIP HOP', 'JAZZ/FUSION', 'TECHNO/TRANCE', 'HOUSE/DISCO', "D'N'B/BREAKS", 'FAVORITE'];
/** Genre g (0-7), slot i (0-15: bank A categories 1-8, then bank B) -> program 0-127. */
export const progOf = (g, i) => ((i >> 3) & 1) * 64 + g * 8 + (i & 7);
export const programChange = (ctx, n) => {
  const c = (ctx?.deviceId ?? 0) & 15;
  return [[0xb0 | c, 0x00, 0x00], [0xb0 | c, 0x20, 0x00], [0xc0 | c, n & 0x7f]];
};

// ------------------------------------------------------------------ value texts (from the OS formatters)
function patternText(sign, pad, mul, add, suffix, v) {
  const n = v * mul + add;
  return (sign ? (n < 0 ? '-' : '+') : (n < 0 ? '-' : '')) + String(Math.abs(n)).padStart(pad, '0') + suffix;
}
/** The display text function of an OS text spec (korg-microkorg-xl-os.js). */
export function textOf(spec, min) {
  if (!spec || spec[0] === 'ROM') return null;
  if (spec[0] === 'L') { const l = LISTS[spec[1]]; return (v) => l[v - min] ?? String(v); }
  const [, sign, pad, mul, add, suffix, exc] = spec;
  return (v) => exc?.[v] ?? patternText(sign, pad, mul, add, suffix, v);
}
const listOptions = (spec, min, max) => {
  if (spec?.[0] !== 'L') return null;
  const f = textOf(spec, min);
  return Array.from({ length: max - min + 1 }, (_, i) => [min + i, f(min + i)]);
};

// PCM/DWGS (OSC1 wave 6): the OS copies the names from the wave ROM at run time (not in the OS image); these are the
// 64 names of the Owner's Manual (Parameter Guide, OSC1: PCM/DWGS), the same list (in mixed case) as Korg's Sound
// Editor 1.1 (*SynthPcm).
export const PCM_NAMES = ['APIANO', 'ROSE EP', 'WURLY EP', 'VPM EP1', 'VPM EP2', 'CLAV1', 'CLAV2', 'CLAV3', 'ORGAN1',
  'ORGAN2', 'ORGAN3', 'M1ORGAN', 'FULORGAN', 'VOXORGAN', 'PIPEORG', 'STRINGS', 'BRASS', 'GUITAR1', 'GUITAR2',
  'BASS1', 'BASS2', 'BASS3', 'BELL1', 'BELL2', 'BELL3', 'SYNPAD1', 'SYNPAD2', 'SYNPAD3', 'SYNSINE1', 'SYNSINE2',
  'SYNSINE3', 'SYNSINE4', 'SYNSINE5', 'SYNSINE6', 'SYNSINE7', 'SYNWAVE1', 'SYNWAVE2', 'SYNWAVE3', 'SYNWAVE4',
  'SYNWAVE5', 'SYNWAVE6', 'SYNWAVE7', 'SYNWIRE1', 'SYNWIRE2', 'SYNWIRE3', 'SYNWIRE4', '5THSAW', '5THSQU', 'DIGI1',
  'DIGI2', 'DIGI3', 'DIGI4', 'DIGI5', 'DIGI6', 'DIGI7', 'DIGI8', 'DIGI9', 'SYNVOX1', 'SYNVOX2', 'ENDLESS', 'NOISE1',
  'NOISE2', 'NOISE3', 'NOISE4'];
// The microKORG XL+ PCM/DWGS waves (its Owner's Manual p.39; Korg's XL+ Sound Editor *SynthPcm): waves 1-28 differ,
// 29-64 (SYNSINE1 ... NOISE4) are the XL ones at the same numbers.
export const PCM_NAMES_XL_PLUS = ['SG PIANO', 'ROSE EP', 'DYNO EP', 'WURLY EP', 'E GRAND', 'CLAV1', 'CLAV2', 'CLAV3',
  'CXORGAN1', 'CXORGAN2', 'M1ORGAN1', 'M1ORGAN2', 'VOX ORG1', 'VOX ORG2', 'TAPE FLT', 'TAPE STR', 'BRASS', 'GUITAR1',
  'GUITAR2', 'BASS1', 'BASS2', 'BASS3', 'BELL1', 'BELL2', 'BELL3', 'CHOIR', 'SYNPAD1', 'SYNPAD2', ...PCM_NAMES.slice(28)];
// Byte 15 bits 0-3: the sound category Korg's Sound Editors (XL 1.1, XL+ 1.0: record "Category", list *Category) keep
// for their program list; the unit has no page for it (the XL OS has the record without display text).
export const CATEGORIES = ['Bass', 'Lead', 'Synth Hard', 'Synth Soft', 'Motion', 'Strings/Pad', 'Keyboard', 'Guitar/Pluck',
  'Bell/Decay', 'Hit/Drum', 'S.E', 'Arp/Seq', 'Split', 'Audio In', 'Vocoder', 'User'];

// ------------------------------------------------------------------ program parameters
// Where each 41 ID's records start in the program (the OS getters: FUN_0c04d9de, FUN_0c04dae6)
const ID_START = { 0x00: 0, 0x11: 16, 0x12: 16, 0x19: 16, 0x40: 208, 0x41: 208, 0x42: 208, 0x43: 208, 0x50: 286, 0x60: 334, 0x61: 338 };
const TIMBRE = { 1: 16, 2: 112 };
// the panel pages (Owner's Manual, Parameter Guide) by record number
const PAGES = [
  [31, 33, 'Knob'], [39, 42, 'Voice'], [47, 53, 'Pitch'], [54, 58, 'OSC1'], [63, 66, 'OSC2'], [71, 73, 'Mixer'],
  [79, 85, 'Filter 1'], [95, 101, 'Filter 2'], [111, 118, 'Amp'], [127, 131, 'EG1'], [143, 147, 'EG2'], [159, 163, 'EG3'],
  [175, 181, 'LFO1'], [191, 197, 'LFO2'], [198, 200, 'Patch 1'], [202, 204, 'Patch 2'], [206, 208, 'Patch 3'],
  [210, 212, 'Patch 4'], [214, 216, 'Patch 5'], [218, 220, 'Patch 6'], [221, 224, 'EQ'],
  [225, 237, 'Vocoder'], [238, 269, 'Bands'], [270, 289, 'Vocoder Filter'], [291, 306, 'Formant Hold'],
  [403, 405, 'Arpeggio'], [406, 412, 'Arpeggio'], [422, 429, 'Arpeggio Steps'], [23, 30, 'Common'],
];
const pageOf = (p) => (PAGES.find(([a, b]) => p >= a && p <= b) || [0, 0, 'Common'])[2];
// labels where the OS record name is not the panel name (the page tree shows another name, or the record has none)
const LABELS = {
  23: 'Scale', 25: 'Voice Mode', 26: 'MIDI Ch', 27: 'Split Key', 30: 'Scale Key', 48: 'Portamento', 50: 'Analog Tune', 51: 'Transpose',
  24: 'Arp Assign', 28: 'Category', 29: 'Octave', 31: 'Knob 1 Assign', 32: 'Knob 2 Assign', 33: 'Knob 3 Assign',
  39: 'Unison', 42: 'Voice Assign', 47: 'Bend Range', 52: 'Detune', 56: 'Control 1', 57: 'Control 2', 58: 'PCM/DWGS Wave',
  80: 'Type Bal', 84: 'Key Track', 99: 'EG1 Int', 100: 'Key Track', 111: 'Level', 112: 'Drive/WS Type', 113: 'Drive/WS Position', 115: 'Drive/WS Depth',
  117: 'Key Track', 118: 'Punch Level', 225: 'Vocoder', 226: 'Carrier Source', 230: 'Byte 208 bit 6', 404: 'Arp On', 405: 'Key Sync',
};
const HELP = {
  26: 'MULTI only: the MIDI channel of timbre 2 (GLOBAL = the global channel). Timbre 1 always plays on the global channel. Byte 13 (common).',
  27: 'Split mode: the lowest key of timbre 2 (byte 14: the MIDI implementation lists it as a dummy byte; the OS keeps Split Key there).',
  28: 'The sound category of Korg\'s Sound Editor (its program list). No page on the unit: the OS keeps it (record without display text) and does nothing else with it.',
  29: 'The OCTAVE buttons (-3 to +3).',
  225: 'Vocoder on or off for this program (the VOCODER button).',
  230: 'In the OS parameter table without a page or display text; the MIDI implementation calls it not used, and OS 1.04 does nothing with it.',
  404: 'The ARP ON/OFF button.',
};
const TIMBRE_IDS = [0x11, 0x12, 0x19];
// Records whose OS getter clamps a stored byte outside the range (T2.MIDI.CH, the amp and vocoder band pans: 0 reads
// 1, 128+ reads 127); the others return the field as stored. The effect parameters read as signed bytes, clamped.
const CLAMPED = new Set([26, 116, ...Array.from({ length: 16 }, (_, i) => 238 + 2 * i)]);
/** The PCM/DWGS wave select options (shown 01-64 as on the panel). */
export const pcmOptions = (names) => names.map((n, i) => [i, `${String(i + 1).padStart(2, '0')} ${n}`]);

function param(rec, timbre) {
  const [p, id, sub, off, shift, bits, min, max, bias, osName, spec] = rec;
  const base = timbre ? TIMBRE[timbre] : ID_START[id];
  const key = timbre ? `t${timbre}_${p}` : `p${p}`;
  const out = {
    key, rec: p, id: timbre ? id + (timbre - 1) * 0x10 : id, sub, offset: base + off, label: LABELS[p] || titleOf(osName) || `Record ${p}`,
    group: p === 26 ? 'Voice' : pageOf(p), section: timbre ? `t${timbre}` : p === 26 ? 't2' : sectionOf(id),
    min, max,
  };
  if (bits < 8) Object.assign(out, { shift, bits });
  if (bias) out.bias = bias;
  if (min < 0 && !bias) out.signed = true;
  if (max > 255) Object.assign(out, { size: 2, littleEndian: true });
  if (p === 58) { out.max = 63; out.options = pcmOptions(PCM_NAMES); }
  else if (p === 28) out.options = CATEGORIES.map((n, i) => [i, n]);
  else {
    const opts = listOptions(spec, min, max);
    if (opts) out.options = opts;
    else { const f = textOf(spec, min); if (f) out.format = f; }
  }
  if (!spec && p !== 58 && p !== 28 && p !== 29 && p !== 225 && p !== 404 && !(p >= 422 && p <= 429) && !(p >= 291 && p <= 306)) out.readOnly = true;
  if (timbre && p >= 54 && p <= 58) Object.assign(out, osc1Param(p, TIMBRE[timbre], out));
  if (p >= 291 && p <= 306) Object.assign(out, { label: `Band ${p - 290}`, control: 'number', whole: true, help: 'The level the vocoder holds for this band when E.F.SENS is HOLD (0-32767, two bytes, low byte first). A change sends the whole program: the 41 of the OS sets only the low byte.' });
  if (p >= 422 && p <= 429) Object.assign(out, { label: `Step ${p - 421}`, options: [[0, 'OFF'], [1, 'ON']] });
  if (p === 225 || p === 404) out.options = [[0, 'OFF'], [1, 'ON']];
  if (p === 29) out.format = (v) => (v > 0 ? `+${v}` : String(v));
  if (p >= 238 && p <= 269) out.label = `${out.label} ${((p - 238) >> 1) + 1}`; // the OS name has no band number
  if (HELP[p]) out.help = HELP[p];
  if (CLAMPED.has(p)) out.get = (d) => Math.max(min, Math.min(max, d[out.offset]));
  return out;
}
// ---- OSC1: Control 1 / 2 follow the wave and OSC MOD (the OS setters 0C04DCE2 / 0C04DD56, getter 0C04DA0E and
// formatters, OSC1_CLASSES): bipolar, 0-31 stored x 4 (VPM), or not used. A wave or OSC MOD change makes the unit
// recall Control 1 / 2 from memories it keeps per class (reset when a program loads), so the editor sends the whole
// program for these and starts the controls of a new class where the unit starts them after a load (0 or centre).
const OSC1 = new Map(OSC1_CLASSES.map((c) => [c.key, c]));
const osc1Class = (d, b) => { const w = d[b + 16] & 15, m = (d[b + 16] >> 4) & 3; return OSC1.get(w * 4 + (w < 4 ? m : 0)) || OSC1.get(0); };
function osc1Reset(d, b, c) {
  d[b + 17] = c.c1 ? c.c1[2] * c.c1[3] : 0;
  if (c.cat !== 6) d[b + 18] = c.c2 ? c.c2[2] * c.c2[3] : 0; // PCM/DWGS: the unit leaves Control 2 as it is
}
const OSC1_HELP = {
  54: 'A change sends the whole program: Control 1 / 2 start at 0 (centre for the bipolar ones), as the unit starts them after a program load.',
  55: 'CROSS, UNISON and VPM only with SAW, PULSE, TRIANGLE and SINE. A change sends the whole program (Control 1 / 2 start again).',
  56: 'Its function follows Wave and OSC Mod (Owner\'s Manual p. 36). No effect with PCM/DWGS.',
  57: 'Its function follows Wave and OSC Mod (Owner\'s Manual p. 36). PCM/DWGS uses the wave select below; AUDIO IN keeps it at 0.',
  58: 'Wave Select of OSC1 wave PCM/DWGS (Control 2 on the panel). The OS reads the names from its PCM data (flash, not in the system update); these are the Owner\'s Manual names.',
};
function osc1Param(p, b, base) {
  const off = b + (p === 56 ? 17 : 18);
  if (p === 54 || p === 55) {
    const sh = p === 54 ? 0 : 4, mask = p === 54 ? 0x0f : 0x30;
    return {
      whole: true, help: OSC1_HELP[p],
      ...(p === 55 ? { dynamic: (d) => ((d[b + 16] & 15) >= 4 ? { options: base.options.slice(0, 1) } : {}) } : {}),
      get: (d) => (d[b + 16] & mask) >> sh,
      set: (d, v) => {
        const before = osc1Class(d, b).cat;
        d[b + 16] = (d[b + 16] & ~mask) | ((v << sh) & mask);
        if ((d[b + 16] & 15) >= 4) d[b + 16] &= 0xcf; // OSC MOD WAVEFORM with FORMANT ... AUDIO IN
        const c = osc1Class(d, b);
        if (c.cat !== before) osc1Reset(d, b, c);
      },
    };
  }
  if (p === 58) return { help: OSC1_HELP[58], dynamic: (d) => ((d[b + 16] & 15) === 6 ? {} : { hidden: true }) };
  const k = p === 56 ? 'c1' : 'c2';
  const cls = (d) => osc1Class(d, b)[k];
  return {
    min: -63, max: 127, help: OSC1_HELP[p],
    dynamic: (d) => {
      const c = cls(d);
      if (!c) return { hidden: true };
      const [min, max, , , spec] = c;
      return { min, max, options: listOptions(spec, min, max) || undefined, format: textOf(spec, min) || undefined };
    },
    get: (d) => { const c = cls(d); return c ? Math.floor(d[off] / c[3]) - c[2] : d[off]; },
    set: (d, v) => { const c = cls(d); if (!c) return; d[off] = ((Math.max(c[0], Math.min(c[1], v)) + c[2]) * c[3]) & 0xff; },
  };
}
const sectionOf = (id) => (id === 0 ? 'common' : id >= 0x40 && id <= 0x43 ? 'voc' : id === 0x50 ? 'fx' : id >= 0x60 ? 'arp' : 'common');
const titleOf = (s) => s && s.replace(/\./g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().replace(/(^|[\s/])([a-z])/g, (m) => m.toUpperCase()).replace(/\bEg/g, 'EG').replace(/\bOsc/g, 'OSC').replace(/\bLfo/g, 'LFO').replace(/\bVc\b/g, 'VC').replace(/\bHpf/g, 'HPF').replace(/\bBpm/g, 'BPM').replace(/\bLvl/g, 'Level');

// ---- master effects: each slot's 20 parameters take their name, range and texts from the effect type
const FX_BASE = [286, 310];
const fxType = (d, s) => FX_TYPES[d[FX_BASE[s]] & 0x7f] || FX_TYPES[0];
/**
 * Effect parameter k (0-19; -1 the assigns) is out of use: no effect, or it belongs to the other position of BPM SYNC / LFO
 * SYNC. In that position the OS writes nothing to its sound processor for it (every effect with a sync switch, checked in
 * the emulator: a time in ms or a frequency with the switch off, a note with it on).
 */
export function fxIdle(d, s, k) {
  const { t, params } = fxType(d, s), name = params[k]?.[0], on = (sw) => { const i = params.findIndex((q) => q[0] === sw); return i < 0 ? null : !!d[FX_BASE[s] + 4 + i]; };
  if (!t) return true;
  if (name === 'LFO FREQ') return on('LFO SYNC') === true;
  if (name === 'SYNC.NOTE') return on('LFO SYNC') === false;
  const same = params.map((q, i) => (q[0] === name ? i : -1)).filter((i) => i >= 0); // a time in ms, then as a note
  return name !== undefined && same.length === 2 && on('BPM SYNC') !== null && (same[1] === k) !== on('BPM SYNC');
}
function fxParams(s) {
  const b = FX_BASE[s];
  const g = `MST FX${s + 1}`;
  const typeRec = RECORDS.find((r) => r[0] === (s ? 356 : 308));
  const out = [{
    key: `fx${s + 1}_type`, rec: typeRec[0], id: 0x50, sub: s ? 0x31 : 0x01, offset: b, bits: 7, shift: 0, min: 0, max: 17,
    label: 'Type', group: g, section: 'fx', options: FX_TYPES.map((t) => [t.t, t.name]),
    help: 'A new type loads its parameter defaults and CTRL assigns, as on the panel (the OS type setter).',
    get: (d) => Math.min(FX_TYPES.length - 1, d[b] & 0x7f), // the OS reads 18-127 as 17
    set: (d, v) => {
      const t = FX_TYPES[v] || FX_TYPES[0];
      d[b] = (d[b] & 0x80) | (v & 0x7f);
      d[b + 2] = (d[b + 2] & 0xe0) | t.knobs[0];
      d[b + 3] = (d[b + 3] & 0xe0) | t.knobs[1];
      t.params.forEach((q, k) => { d[b + 4 + k] = q[1]; });
    },
  }];
  for (const [k, lab] of [[2, 'Ctrl 1 Assign'], [3, 'Ctrl 2 Assign']]) {
    out.push({
      key: `fx${s + 1}_knob${k - 1}`, id: 0x50, sub: (s ? 0x30 : 0) + k, offset: b + k, bits: 5, shift: 0, min: 0, max: 19, label: lab, group: g, section: 'fx',
      help: `The effect parameter knob ${k - 1} controls (CTRL-${k - 1} on the MST FX page).`,
      dynamic: (d) => { const t = fxType(d, s); return { ...(t.t ? {} : { hidden: true, idle: true }), options: Array.from({ length: 20 }, (_, i) => [i, t.params[i]?.[0] || `Param ${i + 1}`]) }; },
    });
  }
  for (let k = 0; k < 20; k++) {
    out.push({
      key: `fx${s + 1}_p${k + 1}`, id: 0x50, sub: (s ? 0x40 : 0x10) + k, offset: b + 4 + k, min: 0, max: 127, label: `Param ${k + 1}`, group: g, section: 'fx',
      dynamic: (d) => {
        const q = fxType(d, s).params[k];
        if (!q) return { hidden: true };
        const [name, , min, max, bias, spec] = q;
        const f = textOf(spec, min);
        return { ...(fxIdle(d, s, k) ? { hidden: true, idle: true } : {}), label: titleOf(name) || `Param ${k + 1}`, min, max, bias, options: listOptions(spec, min, max) || undefined, format: f || undefined };
      },
      // as the OS getter: the byte signed, less the bias, clamped into the range (bit 7 set reads the minimum)
      get: (d) => { const q = fxType(d, s).params[k]; return q ? Math.max(q[2], Math.min(q[3], ((d[b + 4 + k] << 24) >> 24) - q[4])) : d[b + 4 + k]; },
      set: (d, v) => {
        const t = fxType(d, s), q = t.params[k];
        d[b + 4 + k] = (v + (q ? q[4] : 0)) & 0xff;
        // a sync switch (BPM SYNC, LFO SYNC, OSC MODE) moves a CTRL assign on its off / on parameter (FUN_0c046408)
        for (const [sw, off, on] of [t.sync.slice(0, 3), t.sync.slice(3)]) {
          const to = d[b + 4 + k] ? on : off;
          if (k !== sw || !to) continue;
          for (const c of [2, 3]) if ([off, on].includes(d[b + c] & 0x1f)) d[b + c] = (d[b + c] & 0xe0) | to;
        }
      },
    });
  }
  return out;
}

// ---- the LFO start phase: bits 0-4 of LFO1 / LFO2 byte +68 / +72 of a timbre (BPM Sync, Key Sync above them). The
// MIDI implementation calls them not used and the OS has no record or page for them, but OS 1.04 reads them when Key
// Sync is TIMBRE or VOICE: the index into its phase table (0C031AF4, 0-31 x 10 degrees, FUN_0c018348) the LFO
// starts at. The factory programs hold 0. No 41 for them: a change sends the whole program.
const lfoPhase = (t, k) => ({
  key: `t${t}_lfo${k}_phase`, offset: TIMBRE[t] + (k === 1 ? 68 : 72), shift: 0, bits: 5, min: 0, max: 31,
  label: 'Start Phase', group: `LFO${k}`, section: `t${t}`, whole: true, format: (v) => `${v * 10}°`,
  help: 'Where the LFO starts with Key Sync TIMBRE or VOICE. Not on the panel or in the MIDI implementation; the OS reads it (10 degree steps). A change sends the whole program.',
});
export const PROGRAM = [
  ...RECORDS.filter((r) => r[0] >= 23 && r[0] <= 30).map((r) => param(r)),
  ...[1, 2].flatMap((t) => [...RECORDS.filter((r) => TIMBRE_IDS.includes(r[1])).map((r) => param(r, t)), lfoPhase(t, 1), lfoPhase(t, 2)]),
  ...RECORDS.filter((r) => r[1] >= 0x40 && r[1] <= 0x43).map((r) => param(r)),
  ...fxParams(0), ...fxParams(1),
  ...RECORDS.filter((r) => r[1] >= 0x60).map((r) => param(r)),
];
const BY_KEY = new Map(PROGRAM.map((p) => [p.key, p]));
export const VMODE = (d) => (d[8] >> 6) & 3; // SINGLE, LAYER, SPLIT, MULTI

export const initProgram = () => Uint8Array.from(INIT_PROGRAM);
export const nameOf = (d) => readText(d, 0, 8, (b) => (b < 32 || b > 126 ? 32 : b));
export function setName(d, name) {
  const s = String(name ?? '').padEnd(8, ' ');
  for (let i = 0; i < 8; i++) { const c = s.charCodeAt(i); d[i] = c >= 32 && c <= 126 ? c : 32; }
  return d;
}

// ------------------------------------------------------------------ global (100 bytes, signed values)
const GLABELS = { 2: 'Audio In', 6: 'Velocity Curve', 7: 'LCD Light', 8: 'MIDI Ch', 17: 'P.Bend Filter', 15: 'Prog Chg Filter', 16: 'Ctrl Chg Filter', 18: 'SysEx Filter' };
const GHELP = {
  2: 'Byte 2 bits 0-1 (the MIDI implementation calls them not used); the OS shows INPUT1, INPUT2 or INPUT1+2 and does nothing else with it. Korg\'s Sound Editor calls it Audio In Thru (Off / Ext 1+2); the THRU of SHIFT + VOCODER is a separate setting the OS does not save.',
  5: 'With ON the microKORG XL refuses program writes and dumps (22 / 24). Set it on the unit: a global dump keeps the setting of the unit.',
  8: 'The global MIDI channel, also the channel of the SysEx messages. Set it on the unit: a global dump keeps the channel of the unit (all of byte 4).',
  9: 'Which port takes and sends MIDI. Set it on the unit: a global dump keeps the routing of the unit (with USB only it ignores MIDI IN).',
  18: 'With DISABLE the microKORG XL ignores SysEx: the editor could not read or write it then. Set it on the unit: a global dump keeps the setting of the unit.',
};
const ggroup = (i) => (i < 8 ? 'Global' : i < 19 ? 'MIDI' : i < 84 ? 'CC Map' : 'User Scale');
export const GLOBAL = GLOBAL_RECORDS.map(([i, off, shift, bits, min, max, osName, spec]) => {
  const p = { key: `g${i}`, offset: off, label: GLABELS[i] || titleOf(osName) || `Global ${i}`, group: ggroup(i), section: i >= 19 && i < 84 ? 'cc' : 'global', min, max };
  if (bits < 8) Object.assign(p, { shift, bits }); else if (min < 0) p.signed = true;
  const opts = listOptions(spec, min, max);
  if (opts) p.options = opts; else { const f = textOf(spec, min); if (f) p.format = f; }
  if (i === 5 || i === 8 || i === 9 || i === 18) p.readOnly = true;
  if (GHELP[i]) p.help = GHELP[i];
  return p;
});
/** What Send writes besides the edits: Memory Protect off, SysEx enabled and the editor's channel (the unit keeps its
 *  own for these anyway: unitGlobal). */
export function globalToSend(g, channel = g[4] & 15) {
  g[2] &= 0x7f;
  g[4] = (g[4] & 0xf0) | (channel & 15);
  g[9] |= 0x20;
  return g;
}
/** The global the unit keeps from a global dump (51, the OS receiver): everything sent but its own Memory Protect
 *  (byte 2 bit 7), MIDI channel (byte 4), Routing (byte 5 bits 4-5) and SysEx filter (byte 9 bit 5). */
export function unitGlobal(sent, unit) {
  const g = Uint8Array.from(sent.slice(0, GLOBAL_SIZE));
  const keep = (i, m) => { g[i] = (g[i] & ~m) | (unit[i] & m); };
  keep(2, 0x80); keep(4, 0xff); keep(5, 0x30); keep(9, 0x20);
  return g;
}
export const initGlobal = () => Uint8Array.from(FACTORY_GLOBAL);

// ------------------------------------------------------------------ live edits (41)
function writeValue(d, p, v) {
  if (p.set) { p.set(d, v); return; }
  const stored = v + (p.bias || 0);
  if (p.size === 2) { d[p.offset] = stored & 0xff; d[p.offset + 1] = (stored >> 8) & 0xff; return; }
  if (p.bits) { const m = ((1 << p.bits) - 1) << p.shift; d[p.offset] = (d[p.offset] & ~m) | ((stored << p.shift) & m); return; }
  d[p.offset] = stored & 0xff;
}

// ------------------------------------------------------------------ translator (the shared synth model)
// Timbre 1 to the model (OSC1 / OSC2 waves and levels, noise, filter 1, EG1 as the filter envelope, EG2 as the amp
// envelope, LFOs, voice assign, portamento, bend range); timbre 2 the same way in layers[0] for Layer / Split /
// Multi. `extra` carries the whole 346-byte program (family korg-microkorg-xl, model XL or XL+), so another XL / XL+
// takes it back exactly; between the two models only the PCM/DWGS wave select moves (convertPcm).
const FAMILY = 'korg-microkorg-xl';
const XL_MODEL = 'korg-microkorg-xl';
const PCM_LISTS = { 'korg-microkorg-xl': PCM_NAMES, 'korg-microkorg-xl-plus': PCM_NAMES_XL_PLUS };
const plain = (n) => n.toUpperCase().replace(/[ .]/g, '');
const MODEL_NAMES = { 'korg-microkorg-xl': 'microKORG XL', 'korg-microkorg-xl-plus': 'microKORG XL+' };
/** Another device whose programs carry their XL form in `extra` (the RK-100S): its name and PCM/DWGS list. */
export function xlRelative(id, name, waves) { MODEL_NAMES[id] = name; PCM_LISTS[id] = waves; RELATIVES.add(id); }
const RELATIVES = new Set();
// between a relative and the XL / XL+ a wave the other lacks becomes the first one of its kind
const KINDS = [/PAD|CHOIR/, /FLUT|FLT/, /BASS|A\.?BS/, /TOY|PIANO|GRAND/, /EP\d?$|EP\b|REP|WEP/, /CLAV/, /ORG|REED/, /STR/, /BRASS|HORN/, /BELL|KARIMBA|XYLO|TWINK|ZINGLE|METAL/, /GUITAR|POP/, /CHIP|SQU/];
const kindOf = (n) => KINDS.findIndex((k) => k.test(n.toUpperCase()));
/** A program from one model on the other (XL <-> XL+): the same 346 bytes, but waves 1-28 of PCM/DWGS differ. The
 *  wave select (timbre byte +19) moves to the wave of the same name (WURLY EP, SYNPAD1, SYNPAD2 have other numbers);
 *  a wave the other model lacks keeps its number (as Korg's XL+ Sound Editor imports XL library data, unchanged). */
export function convertPcm(d, from, to, r) {
  const a = PCM_LISTS[from], b = PCM_LISTS[to];
  if (!a || !b || a === b) return d;
  for (const t of [1, 2]) {
    const o = TIMBRE[t] + 19, w = d[o];
    if (w >= a.length) continue;
    const k = b.findIndex((n) => plain(n) === plain(a[w]));
    const plays = (d[TIMBRE[t] + 16] & 15) === 6 && (t === 1 || VMODE(d) !== 0);
    if (k >= 0 && k !== w) { d[o] = k; if (plays) r?.mapped.push(`timbre ${t} PCM/DWGS ${a[w]} (wave ${w + 1} -> ${k + 1})`); }
    if (k < 0 && (RELATIVES.has(from) || RELATIVES.has(to))) {
      const kind = kindOf(a[w]), near = Math.max(0, kind < 0 ? 0 : b.findIndex((n) => kindOf(n) === kind));
      d[o] = near;
      if (plays) r?.approximated.push(`timbre ${t} PCM/DWGS ${a[w]}: ${b[near]} (not on the ${MODEL_NAMES[to]})`);
      continue;
    }
    if (k < 0 && plays) r?.approximated.push(`timbre ${t} PCM/DWGS ${a[w]}: not on the ${MODEL_NAMES[to]}, wave ${w + 1} plays ${b[w] ?? 'nothing'}`);
  }
  return d;
}
const WAVES1 = ['saw', 'square', 'triangle', 'sine', 'formant', 'noise', 'rom:pcm', 'input'];
const WAVES2 = ['saw', 'square', 'triangle', 'sine'];
const LFO1W = ['saw', 'square', 'triangle', 'sample-hold', 'random'];
const FILT = ['lpf', 'hpf', 'bpf'];
function timbreToCommon(d, t) {
  const b = TIMBRE[t];
  const s8 = (o) => d[b + o] - 64;
  const adsr = (o) => ({ attack: unit(d[b + o]), decay: unit(d[b + o + 1]), sustain: unit(d[b + o + 2]), release: unit(d[b + o + 3]) });
  const lfoRate = (o) => unit(d[b + o]);
  return {
    voice: { mode: ['mono', 'legato', 'poly'][(d[b + 7] >> 6) & 3] || 'poly', portamento: { on: d[b + 14] > 0, time: unit(d[b + 14]) }, bendUp: s8(13), bendDown: s8(13), unisonDetune: d[b + 5] },
    osc: [
      { wave: WAVES1[d[b + 16] & 15] || 'saw', control1: unit(d[b + 17]), control2: unit(d[b + 18]) },
      { wave: WAVES2[d[b + 21] & 3], coarse: s8(22), fine: Math.round((s8(23) * 50) / 63), sync: ((d[b + 21] >> 4) & 3) >= 2 },
    ],
    mix: { balance: (unit(d[b + 25]) - unit(d[b + 24])), ring: ((d[b + 21] >> 4) & 1) === 1, noise: unit(d[b + 26]) },
    filter: { type: 'lpf', cutoff: unit(d[b + 30]), resonance: unit(d[b + 31]), envDepth: bipolar(d[b + 32]), keyTrack: bipolar(d[b + 33]), env: adsr(48) },
    filter2: { type: FILT[(d[b + 28] >> 4) & 3], cutoff: unit(d[b + 35]), resonance: unit(d[b + 36]) },
    amp: { level: unit(d[b + 40]), env: adsr(54) },
    lfo: [{ wave: LFO1W[d[b + 66] & 15] || 'triangle', rate: lfoRate(67) }, { wave: ['saw', 'square', 'sine', 'sample-hold', 'random'][d[b + 70] & 15] || 'sine', rate: lfoRate(71) }],
  };
}
function timbreFromCommon(d, t, c, r) {
  const b = TIMBRE[t];
  const set = (o, v) => { d[b + o] = v; };
  if (c.osc?.[0]?.wave) { const w = WAVES1.indexOf(c.osc[0].wave); if (w >= 0) { BY_KEY.get(`t${t}_54`).set(d, w); r.mapped.push('osc1 wave'); } else r.approximated.push('osc1 wave'); }
  if (c.osc?.[1]?.wave) { const w = WAVES2.indexOf(c.osc[1].wave); if (w >= 0) { d[b + 21] = (d[b + 21] & 0xfc) | w; r.mapped.push('osc2 wave'); } }
  if (c.osc?.[1]?.coarse !== undefined && typeof c.osc[1].coarse === 'number') set(22, Math.max(40, Math.min(88, 64 + c.osc[1].coarse)));
  if (c.filter) {
    if (c.filter.cutoff !== undefined) set(30, fromUnit(c.filter.cutoff));
    if (c.filter.resonance !== undefined) set(31, fromUnit(c.filter.resonance));
    if (c.filter.envDepth !== undefined) set(32, fromBipolar(c.filter.envDepth));
    if (c.filter.keyTrack !== undefined) set(33, fromBipolar(c.filter.keyTrack));
    const e = c.filter.env;
    if (e) { set(48, fromUnit(e.attack)); set(49, fromUnit(e.decay)); set(50, fromUnit(e.sustain)); set(51, fromUnit(e.release)); }
    r.mapped.push('filter');
  }
  if (c.amp) {
    if (c.amp.level !== undefined) set(40, fromUnit(c.amp.level));
    const e = c.amp.env;
    if (e) { set(54, fromUnit(e.attack)); set(55, fromUnit(e.decay)); set(56, fromUnit(e.sustain)); set(57, fromUnit(e.release)); }
    r.mapped.push('amp');
  }
  if (c.lfo?.[0]?.rate !== undefined) set(67, fromUnit(c.lfo[0].rate));
  if (c.lfo?.[1]?.rate !== undefined) set(71, fromUnit(c.lfo[1].rate));
  if (c.voice?.portamento?.time !== undefined) set(14, c.voice.portamento.on === false ? 0 : fromUnit(c.voice.portamento.time));
}
/** The shared model of a program; `model` is the device id the program comes from (XL or XL+). */
export function programToCommon(d, model = XL_MODEL) {
  const t1 = timbreToCommon(d, 1);
  const m = VMODE(d);
  const out = { model: COMMON_MODEL, kind: 'patch', name: nameOf(d).trimEnd(), ...t1, extra: { family: FAMILY, model, data: toBase64(d) } };
  if (m !== 0) Object.assign(out, { layers: [timbreToCommon(d, 2)], keyMode: ['single', 'dual', 'split', 'multi'][m], splitPoint: d[14] });
  if ((d[208] & 0x80) !== 0) out.vocoder = { level: unit(d[215]), resonance: unit(d[251]), formantShift: ((d[248] >> 4) & 7) - 4 };
  return out;
}
/** A program for `model` (XL or XL+) from the shared model: an XL / XL+ program whole (the PCM/DWGS wave moved to
 *  the same name when it comes from the other model), anything else through the shared synth parameters. */
export function programFromCommon(c, base, model = XL_MODEL) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.data) {
    const d = fromBase64(c.extra.data);
    if (d.length >= PROGRAM_SIZE) {
      const from = PCM_LISTS[c.extra.model] ? c.extra.model : XL_MODEL;
      const out = Uint8Array.from(d.slice(0, PROGRAM_SIZE));
      r.mapped.push(`the whole program (${MODEL_NAMES[from]})`);
      convertPcm(out, from, model, r);
      for (const what of c.extra.lost || []) r.approximated.push(`${what} (not on the ${MODEL_NAMES[model]})`);
      return { data: out, report: r };
    }
  }
  const d = base ? Uint8Array.from(base) : initProgram();
  setName(d, c?.name || 'Init');
  timbreFromCommon(d, 1, c || {}, r);
  if (c?.layers?.[0]) { d[8] = (d[8] & 0x3f) | ((c.keyMode === 'split' ? 2 : c.keyMode === 'multi' ? 3 : 1) << 6); timbreFromCommon(d, 2, c.layers[0], r); }
  return { data: d, report: r };
}

// ------------------------------------------------------------------ a microKORG XL family device
const ANSWERS = [0x21, 0x22, 0x23, 0x24, 0x26];
const REQUESTS = [0x0e, 0x10, 0x1c];
const SECTIONS = [
  { key: 'common', label: 'Common' }, { key: 't1', label: 'Timbre 1' }, { key: 't2', label: 'Timbre 2' },
  { key: 'voc', label: 'Vocoder' }, { key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Arpeggio' },
];
// ---- the Generator page (queue row 60): parts as the Program page's cards (Common, each timbre's T1 / T2, the
// vocoder, both master effects, the arpeggio). Left alone: the category (a label), the OCTAVE buttons and the LATCH key
// (playing settings), timbre 2's MIDI channel (MULTI: the MIDI channels page), the formant hold levels (typed values).
// Sent as the editor sends: the whole program once, then each change as its 41 when that is quicker (the OSC1 wave and
// OSC MOD, the LFO start phase and the hold levels as the whole program, as on the Program page), else the whole program.
const gpart = (key, label, sections, groups) => ({ key, label, test: (p) => sections.includes(p.section) && groups.includes(p.group) });
const timbreParts = (t) => [
  ['voice', 'Voice & Pitch', ['Knob', 'Voice', 'Pitch']], ['osc', 'Oscillators', ['OSC1', 'OSC2']], ['mix', 'Mixer', ['Mixer']], ['filter', 'Filters', ['Filter 1', 'Filter 2']],
  ['amp', 'Amp', ['Amp']], ['eg', 'EGs', ['EG1', 'EG2', 'EG3']], ['lfo', 'LFOs', ['LFO1', 'LFO2']],
  ['patch', 'Virtual Patch', ['Patch 1', 'Patch 2', 'Patch 3', 'Patch 4', 'Patch 5', 'Patch 6']], ['eq', 'EQ', ['EQ']],
].map(([key, label, groups]) => gpart(`t${t}${key}`, `T${t} ${label}`, [`t${t}`], groups));
export const GENERATOR = {
  parts: [
    gpart('common', 'Voice', ['common'], ['Common']), ...timbreParts(1), ...timbreParts(2),
    gpart('voc', 'Vocoder', ['voc'], ['Vocoder']), gpart('bands', 'Vocoder Bands', ['voc'], ['Bands']), gpart('vfilter', 'Vocoder Filter', ['voc'], ['Vocoder Filter']),
    gpart('fx1', 'MST FX1', ['fx'], ['MST FX1']), gpart('fx2', 'MST FX2', ['fx'], ['MST FX2']), gpart('arp', 'Arpeggio', ['arp'], ['Arpeggio', 'Arpeggio Steps']),
  ],
  exclude: ['p26', 'p28', 'p29', 'p412'],
  shorter: 'time',
};

/**
 * The definition of a microKORG XL family model. cfg: name ('microKORG XL'), deviceId, id (the SysEx model ID),
 * family / member (identity reply bytes; member null: any), version (the simulator's identity version bytes),
 * program / global (parameter lists), genres, initGlobal, coverage. For a relative with another program (the RK-100S): size,
 * globalSize, count (programs), label (program number -> text), init, keepGlobal, toSend, translate ({ to, from }), sections,
 * groupInfo, generator, slots (banks, count, no, recall, store note), multiNote, protect false (no Memory Protect), globalNote,
 * globalSections, tooShort (its answer to an incomplete dump), modes false (7F is answered 26).
 */
export function xlDevice(cfg) {
  const { name, deviceId, family, member, version } = cfg;
  const { size: SIZE = PROGRAM_SIZE, globalSize: GSIZE = GLOBAL_SIZE, count: COUNT = PROGRAMS, label: progLabelOf = progLabel, init = initProgram, protect = true } = cfg;
  const { keepGlobal = unitGlobal, toSend = globalToSend, generator = GENERATOR, sections = SECTIONS, tooShort = 0x26 } = cfg;
  const translate = cfg.translate || { to: (d) => programToCommon(d, deviceId), from: (c, base) => programFromCommon(c, base, deviceId) };
  const slotNo = cfg.slots?.no ?? progOf, recall = cfg.slots?.recall ?? programChange;
  const dumps = { 0x40: SIZE, 0x4c: SIZE, 0x51: GSIZE };
  const { at, isOwn, fn, hdr, msg: m, progNo, dumpData, sized } = xlMessages(cfg.id, dumps);
  const PROG = cfg.program, GLOB = cfg.global;

  // ---- reading
  const packed = (n) => n + Math.ceil(n / 7);
  const REPLY_BYTES = { 0x40: packed(SIZE) + 2 + at, 0x4c: packed(SIZE) + 4 + at, 0x51: packed(GSIZE) + 6 + at };
  async function ask(api, bytes, want, ok = () => true) {
    const c = api.g.client;
    const timeout = (c.s?.timeout ?? 2500) + ((REPLY_BYTES[want] ?? 200) / (c.s?.replyBps || c.s?.bytesPerSecond || 2900)) * 1000 + 1000;
    const reply = await c.request(Uint8Array.from(bytes), { match: (_m, r) => (fn(r) === want && ok(r)) || [0x24, 0x26].includes(fn(r)), timeout });
    const r = reply.raw ?? reply;
    if (fn(r) !== want) throw new Error(fn(r) === 0x24 ? `The ${name} refused the request.` : `The ${name} did not understand the request.`);
    return r;
  }
  let busy = Promise.resolve();
  const serial = (f) => (...args) => { const run = busy.then(() => f(...args)); busy = run.catch(() => {}); return run; };
  const fetchProgram = serial(async (api) => dumpData(await ask(api, m.programRequest(api.ctx), 0x40)).slice(0, SIZE));
  const readOne = async (api, n) => dumpData(await ask(api, m.oneProgramRequest(api.ctx, n), 0x4c, (r) => progNo(r) === n)).slice(0, SIZE);
  const fetchSlot = serial(async (api, g, i) => readOne(api, slotNo(g, i)));
  const scanPrograms = serial(async (api, g, onName) => { for (let i = 0; i < (cfg.slots?.count ?? 16); i++) onName(i, nameOf(await readOne(api, slotNo(g, i)))); });
  const fetchGlobal = serial(async (api) => dumpData(await ask(api, m.globalRequest(api.ctx), 0x51)).slice(0, GSIZE));

  // ---- Branch Library
  function libraryItems(msgs) {
    const items = [];
    const edits = [];
    for (const x of msgs) {
      const f = fn(x);
      if (f === 0x4c && x.length > at + 6) {
        const one = dumpData(x).slice(0, SIZE);
        items.push({ key: `p:${progNo(x)}:${items.length}`, label: `Program ${progLabelOf(progNo(x))}`, name: nameOf(one), object: 'program', single: one, msgs: [x] });
      } else if (f === 0x40) {
        edits.push({ key: `e${edits.length}`, label: 'Program (edit buffer)', name: nameOf(dumpData(x)), object: 'program', msgs: [x] });
      } else {
        const glob = f === 0x51 ? dumpData(x).slice(0, GSIZE) : null;
        items.push({ key: `x${items.length}`, label: isOwn(x) ? `${name} ${NAMES[x[at]] || 'message'}` : 'Other message', name: '', object: glob ? 'global' : null, ...(glob ? { single: glob } : {}), msgs: [x] });
      }
    }
    return [...items, ...edits];
  }
  function rewriteOnSend(x, ctx) {
    if (!isOwn(x) || (x[2] & 15) === ((ctx?.deviceId ?? 0) & 15)) return null;
    const y = Uint8Array.from(x); y[2] = 0x30 | ((ctx?.deviceId ?? 0) & 15);
    return [y];
  }
  function skipOnSend(x) {
    const f = fn(x);
    if (ANSWERS.includes(f)) return `answers of the ${name} (not data it takes)`;
    if (REQUESTS.includes(f)) return `requests (they ask the ${name} for data)`;
    if (dumps[f] !== undefined && !sized(x)) return 'incomplete dumps';
    return null;
  }
  function awaitOnSend(x) {
    const f = fn(x);
    const is = (...list) => (raw) => list.includes(fn(raw));
    if (f === 0x11) return { answer: is(0x21, 0x22, 0x24, 0x26), ok: is(0x21), timeout: 5000 };
    if (dumps[f] !== undefined) return { answer: is(0x23, 0x24, 0x26), ok: is(0x23), timeout: 5000 + Math.round((x.length / 2900) * 1000) };
    return null;
  }
  function fromSyx(msgs) {
    const x = msgs.find((r) => fn(r) === 0x40) || msgs.find((r) => fn(r) === 0x4c);
    if (!x) return null;
    const d = dumpData(x);
    return d.length >= SIZE ? d.slice(0, SIZE) : null;
  }
  const globalFromSyx = (msgs) => { const g = msgs.find((r) => fn(r) === 0x51); return g ? dumpData(g).slice(0, GSIZE) : null; };

  // ---- live edits: the 41 of a parameter at its shown value; the name sends its 8 characters (sub IDs 0-7); the
  // formant hold levels (16 bits, which the 41 setter of the OS writes only in part) and the other `whole`
  // parameters send the whole program.
  function paramMessages(p, v, data, ctx) {
    if (p.key === 'name') return Array.from({ length: 8 }, (_, i) => m.param(ctx, 0, i, data[i]));
    if (p.whole || p.id === undefined) return [m.program(ctx, data)];
    return [m.param(ctx, p.id, p.sub, v)];
  }

  // ---- identity reply: F0 7E 0g 06 02 42, family (2), member (2), version (minor LSB MSB, major LSB MSB)
  const describeId = (raw) => (raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x42 && raw[6] === family[0] && raw[7] === family[1]
    && (!member || (raw[8] === member[0] && raw[9] === member[1])));
  const idBytes = [...family, ...(member || [0x00, 0x00]), ...version];

  // ---- simulator (demo mode, tests): what the XL OS receiver does (tools/korg/mkxl_check.mjs runs the XL OS 1.04
  // itself): dumps into the edit buffer (40) or memory (4C, 51: the unit keeps its own protect, channel, routing and
  // SysEx filter), 11 writes, 41 changes through the OS records (no answer), Memory Protect (22 / 24), the unlisted
  // 12 / 4E / 7F.
  function simulate() {
    const programs = Array.from({ length: COUNT }, (_, i) => setName(init(), `Prog ${progLabelOf(i)}`));
    const glob = cfg.initGlobal();
    if (protect) glob[2] &= 0x7f;
    const s = { current: 0, edit: Uint8Array.from(programs[0]) };
    const locked = () => protect && (glob[2] & 0x80) !== 0;
    const reply = (f, ...data) => [[...hdr({ deviceId: glob[4] & 15 }, f), ...data, 0xf7]];
    const byIdSub = new Map(PROG.filter((p) => p.id !== undefined).map((p) => [`${p.id}/${p.sub}`, p]));
    return {
      state: s, programs, glob,
      handle(d) {
        const st = d[0] & 0xf0;
        if (COUNT > 128 && st === 0xb0 && d[1] === 0x20) { s.bank = d[2]; return []; }
        if (st === 0xc0) { s.current = Math.min(COUNT - 1, (COUNT > 128 ? (s.bank || 0) * 128 : 0) + (d[1] & 127)); s.edit = Uint8Array.from(programs[s.current]); return []; }
        if (d[0] !== 0xf0) return null;
        if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, glob[4] & 15, 0x06, 0x02, 0x42, ...idBytes, 0xf7]];
        if (d[1] === 0x42 && d[2] === 0x50 && d[3] === 0x00) return [[0xf0, 0x42, 0x50, 0x01, (glob[4] & 15) | ((glob[9] & 0x20) ? 0 : 0x10), d[4], ...idBytes, 0xf7]];
        if (!isOwn(d) || (d[2] & 15) !== (glob[4] & 15)) return null;
        const pn = (d[at + 1] & 0x7f) | (COUNT > 128 ? (d[at + 2] & 1) << 7 : 0);
        if ([0x1c, 0x4c, 0x11].includes(d[at]) && pn >= COUNT) return reply(0x26);
        switch (d[at]) {
          case 0x10: return reply(0x40, ...pack(s.edit));
          case 0x1c: return reply(0x4c, pn & 0x7f, pn >> 7, ...pack(programs[pn]));
          case 0x0e: return reply(0x51, ...pack(glob));
          case 0x40: if (!sized(d)) return reply(tooShort); s.edit = dumpData(d).slice(0, SIZE); return reply(0x23);
          case 0x4c: if (!sized(d)) return reply(tooShort); if (locked()) return reply(0x24); programs[progNo(d)] = dumpData(d).slice(0, SIZE); return reply(0x23);
          case 0x51: if (!sized(d)) return reply(tooShort); if (locked()) return reply(0x24); glob.set(keepGlobal(dumpData(d), glob)); return reply(0x23);
          case 0x12: return reply(0x42, 0x00, 0x00, 0x00, 0x04); // mode request: OS 1.04 answers this constant
          case 0x4e: return d.length === at + 4 ? reply(0x23) : []; // mode change: no effect
          case 0x7f: if (cfg.modes === false) return reply(0x26); if (d[at + 1] < 2) { s.flag = d[at + 1]; return reply(0x23); } return d[at + 1] === 2 ? reply(0x7f, 0x03, s.flag ?? 0) : reply(0x26);
          case 0x11: if (locked()) return reply(0x22); programs[pn] = Uint8Array.from(s.edit); return reply(0x21);
          case 0x41: { // OS 1.04 answers no 41 (the MIDI implementation says 23 / 24)
            const r14 = (lo, hi) => lo | (hi << 7);
            const id = r14(d[at + 1], d[at + 2]), sub = r14(d[at + 3], d[at + 4]);
            let v = r14(d[at + 5], d[at + 6]); if (v & 0x2000) v -= 0x4000;
            if (id === 0 && sub < 8) { s.edit[sub] = v; return []; }
            const p = byIdSub.get(`${id}/${sub}`);
            if (p) writeValue(s.edit, p, v);
            return [];
          }
          default: return [];
        }
      },
    };
  }

  const def = {
    unitSetup: cfg.unitSetup,
    coverage: cfg.coverage,
    sysex: { manufacturer: [0x42], model: cfg.id, deviceIdDefault: 0 },
    minGap: 10,
    gapAfter: (bytes) => (fn(bytes) === 0x40 ? 150 : 0),
    describe: (raw) => {
      if (!isOwn(raw)) return null;
      const n = NAMES[raw[at]];
      if (!n) return null;
      return [0x11, 0x1c, 0x4c].includes(raw[at]) && raw.length > at + 2 ? `${name} ${n} ${progLabelOf(progNo(raw))}` : `${name} ${n}`;
    },
    identity: (raw) => describeId(raw),
    describeIdentity: (raw) => (describeId(raw) ? `Korg ${name} (OS ${raw[12]}.${String(raw[10]).padStart(2, '0')})` : null),
    recognise: (raw) => isOwn(raw) && TAKES.includes(raw[at]),
    isOwn: (raw) => isOwn(raw),
    isRequest: (raw) => REQUESTS.includes(fn(raw)),
    deviceIds: [deviceId],
    simulate,
    libraryItems,
    rewriteOnSend,
    skipOnSend,
    awaitOnSend,
    objects: [
      {
        key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, autoLoad: true,
        groupInfo: { ...cfg.groupInfo, 'Arpeggio Steps': { note: 'The arpeggio pattern: a step that is on plays, one that is off is a rest. Last Step sets how many play.', steps: { lanes: { '': 'Play' }, end: 'Last Step' } } },
        init, fetch: fetchProgram, params: PROG, name: nameOf, cols: 3, sections,
        multi: {
          page: 'MIDI channels', label: 'Timbres', count: 2, section: (i) => ['t1', 't2'][i], partLabel: (i) => ['Timbre 1', 'Timbre 2'][i],
          columns: [
            { label: 'MIDI channel', params: ['MIDI Ch'] }, // no `role`: timbre 1 has no channel of its own, so no list by channel
            { label: 'Voice Assign', params: ['Voice Assign'] },
            { label: 'Level', params: ['Level'] },
            { label: 'Transpose', params: ['Transpose'] },
          ],
          on: (i, d) => i === 0 || VMODE(d) !== 0,
          note: cfg.multiNote ?? 'Timbre 1 plays on the global MIDI channel (Global page). Timbre 2 plays in LAYER, SPLIT and MULTI; in MULTI on its own channel (GLOBAL: the global channel). Store the program to keep it.',
        },
        emptySection: (section, d) => (section === 't2' ? `Timbre 2 plays in LAYER, SPLIT and MULTI programs; this is ${['SINGLE', 'LAYER', 'SPLIT', 'MULTI'][VMODE(d)]}.` : ''),
        sendParam: (p, v, data, ctx) => paramMessages(p, v, data, ctx),
        note: 'Each change sends that parameter (41), as the panel does. Store writes the program into a memory.',
        sendAll: { label: `Send to ${name}`, title: 'Send the whole program to the edit buffer', build: (data, ctx) => m.program(ctx, data) },
        toSyx: (data, ctx) => m.program(ctx, data),
        fromSyx,
        toCommon: translate.to,
        fromCommon: translate.from,
        setName,
        // the name as one text box (generic/namefield.js): 8 characters, printable ASCII (the OS font 0C00749C has a
        // glyph for each; a '.' or '!' lights the dot of the cell before it); each changed character sent as its 41
        // (ID 0, sub ID 0-7), which the OS takes (checked in its emulator)
        nameField: {
          ...byteName({ at: 0, length: 8 }), chars: charRange(32, 126),
          help: 'Printable ASCII',
          send: (d, ctx, before) => changedAt(d, before, 0, 8).map((i) => m.param(ctx, 0, i, d[i])),
        },
        generator,
        actions: [
          { label: 'Init', title: 'INIT PROGRAM of the OS, into the editor and the edit buffer', run: async (api) => { const d = init(); api.send(m.program(api.ctx, d)); api.setData(d); } },
        ],
        slots: {
          label: 'Programs', banks: cfg.slots?.banks ?? cfg.genres.map((n, g) => [g, `${g + 1} ${n}`]), count: cfg.slots?.count ?? 16,
          slotLabel: (g, i) => progLabelOf(slotNo(g, i)), name: nameOf,
          recall: (g, i, ctx) => recall(ctx, slotNo(g, i)),
          fetch: fetchSlot,
          scanBank: scanPrograms,
          store: (g, i, ctx, data) => [m.program(ctx, data), m.writeProgram(ctx, slotNo(g, i))],
          writable: () => true,
          autoNames: [0],
          note: cfg.slots?.note ?? ((_g, ctx) => `The PROGRAM GENRE dial, with the categories of bank A and bank B. Play sends a program change on the global channel (${(ctx.deviceId & 15) + 1}). Store needs Memory Protect off.`),
        },
      },
      {
        key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GSIZE, autoLoad: true,
        init: cfg.initGlobal, fetch: fetchGlobal, params: GLOB, cols: 3, notLive: true,
        sections: cfg.globalSections ?? [{ key: 'global', label: 'Global' }, { key: 'cc', label: 'CC Map' }],
        ...(cfg.globalNamesFrom ? { namesFrom: cfg.globalNamesFrom } : {}),
        note: cfg.globalNote ?? `Changes stay in the editor until Send: the ${name} writes the global settings into its memory and needs Memory Protect off for it.`,
        sendAll: { label: `Send to ${name}`, title: `Write the global settings${protect ? ' (needs Memory Protect off)' : ''}`, build: (data, ctx) => m.global(ctx, toSend(Uint8Array.from(data), ctx?.deviceId ?? 0)) },
        toSyx: (data, ctx) => m.global(ctx, data),
        fromSyx: globalFromSyx,
      },
    ],
    fullDump: [
      { request: 'Current program', expect: 1, accept: (raw) => fn(raw) === 0x40 },
      // one Branch Library entry for all programs (entry), not one per program
      ...Array.from({ length: COUNT }, (_, n) => ({ label: `Program ${progLabelOf(n)}`, group: 'Programs', entry: 'Programs', bytes: (ctx) => m.oneProgramRequest(ctx, n), expect: 1, seconds: 0.2, accept: (raw) => fn(raw) === 0x4c && progNo(raw) === n })),
      { request: 'Global', expect: 1, accept: (raw) => fn(raw) === 0x51 },
    ],
    requests: [
      { label: 'Current program', bytes: (ctx) => m.programRequest(ctx) },
      { label: 'Global', bytes: (ctx) => m.globalRequest(ctx) },
    ],
  };
  return { def, msg: m, isOwn, fn, progNo, dumpData, paramMessages, simulate };
}

const XL = xlDevice({
  name: 'microKORG XL', deviceId: XL_MODEL, id: XL_ID,
  // identity reply: family 7E 00, member 00 00, the version as OS 1.04 sends it: 04 01 01 00
  family: [0x7e, 0x00], member: [0x00, 0x00], version: [0x04, 0x01, 0x01, 0x00],
  program: PROGRAM, global: GLOBAL, genres: GENRES, initGlobal,
  unitSetup: [
    { name: 'SYS EX', value: 'ENABLE', where: 'Full Edit mode, MIDI FLT page', need: 'everything this editor reads and sends.', required: true },
    { name: 'ROUTING', value: 'not USB only', where: 'Full Edit mode, ROUTING page', need: 'any answer: with USB only the unit ignores its MIDI IN.', required: true, when: 'on the MIDI sockets' },
    { name: 'PROTECT', value: 'OFF', where: 'Full Edit mode, GLOBAL page', need: 'Store, and sending the global settings.' },
  ],
  coverage: 'Edits the microKORG XL programs (both timbres, vocoder, both master effects, arpeggio) and the global settings with the CC map and user scale. Read from and sent to the unit (each change sends one parameter), Store into the 128 programs. Built from its OS 1.04 tables and display texts and checked against its receiver in an emulator of the board; not checked on a unit.',
});
export default XL.def;

export const _test = { isXl: XL.isOwn, fn: XL.fn, progNo: XL.progNo, dumpData: XL.dumpData, DUMPS, TAKES, paramMessages: XL.paramMessages, writeValue, BY_KEY, globalToSend, fxType };
