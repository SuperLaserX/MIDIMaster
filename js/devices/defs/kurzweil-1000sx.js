// Kurzweil 1000SX and 1000AX (Pro II): the family's definition (kurzweil-k1000-def.js) with this unit's own sounds and lists.

import { k1000Definition } from './kurzweil-k1000-def.js';

export default k1000Definition({
  id: 'kurzweil-1000sx', name: '1000SX', os: 5, image: 'pro2_8', identity: [0x64, 1, 8, 2],
  coverage: 'Edits the 1000SX: programs with every layer, compiled effect, envelope and module, performance setups, program lists, bin maps, intonation tables, velocity and pressure maps, and the Master and MIDI settings with sixteen channels, in the unit\'s own words (OS 5.32).',
});
