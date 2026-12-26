// Dave Smith Instruments Evolver (2002; desktop, and the Mono Evolver Keyboard with the same program format): two
// analog and two digital (Prophet VS waveshape) oscillators, stereo analog filters and VCAs, three delay taps, a
// four-track 16-step sequencer; 4 banks of 128 programs, 32 user waveshapes. From the Evolver Operation Manual 3.2a
// (re/sequential/evolver/docs; the MIDI chapter: every program parameter, the destinations and sources) with the Poly
// Evolver Keyboard manual 1.4 for Key Mode's 24 values. The update package holds only the DSP OS (the Main PIC that
// handles MIDI is replaced as a chip), so no byte is checked against the MIDI firmware; the 1024 factory programs of
// the package (Evolver 3.0 and keyboard 1.01 sets) are read with every byte inside the editor's ranges
// (tests/dsi-evolver.test.js). docs/devices/dsi-evolver.md.
//
// SysEx (F0 01 20 01 ...): 01 pp <2 nibbles> a program parameter, 08 ss <2 nibbles> a sequencer step, 09 nn <2> a main
// parameter; 05 bank program request, 06 edit buffer request, 0E main parameters request, 10 bank program name
// request, 0B nn waveshape request; 02 bank program <220 packed> (192 bytes: 128 parameters, 64 steps), 03 <220> the
// edit buffer, 11 bank program <16> a name, 0A nn <293 packed> a waveshape (128 16-bit words, LS first), 0F <32
// nibbles> the main parameters. No NRPN.
//
// The Poly Evolver (Keyboard and Rack: four of these voices, the same programs) adds combos and its own 28 globals:
// dsi-evolver-poly.js, traced in the Poly Evolver Keyboard's Main OS 2.2, which also holds the program format: every
// one of the 192 program and step maxima here equals its tables (tools/sequential/check_pek.mjs).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { WAVES_LIST } from './sequential-prophet-vs.js';
import {
  DSI, packMS, unpackMS, named, cents, nameAt, setNameAt, OFF_ON, CLOCK_DIVIDE, LFO_SHAPES, KEY_MODES, CHANNELS, globalsFromNibbles, globalsToNibbles,
  dsiIdentity, isIdentityRequest, pitchOf,
} from './dsi-common.js';
import {
  POLY_ID, COMBO_OBJECT, SYSTEM_OBJECT, POLY_DESCRIBE, isCombo, isComboEdit, isPolyGlobals, decodeCombo, comboNameOf, comboLabel, requestCombo, simulatePoly,
  polyGlobalsFrame,
} from './dsi-evolver-poly.js';
import { evolverWavetables } from './dsi-evolver-wavetable.js';
import { dsiSysex } from './unit-setup-common.js';

export const ID = 0x20;
const FILE_VERSION = 0x01;
export const PROGRAM_BYTES = 192;
const NAME_AT = 192;
/** The editor's program: the 192 bytes the Evolver sends, then the slot's 16-character name (its own message). */
export const PROGRAM_SIZE = 208;
const H = [0xf0, DSI, ID, FILE_VERSION];

// ------------------------------------------------------------------ value lists (the manual's tables and displays)
const NOTE = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
/** Oscillator frequency 0-120: the display's notes, the first octave with no number, then -1, 0, ... (C3 = 60). */
const OSC_FREQ = Array.from({ length: 121 }, (_, v) => [v, `${NOTE[v % 12]}${v < 12 ? '' : Math.floor(v / 12) - 2}`]);
const ANALOG_SHAPES = [[0, 'Sawtooth'], [1, 'Triangle'], [2, 'Saw / Tri'], ...Array.from({ length: 100 }, (_, w) => [3 + w, `Pulse ${w}`])];
/** Digital oscillator shapes 1-128: 1-95 the Prophet VS ROM waves 32-126, 96 the Evolver's own, 97-128 the user waves. */
export const WAVESHAPES = Array.from({ length: 128 }, (_, v) => [v, `${v + 1} ${v < 95 ? WAVES_LIST[32 + v][1].replace(/^\d+ /, '') : v === 95 ? 'Evolver wave' : `User ${v - 95}`}`]);
const GLIDE = [0, 200, (v) => (v <= 100 ? String(v) : v < 200 ? `F${String(v - 99).padStart(2, '0').slice(-2)}` : 'Off')];
const B99 = [0, 198, (v) => (v === 99 ? '0' : v > 99 ? `+${v - 99}` : String(v - 99))];
const P100 = [0, 100];
const T110 = [0, 110];
const SYNC_LFO = ['32 steps', '16 steps', '8 steps', '4 steps', '2 steps', '1 step', '1/2 step', '1/4 step', '1/8 step', '1/16 step'];
const LFO_FREQ = [...Array.from({ length: 151 }, (_, v) => [v, String(v)]), ...SYNC_LFO.map((t, i) => [151 + i, t])];
const SYNC_DELAY = ['32 steps', '16 steps', '8 steps', '4 steps', '2 steps', '1 step', '1/2 step', '1/4 step', '1/8 step', '1/16 step', '6 steps', '3 steps',
  '1.5 steps', '1/2 step (05)', '1/3 step', '1/6 step'];
