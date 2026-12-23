// Korg microKorg (2002): MIDI implementation from Korg's microKORG MIDI Implementation (rev 1.4,
// re/microkorg/docs/microKORG_MIDIimp.TXT), checked against its own OS 1.03 run in an emulator
// (tools/korg/microkorg_machine.mjs). See docs/devices/korg-microkorg.md.
//
// The microKorg is an MS2000 in a small case: the same board (H8S), the same SysEx (F0 42 3g 58, the MS2000
// series model byte; identity member 11h) and the same 254-byte program with two timbres or the vocoder. The
// microKorg OS has no parameter change (41) or mode messages (12 / 4E): it ignores them (checked in the
// emulated OS), so a change goes as the whole program into the edit buffer (40). Dumps, write requests and the
// 7-in-8 packing are the MS2000 ones (korg-ms2000.js, reused).
//
// Program (254 bytes): common 0-37 (bytes 14-15 the arpeggio trigger steps, 37 the keyboard octave), timbre 1
// at 38, timbre 2 at 146 (Layer), or the vocoder at 38-179 (Vocoder mode: 8 bands kept as 16 channel pairs,
// the E.F. hold levels at 116-179). Voice Mode 0 Single, 2 Layer, 3 Vocoder (no Split).

import { named, readText, readParam, writeParam } from '../../core/model/memmap.js';
import { pack, unpack, msg, LISTS as MS, osc1Control, osc1Dwgs } from './korg-ms2000.js';
import { ms2000Translator, setMs2000Name } from './korg-ms2000-translate.js';
import { byteName, charRange } from '../generic/namefield.js';

const MODEL = 0x58;
export const PROGRAM_SIZE = 254;
export const GLOBAL_SIZE = 200;
export { pack, unpack, msg };

const isKorg58 = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x42 && (raw[2] & 0xf0) === 0x30 && raw[3] === MODEL;
const fn = (raw) => (isKorg58(raw) ? raw[4] : -1);
const DUMPS = { 0x40: PROGRAM_SIZE, 0x4c: PROGRAM_SIZE * 128, 0x51: GLOBAL_SIZE, 0x50: PROGRAM_SIZE * 128 + GLOBAL_SIZE };
const dumpData = (raw) => unpack(raw.slice(5, -1));
// the functions the microKorg takes (2-5 of the MIDI implementation) and answers
const TAKES = [0x10, 0x1c, 0x0e, 0x0f, 0x40, 0x4c, 0x51, 0x50, 0x11];
const NAMES = {
  0x10: 'current program request', 0x1c: 'all programs request', 0x0e: 'global request', 0x0f: 'all data request',
  0x11: 'program write request', 0x40: 'current program dump', 0x4c: 'all programs dump', 0x51: 'global dump',
  0x50: 'all data dump', 0x21: 'write completed', 0x22: 'write error', 0x23: 'data load completed', 0x24: 'data load error',
  0x26: 'data format error',
};
function describe(raw) {
  if (!isKorg58(raw)) return null;
  const n = NAMES[raw[4]];
  return n ? `microKorg ${n}` : null;
}

// ------------------------------------------------------------------ programs: A.11-b.88
// The PROGRAM SELECT knob picks one of 8 genre banks, the BANK switch side A or b, the keys 1-8 the program:
// A.11-A.88 are programs 0-63, b.11-b.88 64-127 (the program change map and the MIDI implementation, T-8).
export const GENRES = ['TRANCE', 'TECHNO/HOUSE', 'ELECTRONICA', 'D’n’B/BREAKS', 'HIPHOP/VINTAGE', 'RETRO', 'S.E./HIT', 'VOCODER'];
export const progLabel = (n) => `${n < 64 ? 'A' : 'b'}.${((n >> 3) & 7) + 1}${(n & 7) + 1}`;
/** Genre bank g (0-7), slot i (0-15: A side 0-7, b side 8-15) -> program 0-127. */
export const progOf = (g, i) => (i < 8 ? 0 : 64) + g * 8 + (i & 7);

// ------------------------------------------------------------------ value texts
// The microKorg shows values on a 3-digit LED display: 3 characters and decimal points (its texts kept in the OS
// 1.03 at 2EC1F-2EF9B). Every text here is what the display shows for that value, read from the characters the
// OS converts for the display when the value's knob is touched on its EDIT SELECT page (the panel sweep in the
// emulated OS, tools/korg/microkorg_panel.mjs, re/microkorg/work/panel_texts.json; tests/korg-microkorg.test.js
// compares every value). The display right-aligns numbers in 3 cells ("- 8", " 64"); the editor leaves the blank
// cells out ("-8", "64", "R.1"), except in a note length, where the blank stands for the slash ("1. 8" = 1/8).
const num = (v) => String(v);
const pan = (v) => (v < 0 ? `L.${-v}` : v > 0 ? `R.${v}` : 'cnt');
const cc = (i) => `C.${String(i).padStart(2, '0')}`;
// SWING -100 shows as "-100" with the minus and the 1 in the first cell (the OS glyph & : segments b, c, g)
const SWING = num;
const L = {
  assign: named(['Mon', 'PLy', 'uni']),
  trigger: named(['SGL', 'MLt']),
  osc1Wave: named(['SAw', 'Squ', 'tri', 'Sin', 'Vox', 'dig', 'Nos', 'Aud']),
  osc2Wave: named(['SAw', 'Squ', 'tri']),
  osc2Mod: named(['oFF', 'rng', 'Syc', 'r-S']),
  filterType: named(['24.L', '12.L', 'BPF', 'HPF']),
  offOn: named(['oFF', 'on']),
  lfo1Wave: named(['SAw', 'Sq.1', 'tri', 'S-H']),
  lfo2Wave: named(['SAw', 'Sq.2', 'Sin', 'S-H']),
  keySync: named(['oFF', 'tiM', 'Voc']),
  source: named(['F.EG', 'A.EG', 'LF.1', 'LF.2', 'VEL', 'trC', 'bnd', 'Mod']),
  dest: named(['Ptc', '2.tn', '1.Ct', 'Nos', 'Cut', 'AMP', 'PAn', 'LF.2']),
  vocSource: [[1, 'A.EG'], [2, 'LF.1'], [3, 'LF.2'], [4, 'VEL'], [5, 'trC'], [6, 'bnd'], [7, 'Mod']],
  modType: named(['Flg', 'EnS', 'PhS']),
  delayType: named(['Str', 'CrS', 'L-r']),
  arpType: named(['uP', 'dwn', 'At.1', 'At.2', 'rdM', 'trg']),
  arpTarget: named(['bth', 't-1', 't-2']),
  arpRes: named(['1.24', '1.16', '1.12', '1. 8', '1. 6', '1. 4']),
  arpRange: named(['1', '2', '3', '4']),
  // note lengths as the display shows them (1.32 = 1/32)
  delayNote: named(['1.32', '1.24', '1.16', '1.12', '3.32', '1. 8', '1. 6', '3.16', '1. 4', '1. 3', '3. 8', '1. 2', '2. 3', '3. 4', '1. 1']),
  lfoNote: named(['1. 1', '3. 4', '2. 3', '1. 2', '3. 8', '1. 3', '1. 4', '3.16', '1. 6', '1. 8', '3.32', '1.12', '1.16', '1.24', '1.32']),
  // EQ frequencies: kHz (HI EQ), Hz (LOW EQ, the last 1.00 kHz)
  hiFreq: named(['1.00', '1.25', '1.50', '1.75', '2.00', '2.25', '2.50', '2.75', '3.00', '3.25', '3.50', '3.75', '4.00', '4.25', '4.50', '4.75', '5.00',
    '5.25', '5.50', '5.75', '6.00', '7.00', '8.00', '9.00', '10.0', '11.0', '12.0', '14.0', '16.0', '18.0']),
  lowFreq: named(['40', '50', '60', '80', '100', '120', '140', '160', '180', '200', '220', '240', '260', '280', '300', '320', '340', '360', '380', '400',
    '420', '440', '460', '480', '500', '600', '700', '800', '900', '1.00']),
  formant: [[0, '0'], [1, '1'], [2, '2'], [3, '-1'], [4, '-2']],
  synthVoc: [[0, 'Syt'], [1, 'Vcd']],
  singleLayer: [[0, 'SGL'], [1, 'LAy']],
  channel: [[-1, 'GLB'], ...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)])],
  dwgs: named(Array.from({ length: 64 }, (_, i) => String(i + 1))),
  // not on the microKorg panel (the MS2000 texts, for the bytes the MIDI implementation calls fixed)
  priority: MS.priority,
  ampSw: MS.ampSw,
  scaleType: MS.scaleType,
  scaleKey: MS.scaleKey,
};
export const LISTS = L;

