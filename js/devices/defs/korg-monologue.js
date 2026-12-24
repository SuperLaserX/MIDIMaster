// Korg monologue (OS 2.00): 100 programs of a one voice analog synthesizer with a 16 step sequencer, slide and motion, the
// global settings and the user tunings. Checked against its own system program in an emulator (docs/devices/korg-monologue.md).
// The code is shared with its family: korg-logue-*.js.

import { ten, pick, byte, list, range, plus, lfoSync, gateText, OFF_ON, WAVES, FEET, TRACK, PITCH, SCALES } from './korg-logue-params.js';
import { monologueTranslate } from './korg-monologue-translate.js';
import { logueDevice } from './korg-logue-def.js';

const ASSIGN = [[56, 'PITCH BEND'], [57, 'GATE TIME'], [13, 'VCO1 PITCH'], [14, 'VCO1 SHAPE'], [17, 'VCO2 PITCH'], [18, 'VCO2 SHAPE'], [21, 'VCO1 LEVEL'], [22, 'VCO2 LEVEL'], [23, 'CUTOFF'], [24, 'RESONANCE'], [28, 'EG INT'], [26, 'ATTACK'], [27, 'DECAY'], [31, 'LFO RATE'], [32, 'LFO INT'], [40, 'PORTAMENTO']];
const OTHERS = [[37, 'DRIVE'], [15, 'VCO1 OCTAVE'], [16, 'VCO1 WAVE'], [19, 'VCO2 OCTAVE'], [20, 'VCO2 WAVE'], [25, 'SYNC/RING'], [29, 'EG TYPE'], [30, 'EG TARGET'], [33, 'LFO TARGET'], [34, 'LFO TYPE'], [35, 'LFO MODE']];
const SW = { control: 'switch' }, BOTH = { format: (v) => plus(v - 512), parse: (t) => { const v = Number.parseInt(t, 10); return Number.isFinite(v) ? Math.max(0, Math.min(1023, v + 512)) : null; }, help: 'The middle of the knob is 0.' };