const DELAY_TIME = [...Array.from({ length: 151 }, (_, v) => [v, String(v)]), ...SYNC_DELAY.map((t, i) => [151 + i, t])];
const LFO_AMT = [0, 200, (v) => (v <= 100 ? String(v) : `${v - 100} key sync`)];
export const DESTS = named(['Off', 'Osc 1 Freq', 'Osc 2 Freq', 'Osc 3 Freq', 'Osc 4 Freq', 'Osc All Freq', 'Osc 1 Level', 'Osc 2 Level', 'Osc 3 Level',
  'Osc 4 Level', 'Osc All Level', 'Noise Level', 'External In Level', 'Osc 1 Pulse Width', 'Osc 2 Pulse Width', 'Osc All Pulse Width', 'FM 4 -> 3', 'FM 3 -> 4',
  'Ring Mod 4 -> 3', 'Ring Mod 3 -> 4', 'Filter Frequency', 'Filter Split', 'Resonance', 'Highpass Frequency', 'VCA Amount', 'Pan', 'Feedback Frequency',
  'Feedback Amount', 'Delay Time 1', 'Delay Time 2', 'Delay Time 3', 'Delay Time All', 'Delay Amount 1', 'Delay Amount 2', 'Delay Amount 3', 'Delay Amount All',
  'Delay Feedback 1', 'Delay Feedback 2', 'LFO 1 Freq', 'LFO 2 Freq', 'LFO 3 Freq', 'LFO 4 Freq', 'LFO All Freq', 'LFO 1 Amount', 'LFO 2 Amount', 'LFO 3 Amount',
  'LFO 4 Amount', 'LFO All Amount', 'Env 1 Amount', 'Env 2 Amount', 'Env 3 Amount', 'Env All Amount', 'Env 1 Attack', 'Env 2 Attack', 'Env 3 Attack',
  'Env All Attack', 'Env 1 Decay', 'Env 2 Decay', 'Env 3 Decay', 'Env All Decay', 'Env 1 Release', 'Env 2 Release', 'Env 3 Release', 'Env All Release',
  'Filter 1 (Left) Frequency', 'Filter 2 (Right) Frequency', 'Filter 1 (Left) Resonance', 'Filter 2 (Right) Resonance', 'Distortion']);
/** The sequencer adds 69-75. */
export const SEQ_DESTS = [...DESTS, ...named(['Clock Multiplier', 'MIDI Note Out', 'MIDI Velocity Out', 'MIDI Mod Wheel Out', 'MIDI Pressure Out',
  'MIDI Breath Out', 'MIDI Foot Out']).map(([v, t]) => [v + 69, t])];
export const SOURCES = named(['Off', 'Sequence 1', 'Sequence 2', 'Sequence 3', 'Sequence 4', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', 'Filter Envelope',
  'Amp Envelope', 'Envelope 3', 'External In Peak', 'External In Envelope Follower', 'Pitch Bend', 'Mod Wheel', 'Pressure', 'Breath', 'Foot', 'Velocity',
  'Note Number', 'Expression', 'Noise', 'Oscillator 3', 'Oscillator 4']);
const TRIGGERS = named(['All', 'Sequencer', 'MIDI', 'MIDI Reset', 'Combo', 'Combo Reset', 'External In gates envelopes', 'External In gates envelopes, resets sequencer',
  'External In gates sequencer', 'External In gates and resets sequencer', 'MIDI note plays sequence once', 'MIDI note plays once, resets on more notes',
  'External trigger plays sequence once', 'Key hit plays sequence once']);
/** Key Mode 0-23: the six priorities, plus 6 for Mono, 12 Unison 1, 18 Unison 2 (the Poly Evolver's groups; Poly 0-5). */
const KEY_MODE = [0, 1, 2, 3].flatMap((g) => KEY_MODES.map(([v, t]) => [6 * g + v, g ? `${['', 'Mono', 'Unison 1', 'Unison 2'][g]}: ${t}` : t]));
const KEY_XPOSE = [[0, 'Off'], ...Array.from({ length: 73 }, (_, i) => [i + 1, i === 36 ? '0' : i > 36 ? `+${i - 36}` : String(i - 36)])];
const PAN = named(['Full stereo', 'Mostly stereo', 'Some stereo', 'Mono', 'Some reversed', 'Mostly reversed', 'Full reversed']);
const ON_INPUT = (what) => [0, 199, (v) => (v < 100 ? `${v} ${what}` : `${v - 100} input`)];
const SHAPE_MOD = named(['Off', 'Sequence 1', 'Sequence 2', 'Sequence 3', 'Sequence 4']);

