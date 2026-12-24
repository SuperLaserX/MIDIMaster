// Korg minilogue (OS 2.01): 200 programs of a four voice analog synthesizer with a 16 step sequencer and motion, the global
// settings and the user tunings. Checked against its own system program in an emulator (docs/devices/korg-minilogue.md). The
// code is shared with its family: korg-logue-*.js.

import { ten, pick, byte, list, range, plus, ct, near, pitchEgCents, egPercent, lfoSync, OFF_ON, WAVES, FEET, TRACK, PITCH, SCALES } from './korg-logue-params.js';
import { logueDevice } from './korg-logue-def.js';

const CHORDS = ['5th', 'sus2', 'm', 'Maj', 'sus4', 'm7', '7', '7sus4', 'Maj7', 'aug', 'dim', 'm7b5', 'mMaj7', 'Maj7b5'];
const DELAYS = ['1/192', '1/128', '1/64', '1/48', '1/32', '1/24', '1/16', '1/12', '1/8', '1/6', '3/16', '1/4'];
const ARPS = ['MANUAL 1', 'MANUAL 2', 'RISE 1', 'RISE 2', 'FALL 1', 'FALL 2', 'RISE FALL 1', 'RISE FALL 2', 'POLY 1', 'POLY 2', 'RANDOM 1', 'RANDOM 2', 'RANDOM 3'];
const detune = (v) => `${(Math.trunc((v * 256) / 1023) * 0x3200) >> 16} Ct`;
/** What the VOICE MODE DEPTH knob sets in each mode. */
export const DEPTH = [
  ['Invert', (v) => String((v * 9) >> 10)], ['Detune', detune], ['Detune', detune], ['Sub', String], ['Chord', (v) => CHORDS[(v * 14) >> 10]],
  ['Delay', (v) => DELAYS[(v * 12) >> 10]], ['Type', (v) => ARPS[(v * 13) >> 10]], ['Depth', String],
];
const ASSIGN = [[77, 'PITCH BEND'], [78, 'GATE TIME'], [17, 'VCO1 PITCH'], [18, 'VCO1 SHAPE'], [21, 'VCO2 PITCH'], [22, 'VCO2 SHAPE'], [25, 'CROSS MOD DEPTH'], [26, 'VCO2 PITCH EG INT'], [29, 'VCO1 LEVEL'], [30, 'VCO2 LEVEL'], [31, 'NOISE LEVEL'], [32, 'CUTOFF'], [33, 'RESONANCE'], [34, 'FILTER EG INT'],
  [40, 'AMP EG ATTACK'], [41, 'AMP EG DECAY'], [42, 'AMP EG SUSTAIN'], [43, 'AMP EG RELEASE'], [44, 'EG ATTACK'], [45, 'EG DECAY'], [46, 'EG SUSTAIN'], [47, 'EG RELEASE'], [48, 'LFO RATE'], [49, 'LFO INT'], [56, 'HPF CUTOFF'], [57, 'DELAY TIME'], [58, 'FEEDBACK'], [59, 'PORTAMENTO'], [71, 'VOICE MODE DEPTH']];
