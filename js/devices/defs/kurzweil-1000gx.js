// Kurzweil 1000GX: the family's definition (kurzweil-k1000-def.js) with this unit's own sounds and lists.

import { k1000Definition } from './kurzweil-k1000-def.js';

export default k1000Definition({
  id: 'kurzweil-1000gx', name: '1000GX', os: 5, image: 'gx8', identity: [0x64, 1, 4, 0],
  coverage: 'Edits the 1000GX (OS 5.32): programs with every layer, performance setups, program lists, bin maps, intonation tables, velocity and pressure maps, Master and MIDI settings. Checked with its own OS in an emulator, not on hardware.',
});