// ------------------------------------------------------------------ the program: [byte, key, label, group, values, help]
const ROWS = [
  [0, 'osc1Freq', 'Frequency', 'Oscillator 1', OSC_FREQ], [1, 'osc1Fine', 'Fine', 'Oscillator 1', [0, 100, cents]], [2, 'osc1Shape', 'Shape', 'Oscillator 1', ANALOG_SHAPES],
  [3, 'osc1Level', 'Level', 'Oscillator 1', P100], [64, 'osc1Glide', 'Glide', 'Oscillator 1', GLIDE, '1-100 glide, F02-F00 fingered (only legato notes), Off disconnects the oscillator from MIDI.'],
  [4, 'osc2Freq', 'Frequency', 'Oscillator 2', OSC_FREQ], [5, 'osc2Fine', 'Fine', 'Oscillator 2', [0, 100, cents]], [6, 'osc2Shape', 'Shape', 'Oscillator 2', ANALOG_SHAPES],
  [7, 'osc2Level', 'Level', 'Oscillator 2', P100], [68, 'osc2Glide', 'Glide', 'Oscillator 2', GLIDE], [65, 'sync', 'Sync 2 -> 1', 'Oscillator 2', OFF_ON],
  [8, 'osc3Freq', 'Frequency', 'Oscillator 3', OSC_FREQ], [9, 'osc3Fine', 'Fine', 'Oscillator 3', [0, 100, cents]], [10, 'osc3Shape', 'Waveshape', 'Oscillator 3', WAVESHAPES],
  [11, 'osc3Level', 'Level', 'Oscillator 3', P100], [72, 'osc3Glide', 'Glide', 'Oscillator 3', GLIDE], [73, 'fm43', 'FM 4 -> 3', 'Oscillator 3', P100],
  [74, 'shapeSeq3', 'Shape Sequence', 'Oscillator 3', SHAPE_MOD, 'A sequence that picks the waveshape on each step.'], [75, 'ring43', 'Ring Mod 4 -> 3', 'Oscillator 3', P100],
  [12, 'osc4Freq', 'Frequency', 'Oscillator 4', OSC_FREQ], [13, 'osc4Fine', 'Fine', 'Oscillator 4', [0, 100, cents]], [14, 'osc4Shape', 'Waveshape', 'Oscillator 4', WAVESHAPES],
  [15, 'osc4Level', 'Level', 'Oscillator 4', P100], [76, 'osc4Glide', 'Glide', 'Oscillator 4', GLIDE], [77, 'fm34', 'FM 3 -> 4', 'Oscillator 4', P100],
  [78, 'shapeSeq4', 'Shape Sequence', 'Oscillator 4', SHAPE_MOD], [79, 'ring34', 'Ring Mod 3 -> 4', 'Oscillator 4', P100],
  [69, 'slop', 'Oscillator Slop', 'Oscillators', [0, 5]], [70, 'bendRange', 'Pitch Bend Range', 'Oscillators', [0, 12]], [71, 'keyMode', 'Key Mode', 'Oscillators', KEY_MODE,
    'The priority for MIDI notes; Mono / Unison groups are the Poly Evolver\'s (the Evolver plays one voice).'],
  [55, 'keyXpose', 'Key Off / Transpose', 'Oscillators', KEY_XPOSE, 'Off ignores MIDI notes; otherwise their transposition.'],
  [60, 'noise', 'Noise Volume', 'Mixer', P100], [61, 'extIn', 'External Input Volume', 'Mixer', P100],
  [62, 'extMode', 'External Input Mode', 'Mixer', named(['Stereo', 'Left to both', 'Right to both', 'Left audio, right control'])], [63, 'inHack', 'Input Hack', 'Mixer', [0, 14]],
  [16, 'cutoff', 'Frequency', 'Filter', [0, 164], 'In semitones.'], [22, 'resonance', 'Resonance', 'Filter', P100], [23, 'filtKey', 'Keyboard Amount', 'Filter', P100],
  [80, 'poles', 'Poles', 'Filter', named(['2 Pole', '4 Pole'])], [82, 'filtAudioMod', 'Audio Modulation', 'Filter', P100],
  [83, 'filtSplit', 'Split', 'Filter', P100, 'The left / right filter separation.'], [17, 'filtEnvAmt', 'Envelope Amount', 'Filter', B99], [81, 'filtVel', 'Envelope Velocity', 'Filter', P100],
  [18, 'filtAtt', 'Attack', 'Filter Envelope', T110], [19, 'filtDec', 'Decay', 'Filter Envelope', T110], [20, 'filtSus', 'Sustain', 'Filter Envelope', P100], [21, 'filtRel', 'Release', 'Filter Envelope', T110],
  [24, 'vcaLevel', 'VCA Level', 'Amplifier', P100], [25, 'ampEnvAmt', 'Envelope Amount', 'Amplifier', P100], [89, 'ampVel', 'Envelope Velocity', 'Amplifier', P100],
  [30, 'pan', 'Output Pan', 'Amplifier', PAN], [31, 'volume', 'Program Volume', 'Amplifier', P100],
  [88, 'envShape', 'Envelope Shape', 'Amplifier', named(['Exponential', 'Linear']), 'All three envelopes.'],
  [26, 'ampAtt', 'Attack', 'Amplifier Envelope', T110], [27, 'ampDec', 'Decay', 'Amplifier Envelope', T110], [28, 'ampSus', 'Sustain', 'Amplifier Envelope', P100], [29, 'ampRel', 'Release', 'Amplifier Envelope', T110],
  [32, 'fbFreq', 'Frequency', 'Feedback', [0, 48], 'In semitones.'], [33, 'fbAmt', 'Amount', 'Feedback', P100], [34, 'grunge', 'Grunge', 'Feedback', OFF_ON],
  [35, 'delay1Time', 'Time 1', 'Delay', DELAY_TIME], [36, 'delay1Level', 'Level 1', 'Delay', P100], [99, 'delay2Time', 'Time 2', 'Delay', DELAY_TIME],
  [100, 'delay2Level', 'Level 2', 'Delay', P100], [101, 'delay3Time', 'Time 3', 'Delay', DELAY_TIME], [102, 'delay3Level', 'Level 3', 'Delay', P100],
  [37, 'delayFb1', 'Feedback 1', 'Delay', P100, 'The delay output back to the delay input.'], [38, 'delayFb2', 'Feedback 2', 'Delay', P100, 'The delay output back to the filter input.'],
  [84, 'highpass', 'Highpass Filter', 'Output', ON_INPUT('output'), '0-99 on the output; 100-199 levels 0-99 on the input.'],
  [103, 'distortion', 'Distortion', 'Output', ON_INPUT('output'), '0-99 on the output; 100-199 levels 0-99 on the input.'], [39, 'outHack', 'Output Hack', 'Output', [0, 14]],
  ...[[40, 1], [44, 2], [104, 3], [108, 4]].flatMap(([b, n]) => [[b, `lfo${n}Freq`, 'Frequency', `LFO ${n}`, LFO_FREQ], [b + 1, `lfo${n}Shape`, 'Shape', `LFO ${n}`, LFO_SHAPES],
    [b + 2, `lfo${n}Amt`, 'Amount', `LFO ${n}`, LFO_AMT, 'Over 100: the same amounts with key sync on.'], [b + 3, `lfo${n}Dest`, 'Destination', `LFO ${n}`, DESTS]]),
  [48, 'env3Amt', 'Amount', 'Envelope 3', B99], [49, 'env3Dest', 'Destination', 'Envelope 3', DESTS], [113, 'env3Vel', 'Velocity', 'Envelope 3', P100],
  [112, 'env3Del', 'Delay', 'Envelope 3', P100], [50, 'env3Att', 'Attack', 'Envelope 3', T110], [51, 'env3Dec', 'Decay', 'Envelope 3', T110],
  [52, 'env3Sus', 'Sustain', 'Envelope 3', P100], [53, 'env3Rel', 'Release', 'Envelope 3', T110],
  ...[[85, 1], [90, 2], [93, 3], [96, 4]].flatMap(([b, n]) => [[b, `mod${n}Src`, 'Source', `Mod ${n}`, SOURCES], [b + 1, `mod${n}Amt`, 'Amount', `Mod ${n}`, B99], [b + 2, `mod${n}Dest`, 'Destination', `Mod ${n}`, DESTS]]),
  ...[[114, 'peak', 'External In Peak'], [116, 'follow', 'External In Envelope Follower'], [118, 'vel', 'Velocity'], [120, 'wheel', 'Mod Wheel'], [122, 'press', 'Pressure'],
    [124, 'breath', 'Breath'], [126, 'foot', 'Foot Control']].flatMap(([b, k, l]) => [[b, `${k}Amt`, `${l} Amount`, 'Controllers', B99], [b + 1, `${k}Dest`, `${l} Destination`, 'Controllers', DESTS]]),
  [54, 'trigger', 'Trigger', 'Sequencer', TRIGGERS], [66, 'bpm', 'Program Tempo', 'Sequencer', [0, 250, (v) => (v < 30 ? `${v} (30)` : String(v))], 'BPM 30-250 (used when Use Program Tempo is on).'],
  [67, 'clockDiv', 'Clock Divide', 'Sequencer', CLOCK_DIVIDE],
  ...[1, 2, 3, 4].map((t) => [55 + t, `seq${t}Dest`, `Track ${t} Destination`, 'Sequencer', SEQ_DESTS]),
];
// the steps: 0-100, then Reset (rst); track 1 also Off (a rest)
const STEP = Array.from({ length: 101 }, (_, v) => [v, String(v)]);
for (let t = 0; t < 4; t++) for (let s = 0; s < 16; s++) ROWS.push([128 + 16 * t + s, `seq${t + 1}s${s + 1}`, `Track ${t + 1} Step ${s + 1}`, 'Sequencer Steps', [...STEP, [101, 'Reset'], ...(t ? [] : [[102, 'Off']])]]);

