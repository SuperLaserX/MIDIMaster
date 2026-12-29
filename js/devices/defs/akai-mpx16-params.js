// Akai MPX16: every value of a kit with the display's own texts and the ranges of its knobs (its OS 1.0.19, checked in an emulator).
import { SOUNDS } from './akai-mpx16-data.js';
import * as F from './akai-mpx16-files.js';
import { n3, mpxParams } from './akai-mpx-common.js';

const n2 = (v) => String(Math.abs(v)).padStart(2, '0');
const of = (l) => ({ options: l.map((t, i) => [i, t]) }), off = (v) => (v ? n3(v) : 'OFF');
export const pan = (v) => (v ? `${v < 0 ? 'L' : 'R'}${n2(v)}` : 'CTR'), tune = (v) => (v ? `${v < 0 ? '-' : '+'}${n2(v)}` : '000');
/** [key, label, group, shape, card only]: the four values of each page of the unit, in its order. */
export const ROWS = [
  ['vol', 'VOL', 'MIX', { min: 0, max: 100, help: 'Volume' }],
  ['pan', 'PAN', 'MIX', { min: -50, max: 50, center: 0, format: pan }],
  ['rev', 'REV', 'MIX', { min: 0, max: 100, help: 'Reverb. 100: as loud as the sound itself' }],
  ['tun', 'TUN', 'SMPLE', { min: -12, max: 12, center: 0, format: tune, help: 'Tuning in semitones' }],
  ['et', 'E>T', 'SMPLE', { min: 0, max: 100, help: 'How far the filter envelope moves the pitch. 100: 12 semitones up' }, true],
  ['st', 'ST.', 'SMPLE', { min: 0, max: 999, help: 'Where the sample starts. 0: at its beginning' }, true],
  ['end', 'END', 'SMPLE', { min: 0, max: 999, help: 'Where the sample ends. 999: at its end' }, true],
  ['aa', 'A.A', 'ENVS', { min: 0, max: 999, help: 'Attack of the volume envelope' }, true],
  ['ad', 'A.D', 'ENVS', { min: 0, max: 100, format: off, help: 'Decay of the volume envelope' }, true],
  ['fa', 'F.A', 'ENVS', { min: 0, max: 100, help: 'Attack of the filter envelope' }, true],
  ['fd', 'F.D', 'ENVS', { min: 0, max: 100, format: off, help: 'Decay of the filter envelope' }, true],
  ['cut', 'CUT', 'FILT', { min: 0, max: 100, help: 'Cutoff of the low-pass filter' }, true],
  ['res', 'RES', 'FILT', { min: 0, max: 100, help: 'Resonance' }, true],
  ['ef', 'E>F', 'FILT', { min: 0, max: 100, help: 'How far the filter envelope opens the filter' }, true],
  ['mid', 'MID', 'FILT', { min: 0, max: 127, note: true, help: 'The note this pad sends and is played by' }],
  ['trg', 'TRG', 'UTIL', { ...of(['1SH', 'LP', 'HLD']), help: '1SH: a hit plays the whole sample. LP: it loops while the pad is held. HLD: it loops until the next hit' }],
  ['cg', 'C.G', 'UTIL', { min: 0, max: 16, format: off, help: 'Choke group: pads of one group stop each other' }],
  ['mp', 'M/P', 'UTIL', { ...of(['MON', 'POL']), help: 'MON: a new hit restarts the sample. POL: a new hit plays over the last one' }],
  ['vel', 'VEL', 'UTIL', { ...of(['ON', 'OFF']), help: 'ON: harder hits are louder. OFF: always full volume' }],
];
export const { PAD_NAMES, soundText, setWaves, waveList, padOf, kitParams } = mpxParams({ F, SOUNDS, ROWS, padName: (p) => `P${String(p + 1).padStart(2, '0')}` });
