// Korg TR-Rack (OS 1.04). Shared with the Trinity: korg-trinity-*.js; docs/devices/korg-trrack.md.

import { trinityDef } from './korg-trinity-objects.js';

export default trinityDef({
  name: 'TR-Rack',
  unitSetup: [
    { name: 'MIDI Filter: Exclusive', value: 'ENA', where: 'GLOBAL, page 8', need: 'everything this editor reads and sends.', required: true },
    { name: 'Memory Protect: Prog, Comb', value: 'OFF', where: 'GLOBAL, page 9', need: 'Store.' },
  ],
  coverage: 'Edits every program, combination, the multi, drum kits, user scales and category names. Reads and stores the 512 programs, 512 combinations and 24 drum kits. Checked with its own OS in an emulator, not on hardware.',
});