const sectionOf = (g) => (/^(LFO|Envelope 3|Mod \d|Controllers)/.test(g) ? 'mod' : /^(Sequencer)/.test(g) ? 'seq' : 'voice');
export const PARAMS = ROWS.map(([b, key, label, group, spec, help]) => {
  const p = { key, label, group, offset: b, size: 1, number: b, section: sectionOf(group), ...(help ? { help } : {}) };
  const q = Array.isArray(spec[0]) ? { ...p, options: spec } : { ...p, min: spec[0], max: spec[1], control: 'knob', ...(spec[2] ? { format: spec[2] } : {}) };
  return { ...q, get: (d) => d[b], set: (d, v) => { d[b] = v; } };
});
const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
const SECTIONS = [{ key: 'voice', label: 'Voice' }, { key: 'mod', label: 'Modulation' }, { key: 'seq', label: 'Sequencer' }];

// ------------------------------------------------------------------ main parameters (the globals): 0-14, 15 unused
const MAIN_ROWS = [
  [0, 'program', 'Program', 'Current'], [1, 'bank', 'Bank', 'Current', named(['1', '2', '3', '4'])],
  [2, 'volume', 'Master Volume', 'Global', P100], [3, 'transpose', 'Master Transpose', 'Global', [0, 72, (v) => (v === 36 ? '0' : v > 36 ? `+${v - 36}` : String(v - 36))]],
  [11, 'fine', 'Master Fine Tune', 'Global', [0, 100, cents]], [10, 'inGain', 'Input Gain', 'Global', named(['0 dB', '+3 dB', '+6 dB', '+9 dB', '+12 dB', '+15 dB', '+18 dB', '+21 dB', '+24 dB'])],
  [4, 'bpm', 'BPM', 'Clock', [30, 250]], [5, 'clockDiv', 'Clock Divide', 'Clock', CLOCK_DIVIDE], [6, 'useProgTempo', 'Use Program Tempo', 'Clock', OFF_ON],
  [7, 'clock', 'MIDI Clock', 'Clock', named(['Internal', 'Internal, MIDI clock out', 'MIDI clock in', 'MIDI clock in and out', 'No change (4)', 'No change (5)', 'MIDI clock in, no Start / Stop'])],
  [8, 'lockSeq', 'Lock Sequence', 'Clock', OFF_ON, 'Keep the sequence when programs change.'],
  [9, 'polyChain', 'Poly Chain', 'MIDI', named(['Normal', 'Echo all control data', 'Echo notes only'])],
  [12, 'midiRecv', 'MIDI Receive', 'MIDI', named(['Off', 'All', 'Program changes', 'Parameters'])], [13, 'midiSend', 'MIDI Transmit', 'MIDI', named(['Off', 'All', 'Program changes', 'Parameters'])],
  [14, 'channel', 'MIDI Channel', 'MIDI', CHANNELS],
];
export const MAIN = MAIN_ROWS.map(([i, key, label, group, spec]) => {
  const p = { key, label, group, offset: i, size: 1, number: i };
  const q = key === 'program' ? { ...p, ...programList({ object: 'program', count: 128, label: (v) => String(v + 1).padStart(3, '0'), bankOf: (d) => d[1] }) }
    : Array.isArray(spec[0]) ? { ...p, options: spec } : { ...p, min: spec[0], max: spec[1], control: 'knob', ...(spec[2] ? { format: spec[2] } : {}) };
  return { ...q, get: (d) => d[i], set: (d, v) => { d[i] = v; } };
});
const MAIN_COUNT = 16;

// ------------------------------------------------------------------ messages
/** The identity reply: family 20 the Evolver, 21 the Poly Evolver (its OS 2.2: F0 7E cc 06 02 01 21 01 00 00 <main
 *  0jjj nnnn> <voice> <DSP low nibble> <DSP high nibble> F7, family MS 01 where the manual has 00). */