const SWITCHES = [[19, 'VCO1 OCTAVE'], [20, 'VCO1 WAVE'], [23, 'VCO2 OCTAVE'], [24, 'VCO2 WAVE'], [27, 'SYNC'], [28, 'RING'], [35, 'VEL TRACK'], [36, 'KBD TRACK'], [37, 'CUTOFF TYPE'], [50, 'LFO TARGET'], [51, 'LFO EG MOD'], [52, 'LFO TYPE'], [53, 'OUTPUT ROUTING']];
const SW = { control: 'switch' }, SOUND = [
  pick('v1oct', 'Octave', 'VCO1', 52, 4, 2, FEET, 48), pick('v1wave', 'Wave', 'VCO1', 52, 6, 2, WAVES, 50), ten('v1pitch', 'Pitch', 'VCO1', 20, 52, 0, 34, PITCH), ten('v1shape', 'Shape', 'VCO1', 21, 52, 2, 36),
  pick('v2oct', 'Octave', 'VCO2', 53, 4, 2, FEET, 49), pick('v2wave', 'Wave', 'VCO2', 53, 6, 2, WAVES, 51), ten('v2pitch', 'Pitch', 'VCO2', 22, 53, 0, 35, PITCH), ten('v2shape', 'Shape', 'VCO2', 23, 53, 2, 37),
  ten('xmod', 'Cross Mod Depth', 'VCO2', 24, 54, 0, 41), ten('v2eg', 'Pitch EG Int', 'VCO2', 25, 54, 2, 42, { format: (v) => ct(pitchEgCents(v)), parse: near(pitchEgCents) }), pick('sync', 'Sync', 'VCO2', 55, 0, 1, OFF_ON, 80, SW), pick('ring', 'Ring', 'VCO2', 55, 1, 1, OFF_ON, 81, SW),
  ten('v1level', 'VCO1', 'Mixer', 26, 54, 4, 39), ten('v2level', 'VCO2', 'Mixer', 27, 54, 6, 40), ten('noise', 'Noise', 'Mixer', 28, 55, 2, 33),
  ten('cutoff', 'Cutoff', 'Filter', 29, 55, 4, 43), ten('resonance', 'Resonance', 'Filter', 30, 55, 6, 44), ten('egint', 'EG Int', 'Filter', 31, 56, 0, 45, { format: (v) => `${plus(egPercent(v))}%`, parse: near(egPercent) }),
  pick('slope', 'Type', 'Filter', 56, 6, 1, list('2-POLE', '4-POLE'), 84), pick('keytrack', 'Keyboard Track', 'Filter', 56, 4, 2, TRACK, 83), pick('veltrack', 'Velocity Track', 'Filter', 56, 2, 2, TRACK, 82),
  ...['Attack', 'Decay', 'Sustain', 'Release'].map((l, i) => ten(`amp${l[0]}`, l, 'Amp EG', 34 + i, 57, 2 * i, 16 + i)), ...['Attack', 'Decay', 'Sustain', 'Release'].map((l, i) => ten(`eg${l[0]}`, l, 'EG', 38 + i, 58, 2 * i, 20 + i)),
  pick('lfowave', 'Wave', 'LFO', 60, 0, 2, WAVES, 58), pick('lfomod', 'EG Mod', 'LFO', 59, 6, 2, list('OFF', 'RATE', 'DEPTH'), 57), ten('lforate', 'Rate', 'LFO', 42, 59, 0, 24, { dynamic: (d) => (d[69] & 2 ? { format: lfoSync } : {}) }), ten('lfoint', 'Int', 'LFO', 43, 59, 2, 26), pick('lfotarget', 'Target', 'LFO', 59, 4, 2, list('CUTOFF', 'SHAPE', 'PITCH'), 56),
  ten('hpf', 'Hi Pass Cutoff', 'Delay', 49, 62, 2, 29), ten('time', 'Time', 'Delay', 50, 62, 4, 30), ten('feedback', 'Feedback', 'Delay', 51, 62, 6, 31), pick('routing', 'Output Routing', 'Delay', 60, 6, 2, list('BYPASS', 'PRE FILTER', 'POST FILTER'), 88),
  pick('mode', 'Voice Mode', 'Voice Mode', 64, 0, 3, list('POLY', 'DUO', 'UNISON', 'MONO', 'CHORD', 'DELAY', 'ARP', 'SIDE CHAIN'), undefined, { relayout: true }),
  ten('depth', 'Depth', 'Voice Mode', 70, 64, 4, 27, { dynamic: (d) => ({ label: DEPTH[d[64] & 7][0], format: DEPTH[d[64] & 7][1] }) }),
  pick('octave', 'Octave', 'Voice Mode', 73, 0, 3, range(5, (i) => [i, plus(i - 2)]), undefined, { help: 'The OCTAVE switch of the keyboard.' }),
], cent50 = { bias: 50, start: 0, format: (v) => `${plus(v)} Cent` };
const EDIT = [
  byte('assign', 'Slider Assign', 'Slider', 72, 17, 78, { options: ASSIGN }), byte('range', 'Slider Range', 'Slider', 76, -100, 100, { bias: 100, start: 100, format: (v) => `${plus(v)}%` }),
  pick('bendup', 'Bend Range (+)', 'Slider', 66, 0, 4, undefined, undefined, { min: 1, max: 12, format: (v) => `${v} Note` }), pick('benddown', 'Bend Range (-)', 'Slider', 66, 4, 4, undefined, undefined, { min: 1, max: 12, format: (v) => `${v} Note` }),
  pick('lfobpm', 'LFO BPM Sync', 'LFO', 69, 1, 1, OFF_ON, undefined, SW), pick('lfokey', 'LFO Key Sync', 'LFO', 69, 0, 1, OFF_ON, undefined, SW), pick('lfovoice', 'LFO Voice Sync', 'LFO', 69, 2, 1, OFF_ON, undefined, SW),
  byte('porta', 'Portamento Time', 'Other', 61, 0, 128, { control: 'knob', format: (v) => (v ? String(v - 1) : 'Off') }), pick('portamode', 'Portamento Mode', 'Other', 69, 4, 1, list('Auto', 'On')), pick('portabpm', 'Portamento BPM', 'Other', 69, 3, 1, OFF_ON, undefined, SW),
  byte('ampvel', 'Amp Velocity', 'Other', 33, 0, 127, { control: 'knob' }), byte('level', 'Program Level', 'Other', 71, -25, 25, { bias: 102, format: plus }),
  byte('scale', 'Microtuning', 'Pitch', 78, 0, 139, { options: SCALES, control: 'list', start: 0 }), byte('scalekey', 'Scale Key', 'Pitch', 79, -12, 12, { bias: 12, start: 0, format: (v) => `${plus(v)} Note` }), byte('tuning', 'Program Tuning', 'Pitch', 77, -50, 50, cent50), byte('transpose', 'Transpose', 'Pitch', 81, -12, 12, { bias: 12, start: 0, format: (v) => `${plus(v)} Note` }),
];
const KEYTRIG = pick('keytrig', 'Key Trig', 'Sequencer', 80, 0, 1, OFF_ON, undefined, { ...SW, generator: false, help: 'KEY TRIG/HOLD: a key starts the sequence and moves its pitch.' });
const at = (section, l) => l.map((p) => ({ ...p, section }));

