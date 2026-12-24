// Kurzweil PC2 and PC2X (76 and 88 keys), OS 4.00: programs with KB3, setups, stored effects, category buttons, global and MIDI
// settings. The definition it shares with the PC1X is in kurzweil-pc2-def.js.

import * as D from './kurzweil-pc2-data.js';
import * as names from './kurzweil-pc2-names.js';
import { pc2Definition } from './kurzweil-pc2-def.js';

export default pc2Definition({
  id: 'kurzweil-pc2', name: 'PC2', data: D, names, pc1x: false, remap: 'PC2ReMap', identity: [0x31, 0, 0x1a, 0, 0, 4, 0, 0],
  banks: ['Internal', 'User', 'Exp1', 'Exp2', 'Internal KB3', 'User KB3', 'Int2', 'Int3'],
  controllers: [['Wheel 1 Up'], ['Wheel 1 Down'], ['Wheel 2'], ['MPressure'], ['Slider A'], ['Slider B'], ['Slider C'], ['Slider D'], ['Pedal 1'], ['Pedal 2'], ['Breath'], ['Ribbon 1'], ['Ribbon 2'], ['Ribbon 3']],
  switches: [['Button SW1'], ['Button SW2'], ['Button SW3'], ['Button SW4'], ['Button SW5'], ['SwitchPdl 1'], ['SwitchPdl 2'], ['SwitchPdl 3']],
  coverage: 'Edits the PC2\'s programs (every layer, the KB3 settings), setups with their four zones and arpeggiators, effects, category buttons, velocity and pressure maps, and the global, MIDI and channel settings (OS 4.00). Checked with its own OS in an emulator, not on hardware.',
});
