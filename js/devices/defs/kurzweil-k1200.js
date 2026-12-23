// Kurzweil K1200 (Pro 76: the EPROMs are the upgraded K1000's): the family's definition (kurzweil-k1000-def.js) with this unit's own sounds and lists.

import { k1000Definition } from './kurzweil-k1000-def.js';

export default k1000Definition({
  id: 'kurzweil-k1200', name: 'K1200', os: 5, image: 'pro76', identity: [0x64, 2, 1, 2],
  coverage: 'Edits the K1200: programs with every layer, compiled effect, envelope and module, performance setups, program lists, bin maps, intonation tables, velocity and pressure maps, and the Master and MIDI settings with sixteen channels, in the unit\'s own words (OS 5.32).',
});