const G = (key, label, group, offset, options, x = {}) => ({ key, label, group, offset, options, ...x });
const ONOFF1 = [[1, 'Off'], [2, 'On']], UNIT = list('16th Note', '8th Note'), EDGE = list('Rise', 'Fall');
const GLOBAL = [
  { key: 'tune', label: 'Master Tune', group: 'Global 1', offset: 4, signed: true, min: -50, max: 50, format: (v) => `${plus(v)} Cent` }, { key: 'transpose', label: 'Transpose', group: 'Global 1', offset: 5, signed: true, min: -12, max: 12, format: (v) => `${plus(v)} Note` },
  G('knob', 'Knob Mode', 'Global 2', 7, list('Jump', 'Catch', 'Scale')), G('audio', 'Audio In', 'Global 2', 8, OFF_ON, SW), G('local', 'Local SW', 'Global 2', 18, OFF_ON, SW), G('velocity', 'Velocity Curve', 'Global 2', 6, [...range(8, (i) => [i, `Type ${i + 1}`]), [8, 'Const 127']]),
  G('syncinunit', 'Sync In Unit', 'Global 3', 10, UNIT), G('syncoutunit', 'Sync Out Unit', 'Global 3', 13, UNIT), G('syncinpol', 'Sync In Polarity', 'Global 3', 12, EDGE), G('syncoutpol', 'Sync Out Polarity', 'Global 3', 11, EDGE),
  G('channel', 'MIDI Ch', 'Global 4', 17, range(16, (i) => [i, String(i + 1)])), G('clock', 'Clock Source', 'Global 4', 9, list('Auto (USB)', 'Auto (MIDI)', 'Internal')), G('route', 'MIDI Route', 'Global 4', 16, list('USB+MIDI', 'USB')),
  G('rxtransport', 'En Rx Transport', 'Global 5', 32, ONOFF1, SW), ...[['rxprog', 'En Rx Prog Chg', 33], ['rxcc', 'En Rx CC', 34], ['rxbend', 'En Rx PitchBend', 35], ['txprog', 'En Tx Prog Chg', 36], ['txcc', 'En Tx CC', 37], ['txbend', 'En Tx PitchBend', 38]].map(([k, l, o]) => G(k, l, 'Global 5', o, ONOFF1, SW)),
  G('disp', 'Parameter Disp', 'Global 6', 26, [[1, 'Normal'], [2, 'All']]), { key: 'brightness', label: 'Brightness', group: 'Global 6', offset: 24, bias: -1, min: 1, max: 10 }, G('off', 'Auto Power Off', 'Global 6', 25, OFF_ON, SW), G('scope', 'Oscilloscope', 'Global 6', 27, list('Disable', 'Enable'), SW),
];

