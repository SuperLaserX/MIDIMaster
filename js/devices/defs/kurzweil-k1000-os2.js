// Kurzweil K1000 with OS 2 (tested with 2.1): the family's definition (kurzweil-k1000-def.js) with this unit's own sounds and lists.

import { k1000Definition } from './kurzweil-k1000-def.js';

export default k1000Definition({
  id: 'kurzweil-k1000-os2', name: 'K1000', os: 2, image: 'k1000v21', identity: [0x64, 2, 1, 0],
  coverage: 'Edits the K1000 with OS 2: programs with every layer, compiled effect, envelope and module, MIDI program maps, intonation tables, velocity maps, and the Master and MIDI settings with sixteen channels, in the unit\'s own words (OS 2.1).',
});
