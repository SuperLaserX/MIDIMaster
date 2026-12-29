// Korg N1R. The N1R: the N1 as a rack module, with the drum samples of the N5EX. docs/devices/korg-n5.md.

import { definition, setup } from './korg-n5-common.js';

export default definition({ name: 'N1R', member: 0x14, sounds: true, drums: true, four: true, keys: [21, 108], rack: true, setup: setup(true) });
