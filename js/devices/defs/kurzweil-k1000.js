// Kurzweil K1000 with OS 5 (the upgraded keyboard): the family's definition (kurzweil-k1000-def.js) with this unit's own sounds and lists.

import { k1000Definition } from './kurzweil-k1000-def.js';

export default k1000Definition({
  id: 'kurzweil-k1000', name: 'K1000', os: 5, image: 'pro76', identity: [0x64, 2, 1, 2],
  coverage: 'Edits the K1000 with OS 5: programs with every layer, compiled effect, envelope and module, performance setups, program lists, bin maps, intonation tables, velocity and pressure maps, and the Master and MIDI settings with sixteen channels, in the unit\'s own words (OS 5.32).',
});
