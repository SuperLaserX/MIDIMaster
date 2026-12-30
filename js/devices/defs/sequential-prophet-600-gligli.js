// Sequential Circuits Prophet-600 with GliGli's replacement firmware 2.0 (2014: a Teensy++ 2.0 in the Z80 socket,
// github.com/gligli/p600fw "preparing 2.00 release", 3d91987; the hex and manual in `Sequential Circuits_Prophet_600
// (gligli V 2.0).zip`). Another OS on the same synth: its own presets and messages, so its own editor beside
// sequential-prophet600 (the original Z80 OS). docs/devices/sequential-prophet600-gligli.md.
//
// - A preset is one 256-byte flash page (storage.c, STORAGE_VERSION 3): the mark A5 16 61 00, the version, the 25
//   continuous parameters of version 1 (16 bits, little-endian), the 23 stepped ones (a byte each), then version 2's
//   five continuous, two stepped and the six-note chord pattern: 96 bytes, the rest of the page zero.
// - `F0 00 61 16 01 <data> F7` stores a preset: the data is the preset number then the page's bytes, 4 bytes at a time
//   as their low 7 bits and a byte of their top bits (bit 0 = the first). The unit sends the same messages for every
//   stored preset when From Tape + 6 is pressed ("presets dumped"); it answers no request (2.0 has none).
// - Controllers (preset mode only): CC 16-45 the coarse part (bits 9-15) of continuous parameter 0-29, CC 80-109 its
//   fine part (bits 2-8), CC 48-72 stepped parameter 0-24 (value >> (7 - its bits)); CC 0 0 / 1 manual / preset mode;
//   program change 0-99 loads a preset (ignored for the one playing). Notes from MIDI note 24, bend, CC 1.
// - The original Prophet-600's program messages (`F0 01 02 pp`, 16 bytes as nibbles) are imported into preset pp.
// Checked by running the zip's hex on an AVR emulator (tools/sequential/p600g_board.mjs, check_p600g.mjs), no unit.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { sysexMessages } from '../../core/midi/smf.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { getField as origField, PARAMS as ORIG_PARAMS, isProgram as isOriginal, decodeProgram as decodeOriginal, programFrame as originalFrame } from './sequential-prophet-600.js';
import { FACTORY_PROGRAMS_B64 } from './sequential-prophet-600-gligli-factory.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';

export const ID = [0x00, 0x61, 0x16];
export const CMD_PRESET = 0x01, CMD_UPDATE_FW = 0x6b;
export const PRESET_SIZE = 96; // the bytes the 2.0 loader reads (storage.c preset_loadCurrent, versions 1-2)
export const PAGE_SIZE = 256;
export const MAGIC = [0xa5, 0x16, 0x61, 0x00]; // STORAGE_MAGIC 0x006116a5
export const VERSION = 3;
export const PRESETS = 100;

// ------------------------------------------------------------------ the parameters (storage.h, ui.c, synth.c)
const CP_AT = (cp) => (cp < 25 ? 5 + 2 * cp : 78 + 2 * (cp - 25));
const SP_AT = (sp) => (sp < 23 ? 55 + sp : 88 + (sp - 23));
// continuousParameter_t: [key, label, group, help] (help: the knob or keypad that sets it, from ui.c / synth.c)
const CONT = [
  ['freqA', 'Frequency', 'Oscillator A', 'The Osc A Frequency knob. Its top 6 bits are semitones (0-63); Osc Pitch Mode selects free, semitone or octave steps.'],
  ['volA', 'Level', 'Oscillator A', 'The Mixer knob sets oscillator A\'s level in 2.0. Half way is the normal level; above it overdrives the filter input.'],
  ['aPW', 'Pulse Width', 'Oscillator A', 'The Osc A Pulse Width knob.'],
  ['freqB', 'Frequency', 'Oscillator B', 'The Osc B Frequency knob. Its top 6 bits are semitones (0-63); Osc Pitch Mode selects free, semitone or octave steps.'],
  ['volB', 'Level', 'Oscillator B', 'The Glide knob sets oscillator B\'s level in 2.0. Half way is the normal level; above it overdrives the filter input.'],
  ['bPW', 'Pulse Width', 'Oscillator B', 'The Osc B Pulse Width knob.'],
  ['freqBFine', 'Fine', 'Oscillator B', 'The Fine knob: 128 is in tune with A; lower is flat, higher sharp.'],
  ['cutoff', 'Cutoff', 'Filter', 'The Cutoff knob.'],
  ['resonance', 'Resonance', 'Filter', 'The Resonance knob.'],
  ['filEnvAmt', 'Envelope Amount', 'Filter', 'The Envelope Amount knob: 128 is none; lower is an inverted envelope.'],
  ['filRel', 'Release', 'Filter Envelope', ''],
  ['filSus', 'Sustain', 'Filter Envelope', ''],
  ['filDec', 'Decay', 'Filter Envelope', ''],
  ['filAtt', 'Attack', 'Filter Envelope', ''],
  ['ampRel', 'Release', 'Amplifier Envelope', ''],
  ['ampSus', 'Sustain', 'Amplifier Envelope', ''],
  ['ampDec', 'Decay', 'Amplifier Envelope', ''],
  ['ampAtt', 'Attack', 'Amplifier Envelope', ''],
  ['pmodFilEnv', 'Filter Env', 'Poly-Mod', 'Source amount: the filter envelope. 128 is none; lower inverts it.'],
  ['pmodOscB', 'Osc B', 'Poly-Mod', 'Source amount: oscillator B.'],
  ['lfoFreq', 'Frequency', 'LFO', 'The LFO Frequency knob.'],
  ['lfoAmt', 'Initial Amount', 'LFO', 'The LFO Initial Amount knob (the mod wheel adds to it). Below 2.00 (512) it is off.'],
  ['glide', 'Glide', 'Glide / Unison', 'Keypad 7, first press: "glide". The Glide knob sets oscillator B\'s level in 2.0.'],
  ['ampVelocity', 'Amp Velocity', 'Velocity', 'Keypad 9, first press: "amp Velo". How much key velocity scales the amplifier envelope.'],
  ['filVelocity', 'Filter Velocity', 'Velocity', 'Keypad 9, second press: "fil Velo". How much key velocity scales the filter envelope.'],
  ['modDelay', 'Mod Delay', 'Vibrato', 'Keypad 4, first press: "mod delay". The time before the delayed modulation (vibrato, or the LFO when the mod wheel drives vibrato) fades in. Under 2.00 (512): no delay.'],
  ['vibFreq', 'Speed', 'Vibrato', 'Keypad 2, first press: "Vib spd".'],
  ['vibAmt', 'Amount', 'Vibrato', 'Keypad 3, first press: "Vib amt". Below 8.00 (2048) it is off.'],
  ['unisonDetune', 'Unison Detune', 'Glide / Unison', 'Keypad 8, first press: "detune". Spreads the voices in unison.'],
  ['seqArpClock', 'Speed', 'Arpeggiator', 'Keypad 0: "speed". The arpeggiator\'s rate (with internal sync).'],
];
// steppedParameter_t: bits from steppedParametersBits (storage.c), the CC range
export const STEP_BITS = [1, 1, 1, 1, 1, 1, 1, 1, 1, 3, 2, 6, 2, 1, 1, 1, 1, 1, 2, 4, 2, 3, 2, 1, 2];
const OFF_ON = [[0, 'Off'], [1, 'On']];
// the screen texts of ui.c (the 2.0 hex holds them at 0xD891-0xDA6D): option lists of the keypad parameters
const LFO_SHAPES = [[0, 'Pulse'], [1, 'Tri'], [2, 'Rand'], [3, 'Sin'], [4, 'Noise'], [5, 'Saw'], [6, '6 (no text)'], [7, '7 (no text)']];
const SHAPES = [[0, 'Fast-Exp'], [1, 'Fast-Lin'], [2, 'Slo-Exp'], [3, 'Slo-Lin']];
const BEND_RANGE = Array.from({ length: 16 }, (_, v) => [v, { 2: '2nd', 3: '3rd', 5: '5th', 12: 'Oct' }[v] ? `${v} (${{ 2: '2nd', 3: '3rd', 5: '5th', 12: 'Oct' }[v]})` : `${v} (no text)`]);
const MOD_RANGE = [[0, 'Full'], [1, 'High'], [2, '2 (no text)'], [3, 'Low'], [4, '4 (no text)'], [5, 'Min'], [6, '6 (no text)'], [7, '7 (no text)']];

