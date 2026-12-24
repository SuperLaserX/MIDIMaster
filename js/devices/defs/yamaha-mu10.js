// Yamaha MU10 (OS 0.05): XG sound module without a display. docs/devices/yamaha-db50xg.md.

import { MODE } from './yamaha-mu50-xg.js';
import { xgBoard } from './yamaha-xg-boards.js';

const unit = xgBoard({
  id: 'yamaha-mu10', name: 'MU10', modes: [MODE.TG300B], connection: 'MIDI IN',
  coverage: 'Edits the MU10 live: system, the three effects, the 16 parts (MIDI channels page, mixer) and the two drum setups. Voices and kits by name in XG and TG300B modes. The MU10 never answers: nothing is read back. Checked with its own OS in an emulator, not on hardware.',
  note: 'Its MIDI OUT only passes on what comes from the computer connection.',
  unitSetup: [
    { name: 'Host select switch', value: 'MIDI', when: 'on the MIDI sockets', need: 'everything this editor does.', required: true, more: 'Its other positions are for the computer connection (TO HOST).' },
  ],
});

export default unit.def;
export const _test = { X: unit.X, ...unit.test };
