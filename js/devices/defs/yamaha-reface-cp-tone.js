// Yamaha reface CP (OS 1.30): its sound, the panel's 14 settings, as its own program takes them. docs/devices/yamaha-reface-cp.md.

import * as R from './yamaha-reface-common.js';
import { list, panelTone } from './yamaha-reface-panel.js';

export const TYPES = ['Rd I', 'Rd II', 'Wr', 'Clv', 'Toy', 'CP'];
/** Tremolo goes left and right with these types, and up and down in level with the others. */
export const PANNED = [0, 1, 5];
const knob = (offset, key, group, label, cc, more = {}) => ({ offset, key, group, label, cc, min: 0, max: 127, ...more });
const three = (offset, key, group, names, cc) => ({ offset, key, group, label: 'Effect', options: list(names), cc });
const by = (at, texts) => ({ dynamic: (d) => ({ help: texts(d)[d[at]] ?? 'The effect is off.' }) });
const T = 'Tremolo / Wah', C = 'Chorus / Phaser', D = 'Delay';

export const PARAMS = [
  knob(0, 'volume', 'Volume', 'Volume', 7, { control: 'fader' }),
  { offset: 1, key: 'octave', group: 'Volume', label: 'Octave', options: [[62, '-2'], [63, '-1'], [64, '0'], [65, '+1'], [66, '+2']], help: 'The slider of the unit sets it again when it moves.' },
  { offset: 2, key: 'type', group: 'Type', label: 'Type', options: list(TYPES), cc: 80, steps: [22, 43, 65, 86, 107] },
  knob(3, 'drive', 'Type', 'Drive', 81),
  three(4, 'tremolo', T, ['Off', 'Tremolo', 'Wah'], 17),
  knob(5, 'tremoloDepth', T, 'Depth', 18, by(4, (d) => ({ 1: PANNED.includes(d[2]) ? 'How far the sound moves left and right.' : 'How far the level moves.', 2: 'How strongly the wah follows the keys.' }))),
  knob(6, 'tremoloRate', T, 'Rate', 19, by(4, () => ({ 1: 'The speed of the tremolo.', 2: 'The resonance of the wah.' }))),
  three(7, 'chorus', C, ['Off', 'Chorus', 'Phaser'], 85),
  knob(8, 'chorusDepth', C, 'Depth', 86), knob(9, 'chorusSpeed', C, 'Speed', 87),
  three(10, 'delay', D, ['Off', 'Digital', 'Analog'], 88),
  knob(11, 'delayDepth', D, 'Depth', 89), knob(12, 'delayTime', D, 'Time', 90),
  knob(13, 'reverb', 'Reverb', 'Depth', 91),
];
export const TONE = panelTone({ model: R.MODEL.CP, size: 16, params: PARAMS, start: [100, 64, 0, 0, 0, 64, 64, 0, 64, 64, 0, 64, 64, 20] });