const u16 = (d, a) => d[a] | (d[a + 1] << 8);
const set16 = (d, a, v) => { d[a] = v & 0xff; d[a + 1] = (v >> 8) & 0xff; };
// the unit's display number (value >> 8) and the 256ths after it as hundredths
const disp = (v) => `${v >> 8}.${String(Math.floor(((v & 255) * 100) / 256)).padStart(2, '0')}`;
const parseDisp = (t) => {
  const m = String(t).trim().replace(',', '.').match(/^(\d+)(?:\.(\d{0,2}))?/);
  if (!m) return NaN;
  return Math.min(0xffff, (+m[1] << 8) + Math.ceil((+(m[2] || '0').padEnd(2, '0') * 256) / 100));
};
const ch = (ctx) => (ctx?.channel ?? 0) & 15;
/** The two CCs that set continuous parameter cp: coarse (bits 9-15) then fine (bits 2-8). */
export const contCCs = (cp, v, channel = 0) => [[0xb0 | channel, 16 + cp, (v >> 9) & 0x7f], [0xb0 | channel, 80 + cp, (v >> 2) & 0x7f]];
/** The CC that sets stepped parameter sp to v (the unit keeps value >> (7 - bits)). */
export const stepCC = (sp, v, channel = 0) => [0xb0 | channel, 48 + sp, (v << (7 - STEP_BITS[sp])) & 0x7f];

const contParam = ([key, label, group, help], cp) => ({
  key, label, group, number: cp, offset: CP_AT(cp), size: 2, littleEndian: true, min: 0, max: 0xffff, control: 'knob',
  format: disp, parse: parseDisp,
  help: `${help ? `${help} ` : ''}The unit shows the number before the point (0-255: its dot lights for 100-199 and blinks for 200-255). Stored as 0-65535; controllers reach steps of 4.`,
  send: (v, ctx) => contCCs(cp, v, ch(ctx)),
});
const stepParam = (sp, key, label, group, extra) => ({
  key, label, group, number: 100 + sp, offset: SP_AT(sp), size: 1, min: 0, max: (1 << STEP_BITS[sp]) - 1,
  send: (v, ctx) => [stepCC(sp, v, ch(ctx))], ...extra,
});
// a bit field of a stepped byte (the LFO targets, the keyboard tracking): the CC carries the whole byte
const bitParam = (sp, shift, bits, key, label, group, extra) => ({
  key, label, group, number: 100 + sp + shift / 10, offset: SP_AT(sp), size: 1, shift, bits,
  send: (v, ctx, d) => [stepCC(sp, d[SP_AT(sp)] & ((1 << STEP_BITS[sp]) - 1), ch(ctx))], ...extra,
});
// two one-bit bytes shown as the unit's one keypad parameter ("amp shape", "fil shape": fast / slow, exp / lin)
const shapeParam = (spExpo, key, label, group, screen) => ({
  key, label, group, number: 100 + spExpo, offset: SP_AT(spExpo), size: 1, options: SHAPES, help: screen,
  get: (d) => (d[SP_AT(spExpo + 1)] ? 2 : 0) | (d[SP_AT(spExpo)] ? 0 : 1),
  set: (d, v) => { d[SP_AT(spExpo)] = v & 1 ? 0 : 1; d[SP_AT(spExpo + 1)] = v & 2 ? 1 : 0; },
  send: (v, ctx, d) => [stepCC(spExpo, d[SP_AT(spExpo)] & 1, ch(ctx)), stepCC(spExpo + 1, d[SP_AT(spExpo + 1)] & 1, ch(ctx))],
});
const sw = (sp, key, label, group, help) => stepParam(sp, key, label, group, { options: OFF_ON, control: 'switch', help });