// ------------------------------------------------------------------ program parameters
const P = (offset, label, extra = {}) => ({ offset, label, ...extra });
const U7 = { min: 0, max: 127 };
const C63 = { bias: 64, min: -63, max: 63, format: num };
const bit = (shift, extra = {}) => ({ shift, bits: 1, options: L.offOn, ...extra });
const VMODE = (d) => (d[16] >> 4) & 3;
// a byte the microKorg has no page for: the MIDI implementation gives the value its programs hold
const FIXED = (what) => ({ readOnly: true, group: 'Not on the panel', help: `No page on the microKorg: ${what}.` });
// (the microKorg sets the fixed bytes itself when a program goes into its edit buffer: unitLoad below)

// Voice Mode (byte 16 b4-5: 0 Single, 2 Layer, 3 Vocoder) is two knobs on the VOICE page: SYNTH/VOCODER (Syt /
// Vcd) and SINGLE/LAYER (SGL / LAy, synth only). The OS keeps a synth and a vocoder buffer and turns between them
// (back to Syt it takes the Single / Layer it had); across Vocoder the bytes from 38 on change meaning, so the
// editor swaps in its own copy of the other kind (else the INIT PROGRAM timbres or the INIT vocoder).
const keep = { synth: null, voc: null, layer: false };
function setVoiceMode(d, v) {
  const old = VMODE(d);
  if ((old === 3) !== (v === 3)) {
    if (old === 3) { keep.voc = d.slice(38, VOC_END); d.set(keep.synth || INIT_SYNTH.slice(38, 254), 38); } else { keep.synth = d.slice(38, 254); keep.layer = old === 2; d.set(keep.voc || VOC_INIT, 38); d.fill(0, VOC_END, 254); }
  }
  d[16] = (d[16] & 0xcf) | ((v & 3) << 4);
}

// keys as the MS2000 editor names them (c<41 ID>, t<n>_<Table 10 offset>, v<Table 11 offset>), so the shared
// translator reads both; the microKorg has no parameter IDs of its own
const COMMON = [
  P(16, 'Synth/Vocoder', { shift: 4, bits: 2, options: L.synthVoc, key: 'c10', group: 'Voice', relayout: true, get: (d) => (VMODE(d) === 3 ? 1 : 0), set: (d, v) => setVoiceMode(d, v ? 3 : keep.layer ? 2 : 0), help: 'VOICE page knob 1. Changing it replaces the sound settings (a synth program and a vocoder program use them differently).' }),
  P(16, 'Single/Layer', { shift: 4, bits: 2, options: L.singleLayer, key: 'cLayer', group: 'Voice', relayout: true, get: (d) => (VMODE(d) === 2 ? 1 : 0), set: (d, v) => { if (VMODE(d) !== 3) d[16] = (d[16] & 0xcf) | (v ? 0x20 : 0); }, dynamic: (d) => ({ hidden: VMODE(d) === 3 }), help: 'VOICE page knob 2 (synth programs): LAy plays timbre 1 and timbre 2 together.' }),
  P(37, 'KBD Octave', { signed: true, bits: 8, min: -3, max: 3, format: num, key: 'cOct', group: 'Voice', help: 'The OCTAVE SHIFT keys (their LEDs show it, no display text; stored with the program).' }),
  P(22, 'Type', { options: L.delayType, key: 'c15', group: 'Delay FX' }),
  P(19, 'Tempo Sync', bit(7, { key: 'c29', group: 'Delay FX' })),
  P(19, 'Sync Note', { shift: 0, bits: 4, options: L.delayNote, key: 'c2a', group: 'Delay FX', help: 'The delay time as a note length when Tempo Sync is on.' }),
  P(20, 'Delay Time', { ...U7, key: 'c16', group: 'Delay FX' }),
  P(21, 'Depth', { ...U7, key: 'c17', group: 'Delay FX' }),
  P(25, 'Type', { options: L.modType, key: 'c18', group: 'Mod FX' }),
  P(23, 'LFO Speed', { ...U7, key: 'c19', group: 'Mod FX' }),
  P(24, 'Depth', { ...U7, key: 'c1a', group: 'Mod FX' }),
  P(26, 'Hi EQ Freq', { options: L.hiFreq, key: 'c25', group: 'EQ', help: 'kHz.' }),
  P(27, 'Hi EQ Gain', { bias: 64, min: -12, max: 12, format: num, key: 'c26', group: 'EQ' }),
  P(28, 'Low EQ Freq', { options: L.lowFreq, key: 'c27', group: 'EQ', help: 'Hz (1.00: 1 kHz).' }),
  P(29, 'Low EQ Gain', { bias: 64, min: -12, max: 12, format: num, key: 'c28', group: 'EQ' }),
  P(32, 'Arpeggio', bit(7, { key: 'c1b', group: 'Arpeggio', help: 'The ARPEGGIATOR ON/OFF key (its LED, no display text).' })),
  P(30, 'Tempo', { size: 2, min: 20, max: 300, key: 'c1f', group: 'Arpeggio', help: 'Also the tempo of the synced LFOs and delay.' }),
  P(35, 'Resolution', { options: L.arpRes, key: 'c23', group: 'Arpeggio' }),
  P(34, 'Gate', { min: 0, max: 100, key: 'c20', group: 'Arpeggio', help: 'Percent of the step.' }),
  P(33, 'Type', { shift: 0, bits: 4, options: L.arpType, key: 'c1c', group: 'Arpeggio' }),
  P(33, 'Range', { shift: 4, bits: 4, options: L.arpRange, key: 'c1d', group: 'Arpeggio', help: 'Octaves.' }),
  P(32, 'Latch', bit(6, { key: 'c1e', group: 'Arpeggio' })),
  P(36, 'Swing', { signed: true, bits: 8, min: -100, max: 100, format: SWING, key: 'c24', group: 'Arpeggio', help: 'Percent.' }),
  P(32, 'Key Sync', bit(0, { key: 'c22', group: 'Arpeggio' })),
  P(14, 'Last Step', { shift: 0, bits: 3, options: named(['1', '2', '3', '4', '5', '6', '7', '8']), key: 'cLast', group: 'Arpeggio', help: 'The steps of the arpeggio pattern played (the steps below).' }),
  P(32, 'Target', { shift: 4, bits: 2, options: L.arpTarget, key: 'c21', group: 'Arpeggio' }),
  // the 8 program keys switch the arpeggio steps in ARPEG. A / B (their LEDs show them, no display text); 0 plays
  ...Array.from({ length: 8 }, (_, i) => P(15, `Step ${i + 1}`, { shift: i, bits: 1, options: [[0, 'on'], [1, 'oFF']], key: `cStep${i + 1}`, group: 'Arpeggio Steps', arpStep: i })),
  P(16, 'Timbre Voices', { shift: 6, bits: 2, options: [[0, '1+3'], [1, '2+2'], [2, '3+1'], [3, '3']], key: 'c12', ...FIXED('the microKorg sets it in Layer from the two Assign modes (timbre 1 Mono, timbre 2 Poly 1+3; Poly and Mono 3+1; else 2+2)') }),
  P(17, 'Scale', { shift: 0, bits: 4, options: L.scaleType, key: 'c13', ...FIXED('the microKorg sets it to Equal Temp') }),
  P(17, 'Scale Key', { shift: 4, bits: 4, options: L.scaleKey, key: 'c14', ...FIXED('the microKorg sets it to C') }),
].map((p) => ({ ...p, section: 'common' }));