const SOUND = [
  pick('v1wave', 'Wave', 'VCO1', 30, 6, 2, WAVES, 50), ten('v1shape', 'Shape', 'VCO1', 17, 30, 2, 36),
  pick('v2oct', 'Octave', 'VCO2', 31, 4, 2, FEET, 49), pick('v2wave', 'Wave', 'VCO2', 31, 6, 2, list('NOISE', 'TRI', 'SAW'), 51), ten('v2pitch', 'Pitch', 'VCO2', 18, 31, 0, 35, PITCH), ten('v2shape', 'Shape', 'VCO2', 19, 31, 2, 37), pick('sync', 'Sync/Ring', 'VCO2', 32, 0, 2, list('RING', 'OFF', 'SYNC'), 60),
  ten('v1level', 'VCO1', 'Mixer', 20, 33, 0, 39), ten('v2level', 'VCO2', 'Mixer', 21, 33, 2, 40),
  ten('cutoff', 'Cutoff', 'Filter', 22, 33, 4, 43), ten('resonance', 'Resonance', 'Filter', 23, 33, 6, 44),
  pick('egtype', 'Type', 'EG', 34, 0, 2, list('GATE', 'A/G/D', 'A/D'), 61), ten('egA', 'Attack', 'EG', 24, 34, 2, 16), ten('egD', 'Decay', 'EG', 25, 34, 4, 17), ten('egint', 'Int', 'EG', 26, 35, 0, 25, BOTH), pick('egtarget', 'Target', 'EG', 34, 6, 2, list('CUTOFF', 'PITCH 2', 'PITCH'), 62),
  pick('lfowave', 'Wave', 'LFO', 36, 0, 2, WAVES, 58), pick('lfomode', 'Mode', 'LFO', 36, 2, 2, list('1-SHOT', 'SLOW', 'FAST'), 59), ten('lforate', 'Rate', 'LFO', 27, 35, 2, 24, { dynamic: (d) => (d[44] & 8 ? { format: lfoSync } : {}) }), ten('lfoint', 'Int', 'LFO', 28, 35, 4, 26, BOTH), pick('lfotarget', 'Target', 'LFO', 36, 4, 2, list('CUTOFF', 'SHAPE', 'PITCH'), 56),
  ten('drive', 'Drive', 'Drive', 29, 35, 6, 28), pick('octave', 'Octave', 'Keyboard', 32, 2, 3, range(5, (i) => [i, plus(i - 2)]), undefined, { help: 'The OCTAVE switch of the keyboard.' }),
];
const NOTE = (v) => `${plus(v)} Note`;
const EDIT = [
  byte('porta', 'Portamento Time', 'Portamento', 41, 0, 128, { control: 'knob', whole: true, format: (v) => (v ? String(v - 1) : 'Off') }), pick('portamode', 'Portamento Mode', 'Portamento', 44, 0, 1, list('Auto', 'On')), byte('slidetime', 'Slide Time', 'Portamento', 40, 0, 72, { control: 'knob', format: gateText, parse: (t) => { const v = Number.parseFloat(t); return Number.isFinite(v) ? Math.max(0, Math.min(72, Math.ceil((v * 72) / 100))) : null; }, help: 'How long the slides of the sequence take.' }),
  byte('assign', 'Slider Assign', 'Slider', 42, 13, 57, { options: ASSIGN }), byte('range', 'Slider Range', 'Slider', 47, -100, 100, { bias: 100, format: (v) => `${plus(v)}%` }),
  pick('bendup', 'Bend Range+', 'Slider', 43, 0, 4, undefined, undefined, { min: 1, max: 12, format: (v) => `${v} Note` }), pick('benddown', 'Bend Range-', 'Slider', 43, 4, 4, undefined, undefined, { min: 1, max: 12, format: (v) => `${v} Note` }),
  byte('scale', 'Microtuning', 'Pitch', 38, 0, 139, { options: SCALES, control: 'list' }), byte('scalekey', 'Scale Key', 'Pitch', 39, -12, 12, { bias: 12, format: NOTE }), byte('tuning', 'Program Tuning', 'Pitch', 37, -50, 50, { bias: 50, format: (v) => `${plus(v)} Cent` }), { key: 'transpose', label: 'Transpose', group: 'Pitch', offset: 60, signed: true, min: -12, max: 12, format: NOTE },
  pick('lfobpm', 'LFO BPM Sync', 'Other', 44, 3, 1, OFF_ON, undefined, SW), pick('keytrack', 'Cutoff Key Track', 'Other', 44, 6, 2, TRACK), pick('veltrack', 'Cutoff Velocity', 'Other', 44, 4, 2, TRACK), byte('ampvel', 'Amp Velocity', 'Other', 46, 0, 127, { control: 'knob' }), byte('level', 'Program Level', 'Other', 45, -25, 25, { bias: 102, format: plus }),
  pick('v1oct', 'VCO1 Octave', 'Not on the panel', 30, 4, 2, FEET, 48, { help: 'The unit has no knob for it; it plays and is stored.' }), ten('v1pitch', 'VCO1 Pitch', 'Not on the panel', 16, 30, 0, 34, { ...PITCH, help: 'The unit has no knob for it; the slider and motion can move it.' }),
];
const KEYTRIG = pick('keytrig', 'Seq Trig', 'Sequencer', 36, 6, 1, OFF_ON, undefined, { ...SW, generator: false, help: 'KEY TRIG/HOLD: a key starts the sequence and moves its pitch.' });
const at = (section, l) => l.map((p) => ({ ...p, section }));

const G = (key, label, group, offset, options, x = {}) => ({ key, label, group, offset, options, ...x });
const ONOFF1 = [[1, 'Off'], [2, 'On']], UNIT = list('16th Note', '8th Note'), EDGE = list('Rise', 'Fall');
const GLOBAL = [
  { key: 'tune', label: 'Master Tune', group: 'Global 1', offset: 4, signed: true, min: -50, max: 50, format: (v) => `${plus(v)} Cent` }, { key: 'transpose', label: 'Transpose', group: 'Global 1', offset: 5, signed: true, min: -12, max: 12, format: NOTE },
  G('metronome', 'Metronome', 'Global 2', 28, OFF_ON, SW), G('knob', 'Knob Mode', 'Global 2', 7, list('Jump', 'Catch', 'Scale')), G('audio', 'Audio In', 'Global 2', 8, OFF_ON, SW), G('local', 'Local SW', 'Global 2', 18, OFF_ON, SW), G('velocity', 'Velocity Curve', 'Global 2', 6, [...range(8, (i) => [i, `Type ${i + 1}`]), [8, 'Const 127']]),
  G('syncinunit', 'Sync In Unit', 'Global 3', 10, UNIT), G('syncoutunit', 'Sync Out Unit', 'Global 3', 13, UNIT), G('syncinpol', 'Sync In Polarity', 'Global 3', 12, EDGE), G('syncoutpol', 'Sync Out Polarity', 'Global 3', 11, EDGE),
  G('channel', 'MIDI Ch', 'Global 4', 17, range(16, (i) => [i, String(i + 1)])), G('clock', 'Clock Source', 'Global 4', 9, list('Auto (USB)', 'Auto (MIDI)', 'Internal')), G('rxtransport', 'En Rx Transport', 'Global 4', 21, OFF_ON, SW), G('route', 'MIDI Route', 'Global 4', 16, list('USB+MIDI', 'USB')),
  ...[['rxprog', 'MIDI Rx Prog Chg', 32], ['rxcc', 'MIDI Rx CC', 33], ['rxbend', 'MIDI Rx PitchBend', 34], ['txprog', 'MIDI Tx Prog Chg', 35], ['txcc', 'MIDI Tx CC', 36], ['txbend', 'MIDI Tx PitchBend', 37]].map(([k, l, o]) => G(k, l, 'Global 5', o, ONOFF1, SW)),
  G('battery', 'Battery Type', 'Global 6', 29, list('Alkaline', 'Ni-MH')), G('off', 'Auto Power Off', 'Global 6', 25, OFF_ON, SW), G('disp', 'Parameter Disp', 'Global 6', 26, [[1, 'Normal'], [2, 'All']]), { key: 'brightness', label: 'Brightness', group: 'Global 6', offset: 24, bias: -1, min: 1, max: 10 }, G('scope', 'Oscilloscope', 'Global 6', 27, list('Disable', 'Enable'), SW),
];