export const PARAMS = [
  // the knobs in the panel's order (the envelopes attack to release); offsets from their storage order
  ...['freqA', 'volA', 'aPW', 'freqB', 'volB', 'bPW', 'freqBFine', 'cutoff', 'resonance', 'filEnvAmt', 'filAtt', 'filDec', 'filSus', 'filRel', 'ampAtt', 'ampDec', 'ampSus', 'ampRel',
    'pmodFilEnv', 'pmodOscB', 'lfoFreq', 'lfoAmt', 'glide', 'ampVelocity', 'filVelocity', 'modDelay', 'vibFreq', 'vibAmt', 'unisonDetune', 'seqArpClock'].map((k) => { const cp = CONT.findIndex((c) => c[0] === k); return contParam(CONT[cp], cp); }),
  sw(0, 'aSaw', 'Sawtooth', 'Oscillator A'),
  sw(1, 'aTri', 'Triangle', 'Oscillator A'),
  sw(2, 'aSqr', 'Square', 'Oscillator A', 'The pulse wave (its width: Pulse Width).'),
  sw(3, 'bSaw', 'Sawtooth', 'Oscillator B'),
  sw(4, 'bTri', 'Triangle', 'Oscillator B'),
  sw(5, 'bSqr', 'Square', 'Oscillator B', 'The pulse wave (its width: Pulse Width).'),
  sw(6, 'sync', 'Sync', 'Oscillator A', 'Oscillator A synced to oscillator B.'),
  sw(7, 'pmodFA', 'Freq A', 'Poly-Mod', 'Destination: oscillator A\'s pitch.'),
  sw(8, 'pmodFil', 'Filter', 'Poly-Mod', 'Destination: the cutoff.'),
  stepParam(9, 'lfoShape', 'Shape', 'LFO', { options: LFO_SHAPES, help: 'The Shape switch picks the second word, keypad 1 (first press) the pair: "lfo shape" = "pulse-tri", "rand-sin", "noise-saw". 6 and 7 (controller only) leave the LFO at its last level; the unit shows no text for them.' }),
  stepParam(10, 'lfoShift', 'Range', 'LFO', { options: [[0, 'Low'], [1, 'High'], [2, '2 (no text)'], [3, '3 (no text)']], help: 'Keypad 2, second press: "lfo range" = "low", "high" (8 times faster). 2 and 3 (controller only) are faster still; the unit shows no text for them.' }),
  bitParam(11, 0, 1, 'lfoToFreq', 'Freq', 'LFO', { options: OFF_ON, control: 'switch', help: 'Destination: the oscillators\' pitch.' }),
  bitParam(11, 3, 1, 'lfoToPW', 'PW', 'LFO', { options: OFF_ON, control: 'switch', help: 'Destination: the pulse widths.' }),
  bitParam(11, 1, 1, 'lfoToFil', 'Filter', 'LFO', { options: OFF_ON, control: 'switch', help: 'Destination: the cutoff.' }),
  bitParam(11, 4, 2, 'lfoAB', 'Osc A / B', 'LFO', { options: [[0, 'AB'], [1, 'A'], [2, 'B'], [3, '3 (neither)']], help: 'Keypad 1, second press: "lfo tgt" = "ab", "a", "b": which oscillators the Freq and PW destinations reach. 3 (controller only) reaches neither; the unit shows no text for it.' }),
  bitParam(11, 2, 1, 'lfoVCA', 'VCA Bit', 'LFO', { options: OFF_ON, help: 'Bit 2 of the LFO destinations (mtVCA in the source): the 2.0 OS never reads it. The original programs\' LFO > Filter lands here when the unit imports them.' }),
  bitParam(12, 0, 1, 'trackHalf', 'Keyboard Half', 'Filter', { options: OFF_ON, control: 'switch', help: 'The cutoff follows the keyboard by half.' }),
  bitParam(12, 1, 1, 'trackFull', 'Keyboard Full', 'Filter', { options: OFF_ON, control: 'switch', help: 'The cutoff follows the keyboard fully (with Keyboard Half on too, still fully: the 2.0 OS tracks both on as full).' }),
  shapeParam(13, 'filShape', 'Shape', 'Filter Envelope', 'Keypad 5, second press: "fil shape" = "fast-exp", "fast-lin", "slo-exp", "slo-lin" (two stored bytes: exponential / linear, fast / slow).'),
  shapeParam(15, 'ampShape', 'Shape', 'Amplifier Envelope', 'Keypad 5, first press: "amp shape" = "fast-exp", "fast-lin", "slo-exp", "slo-lin" (two stored bytes: exponential / linear, fast / slow).'),
  sw(17, 'unison', 'Unison', 'Glide / Unison', 'All voices on one note, or the chord pattern when it holds notes.'),
  stepParam(18, 'priority', 'Priority', 'Keyboard', { options: [[0, 'Last'], [1, 'Low'], [2, 'High'], [3, '3 (no text)']], help: 'Keypad 7, second press: "prio" = "last", "low", "high". Low and high play legato in unison. 3 (controller only): the unit shows no text for it.' }),
  stepParam(19, 'bendRange', 'Bend Range', 'Wheels', { options: BEND_RANGE, help: 'Keypad 6, second press: "bend range" = "2nd", "3rd", "5th", "Oct" (semitones 2, 3, 5, 12). The other values (controller only) bend by that many semitones; the unit shows no text for them.' }),
  stepParam(20, 'bendTarget', 'Bend Target', 'Wheels', { options: [[0, 'Off'], [1, 'VCO'], [2, 'VCF'], [3, 'Vol']], help: 'Keypad 6, first press: "bend tgt" = "off", "Vco", "Vcf", "Vol".' }),
  stepParam(21, 'modRange', 'Mod Wheel Range', 'Wheels', { options: MOD_RANGE, help: 'Keypad 3, second press: "mod range" = "min", "low", "high", "full" (the wheel\'s depth halved 5, 3, 1 or 0 times). The others (controller only) have no text.' }),
  stepParam(22, 'pitchMode', 'Osc Pitch Mode', 'Keyboard', { options: [[0, 'Free'], [1, 'Semitone'], [2, 'Octave'], [3, '3 (octave, no text)']], help: 'Keypad 8, second press: "pitch" = "free", "semitone", "octaVe": the steps of both Frequency knobs.' }),
  stepParam(23, 'modTarget', 'Mod Wheel Target', 'Wheels', { options: [[0, 'LFO'], [1, 'Vib']], help: 'Keypad 4, second press: "mod tgt" = "lfo", "Vib". The other one follows the mod delay.' }),
  stepParam(24, 'vibTarget', 'Vibrato Target', 'Vibrato', { control: 'number', help: 'Stored (and set by controller 72) but never read by the 2.0 OS: no keypad parameter, no effect.' }),
  ...Array.from({ length: 6 }, (_, i) => ({
    key: `chord${i + 1}`, label: i ? `Note ${i + 1}` : 'Note 1 (Root)', group: 'Chord', number: 200 + i, offset: 90 + i, size: 1, min: 0, max: 255, control: 'number',
    help: i ? 'Semitones above the root; 255 = no note (the notes after the first 255 are not used). Held keys set it when Unison is switched on; the controllers cannot.'
      : 'The chord Unison plays: the root is always played as 0. All six at 255: plain unison (every voice on the note).',
  })),
  { key: 'format', label: 'Format Mark', group: 'Stored Format', offset: 0, size: 4, readOnly: true, format: (v) => v.toString(16).toUpperCase().padStart(8, '0'), help: 'A5 16 61 00 (STORAGE_MAGIC): a page without it is an empty slot.' },
  { key: 'version', label: 'Format Version', group: 'Stored Format', offset: 4, size: 1, readOnly: true, help: 'Storage version: 3 is OS 2.0\'s (1 and 2 from earlier versions load too; the fields they lack keep the sound playing\'s values).' },
];
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
/**
 * The keypad's additional parameters (ui.c uiParameters: keypad 0-9, first then second press) as the display scrolls
 * them, "<name> = <value>": [name, parameter key, {stored value: text} | null (a knob value: the number shows after)].
 */