/** One synth timbre (Table 2) at 38 or 146. */
function timbre(t) {
  const base = t ? 146 : 38;
  const sec = `t${t + 1}`;
  const T = (o, label, id, extra = {}) => P(base + o, label, { key: `t${t + 1}_${id.toString(16)}`, section: sec, ...extra });
  const patch = (n) => [
    T(44 + n * 2, 'Source', 0x32 + n * 3, { shift: 0, bits: 4, options: L.source, group: `Patch ${n + 1}`, patchSlot: n }),
    T(44 + n * 2, 'Dest', 0x33 + n * 3, { shift: 4, bits: 4, options: L.dest, group: `Patch ${n + 1}`, patchSlot: n }),
    T(45 + n * 2, 'Intensity', 0x34 + n * 3, { ...C63, group: `Patch ${n + 1}`, patchSlot: n }),
  ];
  const list = [
    T(1, 'Assign', 0x00, { shift: 6, bits: 2, options: L.assign, group: 'Voice' }),
    T(1, 'Trigger', 0x01, { shift: 3, bits: 1, options: L.trigger, group: 'Voice', help: 'Mono and Unison only.' }),
    T(2, 'Detune', 0x02, { min: 0, max: 99, group: 'Voice', help: 'Unison Detune in cents (Unison only).' }),
    T(0, 'MIDI Ch', 0x03, { signed: true, bits: 8, min: -1, max: 15, options: L.channel, ...FIXED('the microKorg sets it to GLB (the global channel)') }),
    T(5, 'Transpose', 0x04, { bias: 64, min: -24, max: 24, format: num, group: 'Pitch' }),
    T(3, 'Tune', 0x05, { bias: 64, min: -50, max: 50, format: num, group: 'Pitch' }),
    T(15, 'Portamento', 0x07, { shift: 0, bits: 7, ...U7, group: 'Pitch' }),
    T(4, 'Bend Range', 0x08, { bias: 64, min: -12, max: 12, format: num, group: 'Pitch' }),
    T(6, 'Vibrato Int', 0x06, { ...C63, group: 'Pitch' }),
    T(7, 'Wave', 0x09, { options: L.osc1Wave, group: 'OSC 1', relayout: true }),
    // what Control 1 / 2 do with each wave, the DWGS list with dig only (as on the MS2000: korg-ms2000.js osc1Control)
    T(8, 'Control 1', 0x0a, { ...U7, group: 'OSC 1', dynamic: (d) => osc1Control(1, d[base + 7]) }),
    T(9, 'Control 2', 0x0b, { ...U7, group: 'OSC 1', dynamic: (d) => osc1Control(2, d[base + 7]) }),
    T(10, 'DWGS', 0x0c, { options: L.dwgs, group: 'OSC 1', help: 'The DWGS wave (CONTROL 2 with Wave dig).', dynamic: (d) => osc1Dwgs(d[base + 7]) }),
    T(12, 'Wave', 0x0d, { shift: 0, bits: 2, options: L.osc2Wave, group: 'OSC 2' }),
    T(12, 'OSC Mod', 0x0e, { shift: 4, bits: 2, options: L.osc2Mod, group: 'OSC 2', help: 'oFF, rng (ring), Syc (sync), r-S (ring and sync).' }),
    T(13, 'Semitone', 0x0f, { bias: 64, min: -24, max: 24, format: num, group: 'OSC 2' }),
    T(14, 'Tune', 0x10, { ...C63, group: 'OSC 2' }),
    T(16, 'OSC 1 Level', 0x11, { ...U7, group: 'Mixer' }),
    T(17, 'OSC 2 Level', 0x12, { ...U7, group: 'Mixer' }),
    T(18, 'Noise Level', 0x13, { ...U7, group: 'Mixer' }),
    T(19, 'Type', 0x14, { options: L.filterType, group: 'Filter' }),
    T(20, 'Cutoff', 0x15, { ...U7, group: 'Filter' }),
    T(21, 'Resonance', 0x16, { ...U7, group: 'Filter' }),
    T(22, 'EG Int', 0x17, { ...C63, group: 'Filter', help: 'FILTER EG INT.' }),
    T(24, 'Key Track', 0x18, { ...C63, group: 'Filter' }),
    T(30, 'Attack', 0x1e, { ...U7, group: 'Filter EG' }),
    T(31, 'Decay', 0x1f, { ...U7, group: 'Filter EG' }),
    T(32, 'Sustain', 0x20, { ...U7, group: 'Filter EG' }),
    T(33, 'Release', 0x21, { ...U7, group: 'Filter EG' }),
    T(1, 'EG Reset', 0x7c, bit(4, { group: 'Filter EG' })),
    T(25, 'Level', 0x19, { ...U7, group: 'Amp' }),
    T(26, 'Panpot', 0x1a, { bias: 64, min: -63, max: 63, format: pan, group: 'Amp' }),
    T(27, 'Distortion', 0x1c, bit(0, { group: 'Amp' })),
    T(29, 'KBD Track', 0x1d, { ...C63, group: 'Amp' }),
    T(34, 'Attack', 0x23, { ...U7, group: 'Amp EG' }),
    T(35, 'Decay', 0x24, { ...U7, group: 'Amp EG' }),
    T(36, 'Sustain', 0x25, { ...U7, group: 'Amp EG' }),
    T(37, 'Release', 0x26, { ...U7, group: 'Amp EG' }),
    T(1, 'EG Reset', 0x7d, bit(5, { group: 'Amp EG' })),
    T(38, 'Wave', 0x28, { shift: 0, bits: 2, options: L.lfo1Wave, group: 'LFO 1' }),
    T(38, 'Key Sync', 0x2c, { shift: 4, bits: 2, options: L.keySync, group: 'LFO 1' }),
    T(40, 'Tempo Sync', 0x2b, bit(7, { group: 'LFO 1' })),
    T(39, 'Frequency', 0x29, { ...U7, group: 'LFO 1' }),
    T(40, 'Sync Note', 0x2a, { shift: 0, bits: 5, options: L.lfoNote, group: 'LFO 1', help: 'The LFO speed as a note length when Tempo Sync is on.' }),
    T(41, 'Wave', 0x2d, { shift: 0, bits: 2, options: L.lfo2Wave, group: 'LFO 2' }),
    T(41, 'Key Sync', 0x31, { shift: 4, bits: 2, options: L.keySync, group: 'LFO 2' }),
    T(43, 'Tempo Sync', 0x30, bit(7, { group: 'LFO 2' })),
    T(42, 'Frequency', 0x2e, { ...U7, group: 'LFO 2' }),
    T(43, 'Sync Note', 0x2f, { shift: 0, bits: 5, options: L.lfoNote, group: 'LFO 2', help: 'The LFO speed as a note length when Tempo Sync is on.' }),
    ...[0, 1, 2, 3].flatMap(patch),
    T(1, 'Priority', 0x3e, { shift: 0, bits: 2, options: L.priority, ...FIXED('the microKorg sets it to Last') }),
    T(23, 'Filter Vel Sense', 0x22, { ...C63, ...FIXED('the microKorg sets it to 0') }),
    T(28, 'Amp Vel Sense', 0x27, { ...C63, ...FIXED('the microKorg sets it to 0') }),
    T(27, 'Amp Sw', 0x1b, { shift: 6, bits: 1, options: L.ampSw, ...FIXED('the microKorg sets it to EG 2') }),
  ];
  return list.map((p) => ({ ...p, timbre: t }));
}

