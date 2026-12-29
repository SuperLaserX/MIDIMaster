// Yamaha DB50XG (OS 1.02): XG daughter board for sound cards with a wave table connector. docs/devices/yamaha-db50xg.md.

import { MODE } from './yamaha-mu50-xg.js';
import { xgBoard } from './yamaha-xg-boards.js';

const unit = xgBoard({
  id: 'yamaha-db50xg', name: 'DB50XG', modes: [MODE.TG300B, MODE.DOC], connection: 'MIDI to the board', note: 'The board gets its MIDI from the sound card or adapter it sits on: select the output port that plays it.',
  coverage: 'Edits the DB50XG live: system, effects, the 16 parts (MIDI channels page, mixer), the drum setups. Voices and kits by name in XG and TG300B modes; in DOC mode the voices only. The board never answers: nothing is read back. Checked with its own OS in an emulator, not on hardware. Also, by its manual, the SW60XG card.',
});

export default unit.def;
export const _test = { X: unit.X, ...unit.test };