export const KEYPAD = [
  ['speed', 'seqArpClock', null], ['lfo shape', 'lfoShape', { 0: 'pulse-tri', 1: 'pulse-tri', 2: 'rand-sin', 3: 'rand-sin', 4: 'noise-saw', 5: 'noise-saw' }],
  ['Vib spd', 'vibFreq', null], ['Vib amt', 'vibAmt', null], ['mod delay', 'modDelay', null],
  ['amp shape', 'ampShape', { 0: 'fast-exp', 1: 'fast-lin', 2: 'slo-exp', 3: 'slo-lin' }], ['bend tgt', 'bendTarget', { 0: 'off', 1: 'Vco', 2: 'Vcf', 3: 'Vol' }],
  ['glide', 'glide', null], ['detune', 'unisonDetune', null], ['amp Velo', 'ampVelocity', null],
  ['speed', 'seqArpClock', null], ['lfo tgt', 'lfoAB', { 0: 'ab', 1: 'a', 2: 'b' }], ['lfo range', 'lfoShift', { 0: 'low', 1: 'high' }],
  ['mod range', 'modRange', { 5: 'min', 3: 'low', 1: 'high', 0: 'full' }], ['mod tgt', 'modTarget', { 0: 'lfo', 1: 'Vib' }],
  ['fil shape', 'filShape', { 0: 'fast-exp', 1: 'fast-lin', 2: 'slo-exp', 3: 'slo-lin' }], ['bend range', 'bendRange', { 2: '2nd', 3: '3rd', 5: '5th', 12: 'Oct' }],
  ['prio', 'priority', { 0: 'last', 1: 'low', 2: 'high' }], ['pitch', 'pitchMode', { 0: 'free', 1: 'semitone', 2: 'octaVe' }], ['fil Velo', 'filVelocity', null],
];
const g = (d, k) => { const p = BY_KEY.get(k); return p.get ? p.get(d) : (p.size === 2 ? u16(d, p.offset) : (d[p.offset] >> (p.shift || 0)) & ((1 << (p.bits || 8)) - 1)); };
const s = (d, k, v) => { const p = BY_KEY.get(k); if (p.set) p.set(d, v); else if (p.size === 2) set16(d, p.offset, v); else if (p.bits) { const m = ((1 << p.bits) - 1) << p.shift; d[p.offset] = (d[p.offset] & ~m) | ((v << p.shift) & m); } else d[p.offset] = v; };

/** A preset page's first 96 bytes with the mark and version. */
export function blankPreset() {
  const d = new Uint8Array(PRESET_SIZE);
  d.set(MAGIC); d[4] = VERSION;
  return d;
}
/** preset_loadDefault(1): the basic patch ("reset to a basic patch", From Tape + 7). */
export function initPreset() {
  const d = blankPreset();
  const h = 0x7fff, f = 0xffff;
  for (const [k, v] of [['aPW', h], ['bPW', h], ['cutoff', f], ['filEnvAmt', h], ['ampSus', f], ['volA', f], ['ampVelocity', h], ['seqArpClock', h], ['vibFreq', h]]) s(d, k, v);
  d[SP_AT(19)] = 5; d[SP_AT(20)] = 1; d[SP_AT(13)] = 1; d[SP_AT(15)] = 1; d[SP_AT(21)] = 1; d[SP_AT(22)] = 2; // bend 5, VCO, both exponential, mod range 1, octave
  d.fill(0xff, 90, 96);
  d[SP_AT(0)] = 1; // makeSound: oscillator A sawtooth
  return d;
}

// ------------------------------------------------------------------ messages
/** 4 bytes as their low 7 bits, then a byte of their top bits (midi.c sysexSend). */
export function pack7(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 4) {
    const c = [0, 1, 2, 3].map((k) => bytes[i + k] ?? 0);
    out.push(c[0] & 0x7f, c[1] & 0x7f, c[2] & 0x7f, c[3] & 0x7f, ((c[0] >> 7) & 1) | ((c[1] >> 6) & 2) | ((c[2] >> 5) & 4) | ((c[3] >> 4) & 8));
  }
  return out;
}
/** The inverse, as the unit's receiver reads it (midi.c sysexDescrambleBuffer): groups of 5, a missing byte as 0. */
export function unpack7(data) {
  const out = [];
  for (let i = 0; i < data.length; i += 5) {
    const top = data[i + 4] ?? 0;
    for (let k = 0; k < 4; k++) out.push(((data[i + k] ?? 0) & 0x7f) | (((top >> k) & 1) << 7));
  }
  return out;
}
/** `F0 00 61 16 01 <n, the preset's bytes> F7`: stores preset n (its trailing zeros left out, as the unit sends them). */
export function presetFrame(n, data) {
  let end = Math.min(PRESET_SIZE, data.length);
  while (end > 0 && data[end - 1] === 0) end--;
  return [0xf0, ...ID, CMD_PRESET, ...pack7([n & 0xff, ...Array.from(data.subarray ? data.subarray(0, end) : data.slice(0, end))]), 0xf7];
}
const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === ID[0] && raw[2] === ID[1] && raw[3] === ID[2] && raw[raw.length - 1] === 0xf7;
export const isPreset = (raw) => isOurs(raw) && raw[4] === CMD_PRESET && raw.length >= 11;
export const isFirmwarePage = (raw) => isOurs(raw) && raw[4] === CMD_UPDATE_FW;
/**
 * A preset message as {n, data (96 bytes), page (every byte it carries after the number)}, read as the unit's receiver
 * reads it. The unit's own dump sends whole chunks of 4 from its buffer: after a preset's last byte that is not zero,
 * up to 3 bytes left there by the previous message travel too, and the unit stores them when the dump is sent back
 * (a plain unison preset, whose chord is all 0, picks up the previous one's wheel and vibrato targets so).
 */
