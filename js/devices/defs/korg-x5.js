// Korg X5 (OS 1.2). Shared by the X5 family: korg-ai2-*.js; docs/devices/korg-x5dr.md.

import { ai2Def } from './korg-ai2-objects.js';

export default ai2Def({
  name: 'X5', member: 0x09, version: 2, have: { sounds: 340, drums: 164 }, bankPage: '2D',
  unitSetup: [
    { name: 'MIDI FILTER EX', value: 'ENA', where: 'GLOBAL, page 2E', need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI FILTER PRG', value: 'ENA', where: 'GLOBAL, page 2D', need: 'opening and playing the fixed programs of bank G.' },
    { name: 'PROGRAM protect', value: 'OFF', where: 'GLOBAL, page 3A', need: 'storing programs.' },
    { name: 'COMBINATION protect', value: 'OFF', where: 'GLOBAL, page 3B', need: 'storing combinations.' },
  ],
  coverage: 'Edits every program, combination, the multi, both drum kits and the global settings. Reads and stores the 100 programs and 100 combinations; opens the 136 fixed programs. Checked with its own OS in an emulator, not on hardware.',
});
