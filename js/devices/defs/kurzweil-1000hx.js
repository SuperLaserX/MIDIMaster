// Kurzweil 1000HX (Pro III): the family's definition (kurzweil-k1000-def.js) with this unit's own sounds and lists.

import { k1000Definition } from './kurzweil-k1000-def.js';

export default k1000Definition({
  id: 'kurzweil-1000hx', name: '1000HX', os: 5, image: 'pro3_23', identity: [0x64, 1, 9, 2],
  coverage: 'Edits the 1000HX (OS 5.31): programs with every layer, performance setups, program lists, bin maps, intonation tables, velocity and pressure maps, Master and MIDI settings. Checked with its own OS in an emulator, not on hardware.',
});
