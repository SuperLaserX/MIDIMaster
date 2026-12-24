// Korg Wavestation A/D: the family's editor (korg-ws-objects.js) with its analog inputs; docs/devices/korg-wavestation.md.

import { wsDef } from './korg-ws-objects.js';
import { UNITS } from './korg-ws-codec.js';

export default wsDef(UNITS.ad, { coverage: 'Edits every performance, patch, wave sequence, multiset, user scale, the performance map, the analog inputs and the global settings. Reads and stores the three RAM banks; reads the ROM and card. Not covered: card files and their waves. Checked with its own OS in an emulator, not on hardware.' });