/** The vocoder (Table 3 at 38). */
function vocoder() {
  const V = (o, label, id, extra = {}) => P(38 + o, label, { key: `v${id.toString(16)}`, section: 'voc', vocoder: true, ...extra });
  // CH LEVEL / CH PAN: 8 bands, each kept in two channel bytes ([0] = [1] = BAND 1 ...): a band writes both
  const band = (o, i, label, extra) => V(o + i * 2, `${label} ${i + 1}`, (o === 46 ? 0x50 : 0x60) + i * 2, {
    ...extra, group: o === 46 ? 'CH Level' : 'CH Pan', vocBand: i, band: o === 46 ? 'level' : 'pan',
    set: (d, v) => { const x = extra.bias ? v + extra.bias : v; d[38 + o + i * 2] = x; d[38 + o + i * 2 + 1] = x; },
  });
  return [
    V(1, 'Assign', 0x00, { shift: 6, bits: 2, options: L.assign, group: 'Voice' }),
    V(1, 'Trigger', 0x01, { shift: 3, bits: 1, options: L.trigger, group: 'Voice', help: 'Mono and Unison only.' }),
    V(2, 'Detune', 0x02, { min: 0, max: 99, group: 'Voice', help: 'Unison Detune in cents (Unison only).' }),
    V(0, 'MIDI Ch', 0x03, { signed: true, bits: 8, min: -1, max: 15, options: L.channel, ...FIXED('the microKorg sets it to GLB (the global channel)') }),
    V(5, 'Transpose', 0x08, { bias: 64, min: -24, max: 24, format: num, group: 'Pitch' }),
    V(3, 'Tune', 0x09, { bias: 64, min: -50, max: 50, format: num, group: 'Pitch' }),
    V(14, 'Portamento', 0x0b, { shift: 0, bits: 7, ...U7, group: 'Pitch' }),
    V(4, 'Bend Range', 0x0c, { bias: 64, min: -12, max: 12, format: num, group: 'Pitch' }),
    V(6, 'Vibrato Int', 0x0a, { ...C63, group: 'Pitch' }),
    V(7, 'Wave', 0x10, { options: L.osc1Wave, group: 'OSC 1', relayout: true }),
    V(8, 'Control 1', 0x11, { ...U7, group: 'OSC 1', dynamic: (d) => osc1Control(1, d[38 + 7], { vocoder: true }) }),
    V(9, 'Control 2', 0x12, { ...U7, group: 'OSC 1', dynamic: (d) => osc1Control(2, d[38 + 7], { vocoder: true }) }),
    V(10, 'DWGS', 0x13, { options: L.dwgs, group: 'OSC 1', help: 'The DWGS wave (CONTROL 2 with Wave dig).', dynamic: (d) => osc1Dwgs(d[38 + 7]) }),
    V(12, 'HPF Gate', 0x1e, { shift: 0, bits: 1, options: named(['DiS', 'EnA']), group: 'Audio In 1' }),
    V(18, 'HPF Level', 0x1b, { ...U7, group: 'Audio In 1' }),
    V(19, 'Gate Sense', 0x1c, { ...U7, group: 'Audio In 1' }),
    V(20, 'Threshold', 0x1d, { ...U7, group: 'Audio In 1' }),
    V(15, 'OSC 1 Level', 0x18, { ...U7, group: 'Mixer' }),
    V(16, 'Inst Level', 0x19, { ...U7, group: 'Mixer', help: 'The level of AUDIO IN 1 as a carrier.' }),
    V(17, 'Noise Level', 0x1a, { ...U7, group: 'Mixer' }),
    V(21, 'Formant Shift', 0x20, { options: L.formant, group: 'Filter' }),
    V(22, 'Cutoff', 0x21, { ...C63, group: 'Filter' }),
    V(23, 'Resonance', 0x22, { ...U7, group: 'Filter' }),
    V(26, 'E.F.Sense', 0x25, { min: 0, max: 127, format: (v) => (v === 127 ? 'Hld' : String(v)), group: 'Filter', help: 'Hld (127): the envelope follower holds the levels below.' }),
    V(24, 'Source', 0x23, { options: L.vocSource, group: 'FC Mod', help: 'The microKorg makes source 0 (MS2000 EG 1, none here) the amp EG.' }),
    V(25, 'Intensity', 0x24, { ...C63, group: 'FC Mod' }),
    V(27, 'Level', 0x28, { ...U7, group: 'Amp' }),
    V(28, 'Direct Level', 0x29, { ...U7, group: 'Amp' }),
    V(29, 'Distortion', 0x2a, bit(0, { group: 'Amp' })),
    V(31, 'KBD Track', 0x2c, { ...C63, group: 'Amp' }),
    V(36, 'Attack', 0x30, { ...U7, group: 'Amp EG' }),
    V(37, 'Decay', 0x31, { ...U7, group: 'Amp EG' }),
    V(38, 'Sustain', 0x32, { ...U7, group: 'Amp EG' }),
    V(39, 'Release', 0x33, { ...U7, group: 'Amp EG' }),
    V(1, 'EG Reset', 0x07, bit(5, { group: 'Amp EG' })),
    V(40, 'Wave', 0x38, { shift: 0, bits: 2, options: L.lfo1Wave, group: 'LFO 1' }),
    V(40, 'Key Sync', 0x3c, { shift: 4, bits: 2, options: L.keySync, group: 'LFO 1' }),
    V(42, 'Tempo Sync', 0x3b, bit(7, { group: 'LFO 1' })),
    V(41, 'Frequency', 0x39, { ...U7, group: 'LFO 1' }),
    V(42, 'Sync Note', 0x3a, { shift: 0, bits: 5, options: L.lfoNote, group: 'LFO 1' }),
    V(43, 'Wave', 0x40, { shift: 0, bits: 2, options: L.lfo2Wave, group: 'LFO 2' }),
    V(43, 'Key Sync', 0x44, { shift: 4, bits: 2, options: L.keySync, group: 'LFO 2' }),
    V(45, 'Tempo Sync', 0x43, bit(7, { group: 'LFO 2' })),
    V(44, 'Frequency', 0x41, { ...U7, group: 'LFO 2' }),
    V(45, 'Sync Note', 0x42, { shift: 0, bits: 5, options: L.lfoNote, group: 'LFO 2' }),
    ...Array.from({ length: 8 }, (_, i) => band(46, i, 'Band', U7)),
    ...Array.from({ length: 8 }, (_, i) => band(62, i, 'Band', { bias: 64, min: -63, max: 63, format: pan })),
    // E.F. hold levels (Table 4): what the envelope follower held for each channel, used with E.F.Sense Hld
    ...Array.from({ length: 16 }, (_, i) => V(78 + i * 4, `Hold Level CH ${i + 1}`, 0x70 + i, { size: 4, min: 0, max: 0x7fffff00, control: 'number', group: 'E.F. Hold Levels', help: 'The level the envelope follower held for this channel (written by the microKorg when E.F.Sense is Hld; 4 bytes, 0 to 7FFFFF00h).' })),
    V(1, 'Priority', 0x04, { shift: 0, bits: 2, options: L.priority, ...FIXED('the microKorg sets it to Last') }),
    V(1, 'EG 1 Reset', 0x06, bit(4, FIXED('the microKorg sets it to Off'))),
    V(30, 'Vel Sense', 0x2b, { ...C63, ...FIXED('the microKorg sets it to 0') }),
    V(32, 'EG 1 Attack', 0x34, { ...U7, ...FIXED('the microKorg sets it to 0') }),
    V(33, 'EG 1 Decay', 0x35, { ...U7, ...FIXED('the microKorg sets it to 0') }),
    V(34, 'EG 1 Sustain', 0x36, { ...U7, ...FIXED('the microKorg sets it to 127') }),
    V(35, 'EG 1 Release', 0x37, { ...U7, ...FIXED('the microKorg sets it to 0') }),
  ];
}

const usedIn = (p, mode) => (p.vocoder ? mode === 3 : p.timbre === 1 ? mode === 2 : p.timbre === 0 ? mode !== 3 : true);
function finish(list) {
  return list.map((p) => {
    const q = { group: 'Other', sendKey: 'program', ...p };
    if (q.section !== 'common') { const own = p.dynamic; q.dynamic = (d, ctx) => ({ ...(own ? own(d, ctx) : {}), hidden: !usedIn(q, VMODE(d)) }); }
    return q;
  });
}
export const PROGRAM = finish([...COMMON, ...timbre(0), ...timbre(1), ...vocoder()]);

// ------------------------------------------------------------------ init program and vocoder data
// INIT PROGRAM (SHIFT + 3, then 3) as the OS 1.03 makes it, read back with 10 (tools/korg/microkorg_panel.mjs
// init, re/microkorg/work/init_program.json): on a synth program a Single program (a blank name, the timbres with
// the MS2000 motion sequence defaults still in the unused bytes +52-107), on a vocoder program the INIT vocoder.
const INIT_SYNTH = Uint8Array.from([
  32, 32, 32, 32, 32, 32, 32, 32, 32, 32, 32, 32, 0, 0, 7, 0, 64, 0, 60, 5, 40, 0, 0, 20, 0, 0, 20, 64, 15, 64, 0, 120, 0, 0, 80, 1, 0, 0, 255, 112,
  10, 64, 66, 64, 69, 0, 0, 0, 0, 0, 0, 64, 64, 0, 127, 0, 0, 1, 127, 20, 64, 64, 64, 127, 64, 0, 64, 64, 0, 64, 127, 0, 0, 64, 127, 0, 2, 10, 3, 2,
  70, 12, 2, 64, 3, 64, 66, 64, 67, 64, 67, 241, 1, 1, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 0, 1, 64, 64, 64, 64, 64, 64, 64, 64,
  64, 64, 64, 64, 64, 64, 64, 64, 0, 1, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 255, 112, 10, 64, 66, 64, 69, 0, 0, 0, 0, 0, 0, 64,
  64, 0, 127, 0, 0, 1, 127, 20, 64, 64, 64, 127, 64, 0, 64, 64, 0, 64, 127, 0, 0, 64, 127, 0, 2, 10, 3, 2, 70, 12, 2, 64, 3, 64, 66, 64, 67, 64, 67, 241,
  1, 1, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 0, 1, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 0, 1, 64, 64,
  64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64,
]);
// The INIT vocoder (bytes 38-179; 180-253 zero): also the vocoder data the editor swaps in the first time a
// program goes to Vocoder. The vocoder data ends at 179, not at 141 as Table 1 of the MIDI implementation has it:
// its own Table 3 puts the 16 E.F. hold levels at +78-141 (116-179), and the OS 1.03 reads 116-179 for the DSP
// (18ED6, registers 40h-4Fh) when it takes a vocoder program; 180-253 are unused (tools/korg/microkorg_unused.mjs).
export const VOC_END = 180;
export const VOC_INIT = Uint8Array.from([
  255, 96, 10, 64, 66, 64, 69, 0, 0, 0, 0, 0, 0, 0, 0, 127, 0, 0, 0, 100, 0, 0, 64, 20, 2, 64, 30, 127, 0, 0, 64, 64, 0, 0, 127, 0, 0, 64, 127, 0,
  2, 10, 3, 2, 70, 12, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
]);
export function initProgram(vocoder = false) {
  const d = Uint8Array.from(INIT_SYNTH);
  if (vocoder) { d[16] = 0x70; d.set(VOC_INIT, 38); d.fill(0, VOC_END); }
  return d;
}

