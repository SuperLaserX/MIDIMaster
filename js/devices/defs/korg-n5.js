// Korg N5. The N5 keyboard (61 keys): 528 multisounds, two outputs. docs/devices/korg-n5.md.

import { definition, setup } from './korg-n5-common.js';

export default definition({ name: 'N5', member: 0x05, sounds: false, drums: false, four: false, keys: [36, 96], rack: false, setup: setup() });
