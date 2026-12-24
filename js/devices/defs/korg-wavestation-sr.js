// Korg Wavestation SR: the family's editor (korg-ws-objects.js) with its 32 named multisets; docs/devices/korg-wavestation.md.

import { wsDef } from './korg-ws-objects.js';
import { UNITS } from './korg-ws-codec.js';

export default wsDef(UNITS.sr, { coverage: 'Edits every performance, patch, wave sequence, multiset, user scale, the performance map and the global settings; reads and stores the three RAM banks, reads the eight ROM banks and the card. Card files and their waves are not edited.' });