// ------------------------------------------------------------------ what the unit rewrites itself
// A program that goes into the edit buffer (a 40, or a program change from memory) is set to what the microKorg
// can play (found running the OS 1.03: tools/korg/microkorg_rules.mjs, re/microkorg/work/load_rules.json); the
// user memory keeps a 4C / 50 as sent, an 11 writes the edit buffer as it is then.
export function unitLoad(d) {
  d[17] = 0; // Scale: Equal Temp, key C
  if (VMODE(d) === 1) d[16] &= 0xcf; // the MS2000 Split: Single
  if (VMODE(d) === 3) {
    d[38] = 0xff; // MIDI channel: GLB
    d[39] &= 0xec; // key priority Last, EG 1 reset off
    if (d[62] === 0) d[62] = 1; // Fc mod source "---" -> the amp EG
    d[68] = 64; // velocity sense 0
    d.set([0, 0, 127, 0], 70); // EG 1: attack 0, decay 0, sustain 127, release 0
    for (let i = 0; i < 8; i++) { d[85 + i * 2] = d[84 + i * 2]; d[101 + i * 2] = d[100 + i * 2]; } // the 8 bands: CH [2n + 1] = [2n]
    return d;
  }
  for (const b of [38, 146]) { // both timbres, Single too
    d[b] = 0xff; // timbre MIDI channel: GLB
    d[b + 1] &= 0xfc; // key priority: Last
    d[b + 23] = 64; // filter velocity sense 0
    d[b + 27] &= 0xbf; // Amp Sw: EG 2
    d[b + 28] = 64; // amp velocity sense 0
  }
  // Layer: the four voices shared by the two Assign modes (16 b6-7 as the MS2000 Timbre Voice): timbre 1 Mono and
  // timbre 2 Poly 1+3, Poly and Mono 3+1, else 2+2
  if (VMODE(d) === 2) { const a1 = d[39] >> 6, a2 = d[147] >> 6; d[16] = (d[16] & 0x3f) | ((a1 === 0 && a2 === 1 ? 0 : a1 === 1 && a2 === 0 ? 2 : 1) << 6); }
  return d;
}

// A program write (11) stores the edit buffer as it is, except the unused MS2000 motion sequence step bytes of a
// synth program (each timbre +56-71, +74-89, +92-107): the OS 1.03 write code still clamps them to the range of
// their lane knob byte (+54, +72, +90: 1 Pitch -24..24, 2 Step Length -6..6, else -63..63; stored + 64, the byte
// read as signed after taking 64 off), as the MS2000 does (found running the OS: tools/korg/microkorg_write_rules.mjs).
// The microKorg plays none of these bytes; the simulator stores programs this way.
export function unitWrite(d) {
  if (VMODE(d) === 3) return d;
  for (const b of [38, 146]) {
    for (let lane = 0; lane < 3; lane++) {
      const knob = d[b + 54 + lane * 18];
      const [lo, hi] = knob === 1 ? [-24, 24] : knob === 2 ? [-6, 6] : [-63, 63];
      for (let i = 0; i < 16; i++) {
        const o = b + 56 + lane * 18 + i;
        const v = ((d[o] - 64) << 24) >> 24;
        d[o] = Math.max(lo, Math.min(hi, v)) + 64;
      }
    }
  }
  return d;
}

// ------------------------------------------------------------------ sending
// No parameter change message: each change sends the whole program into the edit buffer (40, 297 bytes, about
// 0.1 s on DIN); all parameters share one send key, so a knob drag sends only the latest program. The editor
// applies what the unit rewrites (unitLoad) before it sends, so it holds what the edit buffer holds.
const nameOf = (d) => readText(d, 0, 12, (b) => (b < 32 || b > 126 ? 32 : b));
const pc = (ctx, n) => [0xc0 | ((ctx?.deviceId ?? 0) & 15), n & 0x7f];

const REPLY_BYTES = { 0x40: 300, 0x51: 240, 0x4c: 37200, 0x50: 37400 };
async function ask(api, bytes, want) {
  const c = api.g.client;
  const timeout = (c.s?.timeout ?? 2500) + ((REPLY_BYTES[want] ?? 200) / (c.s?.replyBps || c.s?.bytesPerSecond || 2900)) * 1000 + 1000;
  const reply = await c.request(Uint8Array.from(bytes), { match: (_m, r) => [want, 0x24, 0x26].includes(fn(r)), timeout });
  const r = reply.raw ?? reply;
  if (fn(r) !== want) throw new Error(fn(r) === 0x24 ? 'The microKorg refused the request.' : 'The microKorg did not understand the request.');
  return r;
}
let busy = Promise.resolve();
const serial = (f) => (...args) => { const run = busy.then(() => f(...args)); busy = run.catch(() => {}); return run; };

const fetchProgram = serial(async (api) => dumpData(await ask(api, msg.programRequest(api.ctx), 0x40)).slice(0, PROGRAM_SIZE));
// all 128 names from one 4C dump (about 12 s at MIDI speed); kept a minute, so the 8 genre banks share it
const scan = { at: 0, data: null };
const allPrograms = async (api) => {
  if (scan.data && Date.now() - scan.at < 60000) return scan.data;
  const d = dumpData(await ask(api, msg.allProgramsRequest(api.ctx), 0x4c));
  Object.assign(scan, { at: Date.now(), data: d });
  return d;
};
const scanPrograms = serial(async (api, g, onName) => {
  const d = await allPrograms(api);
  for (let i = 0; i < 16; i++) { const n = progOf(g, i); if ((n + 1) * PROGRAM_SIZE <= d.length) onName(i, nameOf(d.slice(n * PROGRAM_SIZE, (n + 1) * PROGRAM_SIZE))); }
});
// a program: selected by a program change (the factory program change map is identity), then the edit buffer read
const fetchSlot = serial(async (api, g, i) => {
  api.send([pc(api.ctx, progOf(g, i))]);
  await new Promise((r) => setTimeout(r, 200));
  return dumpData(await ask(api, msg.programRequest(api.ctx), 0x40)).slice(0, PROGRAM_SIZE);
});

// ------------------------------------------------------------------ Branch Library
function libraryItems(msgs, ctx) {
  const items = [];
  const edits = []; // edit buffer items last: program items write through the edit buffer
  const slotItems = (d, from) => {
    for (let i = 0; i < 128 && (i + 1) * PROGRAM_SIZE <= d.length; i++) {
      const one = d.slice(i * PROGRAM_SIZE, (i + 1) * PROGRAM_SIZE);
      items.push({
        key: `${from}p:${i}`, label: `Program ${progLabel(i)}`, name: nameOf(one), object: 'program', single: one,
        msgs: [msg.program(ctx, one), msg.writeProgram(ctx, i)].map((x) => Uint8Array.from(x)),
      });
    }
  };
  for (const m of msgs) {
    const f = fn(m);
    if (f === 0x4c) slotItems(dumpData(m), '');
    else if (f === 0x50 && m.length > 10) {
      const d = dumpData(m);
      slotItems(d.slice(0, 128 * PROGRAM_SIZE), 'a');
      const glob = d.slice(128 * PROGRAM_SIZE, 128 * PROGRAM_SIZE + GLOBAL_SIZE);
      if (glob.length === GLOBAL_SIZE) items.push({ key: 'ag', label: 'Global (from all data)', name: '', object: 'global', single: glob, msgs: [Uint8Array.from(msg.global(ctx, glob))] });
    } else if (f === 0x40) {
      edits.push({ key: `e${edits.length}`, label: 'Program (edit buffer)', name: nameOf(dumpData(m)), object: 'program', msgs: [m] });
    } else {
      const glob = f === 0x51 ? dumpData(m).slice(0, GLOBAL_SIZE) : null;
      items.push({ key: `x${items.length}`, label: isKorg58(m) ? `microKorg ${NAMES[m[4]] || 'message'}` : 'Other message', name: '', object: glob ? 'global' : null, ...(glob ? { single: glob } : {}), msgs: [m] });
    }
  }
  return [...items, ...edits];
}