export function decodePreset(raw) {
  if (!isPreset(raw)) throw new Error('Not a GliGli preset message.');
  const bytes = unpack7(raw.slice(5, raw.length - 1));
  const data = new Uint8Array(PRESET_SIZE);
  data.set(bytes.slice(1, 1 + PRESET_SIZE));
  return { n: bytes[0], data, page: Uint8Array.from(bytes.slice(1)) };
}
/** True when `d` starts with the storage mark (the loader takes nothing else). */
export const hasMark = (d) => MAGIC.every((v, i) => d[i] === v);

// ------------------------------------------------------------------ original Prophet-600 programs (import.c)
const Z80_ENV_CV = [0, 55, 86, 101, 111, 124, 135, 139, 143, 148, 154, 164, 176, 185, 191, 210];
const ORIG = new Map(ORIG_PARAMS.map((p, f) => [p.key, f]));
const o = (prog, k) => origField(prog, ORIG.get(k));
/**
 * What the 2.0 unit stores for an original program message (import.c, as the hex runs it): the version 1 fields
 * from the program, the version 2 fields kept from `playing` (the sound playing: the hex writes over a copy of it).
 * Its quirks stay: LFO > PW lands on the filter bit, LFO > Filter on the unused VCA bit, the LFO amount under the
 * dead zone, a glide of 0xC000 and up.
 */
export function unitImport(prog, playing = initPreset()) {
  const d = Uint8Array.from(playing.subarray ? playing.subarray(0, PRESET_SIZE) : playing.slice(0, PRESET_SIZE));
  d.set(MAGIC); d[4] = VERSION;
  const tmp = o(prog, 'mixer') << 10;
  const env = (k) => Z80_ENV_CV[o(prog, k)] << 8;
  const cps = {
    freqA: o(prog, 'freqA') << 10, volA: 0xffff - tmp, aPW: o(prog, 'pwA') << 9, freqB: o(prog, 'freqB') << 10, volB: tmp, bPW: o(prog, 'pwB') << 9,
    freqBFine: 0x7fff + (o(prog, 'fineB') << 8), cutoff: o(prog, 'cutoff') << 8, resonance: o(prog, 'reso') << 10, filEnvAmt: 0x8000 + (o(prog, 'filEnvAmt') << 11),
    filRel: env('filRel'), filSus: o(prog, 'filSus') << 12, filDec: env('filDec'), filAtt: env('filAtk'),
    ampRel: env('ampRel'), ampSus: o(prog, 'ampSus') << 12, ampDec: env('ampDec'), ampAtt: env('ampAtk'),
    pmodFilEnv: 0x8000 + (o(prog, 'pmodFilEnv') << 11), pmodOscB: o(prog, 'pmodOscB') << 9, lfoFreq: o(prog, 'lfoFreq') << 10, lfoAmt: o(prog, 'lfoAmt') << 4,
    glide: o(prog, 'glide') ? 0xc000 + (o(prog, 'glide') << 10) : 0, ampVelocity: 0, filVelocity: 0,
  };
  for (const [k, v] of Object.entries(cps)) set16(d, BY_KEY.get(k).offset, v & 0xffff);
  const sps = [o(prog, 'sawA'), o(prog, 'triA'), o(prog, 'pulseA'), o(prog, 'sawB'), o(prog, 'triB'), o(prog, 'pulseB'), o(prog, 'syncA'), o(prog, 'pmodFreqA'), o(prog, 'pmodFil'),
    o(prog, 'lfoShape'), 0, o(prog, 'lfoPitch') | (o(prog, 'lfoPW') << 1) | (o(prog, 'lfoFil') << 2), (o(prog, 'trackHalf') ? 1 : 0) + (o(prog, 'trackFull') ? 2 : 0),
    0, 1, 0, 1, o(prog, 'unison'), 0, 3, 1, 2, 1];
  sps.forEach((v, sp) => { d[SP_AT(sp)] = v; });
  return d;
}
/**
 * The editor's own conversion of an original program: as the unit's importer, but each LFO destination on its own
 * bit (PW, Filter), the LFO amount over the knob's range (5 bits to 16) and the fields the original has not
 * (mod delay, vibrato, detune, arpeggiator speed, wheel target, chord) from `base` (the basic patch by default).
 */
export function convertOriginal(prog, base = initPreset()) {
  const d = unitImport(prog, base);
  d[SP_AT(11)] = o(prog, 'lfoPitch') | (o(prog, 'lfoFil') << 1) | (o(prog, 'lfoPW') << 3);
  set16(d, BY_KEY.get('lfoAmt').offset, o(prog, 'lfoAmt') ? (o(prog, 'lfoAmt') << 11) | 0x7ff : 0);
  return d;
}
// The set is no part of the firmware and the unit never sends it: GliGli's zip has it as a .syx beside the OS, 100 messages.
export const firmware = firmwarePresets({
  id: 'sequential-prophet-600-gligli', unit: 'Prophet-600', what: 'SCI factory programs', file: 'the .zip of GliGli\'s firmware 2.0, or Prophet600OriginalFactoryPatches.syx from it', size: 16 * PRESETS,
  shipped: () => fromBase64(FACTORY_PROGRAMS_B64),
  find: (b) => {
    if (b[0] !== 0xf0 || b[1] !== 0x01 || b[2] !== 0x02 || b.length > 20000) return null;
    const progs = sysexMessages(b).filter(isOriginal).map(decodeOriginal), out = new Uint8Array(16 * PRESETS);
    if (new Set(progs.map((p) => p.pp)).size !== PRESETS) return null;
    for (const p of progs) out.set(p.data, 16 * p.pp);
    return out;
  },
});
/** The SCI factory programs (16 bytes each, the original editor's format). */
export const factoryPrograms = () => { const b = firmware.tables(); return Array.from({ length: PRESETS }, (_, i) => b.subarray(16 * i, 16 * i + 16)); };

