// Kurzweil K1000 with OS 2 (tested with 2.1): the family's definition (kurzweil-k1000-def.js) with this unit's own sounds and lists.

import { k1000Definition } from './kurzweil-k1000-def.js';

export default k1000Definition({
  id: 'kurzweil-k1000-os2', name: 'K1000', os: 2, image: 'k1000v21', identity: [0x64, 2, 1, 0],
  coverage: 'Edits the K1000 with OS 2 (2.1): programs with every layer, MIDI program maps, intonation tables, velocity maps, Master and MIDI settings. Checked with its own OS in an emulator, not on hardware.',
});
