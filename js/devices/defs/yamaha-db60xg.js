// Yamaha DB60XG (OS 0.05): XG daughter board for sound cards with a wave table connector. docs/devices/yamaha-db50xg.md.

import { MODE } from './yamaha-mu50-xg.js';
import { xgBoard } from './yamaha-xg-boards.js';

const unit = xgBoard({
  id: 'yamaha-db60xg', name: 'DB60XG', modes: [MODE.TG300B], connection: 'MIDI to the board', note: 'The board gets its MIDI from the sound card or adapter it sits on: choose the output port that plays it.',
  coverage: 'Edits the DB60XG live: system, the three effects with every type\'s parameters, the 16 parts (MIDI channels page and mixer) and the two drum setups, with every voice and kit by name in the sound module modes XG and TG300B. The board never answers, so nothing is read back.',
});

export default unit.def;
export const _test = { X: unit.X, ...unit.test };