// ------------------------------------------------------------------ translator (family "sequential-prophet-600-gligli")
const FAMILY = 'sequential-prophet-600-gligli';
const ORIG_FAMILY = 'sequential-prophet-600';
const un = (v) => Math.round((v / 0xffff) * 1000) / 1000;
const bi = (v) => Math.round(((v - 0x8000) / 0x8000) * 1000) / 1000;
const lfoWave = ['square', 'triangle', 'sample-hold', 'sine', 'sample-hold', 'saw', 'square', 'square'];
const KEY_AT = 12; // semitones at which a key plays its own pitch (midi.c: note 24 is key 0, C at 16.35 Hz in tuner.c)
function toCommon(d) {
  const v = (k) => g(d, k);
  const env = (p) => ({ attack: un(v(`${p}Att`)), decay: un(v(`${p}Dec`)), sustain: un(v(`${p}Sus`)), release: un(v(`${p}Rel`)) });
  const lvl = (k) => Math.round(Math.min(1, v(k) / 0x8000) * 1000) / 1000;
  const osc = (x) => {
    const out = [];
    if (v(`${x.toLowerCase()}Saw`)) out.push({ wave: 'saw' });
    if (v(`${x.toLowerCase()}Tri`)) out.push({ wave: 'triangle' });
    if (v(`${x.toLowerCase()}Sqr`)) out.push({ wave: 'pulse', pulseWidth: un(v(`${x.toLowerCase()}PW`)) });
    return out.map((w) => ({ ...w, coarse: (v(`freq${x}`) >> 10) - KEY_AT, level: lvl(`vol${x}`) }));
  };
  const targets = { pitch: !!v('lfoToFreq'), pulseWidth: !!v('lfoToPW'), filter: !!v('lfoToFil') };
  const track = v('trackFull') && v('trackHalf') ? 0 : (v('trackFull') ? 1 : 0) + (v('trackHalf') ? 0.5 : 0);
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: v('unison') ? 'unison' : 'poly', portamento: { on: v('glide') > 0, time: un(v('glide')) }, ...(v('bendTarget') === 1 ? { bendUp: v('bendRange'), bendDown: v('bendRange') } : {}) },
    osc: [...osc('A').map((x) => ({ ...x, sync: !!v('sync') })), ...osc('B').map((x) => ({ ...x, fine: Math.round(bi(v('freqBFine')) * 50) }))],
    pitch: targets.pitch ? { lfo1: un(v('lfoAmt')) } : {},
    filter: { type: 'lpf', slope: 24, cutoff: un(v('cutoff')), resonance: un(v('resonance')), keyTrack: track, envDepth: bi(v('filEnvAmt')), env: env('fil') },
    amp: { env: env('amp') },
    lfo: [{ wave: lfoWave[v('lfoShape')], rate: un(v('lfoFreq')), depth: un(v('lfoAmt')), targets }],
    velocity: { on: v('ampVelocity') > 0 || v('filVelocity') > 0, depths: { amp: un(v('ampVelocity')), filter: un(v('filVelocity')) } },
    extra: { family: FAMILY, model: FAMILY, preset: toBase64(d.subarray(0, PRESET_SIZE)), match: hashBytes(d.subarray(0, PRESET_SIZE)) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base.subarray ? base.subarray(0, PRESET_SIZE) : base.slice(0, PRESET_SIZE));
  d.set(MAGIC); d[4] = VERSION;
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.preset) { d.set(fromBase64(c.extra.preset).subarray(0, PRESET_SIZE)); r.mapped.push('the whole preset (same family)'); return { data: d, report: r }; }
  if (c.extra?.family === ORIG_FAMILY && c.extra.program) {
    const out = convertOriginal(fromBase64(c.extra.program).subarray(0, 16), d);
    r.mapped.push('the whole original program (converted as the unit imports it, with each LFO destination on its own switch)');
    r.approximated.push('mod delay, vibrato, detune, arpeggiator speed and the chord kept from the preset edited (the original has none)');
    return { data: out, report: tidy(r) };
  }
  const set = (k, x, what) => { if (!Number.isFinite(x)) return; s(d, k, Math.max(0, Math.min(0xffff, Math.round(x * 0xffff)))); if (what) r.mapped.push(what); };
  const setBi = (k, x, what) => { if (!Number.isFinite(x)) return; s(d, k, Math.max(0, Math.min(0xffff, Math.round(0x8000 + x * 0x7fff)))); if (what) r.mapped.push(what); };
  const oscs = (c.osc || []).filter((x) => x && x.on !== false && x.wave !== 'noise');
  ['A', 'B'].forEach((x, i) => {
    const lx = x.toLowerCase();
    for (const w of ['Saw', 'Tri', 'Sqr']) s(d, `${lx}${w}`, 0);
    const os = oscs[i];
    if (!os) { s(d, `vol${x}`, 0); return; }
    const w = /saw/.test(os.wave) ? 'Saw' : /tri|sine/.test(os.wave) ? 'Tri' : /pulse|square/.test(os.wave) ? 'Sqr' : 'Saw';
    s(d, `${lx}${w}`, 1);
    if (w === 'Sqr' && os.pulseWidth != null) set(`${lx}PW`, os.pulseWidth);
    if (Number.isFinite(os.coarse)) s(d, `freq${x}`, Math.max(0, Math.min(63, Math.round(KEY_AT + os.coarse))) << 10);
    s(d, `vol${x}`, Math.max(0, Math.min(0xffff, Math.round((os.level ?? 1) * 0x8000))));
    r.mapped.push(`oscillator ${x}`);
  });
  if ((c.osc || []).some((x) => x?.wave === 'noise')) r.dropped.push('noise (the Prophet-600 has none)');
  if (oscs.length > 2) r.dropped.push(`oscillators 3-${oscs.length}`);
  if (oscs[1] && Number.isFinite(oscs[1].fine)) setBi('freqBFine', Math.max(-1, Math.min(1, oscs[1].fine / 50)), 'oscillator B fine');
  if (oscs[0]?.sync != null) s(d, 'sync', oscs[0].sync ? 1 : 0);
  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter -> the low-pass`);
  set('cutoff', f.cutoff, 'cutoff'); set('resonance', f.resonance, 'resonance');
  if (f.keyTrack != null) { s(d, 'trackFull', f.keyTrack >= 0.75 ? 1 : 0); s(d, 'trackHalf', f.keyTrack >= 0.25 && f.keyTrack < 0.75 ? 1 : 0); r.mapped.push('key tracking'); }
  if (f.envDepth != null) setBi('filEnvAmt', Math.max(-1, Math.min(1, f.envDepth)), 'filter envelope depth');
  const fe = f.env || {};
  set('filAtt', fe.attack, 'filter attack'); set('filDec', fe.decay, 'filter decay'); set('filSus', fe.sustain, 'filter sustain'); set('filRel', fe.release, 'filter release');
  const ae = c.amp?.env || {};
  set('ampAtt', ae.attack, 'amp attack'); set('ampDec', ae.decay, 'amp decay'); set('ampSus', ae.sustain, 'amp sustain'); set('ampRel', ae.release, 'amp release');
  const v = c.voice || {};
  if (v.mode) { s(d, 'unison', v.mode === 'unison' ? 1 : 0); r.mapped.push('voice mode'); if (v.mode === 'mono' || v.mode === 'legato') { s(d, 'priority', 1); r.approximated.push(`${v.mode} -> poly with low-note priority`); } }
  if (v.portamento) set('glide', v.portamento.on === false ? 0 : v.portamento.time, 'glide');
  if (Number.isFinite(v.bendUp)) { s(d, 'bendTarget', 1); s(d, 'bendRange', Math.max(0, Math.min(15, Math.round(v.bendUp)))); r.mapped.push('bend range'); }
  const [l] = c.lfo || [];
  if (l) {
    set('lfoFreq', l.rate, 'LFO rate');
    if (l.depth != null) set('lfoAmt', l.depth, 'LFO depth');
    if (l.wave) { s(d, 'lfoShape', { square: 0, pulse: 0, triangle: 1, 'sample-hold': 2, sine: 3, saw: 5 }[l.wave] ?? 1); r.mapped.push('LFO wave'); }
    if (l.targets) { s(d, 'lfoToFreq', l.targets.pitch ? 1 : 0); s(d, 'lfoToPW', l.targets.pulseWidth ? 1 : 0); s(d, 'lfoToFil', l.targets.filter ? 1 : 0); }
  }
  if (c.velocity?.depths) { set('ampVelocity', c.velocity.depths.amp); set('filVelocity', c.velocity.depths.filter); r.mapped.push('velocity'); }
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('effects (the Prophet-600 has none)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ reading the unit's dump (it answers no request)
const DUMP_HINT = 'On the Prophet-600: hold From Tape and press 6. It sends every stored preset (about 4 s for 100).';
const cache = new WeakMap(); // g -> {at, presets: Map(n -> data)}
/** Wait for the dump the unit sends from its panel; resolve the presets it holds (Map n -> 96 bytes). */
export function listenDump(api, { first = 60000, quiet = 2500 } = {}) {
  const tr = api.g?.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive the dump.'));
  api.toast?.(DUMP_HINT, 'info');
  return new Promise((resolve, reject) => {
    const got = new Map();
    let off = null;
    let timer = setTimeout(() => { off?.(); reject(new Error('Nothing arrived: on the Prophet-600 hold From Tape and press 6.')); }, first);
    off = tr.on('sysex', (raw) => {
      if (!isPreset(raw)) return;
      const { n, data } = decodePreset(raw);
      got.set(n, data);
      clearTimeout(timer);
      timer = setTimeout(() => { off(); if (api.g) cache.set(api.g, { at: Date.now(), presets: got }); resolve(got); }, quiet);
    });
    // demo mode: the simulated unit sends its dump as if From Tape + 6 were pressed
    if (tr.sim?.dump && typeof tr._reply === 'function') tr.sim.dump().forEach((m, i) => tr._reply(m, 400 + 45 * i));
  });
}

// ------------------------------------------------------------------ demo mode
/** Preset i of the demo: the basic patch with settings of our own. */
function demoPreset(i) {
  const d = initPreset(), put = (k, v) => s(d, k, v);
  put('aSaw', i % 2 ? 0 : 1); put('aSqr', i % 2); put('aPW', 0x5000 + 0x800 * (i % 6)); put('bSaw', i % 3 ? 1 : 0); put('volB', 0x1000 * (i % 8));
  put('freqBFine', 0x8000 + 0x200 * (i % 5)); put('cutoff', 0x3800 + 0x1400 * (i % 8)); put('resonance', 0x1800 * (i % 5));
  put('filDec', 0x6000 + 0x1000 * (i % 7)); put('ampAtt', i % 4 === 3 ? 0x6000 : 0); put('ampRel', 0x3000 + 0x1000 * (i % 6)); put('unison', i % 10 === 9 ? 1 : 0);
  return d;
}
function simulate() {
  const st = { slots: Array.from({ length: PRESETS }, (_, i) => (i < 40 ? demoPreset(i) : null)), current: initPreset(), mode: 1, number: 0 };
  return {
    state: st,
    handle(b) {
      if (isPreset(b)) { const { n, data } = decodePreset(b); if (n < PRESETS) st.slots[n] = data; return null; }
      if (isOriginal(b)) { const { pp, data } = decodeOriginal(b); st.slots[pp] = unitImport(data, st.current); return null; }
      if ((b[0] & 0xf0) === 0xc0 && st.mode && b[1] < PRESETS && b[1] !== st.number && st.slots[b[1]]) { st.number = b[1]; st.current = Uint8Array.from(st.slots[b[1]]); return null; }
      if ((b[0] & 0xf0) === 0xb0) {
        const [, cc, v] = b;
        if (cc === 0 && v <= 1) st.mode = v;
        else if (st.mode && cc >= 16 && cc < 46) { const a = CP_AT(cc - 16); set16(st.current, a, (u16(st.current, a) & 0x01fc) | (v << 9)); }
        else if (st.mode && cc >= 80 && cc < 110) { const a = CP_AT(cc - 80); set16(st.current, a, (u16(st.current, a) & 0xfe00) | (v << 2)); }
        else if (st.mode && cc >= 48 && cc < 73) st.current[SP_AT(cc - 48)] = v >> (7 - STEP_BITS[cc - 48]);
      }
      return null;
    },
    /** The panel's From Tape + 6: every stored preset. */
    dump: () => st.slots.flatMap((d, n) => (d ? [presetFrame(n, d)] : [])),
  };
}

// the panel, left to right, then the keypad's additional parameters
const LAYOUT = ['Poly-Mod', 'LFO', 'Oscillator A', 'Oscillator B', 'Filter', 'Filter Envelope', 'Amplifier Envelope', 'Glide / Unison', 'Vibrato', 'Wheels', 'Velocity', 'Keyboard', 'Arpeggiator', 'Chord', 'Stored Format'].map((group) => ({ group }));
const pp2 = (i) => String(i).padStart(2, '0');
/**
 * Every parameter the controllers reach, in the unit's order (they work in preset mode only; CC 0 = 1, the mode change,
 * is not among them: the unit saves its settings then with interrupts off and loses the bytes that follow).
 */
export function allCCs(d, channel = 0) {
  const out = [];
  CONT.forEach((_, cp) => out.push(...contCCs(cp, u16(d, CP_AT(cp)), channel)));
  STEP_BITS.forEach((bits, sp) => out.push(stepCC(sp, d[SP_AT(sp)] & ((1 << bits) - 1), channel)));
  return out;
}
const wire = (bytes) => Math.ceil(bytes.length * 0.32);

async function importOriginals(api) {
  const { pickFiles } = await import('../../core/ui/dom.js');
  const files = await pickFiles('.syx,.mid', true);
  if (!files.length) return;
  const progs = [];
  for (const f of files) for (const m of sysexMessages(new Uint8Array(await f.arrayBuffer()))) if (isOriginal(m)) progs.push(decodeOriginal(m));
  if (!progs.length) { api.toast('No original Prophet-600 programs (F0 01 02) in that file.', 'warn'); return; }
  return storeOriginals(api, progs);
}
async function storeOriginals(api, progs) {
  const r = await api.form(`Import ${progs.length} original program${progs.length === 1 ? '' : 's'}`, [
    { key: 'how', label: 'How', type: 'select', value: 'convert', options: [{ value: 'convert', label: 'Converted by the editor' }, { value: 'unit', label: 'Sent as original programs (the unit converts them)' }] },
    { key: 'first', label: 'First preset (empty: each program\'s own number)', type: 'text', value: '' },
  ], 'Store', 'The editor keeps the LFO destinations and amount. The unit\'s 2.0 importer moves LFO > PW to Filter, drops LFO > Filter and the LFO amount, and keeps the sound playing\'s vibrato, delay, detune, arpeggiator speed and chord. The presets are overwritten.');
  if (!r) return;
  const typed = String(r.first ?? '').trim();
  const start = /^\d+$/.test(typed) ? Math.min(99, +typed) : null;
  const out = progs.map(({ pp, data }, i) => {
    const n = start === null ? pp : start + i;
    return n < PRESETS ? (r.how === 'unit' ? originalFrame(data, n) : presetFrame(n, convertOriginal(data))) : null;
  }).filter(Boolean);
  api.send(out);
  api.toast(`${out.length} preset${out.length === 1 ? '' : 's'} sent.`, 'good');
}

const def = {
  simulate,
  credits: { text: 'GliGli wrote this firmware for the Prophet-600 and published its source. We used it for reference and checking only; no code was copied. Thanks for both.', link: 'p600fw', href: 'https://github.com/gligli/p600fw' },
  coverage: 'Edits the presets of GliGli\'s Prophet-600 firmware 2.0 (every knob, switch and keypad parameter, the chord), live by controllers, and stores them. Reads the presets the unit dumps from its panel. Imports the original Prophet-600 programs. Checked with that firmware in an emulator, not on hardware.',
  sysex: { manufacturer: ID, deviceIdDefault: 0 },
  minGap: 20,
  // the unit writes flash with interrupts off after a stored preset (two 4.5 ms steps; a program change or a mode
  // change saves the settings: two pages): bytes arriving meanwhile are lost (check_p600g.mjs: 12 ms after the F7)
  gapAfter: (b) => (isPreset(b) || isOriginal(b) ? wire(b) + 20 : (b[0] & 0xf0) === 0xc0 || ((b[0] & 0xf0) === 0xb0 && b[1] === 0) ? 40 : 0),
  recognise: (raw) => isPreset(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === ID[0] && raw[2] === ID[1] && raw[3] === ID[2],
  isRequest: () => false,
  deviceIds: ['sequential-prophet600-gligli'],
  panelDump: { text: 'hold From Tape and press 6 ("presets dumped"): every stored preset, one message each (about 4 s for 100)', quiet: 2500 },
  describe: (raw) => {
    if (isPreset(raw)) return `GliGli P600 preset ${pp2(decodePreset(raw).n)}`;
    if (isFirmwarePage(raw)) return 'GliGli P600 firmware update page';
    return null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (!isPreset(m)) return [];
    const { n, data } = decodePreset(m);
    return [{ key: String(i), label: `Preset ${pp2(n)}`, name: '', object: 'preset', data, msgs: [m] }];
  }),
  objects: [
    {
      key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: PRESET_SIZE, init: initPreset, params: PARAMS, cols: 3, layout: LAYOUT,
      name: () => '',
      warning: () => 'Changes go out as controllers, which the unit takes in preset mode only (the Preset light on). The chord is stored only.',
      groupInfo: {
        'Oscillator A': { note: 'In 2.0 the Mixer knob is oscillator A\'s level and the Glide knob oscillator B\'s; glide is a keypad parameter.' },
        'Poly-Mod': { note: 'Sources: the filter envelope and oscillator B; destinations: oscillator A\'s pitch and the cutoff.' },
        Chord: { note: 'Unison plays these notes (held keys set them when Unison is switched on). Typed values: semitones above the root, 255 = none.' },
      },
      sendAll: { label: 'Send (to the sound playing, by controllers)', title: 'Every parameter but the chord, as controllers: the unit must be in preset mode (Preset mode below)', build: (data, ctx) => allCCs(data, ch(ctx)) },
      toSyx: (data) => presetFrame(99, data),
      fromSyx: (msgs) => { for (const m of msgs) if (isPreset(m)) return decodePreset(m).data; for (const m of msgs) if (isOriginal(m)) return convertOriginal(decodeOriginal(m).data); return null; },
      actions: [
        { label: 'Preset mode', title: 'CC 0 = 1: the unit plays the stored presets and takes the editor\'s controllers', run: (api) => api.send([[0xb0 | ch(api.ctx), 0, 1]]) },
        { label: 'Manual mode', title: 'CC 0 = 0: the unit plays its panel again', run: (api) => api.send([[0xb0 | ch(api.ctx), 0, 0]]) },
        { label: 'Import original programs...', title: 'Store original Prophet-600 programs (.syx, F0 01 02) as presets', run: (api) => importOriginals(api) },
        { label: 'Store the SCI factory set...', title: 'The original Prophet-600\'s 100 factory programs, as GliGli\'s zip holds them, into presets 00-99', run: (api) => storeOriginals(api, factoryPrograms().map((data, pp) => ({ pp, data }))) },
      ],
      slots: {
        label: 'Presets', banks: [[0, 'Presets']], count: PRESETS, slotLabel: (b, i) => pp2(i), needs: 'reply',
        fetch: async (api, b, i) => {
          const c = api.g && cache.get(api.g);
          const presets = c && Date.now() - c.at < 600000 ? c.presets : await listenDump(api);
          const d = presets.get(i);
          if (!d) throw new Error(`Preset ${pp2(i)} is empty on the unit (its dump left it out).`);
          return Uint8Array.from(d);
        },
        store: (b, i, ctx, data) => presetFrame(i, data),
        recall: (b, i, ctx) => [0xc0 | ch(ctx), i],
        writable: () => true,
        scannable: () => false, // presets have no names
        note: () => 'Edit waits for the unit\'s dump (hold From Tape, press 6) and keeps it for 10 minutes. Store writes the preset; Play selects it (preset mode; the unit ignores the preset already playing).',
      },
      toCommon, fromCommon,
    },
  ],
};

export default withFirmware(def, firmware, ['preset']);

export const _test = { CONT, CP_AT, SP_AT, simulate, toCommon, fromCommon, g, s, cache, unpack7 };
