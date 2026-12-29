// Akai MPX8: every value of a kit with the display's own texts and the ranges of its dial (its OS 1.1.01, checked in an emulator).
import { SOUNDS } from './akai-mpx8-data.js';
import * as F from './akai-mpx8-files.js';
import { mpxParams } from './akai-mpx-common.js';

export const pan = (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'CTR'), tune = (v) => `${v}`;
/** [key, label, group, shape]: the values of the unit's one page, in its order. */
export const ROWS = [
  ['tun', 'TUNE', 'Values', { min: -4, max: 4, center: 0, format: tune, help: 'Tuning in semitones' }],
  ['rev', 'REV', 'Values', { min: 0, max: 10, help: 'Reverb' }],
  ['trg', 'TRIG', 'Values', { options: ['1SH', 'HLD', 'LP'].map((t, i) => [i, t]), help: '1SH: a hit plays the whole sample. HLD: it loops while the pad is held. LP: it loops until the next hit' }],
  ['vol', 'LEV', 'Values', { min: 0, max: 10, help: 'Level' }],
  ['pan', 'PAN', 'Values', { min: -4, max: 4, center: 0, format: pan }],
  ['mid', 'MID', 'Values', { min: 0, max: 127, note: true, help: 'The note this pad sends and is played by' }],
];
export const { PAD_NAMES, soundText, setWaves, waveList, padOf, kitParams } = mpxParams({ F, SOUNDS, ROWS, padName: (p) => `Pad ${p + 1}` });
