// Yamaha DB60XG (OS 0.05): XG daughter board for sound cards with a wave table connector. docs/devices/yamaha-db50xg.md.

import { MODE } from './yamaha-mu50-xg.js';
import { xgBoard } from './yamaha-xg-boards.js';

const unit = xgBoard({
  id: 'yamaha-db60xg', name: 'DB60XG', modes: [MODE.TG300B], connection: 'MIDI to the board', note: 'The board gets its MIDI from the sound card or adapter it sits on: select the output port that plays it.',
  coverage: 'Edits the DB60XG live: system, the three effects, the 16 parts (MIDI channels page, mixer) and the two drum setups. Voices and kits by name in XG and TG300B modes. The board never answers: nothing is read back. Checked with its own OS in an emulator, not on hardware.',
});

export default unit.def;
export const _test = { X: unit.X, ...unit.test };