// Sending a dump back (Branch Library): a whole 4C / 50 goes as it is: the microKorg OS keeps it byte for byte in
// its user memory (checked in the emulated OS; program writes through the edit buffer would store what the edit
// buffer makes of each program: unitLoad), and answers 23 after its flash work (about 4 s). It then reloads the
// current program into the edit buffer, so the dump's own edit buffer (its 40 before the 4C / 50) goes again after
// it. Each answer is waited for (awaitOnSend). The MS2000R of the user refused such 37 KB messages through its MIDI
// interface (korg-ms2000.js); if a microKorg answers 24, send the programs as items (40 + 11 each).
const sendBack = { cand: null, armed: false };
const sized = (m) => DUMPS[fn(m)] !== undefined && m.length > 6 && m[m.length - 1] === 0xf7 && dumpData(m).length >= DUMPS[fn(m)];
const channelled = (m, ctx) => { const x = Uint8Array.from(m); x[2] = 0x30 | ((ctx?.deviceId ?? 0) & 15); return x; };
function rewriteOnSend(m, ctx) {
  if (!isKorg58(m)) return null;
  if (!sendBack.armed) { sendBack.armed = true; queueMicrotask(() => Object.assign(sendBack, { cand: null, armed: false })); }
  const f = fn(m);
  const own = (m[2] & 15) === ((ctx?.deviceId ?? 0) & 15);
  const mine = own ? m : channelled(m, ctx); // SysEx is taken on the global channel only
  if (f === 0x40) sendBack.cand = mine;
  else if (f === 0x11) sendBack.cand = null; // a program item: its 40 was for the write
  else if ((f === 0x4c || f === 0x50) && sized(m) && sendBack.cand) { const edit = sendBack.cand; sendBack.cand = null; return [mine, edit]; }
  return own ? null : [mine];
}
const ANSWERS = [0x21, 0x22, 0x23, 0x24, 0x26];
const REQUESTS = [0x0e, 0x0f, 0x10, 0x1c];
function skipOnSend(m) {
  const f = fn(m);
  if (ANSWERS.includes(f) || f === 0x42) return 'answers of the microKorg (not data it takes)';
  if (REQUESTS.includes(f) || f === 0x12) return 'requests (they ask the microKorg for data)';
  if (isKorg58(m) && !TAKES.includes(f)) return 'MS2000 messages the microKorg ignores (parameter and mode changes)';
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

// microKorg or MS2000? The same messages; the program bytes tell them apart (Head Library import): the
// microKorg keeps its arpeggio steps (14-15) and keyboard octave (37) in bytes that are zero in every MS2000
// program, and zeros where an MS2000 timbre keeps its motion sequence (+52-55). 2: microKorg, 0: MS2000.
export function programKind(d) {
  if (d.length < PROGRAM_SIZE) return 1;
  if (d[14] || d[15] || d[37]) return 2;
  const mode = VMODE(d);
  if (mode === 1) return 0;
  if (mode !== 3 && [38, 146].some((b) => (b === 146 && mode !== 2 ? false : d[b + 52] | d[b + 53] | d[b + 54] | d[b + 55]))) return 0;
  return 1;
}
function prefer(msgs) {
  let mk = 0, ms = 0;
  for (const m of msgs) {
    const f = fn(m);
    if (![0x40, 0x4c, 0x50].includes(f) || !sized(m)) continue;
    const d = dumpData(m);
    const n = f === 0x40 ? 1 : 128;
    for (let i = 0; i < n; i++) { const k = programKind(d.subarray(i * PROGRAM_SIZE, (i + 1) * PROGRAM_SIZE)); if (k === 2) mk++; else if (k === 0) ms++; }
  }
  return mk > ms ? 2 : ms > mk ? 0 : 1;
}

function fromSyx(msgs) {
  const m = msgs.find((r) => fn(r) === 0x40) || msgs.find((r) => fn(r) === 0x4c || fn(r) === 0x50);
  if (!m) return null;
  const d = dumpData(m);
  return d.length >= PROGRAM_SIZE ? d.slice(0, PROGRAM_SIZE) : null;
}

// ------------------------------------------------------------------ simulator (demo mode, tests)
// What the emulated OS 1.03 does: dumps into the edit buffer (40) or memory (4C / 51 / 50, the current program
// reloaded), 11 00 pp writes, Memory Protect (22 / 24), program changes, and no answer to 12 / 4E / 41.
function simulate() {
  const named12 = (d, s) => { for (let i = 0; i < 12; i++) d[i] = s.charCodeAt(i) || 32; return d; };
  const programs = Array.from({ length: 128 }, (_, i) => named12(initProgram(), `Program ${progLabel(i)}`));
  const glob = initGlobal();
  const s = { current: 0, edit: Uint8Array.from(programs[0]), protect: false };
  const locked = () => s.protect || (glob[5] & 1) === 1;
  const reply = (f, data) => [[0xf0, 0x42, 0x30 | (glob[9] & 15), MODEL, f, ...(data ? pack(data) : []), 0xf7]];
  const cat = (list) => { const out = new Uint8Array(list.length * PROGRAM_SIZE); list.forEach((x, i) => out.set(x, i * PROGRAM_SIZE)); return out; };
  return {
    state: s, programs, glob,
    handle(d) {
      if ((d[0] & 0xf0) === 0xc0) { const n = glob[72 + (d[1] & 127)]; if (n < 128) { s.current = n; s.edit = unitLoad(Uint8Array.from(programs[n])); } return []; }
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, glob[9] & 15, 0x06, 0x02, 0x42, 0x58, 0x00, 0x11, 0x00, 0x03, 0x01, 0x01, 0x00, 0xf7]];
      if (!isKorg58(d) || (d[2] & 15) !== (glob[9] & 15)) return null;
      switch (d[4]) {
        case 0x10: return reply(0x40, s.edit);
        case 0x1c: return reply(0x4c, cat(programs));
        case 0x0e: return reply(0x51, glob);
        case 0x0f: return reply(0x50, Uint8Array.from([...cat(programs), ...glob]));
        case 0x40: s.edit = unitLoad(dumpData(d).slice(0, PROGRAM_SIZE)); return reply(0x23);
        case 0x4c: case 0x50: {
          if (locked()) return reply(0x24);
          const all = dumpData(d);
          for (let i = 0; i < 128; i++) programs[i] = all.slice(i * PROGRAM_SIZE, (i + 1) * PROGRAM_SIZE);
          if (d[4] === 0x50) glob.set(unitGlobal(all.slice(128 * PROGRAM_SIZE, 128 * PROGRAM_SIZE + GLOBAL_SIZE), glob[9], glob[5]));
          s.edit = unitLoad(Uint8Array.from(programs[s.current]));
          return reply(0x23);
        }
        case 0x51: if (locked()) return reply(0x24); glob.set(unitGlobal(dumpData(d).slice(0, GLOBAL_SIZE), glob[9], glob[5])); return reply(0x23);
        case 0x11: if (locked()) return reply(0x22); programs[d[6] & 127] = unitWrite(Uint8Array.from(s.edit)); return reply(0x21);
        default: return [];
      }
    },
  };
}

// ------------------------------------------------------------------ global (200 bytes, Table 6)
// Read with 0E (-> 51), written whole with 51 (written into flash at once, so on Send only).
const ccOpts = [[-1, 'off'], ...Array.from({ length: 96 }, (_, i) => [i, cc(i)])];
const midiSrc = [[0, 'P.Bend'], [1, 'A.Touch'], ...Array.from({ length: 96 }, (_, i) => [i + 2, `CC#${i}`])];
// Knob & Switch control change map (T-9): which control change each panel control sends and receives
export const NO_CC = [18, 36]; // EG2/Gate Sw, SEQ Off/On Sw
export const CC_MAP = ['Portamento', 'OSC1 Wave', 'OSC1 Ctrl1', 'OSC1 Ctrl2', 'OSC2 Wave', 'OSC2 Mod', 'OSC2 Semitone', 'OSC2 Tune', 'OSC1 Level',
  'OSC2 Level', 'Noise Level', 'Filter Type', 'Cutoff', 'Resonance', 'EG1 Int', 'FLT KbdTrack', 'AMP Level', 'Panpot', 'EG2/Gate Sw', 'Distortion',
  'EG1 Attack', 'EG1 Decay', 'EG1 Sustain', 'EG1 Release', 'EG2 Attack', 'EG2 Decay', 'EG2 Sustain', 'EG2 Release', 'LFO1 Wave', 'LFO1 Freq',
  'LFO2 Wave', 'LFO2 Freq', 'PATCH1 Int', 'PATCH2 Int', 'PATCH3 Int', 'PATCH4 Int', 'SEQ Off/On Sw', 'Mod Speed', 'Mod Depth', 'Delay Time',
  'Delay Feedback'];