/** A plain sound of our own: one saw through an open filter, sixteen empty steps. */
function initProgram(P) {
  const d = new Uint8Array(448), put = (k, v) => P.put(d, k, v);
  d.set([0x50, 0x52, 0x4f, 0x47]); d[32] = 0xe0; d[36] = 0x80; d[44] = 6; d.set([0x53, 0x45, 0x51, 0x44], 48); d[58] = 255; d[59] = 255;
  for (const [k, v] of Object.entries({ v1oct: 1, v2oct: 1, v1wave: 2, v2wave: 2, v1pitch: 512, v2pitch: 512, sync: 1, v1level: 1023, cutoff: 1023, egD: 512, egint: 512, egtarget: 0, lforate: 512, lfoint: 512, lfowave: 1, lfomode: 1, lfotarget: 2, octave: 2, slidetime: 36, assign: 56, range: 100, bendup: 2, benddown: 2, level: 0, tuning: 0, scalekey: 0, bpm: 1200, length: 16, gate: 54 })) put(k, v);
  return d;
}

export const MONOLOGUE = {
  id: 'korg-monologue', name: 'monologue', product: 0x44, version: [1, 0, 0, 2, 0, 0, 0], programs: 100, size: { program: 448, global: 96 },
  program: [...at('sound', SOUND), ...at('edit', EDIT), ...at('seq', [KEYTRIG])], global: GLOBAL, globalInit: [[19, 1], [20, 1], [21, 1]], favorites: 0, initProgram, translate: monologueTranslate, lfoZero: 512,
  /** Parameter numbers of the motion lanes: the knobs and switches that can be recorded. */
  motion: [...ASSIGN, ...OTHERS],
  ids: { v1pitch: 13, v1shape: 14, v1oct: 15, v1wave: 16, v2pitch: 17, v2shape: 18, v2oct: 19, v2wave: 20, v1level: 21, v2level: 22, cutoff: 23, resonance: 24, sync: 25, egA: 26, egD: 27, egint: 28, egtype: 29, egtarget: 30, lforate: 31, lfoint: 32, lfotarget: 33, lfowave: 34, lfomode: 35, drive: 37, porta: 40 },
  motionText: { 56: (v) => plus(v - 128), 57: (v) => `${Math.round((v * 100) / 255)}%` },
  seq: { at: 48, length: 6, resolution: 7, active: 10, on: 16, moves: 18, slide: 20, slots: 24, bits: 32, voices: 1, room: 2, steps: 48, size: 22, motion: 6, points: 4, clear: [[10, 12], [16, 400]] },
  unitSetup: [
    { name: 'MIDI Ch', value: 'the channel selected here', where: 'EDIT MODE until GLOBAL EDIT, then step button 6', need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI Rx CC, MIDI Rx Prog Chg', value: 'On', where: 'EDIT MODE until GLOBAL EDIT, then step button 7', need: 'live knob moves and opening programs.', more: 'On from the factory.' },
    { name: 'MIDI Route', value: 'USB+MIDI', where: 'EDIT MODE until GLOBAL EDIT, then step button 6', need: 'use over the MIDI IN socket.', more: 'So from the factory.' },
  ],
  coverage: 'Edits every program (all panel controls, the 16 steps with slide, the four motion lanes), the global settings, and the user scales and octaves. Reads, stores and dumps all 100 programs. Checked with its own OS in an emulator, not on hardware.',
};
export default logueDevice(MONOLOGUE);
