// Korg Wavestation and Wavestation EX. The editor is the family's (korg-ws-objects.js); docs/devices/korg-wavestation.md.

import { wsDef } from './korg-ws-objects.js';
import { UNITS } from './korg-ws-codec.js';

export default wsDef(UNITS.ws, { coverage: 'Edits every performance, patch, wave sequence, multiset, user scale, the performance map and the global settings. Reads and stores the RAM banks; reads the ROM and card. Not covered: card files and their waves. Checked with its own OS in an emulator, not on hardware.' });