const G = (offset, label, extra) => ({ offset, label, key: `g${offset}${extra.shift !== undefined && extra.bits < 8 ? `_${extra.shift}` : ''}`, ...extra });
const GFIX = (what) => ({ readOnly: true, group: 'Not on the panel', section: 'global', help: `No page on the microKorg: ${what}.` });
export const GLOBAL = [
  G(0, 'Master Tune', { signed: true, bits: 8, min: -100, max: 100, format: (v) => ((4400 + v) / 10 - 400).toFixed(1), group: 'GLOBAL', section: 'global', help: '430.0 to 450.0 Hz: the display leaves out the 4 (40.0 is 440.0 Hz).' }),
  G(1, 'Transpose', { signed: true, bits: 8, min: -12, max: 12, format: num, group: 'GLOBAL', section: 'global' }),
  // VELOCITY CURVE: Crv (curve 2, playing strength) or a constant velocity 1-127 (curve 8 with the value)
  {
    key: 'gVel', offset: 4, label: 'Velocity Curve', group: 'GLOBAL', section: 'global', min: 0, max: 127, format: (v) => (v ? String(v) : 'CrV'),
    get: (g) => (g[4] === 8 ? g[3] : 0), set: (g, v) => { if (v > 0) { g[4] = 8; g[3] = v; } else g[4] = 2; },
    help: 'CrV: the velocity follows your playing strength; 1-127: every note at this velocity.',
  },
  G(2, 'Position', { shift: 0, bits: 1, options: named(['PoS', 'PrE']), group: 'GLOBAL', section: 'global', help: 'Post KBD or Pre TG: where the MIDI IN and OUT connect.' }),
  G(5, 'Memory Protect', { shift: 0, bits: 1, options: L.offOn, readOnly: true, group: 'GLOBAL', section: 'global', help: 'WRITE PROTECT (SHIFT + 8, knob 1): with on the microKorg refuses to write programs and the global settings. A global dump does not change it.' }),
  G(9, 'MIDI Ch', { shift: 0, bits: 4, min: 0, max: 15, format: (v) => String(v + 1), readOnly: true, group: 'MIDI', section: 'global', help: 'The global MIDI channel, also the channel of the SysEx messages. Set it on the microKorg (MIDI page): a global dump does not change it.' }),
  G(5, 'Local', { shift: 2, bits: 1, options: L.offOn, group: 'MIDI', section: 'global' }),
  G(8, 'Clock', { shift: 0, bits: 2, options: named(['int', 'Ext', 'Aut']), group: 'MIDI', section: 'global' }),
  G(17, 'Prog Change', { shift: 0, bits: 1, options: named(['P-D', 'P-E']), group: 'MIDI Filter', section: 'global', help: 'MIDI FILTER (SHIFT + 4) knob 1: P-E program changes enabled, P-D disabled.' }),
  G(17, 'Ctrl Change', { shift: 2, bits: 1, options: named(['C-D', 'C-E']), group: 'MIDI Filter', section: 'global', help: 'MIDI FILTER knob 2: C-E control changes enabled, C-D disabled.' }),
  G(17, 'Pitch Bend', { shift: 6, bits: 1, options: named(['b-D', 'b-E']), group: 'MIDI Filter', section: 'global', help: 'MIDI FILTER knob 3: b-E pitch bend enabled, b-D disabled.' }),
  G(16, 'System Excl', { shift: 7, bits: 1, options: named(['E-D', 'E-E']), readOnly: true, group: 'MIDI Filter', section: 'global', help: 'MIDI FILTER knob 4. With E-D the microKorg ignores SysEx: the editor cannot read or write it then. Set it on the microKorg: a global dump keeps it E-E.' }),
  G(10, 'Sync Ctrl', { signed: true, bits: 8, options: ccOpts, group: 'MIDI Filter', section: 'global', help: 'CONTROL CHANGE (SHIFT + 5) on the MIDI page, knob 2: the control change number of SYNC CTRL.' }),
  G(11, 'Timbre Select', { signed: true, bits: 8, options: ccOpts, group: 'MIDI Filter', section: 'global', help: 'CONTROL CHANGE (SHIFT + 5) on the MIDI page, knob 1: the control change number of TIMBRE SELECT.' }),
  G(14, 'MIDI1', { options: midiSrc, ...GFIX('P.Bend on the microKorg') }),
  G(15, 'MIDI2', { options: midiSrc, ...GFIX('CC#1 (the MOD wheel) on the microKorg') }),
  G(16, 'Note Receive', { shift: 0, bits: 2, options: named(['ALL', 'EVN', 'ODD']), ...GFIX('ALL on the microKorg') }),
  // CONTROL CHANGE (SHIFT + 5): the EDIT SELECT dials and a knob pick the control, the knob its number (the display
  // lights the last point when another control has the same number). EG2/Gate Sw and SEQ Off/On Sw (MS2000
  // controls) have no knob: the OS looks for a received control change there too but does nothing with it.
  ...CC_MAP.map((name, i) => G(18 + i, name, { signed: true, bits: 8, options: ccOpts, group: 'Control Change', section: 'cc', ...(NO_CC.includes(i) ? { readOnly: true, help: 'No control on the microKorg (an MS2000 one): a control change with this number does nothing (checked in its OS).' } : {}) })),
  ...['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((n, i) => G(60 + i, `User Scale ${n}`, { signed: true, bits: 8, min: -100, max: 100, format: num, ...GFIX('the user scale is not used') })),
  ...Array.from({ length: 128 }, (_, i) => G(72 + i, `P.Chg ${String(i).padStart(3, '0')}`, {
    signed: true, bits: 8, options: [[-1, 'oFF'], ...Array.from({ length: 128 }, (_x, k) => [k, progLabel(k)])], readOnly: true,
    help: 'The microKorg has no program change map page: it receives program change n as program n (A.11 = 0 ... b.88 = 127) whatever a dump holds.',
    group: `Program change ${String(i & 0x70).padStart(3, '0')}-${String((i & 0x70) + 15).padStart(3, '0')}`, section: 'pchg',
  })),
];
// What the OS 1.03 does to a global dump it takes (51; tools/korg/microkorg_global_rules.mjs): VELOCITY CURVE
// becomes Crv unless it is constant (8), Memory Protect, the MIDI channel and SysEx ENA stay as the unit has them,
// MIDI1 / MIDI2 / Note Receive and the program change map are set to the microKorg ones.
export function unitGlobal(g, channel = g[9] & 15, protect = 0) {
  if (g[4] !== 8) g[4] = 2;
  g[5] = (g[5] & 0xfe) | (protect & 1);
  g[9] = (g[9] & 0xf0) | (channel & 15);
  g[14] = 0;
  g[15] = 3;
  g[16] = (g[16] | 0x80) & 0xfc;
  for (let i = 0; i < 128; i++) g[72 + i] = i;
  return g;
}
const fetchGlobal = serial(async (api) => dumpData(await ask(api, msg.globalRequest(api.ctx), 0x51)).slice(0, GLOBAL_SIZE));
const globalFromSyx = (msgs) => {
  const g = msgs.find((r) => fn(r) === 0x51);
  if (g) return dumpData(g).slice(0, GLOBAL_SIZE);
  const a = msgs.find((r) => fn(r) === 0x50);
  return a ? dumpData(a).slice(128 * PROGRAM_SIZE, 128 * PROGRAM_SIZE + GLOBAL_SIZE) : null;
};
// the global of the simulator and an editor without a unit: the user global of the flash dump in the firmware
// archive (re/microkorg/fw, 0A0010)
export function initGlobal() {
  const g = new Uint8Array(GLOBAL_SIZE);
  g.set([0, 0, 1, 2, 2, 14, 0, 1, 0, 0, 90, 95, 0, 0, 0, 3, 128, 69, 5, 77, 14, 15, 78, 82, 18, 19, 20, 21, 22, 83, 74, 71, 79, 85, 7, 10, 255, 92,
    23, 24, 25, 26, 73, 75, 70, 72, 87, 27, 88, 76, 28, 29, 30, 31, 255, 12, 93, 13, 94, 0]);
  for (let i = 0; i < 128; i++) g[72 + i] = i;
  return g;
}

// ------------------------------------------------------------------ objects
const TR = ms2000Translator({
  params: PROGRAM, initProgram, vocInit: VOC_INIT, family: 'korg-microkorg', model: 'korg-microkorg',
  split: null, layerName: 'Layer', bands: Array.from({ length: 8 }, (_, i) => [`v${(0x50 + i * 2).toString(16)}`, `v${(0x60 + i * 2).toString(16)}`]),
  vocEnd: VOC_END,
});

// The name as one text box (generic/namefield.js): 12 characters, printable ASCII (the program keeps them; the
// three-character LED display cannot show a name). Sent with the whole program, as every change is.
const nameField = {
  ...byteName({ at: 0, length: 12 }), chars: charRange(32, 126),
  help: 'Printable ASCII (the microKorg keeps the name; its display cannot show it); sent with the whole program',
  send: (d, ctx) => msg.program(ctx, unitLoad(Uint8Array.from(d))),
};

const SECTIONS = [
  { key: 'common', label: 'Common' }, { key: 't1', label: 'Timbre 1' }, { key: 't2', label: 'Timbre 2' }, { key: 'voc', label: 'Vocoder' },
];

// ------------------------------------------------------------------ the Generator page (queue row 60)
// Parts as the Program page's cards: Common (voice, effects and EQ, arpeggio with its steps), each timbre's (T1 / T2),
// the vocoder's. Left alone: the keyboard octave and the LATCH key (playing settings), the bytes the microKorg sets
// itself (read only; every result is as the microKorg holds it after the load: unitLoad), the E.F. hold levels (typed
// values). Synth / Vocoder goes first; a child across it takes the other kind's settings from INIT PROGRAM or the INIT
// vocoder and then its genes from the parent of that kind (not the editor's memory of the other kind). Sent as the
// editor sends every change: the whole program (40).
const part = (key, label, sections, groups) => ({ key, label, test: (p) => sections.includes(p.section) && groups.includes(p.group) });
const timbreParts = (t) => [
  ['voice', 'Voice & Pitch', ['Voice', 'Pitch']], ['osc', 'Oscillators', ['OSC 1', 'OSC 2']], ['mix', 'Mixer', ['Mixer']], ['filter', 'Filter', ['Filter', 'Filter EG']],
  ['amp', 'Amp', ['Amp', 'Amp EG']], ['lfo', 'LFOs', ['LFO 1', 'LFO 2']], ['patch', 'Virtual Patch', ['Patch 1', 'Patch 2', 'Patch 3', 'Patch 4']],
].map(([key, label, groups]) => part(`t${t}${key}`, `T${t} ${label}`, [`t${t}`], groups));
export const GENERATOR = {
  parts: [
    part('voice', 'Voice', ['common'], ['Voice']), part('fx', 'Effects & EQ', ['common'], ['Delay FX', 'Mod FX', 'EQ']), part('arp', 'Arpeggio', ['common'], ['Arpeggio', 'Arpeggio Steps']),
    ...timbreParts(1), ...timbreParts(2),
    ...[['vvoice', 'Voice & Pitch', ['Voice', 'Pitch']], ['vcarrier', 'Carrier', ['OSC 1', 'Audio In 1', 'Mixer']], ['vfilter', 'Filter', ['Filter', 'FC Mod']],
      ['vamp', 'Amp', ['Amp', 'Amp EG']], ['vlfo', 'LFOs', ['LFO 1', 'LFO 2']], ['vch', 'Channels', ['CH Level', 'CH Pan']]]
      .map(([key, label, groups]) => part(key, `Vocoder ${label}`, ['voc'], groups)),
  ],
  exclude: ['cOct', 'c1e'],
  first: ['c10'],
  // Synth / Vocoder across: the other kind's bytes from INIT PROGRAM or the INIT vocoder, without the editor's memory
  write: (p, d, v) => {
    if (p.key !== 'c10') return undefined;
    const voc = v === 1;
    if ((VMODE(d) === 3) !== voc) {
      if (voc) { d.set(VOC_INIT, 38); d.fill(0, VOC_END, 254); } else d.set(INIT_SYNTH.slice(38, 254), 38);
    }
    d[16] = (d[16] & 0xcf) | ((voc ? 3 : VMODE(d) === 3 ? 0 : VMODE(d)) << 4);
    return true;
  },
  fix: (d) => unitLoad(Uint8Array.from(d)),
  pad: (p) => ['t1', 't2', 'voc'].includes(p.section) && !/^Control [12]$/.test(p.label),
  send: 'all',
};

export default {
  unitSetup: [
    { name: 'System Excl', value: 'E-E', where: 'MIDI FILTER (SHIFT + 4), knob 4', need: 'everything this editor reads and sends.', required: true },
    { name: 'WRITE PROTECT', value: 'oFF', where: 'SHIFT + 8, knob 1', need: 'Store, and sending the global settings.' },
  ],
  coverage: 'Edits the microKorg programs: voice, effects, EQ and arpeggio, both timbres and the vocoder, and the global settings. Read from and sent to the microKorg (each change sends the program), Store into the 128 programs, names from one bank dump. Validated in an emulator of the microKorg OS 1.03 (every value and its display text), not on a real microKorg.',
  sysex: { manufacturer: [0x42], model: MODEL, deviceIdDefault: 0 },
  minGap: 20,
  // Measure speed (generic/speedtest.js): every change is the whole program sent to its edit buffer
  speedTest: { target: { object: 'program', label: 'Program edit buffer', whole: true } },
  describe,
  // identity reply: family 58 00 (the MS2000 series), member 11h micro KORG
  identity: (raw) => raw?.[1] === 0x7e && raw[5] === 0x42 && raw[6] === 0x58 && raw[7] === 0x00 && raw[8] === 0x11,
  describeIdentity: (raw) => (raw?.[1] === 0x7e && raw[5] === 0x42 && raw[6] === 0x58 && raw[7] === 0x00 && raw[8] === 0x11 ? `Korg microKorg (OS ${raw[12]}.${String(raw[10]).padStart(2, '0')})` : null),
  recognise: (raw) => isKorg58(raw) && TAKES.includes(raw[4]),
  prefer,
  isOwn: (raw) => isKorg58(raw),
  isRequest: (raw) => REQUESTS.includes(fn(raw)),
  deviceIds: ['korg-microkorg'],
  simulate,
  libraryItems,
  rewriteOnSend,
  skipOnSend,
  awaitOnSend,
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, autoLoad: true,
      init: () => initProgram(), fetch: fetchProgram, params: PROGRAM, name: nameOf, cols: 3,
      sections: SECTIONS,
      groupInfo: {
        'Arpeggio Steps': { note: 'The arpeggio pattern: the 8 program keys switch each step on or off (ARPEG. B page); Last Step sets how many play.' },
        'CH Level': { note: 'The 8 bands of the vocoder (CH LEVEL A / B pages).' },
        'CH Pan': { note: 'The pan of the 8 vocoder bands (CH PAN A / B pages).' },
      },
      // no MIDI channels page: the microKorg sets every timbre (and the vocoder) to the global channel when it takes a
      // program (found running its OS), so both timbres of a Layer program play on the global channel
      emptySection: (section, d) => {
        const m = VMODE(d);
        const name = { 0: 'a Single synth program (SGL)', 2: 'a Layer synth program (LAy)', 3: 'a vocoder program (Vcd)' }[m] ?? `voice mode ${m}`;
        if (section === 't2') return `Timbre 2 plays in Layer programs (LAy); this is ${name}.`;
        if (section === 'voc') return `The vocoder plays in vocoder programs (Vcd); this is ${name}.`;
        return 'In Vocoder mode the vocoder settings replace timbre 1 (see the Vocoder tab).';
      },
      sendParam: (_p, _v, data, ctx) => msg.program(ctx, unitLoad(data)),
      note: 'The microKorg has no message for one parameter: each change sends the whole program to its edit buffer. Store writes the program into a memory.',
      sendAll: { label: 'Send to microKorg', title: 'Send the whole program to the edit buffer to hear it', build: (data, ctx) => msg.program(ctx, unitLoad(Uint8Array.from(data))) },
      toSyx: (data, ctx) => msg.program(ctx, data),
      fromSyx,
      toCommon: (d) => TR.programToCommon(d),
      fromCommon: (c, base) => TR.programFromCommon(c, base),
      setName: setMs2000Name,
      nameField,
      generator: GENERATOR,
      actions: [
        { label: 'Init', title: 'INIT PROGRAM as the microKorg makes it (a vocoder program becomes the INIT vocoder), into the editor and the edit buffer', run: async (api) => { const d = initProgram(VMODE(api.data) === 3); api.send(msg.program(api.ctx, d)); api.setData(d); } },
      ],
      slots: {
        label: 'Programs', banks: GENRES.map((n, g) => [g, `${g + 1} ${n}`]), count: 16,
        slotLabel: (g, i) => progLabel(progOf(g, i)), name: nameOf,
        recall: (g, i, ctx) => [pc(ctx, progOf(g, i))],
        fetch: fetchSlot,
        scanBank: scanPrograms,
        store: (g, i, ctx, data) => [msg.program(ctx, data), msg.writeProgram(ctx, progOf(g, i))],
        writable: () => true,
        autoNames: [0, 1, 2, 3, 4, 5, 6, 7],
        note: (_g, ctx) => `The 8 genre banks of the PROGRAM SELECT knob, each with sides A and b. Play sends a program change on the global channel (${(ctx.deviceId & 15) + 1}). The names come from one dump of all programs (about 12 seconds). Store needs Memory Protect off (WRITE PROTECT, SHIFT + 8).`,
      },
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_SIZE, autoLoad: true,
      init: initGlobal, fetch: fetchGlobal, params: GLOBAL, cols: 3, notLive: true,
      sections: [{ key: 'global', label: 'Global' }, { key: 'cc', label: 'Control Change' }, { key: 'pchg', label: 'Program Change Map' }],
      note: 'Changes stay in the editor until Send: the microKorg writes the global settings into its memory and needs Memory Protect off for it.',
      sendAll: { label: 'Send to microKorg', title: 'Write the global settings into the microKorg (needs Memory Protect off)', build: (data, ctx) => msg.global(ctx, unitGlobal(data, ctx?.deviceId ?? 0, 0)) },
      toSyx: (data, ctx) => msg.global(ctx, data),
      fromSyx: globalFromSyx,
    },
  ],
  fullDump: [
    { request: 'Current program', expect: 1, accept: (raw) => fn(raw) === 0x40 },
    { request: 'All data (programs and global)', timeout: 30000, expect: 1, seconds: 12, accept: (raw) => fn(raw) === 0x50 },
  ],
  requests: [
    { label: 'Current program', bytes: (ctx) => msg.programRequest(ctx) },
    { label: 'All programs', bytes: (ctx) => msg.allProgramsRequest(ctx) },
    { label: 'Global', bytes: (ctx) => msg.globalRequest(ctx) },
    { label: 'All data (programs and global)', bytes: (ctx) => msg.allDataRequest(ctx) },
  ],
};

export const _test = { unitGlobal, unitLoad, unitWrite, keep, PROGRAM, GLOBAL, nameOf, usedIn, VMODE, DUMPS, sendBack, scan, programKind, prefer, readParam, writeParam };