/** A plain sound of our own: one saw through an open filter, sixteen empty steps. */
function initProgram(P) {
  const d = new Uint8Array(448), put = (k, v) => P.put(d, k, v);
  d.set([0x50, 0x52, 0x4f, 0x47]); d[60] = 0x3c; d[64] = 0xc8; d[69] = 0xe0; d[73] = 0xf8; d.fill(255, 82, 96); d.set([0x53, 0x45, 0x51, 0x44], 96); d[63] = 0xfc; d[65] = 15; d[102] = 2; d[67] = 255; d[68] = 255; d[74] = 255; d[75] = 255;
  for (const [k, v] of Object.entries({ v1oct: 1, v2oct: 1, v1wave: 2, v2wave: 2, v1pitch: 512, v2pitch: 512, v2eg: 512, v1level: 1023, cutoff: 1023, egint: 512, slope: 1, ampD: 512, ampS: 1023, egD: 512, lforate: 512, lfowave: 1, lfotarget: 2, time: 512, feedback: 256, octave: 2, assign: 77, range: 100, bendup: 2, benddown: 2, lfokey: 1, lfovoice: 1, level: 0, tuning: 0, scalekey: 0, transpose: 0, bpm: 1200, length: 16, gate: 54 })) put(k, v);
  return d;
}

export const MINILOGUE = {
  id: 'korg-minilogue', name: 'minilogue', product: 0x2c, version: [1, 0, 0, 2, 0, 1, 0], programs: 200, size: { program: 448, global: 96 },
  program: [...at('sound', SOUND), ...at('edit', EDIT), ...at('seq', [KEYTRIG])], global: GLOBAL, favorites: 8, initProgram,
  /** Parameter numbers of the motion lanes: the knobs and switches that can be recorded. */
  motion: [...ASSIGN.filter(([id]) => id !== 59), ...SWITCHES],
  ids: { v1pitch: 17, v1shape: 18, v1oct: 19, v1wave: 20, v2pitch: 21, v2shape: 22, v2oct: 23, v2wave: 24, xmod: 25, v2eg: 26, sync: 27, ring: 28, v1level: 29, v2level: 30, noise: 31, cutoff: 32, resonance: 33, egint: 34, veltrack: 35, keytrack: 36, slope: 37, ampA: 40, ampD: 41, ampS: 42, ampR: 43, egA: 44, egD: 45, egS: 46, egR: 47, lforate: 48, lfoint: 49, lfotarget: 50, lfomod: 51, lfowave: 52, routing: 53, hpf: 56, time: 57, feedback: 58, depth: 71 },
  motionText: { 77: (v) => plus(v - 128), 78: (v) => `${Math.round((v * 100) / 255)}%` },
  seq: { at: 96, voices: 4, steps: 32, size: 20, motion: 12, has: 14 },
  unitSetup: [
    { name: 'MIDI Ch', value: 'the channel selected here', where: 'EDIT MODE until GLOBAL EDIT, then step button 4', need: 'everything this editor reads and sends.', required: true },
    { name: 'En Rx CC, En Rx Prog Chg', value: 'On', where: 'EDIT MODE until GLOBAL EDIT, then step button 5', need: 'live knob moves and opening programs.', more: 'On from the factory.' },
    { name: 'MIDI Route', value: 'USB+MIDI', where: 'EDIT MODE until GLOBAL EDIT, then step button 4', need: 'use over the MIDI IN socket.', more: 'So from the factory.' },
  ],
  coverage: 'Edits every program (all panel controls, the 16 steps with four notes each, the four motion lanes), the global settings with the favorites, and the user scales and octaves. Reads, stores and dumps all 200 programs. Checked with its own OS in an emulator, not on hardware.',
};
export default logueDevice(MINILOGUE);
