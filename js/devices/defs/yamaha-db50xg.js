// Yamaha DB50XG (OS 1.02): XG daughter board for sound cards with a wave table connector. docs/devices/yamaha-db50xg.md.

import { MODE } from './yamaha-mu50-xg.js';
import { xgBoard } from './yamaha-xg-boards.js';

const unit = xgBoard({
  id: 'yamaha-db50xg', name: 'DB50XG', modes: [MODE.TG300B, MODE.DOC], connection: 'MIDI to the board', note: 'The board gets its MIDI from the sound card or adapter it sits on: choose the output port that plays it.',
  coverage: 'Edits the DB50XG live: system, the three effects with every type\'s parameters, the 16 parts (MIDI channels page and mixer) and the two drum setups, with every voice and kit by name in the sound module modes XG and TG300B; in the mode DOC the voices only. The board never answers, so nothing is read back.',
});

export default unit.def;
export const _test = { X: unit.X, ...unit.test };