const IDENT = dsiIdentity([ID, POLY_ID], (id) => (id === POLY_ID ? 'Poly Evolver' : 'Evolver'));
const ver = (b) => `${(b >> 4) & 7}.${b & 15}`;
export function describeIdentity(raw) {
  if (!IDENT.identity(raw)) return null;
  return raw[6] === POLY_ID ? `Poly Evolver (main OS ${ver(raw[10])}, voice OS ${ver(raw[11])}, DSP ${raw[13] & 15}.${raw[12] & 15})` : `Evolver (main OS ${raw[10]}, DSP ${raw[12]})`;
}
const nib = (v) => [v & 15, (v >> 4) & 15];
export const paramMsg = (n, v) => [...H, 0x01, n & 0x7f, ...nib(v), 0xf7];
export const stepMsg = (s, v) => [...H, 0x08, s & 0x3f, ...nib(v), 0xf7];
export const mainMsg = (n, v) => [...H, 0x09, n & 15, ...nib(v), 0xf7];
export const requestProgram = (bank, prog) => [...H, 0x05, bank & 3, prog & 0x7f, 0xf7];
export const requestEdit = () => [...H, 0x06, 0xf7];
export const requestMain = () => [...H, 0x0e, 0xf7];
export const requestName = (bank, prog) => [...H, 0x10, bank & 3, prog & 0x7f, 0xf7];
export const requestWave = (n) => [...H, 0x0b, n & 0x7f, 0xf7];
const body = (d) => packMS(d.subarray ? d.subarray(0, PROGRAM_BYTES) : d.slice(0, PROGRAM_BYTES));
export const programFrame = (d, bank, prog) => [...H, 0x02, bank & 3, prog & 0x7f, ...body(d), 0xf7];
export const editFrame = (d) => [...H, 0x03, ...body(d), 0xf7];
export const nameFrame = (d, bank, prog) => [...H, 0x11, bank & 3, prog & 0x7f, ...Array.from({ length: 16 }, (_, i) => d[NAME_AT + i] & 0x7f), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[3] === FILE_VERSION && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[4] === 0x02 && raw.length === 7 + 220 + 1;
export const isEdit = (raw) => ours(raw) && raw[4] === 0x03 && raw.length === 5 + 220 + 1;
export const isName = (raw) => ours(raw) && raw[4] === 0x11 && raw.length === 7 + 16 + 1;
export const isMain = (raw) => ours(raw) && raw[4] === 0x0f && raw.length === 5 + 32 + 1;
export const isWave = (raw) => ours(raw) && raw[4] === 0x0a && raw.length === 6 + 293 + 1;
/** A program or edit buffer message as the editor's 208 bytes (the name left blank). */
export function decodeProgram(raw) {
  const d = new Uint8Array(PROGRAM_SIZE).fill(32, NAME_AT);
  if (isProgram(raw)) { d.set(unpackMS(raw.slice(7, -1), PROGRAM_BYTES)); return { bank: raw[5], prog: raw[6], data: d }; }
  if (isEdit(raw)) { d.set(unpackMS(raw.slice(5, -1), PROGRAM_BYTES)); return { data: d }; }
  throw new Error('Not an Evolver program message.');
}
export const nameOfMsg = (raw) => String.fromCharCode(...Array.from(raw.slice(7, 23), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export const decodeMain = (raw) => globalsFromNibbles(raw.slice(1), MAIN_COUNT);
export const nameOf = (d) => nameAt(d, NAME_AT);
export const setName = (d, t) => setNameAt(d, NAME_AT, t);
/** A waveshape message: its number and 128 signed 16-bit samples. */
export function decodeWave(raw) {
  const b = unpackMS(raw.slice(6, -1), 256);
  return { n: raw[5], samples: Int16Array.from({ length: 128 }, (_, i) => (b[2 * i] | (b[2 * i + 1] << 8)) << 16 >> 16) };
}
export function waveFrame(n, samples) {
  const b = new Uint8Array(256);
  samples.forEach((v, i) => { const w = Math.max(-32768, Math.min(32767, Math.round(v))) & 0xffff; b[2 * i] = w & 0xff; b[2 * i + 1] = w >> 8; });
  return [...H, 0x0a, n & 0x7f, ...packMS(b), 0xf7];
}

/** Program 128's kind of start: an open sawtooth on oscillator 1, the amp envelope held, the sequencer off. As in the
 *  factory banks' Basic Program, the oscillators at 24 with a transposition of -24: a key plays its own pitch. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const [k, v] of [['osc1Freq', 24], ['osc1Fine', 50], ['osc1Level', 100], ['osc2Freq', 24], ['osc2Fine', 50], ['osc3Freq', 24], ['osc3Fine', 50], ['osc4Freq', 24],
    ['osc4Fine', 50], ['cutoff', 164], ['filtEnvAmt', 99], ['ampEnvAmt', 100], ['ampSus', 100], ['volume', 100], ['pan', 3], ['env3Amt', 99], ['bendRange', 2],
    ['keyXpose', 13], ['bpm', 120], ['clockDiv', 6], ['trigger', 2], ...[1, 2, 3, 4].map((n) => [`mod${n}Amt`, 99]),
    ...['peak', 'follow', 'vel', 'wheel', 'press', 'breath', 'foot'].map((k) => [`${k}Amt`, 99])]) BY_KEY.get(k).set(d, v);
  setName(d, 'Basic Program');
  return d;
}

// ------------------------------------------------------------------ translator (family "dsi-evolver")
const FAMILY = 'dsi-evolver';
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
// An oscillator's frequency (0 = 8 Hz, MIDI note 0's pitch) and the key's note (transposed by Key Off / Transpose) add up:
// a key plays its own pitch where the two settings cancel. With the keys off the pitch stands still: given as middle C hears it.
const MIDDLE_C = 60, XPOSE_0 = 37;
function toCommon(d) {
  const g = (k) => BY_KEY.get(k).get(d);
  const keys = g('keyXpose'), fixed = keys ? {} : { keyTrack: 0 };
  const pitch = (n) => ({ coarse: g(`osc${n}Freq`) + (keys ? keys - XPOSE_0 : -MIDDLE_C), fine: g(`osc${n}Fine`) - 50, ...fixed });
  const osc = [1, 2].map((n) => { const s = g(`osc${n}Shape`); return { wave: s === 1 ? 'triangle' : s >= 3 ? 'pulse' : 'saw', level: u(g(`osc${n}Level`), 100), ...pitch(n), ...(s >= 3 ? { pulseWidth: u(s - 3, 99) } : {}) }; })
    .concat([3, 4].map((n) => ({ wave: 'wavetable', level: u(g(`osc${n}Level`), 100), ...pitch(n), extra: { waveshape: g(`osc${n}Shape`) + 1 } })))
    .filter((o) => o.level > 0);
  if (g('noise')) osc.push({ wave: 'noise', level: u(g('noise'), 100) });
  const env = (p) => ({ attack: u(g(`${p}Att`), 110), decay: u(g(`${p}Dec`), 110), sustain: u(g(`${p}Sus`), 100), release: u(g(`${p}Rel`), 110) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
    voice: { mode: 'mono', portamento: { on: g('osc1Glide') > 0 && g('osc1Glide') < 200, time: u(Math.min(100, g('osc1Glide')), 100) } },
    osc, ...(g('sync') ? { pitch: { sync: true } } : {}),
    filter: { type: 'lpf', slope: g('poles') ? 24 : 12, cutoff: u(g('cutoff'), 164), resonance: u(g('resonance'), 100), keyTrack: u(g('filtKey'), 100), envDepth: (g('filtEnvAmt') - 99) / 99, env: env('filt') },
    amp: { level: u(g('volume'), 100), env: env('amp') },
    lfo: [{ wave: ['triangle', 'saw', 'saw', 'square', 'random'][g('lfo1Shape')] || 'triangle', rate: u(Math.min(150, g('lfo1Freq')), 150) }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (k, v, what) => { if (!Number.isFinite(v)) return; const p = BY_KEY.get(k); const max = p.options ? Math.max(...p.options.map(([x]) => x)) : p.max; p.set(d, Math.max(p.options ? 0 : p.min, Math.min(max, Math.round(v)))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise');
  // the transposition that lets every oscillator reach its pitch: -24 as in the Basic Program, -36 for lower ones
  const lowest = Math.min(0, ...oscs.map((o) => pitchOf(o).coarse ?? 0)), zero = lowest < -24 ? 36 : 24;
  if (oscs.length) set('keyXpose', XPOSE_0 - zero);
  const tune = (n, o) => { const p = pitchOf(o); set(`osc${n}Freq`, zero + (p.coarse ?? 0)); if (p.fine != null) set(`osc${n}Fine`, 50 + p.fine); };
  const analog = oscs.filter((o) => o.wave !== 'wavetable').slice(0, 2), digital = oscs.filter((o) => o.wave === 'wavetable').slice(0, 2);
  [1, 2].forEach((n, i) => {
    const o = analog[i];
    if (!o) { set(`osc${n}Level`, 0); return; }
    set(`osc${n}Shape`, o.wave === 'pulse' || o.wave === 'square' ? 3 + Math.round((o.pulseWidth ?? 0.5) * 99) : o.wave === 'triangle' || o.wave === 'sine' ? 1 : 0, `oscillator ${n}`);
    set(`osc${n}Level`, (o.level ?? 1) * 100);
    tune(n, o);
  });
  [3, 4].forEach((n, i) => {
    const o = digital[i];
    if (!o) { set(`osc${n}Level`, 0); return; }
    if (o.extra?.waveshape) set(`osc${n}Shape`, o.extra.waveshape - 1);
    set(`osc${n}Level`, (o.level ?? 1) * 100, `waveshape oscillator ${n}`);
    tune(n, o);
  });
  const noise = (c.osc || []).find((o) => o?.wave === 'noise');
  set('noise', noise ? (noise.level ?? 1) * 100 : 0, noise ? 'noise' : null);
  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter -> the low-pass`);
  set('cutoff', (f.cutoff ?? 1) * 164, 'cutoff'); set('resonance', (f.resonance ?? 0) * 100, 'resonance');
  if (f.slope) set('poles', f.slope >= 24 ? 1 : 0);
  if (f.keyTrack != null) set('filtKey', f.keyTrack * 100, 'key tracking');
  if (f.envDepth != null) set('filtEnvAmt', 99 + f.envDepth * 99, 'filter envelope depth');
  for (const [p, e] of [['filt', f.env], ['amp', c.amp?.env]]) if (e) for (const [s, k, m] of [['attack', 'Att', 110], ['decay', 'Dec', 110], ['sustain', 'Sus', 100], ['release', 'Rel', 110]]) if (e[s] != null) set(`${p}${k}`, e[s] * m, `${p === 'filt' ? 'filter' : 'amp'} ${s}`);
  if (c.amp?.level != null) set('volume', c.amp.level * 100, 'level');
  if (c.voice?.mode && c.voice.mode !== 'mono') r.approximated.push(`${c.voice.mode} -> mono (one voice)`);
  if (c.voice?.portamento) { const t = c.voice.portamento.on === false ? 0 : (c.voice.portamento.time ?? 0) * 100; for (const n of [1, 2, 3, 4]) set(`osc${n}Glide`, t, n === 1 ? 'glide' : null); }
  const [l] = c.lfo || [];
  if (l) { set('lfo1Freq', (l.rate ?? 0) * 150, 'LFO rate'); if (l.wave) set('lfo1Shape', { triangle: 0, sine: 0, saw: 2, square: 3, pulse: 3, random: 4 }[l.wave] ?? 0); }
  if (c.effects?.delay?.level) r.approximated.push('the delay as the Evolver\'s tap 1 is not set (kept as the base program has it)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
const INIT_MAIN = () => Uint8Array.of(0, 0, 100, 36, 120, 6, 1, 0, 0, 0, 0, 50, 1, 1, 0, 0);
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), names: new Map(), main: INIT_MAIN(), waves: new Map() };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${b + 1}-${p + 1}`); return d; })();
  return {
    state: st,
    handle(b) {
      // the demo is a Poly Evolver Keyboard (OS 2.2) so that every page has data; it answers the globals request with
      // both formats (a unit sends one: the Evolver's 16 main parameters or the Poly Evolver's 28 globals)
      if (isIdentityRequest(b)) return [[0xf0, 0x7e, 0x7f, 0x06, 0x02, DSI, POLY_ID, 0x01, 0, 0, 0x22, 0x22, 5, 3, 0xf7]];
      if (!ours(b)) return null;
      const cmd = b[4];
      const poly = simulatePoly(st, b);
      if (poly) return poly;
      if (cmd === 0x0e) return [[...H, 0x0f, ...globalsToNibbles(st.main), 0xf7], polyGlobalsFrame(st.poly)];
      if (cmd === 0x05) return [programFrame(slot(b[5], b[6]), b[5], b[6])];
      if (cmd === 0x10) { const d = slot(b[5], b[6]); if (st.names.has(`${b[5]}:${b[6]}`)) setName(d, st.names.get(`${b[5]}:${b[6]}`)); return [nameFrame(d, b[5], b[6])]; }
      if (cmd === 0x06) return [editFrame(st.edit)];
      if (cmd === 0x0b) return [waveFrame(b[5], st.waves.get(b[5]) || Int16Array.from({ length: 128 }, (_, i) => Math.round(Math.sin((i / 128) * 2 * Math.PI) * 2047 * 16)))];
      if (cmd === 0x01) st.edit[b[5]] = b[6] | (b[7] << 4);
      if (cmd === 0x08) st.edit[128 + b[5]] = b[6] | (b[7] << 4);
      if (cmd === 0x09) st.main[b[5]] = b[6] | (b[7] << 4);
      if (isProgram(b)) { const { bank, prog, data } = decodeProgram(b); st.slots.set(`${bank}:${prog}`, data); }
      if (isEdit(b)) st.edit = decodeProgram(b).data;
      if (isName(b)) st.names.set(`${b[5]}:${b[6]}`, nameOfMsg(b));
      if (isWave(b)) { const w = decodeWave(b); if (w.n >= 96) st.waves.set(w.n, w.samples); }
      return null;
    },
  };
}

const BANKS = [[0, 'Bank 1'], [1, 'Bank 2'], [2, 'Bank 3'], [3, 'Bank 4']];
const progLabel = (b, i) => `${b + 1}-${String(i + 1).padStart(3, '0')}`;
const LAYOUT = ['Oscillator 1', 'Oscillator 2', 'Oscillator 3', 'Oscillator 4', 'Oscillators', 'Mixer', 'Filter', 'Filter Envelope', 'Amplifier', 'Amplifier Envelope',
  'Feedback', 'Delay', 'Output', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', 'Envelope 3', 'Mod 1', 'Mod 2', 'Mod 3', 'Mod 4', 'Controllers', 'Sequencer']
  .map((group) => ({ group })).concat([{ group: 'Sequencer Steps', wide: true }]);
const stepGrid = {
  wide: true,
  pattern: ({ params }) => ({
    length: 16, stepLabel: (i) => String(i + 1),
    lanes: [1, 2, 3, 4].map((t) => ({
      label: `Track ${t}`, kind: 'bar', min: 0, max: t === 1 ? 102 : 101, zero: 0, names: t === 1 ? { 101: 'Reset', 102: 'Off' } : { 101: 'Reset' },
      steps: Array.from({ length: 16 }, (_, s) => params.find((p) => p.key === `seq${t}s${s + 1}`)),
    })),
  }),
};
async function fetchSlot(api, b, i) {
  const d = await api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[5] === b && raw[6] === i, (raw) => decodeProgram(raw).data);
  const name = await api.request(requestName(b, i), (raw) => isName(raw) && raw[5] === b && raw[6] === i, nameOfMsg);
  setName(d, name);
  return d;
}

/** The panel's Start/Stop and Reset buttons (the manual's SysEx table). The Poly Evolver's OS drops 12 (0xD06E). */
const button = (cmd) => () => [[...H, cmd, 0xf7]];
export const startStop = button(0x12), resetSequencer = button(0x04);
const SEQ_ACTIONS = [
  { label: 'Start / stop sequencer', title: 'Presses the START/STOP button: starts the sequencer, or stops it when it runs. The Poly Evolver does not take it', run: (api) => api.send(startStop()) },
  { label: 'Reset sequencer', title: 'Presses the RESET button: back to step 1. When the sequencer is stopped, all notes go off', run: (api) => api.send(resetSequencer()) },
];

export default {
  simulate,
  unitSetup: [dsiSysex('GLOBAL, page 6', 'MIDI SysEx', { when: 'Poly Evolver' })],
  coverage: 'Edits the Evolver programs live (all 128 parameters). Reads and stores the 512 programs, the main parameters, the 32 user waveshapes, and the Poly Evolver\'s 384 combos and globals. From the Evolver manual and the 1024 factory programs: its Main OS is not in its update.',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: IDENT.identity,
  describeIdentity,
  minGap: 15,
  recognise: (raw) => isProgram(raw) || isEdit(raw) || isCombo(raw) || isComboEdit(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID,
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e, 0x10, 0x0b, 0x21, 0x38].includes(raw[4]),
  // the shared wavetable tools (core/wavetable/hook.js) on the user waveshapes 97-128
  wavetables: evolverWavetables({ requestWave, waveFrame, decodeWave, isWave }),
  pages: [{
    key: 'waves', label: 'Waveshapes', icon: '∿',
    view: (root, g) => {
      let v = null;
      import('./dsi-evolver-waves.js').then((m) => { v = m.wavesView(root, g); }).catch((err) => g.error(err, 'Waveshapes page'));
      return { destroy: () => v?.destroy?.() };
    },
  }],
  describe: (raw) => {
    if (!ours(raw)) return null;
    if (isProgram(raw)) return `Evolver program ${progLabel(raw[5], raw[6])}`;
    if (isEdit(raw)) return 'Evolver edit buffer';
    if (isName(raw)) return `Evolver name ${progLabel(raw[5], raw[6])} ${nameOfMsg(raw)}`;
    if (isWave(raw)) return `Evolver waveshape ${raw[5] + 1}`;
    if (isCombo(raw)) return `Poly Evolver combo ${comboLabel(raw[5], raw[6])} ${comboNameOf(decodeCombo(raw).data)}`;
    if (isComboEdit(raw)) return `Poly Evolver combo edit buffer ${comboNameOf(decodeCombo(raw).data)}`;
    if (isPolyGlobals(raw)) return 'Poly Evolver globals';
    return { 0x01: 'Evolver program parameter', 0x08: 'Evolver sequencer step', 0x09: 'Evolver main parameter', 0x05: 'Evolver program request', 0x06: 'Evolver edit buffer request',
      0x0e: 'Evolver main parameters request', 0x0f: 'Evolver main parameters', 0x10: 'Evolver name request', 0x0b: 'Evolver waveshape request', 0x12: 'Evolver Start/Stop button', 0x04: 'Evolver Reset button', ...POLY_DESCRIBE }[raw[4]] ?? null;
  },
  libraryItems: (msgs) => {
    const names = new Map(msgs.filter(isName).map((m) => [`${m[5]}:${m[6]}`, nameOfMsg(m)]));
    return msgs.flatMap((m, i) => {
      if (isCombo(m) || isComboEdit(m)) {
        const r = decodeCombo(m);
        return [{ key: String(i), label: r.bank != null ? `Combo ${comboLabel(r.bank, r.combo)}` : 'Combo edit buffer', name: comboNameOf(r.data), object: 'combo', data: r.data, msgs: [m] }];
      }
      if (!isProgram(m) && !isEdit(m)) return [];
      const r = decodeProgram(m);
      const name = r.bank != null ? names.get(`${r.bank}:${r.prog}`) : null;
      if (name) setName(r.data, name);
      return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }];
    });
  },
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS,
      name: nameOf,
      nameField: { length: 16, help: '16 characters, ASCII 32-126; stored with the program (Store), the edit buffer has none', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t) },
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v) => (p.offset < 128 ? paramMsg(p.offset, v) : stepMsg(p.offset - 128, v)),
      sendAll: { label: 'Send to the edit buffer', build: (data) => editFrame(data) },
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      groupInfo: { 'Sequencer Steps': stepGrid },
      slots: {
        label: 'Programs', banks: BANKS, count: 128, slotLabel: progLabel, needs: 'reply',
        fetch: fetchSlot,
        fetchName: (api, b, i) => api.request(requestName(b, i), (raw) => isName(raw) && raw[5] === b && raw[6] === i, nameOfMsg),
        store: (b, i, ctx, data) => [programFrame(data, b, i), nameFrame(data, b, i)],
        recall: (b, i, ctx) => [[0xb0 | ((ctx?.channel ?? 0) & 15), 0x20, b], [0xc0 | ((ctx?.channel ?? 0) & 15), i]],
        writable: () => true,
        note: () => 'Edit reads a program and its name; Store writes the editor\'s program and name into the slot; Play selects it (bank select CC 32, then the program change).',
      },
      actions: SEQ_ACTIONS,
      toCommon, fromCommon,
    },
    {
      key: 'global', page: 'Main', icon: '⚙', label: 'Main parameters', size: MAIN_COUNT, init: INIT_MAIN, params: MAIN, cols: 2, namesFrom: ['program'],
      name: () => '',
      request: () => requestMain(), match: isMain, decode: decodeMain,
      sendParam: (p, v) => mainMsg(p.offset, v),
      warning: () => 'The Evolver\'s (desktop and Mono Evolver Keyboard). A Poly Evolver has its own globals: see Poly Global.',
      groupInfo: { Current: { note: 'The program playing: changing it selects another program.' } },
    },
    COMBO_OBJECT,
    SYSTEM_OBJECT,
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Main parameters', bytes: () => requestMain(), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 128 }, (_, i) => [
      { label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.1, accept: (raw) => isProgram(raw) && raw[5] === b && raw[6] === i, entry: label },
      { label: `Name ${progLabel(b, i)}`, bytes: () => requestName(b, i), expect: 1, timeout: 3000, seconds: 0.05, accept: (raw) => isName(raw) && raw[5] === b && raw[6] === i, entry: label, separate: true },
    ]).flat()),
    ...Array.from({ length: 32 }, (_, k) => ({ label: `Waveshape ${97 + k}`, bytes: () => requestWave(96 + k), expect: 1, timeout: 3000, seconds: 0.1, accept: (raw) => isWave(raw) && raw[5] === 96 + k, entry: 'Waveshapes' })),
    // Poly Evolver only: its combos (the OS loads each into its combo edit buffer to send it)
    ...[0, 1, 2].flatMap((b) => Array.from({ length: 128 }, (_, i) => ({
      label: `Combo ${comboLabel(b, i)}`, bytes: () => requestCombo(b, i), expect: 1, timeout: 3000, seconds: 0.1, group: 'Combos (Poly Evolver)', optional: true,
      accept: (raw) => isCombo(raw) && raw[5] === b && raw[6] === i, entry: `Combo bank ${b + 1}`,
    }))),
    { label: 'Main parameters / Poly Evolver globals', bytes: () => requestMain(), expect: 1, timeout: 3000, seconds: 0.1, accept: (raw) => isMain(raw) || isPolyGlobals(raw) },
  ],
};

export const _test = { ROWS, BY_KEY, MAIN_ROWS, simulate, toCommon, fromCommon };
