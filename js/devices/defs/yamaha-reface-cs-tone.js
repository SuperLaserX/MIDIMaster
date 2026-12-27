// Yamaha reface CS (OS 1.30): its sound, the panel's 19 settings, as its own program takes them. docs/devices/yamaha-reface-cs.md.

import * as R from './yamaha-reface-common.js';
import { list, panelTone } from './yamaha-reface-panel.js';

export const SIZE = 22; // 19 settings and three spare bytes
export const OCTAVE = 1;
export const TYPES = ['Multi-saw', 'Pulse', 'Oscillator sync', 'Ring modulation', 'Frequency modulation'];
export const EFFECTS = ['Distortion', 'Chorus / flanger', 'Phaser', 'Delay', 'Off'];
const LFO = ['Off', 'Amp', 'Filter', 'Pitch', 'OSC'];

// what Texture and Mod do with each type (the switch of the OSC section)
const TEXTURE = ['the level of a sub-oscillator an octave lower.', 'the pitch of the second pulse wave, 0 to +12 semitones.', 'the pitch and the tone of the second oscillator.', 'the pitch of oscillator 1, -12 to +12 semitones.', 'the amount of modulation.'];
const MOD = ['the layers of detuned saw waves.', 'the pulse width.', 'how far the pitch of the second oscillator moves.', 'the pitch of oscillator 2, +7 to +24 semitones.', 'the pitch of the modulator.'];
const LFO_OSC = ['the pitch of the saw waves, not of the sub-oscillator', 'the pulse width', 'the pitch of the second oscillator', 'the pitch of oscillator 2', 'the amount of modulation'];
const DEPTH = ['the drive.', 'the depth.', 'the depth.', 'the level of the delay.', 'nothing: the effect is off.'];
const RATE = ['the tone.', 'the speed.', 'the speed.', 'the delay time.', 'nothing: the effect is off.'];

const f = (offset, key, group, label, cc, more = {}) => ({ offset, key, group, label, cc, min: 0, max: 127, control: 'fader', ...more });
export const PARAMS = [
  f(0, 'volume', 'Volume', 'Volume', 7, { help: 'With the foot volume pedal: its position.' }),
  { offset: 1, key: 'octave', group: 'Volume', label: 'Octave', options: [[62, '-2'], [63, '-1'], [64, '0'], [65, '+1'], [66, '+2']], readOnly: true, help: 'The lever of the unit: no message moves it.' },
  { offset: 2, key: 'lfoAssign', group: 'LFO', label: 'Assign', options: list(LFO), cc: 78, dynamic: (d) => ({ help: `What the LFO moves. OSC, with this oscillator type: ${LFO_OSC[d[6]] ?? LFO_OSC[0]}.` }) },
  f(3, 'lfoDepth', 'LFO', 'Depth', 77, { help: 'The modulation wheel of a keyboard moves it too.' }),
  f(4, 'lfoSpeed', 'LFO', 'Speed', 76),
  f(5, 'portamento', 'Portamento', 'Time', 20, { format: (v) => (v === 0 ? 'Poly' : v === 1 ? 'Mono' : `Mono ${v}`), help: 'Poly: no portamento. Mono: one note, without a glide at the lowest position and with a longer one above it.' }),
  { offset: 6, key: 'oscType', group: 'OSC', label: 'Type', options: list(TYPES), cc: 80 },
  f(7, 'texture', 'OSC', 'Texture', 81, { dynamic: (d) => ({ help: `With this type: ${TEXTURE[d[6]] ?? TEXTURE[0]}` }) }),
  f(8, 'mod', 'OSC', 'Mod', 82, { dynamic: (d) => ({ help: `With this type: ${MOD[d[6]] ?? MOD[0]}` }) }),
  f(9, 'cutoff', 'Filter', 'Cutoff', 74),
  f(10, 'resonance', 'Filter', 'Reso', 71, { help: 'Resonance' }),
  f(11, 'balance', 'EG', 'FEG-AEG', 83, { help: '0: the EG moves the level only (AEG). Higher: it moves the filter too (FEG).' }),
  f(12, 'attack', 'EG', 'A', 73, { help: 'Attack' }), f(13, 'decay', 'EG', 'D', 75, { help: 'Decay' }), f(14, 'sustain', 'EG', 'S', 79, { help: 'Sustain' }), f(15, 'release', 'EG', 'R', 72, { help: 'Release' }),
  { offset: 16, key: 'effect', group: 'Effect', label: 'Type', options: list(EFFECTS), cc: 17 },
  f(17, 'effectDepth', 'Effect', 'Depth', 18, { dynamic: (d) => ({ help: `With this effect: ${DEPTH[d[16]] ?? DEPTH[0]}` }) }),
  f(18, 'effectRate', 'Effect', 'Rate', 19, { dynamic: (d) => ({ help: `With this effect: ${RATE[d[16]] ?? RATE[0]}` }) }),
];
export const TONE = panelTone({ model: R.MODEL.CS, size: SIZE, params: PARAMS, start: [100, 64, 0, 0, 64, 0, 0, 0, 0, 127, 0, 0, 0, 64, 127, 20, 4], also: { 1: 'lfoDepth' } });
export const { take: takeController, init: toneInit, of: toneOf, messages: toneMessages } = TONE;
