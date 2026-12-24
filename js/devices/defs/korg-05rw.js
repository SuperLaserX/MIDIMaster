// Korg 05R/W (1.1, 1993.09.07). Shared with the X5 family: korg-ai2-*.js; docs/devices/korg-05rw.md.

import { ai2Def } from './korg-ai2-objects.js';

export default ai2Def({
  name: '05R/W', member: 0x00, os: 11, tracks: false, pageFirst: true, have: { sounds: 340, drums: 164, names: { 266: 'Vibra Slap' } }, bankPage: '2B',
  unitSetup: [
    { name: 'MIDI FILTER EX', value: 'ENA', where: 'GLOBAL, page 2C', need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI FILTER PRG', value: 'ENA', where: 'GLOBAL, page 2B', need: 'opening and playing the fixed programs of bank G.' },
    { name: 'PROGRAM protect', value: 'OFF', where: 'GLOBAL, page 3A', need: 'storing programs.' },
    { name: 'COMBINATION protect', value: 'OFF', where: 'GLOBAL, page 3B', need: 'storing combinations.' },
  ],
  coverage: 'Edits programs, combinations, the multi, both drum kits and the global settings. Reads and stores the 100 programs and 100 combinations; opens the 136 fixed programs. The unit takes changes to its multi\'s tracks but does not send them. Checked with its own OS in an emulator, not on hardware.',
});
