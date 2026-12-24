// Kurzweil K1000 with OS 5 (the upgraded keyboard): the family's definition (kurzweil-k1000-def.js) with this unit's own sounds and lists.

import { k1000Definition } from './kurzweil-k1000-def.js';

export default k1000Definition({
  id: 'kurzweil-k1000', name: 'K1000', os: 5, image: 'pro76', identity: [0x64, 2, 1, 2],
  coverage: 'Edits the K1000 with OS 5 (5.32): programs with every layer, performance setups, program lists, bin maps, intonation tables, velocity and pressure maps, Master and MIDI settings. Checked with its own OS in an emulator, not on hardware.',
});
