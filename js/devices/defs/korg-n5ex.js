// Korg N5EX. The N5EX: the N5 with 35 more multisounds and 18 more drum samples. docs/devices/korg-n5.md.

import { definition, setup } from './korg-n5-common.js';

export default definition({ name: 'N5EX', member: 0x1d, sounds: true, drums: true, four: false, keys: [36, 96], rack: false, setup: setup() });
