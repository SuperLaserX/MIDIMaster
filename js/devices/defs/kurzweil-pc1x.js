// Kurzweil PC1X, OS 2.02: programs, setups, stored effects, category buttons, global and MIDI settings. The definition it shares with
// the PC2 is in kurzweil-pc2-def.js; the objects and effects of both are alike.

import * as D from './kurzweil-pc2-data.js';
import * as names from './kurzweil-pc1x-names.js';
import { pc2Definition } from './kurzweil-pc2-def.js';

export default pc2Definition({
  id: 'kurzweil-pc1x', name: 'PC1X', data: D, names, pc1x: true, remap: 'PC1ReMap', identity: [0x32, 0, 0x10, 0, 0, 2, 0, 2],
  banks: ['Primary', 'User', 'Orchestra', 'Expansion', 'Gen.MIDI', 'Empty', 'Secondary', 'GM Drum'],
  controllers: [['Wheel 1 Up'], ['Wheel 1 Down'], ['Wheel 2'], ['MPressure'], ['Knob A'], ['Knob B'], ['Knob C'], ['Knob D'], ['Pedal 1'], ['Pedal 2', false], ['Breath', false], ['Ribbon 1'], ['Ribbon 2'], ['Ribbon 3']],
  switches: [['Button SW1'], ['Button SW2'], ['Switch 3', false], ['Button SW3'], ['Button SW4'], ['SwitchPdl 1'], ['SwitchPdl 2'], ['SwitchPdl 3', false]],
  coverage: 'Edits the PC1X\'s programs (every layer), setups with their four zones and arpeggiators, effects, category buttons, velocity and pressure maps, and the global, MIDI and channel settings (OS 2.02). Checked with its own OS in an emulator, not on hardware.',
});
