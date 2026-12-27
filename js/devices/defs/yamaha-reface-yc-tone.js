// Yamaha reface YC (OS 1.30): its sound, the panel's 20 settings, as its own program takes them. docs/devices/yamaha-reface-yc.md.

import * as R from './yamaha-reface-common.js';
import { list, panelTone } from './yamaha-reface-panel.js';

export const WAVES = ['H', 'V', 'F', 'A', 'Y'];
export const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
export const BAR = 3; // the first of the nine
const ABOUT = ['H: an electric organ of the 1960s, near to sine waves.', 'V: a transistor organ of the 1960s, near to square waves.', 'F: a transistor organ of the 1960s, a thick saw sound.', 'A: a Japanese transistor organ of the 1970s, bright.', 'Y: a Yamaha transistor organ of 1972, near to square waves.'];
const fader = (offset, key, group, label, cc, more = {}) => ({ offset, key, group, label, cc, min: 0, max: 127, control: 'fader', ...more });
const sw = (offset, key, group, label, names, cc) => ({ offset, key, group, label, options: list(names), cc });

export const PARAMS = [
  fader(0, 'volume', 'Volume', 'Volume', 7),
  { offset: 1, key: 'octave', group: 'Volume', label: 'Octave', options: [[62, '-2'], [63, '-1'], [64, '0'], [65, '+1'], [66, '+2']], help: 'The slider of the unit sets it again when it moves.' },
  { ...sw(2, 'wave', 'Wave', 'Wave', WAVES, 80), dynamic: (d) => ({ help: ABOUT[d[2]] ?? ABOUT[0] }) },
  ...FEET.map((label, i) => ({ offset: BAR + i, key: `bar${i}`, group: 'Footage', label, cc: 102 + i, min: 0, max: 6, control: 'drawbar', ...(i === 8 ? { help: 'Silent with wave H while the percussion is on.' } : {}) })),
  // the unit keeps any value of the switch, and takes 0 as Vibrato
  { ...sw(12, 'vibrato', 'Vibrato / Chorus', 'Effect', ['Vibrato', 'Chorus'], 79), any: true },
  fader(13, 'vibratoDepth', 'Vibrato / Chorus', 'Depth', 77, { max: 4, help: '0: no vibrato and no chorus.' }),
  sw(14, 'percussion', 'Percussion', 'Percussion', ['Off', 'On'], 111),
  { ...sw(15, 'percussionType', 'Percussion', 'Type', ['A', 'B'], 112), help: 'The pitch of the percussion.' },
  fader(16, 'percussionLength', 'Percussion', 'Length', 113, { max: 4 }),
  { ...sw(17, 'rotary', 'Rotary speaker', 'Speed', ['Off', 'Stop', 'Slow', 'Fast'], 19), steps: [33, 65, 96], help: 'The modulation wheel of a keyboard moves it too: slow and fast.' },
  fader(18, 'distortion', 'Effect', 'Dist', 18, { help: 'Distortion' }),
  fader(19, 'reverb', 'Effect', 'Reverb', 91),
];
const tone = panelTone({ model: R.MODEL.YC, size: 22, params: PARAMS, start: [100, 64, 0, 6, 6, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 2, 0, 20] });
export const TONE = {
  ...tone,
  /** The modulation wheel turns the rotary speaker: slow under 64, fast from there; "reset all controllers" makes it slow. */
  take(raw, d) {
    if (raw[1] !== 1 && raw[1] !== 121) return tone.take(raw, d);
    const v = raw[1] === 1 && raw[2] > 63 ? 3 : 2;
    if (d[17] === v) return false;
    d[17] = v;
    return true;
  },
};
